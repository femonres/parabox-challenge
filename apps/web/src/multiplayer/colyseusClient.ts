import { Client, CloseCode } from '@colyseus/sdk';
import {
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  GuestTokenRequestSchema,
  GuestTokenResponseSchema,
  HealthResponseSchema,
  MAX_MULTIPLAYER_PLAYERS,
  MULTIPLAYER_ROOM_NAME,
  MultiplayerJoinCreateOptionsSchema,
  MultiplayerModeSchema,
  MultiplayerPhaseSchema,
  MultiplayerRoomSummarySchema,
  VerifiedLevelOptionSchema,
  WsClientMessageSchema,
  WsServerEventSchema,
  type Direction,
  type GuestTokenResponse,
  type HealthResponse,
  type MultiplayerJoinCreateOptions,
  type MultiplayerMode,
  type MultiplayerPhase,
  type MultiplayerRoomSummary,
  type VerifiedLevelOption,
  type WsActionAppliedEvent,
  type WsActionRejectedEvent,
  type WsClientMessage,
  type WsMatchFinishedEvent,
  type WsMatchStartEvent,
  type WsOpponentMiniBoardPatchEvent,
  type WsPlayerFinishedEvent,
  type WsRematchResetEvent,
  type WsRoomSyncEvent,
} from '@parabox/shared';
import type { BrowserLocationLike } from '../api/paraboxApiClient';

export { CloseCode };

interface SafeParseIssue {
  readonly path: ReadonlyArray<PropertyKey>;
  readonly message: string;
}

interface SafeParseSchema<TOutput> {
  safeParse(input: unknown):
    | { readonly success: true; readonly data: TOutput }
    | { readonly success: false; readonly error: { readonly issues: ReadonlyArray<SafeParseIssue> } };
}

function formatHostnameForUrl(hostname: string): string {
  return hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
}

/**
 * Resolves the default Colyseus WebSocket endpoint with LAN auto-detection:
 * 1. `VITE_MULTIPLAYER_URL` if configured and non-empty.
 * 2. In browser over LAN / non-loopback host: `ws(s)://<hostname>:2567`.
 * 3. Loopback / SSR / jsdom fallback: `ws://127.0.0.1:2567`.
 */
