import { randomBytes, randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import * as z from 'zod';
import {
  API_PAYLOAD_LIMITS,
  API_RATE_LIMITS,
  ArchiveLevelResponseSchema,
  CreateLevelRequestSchema,
  CreateMultiplayerRoomRequestSchema,
  CreatePrivateChallengeRequestSchema,
  CursorPaginationQuerySchema,
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  DailyChallengeResponseSchema,
  ENGINE_RULES_VERSION,
  FriendEntrySchema,
  FriendsPageSchema,
  GuestTokenRequestSchema,
  GuestTokenResponseSchema,
  HealthResponseSchema,
  InviteCodeSchema,
  IsoDateSchema,
  LeaderboardPageSchema,
  LeaderboardQuerySchema,
  LevelDetailResponseSchema,
  LevelSummarySchema,
  LevelsPageSchema,
  ListFriendsQuerySchema,
  ListLevelsQuerySchema,
  MultiplayerRoomSummarySchema,
  MultiplayerRoomsPageSchema,
  PrivateChallengeDetailResponseSchema,
  PrivateChallengeResponseSchema,
  PublicProfileSchema,
  PublishLevelRequestSchema,
  PublishLevelResponseSchema,
  ReplayPayloadSchema,
  ReplayResponseSchema,
  RespondFriendRequestSchema,
  SendFriendRequestSchema,
  StartAttemptRequestSchema,
  StartAttemptResponseSchema,
  SubmitSolutionRequestSchema,
  SubmitSolutionResponseSchema,
  UpdateLevelRequestSchema,
  UpdateProfileRequestSchema,
  UsernameSchema,
  type ReplayModeConfig,
} from '@parabox/shared';
import { validateLevel, verifyReplay } from '@parabox/game-engine';
import { validateForPublish } from '@parabox/level-editor';
import { optionalAuthMiddleware, requireAuthMiddleware, signJwtForTests } from './auth.js';
import { DEFAULT_CORS_ORIGINS, isAllowedCorsOrigin } from './config.js';
import {
  compressReplayPayload,
  decompressReplayPayload,
  readBoundedJsonBody,
} from './compression.js';
import {
  CreatedIdCursorSchema,
  LeaderboardCursorSchema,
  RoomCursorSchema,
  decodeCursor,
  encodeCursor,
} from './cursor.js';
import {
  ApiError,
  conflict,
  forbidden,
  formatZodIssues,
  levelValidationFailed,
  notFound,
  payloadTooLarge,
  replayVerificationFailed,
  toErrorResponse,
  unauthorized,
  validationError,
} from './errors.js';
import { SlidingWindowRateLimiter, enforceRateLimits } from './rateLimiter.js';
import type {
  ApiEnv,
  CreateApiAppOptions,
  FriendWithProfile,
  PrivateChallengeDetailRow,
  StoredLevelRecord,
  StoredLevelVersionRecord,
  StoredProfileRecord,
} from './types.js';

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
const UuidSchema = z.uuid();
const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ONE_MINUTE_MS = 60_000;
const GUEST_AUTH_RATE_LIMIT_PER_MIN = 15;
const GUEST_AUTH_MAX_BODY_BYTES = 4096;
const GUEST_AUTH_TTL_SECONDS = 86_400;
const MIN_ROOM_TIME_LIMIT_MS = 10_000;
const MAX_ROOM_TIME_LIMIT_MS = 3_600_000;

function parseUuidParam(raw: string, field: string): string {
  const result = UuidSchema.safeParse(raw);
  if (!result.success) {
    throw validationError(`Invalid UUID for parameter "${field}"`, { field });
  }
  return result.data;
}

function parseQuery<T extends z.ZodType>(c: Context<ApiEnv>, schema: T): z.infer<T> {
  const raw = c.req.query();
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw validationError('Query parameter validation failed', formatZodIssues(result.error));
  }
  return result.data;
}

function toPublicProfileDto(profile: StoredProfileRecord) {
  return PublicProfileSchema.parse({
    id: profile.id,
    username: profile.username,
    avatarUrl: profile.avatarUrl,
    createdAt: profile.createdAt,
  });
}

function toLevelSummaryDto(level: StoredLevelRecord, version: StoredLevelVersionRecord) {
  return LevelSummarySchema.parse({
    id: level.id,
    authorId: level.authorId,
    authorUsername: level.authorUsername,
    title: level.title,
    visibility: level.visibility,
    category: level.category,
    solvabilityStatus: level.solvabilityStatus,
    competitiveEnabled: level.competitiveEnabled,
    publishedVersionId: level.publishedVersionId,
    defaultTimeLimitMs: version.defaultTimeLimitMs,
    createdAt: level.createdAt,
    updatedAt: level.updatedAt,
  });
}

function toFriendEntryDto(row: FriendWithProfile) {
  return FriendEntrySchema.parse({
    friendshipId: row.friendship.id,
    user: row.otherUser,
    status: row.friendship.status,
    direction: row.direction,
    createdAt: row.friendship.createdAt,
  });
}

function toPrivateChallengeDetailDto(detail: PrivateChallengeDetailRow) {
  return PrivateChallengeDetailResponseSchema.parse({
    challenge: {
      id: detail.challenge.id,
      creatorId: detail.challenge.creatorId,
      levelVersionId: detail.challenge.levelVersionId,
      inviteCode: detail.challenge.inviteCode,
      expiresAt: detail.challenge.expiresAt,
      createdAt: detail.challenge.createdAt,
    },
    level: detail.level,
    participants: detail.participants.map((p) => ({
      userId: p.userId,
      username: p.username,
      avatarUrl: p.avatarUrl,
      joinedAt: p.joinedAt,
      solutionId: p.solutionId,
      moveCount: p.moveCount,
      durationMs: p.durationMs,
    })),
  });
}

