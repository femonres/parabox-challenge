import { createRequire } from 'node:module';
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
import {
  InMemoryMultiplayerRepository,
  MULTIPLAYER_SEED_IDS,
  PostgresMultiplayerRepository,
  buildPersistedRoomKey,
  createMultiplayerServer,
  signMultiplayerTestJwt,
  type MultiplayerRepository,
  type MultiplayerServerHandle,
  type RateLimiterConfig,
} from '@parabox/multiplayer';
import { afterEach, describe, expect, it } from 'vitest';

type MultiplayerBackend = 'in-memory' | 'postgres';

interface PgQueryResult<Row> {
  readonly rows: Row[];
}

interface PgPoolLike {
  query<Row>(sql: string, params?: ReadonlyArray<unknown>): Promise<PgQueryResult<Row>>;
  end(): Promise<void>;
}

interface PgPoolConstructor {
  new (config: { readonly connectionString: string }): PgPoolLike;
}

interface PgMatchRow {
  readonly id: string;
  readonly room_id: string;
  readonly is_private: boolean;
  readonly status: string;
  readonly retain_until: string | null;
}

interface PgParticipantRow {
  readonly user_id: string;
  readonly rank: number | null;
  readonly move_count: number;
  readonly undo_count: number;
  readonly duration_ms: number | null;
  readonly progress_bps: number;
  readonly solved: boolean;
  readonly outcome: string;
}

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

const QA_MP_JWT_SECRET = 'qa-integration-colyseus-hs256-secret-0123456789';
const LEVEL_1_SOLUTION: ReadonlyArray<Direction> = [
  'RIGHT',
  'RIGHT',
  'RIGHT',
  'LEFT',
  'LEFT',
  'LEFT',
];

function resolveTestDatabaseUrl(): string | undefined {
  const url = (
    process.env['PARABOX_TEST_DATABASE_URL'] ?? process.env['TEST_DATABASE_URL']
  )?.trim();
  return url && url.length > 0 ? url : undefined;
}

function getConfiguredBackends(): ReadonlyArray<MultiplayerBackend> {
  return resolveTestDatabaseUrl() !== undefined ? ['in-memory', 'postgres'] : ['in-memory'];
}

