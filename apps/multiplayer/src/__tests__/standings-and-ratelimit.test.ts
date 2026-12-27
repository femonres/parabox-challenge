import { describe, expect, it } from 'vitest';
import { MultiplayerStandingEntrySchema } from '@parabox/shared';
import {
  buildAbortedStandings,
  buildCorsHeaders,
  buildPersistedRoomKey,
  computeMatchStandings,
  createMultiplayerJwtVerifier,
  deriveFallbackUsername,
  extractAuthToken,
  isOriginAllowed,
  MULTIPLAYER_SEED_IDS,
  signMultiplayerTestJwt,
  WsTokenBucketRateLimiter,
} from '../index.js';

const TEST_SECRET = 'unit-test-only-hs256-secret-key-32bytes-min!';

describe('buildPersistedRoomKey (MP-06)', () => {
  it('returns plain roomId for match #1 and #N suffix for rematches bounded to 64 chars', () => {
    expect(buildPersistedRoomKey('room_abc', 1)).toBe('room_abc');
    expect(buildPersistedRoomKey('room_abc', 2)).toBe('room_abc#2');
    expect(buildPersistedRoomKey('room_abc', 12)).toBe('room_abc#12');

    const longId = 'r'.repeat(70);
    expect(buildPersistedRoomKey(longId, 1)).toHaveLength(64);
    const rematchKey = buildPersistedRoomKey(longId, 42);
    expect(rematchKey).toHaveLength(64);
    expect(rematchKey.endsWith('#42')).toBe(true);
  });

  it('rejects empty roomId or invalid matchNumber', () => {
    expect(() => buildPersistedRoomKey('   ', 1)).toThrow();
    expect(() => buildPersistedRoomKey('room_abc', 0)).toThrow();
    expect(() => buildPersistedRoomKey('room_abc', -2)).toThrow();
  });
});