function canViewLevel(
  level: StoredLevelRecord,
  viewerId: string | null,
  isAcceptedFriend: boolean,
): boolean {
  if (viewerId !== null && level.authorId === viewerId) {
    return true;
  }
  if (level.archivedAt !== null) {
    return false;
  }
  if (level.visibility === 'public') {
    return true;
  }
  if (level.visibility === 'friends') {
    return viewerId !== null && isAcceptedFriend;
  }
  return false;
}

function isLevelEligibleForGlobalRanking(level: StoredLevelRecord): boolean {
  return (
    level.visibility === 'public' &&
    level.competitiveEnabled &&
    level.solvabilityStatus === 'verified' &&
    level.archivedAt === null
  );
}

function assertLevelJsonSize(definition: unknown): void {
  const bytes = Buffer.byteLength(JSON.stringify(definition), 'utf8');
  if (bytes > API_PAYLOAD_LIMITS.levelJsonBytes) {
    throw payloadTooLarge(
      `Level definition exceeds limit of ${API_PAYLOAD_LIMITS.levelJsonBytes} bytes`,
      { bytes, maxBytes: API_PAYLOAD_LIMITS.levelJsonBytes },
    );
  }
}

function assertSafeAvatarUrl(avatarUrl: string | null | undefined): void {
  if (avatarUrl === undefined || avatarUrl === null) return;
  if (avatarUrl.length > 2048 || !/^https?:\/\//i.test(avatarUrl)) {
    throw validationError('avatarUrl must be an http or https URL of at most 2048 characters', {
      field: 'avatarUrl',
    });
  }
}

function generateInviteCode(): string {
  const bytes = randomBytes(8);
  let suffix = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const idx = bytes[i]! % INVITE_CODE_ALPHABET.length;
    suffix += INVITE_CODE_ALPHABET[idx]!;
  }
  return `PBOX-${suffix}`;
}

function resolveClientIp(
  c: Context<ApiEnv>,
  options: Pick<CreateApiAppOptions, 'trustProxyHeaders' | 'getClientIp'>,
): string {
  if (options.getClientIp) {
    const provided = options.getClientIp(c);
    if (provided && provided.trim().length > 0) {
      return provided.trim();
    }
  }
  if (options.trustProxyHeaders) {
    const forwarded = c.req.header('x-forwarded-for');
    if (forwarded) {
      const first = forwarded.split(',')[0]?.trim();
      if (first && first.length <= 64) {
        return first;
      }
    }
    const realIp = c.req.header('x-real-ip')?.trim();
    if (realIp && realIp.length <= 64) {
      return realIp;
    }
  }
  return 'direct';
}

