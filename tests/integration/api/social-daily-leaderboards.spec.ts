import { afterEach, describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  DailyChallengeResponseSchema,
  FriendEntrySchema,
  FriendsPageSchema,
  LeaderboardPageSchema,
  MultiplayerRoomSummarySchema,
  MultiplayerRoomsPageSchema,
  PrivateChallengeDetailResponseSchema,
  PrivateChallengeResponseSchema,
  PublicProfileSchema,
} from '@parabox/shared';
import { SEED_IDS } from '@parabox/api';
import {
  createApiTestHarness,
  getConfiguredBackends,
  type ApiTestHarness,
} from './harness.js';

for (const backend of getConfiguredBackends()) {
  describe(`[${backend}] Profiles, Leaderboards, Daily/Private Challenges, Friends & Rooms`, () => {
    const activeHarnesses: ApiTestHarness[] = [];

    const createHarness = (initialIso?: string): ApiTestHarness => {
      const harness = createApiTestHarness(
        backend,
        initialIso !== undefined ? { initialIso } : undefined,
      );
      activeHarnesses.push(harness);
      return harness;
    };

    afterEach(async () => {
      while (activeHarnesses.length > 0) {
        const harness = activeHarnesses.pop();
        if (harness) {
          await harness.close();
        }
      }
    });

    it('supports GET/PATCH /profiles/me, case-insensitive username lookup, and 409 on duplicate username', async () => {
      const harness = createHarness();
      const { app } = harness;
      const aliceToken = await harness.mintToken(SEED_IDS.aliceId);
      const carolToken = await harness.mintToken(SEED_IDS.carolId);

      // Authenticated GET /profiles/me
      const meRes = await app.request('/api/v1/profiles/me', {
        headers: { Authorization: `Bearer ${aliceToken}` },
      });
      expect(meRes.status).toBe(200);
      expect(PublicProfileSchema.parse(await meRes.json())).toMatchObject({
        id: SEED_IDS.aliceId,
        username: 'Alice_Parabox',
      });

      // Public case-insensitive lookup
      const lookupRes = await app.request('/api/v1/profiles/aLiCe_PaRaBoX');
      expect(lookupRes.status).toBe(200);
      expect(PublicProfileSchema.parse(await lookupRes.json()).username).toBe('Alice_Parabox');

      // Duplicate username conflict -> 409
      const dupRes = await app.request('/api/v1/profiles/me', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${aliceToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username: 'bob_recursive' }),
      });
      expect(dupRes.status).toBe(409);
      expect(ApiErrorResponseSchema.parse(await dupRes.json()).error.code).toBe('CONFLICT');

      // Mutate Carol's profile and restore original seed state in finally
      try {
        const updateRes = await app.request('/api/v1/profiles/me', {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${carolToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            username: 'Carol_QA_Updated',
            avatarUrl: 'https://example.invalid/avatars/carol-qa.png',
          }),
        });
        expect(updateRes.status).toBe(200);
        expect(PublicProfileSchema.parse(await updateRes.json())).toMatchObject({
          username: 'Carol_QA_Updated',
          avatarUrl: 'https://example.invalid/avatars/carol-qa.png',
        });

        const updatedLookup = await app.request('/api/v1/profiles/carol_qa_updated');
        expect(updatedLookup.status).toBe(200);
        expect(PublicProfileSchema.parse(await updatedLookup.json()).id).toBe(SEED_IDS.carolId);
      } finally {
        const restoreRes = await app.request('/api/v1/profiles/me', {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${carolToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ username: 'Carol_Solver', avatarUrl: null }),
        });
        expect(restoreRes.status).toBe(200);
      }
    });

    it('computes shared RANK() ties (1, 1, 3), paginates with cursor limit=1, and filters scope=friends', async () => {
      const harness = createHarness();
      const { app } = harness;
      const aliceToken = await harness.mintToken(SEED_IDS.aliceId);

      // Global leaderboard on seeded level #1
      const globalRes = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?scope=global`);
      expect(globalRes.status).toBe(200);
      const globalPage = LeaderboardPageSchema.parse(await globalRes.json());
      expect(globalPage.items.map((e) => [e.rank, e.username, e.moveCount, e.durationMs])).toEqual([
        [1, 'Alice_Parabox', 6, 14_500],
        [1, 'Bob_Recursive', 6, 14_500],
        [3, 'Carol_Solver', 7, 19_200],
      ]);

      // Cursor pagination with limit=1 across all 3 pages (zero duplicates/skips)
      const p1Res = await app.request(`/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?limit=1`);
      expect(p1Res.status).toBe(200);
      const p1 = LeaderboardPageSchema.parse(await p1Res.json());
      expect(p1.items).toHaveLength(1);
      expect(p1.hasMore).toBe(true);
      expect(p1.nextCursor).not.toBeNull();

      const p2Res = await app.request(
        `/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?limit=1&cursor=${encodeURIComponent(p1.nextCursor!)}`,
      );
      expect(p2Res.status).toBe(200);
      const p2 = LeaderboardPageSchema.parse(await p2Res.json());
      expect(p2.items).toHaveLength(1);
      expect(p2.hasMore).toBe(true);
      expect(p2.nextCursor).not.toBeNull();

      const p3Res = await app.request(
        `/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?limit=1&cursor=${encodeURIComponent(p2.nextCursor!)}`,
      );
      expect(p3Res.status).toBe(200);
      const p3 = LeaderboardPageSchema.parse(await p3Res.json());
      expect(p3.items).toHaveLength(1);
      expect(p3.hasMore).toBe(false);
      expect(p3.nextCursor).toBeNull();

      const collectedIds = [
        p1.items[0]!.solutionId,
        p2.items[0]!.solutionId,
        p3.items[0]!.solutionId,
      ];
      expect(new Set(collectedIds).size).toBe(3);
      expect(collectedIds).toEqual(globalPage.items.map((e) => e.solutionId));

      // scope=friends requires auth (401)
      const anonFriendsRes = await app.request(
        `/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?scope=friends`,
      );
      expect(anonFriendsRes.status).toBe(401);

      // Alice sees only Alice + Bob
      const aliceFriendsRes = await app.request(
        `/api/v1/levels/${SEED_IDS.level1Id}/leaderboard?scope=friends`,
        {
          headers: { Authorization: `Bearer ${aliceToken}` },
        },
      );
      expect(aliceFriendsRes.status).toBe(200);
      const aliceFriends = LeaderboardPageSchema.parse(await aliceFriendsRes.json());
      expect(aliceFriends.items.map((e) => e.username)).toEqual(['Alice_Parabox', 'Bob_Recursive']);
      expect(aliceFriends.items.map((e) => e.rank)).toEqual([1, 1]);
    });

    it('serves curated daily challenge (2026-12-23), daily leaderboards, and deterministic auto_pool fallback (2026-12-28)', async () => {
      const harness = createHarness('2026-12-23T12:00:00.000Z');
      const { app } = harness;
      const aliceToken = await harness.mintToken(SEED_IDS.aliceId);

      // Curated daily challenge on 2026-12-23
      const todayRes = await app.request('/api/v1/challenges/daily/today');
      expect(todayRes.status).toBe(200);
      const today = DailyChallengeResponseSchema.parse(await todayRes.json());
      expect(today.challengeDate).toBe('2026-12-23');
      expect(today.levelVersionId).toBe(SEED_IDS.version1Id);
      expect(today.level.title).toBe('Intro Recursive Push');

      // Daily leaderboard global & friends
      const dailyGlobalRes = await app.request('/api/v1/challenges/daily/2026-12-23/leaderboard?scope=global');
      expect(dailyGlobalRes.status).toBe(200);
      const dailyGlobal = LeaderboardPageSchema.parse(await dailyGlobalRes.json());
      expect(dailyGlobal.items.map((e) => e.rank)).toEqual([1, 1, 3]);

      const dailyFriendsRes = await app.request(
        '/api/v1/challenges/daily/2026-12-23/leaderboard?scope=friends',
        { headers: { Authorization: `Bearer ${aliceToken}` } },
      );
      expect(dailyFriendsRes.status).toBe(200);
      const dailyFriends = LeaderboardPageSchema.parse(await dailyFriendsRes.json());
      expect(dailyFriends.items.map((e) => e.username)).toEqual(['Alice_Parabox', 'Bob_Recursive']);

      // Future date 2026-12-28 triggers deterministic auto_pool selection avoiding 2026-12-23 repeat
      harness.setIso('2026-12-28T12:00:00.000Z');
      const futureRes1 = await app.request('/api/v1/challenges/daily/today');
      expect(futureRes1.status).toBe(200);
      const future1 = DailyChallengeResponseSchema.parse(await futureRes1.json());
      expect(future1.challengeDate).toBe('2026-12-28');
      expect(future1.level.solvabilityStatus).toBe('verified');
      expect(future1.level.competitiveEnabled).toBe(true);
      expect(future1.levelVersionId).not.toBe(SEED_IDS.version1Id);

      // Idempotent on subsequent query for the same date
      const futureRes2 = await app.request('/api/v1/challenges/daily/today');
      expect(futureRes2.status).toBe(200);
      const future2 = DailyChallengeResponseSchema.parse(await futureRes2.json());
      expect(future2.levelVersionId).toBe(future1.levelVersionId);
    });

    it('enforces friends request lifecycle (Carol -> Alice, self-accept 403, Alice accept, delete cleanup)', async () => {
      const harness = createHarness();
      const { app } = harness;
      const aliceToken = await harness.mintToken(SEED_IDS.aliceId);
      const carolToken = await harness.mintToken(SEED_IDS.carolId);

      const sendRes = await app.request('/api/v1/friends/requests', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${carolToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ addresseeUsername: 'alice_parabox' }),
      });
      expect(sendRes.status).toBe(201);
      const outgoing = FriendEntrySchema.parse(await sendRes.json());
      expect(outgoing.status).toBe('pending');
      expect(outgoing.direction).toBe('outgoing');
      const friendshipId = outgoing.friendshipId;

      try {
        // Alice sees incoming pending request
        const alicePendingRes = await app.request('/api/v1/friends?status=pending', {
          headers: { Authorization: `Bearer ${aliceToken}` },
        });
        expect(alicePendingRes.status).toBe(200);
        const alicePending = FriendsPageSchema.parse(await alicePendingRes.json());
        const incoming = alicePending.items.find((f) => f.friendshipId === friendshipId);
        expect(incoming).toBeDefined();
        expect(incoming?.direction).toBe('incoming');
        expect(incoming?.status).toBe('pending');

        // Carol cannot accept her own outgoing request -> 403
        const selfAcceptRes = await app.request(`/api/v1/friends/requests/${friendshipId}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${carolToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ action: 'accept' }),
        });
        expect(selfAcceptRes.status).toBe(403);
        expect(ApiErrorResponseSchema.parse(await selfAcceptRes.json()).error.code).toBe('FORBIDDEN');

        // Alice accepts -> 200 accepted
        const acceptRes = await app.request(`/api/v1/friends/requests/${friendshipId}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${aliceToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ action: 'accept' }),
        });
        expect(acceptRes.status).toBe(200);
        const accepted = FriendEntrySchema.parse(await acceptRes.json());
        expect(accepted.status).toBe('accepted');
      } finally {
        const delRes = await app.request(`/api/v1/friends/${friendshipId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${aliceToken}` },
        });
        expect(delRes.status).toBe(204);
      }
    });

    it('enforces private challenge access control, join flow, and 409 rejection when expired', async () => {
      const harness = createHarness('2026-12-23T12:00:00.000Z');
      const { app } = harness;
      const aliceToken = await harness.mintToken(SEED_IDS.aliceId);
      const carolToken = await harness.mintToken(SEED_IDS.carolId);

      // Seeded PBOX-SEED01 denies outsider Carol before joining
      const seedCarolRes = await app.request(`/api/v1/challenges/private/${SEED_IDS.privateChallengeCode}`, {
        headers: { Authorization: `Bearer ${carolToken}` },
      });
      expect(seedCarolRes.status).toBe(403);

      // Create new private challenge (expires at 18:00Z)
      const createRes = await app.request('/api/v1/challenges/private', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${aliceToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          levelVersionId: SEED_IDS.version1Id,
          expiresAt: '2026-12-23T18:00:00.000Z',
        }),
      });
      expect(createRes.status).toBe(201);
      const created = PrivateChallengeResponseSchema.parse(await createRes.json());
      expect(created.inviteCode).toMatch(/^PBOX-[A-Z0-9]{4,16}$/);

      // Carol cannot inspect before joining -> 403
      const beforeJoinRes = await app.request(`/api/v1/challenges/private/${created.inviteCode}`, {
        headers: { Authorization: `Bearer ${carolToken}` },
      });
      expect(beforeJoinRes.status).toBe(403);

      // Carol joins -> 200 and appears in participants
      const joinRes = await app.request(`/api/v1/challenges/private/${created.inviteCode}/join`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${carolToken}` },
      });
      expect(joinRes.status).toBe(200);
      const joined = PrivateChallengeDetailResponseSchema.parse(await joinRes.json());
      expect(joined.participants.some((p) => p.userId === SEED_IDS.carolId)).toBe(true);

      // Carol can inspect after joining -> 200
      const afterJoinRes = await app.request(`/api/v1/challenges/private/${created.inviteCode}`, {
        headers: { Authorization: `Bearer ${carolToken}` },
      });
      expect(afterJoinRes.status).toBe(200);

      // Expired challenge rejects join with 409 CONFLICT
      const expCreateRes = await app.request('/api/v1/challenges/private', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${aliceToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          levelVersionId: SEED_IDS.version1Id,
          expiresAt: '2026-12-23T13:00:00.000Z',
        }),
      });
      expect(expCreateRes.status).toBe(201);
      const expCreated = PrivateChallengeResponseSchema.parse(await expCreateRes.json());

      harness.setIso('2026-12-23T14:00:00.000Z');
      const bobFreshToken = await harness.mintToken(SEED_IDS.bobId);
      const expiredJoinRes = await app.request(
        `/api/v1/challenges/private/${expCreated.inviteCode}/join`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${bobFreshToken}` },
        },
      );
      expect(expiredJoinRes.status).toBe(409);
      expect(ApiErrorResponseSchema.parse(await expiredJoinRes.json()).error.code).toBe('CONFLICT');
    });

    it('creates and discovers multiplayer rooms with MP-01 capacity and MP-04 dynamic time limits', async () => {
      const harness = createHarness();
      const { app } = harness;
      const aliceToken = await harness.mintToken(SEED_IDS.aliceId);

      // Out-of-range timeLimitMs rejected with 400
      const badTimeRes = await app.request('/api/v1/multiplayer/rooms', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${aliceToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          levelVersionId: SEED_IDS.version1Id,
          mode: 'competitive_moves',
          maxPlayers: 4,
          timeLimitMs: 1_000,
        }),
      });
      expect(badTimeRes.status).toBe(400);

      // Create valid room deriving MP-04 timeLimitMs from level1 metadata
      const createRoomRes = await app.request('/api/v1/multiplayer/rooms', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${aliceToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          levelVersionId: SEED_IDS.version1Id,
          mode: 'competitive_moves',
          maxPlayers: 4,
          maxUndoCount: 10,
          allowProgressTiebreak: true,
          isPrivate: false,
        }),
      });
      expect(createRoomRes.status).toBe(201);
      const room = MultiplayerRoomSummarySchema.parse(await createRoomRes.json());
      expect(room.phase).toBe('waiting');
      expect(room.maxPlayers).toBe(4);
      expect(room.playerCount).toBe(0);
      expect(room.isPrivate).toBe(false);

      // Create a private room (isPrivate: true) -> must NOT be exposed in GET /multiplayer/rooms
      const createPrivateRoomRes = await app.request('/api/v1/multiplayer/rooms', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${aliceToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          levelVersionId: SEED_IDS.version1Id,
          mode: 'first_to_solve',
          maxPlayers: 2,
          maxUndoCount: 10,
          allowProgressTiebreak: false,
          isPrivate: true,
        }),
      });
      expect(createPrivateRoomRes.status).toBe(201);
      const privateRoom = MultiplayerRoomSummarySchema.parse(await createPrivateRoomRes.json());
      expect(privateRoom.isPrivate).toBe(true);

      // Discovery list includes public room and excludes private room
      const listRes = await app.request('/api/v1/multiplayer/rooms?limit=100', {
        headers: { Authorization: `Bearer ${aliceToken}` },
      });
      expect(listRes.status).toBe(200);
      const roomsPage = MultiplayerRoomsPageSchema.parse(await listRes.json());
      expect(roomsPage.items.some((r) => r.roomId === room.roomId)).toBe(true);
      expect(roomsPage.items.some((r) => r.roomId === privateRoom.roomId)).toBe(false);
    });
  });
}
