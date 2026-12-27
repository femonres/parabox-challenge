import { Client, type Room } from '@colyseus/sdk';
import {
  MULTIPLAYER_ROOM_NAME,
  WsActionAppliedEventSchema,
  WsActionRejectedEventSchema,
  WsMatchFinishedEventSchema,
  WsMatchStartEventSchema,
  WsOpponentMiniBoardPatchEventSchema,
  WsPlayerFinishedEventSchema,
  WsRematchResetEventSchema,
  WsRoomSyncEventSchema,
  type Direction,
  type WsActionAppliedEvent,
  type WsActionRejectedEvent,
  type WsMatchFinishedEvent,
  type WsMatchStartEvent,
  type WsOpponentMiniBoardPatchEvent,
  type WsPlayerFinishedEvent,
  type WsRematchResetEvent,
  type WsRoomSyncEvent,
} from '@parabox/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildPersistedRoomKey,
  createMultiplayerServer,
  InMemoryMultiplayerRepository,
  MULTIPLAYER_SEED_IDS,
  signMultiplayerTestJwt,
  type MultiplayerServerHandle,
} from '../index.js';

const TEST_SECRET = 'e2e-test-only-colyseus-secret-32bytes-ok!';
const LEVEL_1_SOLUTION: ReadonlyArray<Direction> = ['RIGHT', 'RIGHT', 'RIGHT', 'LEFT', 'LEFT', 'LEFT'];

interface RoomCollector {
  readonly roomSyncs: WsRoomSyncEvent[];
  readonly matchStarts: WsMatchStartEvent[];
  readonly actionsApplied: WsActionAppliedEvent[];
  readonly actionsRejected: WsActionRejectedEvent[];
  readonly miniBoardPatches: WsOpponentMiniBoardPatchEvent[];
  readonly playerFinishes: WsPlayerFinishedEvent[];
  readonly matchFinishes: WsMatchFinishedEvent[];
  readonly rematchResets: WsRematchResetEvent[];
}

function attachCollector(room: Room): RoomCollector {
  const collector: RoomCollector = {
    roomSyncs: [],
    matchStarts: [],
    actionsApplied: [],
    actionsRejected: [],
    miniBoardPatches: [],
    playerFinishes: [],
    matchFinishes: [],
    rematchResets: [],
  };

  room.onMessage('room_sync', (payload: unknown) => {
    collector.roomSyncs.push(WsRoomSyncEventSchema.parse(payload));
  });
  room.onMessage('match_start', (payload: unknown) => {
    collector.matchStarts.push(WsMatchStartEventSchema.parse(payload));
  });
  room.onMessage('action_applied', (payload: unknown) => {
    collector.actionsApplied.push(WsActionAppliedEventSchema.parse(payload));
  });
  room.onMessage('action_rejected', (payload: unknown) => {
    collector.actionsRejected.push(WsActionRejectedEventSchema.parse(payload));
  });
  room.onMessage('opponent_miniboard_patch', (payload: unknown) => {
    collector.miniBoardPatches.push(WsOpponentMiniBoardPatchEventSchema.parse(payload));
  });
  room.onMessage('player_finished', (payload: unknown) => {
    collector.playerFinishes.push(WsPlayerFinishedEventSchema.parse(payload));
  });
  room.onMessage('match_finished', (payload: unknown) => {
    collector.matchFinishes.push(WsMatchFinishedEventSchema.parse(payload));
  });
  room.onMessage('rematch_reset', (payload: unknown) => {
    collector.rematchResets.push(WsRematchResetEventSchema.parse(payload));
  });

  return collector;
}

