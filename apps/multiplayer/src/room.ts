import { CloseCode, Deferred, Room, ServerError, type AuthContext, type Client } from '@colyseus/core';
import {
  createInitialState,
  diffMiniBoardView,
  extractMiniBoardView,
  step,
  type EngineState,
} from '@parabox/game-engine';
import {
  MultiplayerJoinCreateOptionsSchema,
  WsClientMessageSchema,
  type EngineAction,
  type MiniBoardView,
  type MultiplayerMatchEndReason,
  type ReplayInput,
  type VerifiedLevelOption,
  type WsActionAppliedEvent,
  type WsActionRejectedEvent,
  type WsClientMessage,
  type WsMatchFinishedEvent,
  type WsMatchStartEvent,
  type WsOpponentMiniBoardPatchEvent,
  type WsPlayerFinishedEvent,
  type WsRejectionReason,
  type WsRematchResetEvent,
  type WsRoomSyncEvent,
} from '@parabox/shared';
import { deriveFallbackUsername, extractAuthToken } from './auth.js';
import { WsTokenBucketRateLimiter } from './rateLimiter.js';
import { ParaboxPlayerState, ParaboxRoomState } from './schema.js';
import {
  buildAbortedStandings,
  buildPersistedRoomKey,
  computeMatchStandings,
} from './standings.js';
import type {
  ParaboxRoomMetadata,
  PersistedParticipantInput,
  RoomAuthData,
  RoomRuntimeDeps,
  StandingsPlayerInput,
  VerifiedLevelRecord,
} from './types.js';

interface PlayerRuntime {
  readonly sessionId: string;
  readonly userId: string;
  readonly username: string;
  connected: boolean;
  leftMatch: boolean;
  engineState: EngineState | null;
  appliedInputs: ReplayInput[];
  lastSeq: number;
  latestMiniBoard: MiniBoardView | null;
  lastSentMiniBoard: MiniBoardView | null;
  lastMiniBoardSentAtMs: number;
  miniBoardFlushTimer: ReturnType<typeof setTimeout> | null;
}

function stripAuthTokenFromOptions(rawOptions: unknown): Record<string, unknown> {
  if (rawOptions === null || rawOptions === undefined) {
    return {};
  }
  if (typeof rawOptions !== 'object' || Array.isArray(rawOptions)) {
    throw new ServerError(400, 'Room options must be an object');
  }
  const record = { ...(rawOptions as Record<string, unknown>) };
  delete record['token'];
  return record;
}

function normalizeClientMessage(channel: string, rawPayload: unknown): WsClientMessage | null {
  let candidate: unknown;
  if (rawPayload === undefined || rawPayload === null) {
    candidate = { type: channel };
  } else if (typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
    const obj = rawPayload as Record<string, unknown>;
    candidate = 'type' in obj ? obj : { type: channel, ...obj };
  } else {
    return null;
  }

  const parsed = WsClientMessageSchema.safeParse(candidate);
  if (!parsed.success || parsed.data.type !== channel) {
    return null;
  }
  return parsed.data;
}

function extractSeqOrZero(rawPayload: unknown): number {
  if (rawPayload !== null && typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
    const maybeSeq = (rawPayload as Record<string, unknown>)['seq'];
    if (typeof maybeSeq === 'number' && Number.isInteger(maybeSeq) && maybeSeq >= 0) {
      return maybeSeq;
    }
  }
  return 0;
}

function toVerifiedLevelOption(level: VerifiedLevelRecord): VerifiedLevelOption {
  return {
    levelVersionId: level.levelVersionId,
    levelId: level.levelId,
    title: level.title,
    defaultTimeLimitMs: level.defaultTimeLimitMs,
  };
}

