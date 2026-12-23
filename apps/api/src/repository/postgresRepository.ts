import { Pool, type PoolClient, type PoolConfig } from 'pg';
import type {
  ArchiveLevelResponse,
  AttemptStatus,
  EngineMode,
  FriendshipStatus,
  LevelCategory,
  LevelDefinition,
  LevelSummary,
  LevelVisibility,
  MultiplayerMode,
  MultiplayerPhase,
  ReplayCompressionCodec,
  SolvabilityStatus,
  ValidationIssue,
} from '@parabox/shared';
import { conflict, notFound, validationError } from '../errors.js';
import type {
  CompleteAttemptAndUpsertInput,
  CompleteAttemptAndUpsertResult,
  DailyChallengeWithLevel,
  FriendWithProfile,
  LevelWithVersion,
  PrivateChallengeDetailRow,
  RankedLeaderboardRow,
  RoomDiscoveryRow,
  SolutionWithAccessContext,
  StoredAttemptRecord,
  StoredDailyChallengeRecord,
  StoredFriendshipRecord,
  StoredLevelRecord,
  StoredLevelVersionRecord,
  StoredMultiplayerMatchRecord,
  StoredPrivateChallengeRecord,
  StoredProfileRecord,
} from '../types.js';
import type {
  ApiRepository,
  CreateAttemptInput,
  CreateLevelInput,
  CreatePrivateChallengeInput,
  CreateRoomInput,
  LeaderboardQueryInput,
  ListFriendsFilter,
  ListLevelsFilter,
  ListRoomsFilter,
  PublishLevelInput,
  UpdateLevelInput,
} from './types.js';

function isPgError(err: unknown): err is { code: string; constraint?: string; detail?: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string'
  );
}

function mapPgError(err: unknown, fallbackConflictMessage: string): never {
  if (isPgError(err)) {
    if (err.code === '23505') {
      throw conflict(fallbackConflictMessage);
    }
    if (err.code === '23514' || err.code === '22P02') {
      throw validationError('Database constraint rejected the request');
    }
    if (err.code === '23001') {
      throw conflict('Operation restricted to preserve historical data');
    }
    if (err.code === 'P0002') {
      throw notFound('No eligible resource found');
    }
  }
  throw err;
}