async function waitFor(
  predicate: () => boolean,
  label: string,
  timeoutMs = 3_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

describe('ParaboxRoom multi-client lifecycle E2E', () => {
  let serverHandle: MultiplayerServerHandle | null = null;
  let repo: InMemoryMultiplayerRepository;
  let port = 0;
  let activeRooms: Room[] = [];

  async function bootServer(overrides?: {
    countdownMs?: number;
    graceSeconds?: number;
    miniBoardIntervalMs?: number;
    random?: () => number;
  }): Promise<void> {
    repo = new InMemoryMultiplayerRepository({ seed: true });
    serverHandle = createMultiplayerServer({
      repository: repo,
      jwtSecret: TEST_SECRET,
      port: 0,
      host: '127.0.0.1',
      countdownMs: overrides?.countdownMs ?? 80,
      graceSeconds: overrides?.graceSeconds ?? 1,
      miniBoardIntervalMs: overrides?.miniBoardIntervalMs ?? 50,
      corsOrigins: ['http://127.0.0.1:5173'],
      corsAllowLan: true,
      ...(overrides?.random !== undefined ? { random: overrides.random } : {}),
    });
    port = await serverHandle.listen(0, '127.0.0.1');
  }

  function makeClient(): Client {
    return new Client(`http://127.0.0.1:${port}`);
  }

  async function tokenFor(userId: string): Promise<string> {
    return signMultiplayerTestJwt(userId, TEST_SECRET);
  }

  afterEach(async () => {
    for (const room of activeRooms) {
      try {
        await room.leave(true);
      } catch {
        // Room may already be closed/left.
      }
    }
    activeRooms = [];
    if (serverHandle) {
      await serverHandle.shutdown();
      serverHandle = null;
    }
  });

  it('exposes /health, /levels, and /rooms while hiding private rooms', async () => {
    await bootServer();
    const aliceToken = await tokenFor(MULTIPLAYER_SEED_IDS.aliceId);
    const bobToken = await tokenFor(MULTIPLAYER_SEED_IDS.bobId);

    const healthRes = await fetch(`http://127.0.0.1:${port}/health`, {
      headers: { Origin: 'http://192.168.1.99:5173' },
    });
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('access-control-allow-origin')).toBe('http://192.168.1.99:5173');
    const health = (await healthRes.json()) as Record<string, unknown>;
    expect(health).toMatchObject({
      status: 'ok',
      service: '@parabox/multiplayer',
      storage: 'memory',
    });

    const levelsRes = await fetch(`http://127.0.0.1:${port}/levels`);
    expect(levelsRes.status).toBe(200);
    const levelsJson = (await levelsRes.json()) as { items: Array<{ levelVersionId: string }> };
    const ids = levelsJson.items.map((l) => l.levelVersionId);
    expect(ids).toContain(MULTIPLAYER_SEED_IDS.version1Id);
    expect(ids).toContain(MULTIPLAYER_SEED_IDS.version2Id);
    expect(ids).not.toContain(MULTIPLAYER_SEED_IDS.version3Id);
    expect(ids).not.toContain(MULTIPLAYER_SEED_IDS.version4ArchivedId);

    const aliceClient = makeClient();
    aliceClient.auth.token = aliceToken;
    const publicRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'first_to_solve',
      maxPlayers: 4,
      isPrivate: false,
    });
    activeRooms.push(publicRoom);

    const bobClient = makeClient();
    bobClient.auth.token = bobToken;
    const privateRoom = await bobClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'first_to_solve',
      maxPlayers: 2,
      isPrivate: true,
    });
    activeRooms.push(privateRoom);

    const roomsRes = await fetch(`http://127.0.0.1:${port}/rooms`);
    expect(roomsRes.status).toBe(200);
    const roomsJson = (await roomsRes.json()) as { items: Array<{ roomId: string; isPrivate: boolean }> };
    expect(roomsJson.items.some((r) => r.roomId === publicRoom.roomId)).toBe(true);
    expect(roomsJson.items.some((r) => r.roomId === privateRoom.roomId)).toBe(false);
    expect(roomsJson.items.every((r) => r.isPrivate === false)).toBe(true);
  });

  it('enforces JWT auth, duplicate-user rejection, maxPlayers (MP-01), and no spectators during playing (MP-05)', async () => {
    await bootServer({ countdownMs: 60 });
    const aliceToken = await tokenFor(MULTIPLAYER_SEED_IDS.aliceId);
    const bobToken = await tokenFor(MULTIPLAYER_SEED_IDS.bobId);
    const carolToken = await tokenFor(MULTIPLAYER_SEED_IDS.carolId);

    // No token -> rejected
    const anonClient = makeClient();
    await expect(
      anonClient.create(MULTIPLAYER_ROOM_NAME, { levelVersionId: MULTIPLAYER_SEED_IDS.version1Id }),
    ).rejects.toThrow();

    // Invalid token -> rejected
    const badClient = makeClient();
    badClient.auth.token = 'invalid.jwt.value';
    await expect(
      badClient.create(MULTIPLAYER_ROOM_NAME, { levelVersionId: MULTIPLAYER_SEED_IDS.version1Id }),
    ).rejects.toThrow();

    // Create 2-player room with Alice
    const aliceClient = makeClient();
    aliceClient.auth.token = aliceToken;
    const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'first_to_solve',
      maxPlayers: 2,
    });
    activeRooms.push(aliceRoom);
    const aliceCol = attachCollector(aliceRoom);
    await waitFor(() => aliceCol.roomSyncs.length >= 1, 'alice initial sync');

    // Duplicate user rejected
    const aliceDupClient = makeClient();
    aliceDupClient.auth.token = aliceToken;
    await expect(aliceDupClient.joinById(aliceRoom.roomId)).rejects.toThrow();

    // Bob joins -> room reaches maxPlayers (2)
    const bobClient = makeClient();
    bobClient.auth.token = bobToken;
    const bobRoom = await bobClient.joinById(aliceRoom.roomId);
    activeRooms.push(bobRoom);
    const bobCol = attachCollector(bobRoom);

    // Carol rejected because room is full
    const carolClient = makeClient();
    carolClient.auth.token = carolToken;
    await expect(carolClient.joinById(aliceRoom.roomId)).rejects.toThrow();

    // Start match -> verify no join allowed while playing (MP-05)
    aliceRoom.send('ready', { ready: true });
    bobRoom.send('ready', { ready: true });
    await waitFor(
      () => aliceCol.matchStarts.length === 1 && bobCol.matchStarts.length === 1,
      'match start',
    );
    await expect(carolClient.joinById(aliceRoom.roomId)).rejects.toThrow();
  });

  it('enforces host-only select_level (MP-07) including unverified rejection and random pick', async () => {
    await bootServer({ random: () => 0.99 });
    const aliceToken = await tokenFor(MULTIPLAYER_SEED_IDS.aliceId);
    const bobToken = await tokenFor(MULTIPLAYER_SEED_IDS.bobId);

    const aliceClient = makeClient();
    aliceClient.auth.token = aliceToken;
    const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'first_to_solve',
      maxPlayers: 4,
    });
    activeRooms.push(aliceRoom);
    const aliceCol = attachCollector(aliceRoom);

    const bobClient = makeClient();
    bobClient.auth.token = bobToken;
    const bobRoom = await bobClient.joinById(aliceRoom.roomId);
    activeRooms.push(bobRoom);
    const bobCol = attachCollector(bobRoom);

    // Non-host attempt rejected
    bobRoom.send('select_level', { type: 'select_level', levelVersionId: MULTIPLAYER_SEED_IDS.version2Id });
    await waitFor(() => bobCol.actionsRejected.length >= 1, 'bob NOT_HOST rejection');
    expect(bobCol.actionsRejected[0]?.reason).toBe('NOT_HOST');

    // Host attempt with unverified level rejected
    aliceRoom.send('select_level', { levelVersionId: MULTIPLAYER_SEED_IDS.version3Id });
    await waitFor(() => aliceCol.actionsRejected.length >= 1, 'LEVEL_NOT_VERIFIED rejection');
    expect(aliceCol.actionsRejected[0]?.reason).toBe('LEVEL_NOT_VERIFIED');

    // Host marks ready, then selects random level (random=0.99 -> version2Id) -> resets ready to false
    aliceRoom.send('ready', { ready: true });
    await waitFor(() => {
      const aliceState = [...aliceRoom.state.players.values()].find(
        (p: { userId: string; ready: boolean }) => p.userId === MULTIPLAYER_SEED_IDS.aliceId,
      );
      return aliceState?.ready === true;
    }, 'alice ready true');

    const prevSyncCount = aliceCol.roomSyncs.length;
    aliceRoom.send('select_level', { random: true });
    await waitFor(() => aliceCol.roomSyncs.length > prevSyncCount, 'alice sync after random select');
    expect(aliceCol.roomSyncs.at(-1)?.levelVersionId).toBe(MULTIPLAYER_SEED_IDS.version2Id);
    expect(aliceRoom.state.levelVersionId).toBe(MULTIPLAYER_SEED_IDS.version2Id);
    await waitFor(() => {
      const aliceState = [...aliceRoom.state.players.values()].find(
        (p: { userId: string; ready: boolean }) => p.userId === MULTIPLAYER_SEED_IDS.aliceId,
      );
      return aliceState?.ready === false;
    }, 'alice ready reset after level change');
  });

  it('plays a complete 3-player first_to_solve match with mini-board patches (MP-02) and anti-cheat rejections', async () => {
    await bootServer({ countdownMs: 60, miniBoardIntervalMs: 40 });
    const aliceClient = makeClient();
    aliceClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.aliceId);
    const bobClient = makeClient();
    bobClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.bobId);
    const carolClient = makeClient();
    carolClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.carolId);

    const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'first_to_solve',
      maxPlayers: 3,
      maxUndoCount: 1,
    });
    const bobRoom = await bobClient.joinById(aliceRoom.roomId);
    const carolRoom = await carolClient.joinById(aliceRoom.roomId);
    activeRooms.push(aliceRoom, bobRoom, carolRoom);

    const aliceCol = attachCollector(aliceRoom);
    const bobCol = attachCollector(bobRoom);
    const carolCol = attachCollector(carolRoom);

    // Toggle ready & verify countdown cancellation works
    aliceRoom.send('ready', { ready: true });
    bobRoom.send('ready', { ready: true });
    carolRoom.send('ready', { ready: true });
    await waitFor(() => aliceRoom.state.phase === 'countdown', 'countdown phase');
    carolRoom.send('ready', { ready: false });
    await waitFor(() => aliceRoom.state.phase === 'waiting', 'countdown cancelled back to waiting');

    // Start match for real
    carolRoom.send('ready', { ready: true });
    await waitFor(
      () =>
        aliceCol.matchStarts.length === 1 &&
        bobCol.matchStarts.length === 1 &&
        carolCol.matchStarts.length === 1,
      'all 3 match starts',
    );

    // Anti-cheat tests for Bob: wall block, out-of-order seq, undo limit reached
    bobRoom.send('move', { seq: 0, direction: 'UP' }); // valid
    await waitFor(() => bobCol.actionsApplied.length === 1, 'bob move 0 applied');
    bobRoom.send('move', { seq: 0, direction: 'DOWN' }); // OUT_OF_ORDER_SEQ
    bobRoom.send('move', { seq: 1, direction: 'UP' }); // BLOCKED_BY_WALL at (1,0)
    bobRoom.send('undo', { seq: 2 }); // accepted (1/1 undo)
    bobRoom.send('move', { seq: 3, direction: 'UP' }); // valid
    bobRoom.send('undo', { seq: 4 }); // UNDO_LIMIT_REACHED (maxUndoCount: 1)

    await waitFor(() => bobCol.actionsRejected.length >= 3, 'bob rejections');
    expect(bobCol.actionsRejected.map((r) => r.reason)).toEqual([
      'OUT_OF_ORDER_SEQ',
      'BLOCKED_BY_WALL',
      'UNDO_LIMIT_REACHED',
    ]);

    // Alice solves Level 1 in 6 moves
    for (let i = 0; i < LEVEL_1_SOLUTION.length; i += 1) {
      aliceRoom.send('move', { seq: i, direction: LEVEL_1_SOLUTION[i]! });
    }

    await waitFor(() => aliceCol.playerFinishes.length === 1, 'alice player_finished');
    await waitFor(
      () =>
        aliceCol.matchFinishes.length === 1 &&
        bobCol.matchFinishes.length === 1 &&
        carolCol.matchFinishes.length === 1,
      'all clients match_finished',
    );

    // Mini-board patches delivered to opponents only (never back to Alice for Alice's own moves)
    await waitFor(() => bobCol.miniBoardPatches.length >= 1, 'bob got mini-board patch');
    expect(bobCol.miniBoardPatches.some((p) => p.userId === MULTIPLAYER_SEED_IDS.aliceId)).toBe(true);
    expect(aliceCol.miniBoardPatches.every((p) => p.userId !== MULTIPLAYER_SEED_IDS.aliceId)).toBe(true);

    const finished = aliceCol.matchFinishes[0]!;
    expect(finished.isNullMatch).toBe(false);
    expect(finished.reason).toBe('solved');
    expect(finished.standings[0]).toMatchObject({
      userId: MULTIPLAYER_SEED_IDS.aliceId,
      rank: 1,
      outcome: 'win',
      moveCount: 6,
    });

    // Persisted in repository
    await waitFor(() => repo.listMatches().some((m) => m.status === 'finished'), 'persisted finished match');
    const saved = await repo.getMatchByRoomKey(aliceRoom.roomId);
    expect(saved?.status).toBe('finished');
    expect(saved?.mode).toBe('first_to_solve');
    expect(repo.getParticipantsByMatchId(saved!.id)).toHaveLength(3);
  });

  it('competitive_moves: rewards fewer moves even if finishing second, and supports rematch (MP-06)', async () => {
    await bootServer({ countdownMs: 50, miniBoardIntervalMs: 40 });
    const aliceClient = makeClient();
    aliceClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.aliceId);
    const bobClient = makeClient();
    bobClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.bobId);

    const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'competitive_moves',
      maxPlayers: 2,
      timeLimitMs: 10_000,
    });
    const bobRoom = await bobClient.joinById(aliceRoom.roomId);
    activeRooms.push(aliceRoom, bobRoom);

    const aliceCol = attachCollector(aliceRoom);
    const bobCol = attachCollector(bobRoom);

    aliceRoom.send('ready', { ready: true });
    bobRoom.send('ready', { ready: true });
    await waitFor(() => aliceCol.matchStarts.length === 1, 'match 1 start');

    // Alice solves FIRST but with 8 moves (UP, DOWN + 6)
    const aliceInputs: Direction[] = ['UP', 'DOWN', ...LEVEL_1_SOLUTION];
    for (let i = 0; i < aliceInputs.length; i += 1) {
      aliceRoom.send('move', { seq: i, direction: aliceInputs[i]! });
    }
    await waitFor(() => aliceCol.playerFinishes.length === 1, 'alice finished first');
    expect(aliceCol.matchFinishes.length).toBe(0); // match waits for Bob or timeout

    // Bob solves SECOND with 6 optimal moves -> Bob wins!
    for (let i = 0; i < LEVEL_1_SOLUTION.length; i += 1) {
      bobRoom.send('move', { seq: i, direction: LEVEL_1_SOLUTION[i]! });
    }
    await waitFor(() => aliceCol.matchFinishes.length === 1, 'match 1 finished');

    const m1 = aliceCol.matchFinishes[0]!;
    expect(m1.reason).toBe('all_solved');
    expect(m1.standings[0]).toMatchObject({
      userId: MULTIPLAYER_SEED_IDS.bobId,
      rank: 1,
      outcome: 'win',
      moveCount: 6,
    });
    expect(m1.standings[1]).toMatchObject({
      userId: MULTIPLAYER_SEED_IDS.aliceId,
      rank: 2,
      outcome: 'loss',
      moveCount: 8,
    });

    // Non-host rematch rejected
    bobRoom.send('rematch', {});
    await waitFor(
      () => bobCol.actionsRejected.some((r) => r.reason === 'NOT_HOST'),
      'bob rematch NOT_HOST',
    );

    // Host triggers rematch (MP-06) -> matchNumber increments to 2
    aliceRoom.send('rematch', {});
    await waitFor(
      () => aliceCol.rematchResets.length === 1 && bobCol.rematchResets.length === 1,
      'rematch reset',
    );
    expect(aliceCol.rematchResets[0]?.matchNumber).toBe(2);
    expect(aliceRoom.state.matchNumber).toBe(2);
    expect(aliceRoom.state.phase).toBe('waiting');

    // Ready up and play match #2
    aliceRoom.send('ready', { ready: true });
    bobRoom.send('ready', { ready: true });
    await waitFor(() => aliceCol.matchStarts.length === 2, 'match 2 start');
    expect(aliceCol.matchStarts[1]?.matchNumber).toBe(2);

    for (let i = 0; i < LEVEL_1_SOLUTION.length; i += 1) {
      aliceRoom.send('move', { seq: i, direction: LEVEL_1_SOLUTION[i]! });
      bobRoom.send('move', { seq: i, direction: LEVEL_1_SOLUTION[i]! });
    }
    await waitFor(() => aliceCol.matchFinishes.length === 2, 'match 2 finished');

    const match1Key = buildPersistedRoomKey(aliceRoom.roomId, 1);
    const match2Key = buildPersistedRoomKey(aliceRoom.roomId, 2);
    await waitFor(() => repo.listMatches().filter((m) => m.status === 'finished').length === 2, 'both matches persisted');
    expect((await repo.getMatchByRoomKey(match1Key))?.status).toBe('finished');
    expect((await repo.getMatchByRoomKey(match2Key))?.status).toBe('finished');
  });

  it('competitive_moves: declares null match when timeLimitMs expires with zero solvers (GR-11)', async () => {
    await bootServer({ countdownMs: 40 });
    const aliceClient = makeClient();
    aliceClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.aliceId);
    const bobClient = makeClient();
    bobClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.bobId);

    const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'competitive_moves',
      maxPlayers: 2,
      timeLimitMs: 180,
      allowProgressTiebreak: false,
    });
    const bobRoom = await bobClient.joinById(aliceRoom.roomId);
    activeRooms.push(aliceRoom, bobRoom);

    const aliceCol = attachCollector(aliceRoom);
    aliceRoom.send('ready', { ready: true });
    bobRoom.send('ready', { ready: true });

    await waitFor(() => aliceCol.matchFinishes.length === 1, 'null match timeout', 2_000);
    const endEvent = aliceCol.matchFinishes[0]!;
    expect(endEvent.isNullMatch).toBe(true);
    expect(endEvent.reason).toBe('null_match');
    expect(endEvent.standings.every((s) => s.rank === null && s.outcome === 'aborted')).toBe(true);
  });

  it('reconnects mid-match within grace window with exact room_sync replay state (MP-04)', async () => {
    await bootServer({ countdownMs: 50, graceSeconds: 2 });
    const aliceClient = makeClient();
    aliceClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.aliceId);
    const bobClient = makeClient();
    bobClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.bobId);

    const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'competitive_moves',
      maxPlayers: 2,
    });
    let bobRoom = await bobClient.joinById(aliceRoom.roomId);
    activeRooms.push(aliceRoom);

    const bobCol = attachCollector(bobRoom);

    aliceRoom.send('ready', { ready: true });
    bobRoom.send('ready', { ready: true });
    await waitFor(() => bobCol.matchStarts.length === 1, 'match start before drop');

    // Bob performs 2 valid moves
    bobRoom.send('move', { seq: 0, direction: 'RIGHT' });
    bobRoom.send('move', { seq: 1, direction: 'RIGHT' });
    await waitFor(() => bobCol.actionsApplied.length === 2, 'bob 2 moves applied');
    const hashBeforeDrop = bobCol.actionsApplied[1]!.stateHash;

    // Unconsented drop
    const token = bobRoom.reconnectionToken;
    await bobRoom.leave(false);

    await waitFor(() => {
      const bobState = [...aliceRoom.state.players.values()].find(
        (p: { userId: string; connected: boolean }) => p.userId === MULTIPLAYER_SEED_IDS.bobId,
      );
      return bobState?.connected === false;
    }, 'bob marked disconnected');
    expect(aliceRoom.state.phase).toBe('playing');

    // Reconnect within grace period
    bobRoom = await bobClient.reconnect(token);
    activeRooms.push(bobRoom);
    const bobReconnectCol = attachCollector(bobRoom);

    await waitFor(() => bobReconnectCol.roomSyncs.length >= 1, 'bob room_sync on reconnect');
    const sync = bobReconnectCol.roomSyncs[0]!;
    expect(sync.stateHash).toBe(hashBeforeDrop);
    expect(sync.moveCount).toBe(2);
    expect(sync.appliedInputs).toEqual([
      { type: 'move', direction: 'RIGHT' },
      { type: 'move', direction: 'RIGHT' },
    ]);

    // Ensure Alice's appliedInputs were never leaked in Bob's room_sync
    expect(sync.appliedInputs).toHaveLength(2);

    // Bob can keep playing authoritatively from the restored state with seq 2
    bobRoom.send('move', { seq: 2, direction: 'RIGHT' });
    await waitFor(() => bobReconnectCol.actionsApplied.length === 1, 'bob post-reconnect move');
    expect(bobReconnectCol.actionsApplied[0]?.moveCount).toBe(3);
  });

  it('aborts match and sets retainUntil (DB-06) when grace period expires with < 2 connected players', async () => {
    await bootServer({ countdownMs: 40, graceSeconds: 0.25 });
    const aliceClient = makeClient();
    aliceClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.aliceId);
    const bobClient = makeClient();
    bobClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.bobId);

    const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'first_to_solve',
      maxPlayers: 2,
    });
    const bobRoom = await bobClient.joinById(aliceRoom.roomId);
    activeRooms.push(aliceRoom);

    const aliceCol = attachCollector(aliceRoom);
    aliceRoom.send('ready', { ready: true });
    bobRoom.send('ready', { ready: true });
    await waitFor(() => aliceCol.matchStarts.length === 1, 'match start before expiry');

    await bobRoom.leave(false);

    await waitFor(() => aliceCol.matchFinishes.length === 1, 'match aborted after grace expiry', 3_000);
    const aborted = aliceCol.matchFinishes[0]!;
    expect(aborted.reason).toBe('aborted');
    expect(aborted.isNullMatch).toBe(true);
    expect(aborted.standings.every((s) => s.rank === null && s.outcome === 'aborted')).toBe(true);

    await waitFor(() => repo.listMatches().some((m) => m.status === 'aborted'), 'aborted persisted');
    const saved = await repo.getMatchByRoomKey(aliceRoom.roomId);
    expect(saved?.status).toBe('aborted');
    expect(saved?.retainUntil).not.toBeNull();
  });

  it('rejects flooded messages with RATE_LIMITED and disconnects abusive client (API-03)', async () => {
    repo = new InMemoryMultiplayerRepository({ seed: true });
    serverHandle = createMultiplayerServer({
      repository: repo,
      jwtSecret: TEST_SECRET,
      port: 0,
      host: '127.0.0.1',
      countdownMs: 40,
      graceSeconds: 1,
      rateLimiter: {
        sustainedPerSec: 1,
        burstCapacity: 3,
        maxViolationsBeforeDisconnect: 3,
      },
    });
    port = await serverHandle.listen(0, '127.0.0.1');

    const aliceClient = makeClient();
    aliceClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.aliceId);
    const bobClient = makeClient();
    bobClient.auth.token = await tokenFor(MULTIPLAYER_SEED_IDS.bobId);

    const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
      levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
      mode: 'first_to_solve',
      maxPlayers: 2,
    });
    const bobRoom = await bobClient.joinById(aliceRoom.roomId);
    activeRooms.push(aliceRoom, bobRoom);

    const bobCol = attachCollector(bobRoom);
    let bobLeftCode: number | null = null;
    bobRoom.onLeave((code) => {
      bobLeftCode = code;
    });

    for (let i = 0; i < 8; i += 1) {
      bobRoom.send('ready', { ready: i % 2 === 0 });
    }

    await waitFor(
      () => bobCol.actionsRejected.some((r) => r.reason === 'RATE_LIMITED'),
      'RATE_LIMITED rejection',
    );
    await waitFor(() => bobLeftCode !== null, 'abusive client disconnected');
  });
});
