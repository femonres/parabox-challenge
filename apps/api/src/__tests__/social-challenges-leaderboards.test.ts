import { describe, expect, it } from 'vitest';
import {
  DailyChallengeResponseSchema,
  FriendEntrySchema,
  FriendsPageSchema,
  LeaderboardPageSchema,
  LevelDetailResponseSchema,
  MultiplayerRoomSummarySchema,
  MultiplayerRoomsPageSchema,
  PrivateChallengeDetailResponseSchema,
  PrivateChallengeResponseSchema,
  PublicProfileSchema,
  StartAttemptResponseSchema,
} from '@parabox/shared';
import { buildReplayFromInputs } from '@parabox/game-engine';
import {
  InMemoryApiRepository,
  SEED_IDS,
  SlidingWindowRateLimiter,
  createApiApp,
  createJwtVerifier,
  signJwtForTests,
} from '../index.js';

const TEST_SECRET = 'social-test-hs256-secret-key-0123456789';

function createHarness(initialIso = '2026-12-23T12:00:00.000Z') {
  let nowMs = Date.parse(initialIso);
  const clock = () => nowMs;
  const repo = new InMemoryApiRepository({ seed: true });
  const app = createApiApp({
    repository: repo,
    jwtVerifier: createJwtVerifier({ secret: TEST_SECRET, clock }),
    rateLimiter: new SlidingWindowRateLimiter({ clock }),
    clock,
  });

  return {
    app,
    repo,
    setIso(iso: string) {
      nowMs = Date.parse(iso);
    },
    advanceMs(ms: number) {
      nowMs += ms;
    },
    token(userId: string) {
      return signJwtForTests(userId, TEST_SECRET, {
        issuedAtSeconds: Math.floor(nowMs / 1000),
        expiresIn: Math.floor((nowMs + 3_600_000) / 1000),
      });
    },
  };
}

