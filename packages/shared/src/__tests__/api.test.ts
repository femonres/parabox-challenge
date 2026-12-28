import { describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  ArchiveLevelResponseSchema,
  CreateMultiplayerRoomRequestSchema,
  CursorPaginationQuerySchema,
  FriendEntrySchema,
  FriendsPageSchema,
  GuestTokenRequestSchema,
  GuestTokenResponseSchema,
  HealthResponseSchema,
  LeaderboardPageSchema,
  LeaderboardQuerySchema,
  LevelsPageSchema,
  ListFriendsQuerySchema,
  ListLevelsQuerySchema,
  PrivateChallengeDetailResponseSchema,
  StartAttemptRequestSchema,
  StartAttemptResponseSchema,
  SubmitSolutionResponseSchema,
  UpdateProfileRequestSchema,
} from '../index.js';

const UUID_1 = '550e8400-e29b-41d4-a716-446655440000';
const UUID_2 = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';

describe('@parabox/shared — HTTP API contracts', () => {
  it('validates standard ApiErrorResponseSchema and HealthResponseSchema (with optional storage)', () => {
    expect(
      HealthResponseSchema.safeParse({
        status: 'ok',
        service: '@parabox/api',
        version: '0.1.0',
        engineRulesVersion: '3.0.0',
      }).success,
    ).toBe(true);
    expect(
      HealthResponseSchema.safeParse({
        status: 'ok',
        service: '@parabox/multiplayer',
        version: '0.1.0',
        engineRulesVersion: '3.0.0',
        storage: 'memory',
        guestAuthEnabled: true,
      }).success,
    ).toBe(true);

    expect(
      GuestTokenRequestSchema.safeParse({ username: 'Felipe_LAN', clientId: UUID_1 }).success,
    ).toBe(true);
    expect(GuestTokenRequestSchema.safeParse({ username: 'ab' }).success).toBe(false);
    expect(
      GuestTokenResponseSchema.safeParse({
        token: 'eyJhbGciOiJIUzI1NiJ9.payload.sig',
        userId: UUID_1,
        username: 'Felipe_LAN',
        expiresInSeconds: 86_400,
      }).success,
    ).toBe(true);

    expect(
      ApiErrorResponseSchema.safeParse({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests',
          details: { retryAfterSeconds: 30 },
          requestId: 'req_12345',
        },
      }).success,
    ).toBe(true);
  });

  it('coerces and bounds cursor pagination queries (API-02)', () => {
    const parsedDefault = CursorPaginationQuerySchema.parse({});
    expect(parsedDefault.limit).toBe(20);
    expect(parsedDefault.cursor).toBeUndefined();

    const parsedString = CursorPaginationQuerySchema.parse({ limit: '50', cursor: 'abc123' });
    expect(parsedString.limit).toBe(50);

    expect(CursorPaginationQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(CursorPaginationQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
  });

  it('validates server-timed attempt DTOs (GR-10) and leaderboard cursor page', () => {
    expect(
      StartAttemptRequestSchema.parse({ levelVersionId: UUID_1 }).mode,
    ).toBe('competitive');

    expect(
      StartAttemptResponseSchema.safeParse({
        attemptId: UUID_2,
        levelVersionId: UUID_1,
        mode: 'competitive',
        maxUndoCount: 10,
        startedAt: '2026-12-23T10:00:00Z',
        status: 'active',
      }).success,
    ).toBe(true);

    expect(LeaderboardQuerySchema.parse({}).scope).toBe('global');

    expect(
      LeaderboardPageSchema.safeParse({
        items: [
          {
            rank: 1,
            solutionId: UUID_1,
            userId: UUID_2,
            username: 'parabox_pro',
            avatarUrl: null,
            moveCount: 18,
            durationMs: 14_230,
            achievedAt: '2026-12-23T10:05:00+00:00',
          },
        ],
        nextCursor: null,
        hasMore: false,
      }).success,
    ).toBe(true);
  });

  it('enforces profile update non-empty check and 2..8 room player bounds (MP-01)', () => {
    expect(UpdateProfileRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdateProfileRequestSchema.safeParse({ username: 'valid_user' }).success).toBe(true);

    expect(
      CreateMultiplayerRoomRequestSchema.parse({
        levelVersionId: UUID_1,
        mode: 'competitive_moves',
      }),
    ).toMatchObject({
      maxPlayers: 8,
      maxUndoCount: 10,
      allowProgressTiebreak: false,
      isPrivate: false,
    });

    expect(
      CreateMultiplayerRoomRequestSchema.safeParse({
        levelVersionId: UUID_1,
        mode: 'first_to_solve',
        maxPlayers: 9,
      }).success,
    ).toBe(false);

    expect(
      CreateMultiplayerRoomRequestSchema.safeParse({
        levelVersionId: UUID_1,
        mode: 'first_to_solve',
        maxPlayers: 1,
      }).success,
    ).toBe(false);
  });

  it('validates Phase 4 additive query, page, friend, archive, and challenge detail contracts', () => {
    expect(ListLevelsQuerySchema.parse({ mine: 'true', category: 'competitive' })).toMatchObject({
      limit: 20,
      mine: true,
      category: 'competitive',
    });

    expect(
      ArchiveLevelResponseSchema.safeParse({
        levelId: UUID_1,
        archived: true,
        deleted: false,
        archivedAt: '2026-12-23T15:00:00Z',
      }).success,
    ).toBe(true);

    expect(
      SubmitSolutionResponseSchema.safeParse({
        solutionId: UUID_1,
        attemptId: UUID_2,
        levelVersionId: UUID_1,
        moveCount: 6,
        undoCount: 0,
        durationMs: 14_500,
        finalStateHash: 'a'.repeat(64),
        rank: 1,
        improved: true,
      }).success,
    ).toBe(true);

    expect(ListFriendsQuerySchema.parse({ status: 'pending' })).toMatchObject({
      limit: 20,
      status: 'pending',
    });

    const friendEntry = {
      friendshipId: UUID_1,
      user: {
        id: UUID_2,
        username: 'Bob_Recursive',
        avatarUrl: null,
        createdAt: '2026-01-01T10:05:00Z',
      },
      status: 'pending' as const,
      direction: 'incoming' as const,
      createdAt: '2026-01-02T12:00:00Z',
    };
    expect(FriendEntrySchema.safeParse(friendEntry).success).toBe(true);
    expect(
      FriendsPageSchema.safeParse({ items: [friendEntry], nextCursor: null, hasMore: false })
        .success,
    ).toBe(true);
    expect(LevelsPageSchema.safeParse({ items: [], nextCursor: null, hasMore: false }).success).toBe(
      true,
    );

    expect(
      PrivateChallengeDetailResponseSchema.safeParse({
        challenge: {
          id: UUID_1,
          creatorId: UUID_2,
          levelVersionId: UUID_1,
          inviteCode: 'PBOX-SEED01',
          expiresAt: '2027-12-31T23:59:59Z',
          createdAt: '2026-12-20T11:00:00Z',
        },
        level: {
          id: UUID_1,
          authorId: UUID_2,
          authorUsername: 'Alice_Parabox',
          title: 'Intro Recursive Push',
          visibility: 'public',
          category: 'official',
          solvabilityStatus: 'verified',
          competitiveEnabled: true,
          publishedVersionId: UUID_1,
          defaultTimeLimitMs: 180_000,
          createdAt: '2026-01-03T09:00:00Z',
          updatedAt: '2026-01-03T09:00:00Z',
        },
        participants: [
          {
            userId: UUID_2,
            username: 'Alice_Parabox',
            avatarUrl: null,
            joinedAt: '2026-12-20T11:00:00Z',
            solutionId: UUID_1,
            moveCount: 6,
            durationMs: 14_500,
          },
        ],
      }).success,
    ).toBe(true);
  });
});