const TS_UTC = (col: string): string =>
  `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const TS_UTC_NULLABLE = (col: string): string =>
  `CASE WHEN ${col} IS NULL THEN NULL ELSE ${TS_UTC(col)} END`;

interface ProfileRow {
  id: string;
  username: string;
  username_normalized: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

interface LevelRow {
  id: string;
  author_id: string;
  author_username: string;
  title: string;
  visibility: LevelVisibility;
  category: LevelCategory;
  solvability_status: SolvabilityStatus;
  competitive_enabled: boolean;
  published_version_id: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface LevelVersionRow {
  id: string;
  level_id: string;
  version_number: number;
  schema_version: number;
  definition: LevelDefinition;
  default_time_limit_ms: number;
  validation_warnings: ValidationIssue[];
  created_at: string;
}

interface LevelSummaryRow extends LevelRow {
  default_time_limit_ms: number;
}

interface AttemptRow {
  id: string;
  user_id: string;
  level_version_id: string;
  level_id: string;
  mode: EngineMode;
  max_undo_count: number | null;
  started_at: string;
  completed_at: string | null;
  status: AttemptStatus;
}

interface FriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: string;
  updated_at: string;
}

interface FriendJoinRow extends FriendshipRow {
  other_id: string;
  other_username: string;
  other_avatar_url: string | null;
  other_created_at: string;
}

function mapProfile(row: ProfileRow): StoredProfileRecord {
  return {
    id: row.id,
    username: row.username,
    usernameNormalized: row.username_normalized,
    avatarUrl: row.avatar_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLevel(row: LevelRow): StoredLevelRecord {
  return {
    id: row.id,
    authorId: row.author_id,
    authorUsername: row.author_username,
    title: row.title,
    visibility: row.visibility,
    category: row.category,
    solvabilityStatus: row.solvability_status,
    competitiveEnabled: row.competitive_enabled,
    publishedVersionId: row.published_version_id,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLevelVersion(row: LevelVersionRow): StoredLevelVersionRecord {
  return {
    id: row.id,
    levelId: row.level_id,
    versionNumber: row.version_number,
    schemaVersion: row.schema_version,
    definition: row.definition,
    defaultTimeLimitMs: row.default_time_limit_ms,
    validationWarnings: Array.isArray(row.validation_warnings) ? row.validation_warnings : [],
    createdAt: row.created_at,
  };
}

function mapLevelSummary(row: LevelSummaryRow): LevelSummary {
  return {
    id: row.id,
    authorId: row.author_id,
    authorUsername: row.author_username,
    title: row.title,
    visibility: row.visibility,
    category: row.category,
    solvabilityStatus: row.solvability_status,
    competitiveEnabled: row.competitive_enabled,
    publishedVersionId: row.published_version_id,
    defaultTimeLimitMs: row.default_time_limit_ms,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAttempt(row: AttemptRow): StoredAttemptRecord {
  return {
    id: row.id,
    userId: row.user_id,
    levelVersionId: row.level_version_id,
    levelId: row.level_id,
    mode: row.mode,
    maxUndoCount: row.max_undo_count,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    status: row.status,
  };
}

function mapFriendship(row: FriendshipRow): StoredFriendshipRecord {
  return {
    id: row.id,
    requesterId: row.requester_id,
    addresseeId: row.addressee_id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class PostgresApiRepository implements ApiRepository {
  private readonly pool: Pool;
  private readonly ownsPool: boolean;

  constructor(configOrPool: Pool | PoolConfig | string) {
    if (configOrPool instanceof Pool) {
      this.pool = configOrPool;
      this.ownsPool = false;
    } else if (typeof configOrPool === 'string') {
      this.pool = new Pool({ connectionString: configOrPool });
      this.ownsPool = true;
    } else {
      this.pool = new Pool(configOrPool);
      this.ownsPool = true;
    }
  }

  private async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  public async close(): Promise<void> {
    if (this.ownsPool) {
      await this.pool.end();
    }
  }

  // --- Profiles ---

  public async getProfileById(userId: string): Promise<StoredProfileRecord | null> {
    const res = await this.pool.query<ProfileRow>(
      `SELECT id, username, username_normalized, avatar_url,
              ${TS_UTC('created_at')} AS created_at,
              ${TS_UTC('updated_at')} AS updated_at
       FROM public.profiles
       WHERE id = $1::uuid`,
      [userId],
    );
    const row = res.rows[0];
    return row ? mapProfile(row) : null;
  }

  public async getProfileByUsername(username: string): Promise<StoredProfileRecord | null> {
    const res = await this.pool.query<ProfileRow>(
      `SELECT id, username, username_normalized, avatar_url,
              ${TS_UTC('created_at')} AS created_at,
              ${TS_UTC('updated_at')} AS updated_at
       FROM public.profiles
       WHERE username_normalized = $1`,
      [username.toLowerCase()],
    );
    const row = res.rows[0];
    return row ? mapProfile(row) : null;
  }

  public async updateProfile(
    userId: string,
    patch: { readonly username?: string; readonly avatarUrl?: string | null },
    nowIso: string,
  ): Promise<StoredProfileRecord> {
    const sets: string[] = [];
    const params: unknown[] = [];

    if (patch.username !== undefined) {
      params.push(patch.username);
      sets.push(`username = $${params.length}`);
    }
    if (patch.avatarUrl !== undefined) {
      params.push(patch.avatarUrl);
      sets.push(`avatar_url = $${params.length}`);
    }
    params.push(nowIso);
    sets.push(`updated_at = $${params.length}::timestamptz`);
    params.push(userId);

    try {
      const res = await this.pool.query<ProfileRow>(
        `UPDATE public.profiles
         SET ${sets.join(', ')}
         WHERE id = $${params.length}::uuid
         RETURNING id, username, username_normalized, avatar_url,
                   ${TS_UTC('created_at')} AS created_at,
                   ${TS_UTC('updated_at')} AS updated_at`,
        params,
      );
      const row = res.rows[0];
      if (!row) {
        throw notFound('Profile not found');
      }
      return mapProfile(row);
    } catch (err) {
      mapPgError(err, 'Username is already taken');
    }
  }

  // --- Friendships ---

  public async isAcceptedFriend(userAId: string, userBId: string): Promise<boolean> {
    const res = await this.pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM public.friendships f
         WHERE LEAST(f.requester_id, f.addressee_id) = LEAST($1::uuid, $2::uuid)
           AND GREATEST(f.requester_id, f.addressee_id) = GREATEST($1::uuid, $2::uuid)
           AND f.status = 'accepted'
       ) AS exists`,
      [userAId, userBId],
    );
    return res.rows[0]?.exists === true;
  }

  public async listFriends(filter: ListFriendsFilter): Promise<FriendWithProfile[]> {
    const params: unknown[] = [filter.userId];
    const conditions: string[] = [
      '(f.requester_id = $1::uuid OR f.addressee_id = $1::uuid)',
    ];

    if (filter.status !== undefined) {
      params.push(filter.status);
      conditions.push(`f.status = $${params.length}`);
    }
    if (filter.cursor !== undefined) {
      params.push(filter.cursor.createdAt, filter.cursor.id);
      conditions.push(
        `(f.created_at, f.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`,
      );
    }
    params.push(filter.limit + 1);

    const res = await this.pool.query<FriendJoinRow>(
      `SELECT f.id, f.requester_id, f.addressee_id, f.status,
              ${TS_UTC('f.created_at')} AS created_at,
              ${TS_UTC('f.updated_at')} AS updated_at,
              p.id AS other_id,
              p.username AS other_username,
              p.avatar_url AS other_avatar_url,
              ${TS_UTC('p.created_at')} AS other_created_at
       FROM public.friendships f
       JOIN public.profiles p
         ON p.id = CASE WHEN f.requester_id = $1::uuid THEN f.addressee_id ELSE f.requester_id END
       WHERE ${conditions.join(' AND ')}
       ORDER BY f.created_at DESC, f.id DESC
       LIMIT $${params.length}`,
      params,
    );

    return res.rows.map((row) => ({
      friendship: mapFriendship(row),
      otherUser: {
        id: row.other_id,
        username: row.other_username,
        avatarUrl: row.other_avatar_url,
        createdAt: row.other_created_at,
      },
      direction: row.requester_id === filter.userId ? 'outgoing' : 'incoming',
    }));
  }

  public async getFriendshipById(friendshipId: string): Promise<StoredFriendshipRecord | null> {
    const res = await this.pool.query<FriendshipRow>(
      `SELECT id, requester_id, addressee_id, status,
              ${TS_UTC('created_at')} AS created_at,
              ${TS_UTC('updated_at')} AS updated_at
       FROM public.friendships
       WHERE id = $1::uuid`,
      [friendshipId],
    );
    const row = res.rows[0];
    return row ? mapFriendship(row) : null;
  }

  public async getFriendshipBetween(
    userAId: string,
    userBId: string,
  ): Promise<StoredFriendshipRecord | null> {
    const res = await this.pool.query<FriendshipRow>(
      `SELECT id, requester_id, addressee_id, status,
              ${TS_UTC('created_at')} AS created_at,
              ${TS_UTC('updated_at')} AS updated_at
       FROM public.friendships
       WHERE LEAST(requester_id, addressee_id) = LEAST($1::uuid, $2::uuid)
         AND GREATEST(requester_id, addressee_id) = GREATEST($1::uuid, $2::uuid)`,
      [userAId, userBId],
    );
    const row = res.rows[0];
    return row ? mapFriendship(row) : null;
  }

  public async createFriendRequest(
    requesterId: string,
    addresseeId: string,
    nowIso: string,
  ): Promise<FriendWithProfile> {
    try {
      const res = await this.pool.query<FriendJoinRow>(
        `WITH inserted AS (
           INSERT INTO public.friendships (requester_id, addressee_id, status, created_at, updated_at)
           VALUES ($1::uuid, $2::uuid, 'pending', $3::timestamptz, $3::timestamptz)
           RETURNING *
         )
         SELECT f.id, f.requester_id, f.addressee_id, f.status,
                ${TS_UTC('f.created_at')} AS created_at,
                ${TS_UTC('f.updated_at')} AS updated_at,
                p.id AS other_id,
                p.username AS other_username,
                p.avatar_url AS other_avatar_url,
                ${TS_UTC('p.created_at')} AS other_created_at
         FROM inserted f
         JOIN public.profiles p ON p.id = f.addressee_id`,
        [requesterId, addresseeId, nowIso],
      );
      const row = res.rows[0]!;
      return {
        friendship: mapFriendship(row),
        otherUser: {
          id: row.other_id,
          username: row.other_username,
          avatarUrl: row.other_avatar_url,
          createdAt: row.other_created_at,
        },
        direction: 'outgoing',
      };
    } catch (err) {
      mapPgError(err, 'A friendship or request already exists between these users');
    }
  }

  public async updateFriendshipStatus(
    friendshipId: string,
    status: FriendshipStatus,
    viewerId: string,
    nowIso: string,
  ): Promise<FriendWithProfile> {
    const res = await this.pool.query<FriendJoinRow>(
      `WITH updated AS (
         UPDATE public.friendships
         SET status = $2, updated_at = $3::timestamptz
         WHERE id = $1::uuid
         RETURNING *
       )
       SELECT f.id, f.requester_id, f.addressee_id, f.status,
              ${TS_UTC('f.created_at')} AS created_at,
              ${TS_UTC('f.updated_at')} AS updated_at,
              p.id AS other_id,
              p.username AS other_username,
              p.avatar_url AS other_avatar_url,
              ${TS_UTC('p.created_at')} AS other_created_at
       FROM updated f
       JOIN public.profiles p
         ON p.id = CASE WHEN f.requester_id = $4::uuid THEN f.addressee_id ELSE f.requester_id END`,
      [friendshipId, status, nowIso, viewerId],
    );
    const row = res.rows[0];
    if (!row) {
      throw notFound('Friend request not found');
    }
    return {
      friendship: mapFriendship(row),
      otherUser: {
        id: row.other_id,
        username: row.other_username,
        avatarUrl: row.other_avatar_url,
        createdAt: row.other_created_at,
      },
      direction: row.requester_id === viewerId ? 'outgoing' : 'incoming',
    };
  }

  public async deleteFriendship(friendshipId: string): Promise<void> {
    await this.pool.query('DELETE FROM public.friendships WHERE id = $1::uuid', [friendshipId]);
  }

  // --- Levels & Versions ---

  public async listLevels(filter: ListLevelsFilter): Promise<LevelSummary[]> {
    const params: unknown[] = [];
    const conditions: string[] = ['l.archived_at IS NULL'];

    if (filter.mine) {
      if (filter.viewerId === null) {
        return [];
      }
      params.push(filter.viewerId);
      conditions.push(`l.author_id = $${params.length}::uuid`);
    } else if (filter.viewerId === null) {
      conditions.push("l.visibility = 'public'");
    } else {
      params.push(filter.viewerId);
      const viewerIdx = params.length;
      conditions.push(
        `(l.visibility = 'public'
          OR l.author_id = $${viewerIdx}::uuid
          OR (l.visibility = 'friends' AND EXISTS (
            SELECT 1 FROM public.friendships f
            WHERE f.status = 'accepted'
              AND LEAST(f.requester_id, f.addressee_id) = LEAST(l.author_id, $${viewerIdx}::uuid)
              AND GREATEST(f.requester_id, f.addressee_id) = GREATEST(l.author_id, $${viewerIdx}::uuid)
          )))`,
      );
    }

    if (filter.category !== undefined) {
      params.push(filter.category);
      conditions.push(`l.category = $${params.length}`);
    }
    if (filter.visibility !== undefined) {
      params.push(filter.visibility);
      conditions.push(`l.visibility = $${params.length}`);
    }
    if (filter.cursor !== undefined) {
      params.push(filter.cursor.createdAt, filter.cursor.id);
      conditions.push(
        `(l.created_at, l.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`,
      );
    }
    params.push(filter.limit + 1);

    const res = await this.pool.query<LevelSummaryRow>(
      `SELECT l.id, l.author_id, p.username AS author_username, l.title, l.visibility,
              l.category, l.solvability_status, l.competitive_enabled, l.published_version_id,
              ${TS_UTC_NULLABLE('l.archived_at')} AS archived_at,
              ${TS_UTC('l.created_at')} AS created_at,
              ${TS_UTC('l.updated_at')} AS updated_at,
              COALESCE(pv.default_time_limit_ms, lv_latest.default_time_limit_ms) AS default_time_limit_ms
       FROM public.levels l
       JOIN public.profiles p ON p.id = l.author_id
       LEFT JOIN public.level_versions pv ON pv.id = l.published_version_id
       LEFT JOIN LATERAL (
         SELECT default_time_limit_ms
         FROM public.level_versions lv
         WHERE lv.level_id = l.id
         ORDER BY lv.version_number DESC
         LIMIT 1
       ) lv_latest ON true
       WHERE ${conditions.join(' AND ')}
         AND COALESCE(pv.default_time_limit_ms, lv_latest.default_time_limit_ms) IS NOT NULL
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT $${params.length}`,
      params,
    );

    return res.rows.map(mapLevelSummary);
  }

  public async getLevelById(levelId: string): Promise<StoredLevelRecord | null> {
    const res = await this.pool.query<LevelRow>(
      `SELECT l.id, l.author_id, p.username AS author_username, l.title, l.visibility,
              l.category, l.solvability_status, l.competitive_enabled, l.published_version_id,
              ${TS_UTC_NULLABLE('l.archived_at')} AS archived_at,
              ${TS_UTC('l.created_at')} AS created_at,
              ${TS_UTC('l.updated_at')} AS updated_at
       FROM public.levels l
       JOIN public.profiles p ON p.id = l.author_id
       WHERE l.id = $1::uuid`,
      [levelId],
    );
    const row = res.rows[0];
    return row ? mapLevel(row) : null;
  }

  public async getLevelVersionById(versionId: string): Promise<StoredLevelVersionRecord | null> {
    const res = await this.pool.query<LevelVersionRow>(
      `SELECT id, level_id, version_number, schema_version, definition,
              default_time_limit_ms, validation_warnings,
              ${TS_UTC('created_at')} AS created_at
       FROM public.level_versions
       WHERE id = $1::uuid`,
      [versionId],
    );
    const row = res.rows[0];
    return row ? mapLevelVersion(row) : null;
  }

  public async getLatestLevelVersion(levelId: string): Promise<StoredLevelVersionRecord | null> {
    const res = await this.pool.query<LevelVersionRow>(
      `SELECT id, level_id, version_number, schema_version, definition,
              default_time_limit_ms, validation_warnings,
              ${TS_UTC('created_at')} AS created_at
       FROM public.level_versions
       WHERE level_id = $1::uuid
       ORDER BY version_number DESC
       LIMIT 1`,
      [levelId],
    );
    const row = res.rows[0];
    return row ? mapLevelVersion(row) : null;
  }

  public async getLevelSummaryByVersionId(versionId: string): Promise<{
    readonly level: StoredLevelRecord;
    readonly version: StoredLevelVersionRecord;
    readonly summary: LevelSummary;
  } | null> {
    const version = await this.getLevelVersionById(versionId);
    if (!version) return null;
    const level = await this.getLevelById(version.levelId);
    if (!level) return null;
    const summary: LevelSummary = {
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
    };
    return { level, version, summary };
  }

  public async createLevel(input: CreateLevelInput): Promise<LevelWithVersion> {
    try {
      return await this.withTransaction(async (client) => {
        const levelRes = await client.query<LevelRow>(
          `INSERT INTO public.levels (
             author_id, title, visibility, category, solvability_status,
             competitive_enabled, published_version_id, archived_at, created_at, updated_at
           )
           VALUES ($1::uuid, $2, $3, 'community', 'unverified', false, NULL, NULL, $4::timestamptz, $4::timestamptz)
           RETURNING id, author_id,
                     (SELECT username FROM public.profiles WHERE id = $1::uuid) AS author_username,
                     title, visibility, category, solvability_status, competitive_enabled,
                     published_version_id,
                     ${TS_UTC_NULLABLE('archived_at')} AS archived_at,
                     ${TS_UTC('created_at')} AS created_at,
                     ${TS_UTC('updated_at')} AS updated_at`,
          [input.authorId, input.title, input.visibility, input.nowIso],
        );
        const levelRow = levelRes.rows[0]!;

        const verRes = await client.query<LevelVersionRow>(
          `INSERT INTO public.level_versions (
             level_id, version_number, schema_version, definition,
             default_time_limit_ms, validation_warnings, created_at
           )
           VALUES ($1::uuid, 1, $2, $3::jsonb, $4, $5::jsonb, $6::timestamptz)
           RETURNING id, level_id, version_number, schema_version, definition,
                     default_time_limit_ms, validation_warnings,
                     ${TS_UTC('created_at')} AS created_at`,
          [
            levelRow.id,
            input.definition.levelSchemaVersion,
            JSON.stringify(input.definition),
            input.definition.defaultTimeLimitMs,
            JSON.stringify(input.validationWarnings),
            input.nowIso,
          ],
        );

        return {
          level: mapLevel(levelRow),
          version: mapLevelVersion(verRes.rows[0]!),
        };
      });
    } catch (err) {
      mapPgError(err, 'Failed to create level');
    }
  }

  public async updateLevel(input: UpdateLevelInput): Promise<LevelWithVersion> {
    try {
      return await this.withTransaction(async (client) => {
        const sets: string[] = [];
        const params: unknown[] = [];

        if (input.title !== undefined) {
          params.push(input.title);
          sets.push(`title = $${params.length}`);
        }
        if (input.visibility !== undefined) {
          params.push(input.visibility);
          sets.push(`visibility = $${params.length}`);
        }
        params.push(input.nowIso);
        sets.push(`updated_at = $${params.length}::timestamptz`);
        params.push(input.levelId);

        const levelRes = await client.query<LevelRow>(
          `UPDATE public.levels l
           SET ${sets.join(', ')}
           WHERE l.id = $${params.length}::uuid
           RETURNING l.id, l.author_id,
                     (SELECT p.username FROM public.profiles p WHERE p.id = l.author_id) AS author_username,
                     l.title, l.visibility, l.category, l.solvability_status,
                     l.competitive_enabled, l.published_version_id,
                     ${TS_UTC_NULLABLE('l.archived_at')} AS archived_at,
                     ${TS_UTC('l.created_at')} AS created_at,
                     ${TS_UTC('l.updated_at')} AS updated_at`,
          params,
        );
        const levelRow = levelRes.rows[0];
        if (!levelRow) {
          throw notFound('Level not found');
        }

        let versionRow: LevelVersionRow | undefined;
        if (input.definition !== undefined) {
          const nextNumRes = await client.query<{ next_num: number }>(
            `SELECT COALESCE(MAX(version_number), 0) + 1 AS next_num
             FROM public.level_versions
             WHERE level_id = $1::uuid`,
            [input.levelId],
          );
          const nextNum = nextNumRes.rows[0]?.next_num ?? 1;

          const verRes = await client.query<LevelVersionRow>(
            `INSERT INTO public.level_versions (
               level_id, version_number, schema_version, definition,
               default_time_limit_ms, validation_warnings, created_at
             )
             VALUES ($1::uuid, $2, $3, $4::jsonb, $5, $6::jsonb, $7::timestamptz)
             RETURNING id, level_id, version_number, schema_version, definition,
                       default_time_limit_ms, validation_warnings,
                       ${TS_UTC('created_at')} AS created_at`,
            [
              input.levelId,
              nextNum,
              input.definition.levelSchemaVersion,
              JSON.stringify(input.definition),
              input.definition.defaultTimeLimitMs,
              JSON.stringify(input.validationWarnings ?? []),
              input.nowIso,
            ],
          );
          versionRow = verRes.rows[0];
        } else {
          const verRes = await client.query<LevelVersionRow>(
            `SELECT id, level_id, version_number, schema_version, definition,
                    default_time_limit_ms, validation_warnings,
                    ${TS_UTC('created_at')} AS created_at
             FROM public.level_versions
             WHERE level_id = $1::uuid
             ORDER BY version_number DESC
             LIMIT 1`,
            [input.levelId],
          );
          versionRow = verRes.rows[0];
        }

        if (!versionRow) {
          throw notFound('Level version not found');
        }

        return {
          level: mapLevel(levelRow),
          version: mapLevelVersion(versionRow),
        };
      });
    } catch (err) {
      mapPgError(err, 'Failed to update level');
    }
  }

  public async deleteOrArchiveLevel(levelId: string, nowIso: string): Promise<ArchiveLevelResponse> {
    let shouldRefreshMv = false;
    const response = await this.withTransaction<ArchiveLevelResponse>(async (client) => {
      const checkRes = await client.query<{
        id: string;
        published_version_id: string | null;
        archived_at: string | null;
        visibility: LevelVisibility;
        competitive_enabled: boolean;
        has_versions: boolean;
        has_solutions: boolean;
      }>(
        `SELECT l.id, l.published_version_id,
                ${TS_UTC_NULLABLE('l.archived_at')} AS archived_at,
                l.visibility, l.competitive_enabled,
                EXISTS (SELECT 1 FROM public.level_versions lv WHERE lv.level_id = l.id) AS has_versions,
                EXISTS (
                  SELECT 1 FROM public.solutions s
                  JOIN public.level_versions lv ON lv.id = s.level_version_id
                  WHERE lv.level_id = l.id
                ) AS has_solutions
         FROM public.levels l
         WHERE l.id = $1::uuid
         FOR UPDATE`,
        [levelId],
      );
      const row = checkRes.rows[0];
      if (!row) {
        throw notFound('Level not found');
      }
      if (row.archived_at !== null) {
        return {
          levelId,
          archived: true,
          deleted: false,
          archivedAt: row.archived_at,
        };
      }

      if (row.published_version_id !== null || row.has_versions || row.has_solutions) {
        const archiveRes = await client.query<{ archived_at: string }>(
          `UPDATE public.levels
           SET archived_at = $2::timestamptz, updated_at = $2::timestamptz
           WHERE id = $1::uuid
           RETURNING ${TS_UTC('archived_at')} AS archived_at`,
          [levelId, nowIso],
        );
        shouldRefreshMv = row.visibility === 'public' && row.competitive_enabled;
        return {
          levelId,
          archived: true,
          deleted: false,
          archivedAt: archiveRes.rows[0]!.archived_at,
        };
      }

      await client.query('DELETE FROM public.levels WHERE id = $1::uuid', [levelId]);
      return {
        levelId,
        archived: false,
        deleted: true,
        archivedAt: null,
      };
    });

    if (shouldRefreshMv) {
      await this.pool.query('SELECT public.refresh_global_leaderboard()');
    }
    return response;
  }

  public async publishLevel(input: PublishLevelInput): Promise<LevelWithVersion> {
    const result = await this.withTransaction<LevelWithVersion>(async (client) => {
      const levelRes = await client.query<LevelRow>(
        `UPDATE public.levels l
         SET visibility = $2,
             category = $3,
             solvability_status = $4,
             competitive_enabled = $5,
             published_version_id = $6::uuid,
             updated_at = $7::timestamptz
         WHERE l.id = $1::uuid
         RETURNING l.id, l.author_id,
                   (SELECT p.username FROM public.profiles p WHERE p.id = l.author_id) AS author_username,
                   l.title, l.visibility, l.category, l.solvability_status,
                   l.competitive_enabled, l.published_version_id,
                   ${TS_UTC_NULLABLE('l.archived_at')} AS archived_at,
                   ${TS_UTC('l.created_at')} AS created_at,
                   ${TS_UTC('l.updated_at')} AS updated_at`,
        [
          input.levelId,
          input.visibility,
          input.category,
          input.solvabilityStatus,
          input.competitiveEnabled,
          input.versionId,
          input.nowIso,
        ],
      );
      const levelRow = levelRes.rows[0];
      if (!levelRow) {
        throw notFound('Level not found');
      }

      const verRes = await client.query<LevelVersionRow>(
        `SELECT id, level_id, version_number, schema_version, definition,
                default_time_limit_ms, validation_warnings,
                ${TS_UTC('created_at')} AS created_at
         FROM public.level_versions
         WHERE id = $1::uuid`,
        [input.versionId],
      );
      const verRow = verRes.rows[0];
      if (!verRow) {
        throw notFound('Level version not found');
      }
      return {
        level: mapLevel(levelRow),
        version: mapLevelVersion(verRow),
      };
    });

    if (input.refreshGlobalLeaderboard) {
      await this.pool.query('SELECT public.refresh_global_leaderboard()');
    }
    return result;
  }

  // --- Attempts & Solutions ---

  public async createAttempt(input: CreateAttemptInput): Promise<StoredAttemptRecord> {
    const res = await this.pool.query<AttemptRow>(
      `INSERT INTO public.level_attempts (
         user_id, level_version_id, mode, max_undo_count, started_at, completed_at, status
       )
       VALUES ($1::uuid, $2::uuid, $3, $4, $5::timestamptz, NULL, 'active')
       RETURNING id, user_id, level_version_id,
                 (SELECT lv.level_id FROM public.level_versions lv WHERE lv.id = $2::uuid) AS level_id,
                 mode, max_undo_count,
                 ${TS_UTC('started_at')} AS started_at,
                 ${TS_UTC_NULLABLE('completed_at')} AS completed_at,
                 status`,
      [input.userId, input.levelVersionId, input.mode, input.maxUndoCount, input.startedAt],
    );
    return mapAttempt(res.rows[0]!);
  }

  public async getAttemptById(attemptId: string): Promise<StoredAttemptRecord | null> {
    const res = await this.pool.query<AttemptRow>(
      `SELECT la.id, la.user_id, la.level_version_id, lv.level_id,
              la.mode, la.max_undo_count,
              ${TS_UTC('la.started_at')} AS started_at,
              ${TS_UTC_NULLABLE('la.completed_at')} AS completed_at,
              la.status
       FROM public.level_attempts la
       JOIN public.level_versions lv ON lv.id = la.level_version_id
       WHERE la.id = $1::uuid`,
      [attemptId],
    );
    const row = res.rows[0];
    return row ? mapAttempt(row) : null;
  }

  public async completeAttemptAndUpsertSolution(
    input: CompleteAttemptAndUpsertInput,
  ): Promise<CompleteAttemptAndUpsertResult> {
    const txResult = await this.withTransaction<{
      readonly solutionId: string;
      readonly improved: boolean;
    }>(async (client) => {
      const attemptUpdate = await client.query<{ id: string }>(
        `UPDATE public.level_attempts
         SET status = 'completed', completed_at = $2::timestamptz
         WHERE id = $1::uuid AND user_id = $3::uuid AND status = 'active'
         RETURNING id`,
        [input.attemptId, input.completedAt, input.userId],
      );
      if (attemptUpdate.rowCount === 0) {
        throw conflict('Attempt is no longer active');
      }

      const upsertRes = await client.query<{ solution_id: string; improved: boolean }>(
        `SELECT solution_id, improved
         FROM public.upsert_best_solution(
           $1::uuid, $2::uuid, $3::uuid, $4::integer, $5::integer, $6::bigint,
           $7::text, $8::integer, $9::text, $10::bytea, $11::text, $12::integer, $13::integer
         )`,
        [
          input.attemptId,
          input.userId,
          input.levelVersionId,
          input.moveCount,
          input.undoCount,
          input.durationMs,
          input.engineRulesVersion,
          input.replayFormatVersion,
          input.finalStateHash,
          Buffer.from(input.replayPayload),
          input.replayCompression,
          input.replayUncompressedBytes,
          input.replayCompressedBytes,
        ],
      );
      const upserted = upsertRes.rows[0]!;

      await client.query(
        `UPDATE public.private_challenge_participants pcp
         SET solution_id = $1::uuid
         FROM public.private_challenges pc
         WHERE pcp.challenge_id = pc.id
           AND pcp.user_id = $2::uuid
           AND pc.level_version_id = $3::uuid
           AND pc.expires_at > $4::timestamptz
           AND (pcp.solution_id IS NULL OR pcp.solution_id <> $1::uuid)`,
        [upserted.solution_id, input.userId, input.levelVersionId, input.nowIso],
      );

      return {
        solutionId: upserted.solution_id,
        improved: upserted.improved,
      };
    });

    if (input.refreshGlobalLeaderboard && txResult.improved) {
      await this.pool.query('SELECT public.refresh_global_leaderboard()');
    }

    const rankRes = await this.pool.query<{ rank: number }>(
      `SELECT rank
       FROM public.mv_global_leaderboard
       WHERE level_version_id = $1::uuid AND user_id = $2::uuid`,
      [input.levelVersionId, input.userId],
    );
    const rank = rankRes.rows[0]?.rank ?? null;

    return {
      solutionId: txResult.solutionId,
      improved: txResult.improved,
      rank,
    };
  }

  public async getSolutionWithAccessContext(
    solutionId: string,
    viewerId: string | null,
  ): Promise<SolutionWithAccessContext | null> {
    const res = await this.pool.query<{
      id: string;
      attempt_id: string;
      user_id: string;
      username: string;
      level_version_id: string;
      level_id: string;
      move_count: number;
      undo_count: number;
      duration_ms: string;
      engine_rules_version: string;
      replay_format_version: number;
      final_state_hash: string;
      replay_payload: Buffer;
      replay_compression: ReplayCompressionCodec;
      replay_uncompressed_bytes: number;
      replay_compressed_bytes: number;
      created_at: string;
      updated_at: string;
      author_id: string;
      author_username: string;
      level_title: string;
      level_visibility: LevelVisibility;
      level_category: LevelCategory;
      level_solvability_status: SolvabilityStatus;
      level_competitive_enabled: boolean;
      level_published_version_id: string | null;
      level_archived_at: string | null;
      level_created_at: string;
      level_updated_at: string;
      is_friend: boolean;
      is_private_member: boolean;
    }>(
      `SELECT s.id, s.attempt_id, s.user_id, sp.username,
              s.level_version_id, lv.level_id, s.move_count, s.undo_count, s.duration_ms,
              s.engine_rules_version, s.replay_format_version, s.final_state_hash,
              s.replay_payload, s.replay_compression,
              s.replay_uncompressed_bytes, s.replay_compressed_bytes,
              ${TS_UTC('s.created_at')} AS created_at,
              ${TS_UTC('s.updated_at')} AS updated_at,
              l.author_id, ap.username AS author_username, l.title AS level_title,
              l.visibility AS level_visibility, l.category AS level_category,
              l.solvability_status AS level_solvability_status,
              l.competitive_enabled AS level_competitive_enabled,
              l.published_version_id AS level_published_version_id,
              ${TS_UTC_NULLABLE('l.archived_at')} AS level_archived_at,
              ${TS_UTC('l.created_at')} AS level_created_at,
              ${TS_UTC('l.updated_at')} AS level_updated_at,
              CASE WHEN $2::uuid IS NULL THEN false ELSE EXISTS (
                SELECT 1 FROM public.friendships f
                WHERE f.status = 'accepted'
                  AND LEAST(f.requester_id, f.addressee_id) = LEAST(l.author_id, $2::uuid)
                  AND GREATEST(f.requester_id, f.addressee_id) = GREATEST(l.author_id, $2::uuid)
              ) END AS is_friend,
              CASE WHEN $2::uuid IS NULL THEN false ELSE EXISTS (
                SELECT 1
                FROM public.private_challenge_participants pcp
                JOIN public.private_challenges pc ON pc.id = pcp.challenge_id
                WHERE pcp.solution_id = s.id
                  AND (
                    pc.creator_id = $2::uuid
                    OR EXISTS (
                      SELECT 1
                      FROM public.private_challenge_participants pcp_me
                      WHERE pcp_me.challenge_id = pc.id AND pcp_me.user_id = $2::uuid
                    )
                  )
              ) END AS is_private_member
       FROM public.solutions s
       JOIN public.profiles sp ON sp.id = s.user_id
       JOIN public.level_versions lv ON lv.id = s.level_version_id
       JOIN public.levels l ON l.id = lv.level_id
       JOIN public.profiles ap ON ap.id = l.author_id
       WHERE s.id = $1::uuid`,
      [solutionId, viewerId],
    );
    const row = res.rows[0];
    if (!row) return null;

    return {
      solution: {
        id: row.id,
        attemptId: row.attempt_id,
        userId: row.user_id,
        username: row.username,
        levelVersionId: row.level_version_id,
        levelId: row.level_id,
        moveCount: row.move_count,
        undoCount: row.undo_count,
        durationMs: Number(row.duration_ms),
        engineRulesVersion: row.engine_rules_version,
        replayFormatVersion: row.replay_format_version,
        finalStateHash: row.final_state_hash,
        replayPayload: new Uint8Array(row.replay_payload),
        replayCompression: row.replay_compression,
        replayUncompressedBytes: row.replay_uncompressed_bytes,
        replayCompressedBytes: row.replay_compressed_bytes,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
      level: {
        id: row.level_id,
        authorId: row.author_id,
        authorUsername: row.author_username,
        title: row.level_title,
        visibility: row.level_visibility,
        category: row.level_category,
        solvabilityStatus: row.level_solvability_status,
        competitiveEnabled: row.level_competitive_enabled,
        publishedVersionId: row.level_published_version_id,
        archivedAt: row.level_archived_at,
        createdAt: row.level_created_at,
        updatedAt: row.level_updated_at,
      },
      isAcceptedFriendOfAuthor: row.is_friend,
      isPrivateChallengeMember: row.is_private_member,
    };
  }

  // --- Leaderboards ---

  public async getLeaderboard(input: LeaderboardQueryInput): Promise<RankedLeaderboardRow[]> {
    if (input.scope === 'global') {
      const params: unknown[] = [input.levelVersionId];
      let cursorSql = '';
      if (input.cursor !== undefined) {
        params.push(input.cursor.moveCount, input.cursor.durationMs, input.cursor.solutionId);
        cursorSql = `AND (move_count, duration_ms, solution_id) > ($2::integer, $3::bigint, $4::uuid)`;
      }
      params.push(input.limit + 1);

      const res = await this.pool.query<{
        rank: number;
        solution_id: string;
        user_id: string;
        username: string;
        avatar_url: string | null;
        move_count: number;
        duration_ms: string;
        achieved_at: string;
      }>(
        `SELECT rank, solution_id, user_id, username, avatar_url, move_count, duration_ms,
                ${TS_UTC('achieved_at')} AS achieved_at
         FROM public.mv_global_leaderboard
         WHERE level_version_id = $1::uuid
           ${cursorSql}
         ORDER BY move_count ASC, duration_ms ASC, solution_id ASC
         LIMIT $${params.length}`,
        params,
      );

      return res.rows.map((row) => ({
        rank: row.rank,
        solutionId: row.solution_id,
        userId: row.user_id,
        username: row.username,
        avatarUrl: row.avatar_url,
        moveCount: row.move_count,
        durationMs: Number(row.duration_ms),
        achievedAt: row.achieved_at,
      }));
    }

    if (input.viewerId === null) {
      return [];
    }

    const params: unknown[] = [input.levelVersionId, input.viewerId];
    let cursorSql = '';
    if (input.cursor !== undefined) {
      params.push(input.cursor.moveCount, input.cursor.durationMs, input.cursor.solutionId);
      cursorSql = `WHERE (move_count, duration_ms, solution_id) > ($3::integer, $4::bigint, $5::uuid)`;
    }
    params.push(input.limit + 1);

    const res = await this.pool.query<{
      rank: number;
      solution_id: string;
      user_id: string;
      username: string;
      avatar_url: string | null;
      move_count: number;
      duration_ms: string;
      achieved_at: string;
    }>(
      `WITH ranked AS (
         SELECT
           RANK() OVER (ORDER BY s.move_count ASC, s.duration_ms ASC)::INTEGER AS rank,
           s.id AS solution_id,
           s.user_id,
           p.username,
           p.avatar_url,
           s.move_count,
           s.duration_ms,
           ${TS_UTC('s.updated_at')} AS achieved_at
         FROM public.solutions s
         JOIN public.profiles p ON p.id = s.user_id
         WHERE s.level_version_id = $1::uuid
           AND (
             s.user_id = $2::uuid
             OR EXISTS (
               SELECT 1 FROM public.friendships f
               WHERE f.status = 'accepted'
                 AND LEAST(f.requester_id, f.addressee_id) = LEAST(s.user_id, $2::uuid)
                 AND GREATEST(f.requester_id, f.addressee_id) = GREATEST(s.user_id, $2::uuid)
             )
           )
       )
       SELECT rank, solution_id, user_id, username, avatar_url, move_count, duration_ms, achieved_at
       FROM ranked
       ${cursorSql}
       ORDER BY move_count ASC, duration_ms ASC, solution_id ASC
       LIMIT $${params.length}`,
      params,
    );

    return res.rows.map((row) => ({
      rank: row.rank,
      solutionId: row.solution_id,
      userId: row.user_id,
      username: row.username,
      avatarUrl: row.avatar_url,
      moveCount: row.move_count,
      durationMs: Number(row.duration_ms),
      achievedAt: row.achieved_at,
    }));
  }

  // --- Daily Challenges (DB-05) ---

  public async getDailyChallengeByDate(
    challengeDate: string,
  ): Promise<DailyChallengeWithLevel | null> {
    const res = await this.pool.query<{
      id: string;
      challenge_date: string;
      level_version_id: string;
      selection_source: 'curated' | 'auto_pool';
      selected_by: string | null;
      created_at: string;
    }>(
      `SELECT id,
              to_char(challenge_date, 'YYYY-MM-DD') AS challenge_date,
              level_version_id, selection_source, selected_by,
              ${TS_UTC('created_at')} AS created_at
       FROM public.daily_challenges
       WHERE challenge_date = $1::date`,
      [challengeDate],
    );
    const row = res.rows[0];
    if (!row) return null;
    const loaded = await this.getLevelSummaryByVersionId(row.level_version_id);
    if (!loaded) return null;
    const challenge: StoredDailyChallengeRecord = {
      id: row.id,
      challengeDate: row.challenge_date,
      levelVersionId: row.level_version_id,
      selectionSource: row.selection_source,
      selectedBy: row.selected_by,
      createdAt: row.created_at,
    };
    return { challenge, level: loaded.summary };
  }

  public async getOrSelectDailyChallenge(
    challengeDate: string,
    _nowIso: string,
  ): Promise<DailyChallengeWithLevel | null> {
    const existing = await this.getDailyChallengeByDate(challengeDate);
    if (existing !== null) return existing;

    try {
      const res = await this.pool.query<{
        id: string;
        challenge_date: string;
        level_version_id: string;
        selection_source: 'curated' | 'auto_pool';
        selected_by: string | null;
        created_at: string;
      }>(
        `SELECT id,
                to_char(challenge_date, 'YYYY-MM-DD') AS challenge_date,
                level_version_id, selection_source, selected_by,
                ${TS_UTC('created_at')} AS created_at
         FROM public.select_daily_challenge_from_pool($1::date)`,
        [challengeDate],
      );
      const row = res.rows[0];
      if (!row) return null;
      const loaded = await this.getLevelSummaryByVersionId(row.level_version_id);
      if (!loaded) return null;
      return {
        challenge: {
          id: row.id,
          challengeDate: row.challenge_date,
          levelVersionId: row.level_version_id,
          selectionSource: row.selection_source,
          selectedBy: row.selected_by,
          createdAt: row.created_at,
        },
        level: loaded.summary,
      };
    } catch (err) {
      if (isPgError(err) && err.code === 'P0002') {
        return null;
      }
      throw err;
    }
  }

  // --- Private Challenges ---

  public async createPrivateChallenge(
    input: CreatePrivateChallengeInput,
  ): Promise<StoredPrivateChallengeRecord> {
    try {
      return await this.withTransaction(async (client) => {
        const res = await client.query<{
          id: string;
          creator_id: string;
          level_version_id: string;
          invite_code: string;
          expires_at: string;
          created_at: string;
        }>(
          `INSERT INTO public.private_challenges (
             creator_id, level_version_id, invite_code, expires_at, created_at
           )
           VALUES ($1::uuid, $2::uuid, $3, $4::timestamptz, $5::timestamptz)
           RETURNING id, creator_id, level_version_id, invite_code,
                     ${TS_UTC('expires_at')} AS expires_at,
                     ${TS_UTC('created_at')} AS created_at`,
          [
            input.creatorId,
            input.levelVersionId,
            input.inviteCode,
            input.expiresAt,
            input.nowIso,
          ],
        );
        const row = res.rows[0]!;

        await client.query(
          `INSERT INTO public.private_challenge_participants (challenge_id, user_id, solution_id, joined_at)
           VALUES ($1::uuid, $2::uuid, NULL, $3::timestamptz)
           ON CONFLICT (challenge_id, user_id) DO NOTHING`,
          [row.id, input.creatorId, input.nowIso],
        );

        return {
          id: row.id,
          creatorId: row.creator_id,
          levelVersionId: row.level_version_id,
          inviteCode: row.invite_code,
          expiresAt: row.expires_at,
          createdAt: row.created_at,
        };
      });
    } catch (err) {
      mapPgError(err, 'Invite code collision');
    }
  }

  public async getPrivateChallengeByCode(code: string): Promise<PrivateChallengeDetailRow | null> {
    const chRes = await this.pool.query<{
      id: string;
      creator_id: string;
      level_version_id: string;
      invite_code: string;
      expires_at: string;
      created_at: string;
    }>(
      `SELECT id, creator_id, level_version_id, invite_code,
              ${TS_UTC('expires_at')} AS expires_at,
              ${TS_UTC('created_at')} AS created_at
       FROM public.private_challenges
       WHERE invite_code = $1`,
      [code],
    );
    const ch = chRes.rows[0];
    if (!ch) return null;

    const loaded = await this.getLevelSummaryByVersionId(ch.level_version_id);
    if (!loaded) return null;

    const partRes = await this.pool.query<{
      user_id: string;
      username: string;
      avatar_url: string | null;
      joined_at: string;
      solution_id: string | null;
      move_count: number | null;
      duration_ms: string | null;
    }>(
      `SELECT pcp.user_id, p.username, p.avatar_url,
              ${TS_UTC('pcp.joined_at')} AS joined_at,
              pcp.solution_id, s.move_count, s.duration_ms
       FROM public.private_challenge_participants pcp
       JOIN public.profiles p ON p.id = pcp.user_id
       LEFT JOIN public.solutions s ON s.id = pcp.solution_id
       WHERE pcp.challenge_id = $1::uuid
       ORDER BY s.move_count ASC NULLS LAST, s.duration_ms ASC NULLS LAST, pcp.joined_at ASC`,
      [ch.id],
    );

    return {
      challenge: {
        id: ch.id,
        creatorId: ch.creator_id,
        levelVersionId: ch.level_version_id,
        inviteCode: ch.invite_code,
        expiresAt: ch.expires_at,
        createdAt: ch.created_at,
      },
      level: loaded.summary,
      participants: partRes.rows.map((p) => ({
        userId: p.user_id,
        username: p.username,
        avatarUrl: p.avatar_url,
        joinedAt: p.joined_at,
        solutionId: p.solution_id,
        moveCount: p.move_count,
        durationMs: p.duration_ms !== null ? Number(p.duration_ms) : null,
      })),
    };
  }

  public async isPrivateChallengeMember(challengeId: string, userId: string): Promise<boolean> {
    const res = await this.pool.query<{ is_member: boolean }>(
      `SELECT (
         EXISTS (
           SELECT 1 FROM public.private_challenges pc
           WHERE pc.id = $1::uuid AND pc.creator_id = $2::uuid
         )
         OR EXISTS (
           SELECT 1 FROM public.private_challenge_participants pcp
           WHERE pcp.challenge_id = $1::uuid AND pcp.user_id = $2::uuid
         )
       ) AS is_member`,
      [challengeId, userId],
    );
    return res.rows[0]?.is_member === true;
  }

  public async joinPrivateChallenge(
    challengeId: string,
    userId: string,
    nowIso: string,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO public.private_challenge_participants (challenge_id, user_id, solution_id, joined_at)
       VALUES ($1::uuid, $2::uuid, NULL, $3::timestamptz)
       ON CONFLICT (challenge_id, user_id) DO NOTHING`,
      [challengeId, userId, nowIso],
    );
  }

  // --- Multiplayer Rooms ---
  // Note: public.multiplayer_matches does not currently define an `is_private` column;
  // discovered database rooms expose `isPrivate: false` until a schema migration adds it.

  public async listActiveRooms(filter: ListRoomsFilter): Promise<RoomDiscoveryRow[]> {
    const params: unknown[] = [];
    let cursorSql = '';
    if (filter.cursor !== undefined) {
      params.push(filter.cursor.createdAt, filter.cursor.roomId);
      cursorSql = `AND (m.created_at, m.room_id) < ($1::timestamptz, $2)`;
    }
    params.push(filter.limit + 1);

    const res = await this.pool.query<{
      room_id: string;
      level_version_id: string;
      mode: MultiplayerMode;
      status: MultiplayerPhase;
      player_count: string;
      max_players: number;
      created_at: string;
    }>(
      `SELECT m.room_id, m.level_version_id, m.mode, m.status,
              COUNT(mmp.id) AS player_count, m.max_players,
              ${TS_UTC('m.created_at')} AS created_at
       FROM public.multiplayer_matches m
       LEFT JOIN public.multiplayer_match_participants mmp ON mmp.match_id = m.id
       WHERE m.status IN ('waiting', 'countdown', 'playing')
         ${cursorSql}
       GROUP BY m.id
       ORDER BY m.created_at DESC, m.room_id DESC
       LIMIT $${params.length}`,
      params,
    );

    return res.rows.map((r) => ({
      roomId: r.room_id,
      levelVersionId: r.level_version_id,
      mode: r.mode,
      phase: r.status,
      playerCount: Number(r.player_count),
      maxPlayers: r.max_players,
      isPrivate: false,
      createdAt: r.created_at,
    }));
  }

  public async createRoom(input: CreateRoomInput): Promise<StoredMultiplayerMatchRecord> {
    const res = await this.pool.query<{
      id: string;
      room_id: string;
      level_version_id: string;
      mode: MultiplayerMode;
      max_players: number;
      max_undo_count: number;
      time_limit_ms: number;
      allow_progress_tiebreak: boolean;
      status: MultiplayerPhase;
      started_at: string | null;
      ended_at: string | null;
      retain_until: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `INSERT INTO public.multiplayer_matches (
         room_id, level_version_id, mode, max_players, max_undo_count,
         time_limit_ms, allow_progress_tiebreak, status, created_at, updated_at
       )
       VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, 'waiting', $8::timestamptz, $8::timestamptz)
       RETURNING id, room_id, level_version_id, mode, max_players, max_undo_count,
                 time_limit_ms, allow_progress_tiebreak, status,
                 ${TS_UTC_NULLABLE('started_at')} AS started_at,
                 ${TS_UTC_NULLABLE('ended_at')} AS ended_at,
                 ${TS_UTC_NULLABLE('retain_until')} AS retain_until,
                 ${TS_UTC('created_at')} AS created_at,
                 ${TS_UTC('updated_at')} AS updated_at`,
      [
        input.roomId,
        input.levelVersionId,
        input.mode,
        input.maxPlayers,
        input.maxUndoCount,
        input.timeLimitMs,
        input.allowProgressTiebreak,
        input.nowIso,
      ],
    );
    const r = res.rows[0]!;
    return {
      id: r.id,
      roomId: r.room_id,
      levelVersionId: r.level_version_id,
      mode: r.mode,
      maxPlayers: r.max_players,
      maxUndoCount: r.max_undo_count,
      timeLimitMs: r.time_limit_ms,
      allowProgressTiebreak: r.allow_progress_tiebreak,
      status: r.status,
      isPrivate: input.isPrivate,
      startedAt: r.started_at,
      endedAt: r.ended_at,
      retainUntil: r.retain_until,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }
}