function createPgPool(connectionString: string): PgPoolLike {
  const req = createRequire(new URL('../../../apps/multiplayer/package.json', import.meta.url));
  const pgModule = req('pg') as { readonly Pool: PgPoolConstructor };
  return new pgModule.Pool({ connectionString });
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
  predicate: () => boolean | Promise<boolean>,
  label: string,
  timeoutMs = 5_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

for (const backend of getConfiguredBackends()) {
  describe.sequential(`[${backend}] Colyseus Realtime Match Lifecycle, Persistence & Security`, () => {
    let serverHandle: MultiplayerServerHandle | null = null;
    let memoryRepo: InMemoryMultiplayerRepository | null = null;
    let pgRepo: PostgresMultiplayerRepository | null = null;
    let pgPool: PgPoolLike | null = null;
    let repository: MultiplayerRepository;
    let port = 0;
    let activeRooms: Room[] = [];

    async function bootServer(overrides?: {
      readonly countdownMs?: number;
      readonly graceSeconds?: number;
      readonly miniBoardIntervalMs?: number;
      readonly rateLimiter?: RateLimiterConfig;
    }): Promise<void> {
      if (backend === 'postgres') {
        const dbUrl = resolveTestDatabaseUrl();
        if (!dbUrl) {
          throw new Error('PARABOX_TEST_DATABASE_URL must be defined for postgres backend');
        }
        pgRepo = new PostgresMultiplayerRepository(dbUrl);
        pgPool = createPgPool(dbUrl);
        repository = pgRepo;
        memoryRepo = null;
      } else {
        memoryRepo = new InMemoryMultiplayerRepository({ seed: true });
        repository = memoryRepo;
        pgRepo = null;
        pgPool = null;
      }

      serverHandle = createMultiplayerServer({
        repository,
        jwtSecret: QA_MP_JWT_SECRET,
        host: '127.0.0.1',
        port: 0,
        countdownMs: overrides?.countdownMs ?? 60,
        graceSeconds: overrides?.graceSeconds ?? 1,
        miniBoardIntervalMs: overrides?.miniBoardIntervalMs ?? 40,
        corsOrigins: ['http://127.0.0.1:4173', 'http://localhost:5173', 'http://127.0.0.1:5173'],
        ...(overrides?.rateLimiter !== undefined ? { rateLimiter: overrides.rateLimiter } : {}),
      });
      port = await serverHandle.listen(0, '127.0.0.1');
    }

    function makeClient(): Client {
      return new Client(`http://127.0.0.1:${port}`);
    }

    async function verifyPersistedParticipants(
      roomKey: string,
      expectedParticipants: ReadonlyArray<{
        readonly userId: string;
        readonly rank: number | null;
        readonly outcome: string;
        readonly solved: boolean;
      }>,
    ): Promise<void> {
      const saved = await repository.getMatchByRoomKey(roomKey);
      expect(saved).not.toBeNull();
      if (!saved) {
        return;
      }

      if (memoryRepo) {
        const participants = memoryRepo.getParticipantsByMatchId(saved.id);
        expect(participants).toHaveLength(expectedParticipants.length);
        for (const expected of expectedParticipants) {
          const found = participants.find((p) => p.userId === expected.userId);
          expect(found).toMatchObject({
            rank: expected.rank,
            outcome: expected.outcome,
            solved: expected.solved,
          });
        }
      }

      if (pgPool) {
        const matchRes = await pgPool.query<PgMatchRow>(
          `
          SELECT
            id,
            room_id,
            is_private,
            status,
            CASE WHEN retain_until IS NULL THEN NULL ELSE to_char(retain_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS retain_until
          FROM public.multiplayer_matches
          WHERE room_id = $1
          LIMIT 1
          `,
          [roomKey],
        );
        expect(matchRes.rows).toHaveLength(1);
        const matchRow = matchRes.rows[0]!;
        expect(matchRow.id).toBe(saved.id);
        expect(matchRow.is_private).toBe(saved.isPrivate);
        expect(matchRow.status).toBe(saved.status);

        const partRes = await pgPool.query<PgParticipantRow>(
          `
          SELECT user_id, rank, move_count, undo_count, duration_ms, progress_bps, solved, outcome
          FROM public.multiplayer_match_participants
          WHERE match_id = $1
          `,
          [matchRow.id],
        );
        expect(partRes.rows).toHaveLength(expectedParticipants.length);
        for (const expected of expectedParticipants) {
          const row = partRes.rows.find((p) => p.user_id === expected.userId);
          expect(row).toMatchObject({
            rank: expected.rank,
            outcome: expected.outcome,
            solved: expected.solved,
          });
        }
      }
    }

    afterEach(async () => {
      for (const room of activeRooms) {
        try {
          await room.leave(true);
        } catch {
          // Room may already be closed
        }
      }
      activeRooms = [];
      if (serverHandle) {
        await serverHandle.shutdown();
        serverHandle = null;
        pgRepo = null;
      } else if (pgRepo) {
        await pgRepo.close();
        pgRepo = null;
      }
      if (pgPool) {
        await pgPool.end();
        pgPool = null;
      }
      memoryRepo = null;
    });

    it('persists public first_to_solve match + immutable rematch #2 (MP-06) without overwriting match #1', async () => {
      await bootServer({ countdownMs: 60, miniBoardIntervalMs: 40 });
      const aliceToken = await signMultiplayerTestJwt(MULTIPLAYER_SEED_IDS.aliceId, QA_MP_JWT_SECRET);
      const bobToken = await signMultiplayerTestJwt(MULTIPLAYER_SEED_IDS.bobId, QA_MP_JWT_SECRET);

      const healthRes = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { Origin: 'http://127.0.0.1:4173' },
      });
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toMatchObject({
        status: 'ok',
        service: '@parabox/multiplayer',
        storage: backend === 'postgres' ? 'postgres' : 'memory',
      });

      const levelsRes = await fetch(`http://127.0.0.1:${port}/levels`);
      expect(levelsRes.status).toBe(200);
      const levelsPayload = (await levelsRes.json()) as {
        items: Array<{ levelVersionId: string }>;
      };
      expect(levelsPayload.items.map((l) => l.levelVersionId)).toContain(
        MULTIPLAYER_SEED_IDS.version1Id,
      );

      const aliceClient = makeClient();
      aliceClient.auth.token = aliceToken;
      const bobClient = makeClient();
      bobClient.auth.token = bobToken;

      const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
        levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
        mode: 'first_to_solve',
        maxPlayers: 2,
        isPrivate: false,
      });
      const bobRoom = await bobClient.joinById(aliceRoom.roomId);
      activeRooms.push(aliceRoom, bobRoom);

      const aliceCol = attachCollector(aliceRoom);
      const bobCol = attachCollector(bobRoom);

      // Public room appears in /rooms
      const roomsRes = await fetch(`http://127.0.0.1:${port}/rooms`);
      expect(roomsRes.status).toBe(200);
      const roomsPayload = (await roomsRes.json()) as {
        items: Array<{ roomId: string; isPrivate: boolean }>;
      };
      expect(
        roomsPayload.items.some((r) => r.roomId === aliceRoom.roomId && r.isPrivate === false),
      ).toBe(true);

      // Start Match #1
      aliceRoom.send('ready', { ready: true });
      bobRoom.send('ready', { ready: true });
      await waitFor(
        () => aliceCol.matchStarts.length === 1 && bobCol.matchStarts.length === 1,
        'match #1 start',
      );

      // Alice solves in 6 moves
      for (let i = 0; i < LEVEL_1_SOLUTION.length; i += 1) {
        aliceRoom.send('move', { seq: i, direction: LEVEL_1_SOLUTION[i]! });
      }
      await waitFor(
        () => aliceCol.matchFinishes.length === 1 && bobCol.matchFinishes.length === 1,
        'match #1 finished',
      );

      const key1 = buildPersistedRoomKey(aliceRoom.roomId, 1);
      expect(key1).toBe(aliceRoom.roomId);

      await waitFor(async () => {
        const m = await repository.getMatchByRoomKey(key1);
        return m?.status === 'finished';
      }, 'match #1 persisted');

      const match1 = await repository.getMatchByRoomKey(key1);
      expect(match1).toMatchObject({
        roomKey: aliceRoom.roomId,
        isPrivate: false,
        status: 'finished',
        mode: 'first_to_solve',
      });
      await verifyPersistedParticipants(key1, [
        { userId: MULTIPLAYER_SEED_IDS.aliceId, rank: 1, outcome: 'win', solved: true },
        { userId: MULTIPLAYER_SEED_IDS.bobId, rank: null, outcome: 'loss', solved: false },
      ]);

      // Rematch (MP-06) -> Match #2 with distinct immutable key
      aliceRoom.send('rematch', {});
      await waitFor(
        () => aliceCol.rematchResets.length === 1 && bobCol.rematchResets.length === 1,
        'rematch reset',
      );
      expect(aliceCol.rematchResets[0]?.matchNumber).toBe(2);

      aliceRoom.send('ready', { ready: true });
      bobRoom.send('ready', { ready: true });
      await waitFor(() => aliceCol.matchStarts.length === 2, 'match #2 start');

      // In Match #2 Bob solves first
      for (let i = 0; i < LEVEL_1_SOLUTION.length; i += 1) {
        bobRoom.send('move', { seq: i, direction: LEVEL_1_SOLUTION[i]! });
      }
      await waitFor(
        () => aliceCol.matchFinishes.length === 2 && bobCol.matchFinishes.length === 2,
        'match #2 finished',
      );

      const key2 = buildPersistedRoomKey(aliceRoom.roomId, 2);
      expect(key2).not.toBe(key1);
      await waitFor(async () => {
        const m = await repository.getMatchByRoomKey(key2);
        return m?.status === 'finished';
      }, 'match #2 persisted');

      const match2 = await repository.getMatchByRoomKey(key2);
      expect(match2?.id).not.toBe(match1?.id);
      expect(match2?.status).toBe('finished');
      await verifyPersistedParticipants(key2, [
        { userId: MULTIPLAYER_SEED_IDS.bobId, rank: 1, outcome: 'win', solved: true },
        { userId: MULTIPLAYER_SEED_IDS.aliceId, rank: null, outcome: 'loss', solved: false },
      ]);

      // Verify Match #1 remained immutable with Alice as winner
      await verifyPersistedParticipants(key1, [
        { userId: MULTIPLAYER_SEED_IDS.aliceId, rank: 1, outcome: 'win', solved: true },
        { userId: MULTIPLAYER_SEED_IDS.bobId, rank: null, outcome: 'loss', solved: false },
      ]);
    });

    it('hides private rooms (is_private=true) from /rooms and persists competitive_moves null match (GR-11)', async () => {
      await bootServer({ countdownMs: 40 });
      const aliceClient = makeClient();
      aliceClient.auth.token = await signMultiplayerTestJwt(
        MULTIPLAYER_SEED_IDS.aliceId,
        QA_MP_JWT_SECRET,
      );
      const bobClient = makeClient();
      bobClient.auth.token = await signMultiplayerTestJwt(
        MULTIPLAYER_SEED_IDS.bobId,
        QA_MP_JWT_SECRET,
      );

      const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
        levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
        mode: 'competitive_moves',
        maxPlayers: 2,
        isPrivate: true,
        allowProgressTiebreak: false,
        timeLimitMs: 300,
      });
      const bobRoom = await bobClient.joinById(aliceRoom.roomId);
      activeRooms.push(aliceRoom, bobRoom);

      // Private room must NEVER appear in /rooms
      const roomsRes = await fetch(`http://127.0.0.1:${port}/rooms`);
      expect(roomsRes.status).toBe(200);
      const roomsPayload = (await roomsRes.json()) as { items: Array<{ roomId: string }> };
      expect(roomsPayload.items.some((r) => r.roomId === aliceRoom.roomId)).toBe(false);

      const aliceCol = attachCollector(aliceRoom);
      const bobCol = attachCollector(bobRoom);
      aliceRoom.send('ready', { ready: true });
      bobRoom.send('ready', { ready: true });

      await waitFor(
        () => aliceCol.matchFinishes.length === 1 && bobCol.matchFinishes.length === 1,
        'null match timeout',
      );
      const finished = aliceCol.matchFinishes[0]!;
      expect(finished.isNullMatch).toBe(true);
      expect(finished.reason).toBe('null_match');
      expect(finished.standings).toHaveLength(2);
      expect(finished.standings.every((s) => s.rank === null && s.outcome === 'aborted')).toBe(
        true,
      );

      const key = buildPersistedRoomKey(aliceRoom.roomId, 1);
      await waitFor(async () => {
        const m = await repository.getMatchByRoomKey(key);
        return m?.status === 'finished';
      }, 'null match persisted');

      const saved = await repository.getMatchByRoomKey(key);
      expect(saved).toMatchObject({
        isPrivate: true,
        status: 'finished',
        mode: 'competitive_moves',
      });
      await verifyPersistedParticipants(key, [
        { userId: MULTIPLAYER_SEED_IDS.aliceId, rank: null, outcome: 'aborted', solved: false },
        { userId: MULTIPLAYER_SEED_IDS.bobId, rank: null, outcome: 'aborted', solved: false },
      ]);
    });

    it('supports mid-match reconnection (MP-04) and aborts with 30-day retainUntil (DB-06) after grace expiry', async () => {
      // Part A: Reconnect cleanly within grace window
      await bootServer({ countdownMs: 40, graceSeconds: 2 });
      const aliceClient = makeClient();
      aliceClient.auth.token = await signMultiplayerTestJwt(
        MULTIPLAYER_SEED_IDS.aliceId,
        QA_MP_JWT_SECRET,
      );
      const bobClient = makeClient();
      bobClient.auth.token = await signMultiplayerTestJwt(
        MULTIPLAYER_SEED_IDS.bobId,
        QA_MP_JWT_SECRET,
      );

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
      await waitFor(() => bobCol.matchStarts.length === 1, 'reconnect match start');

      bobRoom.send('move', { seq: 0, direction: 'RIGHT' });
      bobRoom.send('move', { seq: 1, direction: 'RIGHT' });
      await waitFor(() => bobCol.actionsApplied.length === 2, 'bob 2 moves before drop');
      const expectedHash = bobCol.actionsApplied[1]!.stateHash;

      const reconnectToken = bobRoom.reconnectionToken;
      await bobRoom.leave(false);

      await waitFor(() => {
        const bobState = [...aliceRoom.state.players.values()].find(
          (p: { userId: string; connected: boolean }) => p.userId === MULTIPLAYER_SEED_IDS.bobId,
        );
        return bobState?.connected === false;
      }, 'bob disconnected');

      bobRoom = await bobClient.reconnect(reconnectToken);
      activeRooms.push(bobRoom);
      const bobRecCol = attachCollector(bobRoom);
      await waitFor(() => bobRecCol.roomSyncs.length >= 1, 'bob room_sync after reconnect');

      const sync = bobRecCol.roomSyncs[0]!;
      expect(sync.stateHash).toBe(expectedHash);
      expect(sync.moveCount).toBe(2);
      expect(sync.appliedInputs).toEqual([
        { type: 'move', direction: 'RIGHT' },
        { type: 'move', direction: 'RIGHT' },
      ]);

      bobRoom.send('move', { seq: 2, direction: 'RIGHT' });
      await waitFor(() => bobRecCol.actionsApplied.length === 1, 'bob post-reconnect move');
      expect(bobRecCol.actionsApplied[0]?.moveCount).toBe(3);

      // Tear down Part A before Part B abort check
      for (const r of activeRooms) {
        await r.leave(true);
      }
      activeRooms = [];
      if (serverHandle) {
        await serverHandle.shutdown();
        serverHandle = null;
        pgRepo = null;
      } else if (pgRepo) {
        await pgRepo.close();
        pgRepo = null;
      }
      await pgPool?.end();
      pgPool = null;

      // Part B: Expiry of grace window with < 2 active players aborts & sets 30-day retainUntil
      await bootServer({ countdownMs: 40, graceSeconds: 0.25 });
      const aliceAbortClient = makeClient();
      aliceAbortClient.auth.token = await signMultiplayerTestJwt(
        MULTIPLAYER_SEED_IDS.aliceId,
        QA_MP_JWT_SECRET,
      );
      const bobAbortClient = makeClient();
      bobAbortClient.auth.token = await signMultiplayerTestJwt(
        MULTIPLAYER_SEED_IDS.bobId,
        QA_MP_JWT_SECRET,
      );

      const abortRoomA = await aliceAbortClient.create(MULTIPLAYER_ROOM_NAME, {
        levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
        mode: 'first_to_solve',
        maxPlayers: 2,
      });
      const abortRoomB = await bobAbortClient.joinById(abortRoomA.roomId);
      activeRooms.push(abortRoomA);
      const aliceAbortCol = attachCollector(abortRoomA);

      abortRoomA.send('ready', { ready: true });
      abortRoomB.send('ready', { ready: true });
      await waitFor(() => aliceAbortCol.matchStarts.length === 1, 'abort match start');

      await abortRoomB.leave(false);
      await waitFor(() => aliceAbortCol.matchFinishes.length === 1, 'aborted match finished');
      expect(aliceAbortCol.matchFinishes[0]?.reason).toBe('aborted');
      expect(aliceAbortCol.matchFinishes[0]?.isNullMatch).toBe(true);

      const abortKey = buildPersistedRoomKey(abortRoomA.roomId, 1);
      await waitFor(async () => {
        const m = await repository.getMatchByRoomKey(abortKey);
        return m?.status === 'aborted';
      }, 'aborted match persisted');

      const abortedMatch = await repository.getMatchByRoomKey(abortKey);
      expect(abortedMatch?.status).toBe('aborted');
      expect(abortedMatch?.retainUntil).not.toBeNull();
      if (abortedMatch?.retainUntil && abortedMatch.endedAt) {
        const diffDays =
          (Date.parse(abortedMatch.retainUntil) - Date.parse(abortedMatch.endedAt)) /
          (24 * 60 * 60 * 1_000);
        expect(diffDays).toBeGreaterThanOrEqual(29.9);
        expect(diffDays).toBeLessThanOrEqual(30.1);
      }

      await verifyPersistedParticipants(abortKey, [
        { userId: MULTIPLAYER_SEED_IDS.aliceId, rank: null, outcome: 'aborted', solved: false },
        { userId: MULTIPLAYER_SEED_IDS.bobId, rank: null, outcome: 'aborted', solved: false },
      ]);
    });

    it('enforces JWT auth, rejects mid-match join (MP-05), rejects out-of-order seq, and disconnects floods (API-03)', async () => {
      await bootServer({
        countdownMs: 50,
        graceSeconds: 1,
        rateLimiter: {
          sustainedPerSec: 1,
          burstCapacity: 3,
          maxViolationsBeforeDisconnect: 3,
        },
      });

      const nowSec = Math.floor(Date.now() / 1000);
      const aliceToken = await signMultiplayerTestJwt(
        MULTIPLAYER_SEED_IDS.aliceId,
        QA_MP_JWT_SECRET,
      );
      const bobToken = await signMultiplayerTestJwt(MULTIPLAYER_SEED_IDS.bobId, QA_MP_JWT_SECRET);
      const carolToken = await signMultiplayerTestJwt(
        MULTIPLAYER_SEED_IDS.carolId,
        QA_MP_JWT_SECRET,
      );
      const expiredToken = await signMultiplayerTestJwt(
        MULTIPLAYER_SEED_IDS.carolId,
        QA_MP_JWT_SECRET,
        {
          issuedAtSeconds: nowSec - 7_200,
          expiresIn: nowSec - 3_600,
        },
      );

      // 1. Missing and expired JWT rejected at boundary
      const anonClient = makeClient();
      await expect(
        anonClient.create(MULTIPLAYER_ROOM_NAME, { levelVersionId: MULTIPLAYER_SEED_IDS.version1Id }),
      ).rejects.toThrow();

      const expiredClient = makeClient();
      expiredClient.auth.token = expiredToken;
      await expect(
        expiredClient.create(MULTIPLAYER_ROOM_NAME, {
          levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
        }),
      ).rejects.toThrow();

      // 2. Create 3-slot room, join Alice & Bob, start match -> Carol rejected during playing (MP-05)
      const aliceClient = makeClient();
      aliceClient.auth.token = aliceToken;
      const bobClient = makeClient();
      bobClient.auth.token = bobToken;
      const carolClient = makeClient();
      carolClient.auth.token = carolToken;

      const aliceRoom = await aliceClient.create(MULTIPLAYER_ROOM_NAME, {
        levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
        mode: 'first_to_solve',
        maxPlayers: 3,
      });
      const bobRoom = await bobClient.joinById(aliceRoom.roomId);
      activeRooms.push(aliceRoom, bobRoom);

      const aliceCol = attachCollector(aliceRoom);
      const bobCol = attachCollector(bobRoom);
      let bobCloseCode: number | null = null;
      bobRoom.onLeave((code) => {
        bobCloseCode = code;
      });

      aliceRoom.send('ready', { ready: true });
      bobRoom.send('ready', { ready: true });
      await waitFor(
        () => aliceCol.matchStarts.length === 1 && bobCol.matchStarts.length === 1,
        'security match start',
      );

      // MP-05: join during playing rejected
      await expect(carolClient.joinById(aliceRoom.roomId)).rejects.toThrow();

      // 3. Out-of-order seq rejected with OUT_OF_ORDER_SEQ
      bobRoom.send('move', { seq: 0, direction: 'RIGHT' });
      await waitFor(() => bobCol.actionsApplied.length === 1, 'bob seq 0 applied');
      bobRoom.send('move', { seq: 0, direction: 'RIGHT' });
      await waitFor(
        () => bobCol.actionsRejected.some((r) => r.reason === 'OUT_OF_ORDER_SEQ'),
        'OUT_OF_ORDER_SEQ rejected',
      );

      // 4. Flood triggers RATE_LIMITED and disconnects abusive client
      for (let i = 1; i <= 10; i += 1) {
        bobRoom.send('move', { seq: i, direction: 'UP' });
      }
      await waitFor(
        () => bobCol.actionsRejected.some((r) => r.reason === 'RATE_LIMITED'),
        'RATE_LIMITED rejected',
      );
      await waitFor(() => bobCloseCode !== null, 'abusive client disconnected');
    });
  });
}