export class ParaboxRoom extends Room<{
  state: ParaboxRoomState;
  metadata: ParaboxRoomMetadata;
}> {
  private currentLevel: VerifiedLevelRecord | null = null;
  private initialEngineState: EngineState | null = null;
  private availableLevelsCache: VerifiedLevelOption[] = [];
  private timeLimitOverridden = false;
  private readonly runtimes = new Map<string, PlayerRuntime>();
  private readonly pendingReconnections = new Map<string, Deferred<Client>>();
  private countdownTimer: ReturnType<typeof setTimeout> | null = null;
  private matchTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private rateLimiter: WsTokenBucketRateLimiter | null = null;
  private persistChain: Promise<void> = Promise.resolve();
  private disposed = false;

  protected getDeps(): RoomRuntimeDeps {
    throw new Error('ParaboxRoom requires runtime dependencies injected via createParaboxRoomClass');
  }

  private getRateLimiter(): WsTokenBucketRateLimiter {
    if (!this.rateLimiter) {
      const deps = this.getDeps();
      this.rateLimiter = new WsTokenBucketRateLimiter({
        sustainedPerSec: deps.rateLimiter.sustainedPerSec,
        burstCapacity: deps.rateLimiter.burstCapacity,
        maxViolationsBeforeDisconnect: deps.rateLimiter.maxViolationsBeforeDisconnect,
        clock: deps.clock,
      });
    }
    return this.rateLimiter;
  }

  override async onCreate(rawOptions: unknown): Promise<void> {
    const deps = this.getDeps();
    const cleanedOptions = stripAuthTokenFromOptions(rawOptions);
    const parsedResult = MultiplayerJoinCreateOptionsSchema.safeParse(cleanedOptions);
    if (!parsedResult.success) {
      throw new ServerError(400, 'Invalid room configuration options');
    }
    const config = parsedResult.data;

    const verifiedLevels = await deps.repository.listVerifiedLevels();
    this.availableLevelsCache = verifiedLevels.map(toVerifiedLevelOption);

    let selectedLevel: VerifiedLevelRecord | null = null;
    if (config.levelVersionId !== undefined) {
      selectedLevel = await deps.repository.getVerifiedLevelByVersionId(config.levelVersionId);
      if (!selectedLevel) {
        throw new ServerError(404, 'Requested level is not verified or unavailable');
      }
    } else if (verifiedLevels.length === 0) {
      throw new ServerError(503, 'No verified levels are available');
    } else if (config.randomLevel) {
      const index = Math.floor(deps.random() * verifiedLevels.length) % verifiedLevels.length;
      selectedLevel = verifiedLevels[index]!;
    } else {
      selectedLevel = verifiedLevels[0]!;
    }

    const initialResult = createInitialState(selectedLevel.definition, {
      mode: 'competitive',
      maxUndoCount: config.maxUndoCount,
    });
    if (!initialResult.ok) {
      throw new ServerError(500, 'Verified level failed initial engine compilation');
    }

    this.currentLevel = selectedLevel;
    this.initialEngineState = initialResult.state;
    this.timeLimitOverridden = config.timeLimitMs !== undefined;
    this.maxClients = config.maxPlayers;

    this.state = new ParaboxRoomState({
      roomId: this.roomId,
      phase: 'waiting',
      mode: config.mode,
      maxPlayers: config.maxPlayers,
      maxUndoCount: config.maxUndoCount,
      timeLimitMs: config.timeLimitMs ?? selectedLevel.defaultTimeLimitMs,
      allowProgressTiebreak: config.allowProgressTiebreak,
      isPrivate: config.isPrivate,
      levelVersionId: selectedLevel.levelVersionId,
      levelTitle: selectedLevel.title,
      hostUserId: '',
      matchNumber: 1,
      startedAtMs: 0,
      countdownEndsAtMs: 0,
      endsAtMs: 0,
    });

    this.registerMessageHandlers();
    await this.setMatchmaking({
      private: config.isPrivate,
      metadata: this.buildMetadata(),
    });
  }

  override async onAuth(
    _client: Client,
    options: unknown,
    context: AuthContext,
  ): Promise<RoomAuthData> {
    const deps = this.getDeps();
    const token = extractAuthToken(context, options);
    if (token === null) {
      throw new ServerError(401, 'Authentication token required');
    }

    const user = await deps.jwtVerifier.verify(token);

    if (this.state.phase !== 'waiting') {
      throw new ServerError(403, 'Match has already started; spectators are not enabled (MP-05)');
    }

    for (const player of this.state.players.values()) {
      if (player.userId === user.userId) {
        throw new ServerError(409, 'User is already connected to this room');
      }
    }

    if (this.state.players.size >= this.state.maxPlayers) {
      throw new ServerError(403, 'Room is full');
    }

    const storedUsername = await deps.repository.getUsername(user.userId);
    const username = storedUsername ?? user.username ?? deriveFallbackUsername(user);

    return {
      userId: user.userId,
      username,
      ...(user.email !== undefined ? { email: user.email } : {}),
    };
  }

  override async onJoin(client: Client, _options?: unknown, auth?: RoomAuthData): Promise<void> {
    if (!auth) {
      throw new ServerError(401, 'Missing verified authentication context');
    }

    const playerState = new ParaboxPlayerState({
      sessionId: client.sessionId,
      userId: auth.userId,
      username: auth.username,
      connected: true,
      ready: false,
      moveCount: 0,
      undoCount: 0,
      progressBps: 0,
      solved: false,
      finishedAtMs: 0,
      durationMs: -1,
    });

    const runtime: PlayerRuntime = {
      sessionId: client.sessionId,
      userId: auth.userId,
      username: auth.username,
      connected: true,
      leftMatch: false,
      engineState: null,
      appliedInputs: [],
      lastSeq: -1,
      latestMiniBoard: null,
      lastSentMiniBoard: null,
      lastMiniBoardSentAtMs: 0,
      miniBoardFlushTimer: null,
    };

    this.state.players.set(client.sessionId, playerState);
    this.runtimes.set(client.sessionId, runtime);

    if (this.state.hostUserId === '') {
      this.state.hostUserId = auth.userId;
    }

    await this.syncListingMetadata();
    this.sendRoomSync(client, runtime);
  }

  override async onDrop(client: Client): Promise<void> {
    const playerState = this.state.players.get(client.sessionId);
    const runtime = this.runtimes.get(client.sessionId);
    if (!playerState || !runtime) {
      return;
    }

    playerState.connected = false;
    runtime.connected = false;
    this.clearMiniBoardTimer(runtime);

    if (this.state.phase === 'playing' && !this.disposed) {
      const deps = this.getDeps();
      const deferred = this.allowReconnection(client, deps.graceSeconds);
      this.pendingReconnections.set(client.sessionId, deferred);
      try {
        await deferred;
      } catch {
        // Reconnection grace expired or was rejected; Colyseus triggers onLeave next.
      } finally {
        this.pendingReconnections.delete(client.sessionId);
      }
    }
  }

  override onReconnect(client: Client): void {
    this.pendingReconnections.delete(client.sessionId);
    const playerState = this.state.players.get(client.sessionId);
    const runtime = this.runtimes.get(client.sessionId);
    if (!playerState || !runtime) {
      throw new Error('Player session is no longer active in this room');
    }

    playerState.connected = true;
    runtime.connected = true;
    this.sendRoomSync(client, runtime);
  }

  override async onLeave(client: Client): Promise<void> {
    this.pendingReconnections.delete(client.sessionId);
    this.rateLimiter?.remove(client.sessionId);

    const playerState = this.state.players.get(client.sessionId);
    const runtime = this.runtimes.get(client.sessionId);
    if (!playerState || !runtime) {
      return;
    }

    this.clearMiniBoardTimer(runtime);

    if (this.state.phase === 'playing') {
      playerState.connected = false;
      runtime.connected = false;
      runtime.leftMatch = true;

      const connectedCount = this.countConnectedPlayers();
      if (connectedCount < 2) {
        this.abortMatch();
      } else if (this.state.mode === 'competitive_moves' && this.areAllConnectedPlayersSolved()) {
        this.finalizeMatch('all_solved');
      } else {
        this.reassignHostIfNeeded();
      }
      return;
    }

    this.state.players.delete(client.sessionId);
    this.runtimes.delete(client.sessionId);

    if (this.state.phase === 'countdown' && !this.canStayInCountdown()) {
      this.cancelCountdown();
    }

    this.reassignHostIfNeeded();
    if (!this.disposed) {
      await this.syncListingMetadata();
    }
  }

  override onDispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.rejectAllPendingReconnections();
    this.rateLimiter?.clear();
  }

  private registerMessageHandlers(): void {
    const channels = ['ready', 'move', 'undo', 'reset', 'rematch', 'select_level'] as const;
    for (const channel of channels) {
      this.onMessage(channel, (client: Client, rawPayload: unknown) => {
        void this.handleClientMessage(client, channel, rawPayload);
      });
    }

    this.onMessage('*', (client: Client, _type: string | number, rawPayload: unknown) => {
      const rateResult = this.getRateLimiter().consume(client.sessionId);
      if (!rateResult.allowed) {
        this.sendActionRejected(client, extractSeqOrZero(rawPayload), 'RATE_LIMITED');
        if (rateResult.shouldDisconnect) {
          client.leave(CloseCode.WITH_ERROR, 'RATE_LIMITED');
        }
        return;
      }
      this.sendActionRejected(client, extractSeqOrZero(rawPayload), 'INVALID_MESSAGE');
    });
  }

  private async handleClientMessage(
    client: Client,
    channel: string,
    rawPayload: unknown,
  ): Promise<void> {
    const rateResult = this.getRateLimiter().consume(client.sessionId);
    if (!rateResult.allowed) {
      this.sendActionRejected(client, extractSeqOrZero(rawPayload), 'RATE_LIMITED');
      if (rateResult.shouldDisconnect) {
        client.leave(CloseCode.WITH_ERROR, 'RATE_LIMITED');
      }
      return;
    }

    const message = normalizeClientMessage(channel, rawPayload);
    if (!message) {
      this.sendActionRejected(client, extractSeqOrZero(rawPayload), 'INVALID_MESSAGE');
      return;
    }

    switch (message.type) {
      case 'ready':
        this.handleReady(client, message.ready);
        return;
      case 'select_level':
        await this.handleSelectLevel(client, message.levelVersionId, message.random);
        return;
      case 'move':
        this.handleEngineAction(client, message.seq, { type: 'move', direction: message.direction });
        return;
      case 'undo':
        this.handleEngineAction(client, message.seq, { type: 'undo' });
        return;
      case 'reset':
        this.handleEngineAction(client, message.seq, { type: 'reset' });
        return;
      case 'rematch':
        await this.handleRematch(client);
        return;
    }
  }

  private handleReady(client: Client, ready: boolean): void {
    const playerState = this.state.players.get(client.sessionId);
    if (!playerState) {
      return;
    }

    if (this.state.phase !== 'waiting' && this.state.phase !== 'countdown') {
      this.sendActionRejected(client, 0, 'INVALID_PHASE');
      return;
    }

    playerState.ready = ready;

    if (this.state.phase === 'waiting' && this.canStartCountdown()) {
      this.startCountdown();
    } else if (this.state.phase === 'countdown' && !this.canStayInCountdown()) {
      this.cancelCountdown();
    }
  }

  private async handleSelectLevel(
    client: Client,
    levelVersionId: string | undefined,
    random: boolean | undefined,
  ): Promise<void> {
    const deps = this.getDeps();
    const playerState = this.state.players.get(client.sessionId);
    if (!playerState) {
      return;
    }

    if (this.state.phase !== 'waiting') {
      this.sendActionRejected(client, 0, 'INVALID_PHASE');
      return;
    }

    if (playerState.userId !== this.state.hostUserId) {
      this.sendActionRejected(client, 0, 'NOT_HOST');
      return;
    }

    let selected: VerifiedLevelRecord | null = null;
    if (levelVersionId !== undefined) {
      selected = await deps.repository.getVerifiedLevelByVersionId(levelVersionId);
      if (!selected) {
        this.sendActionRejected(client, 0, 'LEVEL_NOT_VERIFIED');
        return;
      }
      const verifiedPool = await deps.repository.listVerifiedLevels();
      this.availableLevelsCache = verifiedPool.map(toVerifiedLevelOption);
    } else if (random === true) {
      const verifiedPool = await deps.repository.listVerifiedLevels();
      this.availableLevelsCache = verifiedPool.map(toVerifiedLevelOption);
      if (verifiedPool.length === 0) {
        this.sendActionRejected(client, 0, 'LEVEL_NOT_VERIFIED');
        return;
      }
      const index = Math.floor(deps.random() * verifiedPool.length) % verifiedPool.length;
      selected = verifiedPool[index]!;
    } else {
      this.sendActionRejected(client, 0, 'INVALID_MESSAGE');
      return;
    }

    const compiledCheck = createInitialState(selected.definition, {
      mode: 'competitive',
      maxUndoCount: this.state.maxUndoCount,
    });
    if (!compiledCheck.ok) {
      this.sendActionRejected(client, 0, 'LEVEL_NOT_VERIFIED');
      return;
    }

    this.currentLevel = selected;
    this.initialEngineState = compiledCheck.state;
    this.state.levelVersionId = selected.levelVersionId;
    this.state.levelTitle = selected.title;
    if (!this.timeLimitOverridden) {
      this.state.timeLimitMs = selected.defaultTimeLimitMs;
    }

    for (const player of this.state.players.values()) {
      player.ready = false;
    }

    await this.syncListingMetadata();
    this.broadcastPatch();
    for (const connectedClient of this.clients) {
      const runtime = this.runtimes.get(connectedClient.sessionId);
      if (runtime) {
        this.sendRoomSync(connectedClient, runtime);
      }
    }
  }

  private handleEngineAction(client: Client, seq: number, action: EngineAction): void {
    const playerState = this.state.players.get(client.sessionId);
    const runtime = this.runtimes.get(client.sessionId);
    if (!playerState || !runtime) {
      return;
    }

    if (this.state.phase !== 'playing' || !runtime.engineState) {
      this.sendActionRejected(client, seq, 'MATCH_NOT_PLAYING');
      return;
    }

    if (seq <= runtime.lastSeq) {
      this.sendActionRejected(client, seq, 'OUT_OF_ORDER_SEQ');
      return;
    }
    runtime.lastSeq = seq;

    const result = step(runtime.engineState, action);
    if (!result.accepted) {
      this.sendActionRejected(client, seq, result.rejectedReason ?? 'BLOCKED_BY_ENTITY');
      return;
    }

    runtime.engineState = result.nextState;
    runtime.appliedInputs.push(action);
    playerState.moveCount = result.nextState.moveCount;
    playerState.undoCount = result.nextState.undoCount;
    playerState.progressBps = result.nextState.goalProgress.progressBps;

    const appliedEvent: WsActionAppliedEvent = {
      type: 'action_applied',
      seq,
      events: [...result.events],
      stateHash: result.stateHash,
      moveCount: result.nextState.moveCount,
      undoCount: result.nextState.undoCount,
      progressBps: result.nextState.goalProgress.progressBps,
    };
    client.send('action_applied', appliedEvent);

    const solvedNow = result.nextState.status === 'solved';
    this.scheduleMiniBoardUpdate(runtime, client, result.nextState, solvedNow);

    if (solvedNow && !playerState.solved) {
      const nowMs = Math.round(this.getDeps().clock());
      const finishedAtMs = Math.max(this.state.startedAtMs, nowMs);
      const durationMs = Math.max(0, finishedAtMs - this.state.startedAtMs);

      playerState.solved = true;
      playerState.finishedAtMs = finishedAtMs;
      playerState.durationMs = durationMs;
      playerState.progressBps = 10_000;

      const playerFinishedEvent: WsPlayerFinishedEvent = {
        type: 'player_finished',
        userId: playerState.userId,
        moveCount: playerState.moveCount,
        durationMs,
        finishedAtMs,
      };
      this.broadcast('player_finished', playerFinishedEvent);

      if (this.state.mode === 'first_to_solve') {
        this.finalizeMatch('solved');
      } else if (this.areAllConnectedPlayersSolved()) {
        this.finalizeMatch('all_solved');
      }
    }
  }

  private async handleRematch(client: Client): Promise<void> {
    const playerState = this.state.players.get(client.sessionId);
    if (!playerState) {
      return;
    }

    if (this.state.phase !== 'finished') {
      this.sendActionRejected(client, 0, 'INVALID_PHASE');
      return;
    }

    if (playerState.userId !== this.state.hostUserId) {
      this.sendActionRejected(client, 0, 'NOT_HOST');
      return;
    }

    if (!this.currentLevel) {
      this.sendActionRejected(client, 0, 'LEVEL_NOT_VERIFIED');
      return;
    }

    this.clearTimers();
    this.rejectAllPendingReconnections();

    for (const [sessionId, pState] of [...this.state.players.entries()]) {
      const runtime = this.runtimes.get(sessionId);
      if (runtime) {
        this.clearMiniBoardTimer(runtime);
      }
      if (!pState.connected) {
        this.state.players.delete(sessionId);
        this.runtimes.delete(sessionId);
        continue;
      }

      pState.ready = false;
      pState.moveCount = 0;
      pState.undoCount = 0;
      pState.progressBps = 0;
      pState.solved = false;
      pState.finishedAtMs = 0;
      pState.durationMs = -1;

      if (runtime) {
        runtime.leftMatch = false;
        runtime.engineState = null;
        runtime.appliedInputs = [];
        runtime.lastSeq = -1;
        runtime.latestMiniBoard = null;
        runtime.lastSentMiniBoard = null;
        runtime.lastMiniBoardSentAtMs = 0;
      }
    }

    this.state.matchNumber += 1;
    this.state.phase = 'waiting';
    this.state.startedAtMs = 0;
    this.state.countdownEndsAtMs = 0;
    this.state.endsAtMs = 0;
    this.reassignHostIfNeeded();

    await this.unlock();
    await this.syncListingMetadata();
    this.broadcastPatch();

    const resetEvent: WsRematchResetEvent = {
      type: 'rematch_reset',
      roomId: this.roomId,
      matchNumber: this.state.matchNumber,
      levelVersionId: this.currentLevel.levelVersionId,
      levelTitle: this.currentLevel.title,
    };
    this.broadcast('rematch_reset', resetEvent);

    for (const connectedClient of this.clients) {
      const runtime = this.runtimes.get(connectedClient.sessionId);
      if (runtime) {
        this.sendRoomSync(connectedClient, runtime);
      }
    }
  }

  private startCountdown(): void {
    const deps = this.getDeps();
    const nowMs = Math.round(deps.clock());
    this.state.phase = 'countdown';
    this.state.countdownEndsAtMs = nowMs + deps.countdownMs;

    void this.lock();
    void this.syncListingMetadata();

    this.countdownTimer = setTimeout(() => {
      this.beginPlaying();
    }, Math.max(0, deps.countdownMs));
  }

  private cancelCountdown(): void {
    if (this.countdownTimer !== null) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.state.phase = 'waiting';
    this.state.countdownEndsAtMs = 0;
    void this.unlock();
    void this.syncListingMetadata();
  }

  private beginPlaying(): void {
    this.countdownTimer = null;
    if (this.disposed || this.state.phase !== 'countdown') {
      return;
    }
    if (!this.canStayInCountdown() || !this.currentLevel) {
      this.cancelCountdown();
      return;
    }

    const deps = this.getDeps();
    const startedAtMs = Math.round(deps.clock());
    const endsAtMs = startedAtMs + this.state.timeLimitMs;

    const participantSnapshots: PersistedParticipantInput[] = [];

    for (const [sessionId, playerState] of this.state.players.entries()) {
      const runtime = this.runtimes.get(sessionId);
      if (!runtime) continue;

      const initRes = createInitialState(this.currentLevel.definition, {
        mode: 'competitive',
        maxUndoCount: this.state.maxUndoCount,
      });
      if (!initRes.ok) {
        this.abortMatch();
        return;
      }

      const initialMiniBoard = extractMiniBoardView(initRes.state);
      runtime.engineState = initRes.state;
      runtime.appliedInputs = [];
      runtime.lastSeq = -1;
      runtime.leftMatch = false;
      runtime.lastSentMiniBoard = initialMiniBoard;
      runtime.latestMiniBoard = initialMiniBoard;
      runtime.lastMiniBoardSentAtMs = 0;
      this.clearMiniBoardTimer(runtime);

      playerState.moveCount = 0;
      playerState.undoCount = 0;
      playerState.progressBps = initRes.state.goalProgress.progressBps;
      playerState.solved = false;
      playerState.finishedAtMs = 0;
      playerState.durationMs = -1;

      participantSnapshots.push({
        userId: playerState.userId,
        rank: null,
        moveCount: 0,
        undoCount: 0,
        durationMs: null,
        progressBps: playerState.progressBps,
        solved: false,
        outcome: 'aborted',
      });
    }

    this.state.phase = 'playing';
    this.state.startedAtMs = startedAtMs;
    this.state.countdownEndsAtMs = 0;
    this.state.endsAtMs = endsAtMs;
    this.broadcastPatch();

    const matchStartEvent: WsMatchStartEvent = {
      type: 'match_start',
      roomId: this.roomId,
      levelVersionId: this.currentLevel.levelVersionId,
      startedAtMs,
      endsAtMs,
      matchNumber: this.state.matchNumber,
      levelTitle: this.currentLevel.title,
      level: structuredClone(this.currentLevel.definition),
      config: {
        mode: this.state.mode,
        maxPlayers: this.state.maxPlayers,
        maxUndoCount: this.state.maxUndoCount,
        timeLimitMs: this.state.timeLimitMs,
        allowProgressTiebreak: this.state.allowProgressTiebreak,
      },
    };
    this.broadcast('match_start', matchStartEvent);
    void this.syncListingMetadata();

    this.enqueuePersist({
      roomKey: buildPersistedRoomKey(this.roomId, this.state.matchNumber),
      levelVersionId: this.currentLevel.levelVersionId,
      mode: this.state.mode,
      maxPlayers: this.state.maxPlayers,
      maxUndoCount: this.state.maxUndoCount,
      timeLimitMs: this.state.timeLimitMs,
      allowProgressTiebreak: this.state.allowProgressTiebreak,
      isPrivate: this.state.isPrivate,
      status: 'playing',
      startedAt: new Date(startedAtMs).toISOString(),
      endedAt: null,
      participants: participantSnapshots,
    });

    this.matchTimeoutTimer = setTimeout(() => {
      this.handleMatchTimeout();
    }, this.state.timeLimitMs);
  }

  private handleMatchTimeout(): void {
    this.matchTimeoutTimer = null;
    if (this.disposed || this.state.phase !== 'playing') {
      return;
    }
    this.finalizeMatch('time_expired');
  }

  private finalizeMatch(triggerReason: MultiplayerMatchEndReason): void {
    if (this.state.phase !== 'playing' || !this.currentLevel) {
      return;
    }

    this.clearTimers();
    this.flushAllPendingMiniBoards();

    const finishedAtMs = Math.max(this.state.startedAtMs, Math.round(this.getDeps().clock()));
    const standingsResult = computeMatchStandings({
      mode: this.state.mode,
      allowProgressTiebreak: this.state.allowProgressTiebreak,
      players: this.collectStandingsInputs(),
      allConnectedSolved: triggerReason === 'all_solved',
    });

    this.state.phase = 'finished';
    this.state.endsAtMs = finishedAtMs;
    this.broadcastPatch();

    const matchFinishedEvent: WsMatchFinishedEvent = {
      type: 'match_finished',
      roomId: this.roomId,
      mode: this.state.mode,
      finishedAtMs,
      standings: standingsResult.standings,
      matchNumber: this.state.matchNumber,
      isNullMatch: standingsResult.isNullMatch,
      reason: standingsResult.reason,
    };
    this.broadcast('match_finished', matchFinishedEvent);
    void this.syncListingMetadata();

    this.enqueuePersist({
      roomKey: buildPersistedRoomKey(this.roomId, this.state.matchNumber),
      levelVersionId: this.currentLevel.levelVersionId,
      mode: this.state.mode,
      maxPlayers: this.state.maxPlayers,
      maxUndoCount: this.state.maxUndoCount,
      timeLimitMs: this.state.timeLimitMs,
      allowProgressTiebreak: this.state.allowProgressTiebreak,
      isPrivate: this.state.isPrivate,
      status: 'finished',
      startedAt: new Date(this.state.startedAtMs).toISOString(),
      endedAt: new Date(finishedAtMs).toISOString(),
      participants: standingsResult.standings.map((entry) => ({
        userId: entry.userId,
        rank: entry.rank,
        moveCount: entry.moveCount,
        undoCount: entry.undoCount,
        durationMs: entry.durationMs,
        progressBps: entry.progressBps,
        solved: entry.solved,
        outcome: entry.outcome,
      })),
    });
  }

  private abortMatch(): void {
    if (this.state.phase !== 'playing' || !this.currentLevel) {
      return;
    }

    this.clearTimers();
    this.flushAllPendingMiniBoards();

    const endedAtMs = Math.max(this.state.startedAtMs, Math.round(this.getDeps().clock()));
    const aborted = buildAbortedStandings(this.collectStandingsInputs());

    this.state.phase = 'aborted';
    this.state.endsAtMs = endedAtMs;
    this.broadcastPatch();

    const matchFinishedEvent: WsMatchFinishedEvent = {
      type: 'match_finished',
      roomId: this.roomId,
      mode: this.state.mode,
      finishedAtMs: endedAtMs,
      standings: aborted.standings,
      matchNumber: this.state.matchNumber,
      isNullMatch: true,
      reason: 'aborted',
    };
    this.broadcast('match_finished', matchFinishedEvent);
    void this.syncListingMetadata();

    this.enqueuePersist({
      roomKey: buildPersistedRoomKey(this.roomId, this.state.matchNumber),
      levelVersionId: this.currentLevel.levelVersionId,
      mode: this.state.mode,
      maxPlayers: this.state.maxPlayers,
      maxUndoCount: this.state.maxUndoCount,
      timeLimitMs: this.state.timeLimitMs,
      allowProgressTiebreak: this.state.allowProgressTiebreak,
      isPrivate: this.state.isPrivate,
      status: 'aborted',
      startedAt: new Date(this.state.startedAtMs).toISOString(),
      endedAt: new Date(endedAtMs).toISOString(),
      participants: aborted.standings.map((entry) => ({
        userId: entry.userId,
        rank: null,
        moveCount: entry.moveCount,
        undoCount: entry.undoCount,
        durationMs: null,
        progressBps: entry.progressBps,
        solved: false,
        outcome: 'aborted',
      })),
    });
  }

  private collectStandingsInputs(): StandingsPlayerInput[] {
    const entries: StandingsPlayerInput[] = [];
    for (const player of this.state.players.values()) {
      entries.push({
        userId: player.userId,
        username: player.username,
        moveCount: player.moveCount,
        undoCount: player.undoCount,
        progressBps: player.progressBps,
        solved: player.solved,
        finishedAtMs: player.solved ? player.finishedAtMs : null,
        durationMs: player.solved && player.durationMs >= 0 ? player.durationMs : null,
      });
    }
    return entries;
  }

  private scheduleMiniBoardUpdate(
    runtime: PlayerRuntime,
    senderClient: Client,
    nextState: EngineState,
    forceImmediate: boolean,
  ): void {
    const deps = this.getDeps();
    const nextView = extractMiniBoardView(nextState);
    runtime.latestMiniBoard = nextView;

    const nowMs = deps.clock();
    const elapsedMs = nowMs - runtime.lastMiniBoardSentAtMs;
    if (forceImmediate || runtime.lastMiniBoardSentAtMs === 0 || elapsedMs >= deps.miniBoardIntervalMs) {
      this.clearMiniBoardTimer(runtime);
      this.flushMiniBoard(runtime, senderClient);
      return;
    }

    if (runtime.miniBoardFlushTimer === null) {
      const waitMs = Math.max(1, deps.miniBoardIntervalMs - elapsedMs);
      runtime.miniBoardFlushTimer = setTimeout(() => {
        runtime.miniBoardFlushTimer = null;
        if (this.disposed || this.state.phase !== 'playing') {
          return;
        }
        const currentSender = this.clients.get(runtime.sessionId);
        this.flushMiniBoard(runtime, currentSender);
      }, waitMs);
    }
  }

  private flushMiniBoard(runtime: PlayerRuntime, senderClient?: Client): void {
    if (!runtime.latestMiniBoard) {
      return;
    }

    const update = runtime.lastSentMiniBoard
      ? diffMiniBoardView(runtime.lastSentMiniBoard, runtime.latestMiniBoard)
      : runtime.latestMiniBoard;

    runtime.lastSentMiniBoard = runtime.latestMiniBoard;
    runtime.lastMiniBoardSentAtMs = this.getDeps().clock();

    if (!update) {
      return;
    }

    const event: WsOpponentMiniBoardPatchEvent = {
      type: 'opponent_miniboard_patch',
      userId: runtime.userId,
      update,
    };

    if (senderClient) {
      this.broadcast('opponent_miniboard_patch', event, { except: senderClient });
    } else {
      for (const recipient of this.clients) {
        if (recipient.sessionId !== runtime.sessionId) {
          recipient.send('opponent_miniboard_patch', event);
        }
      }
    }
  }

  private flushAllPendingMiniBoards(): void {
    for (const runtime of this.runtimes.values()) {
      if (runtime.miniBoardFlushTimer !== null) {
        this.clearMiniBoardTimer(runtime);
        const sender = this.clients.get(runtime.sessionId);
        this.flushMiniBoard(runtime, sender);
      }
    }
  }

  private sendRoomSync(client: Client, runtime: PlayerRuntime): void {
    if (!this.currentLevel || !this.initialEngineState) {
      return;
    }

    const activeState = runtime.engineState ?? this.initialEngineState;
    const opponentMiniBoards: Record<string, MiniBoardView> = {};

    for (const [otherSessionId, otherRuntime] of this.runtimes.entries()) {
      if (otherSessionId === runtime.sessionId) continue;
      if (otherRuntime.latestMiniBoard) {
        opponentMiniBoards[otherRuntime.userId] = otherRuntime.latestMiniBoard;
      }
    }

    const event: WsRoomSyncEvent = {
      type: 'room_sync',
      roomId: this.roomId,
      matchNumber: this.state.matchNumber,
      levelVersionId: this.currentLevel.levelVersionId,
      levelTitle: this.currentLevel.title,
      level: structuredClone(this.currentLevel.definition),
      appliedInputs: runtime.appliedInputs.map((input) => ({ ...input })),
      stateHash: activeState.stateHash,
      moveCount: activeState.moveCount,
      undoCount: activeState.undoCount,
      progressBps: activeState.goalProgress.progressBps,
      availableLevels: this.availableLevelsCache.map((item) => ({ ...item })),
      opponentMiniBoards,
    };

    client.send('room_sync', event);
  }

  private sendActionRejected(client: Client, seq: number, reason: WsRejectionReason): void {
    const event: WsActionRejectedEvent = {
      type: 'action_rejected',
      seq,
      reason,
    };
    client.send('action_rejected', event);
  }

  private countConnectedPlayers(): number {
    let count = 0;
    for (const player of this.state.players.values()) {
      if (player.connected) count += 1;
    }
    return count;
  }

  private canStartCountdown(): boolean {
    const connected = [...this.state.players.values()].filter((p) => p.connected);
    return connected.length >= 2 && connected.every((p) => p.ready);
  }

  private canStayInCountdown(): boolean {
    return this.canStartCountdown();
  }

  private areAllConnectedPlayersSolved(): boolean {
    const connected = [...this.state.players.values()].filter((p) => p.connected);
    return connected.length > 0 && connected.every((p) => p.solved);
  }

  private reassignHostIfNeeded(): void {
    for (const player of this.state.players.values()) {
      if (player.connected && player.userId === this.state.hostUserId) {
        return;
      }
    }
    for (const player of this.state.players.values()) {
      if (player.connected) {
        this.state.hostUserId = player.userId;
        return;
      }
    }
    this.state.hostUserId = '';
  }

  private clearMiniBoardTimer(runtime: PlayerRuntime): void {
    if (runtime.miniBoardFlushTimer !== null) {
      clearTimeout(runtime.miniBoardFlushTimer);
      runtime.miniBoardFlushTimer = null;
    }
  }

  private clearTimers(): void {
    if (this.countdownTimer !== null) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.matchTimeoutTimer !== null) {
      clearTimeout(this.matchTimeoutTimer);
      this.matchTimeoutTimer = null;
    }
    for (const runtime of this.runtimes.values()) {
      this.clearMiniBoardTimer(runtime);
    }
  }

  private rejectAllPendingReconnections(): void {
    for (const deferred of this.pendingReconnections.values()) {
      deferred.reject(false);
    }
    this.pendingReconnections.clear();
  }

  private enqueuePersist(input: Parameters<RoomRuntimeDeps['repository']['upsertMatch']>[0]): void {
    const repo = this.getDeps().repository;
    this.persistChain = this.persistChain
      .then(async () => {
        await repo.upsertMatch(input);
      })
      .catch((err: unknown) => {
        console.error('[parabox-multiplayer] failed to persist match state', {
          roomKey: input.roomKey,
          status: input.status,
          error: err instanceof Error ? err.message : String(err),
        });
      });
  }

  private buildMetadata(): ParaboxRoomMetadata {
    return {
      roomId: this.roomId,
      levelVersionId: this.state.levelVersionId,
      levelTitle: this.state.levelTitle,
      mode: this.state.mode,
      phase: this.state.phase,
      maxPlayers: this.state.maxPlayers,
      isPrivate: this.state.isPrivate,
      matchNumber: this.state.matchNumber,
    };
  }

  private async syncListingMetadata(): Promise<void> {
    if (this.disposed) return;
    await this.setMetadata(this.buildMetadata());
  }
}

export function createParaboxRoomClass(deps: RoomRuntimeDeps): typeof ParaboxRoom {
  return class ConfiguredParaboxRoom extends ParaboxRoom {
    protected override getDeps(): RoomRuntimeDeps {
      return deps;
    }
  };
}