export function createApiApp(options: CreateApiAppOptions): Hono<ApiEnv> {
  const { repository, jwtVerifier } = options;
  const clock = options.clock ?? (() => Date.now());
  const rateLimiter = options.rateLimiter ?? new SlidingWindowRateLimiter({ clock });
  const rateLimits = { ...API_RATE_LIMITS, ...(options.rateLimits ?? {}) };
  const replayCompression = options.replayCompression ?? 'gzip';
  const serviceName = options.serviceName ?? 'parabox-api';
  const serviceVersion = options.serviceVersion ?? '0.1.0';
  const allowedOrigins = new Set(options.corsOrigins ?? DEFAULT_CORS_ORIGINS);
  const allowLanCors = options.allowLanCors ?? false;
  const allowQuickGuestAuth = options.allowQuickGuestAuth ?? false;
  const guestJwtSecret =
    options.guestJwtSecret && options.guestJwtSecret.trim().length > 0
      ? options.guestJwtSecret.trim()
      : undefined;

  const nowIso = (): string => new Date(clock()).toISOString();

  const enforceReadLimit = (c: Context<ApiEnv>): void => {
    const user = c.get('user');
    if (user !== null) {
      enforceRateLimits(c, rateLimiter, [
        {
          key: `read:user:${user.userId}`,
          rule: { limit: rateLimits.authenticatedReadPerMinByUser, windowMs: ONE_MINUTE_MS },
        },
      ]);
    } else {
      enforceRateLimits(c, rateLimiter, [
        {
          key: `read:ip:${c.get('clientIp')}`,
          rule: { limit: rateLimits.publicReadPerMinByIp, windowMs: ONE_MINUTE_MS },
        },
      ]);
    }
  };

  const app = new Hono<ApiEnv>();

  // 1. Request ID & security headers
  app.use('*', async (c, next) => {
    const incoming = c.req.header('x-request-id')?.trim();
    const requestId =
      incoming && REQUEST_ID_RE.test(incoming) ? incoming : `req_${randomUUID()}`;
    c.set('requestId', requestId);
    c.set('user', null);
    c.set('clientIp', resolveClientIp(c, options));
    c.header('X-Request-Id', requestId);
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });

  // 2. Allowlisted CORS (with optional RFC1918 / localhost / *.local LAN allowance)
  app.use(
    '*',
    cors({
      origin: (origin) =>
        isAllowedCorsOrigin(origin, allowedOrigins, allowLanCors) ? origin : null,
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Content-Encoding'],
      exposeHeaders: [
        'X-Request-Id',
        'Retry-After',
        'RateLimit-Limit',
        'RateLimit-Remaining',
        'RateLimit-Reset',
      ],
      maxAge: 600,
      credentials: true,
    }),
  );

  // 3. Global error & not-found handlers using ApiErrorResponseSchema
  app.notFound((c) => toErrorResponse(c, notFound('Route not found'), c.get('requestId')));
  app.onError((err, c) => toErrorResponse(c, err, c.get('requestId')));

  const v1 = new Hono<ApiEnv>();
  const optAuth = optionalAuthMiddleware(jwtVerifier);
  const reqAuth = requireAuthMiddleware();

  // --------------------------------------------------------------------------
  // Health
  // --------------------------------------------------------------------------
  v1.get('/health', optAuth, (c) => {
    enforceReadLimit(c);
    const body = HealthResponseSchema.parse({
      status: 'ok',
      service: serviceName,
      version: serviceVersion,
      engineRulesVersion: ENGINE_RULES_VERSION,
      guestAuthEnabled: Boolean(allowQuickGuestAuth && guestJwtSecret),
    });
    return c.json(body, 200);
  });

  // --------------------------------------------------------------------------
  // Quick Guest Auth (opt-in local/LAN, fail-closed)
  // --------------------------------------------------------------------------
  v1.post('/auth/guest', async (c) => {
    if (!allowQuickGuestAuth) {
      throw forbidden('Quick guest authentication is disabled');
    }
    if (!guestJwtSecret) {
      throw new ApiError(
        503,
        'INTERNAL_ERROR',
        'Quick guest authentication is unavailable: signing secret is not configured',
      );
    }
    enforceRateLimits(c, rateLimiter, [
      {
        key: `auth:guest:ip:${c.get('clientIp')}`,
        rule: { limit: GUEST_AUTH_RATE_LIMIT_PER_MIN, windowMs: ONE_MINUTE_MS },
      },
    ]);

    const body = await readBoundedJsonBody(c.req.raw, GuestTokenRequestSchema, {
      maxBytes: GUEST_AUTH_MAX_BODY_BYTES,
    });

    const userId = body.clientId ?? randomUUID();
    const token = await signJwtForTests(userId, guestJwtSecret, {
      username: body.username,
      expiresIn: '24h',
    });

    if (repository.ensureGuestProfile) {
      await repository.ensureGuestProfile(userId, body.username, nowIso());
    }

    return c.json(
      GuestTokenResponseSchema.parse({
        token,
        userId,
        username: body.username,
        expiresInSeconds: GUEST_AUTH_TTL_SECONDS,
      }),
      200,
    );
  });

  // --------------------------------------------------------------------------
  // Profiles
  // --------------------------------------------------------------------------
  v1.get('/profiles/me', optAuth, reqAuth, async (c) => {
    enforceReadLimit(c);
    const user = c.get('user')!;
    const profile = await repository.getProfileById(user.userId);
    if (!profile) {
      throw notFound('Profile not found');
    }
    return c.json(toPublicProfileDto(profile), 200);
  });

  v1.patch('/profiles/me', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `social:user:${user.userId}`,
        rule: { limit: rateLimits.socialAndRoomsPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const body = await readBoundedJsonBody(c.req.raw, UpdateProfileRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.defaultJsonBytes,
    });
    assertSafeAvatarUrl(body.avatarUrl);
    const updated = await repository.updateProfile(
      user.userId,
      {
        ...(body.username !== undefined ? { username: body.username } : {}),
        ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}),
      },
      nowIso(),
    );
    return c.json(toPublicProfileDto(updated), 200);
  });

  v1.get('/profiles/:username', optAuth, async (c) => {
    enforceReadLimit(c);
    const usernameResult = UsernameSchema.safeParse(c.req.param('username'));
    if (!usernameResult.success) {
      throw validationError('Invalid username parameter', { field: 'username' });
    }
    const profile = await repository.getProfileByUsername(usernameResult.data);
    if (!profile) {
      throw notFound('Profile not found');
    }
    return c.json(toPublicProfileDto(profile), 200);
  });

  // --------------------------------------------------------------------------
  // Levels CRUD & Publish (GR-09, DB-03, API-05)
  // --------------------------------------------------------------------------
  v1.get('/levels', optAuth, async (c) => {
    enforceReadLimit(c);
    const user = c.get('user');
    const query = parseQuery(c, ListLevelsQuerySchema);
    if (query.mine && user === null) {
      throw unauthorized('Authentication required to filter mine=true');
    }
    const decodedCursor = query.cursor
      ? decodeCursor(query.cursor, CreatedIdCursorSchema)
      : undefined;

    const rows = await repository.listLevels({
      viewerId: user?.userId ?? null,
      ...(query.category !== undefined ? { category: query.category } : {}),
      ...(query.visibility !== undefined ? { visibility: query.visibility } : {}),
      ...(query.mine !== undefined ? { mine: query.mine } : {}),
      ...(decodedCursor !== undefined ? { cursor: decodedCursor } : {}),
      limit: query.limit,
    });

    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit);
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor({ k: 'ci' as const, createdAt: last.createdAt, id: last.id })
        : null;

    return c.json(LevelsPageSchema.parse({ items, nextCursor, hasMore }), 200);
  });

  v1.post('/levels', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `level-edit:user:${user.userId}`,
        rule: { limit: rateLimits.editLevelPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);

    const body = await readBoundedJsonBody(c.req.raw, CreateLevelRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.levelJsonBytes,
    });
    assertLevelJsonSize(body.definition);
    const validation = validateLevel(body.definition);

    const created = await repository.createLevel({
      authorId: user.userId,
      title: body.title.trim(),
      visibility: body.visibility,
      definition: body.definition,
      validationWarnings: validation.warnings,
      nowIso: nowIso(),
    });

    return c.json(
      LevelDetailResponseSchema.parse({
        level: toLevelSummaryDto(created.level, created.version),
        versionId: created.version.id,
        definition: created.version.definition,
      }),
      201,
    );
  });

  v1.get('/levels/:id', optAuth, async (c) => {
    enforceReadLimit(c);
    const levelId = parseUuidParam(c.req.param('id'), 'id');
    const user = c.get('user');
    const level = await repository.getLevelById(levelId);
    if (!level) {
      throw notFound('Level not found');
    }
    const isFriend =
      user !== null && level.visibility === 'friends' && level.authorId !== user.userId
        ? await repository.isAcceptedFriend(level.authorId, user.userId)
        : false;
    if (!canViewLevel(level, user?.userId ?? null, isFriend)) {
      throw forbidden('You do not have access to this level');
    }

    const isAuthor = user !== null && level.authorId === user.userId;
    const version =
      !isAuthor && level.publishedVersionId !== null
        ? await repository.getLevelVersionById(level.publishedVersionId)
        : await repository.getLatestLevelVersion(levelId);
    const resolvedVersion =
      version ?? (await repository.getLatestLevelVersion(levelId));
    if (!resolvedVersion) {
      throw notFound('Level version not found');
    }

    return c.json(
      LevelDetailResponseSchema.parse({
        level: toLevelSummaryDto(level, resolvedVersion),
        versionId: resolvedVersion.id,
        definition: resolvedVersion.definition,
      }),
      200,
    );
  });

  v1.patch('/levels/:id', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `level-edit:user:${user.userId}`,
        rule: { limit: rateLimits.editLevelPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const levelId = parseUuidParam(c.req.param('id'), 'id');
    const body = await readBoundedJsonBody(c.req.raw, UpdateLevelRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.levelJsonBytes,
    });

    const existing = await repository.getLevelById(levelId);
    if (!existing) {
      throw notFound('Level not found');
    }
    if (existing.authorId !== user.userId) {
      throw forbidden('Only the level author may edit this level');
    }
    if (existing.archivedAt !== null) {
      throw conflict('Archived levels cannot be modified');
    }

    let validationWarnings = undefined;
    if (body.definition !== undefined) {
      assertLevelJsonSize(body.definition);
      validationWarnings = validateLevel(body.definition).warnings;
    }

    const updated = await repository.updateLevel({
      levelId,
      ...(body.title !== undefined ? { title: body.title.trim() } : {}),
      ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
      ...(body.definition !== undefined ? { definition: body.definition } : {}),
      ...(validationWarnings !== undefined ? { validationWarnings } : {}),
      nowIso: nowIso(),
    });

    return c.json(
      LevelDetailResponseSchema.parse({
        level: toLevelSummaryDto(updated.level, updated.version),
        versionId: updated.version.id,
        definition: updated.version.definition,
      }),
      200,
    );
  });

  v1.delete('/levels/:id', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `level-edit:user:${user.userId}`,
        rule: { limit: rateLimits.editLevelPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const levelId = parseUuidParam(c.req.param('id'), 'id');
    const existing = await repository.getLevelById(levelId);
    if (!existing) {
      throw notFound('Level not found');
    }
    if (existing.authorId !== user.userId) {
      throw forbidden('Only the level author may delete or archive this level');
    }

    const outcome = await repository.deleteOrArchiveLevel(levelId, nowIso());
    return c.json(ArchiveLevelResponseSchema.parse(outcome), 200);
  });

  v1.post('/levels/:id/publish', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `level-publish:user:${user.userId}`,
        rule: { limit: rateLimits.publishLevelPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const levelId = parseUuidParam(c.req.param('id'), 'id');
    const body = await readBoundedJsonBody(c.req.raw, PublishLevelRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.replayUncompressedBytes,
      maxCompressedBytes: API_PAYLOAD_LIMITS.replayCompressedBytes,
      allowCompression: true,
    });

    const existing = await repository.getLevelById(levelId);
    if (!existing) {
      throw notFound('Level not found');
    }
    if (existing.authorId !== user.userId) {
      throw forbidden('Only the level author may publish this level');
    }
    if (existing.archivedAt !== null) {
      throw conflict('Archived levels cannot be published');
    }

    const latestVersion = await repository.getLatestLevelVersion(levelId);
    if (!latestVersion) {
      throw notFound('Level version not found');
    }

    const publishResult = validateForPublish(latestVersion.definition, {
      ...(body.verificationReplay !== undefined
        ? { verificationReplay: body.verificationReplay }
        : {}),
      ...(body.markAuthorTested !== undefined ? { markAuthorTested: body.markAuthorTested } : {}),
      ...(body.manualValidationDocumented !== undefined
        ? { manualValidationDocumented: body.manualValidationDocumented }
        : {}),
      ...(body.enableCompetitiveRanking !== undefined
        ? { enableCompetitiveRanking: body.enableCompetitiveRanking }
        : {}),
    });

    if (!publishResult.publishable) {
      throw levelValidationFailed('Level failed publication validation (GR-09)', {
        errors: publishResult.errors,
        structuralErrors: publishResult.structural.errors,
        warnings: publishResult.warnings,
      });
    }

    const nextVisibility = body.visibility ?? existing.visibility;
    const competitiveEnabled =
      publishResult.competitiveEligible &&
      (body.enableCompetitiveRanking ?? publishResult.effectiveCategory !== 'community');

    const published = await repository.publishLevel({
      levelId,
      versionId: latestVersion.id,
      visibility: nextVisibility,
      category: publishResult.effectiveCategory,
      solvabilityStatus: publishResult.effectiveSolvabilityStatus,
      competitiveEnabled,
      nowIso: nowIso(),
      refreshGlobalLeaderboard:
        (nextVisibility === 'public' && competitiveEnabled) ||
        isLevelEligibleForGlobalRanking(existing),
    });

    return c.json(
      PublishLevelResponseSchema.parse({
        level: toLevelSummaryDto(published.level, published.version),
        publishedVersionId: latestVersion.id,
        validation: publishResult.structural,
      }),
      200,
    );
  });

  // --------------------------------------------------------------------------
  // Attempts & Solutions (GR-08, GR-10, GR-12, DB-01, DB-02, DB-04)
  // --------------------------------------------------------------------------
  v1.post('/levels/:id/attempts', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `attempt:user:${user.userId}`,
        rule: { limit: rateLimits.startAttemptPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const levelId = parseUuidParam(c.req.param('id'), 'id');
    const body = await readBoundedJsonBody(c.req.raw, StartAttemptRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.defaultJsonBytes,
    });

    const level = await repository.getLevelById(levelId);
    if (!level) {
      throw notFound('Level not found');
    }
    if (level.archivedAt !== null) {
      throw conflict('Level is archived and cannot accept new attempts');
    }
    const isFriend =
      level.visibility === 'friends' && level.authorId !== user.userId
        ? await repository.isAcceptedFriend(level.authorId, user.userId)
        : false;
    if (!canViewLevel(level, user.userId, isFriend)) {
      throw forbidden('You do not have access to this level');
    }

    const version = await repository.getLevelVersionById(body.levelVersionId);
    if (!version || version.levelId !== levelId) {
      throw notFound('Level version not found for this level');
    }

    const maxUndoCount =
      body.mode === 'normal'
        ? null
        : (body.maxUndoCount ?? DEFAULT_COMPETITIVE_MAX_UNDO_COUNT);

    const attempt = await repository.createAttempt({
      userId: user.userId,
      levelVersionId: version.id,
      mode: body.mode,
      maxUndoCount,
      startedAt: nowIso(),
    });

    return c.json(
      StartAttemptResponseSchema.parse({
        attemptId: attempt.id,
        levelVersionId: attempt.levelVersionId,
        mode: attempt.mode,
        maxUndoCount: attempt.maxUndoCount,
        startedAt: attempt.startedAt,
        status: attempt.status,
      }),
      201,
    );
  });

  v1.post('/levels/:id/solutions', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `solution:user:${user.userId}`,
        rule: { limit: rateLimits.submitSolutionPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
      {
        key: `solution:ip:${c.get('clientIp')}`,
        rule: { limit: rateLimits.submitSolutionPerMinByIp, windowMs: ONE_MINUTE_MS },
      },
    ]);

    const levelId = parseUuidParam(c.req.param('id'), 'id');
    const body = await readBoundedJsonBody(c.req.raw, SubmitSolutionRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.replayUncompressedBytes,
      maxCompressedBytes: API_PAYLOAD_LIMITS.replayCompressedBytes,
      allowCompression: true,
    });

    const attempt = await repository.getAttemptById(body.attemptId);
    if (!attempt) {
      throw notFound('Attempt not found');
    }
    if (attempt.userId !== user.userId) {
      throw forbidden('You do not own this attempt');
    }
    if (attempt.levelId !== levelId) {
      throw validationError('Attempt does not belong to the specified level', {
        field: 'attemptId',
      });
    }
    if (attempt.status !== 'active') {
      throw conflict('Attempt has already been completed or abandoned');
    }

    const level = await repository.getLevelById(levelId);
    if (!level) {
      throw notFound('Level not found');
    }
    if (level.archivedAt !== null) {
      throw conflict('Level is archived and cannot accept solutions');
    }
    const isFriend =
      level.visibility === 'friends' && level.authorId !== user.userId
        ? await repository.isAcceptedFriend(level.authorId, user.userId)
        : false;
    if (!canViewLevel(level, user.userId, isFriend)) {
      throw forbidden('You do not have access to this level');
    }

    const version = await repository.getLevelVersionById(attempt.levelVersionId);
    if (!version) {
      throw notFound('Level version not found');
    }

    if (
      body.replayPayload.levelVersionId !== undefined &&
      body.replayPayload.levelVersionId !== version.id
    ) {
      throw replayVerificationFailed('Replay levelVersionId does not match attempt version', {
        reason: 'LEVEL_MISMATCH',
      });
    }

    const expectedModeConfig: ReplayModeConfig =
      attempt.mode === 'competitive'
        ? {
            mode: 'competitive',
            maxUndoCount: attempt.maxUndoCount ?? DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
          }
        : { mode: 'normal' };

    const verification = verifyReplay(version.definition, body.replayPayload, {
      expectedModeConfig,
    });

    if (!verification.valid) {
      throw replayVerificationFailed(
        `Replay verification failed: ${verification.reason}`,
        {
          reason: verification.reason,
          ...(verification.failedInputIndex !== undefined
            ? { failedInputIndex: verification.failedInputIndex }
            : {}),
          ...(verification.failedMoveSeq !== undefined
            ? { failedMoveSeq: verification.failedMoveSeq }
            : {}),
          ...(verification.rejectedReason !== undefined
            ? { rejectedReason: verification.rejectedReason }
            : {}),
          ...(verification.expectedHash !== undefined
            ? { expectedHash: verification.expectedHash }
            : {}),
          ...(verification.actualHash !== undefined
            ? { actualHash: verification.actualHash }
            : {}),
        },
      );
    }

    if (!verification.solved) {
      throw replayVerificationFailed('Replay is valid but does not reach a solved state', {
        reason: 'REPLAY_NOT_SOLVED',
        status: verification.status,
      });
    }

    // Authoritative server duration (GR-10): client executionTimeMs is completely ignored.
    const startedAtMs = Date.parse(attempt.startedAt);
    const completedAtMs = Math.max(clock(), startedAtMs);
    const durationMs = completedAtMs - startedAtMs;
    const completedAtIso = new Date(completedAtMs).toISOString();

    const compressed = await compressReplayPayload(body.replayPayload, replayCompression);
    const result = await repository.completeAttemptAndUpsertSolution({
      attemptId: attempt.id,
      userId: user.userId,
      levelVersionId: version.id,
      completedAt: completedAtIso,
      moveCount: verification.moveCount,
      undoCount: verification.undoCount,
      durationMs,
      engineRulesVersion: body.replayPayload.engineRulesVersion,
      replayFormatVersion: body.replayPayload.replayFormatVersion,
      finalStateHash: verification.finalStateHash,
      replayPayload: compressed.bytes,
      replayCompression: compressed.codec,
      replayUncompressedBytes: compressed.uncompressedBytes,
      replayCompressedBytes: compressed.compressedBytes,
      refreshGlobalLeaderboard: isLevelEligibleForGlobalRanking(level),
      nowIso: completedAtIso,
    });

    return c.json(
      SubmitSolutionResponseSchema.parse({
        solutionId: result.solutionId,
        attemptId: attempt.id,
        levelVersionId: version.id,
        moveCount: verification.moveCount,
        undoCount: verification.undoCount,
        durationMs,
        finalStateHash: verification.finalStateHash,
        rank: result.rank,
        improved: result.improved,
      }),
      201,
    );
  });

  v1.get('/solutions/:id/replay', optAuth, async (c) => {
    enforceReadLimit(c);
    const solutionId = parseUuidParam(c.req.param('id'), 'id');
    const user = c.get('user');

    const ctx = await repository.getSolutionWithAccessContext(solutionId, user?.userId ?? null);
    if (!ctx) {
      throw notFound('Solution not found');
    }

    const viewerId = user?.userId ?? null;
    const allowed =
      (viewerId !== null && ctx.solution.userId === viewerId) ||
      canViewLevel(ctx.level, viewerId, ctx.isAcceptedFriendOfAuthor) ||
      ctx.isPrivateChallengeMember;

    if (!allowed) {
      throw forbidden('You do not have permission to view this replay');
    }

    const decompressed = await decompressReplayPayload(
      ctx.solution.replayPayload,
      ctx.solution.replayCompression,
    );
    let parsedReplay: unknown;
    try {
      parsedReplay = JSON.parse(decompressed.toString('utf8'));
    } catch {
      throw validationError('Stored replay payload is not valid JSON');
    }
    const replayPayload = ReplayPayloadSchema.parse(parsedReplay);

    return c.json(
      ReplayResponseSchema.parse({
        solutionId: ctx.solution.id,
        levelVersionId: ctx.solution.levelVersionId,
        userId: ctx.solution.userId,
        username: ctx.solution.username,
        moveCount: ctx.solution.moveCount,
        durationMs: ctx.solution.durationMs,
        replayPayload,
      }),
      200,
    );
  });

  // --------------------------------------------------------------------------
  // Leaderboards (GR-10, API-02, DB-04)
  // --------------------------------------------------------------------------
  v1.get('/levels/:id/leaderboard', optAuth, async (c) => {
    enforceReadLimit(c);
    const levelId = parseUuidParam(c.req.param('id'), 'id');
    const query = parseQuery(c, LeaderboardQuerySchema);
    const user = c.get('user');

    if (query.scope === 'friends' && user === null) {
      throw unauthorized('Authentication required for friends leaderboard');
    }

    const level = await repository.getLevelById(levelId);
    if (!level) {
      throw notFound('Level not found');
    }
    const isFriend =
      user !== null && level.visibility === 'friends' && level.authorId !== user.userId
        ? await repository.isAcceptedFriend(level.authorId, user.userId)
        : false;
    if (!canViewLevel(level, user?.userId ?? null, isFriend)) {
      throw forbidden('You do not have access to this level leaderboard');
    }

    const targetVersionId =
      level.publishedVersionId ?? (await repository.getLatestLevelVersion(levelId))?.id;
    if (!targetVersionId) {
      return c.json(
        LeaderboardPageSchema.parse({ items: [], nextCursor: null, hasMore: false }),
        200,
      );
    }

    const cursor = query.cursor
      ? decodeCursor(query.cursor, LeaderboardCursorSchema)
      : undefined;

    const rows = await repository.getLeaderboard({
      levelVersionId: targetVersionId,
      scope: query.scope,
      viewerId: user?.userId ?? null,
      ...(cursor !== undefined ? { cursor } : {}),
      limit: query.limit,
    });

    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit);
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor({
            k: 'lb' as const,
            moveCount: last.moveCount,
            durationMs: last.durationMs,
            solutionId: last.solutionId,
          })
        : null;

    return c.json(LeaderboardPageSchema.parse({ items, nextCursor, hasMore }), 200);
  });

  // --------------------------------------------------------------------------
  // Friends
  // --------------------------------------------------------------------------
  v1.get('/friends', optAuth, reqAuth, async (c) => {
    enforceReadLimit(c);
    const user = c.get('user')!;
    const query = parseQuery(c, ListFriendsQuerySchema);
    const cursor = query.cursor ? decodeCursor(query.cursor, CreatedIdCursorSchema) : undefined;

    const rows = await repository.listFriends({
      userId: user.userId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(cursor !== undefined ? { cursor } : {}),
      limit: query.limit,
    });

    const hasMore = rows.length > query.limit;
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor({
            k: 'ci' as const,
            createdAt: last.friendship.createdAt,
            id: last.friendship.id,
          })
        : null;

    return c.json(
      FriendsPageSchema.parse({
        items: pageRows.map(toFriendEntryDto),
        nextCursor,
        hasMore,
      }),
      200,
    );
  });

  v1.post('/friends/requests', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `social:user:${user.userId}`,
        rule: { limit: rateLimits.socialAndRoomsPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const body = await readBoundedJsonBody(c.req.raw, SendFriendRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.defaultJsonBytes,
    });

    const target = await repository.getProfileByUsername(body.addresseeUsername);
    if (!target) {
      throw notFound('Target user not found');
    }
    if (target.id === user.userId) {
      throw validationError('Cannot send a friend request to yourself', {
        field: 'addresseeUsername',
      });
    }

    const existing = await repository.getFriendshipBetween(user.userId, target.id);
    if (existing !== null) {
      throw conflict('A friendship or request already exists between these users');
    }

    const created = await repository.createFriendRequest(user.userId, target.id, nowIso());
    return c.json(toFriendEntryDto(created), 201);
  });

  v1.patch('/friends/requests/:id', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `social:user:${user.userId}`,
        rule: { limit: rateLimits.socialAndRoomsPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const friendshipId = parseUuidParam(c.req.param('id'), 'id');
    const body = await readBoundedJsonBody(c.req.raw, RespondFriendRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.defaultJsonBytes,
    });

    const existing = await repository.getFriendshipById(friendshipId);
    if (!existing) {
      throw notFound('Friend request not found');
    }
    if (existing.addresseeId !== user.userId) {
      throw forbidden('Only the recipient of a friend request may respond to it');
    }
    if (existing.status !== 'pending') {
      throw conflict('Friend request is no longer pending');
    }

    const nextStatus =
      body.action === 'accept'
        ? 'accepted'
        : body.action === 'decline'
          ? 'declined'
          : 'blocked';

    const updated = await repository.updateFriendshipStatus(
      friendshipId,
      nextStatus,
      user.userId,
      nowIso(),
    );
    return c.json(toFriendEntryDto(updated), 200);
  });

  v1.delete('/friends/:id', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `social:user:${user.userId}`,
        rule: { limit: rateLimits.socialAndRoomsPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const friendshipId = parseUuidParam(c.req.param('id'), 'id');
    const existing = await repository.getFriendshipById(friendshipId);
    if (!existing) {
      throw notFound('Friendship not found');
    }

    const isAddressee = existing.addresseeId === user.userId;
    const isRequester = existing.requesterId === user.userId;
    if (!isAddressee && !isRequester) {
      throw forbidden('You are not a participant in this friendship');
    }
    if (isRequester && existing.status === 'blocked') {
      throw forbidden('A blocked requester cannot remove this friendship record');
    }

    await repository.deleteFriendship(friendshipId);
    return c.body(null, 204);
  });

  // --------------------------------------------------------------------------
  // Private Challenges
  // --------------------------------------------------------------------------
  v1.post('/challenges/private', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `social:user:${user.userId}`,
        rule: { limit: rateLimits.socialAndRoomsPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const body = await readBoundedJsonBody(c.req.raw, CreatePrivateChallengeRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.defaultJsonBytes,
    });

    if (Date.parse(body.expiresAt) <= clock()) {
      throw validationError('expiresAt must be in the future', { field: 'expiresAt' });
    }

    const loaded = await repository.getLevelSummaryByVersionId(body.levelVersionId);
    if (!loaded) {
      throw notFound('Level version not found');
    }
    if (loaded.level.archivedAt !== null) {
      throw conflict('Cannot create a challenge for an archived level');
    }
    const isFriend =
      loaded.level.visibility === 'friends' && loaded.level.authorId !== user.userId
        ? await repository.isAcceptedFriend(loaded.level.authorId, user.userId)
        : false;
    if (!canViewLevel(loaded.level, user.userId, isFriend)) {
      throw forbidden('You do not have access to this level version');
    }

    let created = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        created = await repository.createPrivateChallenge({
          creatorId: user.userId,
          levelVersionId: body.levelVersionId,
          inviteCode: generateInviteCode(),
          expiresAt: body.expiresAt,
          nowIso: nowIso(),
        });
        break;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'CONFLICT' && attempt < 4) {
          continue;
        }
        throw err;
      }
    }

    if (!created) {
      throw conflict('Could not generate a unique invite code');
    }

    return c.json(
      PrivateChallengeResponseSchema.parse({
        id: created.id,
        creatorId: created.creatorId,
        levelVersionId: created.levelVersionId,
        inviteCode: created.inviteCode,
        expiresAt: created.expiresAt,
        createdAt: created.createdAt,
      }),
      201,
    );
  });

  v1.get('/challenges/private/:code', optAuth, reqAuth, async (c) => {
    enforceReadLimit(c);
    const user = c.get('user')!;
    const codeResult = InviteCodeSchema.safeParse(c.req.param('code'));
    if (!codeResult.success) {
      throw validationError('Invalid invite code format', { field: 'code' });
    }

    const detail = await repository.getPrivateChallengeByCode(codeResult.data);
    if (!detail) {
      throw notFound('Private challenge not found');
    }

    const isMember =
      detail.challenge.creatorId === user.userId ||
      (await repository.isPrivateChallengeMember(detail.challenge.id, user.userId));
    if (!isMember) {
      throw forbidden('Only challenge participants may view this private challenge');
    }

    return c.json(toPrivateChallengeDetailDto(detail), 200);
  });

  v1.post('/challenges/private/:code/join', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `challenge-join:user:${user.userId}`,
        rule: { limit: rateLimits.joinPrivateChallengePerMin, windowMs: ONE_MINUTE_MS },
      },
      {
        key: `challenge-join:ip:${c.get('clientIp')}`,
        rule: { limit: rateLimits.joinPrivateChallengePerMin, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const codeResult = InviteCodeSchema.safeParse(c.req.param('code'));
    if (!codeResult.success) {
      throw validationError('Invalid invite code format', { field: 'code' });
    }

    const detail = await repository.getPrivateChallengeByCode(codeResult.data);
    if (!detail) {
      throw notFound('Private challenge not found');
    }
    if (Date.parse(detail.challenge.expiresAt) <= clock()) {
      throw conflict('Private challenge has expired');
    }

    await repository.joinPrivateChallenge(detail.challenge.id, user.userId, nowIso());
    const refreshed = await repository.getPrivateChallengeByCode(codeResult.data);
    if (!refreshed) {
      throw notFound('Private challenge not found');
    }
    return c.json(toPrivateChallengeDetailDto(refreshed), 200);
  });

  // --------------------------------------------------------------------------
  // Daily Challenges (DB-05, GR-09)
  // --------------------------------------------------------------------------
  v1.get('/challenges/daily/today', optAuth, async (c) => {
    enforceReadLimit(c);
    const currentIso = nowIso();
    const todayDate = currentIso.slice(0, 10);
    const daily = await repository.getOrSelectDailyChallenge(todayDate, currentIso);
    if (!daily) {
      throw notFound('No eligible daily challenge is available');
    }
    return c.json(
      DailyChallengeResponseSchema.parse({
        challengeDate: daily.challenge.challengeDate,
        levelVersionId: daily.challenge.levelVersionId,
        level: daily.level,
      }),
      200,
    );
  });

  v1.get('/challenges/daily/:date/leaderboard', optAuth, async (c) => {
    enforceReadLimit(c);
    const dateResult = IsoDateSchema.safeParse(c.req.param('date'));
    if (!dateResult.success) {
      throw validationError('Invalid date parameter (expected YYYY-MM-DD)', { field: 'date' });
    }
    const query = parseQuery(c, LeaderboardQuerySchema);
    const user = c.get('user');
    if (query.scope === 'friends' && user === null) {
      throw unauthorized('Authentication required for friends leaderboard');
    }
    const daily = await repository.getDailyChallengeByDate(dateResult.data);
    if (!daily) {
      throw notFound('Daily challenge not found for the specified date');
    }

    const cursor = query.cursor
      ? decodeCursor(query.cursor, LeaderboardCursorSchema)
      : undefined;

    const rows = await repository.getLeaderboard({
      levelVersionId: daily.challenge.levelVersionId,
      scope: query.scope,
      viewerId: user?.userId ?? null,
      ...(cursor !== undefined ? { cursor } : {}),
      limit: query.limit,
    });

    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit);
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor({
            k: 'lb' as const,
            moveCount: last.moveCount,
            durationMs: last.durationMs,
            solutionId: last.solutionId,
          })
        : null;

    return c.json(LeaderboardPageSchema.parse({ items, nextCursor, hasMore }), 200);
  });

  // --------------------------------------------------------------------------
  // Multiplayer Room HTTP Discovery (MP-01, MP-04)
  // --------------------------------------------------------------------------
  v1.get('/multiplayer/rooms', optAuth, reqAuth, async (c) => {
    enforceReadLimit(c);
    const query = parseQuery(c, CursorPaginationQuerySchema);
    const cursor = query.cursor ? decodeCursor(query.cursor, RoomCursorSchema) : undefined;

    const rows = await repository.listActiveRooms({
      ...(cursor !== undefined ? { cursor } : {}),
      limit: query.limit,
    });

    const hasMore = rows.length > query.limit;
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor({
            k: 'rm' as const,
            createdAt: last.createdAt,
            roomId: last.roomId,
          })
        : null;

    const items = pageRows.map((r) =>
      MultiplayerRoomSummarySchema.parse({
        roomId: r.roomId,
        levelVersionId: r.levelVersionId,
        mode: r.mode,
        phase: r.phase,
        playerCount: r.playerCount,
        maxPlayers: r.maxPlayers,
        isPrivate: r.isPrivate,
      }),
    );

    return c.json(MultiplayerRoomsPageSchema.parse({ items, nextCursor, hasMore }), 200);
  });

  v1.post('/multiplayer/rooms', optAuth, reqAuth, async (c) => {
    const user = c.get('user')!;
    enforceRateLimits(c, rateLimiter, [
      {
        key: `social:user:${user.userId}`,
        rule: { limit: rateLimits.socialAndRoomsPerMinByUser, windowMs: ONE_MINUTE_MS },
      },
    ]);
    const body = await readBoundedJsonBody(c.req.raw, CreateMultiplayerRoomRequestSchema, {
      maxBytes: API_PAYLOAD_LIMITS.defaultJsonBytes,
    });

    const loaded = await repository.getLevelSummaryByVersionId(body.levelVersionId);
    if (!loaded) {
      throw notFound('Level version not found');
    }
    if (loaded.level.archivedAt !== null) {
      throw conflict('Cannot create a room for an archived level');
    }
    const isFriend =
      loaded.level.visibility === 'friends' && loaded.level.authorId !== user.userId
        ? await repository.isAcceptedFriend(loaded.level.authorId, user.userId)
        : false;
    if (!canViewLevel(loaded.level, user.userId, isFriend)) {
      throw forbidden('You do not have access to this level version');
    }

    // MP-04: dynamic time limit derived from level version metadata, bounded safely.
    const timeLimitMs = body.timeLimitMs ?? loaded.version.defaultTimeLimitMs;
    if (timeLimitMs < MIN_ROOM_TIME_LIMIT_MS || timeLimitMs > MAX_ROOM_TIME_LIMIT_MS) {
      throw validationError(
        `timeLimitMs must be between ${MIN_ROOM_TIME_LIMIT_MS} and ${MAX_ROOM_TIME_LIMIT_MS}`,
        {
          field: 'timeLimitMs',
          min: MIN_ROOM_TIME_LIMIT_MS,
          max: MAX_ROOM_TIME_LIMIT_MS,
        },
      );
    }

    const roomId = `room_${randomBytes(8).toString('hex')}`;
    const created = await repository.createRoom({
      roomId,
      levelVersionId: body.levelVersionId,
      mode: body.mode,
      maxPlayers: body.maxPlayers,
      maxUndoCount: body.maxUndoCount,
      timeLimitMs,
      allowProgressTiebreak: body.allowProgressTiebreak,
      isPrivate: body.isPrivate,
      nowIso: nowIso(),
    });

    return c.json(
      MultiplayerRoomSummarySchema.parse({
        roomId: created.roomId,
        levelVersionId: created.levelVersionId,
        mode: created.mode,
        phase: created.status,
        playerCount: 0,
        maxPlayers: created.maxPlayers,
        isPrivate: created.isPrivate,
      }),
      201,
    );
  });

  app.route('/api/v1', v1);
  return app;
}