describe('computeMatchStandings (GR-11 / MP-03)', () => {
  const alice = MULTIPLAYER_SEED_IDS.aliceId;
  const bob = MULTIPLAYER_SEED_IDS.bobId;
  const carol = MULTIPLAYER_SEED_IDS.carolId;

  it('first_to_solve: crowns earliest accepted finish as unique rank 1 winner', () => {
    const result = computeMatchStandings({
      mode: 'first_to_solve',
      allowProgressTiebreak: false,
      players: [
        {
          userId: alice,
          username: 'Alice_Parabox',
          moveCount: 8,
          undoCount: 0,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 5_000,
          durationMs: 4_000,
        },
        {
          userId: bob,
          username: 'Bob_Recursive',
          moveCount: 6,
          undoCount: 0,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 5_200,
          durationMs: 4_200,
        },
        {
          userId: carol,
          username: 'Carol_Solver',
          moveCount: 3,
          undoCount: 1,
          progressBps: 5_000,
          solved: false,
          finishedAtMs: null,
          durationMs: null,
        },
      ],
    });

    expect(result.isNullMatch).toBe(false);
    expect(result.reason).toBe('solved');
    expect(result.standings[0]).toMatchObject({ userId: alice, rank: 1, outcome: 'win', solved: true });
    expect(result.standings[1]).toMatchObject({ userId: bob, rank: 2, outcome: 'loss', solved: true });
    expect(result.standings[2]).toMatchObject({ userId: carol, rank: null, outcome: 'loss', solved: false, durationMs: null });
    for (const row of result.standings) {
      expect(() => MultiplayerStandingEntrySchema.parse(row)).not.toThrow();
    }
  });

  it('first_to_solve: declares shared rank 1 tie when exact finishedAtMs matches', () => {
    const result = computeMatchStandings({
      mode: 'first_to_solve',
      allowProgressTiebreak: false,
      players: [
        {
          userId: bob,
          username: 'Bob_Recursive',
          moveCount: 6,
          undoCount: 0,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 9_000,
          durationMs: 8_000,
        },
        {
          userId: alice,
          username: 'Alice_Parabox',
          moveCount: 7,
          undoCount: 0,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 9_000,
          durationMs: 8_000,
        },
        {
          userId: carol,
          username: 'Carol_Solver',
          moveCount: 5,
          undoCount: 0,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 9_500,
          durationMs: 8_500,
        },
      ],
    });

    expect(result.isNullMatch).toBe(false);
    expect(result.standings[0]).toMatchObject({ rank: 1, outcome: 'tie' });
    expect(result.standings[1]).toMatchObject({ rank: 1, outcome: 'tie' });
    expect(result.standings[2]).toMatchObject({ userId: carol, rank: 3, outcome: 'loss' });
  });

  it('first_to_solve: declares null match when timeout expires with zero solvers', () => {
    const result = computeMatchStandings({
      mode: 'first_to_solve',
      allowProgressTiebreak: false,
      players: [
        {
          userId: alice,
          username: 'Alice_Parabox',
          moveCount: 4,
          undoCount: 0,
          progressBps: 7_500,
          solved: false,
          finishedAtMs: null,
          durationMs: null,
        },
        {
          userId: bob,
          username: 'Bob_Recursive',
          moveCount: 2,
          undoCount: 0,
          progressBps: 2_500,
          solved: false,
          finishedAtMs: null,
          durationMs: null,
        },
      ],
    });

    expect(result.isNullMatch).toBe(true);
    expect(result.reason).toBe('null_match');
    expect(result.standings.every((s) => s.rank === null && s.outcome === 'aborted' && !s.solved)).toBe(true);
  });

  it('competitive_moves: orders by moveCount ASC then durationMs ASC with shared ties', () => {
    const result = computeMatchStandings({
      mode: 'competitive_moves',
      allowProgressTiebreak: false,
      allConnectedSolved: true,
      players: [
        {
          userId: alice,
          username: 'Alice_Parabox',
          moveCount: 7,
          undoCount: 1,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 12_000,
          durationMs: 2_000,
        },
        {
          userId: bob,
          username: 'Bob_Recursive',
          moveCount: 6,
          undoCount: 0,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 15_000,
          durationMs: 5_000,
        },
        {
          userId: carol,
          username: 'Carol_Solver',
          moveCount: 6,
          undoCount: 0,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 14_000,
          durationMs: 4_000,
        },
      ],
    });

    expect(result.isNullMatch).toBe(false);
    expect(result.reason).toBe('all_solved');
    expect(result.standings[0]).toMatchObject({ userId: carol, rank: 1, outcome: 'win', moveCount: 6, durationMs: 4_000 });
    expect(result.standings[1]).toMatchObject({ userId: bob, rank: 2, outcome: 'loss', moveCount: 6, durationMs: 5_000 });
    expect(result.standings[2]).toMatchObject({ userId: alice, rank: 3, outcome: 'loss', moveCount: 7, durationMs: 2_000 });

    const tied = computeMatchStandings({
      mode: 'competitive_moves',
      allowProgressTiebreak: false,
      allConnectedSolved: true,
      players: [
        {
          userId: alice,
          username: 'Alice_Parabox',
          moveCount: 6,
          undoCount: 0,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 14_000,
          durationMs: 4_000,
        },
        {
          userId: bob,
          username: 'Bob_Recursive',
          moveCount: 6,
          undoCount: 0,
          progressBps: 10_000,
          solved: true,
          finishedAtMs: 14_000,
          durationMs: 4_000,
        },
      ],
    });

    expect(tied.standings[0]).toMatchObject({ rank: 1, outcome: 'tie' });
    expect(tied.standings[1]).toMatchObject({ rank: 1, outcome: 'tie' });
  });

  it('competitive_moves: declares null match when nobody solves and allowProgressTiebreak is false', () => {
    const result = computeMatchStandings({
      mode: 'competitive_moves',
      allowProgressTiebreak: false,
      players: [
        {
          userId: alice,
          username: 'Alice_Parabox',
          moveCount: 10,
          undoCount: 0,
          progressBps: 9_000,
          solved: false,
          finishedAtMs: null,
          durationMs: null,
        },
        {
          userId: bob,
          username: 'Bob_Recursive',
          moveCount: 4,
          undoCount: 0,
          progressBps: 1_000,
          solved: false,
          finishedAtMs: null,
          durationMs: null,
        },
      ],
    });

    expect(result.isNullMatch).toBe(true);
    expect(result.reason).toBe('null_match');
    expect(result.standings).toHaveLength(2);
    expect(result.standings[0]).toMatchObject({ userId: alice, rank: null, outcome: 'aborted', progressBps: 9_000 });
    expect(result.standings[1]).toMatchObject({ userId: bob, rank: null, outcome: 'aborted', progressBps: 1_000 });
  });

  it('competitive_moves: supports optional progress tiebreak when explicitly enabled', () => {
    const result = computeMatchStandings({
      mode: 'competitive_moves',
      allowProgressTiebreak: true,
      players: [
        {
          userId: alice,
          username: 'Alice_Parabox',
          moveCount: 10,
          undoCount: 0,
          progressBps: 5_000,
          solved: false,
          finishedAtMs: null,
          durationMs: null,
        },
        {
          userId: bob,
          username: 'Bob_Recursive',
          moveCount: 8,
          undoCount: 0,
          progressBps: 8_000,
          solved: false,
          finishedAtMs: null,
          durationMs: null,
        },
      ],
    });

    expect(result.isNullMatch).toBe(false);
    expect(result.reason).toBe('time_expired');
    expect(result.standings[0]).toMatchObject({ userId: bob, rank: 1, outcome: 'win' });
    expect(result.standings[1]).toMatchObject({ userId: alice, rank: 2, outcome: 'loss' });
  });

  it('buildAbortedStandings marks every participant null rank & aborted', () => {
    const aborted = buildAbortedStandings([
      {
        userId: alice,
        username: 'Alice_Parabox',
        moveCount: 2,
        undoCount: 0,
        progressBps: 2_500,
        solved: false,
        finishedAtMs: null,
        durationMs: null,
      },
    ]);

    expect(aborted.isNullMatch).toBe(true);
    expect(aborted.reason).toBe('aborted');
    expect(aborted.standings[0]).toMatchObject({ rank: null, outcome: 'aborted', durationMs: null });
  });
});

