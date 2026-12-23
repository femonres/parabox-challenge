import { describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  CreateMultiplayerRoomRequestSchema,
  CursorPaginationQuerySchema,
  LeaderboardPageSchema,
  LeaderboardQuerySchema,
  StartAttemptRequestSchema,
  StartAttemptResponseSchema,
  UpdateProfileRequestSchema,
} from '../index.js';

const UUID_1 = '550e8400-e29b-41d4-a716-446655440000';
const UUID_2 = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';

describe('@parabox/shared — HTTP API contracts', () => {
  it('validates standard ApiErrorResponseSchema', () => {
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
      allowProgressTiebreak: true,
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
});