describe('profiles, friends, private/daily challenges, leaderboards, and multiplayer rooms', () => {
  it('supports case-insensitive profile lookups, updates, and duplicate username 409', async () => {
    const { app, token } = createHarness();
    const aliceToken = await token(SEED_IDS.aliceId);

    const lookupRes = await app.request('/api/v1/profiles/alice_parabox');
    expect(lookupRes.status).toBe(200);
    const alice = PublicProfileSchema.parse(await lookupRes.json());
    expect(alice.username).toBe('Alice_Parabox');

    const dupRes = await app.request('/api/v1/profiles/me', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bob_recursive' }),
    });
    expect(dupRes.status).toBe(409);

    const badAvatarRes = await app.request('/api/v1/profiles/me', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatarUrl: 'ftp://example.invalid/a.png' }),
    });
    expect(badAvatarRes.status).toBe(400);

    const updateRes = await app.request('/api/v1/profiles/me', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Alice_Updated', avatarUrl: null }),
    });
    expect(updateRes.status).toBe(200);
    expect(PublicProfileSchema.parse(await updateRes.json())).toMatchObject({
      username: 'Alice_Updated',
      avatarUrl: null,
    });
  });

  it('handles full friendships lifecycle including block protection and pagination', async () => {
    const { app, token } = createHarness();
    const aliceToken = await token(SEED_IDS.aliceId);
    const carolToken = await token(SEED_IDS.carolId);

    // Self request rejected with 400
    const selfRes = await app.request('/api/v1/friends/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ addresseeUsername: 'Alice_Parabox' }),
    });
    expect(selfRes.status).toBe(400);

    // Unknown user -> 404
    const unknownRes = await app.request('/api/v1/friends/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ addresseeUsername: 'Nobody_Here' }),
    });
    expect(unknownRes.status).toBe(404);

    // Carol sends request to Alice -> 201 outgoing
    const reqRes = await app.request('/api/v1/friends/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ addresseeUsername: 'alice_parabox' }),
    });
    expect(reqRes.status).toBe(201);
    const requestEntry = FriendEntrySchema.parse(await reqRes.json());
    expect(requestEntry.direction).toBe('outgoing');
    expect(requestEntry.status).toBe('pending');

    // Duplicate request -> 409
    const dupReq = await app.request('/api/v1/friends/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ addresseeUsername: 'Carol_Solver' }),
    });
    expect(dupReq.status).toBe(409);

    // Requester (Carol) cannot accept her own request -> 403
    const selfAccept = await app.request(`/api/v1/friends/requests/${requestEntry.friendshipId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'accept' }),
    });
    expect(selfAccept.status).toBe(403);

    // Alice blocks Carol
    const blockRes = await app.request(`/api/v1/friends/requests/${requestEntry.friendshipId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'block' }),
    });
    expect(blockRes.status).toBe(200);
    expect(FriendEntrySchema.parse(await blockRes.json()).status).toBe('blocked');

    // Blocked requester (Carol) cannot delete the blocked row -> 403
    const carolDeleteBlocked = await app.request(`/api/v1/friends/${requestEntry.friendshipId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${carolToken}` },
    });
    expect(carolDeleteBlocked.status).toBe(403);

    // Alice sees both Bob and Carol in paginated list (limit=1)
    const p1 = FriendsPageSchema.parse(
      await (
        await app.request('/api/v1/friends?limit=1', {
          headers: { Authorization: `Bearer ${aliceToken}` },
        })
      ).json(),
    );
    expect(p1.items).toHaveLength(1);
    expect(p1.hasMore).toBe(true);
    expect(p1.nextCursor).not.toBeNull();

    const p2 = FriendsPageSchema.parse(
      await (
        await app.request(`/api/v1/friends?limit=1&cursor=${encodeURIComponent(p1.nextCursor!)}`, {
          headers: { Authorization: `Bearer ${aliceToken}` },
        })
      ).json(),
    );
    expect(p2.items).toHaveLength(1);
    expect(p2.hasMore).toBe(false);
    expect(p2.items[0]!.friendshipId).not.toBe(p1.items[0]!.friendshipId);

    // Addressee (Alice) can delete blocked row -> 204
    const aliceDel = await app.request(`/api/v1/friends/${requestEntry.friendshipId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    expect(aliceDel.status).toBe(204);
  });

  it('serves global and friends leaderboards with shared ties (1, 1, 3) and keyset pagination', async () => {
    const { app, token } = createHarness();
    const aliceToken = await token(SEED_IDS.aliceId);

    // Friends scope requires auth
    const anonFriends = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?scope=friends`);
    expect(anonFriends.status).toBe(401);

    // Global leaderboard page 1 (limit=2) -> Alice (1), Bob (1)
    const page1 = LeaderboardPageSchema.parse(
      await (await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?limit=2`)).json(),
    );
    expect(page1.items.map((e) => [e.username, e.rank])).toEqual([
      ['Alice_Parabox', 1],
      ['Bob_Recursive', 1],
    ]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    // Page 2 preserves shared RANK() = 3 for Carol
    const page2 = LeaderboardPageSchema.parse(
      await (
        await app.request(
          `/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`,
        )
      ).json(),
    );
    expect(page2.items.map((e) => [e.username, e.rank])).toEqual([['Carol_Solver', 3]]);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextCursor).toBeNull();

    // Friends leaderboard for Alice includes only Alice and Bob (excludes Carol)
    const friendsLb = LeaderboardPageSchema.parse(
      await (
        await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?scope=friends`, {
          headers: { Authorization: `Bearer ${aliceToken}` },
        })
      ).json(),
    );
    expect(friendsLb.items.map((e) => e.userId)).toEqual([SEED_IDS.aliceId, SEED_IDS.bobId]);
  });

  it('manages private challenges with outsider 403, expiry 409, and idempotent join', async () => {
    const { app, token, setIso } = createHarness();
    const aliceToken = await token(SEED_IDS.aliceId);
    const carolToken = await token(SEED_IDS.carolId);

    // Carol cannot view seeded private challenge PBOX-SEED01
    const outsiderRes = await app.request(
      `/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}`,
      { headers: { Authorization: `Bearer ${carolToken}` } },
    );
    expect(outsiderRes.status).toBe(403);

    // Alice (creator) can view it
    const memberRes = await app.request(
      `/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}`,
      { headers: { Authorization: `Bearer ${aliceToken}` } },
    );
    expect(memberRes.status).toBe(200);
    const detail = PrivateChallengeDetailResponseSchema.parse(await memberRes.json());
    expect(detail.participants).toHaveLength(2);

    // Carol joins (idempotently twice)
    const join1 = await app.request(
      `/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}/join`,
      { method: 'POST', headers: { Authorization: `Bearer ${carolToken}` } },
    );
    expect(join1.status).toBe(200);
    const joined = PrivateChallengeDetailResponseSchema.parse(await join1.json());
    expect(joined.participants).toHaveLength(3);

    const join2 = await app.request(
      `/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}/join`,
      { method: 'POST', headers: { Authorization: `Bearer ${carolToken}` } },
    );
    expect(join2.status).toBe(200);
    expect(PrivateChallengeDetailResponseSchema.parse(await join2.json()).participants).toHaveLength(3);

    // Carol submits a solution for level #1 -> automatically linked in active private challenge PBOX-SEED01
    const level1Detail = LevelDetailResponseSchema.parse(
      await (await app.request(`/api/v1/levels/${SEED_IDS.level1Id}`)).json(),
    );
    const attempt = StartAttemptResponseSchema.parse(
      await (
        await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/attempts`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ levelVersionId: level1Detail.versionId, mode: 'competitive' }),
        })
      ).json(),
    );
    const replay = buildReplayFromInputs(
      level1Detail.definition,
      { mode: 'competitive', maxUndoCount: 10 },
      [
        { type: 'move', direction: 'RIGHT' },
        { type: 'move', direction: 'RIGHT' },
        { type: 'move', direction: 'RIGHT' },
        { type: 'move', direction: 'LEFT' },
        { type: 'move', direction: 'LEFT' },
        { type: 'move', direction: 'LEFT' },
      ],
      { levelVersionId: level1Detail.versionId },
    );
    const submitRes = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/solutions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${carolToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: attempt.attemptId, replayPayload: replay }),
    });
    expect(submitRes.status).toBe(201);

    const afterSubmit = PrivateChallengeDetailResponseSchema.parse(
      await (
        await app.request(`/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}`, {
          headers: { Authorization: `Bearer ${carolToken}` },
        })
      ).json(),
    );
    const carolParticipant = afterSubmit.participants.find((p) => p.userId === SEED_IDS.carolId);
    expect(carolParticipant?.solutionId).toBe(SEED_IDS.solution3CarolId);
    expect(carolParticipant?.moveCount).toBe(6);

    // Create a new short-lived challenge and expire it
    const createRes = await app.request('/api/v1/challenges/private', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        levelVersionId: SEED_IDS.version1Id,
        expiresAt: '2026-12-23T12:10:00.000Z',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = PrivateChallengeResponseSchema.parse(await createRes.json());
    expect(created.inviteCode).toMatch(/^PBOX-[A-Z0-9]{8}$/);

    setIso('2026-12-23T12:15:00.000Z');
    const expiredJoin = await app.request(`/api/v1/challenges/private/${created.inviteCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${carolToken}` },
    });
    expect(expiredJoin.status).toBe(409);
  });

  it('serves daily challenge today (curated + DB-05 auto_pool fallback) and daily leaderboard', async () => {
    const { app, setIso, token } = createHarness('2026-12-23T12:00:00.000Z');
    const aliceToken = await token(SEED_IDS.aliceId);

    // Seeded curated challenge for 2026-12-23
    const todayRes = await app.request('/api/v1/challenges/daily/today');
    expect(todayRes.status).toBe(200);
    const today = DailyChallengeResponseSchema.parse(await todayRes.json());
    expect(today.challengeDate).toBe('2026-12-23');
    expect(today.levelVersionId).toBe(SEED_IDS.version1Id);

    // Leaderboard for 2026-12-23 (default and explicit ?scope=global)
    const dailyLb = LeaderboardPageSchema.parse(
      await (await app.request('/api/v1/challenges/daily/2026-12-23/leaderboard')).json(),
    );
    expect(dailyLb.items.map((e) => e.rank)).toEqual([1, 1, 3]);

    const dailyGlobalRes = await app.request(
      '/api/v1/challenges/daily/2026-12-23/leaderboard?scope=global',
    );
    expect(dailyGlobalRes.status).toBe(200);
    const dailyGlobal = LeaderboardPageSchema.parse(await dailyGlobalRes.json());
    expect(dailyGlobal.items.map((e) => e.rank)).toEqual([1, 1, 3]);

    // ?scope=friends requires authentication (401 anon, 200 authenticated with Alice + Bob only)
    const dailyFriendsAnon = await app.request(
      '/api/v1/challenges/daily/2026-12-23/leaderboard?scope=friends',
    );
    expect(dailyFriendsAnon.status).toBe(401);

    const dailyFriendsRes = await app.request(
      '/api/v1/challenges/daily/2026-12-23/leaderboard?scope=friends',
      { headers: { Authorization: `Bearer ${aliceToken}` } },
    );
    expect(dailyFriendsRes.status).toBe(200);
    const dailyFriends = LeaderboardPageSchema.parse(await dailyFriendsRes.json());
    expect(dailyFriends.items.map((e) => e.userId)).toEqual([SEED_IDS.aliceId, SEED_IDS.bobId]);

    // Invalid calendar date -> 400
    const badDateRes = await app.request('/api/v1/challenges/daily/2026-02-30/leaderboard');
    expect(badDateRes.status).toBe(400);

    // Advance to 2026-12-24 -> auto_pool selects eligible unused level (#2 Twin Containers)
    setIso('2026-12-24T08:00:00.000Z');
    const fallbackRes = await app.request('/api/v1/challenges/daily/today');
    expect(fallbackRes.status).toBe(200);
    const fallback = DailyChallengeResponseSchema.parse(await fallbackRes.json());
    expect(fallback.challengeDate).toBe('2026-12-24');
    expect(fallback.levelVersionId).toBe(SEED_IDS.version2Id);
  });

  it('creates and discovers multiplayer rooms enforcing MP-01 maxPlayers and MP-04 dynamic timeLimitMs', async () => {
    const { app, repo, token } = createHarness();
    const aliceToken = await token(SEED_IDS.aliceId);

    // Seeded finished/aborted matches must not appear in active discovery
    const initialRooms = MultiplayerRoomsPageSchema.parse(
      await (
        await app.request('/api/v1/multiplayer/rooms', {
          headers: { Authorization: `Bearer ${aliceToken}` },
        })
      ).json(),
    );
    expect(initialRooms.items).toHaveLength(0);

    // Reject maxPlayers > 8 (MP-01)
    const tooManyRes = await app.request('/api/v1/multiplayer/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        levelVersionId: SEED_IDS.version1Id,
        mode: 'competitive_moves',
        maxPlayers: 9,
      }),
    });
    expect(tooManyRes.status).toBe(400);

    // Reject unsafe timeLimitMs override (< 10s)
    const badTimeRes = await app.request('/api/v1/multiplayer/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        levelVersionId: SEED_IDS.version1Id,
        mode: 'first_to_solve',
        timeLimitMs: 1000,
      }),
    });
    expect(badTimeRes.status).toBe(400);

    // Omitting timeLimitMs derives from level version default_time_limit_ms (240000 for version #2)
    const createRoomRes = await app.request('/api/v1/multiplayer/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        levelVersionId: SEED_IDS.version2Id,
        mode: 'competitive_moves',
        maxPlayers: 6,
      }),
    });
    expect(createRoomRes.status).toBe(201);
    const room = MultiplayerRoomSummarySchema.parse(await createRoomRes.json());
    expect(room.maxPlayers).toBe(6);
    expect(room.phase).toBe('waiting');
    expect(repo.getMultiplayerMatchByRoomIdForTests(room.roomId)?.timeLimitMs).toBe(240000);

    // Create a private room -> persisted as isPrivate: true, excluded from public discovery
    const createPrivateRoomRes = await app.request('/api/v1/multiplayer/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        levelVersionId: SEED_IDS.version1Id,
        mode: 'first_to_solve',
        maxPlayers: 4,
        isPrivate: true,
      }),
    });
    expect(createPrivateRoomRes.status).toBe(201);
    const privateRoom = MultiplayerRoomSummarySchema.parse(await createPrivateRoomRes.json());
    expect(privateRoom.isPrivate).toBe(true);
    expect(repo.getMultiplayerMatchByRoomIdForTests(privateRoom.roomId)?.isPrivate).toBe(true);

    const listedRooms = MultiplayerRoomsPageSchema.parse(
      await (
        await app.request('/api/v1/multiplayer/rooms', {
          headers: { Authorization: `Bearer ${aliceToken}` },
        })
      ).json(),
    );
    expect(listedRooms.items.map((r) => r.roomId)).toEqual([room.roomId]);
    expect(listedRooms.items.map((r) => r.roomId)).not.toContain(privateRoom.roomId);
  });
});