describe('WsTokenBucketRateLimiter (API-03)', () => {
  it('allows burst of 30, rejects 31st immediately, refills at 20/s, and flags disconnect on flood', () => {
    let now = 1_000;
    const limiter = new WsTokenBucketRateLimiter({
      sustainedPerSec: 20,
      burstCapacity: 30,
      maxViolationsBeforeDisconnect: 5,
      clock: () => now,
    });

    for (let i = 0; i < 30; i += 1) {
      expect(limiter.consume('s1').allowed).toBe(true);
    }

    const r1 = limiter.consume('s1');
    expect(r1.allowed).toBe(false);
    expect(r1.violations).toBe(1);
    expect(r1.shouldDisconnect).toBe(false);

    // Advance 50ms -> refills exactly 1 token (20 * 0.05 = 1)
    now += 50;
    expect(limiter.consume('s1').allowed).toBe(true);
    expect(limiter.consume('s1').allowed).toBe(false);

    // Flood until disconnect threshold (violations currently 1)
    let disconnected = false;
    for (let i = 0; i < 10; i += 1) {
      const res = limiter.consume('s1');
      if (res.shouldDisconnect) {
        disconnected = true;
        break;
      }
    }
    expect(disconnected).toBe(true);

    // Independent session is unaffected
    expect(limiter.consume('s2').allowed).toBe(true);

    // Cleanup resets bucket
    limiter.remove('s1');
    expect(limiter.consume('s1').allowed).toBe(true);
  });
});

describe('JWT verifier and CORS helpers', () => {
  it('fails closed when neither secret nor jwksUrl is provided', () => {
    expect(() => createMultiplayerJwtVerifier({})).toThrow(/SUPABASE_JWT_SECRET/);
  });

  it('verifies valid HS256 JWT and rejects wrong secret, expired token, and malformed subject', async () => {
    let nowMs = 1_700_000_000_000;
    const verifier = createMultiplayerJwtVerifier({
      secret: TEST_SECRET,
      clock: () => nowMs,
    });

    const issuedAtSec = Math.floor(nowMs / 1_000);
    const token = await signMultiplayerTestJwt(MULTIPLAYER_SEED_IDS.aliceId, TEST_SECRET, {
      email: 'alice.parabox@example.invalid',
      issuedAtSeconds: issuedAtSec,
      expiresIn: issuedAtSec + 60,
    });

    const user = await verifier.verify(token);
    expect(user).toEqual({
      userId: MULTIPLAYER_SEED_IDS.aliceId,
      email: 'alice.parabox@example.invalid',
      role: 'authenticated',
    });

    await expect(verifier.verify(`${token}tampered`)).rejects.toMatchObject({ code: 401 });

    nowMs += 120_000;
    await expect(verifier.verify(token)).rejects.toMatchObject({ code: 401 });

    nowMs = 1_700_000_000_000;
    const nonUuidToken = await signMultiplayerTestJwt('not-a-uuid', TEST_SECRET, {
      issuedAtSeconds: Math.floor(nowMs / 1_000),
    });
    await expect(verifier.verify(nonUuidToken)).rejects.toMatchObject({ code: 401 });
  });

  it('extracts token from context.token, Bearer header, or options.token and derives clean fallback username', () => {
    expect(
      extractAuthToken({ token: 'from-ctx', headers: new Headers() }, { token: 'from-opt' }),
    ).toBe('from-ctx');
    expect(
      extractAuthToken(
        { token: undefined, headers: new Headers({ authorization: 'Bearer from-hdr' }) },
        {},
      ),
    ).toBe('from-hdr');
    expect(
      extractAuthToken({ token: undefined, headers: new Headers() }, { token: 'from-opt' }),
    ).toBe('from-opt');
    expect(extractAuthToken({ token: undefined, headers: new Headers() }, {})).toBeNull();

    expect(
      deriveFallbackUsername({
        userId: MULTIPLAYER_SEED_IDS.aliceId,
        email: 'alice.test+1@example.invalid',
      }),
    ).toBe('alice_test_1');
    expect(deriveFallbackUsername({ userId: MULTIPLAYER_SEED_IDS.bobId })).toBe('player_22222222');
  });

  it('evaluates CORS origins accurately with and without LAN access', () => {
    const allowed = new Set(['http://localhost:5173']);
    expect(isOriginAllowed('http://localhost:5173', allowed, false)).toBe(true);
    expect(isOriginAllowed('http://192.168.1.42:5173', allowed, false)).toBe(false);
    expect(isOriginAllowed('http://192.168.1.42:5173', allowed, true)).toBe(true);
    expect(isOriginAllowed('http://10.0.0.5:5173', allowed, true)).toBe(true);
    expect(isOriginAllowed('http://172.16.5.9:5173', allowed, true)).toBe(true);
    expect(isOriginAllowed('https://evil.example.com', allowed, true)).toBe(false);

    expect(buildCorsHeaders('https://evil.example.com', allowed, true)).toEqual({
      'Access-Control-Allow-Origin': 'null',
      'Access-Control-Allow-Credentials': 'false',
      Vary: 'Origin',
    });
  });
});