export function getDefaultMultiplayerUrl(locationOverride?: BrowserLocationLike | null): string {
  const configured = import.meta.env?.VITE_MULTIPLAYER_URL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim();
  }
  const loc =
    locationOverride !== undefined
      ? locationOverride
      : typeof window !== 'undefined'
        ? window.location
        : null;
  const hostname = loc?.hostname?.trim() ?? '';
  if (
    hostname.length > 0 &&
    hostname !== 'localhost' &&
    hostname !== '127.0.0.1' &&
    hostname !== '::1' &&
    hostname !== '[::1]'
  ) {
    const protocol = loc?.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${formatHostnameForUrl(hostname)}:2567`;
  }
  return 'ws://127.0.0.1:2567';
}

/**
 * Maps a Colyseus WS endpoint (`ws://` / `wss://`) to its HTTP discovery base URL
 * (`http://` / `https://`) for `GET /health`, `GET /levels`, and `GET /rooms`.
 */
export function toHttpDiscoveryUrl(wsUrl: string): string {
  const trimmed = wsUrl.trim().replace(/\/+$/, '');
  if (trimmed.startsWith('wss://')) {
    return `https://${trimmed.slice('wss://'.length)}`;
  }
  if (trimmed.startsWith('ws://')) {
    return `http://${trimmed.slice('ws://'.length)}`;
  }
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export interface MultiplayerPlayerView {
  readonly sessionId: string;
  readonly userId: string;
  readonly username: string;
  readonly connected: boolean;
  readonly ready: boolean;
  readonly moveCount: number;
  readonly undoCount: number;
  readonly progressBps: number;
  readonly solved: boolean;
  readonly finishedAtMs: number | null;
  readonly durationMs: number | null;
}

export interface MultiplayerRoomStateView {
  readonly roomId: string;
  readonly phase: MultiplayerPhase;
  readonly mode: MultiplayerMode;
  readonly maxPlayers: number;
  readonly maxUndoCount: number;
  readonly timeLimitMs: number;
  readonly allowProgressTiebreak: boolean;
  readonly isPrivate: boolean;
  readonly levelVersionId: string;
  readonly levelTitle: string;
  readonly hostUserId: string | null;
  readonly matchNumber: number;
  readonly startedAtMs: number | null;
  readonly countdownEndsAtMs: number | null;
  readonly endsAtMs: number | null;
  readonly players: ReadonlyArray<MultiplayerPlayerView>;
}

export interface SignalLike<TCallback> {
  (callback: TCallback): unknown;
  remove?: (callback: TCallback) => void;
}

export interface ColyseusRoomLike {
  readonly roomId: string;
  readonly sessionId: string;
  readonly state?: unknown;
  onStateChange: SignalLike<(state: unknown) => void>;
  onMessage: (type: string, callback: (payload: unknown) => void) => (() => void) | void;
  onDrop: SignalLike<(code: number, reason?: string) => void>;
  onReconnect: SignalLike<() => void>;
  onLeave: SignalLike<(code: number, reason?: string) => void>;
  onError: SignalLike<(code: number, message?: string) => void>;
  send: (type: string, payload?: unknown) => void;
  leave: (consented?: boolean) => Promise<number> | Promise<void> | void;
}

export interface ColyseusSdkLike {
  auth: {
    token: string | undefined;
  };
  create: (roomName: string, options?: Record<string, unknown>) => Promise<ColyseusRoomLike>;
  joinById: (roomId: string, options?: Record<string, unknown>) => Promise<ColyseusRoomLike>;
}

export interface MultiplayerSessionCallbacks {
  readonly onStateChange?: (state: MultiplayerRoomStateView) => void;
  readonly onRoomSync?: (event: WsRoomSyncEvent) => void;
  readonly onMatchStart?: (event: WsMatchStartEvent) => void;
  readonly onActionApplied?: (event: WsActionAppliedEvent) => void;
  readonly onOpponentMiniBoardPatch?: (event: WsOpponentMiniBoardPatchEvent) => void;
  readonly onActionRejected?: (event: WsActionRejectedEvent) => void;
  readonly onPlayerFinished?: (event: WsPlayerFinishedEvent) => void;
  readonly onMatchFinished?: (event: WsMatchFinishedEvent) => void;
  readonly onRematchReset?: (event: WsRematchResetEvent) => void;
  readonly onDrop?: (code: number, reason?: string) => void;
  readonly onReconnect?: () => void;
  readonly onLeave?: (info: {
    readonly code: number;
    readonly reason?: string;
    readonly failedToReconnect: boolean;
  }) => void;
  readonly onError?: (code: number, message?: string) => void;
  readonly onProtocolWarning?: (message: string) => void;
}

export class ParaboxMultiplayerError extends Error {
  public readonly status?: number;
  public readonly code: string;

  constructor(message: string, code = 'MULTIPLAYER_ERROR', status?: number) {
    super(message);
    this.name = 'ParaboxMultiplayerError';
    this.code = code;
    if (status !== undefined) {
      this.status = status;
    }
  }
}

export function formatMultiplayerError(error: unknown): string {
  if (error instanceof ParaboxMultiplayerError) {
    return error.status !== undefined
      ? `[${error.status} ${error.code}] ${error.message}`
      : `[${error.code}] ${error.message}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'Unexpected multiplayer connection error.';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readString(obj: Record<string, unknown>, key: string, fallback = ''): string {
  const val = obj[key];
  return typeof val === 'string' ? val : fallback;
}

function readBoolean(obj: Record<string, unknown>, key: string, fallback = false): boolean {
  const val = obj[key];
  return typeof val === 'boolean' ? val : fallback;
}

function readNumber(obj: Record<string, unknown>, key: string, fallback = 0): number {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function readOptionalPositiveTimestamp(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return Math.trunc(val);
  }
  return null;
}

function readOptionalNonNegNumber(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return Math.trunc(val);
  }
  return null;
}

function normalizePlayer(raw: unknown, fallbackSessionId: string): MultiplayerPlayerView | null {
  if (!isRecord(raw)) {
    return null;
  }
  const sessionId = readString(raw, 'sessionId', fallbackSessionId);
  const userId = readString(raw, 'userId', '');
  const username = readString(raw, 'username', userId || sessionId || 'Player');
  const solved = readBoolean(raw, 'solved', false);
  const finishedAtMs = readOptionalPositiveTimestamp(raw, 'finishedAtMs');
  const durationMs =
    solved || finishedAtMs !== null ? readOptionalNonNegNumber(raw, 'durationMs') : null;

  return {
    sessionId,
    userId,
    username,
    connected: readBoolean(raw, 'connected', true),
    ready: readBoolean(raw, 'ready', false),
    moveCount: Math.max(0, Math.trunc(readNumber(raw, 'moveCount', 0))),
    undoCount: Math.max(0, Math.trunc(readNumber(raw, 'undoCount', 0))),
    progressBps: Math.max(0, Math.min(10_000, Math.trunc(readNumber(raw, 'progressBps', 0)))),
    solved,
    finishedAtMs,
    durationMs,
  };
}

function extractPlayersFromMapLike(rawPlayers: unknown): MultiplayerPlayerView[] {
  const result: MultiplayerPlayerView[] = [];
  if (!rawPlayers) {
    return result;
  }

  // Supports @colyseus/schema MapSchema, native Map, or plain Record<string, unknown>
  if (isRecord(rawPlayers) && typeof rawPlayers.forEach === 'function') {
    const forEachFn = rawPlayers.forEach as (
      cb: (value: unknown, key: string) => void,
    ) => void;
    forEachFn.call(rawPlayers, (value: unknown, key: string) => {
      const normalized = normalizePlayer(value, String(key));
      if (normalized) {
        result.push(normalized);
      }
    });
    return result;
  }

  if (isRecord(rawPlayers)) {
    for (const [key, value] of Object.entries(rawPlayers)) {
      const normalized = normalizePlayer(value, key);
      if (normalized) {
        result.push(normalized);
      }
    }
  }

  return result;
}

/**
 * Normalizes Colyseus `@colyseus/schema` synchronized `room.state` into an immutable UI snapshot.
 */
export function normalizeRoomState(
  rawState: unknown,
  fallbackRoomId = '',
): MultiplayerRoomStateView {
  const obj = isRecord(rawState) ? rawState : {};
  const phaseParsed = MultiplayerPhaseSchema.safeParse(obj.phase);
  const modeParsed = MultiplayerModeSchema.safeParse(obj.mode);
  const rawHost = readString(obj, 'hostUserId', '');

  return {
    roomId: readString(obj, 'roomId', fallbackRoomId) || fallbackRoomId,
    phase: phaseParsed.success ? phaseParsed.data : 'waiting',
    mode: modeParsed.success ? modeParsed.data : 'first_to_solve',
    maxPlayers: Math.max(2, Math.trunc(readNumber(obj, 'maxPlayers', MAX_MULTIPLAYER_PLAYERS))),
    maxUndoCount: Math.max(
      0,
      Math.trunc(readNumber(obj, 'maxUndoCount', DEFAULT_COMPETITIVE_MAX_UNDO_COUNT)),
    ),
    timeLimitMs: Math.max(1_000, Math.trunc(readNumber(obj, 'timeLimitMs', 120_000))),
    allowProgressTiebreak: readBoolean(obj, 'allowProgressTiebreak', false),
    isPrivate: readBoolean(obj, 'isPrivate', false),
    levelVersionId: readString(obj, 'levelVersionId', ''),
    levelTitle: readString(obj, 'levelTitle', ''),
    hostUserId: rawHost.length > 0 ? rawHost : null,
    matchNumber: Math.max(1, Math.trunc(readNumber(obj, 'matchNumber', 1))),
    startedAtMs: readOptionalPositiveTimestamp(obj, 'startedAtMs'),
    countdownEndsAtMs: readOptionalPositiveTimestamp(obj, 'countdownEndsAtMs'),
    endsAtMs: readOptionalPositiveTimestamp(obj, 'endsAtMs'),
    players: extractPlayersFromMapLike(obj.players),
  };
}

const SERVER_EVENT_TYPES = [
  'room_sync',
  'match_start',
  'action_applied',
  'opponent_miniboard_patch',
  'action_rejected',
  'player_finished',
  'match_finished',
  'rematch_reset',
] as const;

type ServerEventChannel = (typeof SERVER_EVENT_TYPES)[number];

interface EarlyMessageEntry {
  readonly channel: ServerEventChannel;
  readonly payload: unknown;
}

interface EarlyMessageBuffer {
  readonly queue: EarlyMessageEntry[];
  readonly unsubs: Array<() => void>;
}

const earlyMessageBuffers = new WeakMap<ColyseusRoomLike, EarlyMessageBuffer>();

/**
 * Registers temporary listeners synchronously as soon as a Colyseus room resolves
 * so early server messages (such as `room_sync` emitted inside `onJoin`) are buffered
 * until `bindRoom` attaches the application callbacks.
 */
export function attachEarlyMessageBuffer(room: ColyseusRoomLike): ColyseusRoomLike {
  if (earlyMessageBuffers.has(room)) {
    return room;
  }
  const queue: EarlyMessageEntry[] = [];
  const unsubs: Array<() => void> = [];

  for (const channel of SERVER_EVENT_TYPES) {
    const unsub = room.onMessage(channel, (payload: unknown) => {
      queue.push({ channel, payload });
    });
    if (typeof unsub === 'function') {
      unsubs.push(unsub);
    }
  }

  earlyMessageBuffers.set(room, { queue, unsubs });
  return room;
}

function clearEarlyMessageBuffer(room: ColyseusRoomLike): EarlyMessageEntry[] {
  const buffer = earlyMessageBuffers.get(room);
  if (!buffer) {
    return [];
  }
  earlyMessageBuffers.delete(room);
  for (const unsub of buffer.unsubs) {
    try {
      unsub();
    } catch {
      // Ignore cleanup errors on already-closed rooms
    }
  }
  return buffer.queue;
}

function dispatchServerEvent(
  channel: ServerEventChannel,
  rawPayload: unknown,
  callbacks: MultiplayerSessionCallbacks,
): void {
  const candidate =
    isRecord(rawPayload) && typeof rawPayload.type === 'string'
      ? rawPayload
      : isRecord(rawPayload)
        ? { ...rawPayload, type: channel }
        : rawPayload;

  const parsed = WsServerEventSchema.safeParse(candidate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    callbacks.onProtocolWarning?.(
      `Ignored malformed "${channel}" event: ${issue?.message ?? 'invalid payload'}`,
    );
    return;
  }

  const event = parsed.data;
  switch (event.type) {
    case 'room_sync':
      callbacks.onRoomSync?.(event);
      break;
    case 'match_start':
      callbacks.onMatchStart?.(event);
      break;
    case 'action_applied':
      callbacks.onActionApplied?.(event);
      break;
    case 'opponent_miniboard_patch':
      callbacks.onOpponentMiniBoardPatch?.(event);
      break;
    case 'action_rejected':
      callbacks.onActionRejected?.(event);
      break;
    case 'player_finished':
      callbacks.onPlayerFinished?.(event);
      break;
    case 'match_finished':
      callbacks.onMatchFinished?.(event);
      break;
    case 'rematch_reset':
      callbacks.onRematchReset?.(event);
      break;
  }
}

export interface ParaboxMultiplayerClientOptions {
  readonly serverUrl?: string;
  readonly token?: string;
  readonly fetchImpl?: typeof fetch;
  readonly sdkFactory?: (endpoint: string) => ColyseusSdkLike;
}

function defaultSdkFactory(endpoint: string): ColyseusSdkLike {
  const sdk = new Client(endpoint);
  return {
    auth: sdk.auth,
    create: (roomName, options) =>
      sdk
        .create(roomName, options)
        .then((room) => attachEarlyMessageBuffer(room as unknown as ColyseusRoomLike)),
    joinById: (roomId, options) =>
      sdk
        .joinById(roomId, options)
        .then((room) => attachEarlyMessageBuffer(room as unknown as ColyseusRoomLike)),
  };
}

export class ParaboxMultiplayerClient {
  private readonly serverUrl: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sdkFactory: (endpoint: string) => ColyseusSdkLike;

  constructor(options: ParaboxMultiplayerClientOptions = {}) {
    this.serverUrl = (options.serverUrl ?? getDefaultMultiplayerUrl()).trim().replace(/\/+$/, '');
    this.token = (options.token ?? '').trim();
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.sdkFactory = options.sdkFactory ?? defaultSdkFactory;
  }

  public getServerUrl(): string {
    return this.serverUrl;
  }

  public getHttpBaseUrl(): string {
    return toHttpDiscoveryUrl(this.serverUrl);
  }

  public hasToken(): boolean {
    return this.token.length > 0;
  }

  private async fetchJson<T>(path: string, validate: (data: unknown) => T): Promise<T> {
    const url = `${this.getHttpBaseUrl()}${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (this.token.length > 0) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, { method: 'GET', headers });
    } catch (err) {
      throw new ParaboxMultiplayerError(
        err instanceof Error ? err.message : 'Unable to reach multiplayer server.',
        'NETWORK_ERROR',
      );
    }

    let payload: unknown = null;
    try {
      const text = await response.text();
      payload = text.trim().length > 0 ? JSON.parse(text) : null;
    } catch {
      throw new ParaboxMultiplayerError(
        `Invalid JSON returned by ${path} (HTTP ${response.status}).`,
        'INVALID_RESPONSE',
        response.status,
      );
    }

    if (!response.ok) {
      const errMsg =
        isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === 'string'
          ? payload.error.message
          : `Multiplayer server returned HTTP ${response.status}.`;
      throw new ParaboxMultiplayerError(errMsg, 'HTTP_ERROR', response.status);
    }

    return validate(payload);
  }

  private parseSchema<T>(schema: SafeParseSchema<T>, data: unknown, label: string): T {
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const detail = firstIssue
        ? `${firstIssue.path.join('.') || '<root>'}: ${firstIssue.message}`
        : 'schema mismatch';
      throw new ParaboxMultiplayerError(
        `Invalid ${label} response (${detail}).`,
        'INVALID_RESPONSE',
      );
    }
    return parsed.data;
  }

  public async checkHealth(): Promise<HealthResponse> {
    return this.fetchJson('/health', (data) =>
      this.parseSchema(HealthResponseSchema, data, 'health'),
    );
  }

  public async listVerifiedLevels(): Promise<VerifiedLevelOption[]> {
    return this.fetchJson('/levels', (data) => {
      if (!isRecord(data) || !Array.isArray(data.items)) {
        throw new ParaboxMultiplayerError(
          'Invalid /levels response: expected { items: [...] }.',
          'INVALID_RESPONSE',
        );
      }
      return data.items.map((item, idx) =>
        this.parseSchema(VerifiedLevelOptionSchema, item, `verified level[${idx}]`),
      );
    });
  }

  public async listPublicRooms(): Promise<MultiplayerRoomSummary[]> {
    return this.fetchJson('/rooms', (data) => {
      if (!isRecord(data) || !Array.isArray(data.items)) {
        throw new ParaboxMultiplayerError(
          'Invalid /rooms response: expected { items: [...] }.',
          'INVALID_RESPONSE',
        );
      }
      return data.items.map((item, idx) =>
        this.parseSchema(MultiplayerRoomSummarySchema, item, `public room[${idx}]`),
      );
    });
  }

  public async requestGuestToken(
    username: string,
    clientId?: string,
  ): Promise<GuestTokenResponse> {
    const trimmedName = username.trim();
    const trimmedClientId = clientId?.trim();
    const requestPayload = {
      username: trimmedName,
      ...(trimmedClientId && trimmedClientId.length > 0 ? { clientId: trimmedClientId } : {}),
    };

    const parsedRequest = GuestTokenRequestSchema.safeParse(requestPayload);
    if (!parsedRequest.success) {
      const firstIssue = parsedRequest.error.issues[0];
      throw new ParaboxMultiplayerError(
        firstIssue?.message ?? 'Invalid guest nickname.',
        'VALIDATION_ERROR',
      );
    }

    const url = `${this.getHttpBaseUrl()}/guest-token`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(parsedRequest.data),
      });
    } catch (err) {
      throw new ParaboxMultiplayerError(
        err instanceof Error ? err.message : 'Unable to reach multiplayer server.',
        'NETWORK_ERROR',
      );
    }

    let payload: unknown = null;
    try {
      const text = await response.text();
      payload = text.trim().length > 0 ? JSON.parse(text) : null;
    } catch {
      throw new ParaboxMultiplayerError(
        `Invalid JSON returned by /guest-token (HTTP ${response.status}).`,
        'INVALID_RESPONSE',
        response.status,
      );
    }

    if (!response.ok) {
      const errMsg =
        isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === 'string'
          ? payload.error.message
          : `Guest authentication failed (HTTP ${response.status}).`;
      const errCode =
        isRecord(payload) && isRecord(payload.error) && typeof payload.error.code === 'string'
          ? payload.error.code
          : 'HTTP_ERROR';
      throw new ParaboxMultiplayerError(errMsg, errCode, response.status);
    }

    return this.parseSchema(GuestTokenResponseSchema, payload, 'guest token');
  }

  private createSdkClient(overrideToken?: string): { sdk: ColyseusSdkLike; effectiveToken: string } {
    const effectiveToken = (overrideToken ?? this.token).trim();
    const sdk = this.sdkFactory(this.serverUrl);
    sdk.auth.token = effectiveToken.length > 0 ? effectiveToken : undefined;
    return { sdk, effectiveToken };
  }

  public async createRoom(
    options: Partial<MultiplayerJoinCreateOptions>,
    overrideToken?: string,
  ): Promise<ColyseusRoomLike> {
    const parsed = MultiplayerJoinCreateOptionsSchema.safeParse(options);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw new ParaboxMultiplayerError(
        `Invalid room options: ${first ? first.message : 'validation failed'}`,
        'VALIDATION_ERROR',
      );
    }

    const { sdk, effectiveToken } = this.createSdkClient(overrideToken);
    if (effectiveToken.length === 0) {
      throw new ParaboxMultiplayerError(
        'JWT access token is required to create a multiplayer room.',
        'UNAUTHORIZED',
      );
    }

    const payload: Record<string, unknown> = {
      ...parsed.data,
      token: effectiveToken,
    };

    try {
      return await sdk
        .create(MULTIPLAYER_ROOM_NAME, payload)
        .then((room) => attachEarlyMessageBuffer(room));
    } catch (err) {
      throw new ParaboxMultiplayerError(
        err instanceof Error ? err.message : 'Failed to create multiplayer room.',
        'CREATE_ROOM_FAILED',
      );
    }
  }

  public async joinRoomById(roomId: string, overrideToken?: string): Promise<ColyseusRoomLike> {
    const trimmedRoomId = roomId.trim();
    if (trimmedRoomId.length === 0) {
      throw new ParaboxMultiplayerError('Room ID is required.', 'VALIDATION_ERROR');
    }

    const { sdk, effectiveToken } = this.createSdkClient(overrideToken);
    if (effectiveToken.length === 0) {
      throw new ParaboxMultiplayerError(
        'JWT access token is required to join a multiplayer room.',
        'UNAUTHORIZED',
      );
    }

    try {
      return await sdk
        .joinById(trimmedRoomId, { token: effectiveToken })
        .then((room) => attachEarlyMessageBuffer(room));
    } catch (err) {
      throw new ParaboxMultiplayerError(
        err instanceof Error ? err.message : `Failed to join room "${trimmedRoomId}".`,
        'JOIN_ROOM_FAILED',
      );
    }
  }

  public bindRoom(room: ColyseusRoomLike, callbacks: MultiplayerSessionCallbacks): () => void {
    const cleanups: Array<() => void> = [];
    const bufferedEarlyMessages = clearEarlyMessageBuffer(room);

    const stateHandler = (rawState: unknown) => {
      callbacks.onStateChange?.(normalizeRoomState(rawState, room.roomId));
    };
    room.onStateChange(stateHandler);
    cleanups.push(() => {
      room.onStateChange.remove?.(stateHandler);
    });

    if (room.state !== undefined) {
      callbacks.onStateChange?.(normalizeRoomState(room.state, room.roomId));
    }

    for (const channel of SERVER_EVENT_TYPES) {
      const unsub = room.onMessage(channel, (rawPayload: unknown) => {
        dispatchServerEvent(channel, rawPayload, callbacks);
      });

      if (typeof unsub === 'function') {
        cleanups.push(unsub);
      }
    }

    for (const entry of bufferedEarlyMessages) {
      dispatchServerEvent(entry.channel, entry.payload, callbacks);
    }

    const dropHandler = (code: number, reason?: string) => {
      callbacks.onDrop?.(code, reason);
    };
    room.onDrop(dropHandler);
    cleanups.push(() => {
      room.onDrop.remove?.(dropHandler);
    });

    const reconnectHandler = () => {
      callbacks.onReconnect?.();
    };
    room.onReconnect(reconnectHandler);
    cleanups.push(() => {
      room.onReconnect.remove?.(reconnectHandler);
    });

    const leaveHandler = (code: number, reason?: string) => {
      callbacks.onLeave?.({
        code,
        ...(reason !== undefined ? { reason } : {}),
        failedToReconnect: code === CloseCode.FAILED_TO_RECONNECT,
      });
    };
    room.onLeave(leaveHandler);
    cleanups.push(() => {
      room.onLeave.remove?.(leaveHandler);
    });

    const errorHandler = (code: number, message?: string) => {
      callbacks.onError?.(code, message);
    };
    room.onError(errorHandler);
    cleanups.push(() => {
      room.onError.remove?.(errorHandler);
    });

    return () => {
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore teardown errors from already-closed room instances
        }
      }
    };
  }

  public sendClientMessage(room: ColyseusRoomLike, message: WsClientMessage): void {
    const parsed = WsClientMessageSchema.safeParse(message);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ParaboxMultiplayerError(
        `Invalid outbound WS message: ${issue?.message ?? 'schema error'}`,
        'VALIDATION_ERROR',
      );
    }
    room.send(parsed.data.type, parsed.data);
  }

  public sendReady(room: ColyseusRoomLike, ready: boolean): void {
    this.sendClientMessage(room, { type: 'ready', ready });
  }

  public sendMove(room: ColyseusRoomLike, seq: number, direction: Direction): void {
    this.sendClientMessage(room, { type: 'move', seq, direction });
  }

  public sendUndo(room: ColyseusRoomLike, seq: number): void {
    this.sendClientMessage(room, { type: 'undo', seq });
  }

  public sendReset(room: ColyseusRoomLike, seq: number): void {
    this.sendClientMessage(room, { type: 'reset', seq });
  }

  public sendRematch(room: ColyseusRoomLike): void {
    this.sendClientMessage(room, { type: 'rematch' });
  }

  public sendSelectLevel(
    room: ColyseusRoomLike,
    selection: { readonly levelVersionId?: string; readonly random?: boolean },
  ): void {
    const msg: WsClientMessage = {
      type: 'select_level',
      ...(selection.levelVersionId !== undefined
        ? { levelVersionId: selection.levelVersionId }
        : {}),
      ...(selection.random !== undefined ? { random: selection.random } : {}),
    };
    this.sendClientMessage(room, msg);
  }

  public async leaveRoom(room: ColyseusRoomLike, consented = true): Promise<void> {
    clearEarlyMessageBuffer(room);
    try {
      await room.leave(consented);
    } catch {
      // Ignore errors when leaving an already disconnected room
    }
  }
}
