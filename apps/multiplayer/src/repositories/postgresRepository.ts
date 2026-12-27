import { Pool, type PoolClient, type PoolConfig } from 'pg';
import type { LevelDefinition, MultiplayerMode, MultiplayerPhase } from '@parabox/shared';
import type {
  MultiplayerRepository,
  PersistedMatchInput,
  StoredMultiplayerMatch,
  VerifiedLevelRecord,
} from '../types.js';

interface VerifiedLevelRow {
  level_version_id: string;
  level_id: string;
  title: string;
  default_time_limit_ms: number;
  definition: LevelDefinition;
}

interface UsernameRow {
  username: string;
}

interface MatchRow {
  id: string;
  room_id: string;
  level_version_id: string;
  mode: MultiplayerMode;
  max_players: number;
  max_undo_count: number;
  time_limit_ms: number;
  allow_progress_tiebreak: boolean;
  is_private: boolean;
  status: MultiplayerPhase;
  started_at: string | null;
  ended_at: string | null;
  retain_until: string | null;
  created_at: string;
  updated_at: string;
}

const TS_UTC = (col: string): string =>
  `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const TS_UTC_NULLABLE = (col: string): string =>
  `CASE WHEN ${col} IS NULL THEN NULL ELSE ${TS_UTC(col)} END`;

function mapMatchRow(row: MatchRow): StoredMultiplayerMatch {
  return {
    id: row.id,
    roomKey: row.room_id,
    levelVersionId: row.level_version_id,
    mode: row.mode,
    maxPlayers: row.max_players,
    maxUndoCount: row.max_undo_count,
    timeLimitMs: row.time_limit_ms,
    allowProgressTiebreak: row.allow_progress_tiebreak,
    isPrivate: row.is_private,
    status: row.status,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    retainUntil: row.retain_until,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLevelRow(row: VerifiedLevelRow): VerifiedLevelRecord {
  return {
    levelVersionId: row.level_version_id,
    levelId: row.level_id,
    title: row.title,
    defaultTimeLimitMs: row.default_time_limit_ms,
    definition: row.definition,
  };
}

export class PostgresMultiplayerRepository implements MultiplayerRepository {
  readonly storageKind = 'postgres' as const;
  private readonly pool: Pool;
  private closePromise: Promise<void> | null = null;

  constructor(connectionStringOrConfig: string | PoolConfig) {
    this.pool =
      typeof connectionStringOrConfig === 'string'
        ? new Pool({ connectionString: connectionStringOrConfig })
        : new Pool(connectionStringOrConfig);
  }

  async listVerifiedLevels(): Promise<VerifiedLevelRecord[]> {
    const result = await this.pool.query<VerifiedLevelRow>(
      `
      SELECT
        lv.id AS level_version_id,
        lv.level_id,
        l.title,
        lv.default_time_limit_ms,
        lv.definition
      FROM public.level_versions lv
      JOIN public.levels l ON l.id = lv.level_id
      WHERE l.archived_at IS NULL
        AND l.solvability_status = 'verified'
        AND l.published_version_id = lv.id
      ORDER BY l.created_at ASC, lv.id ASC
      `,
    );
    return result.rows.map(mapLevelRow);
  }

  async getVerifiedLevelByVersionId(levelVersionId: string): Promise<VerifiedLevelRecord | null> {
    const result = await this.pool.query<VerifiedLevelRow>(
      `
      SELECT
        lv.id AS level_version_id,
        lv.level_id,
        l.title,
        lv.default_time_limit_ms,
        lv.definition
      FROM public.level_versions lv
      JOIN public.levels l ON l.id = lv.level_id
      WHERE lv.id = $1
        AND l.archived_at IS NULL
        AND l.solvability_status = 'verified'
      LIMIT 1
      `,
      [levelVersionId],
    );
    const row = result.rows[0];
    return row ? mapLevelRow(row) : null;
  }

  async getUsername(userId: string): Promise<string | null> {
    const result = await this.pool.query<UsernameRow>(
      `SELECT username FROM public.profiles WHERE id = $1 LIMIT 1`,
      [userId],
    );
    return result.rows[0]?.username ?? null;
  }

  async upsertMatch(input: PersistedMatchInput): Promise<StoredMultiplayerMatch> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const match = await this.upsertMatchTx(client, input);
      await client.query('COMMIT');
      return match;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private async upsertMatchTx(
    client: PoolClient,
    input: PersistedMatchInput,
  ): Promise<StoredMultiplayerMatch> {
    const matchRes = await client.query<MatchRow>(
      `
      INSERT INTO public.multiplayer_matches (
        room_id,
        level_version_id,
        mode,
        max_players,
        max_undo_count,
        time_limit_ms,
        allow_progress_tiebreak,
        is_private,
        status,
        started_at,
        ended_at,
        retain_until
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        $7,
        $8,
        $9,
        $10::timestamptz,
        $11::timestamptz,
        CASE WHEN $9 = 'aborted' THEN COALESCE($11::timestamptz, now()) + INTERVAL '30 days' ELSE NULL END
      )
      ON CONFLICT (room_id) DO UPDATE SET
        level_version_id = EXCLUDED.level_version_id,
        mode = EXCLUDED.mode,
        max_players = EXCLUDED.max_players,
        max_undo_count = EXCLUDED.max_undo_count,
        time_limit_ms = EXCLUDED.time_limit_ms,
        allow_progress_tiebreak = EXCLUDED.allow_progress_tiebreak,
        is_private = EXCLUDED.is_private,
        status = EXCLUDED.status,
        started_at = COALESCE(public.multiplayer_matches.started_at, EXCLUDED.started_at),
        ended_at = EXCLUDED.ended_at,
        retain_until = CASE
          WHEN EXCLUDED.status = 'aborted' THEN COALESCE(EXCLUDED.ended_at, now()) + INTERVAL '30 days'
          ELSE NULL
        END
      RETURNING
        id,
        room_id,
        level_version_id,
        mode,
        max_players,
        max_undo_count,
        time_limit_ms,
        allow_progress_tiebreak,
        is_private,
        status,
        ${TS_UTC_NULLABLE('started_at')} AS started_at,
        ${TS_UTC_NULLABLE('ended_at')} AS ended_at,
        ${TS_UTC_NULLABLE('retain_until')} AS retain_until,
        ${TS_UTC('created_at')} AS created_at,
        ${TS_UTC('updated_at')} AS updated_at
      `,
      [
        input.roomKey,
        input.levelVersionId,
        input.mode,
        input.maxPlayers,
        input.maxUndoCount,
        input.timeLimitMs,
        input.allowProgressTiebreak,
        input.isPrivate,
        input.status,
        input.startedAt,
        input.endedAt,
      ],
    );

    const row = matchRes.rows[0];
    if (!row) {
      throw new Error('Failed to upsert multiplayer_matches record');
    }

    for (const participant of input.participants) {
      if (participant.solved && participant.durationMs === null) {
        throw new Error('Solved participant must include non-null durationMs');
      }
      await client.query(
        `
        INSERT INTO public.multiplayer_match_participants (
          match_id,
          user_id,
          rank,
          move_count,
          undo_count,
          duration_ms,
          progress_bps,
          solved,
          outcome
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (match_id, user_id) DO UPDATE SET
          rank = EXCLUDED.rank,
          move_count = EXCLUDED.move_count,
          undo_count = EXCLUDED.undo_count,
          duration_ms = EXCLUDED.duration_ms,
          progress_bps = EXCLUDED.progress_bps,
          solved = EXCLUDED.solved,
          outcome = EXCLUDED.outcome
        `,
        [
          row.id,
          participant.userId,
          participant.rank,
          participant.moveCount,
          participant.undoCount,
          participant.durationMs,
          participant.progressBps,
          participant.solved,
          participant.outcome,
        ],
      );
    }

    return mapMatchRow(row);
  }

  async getMatchByRoomKey(roomKey: string): Promise<StoredMultiplayerMatch | null> {
    const result = await this.pool.query<MatchRow>(
      `
      SELECT
        id,
        room_id,
        level_version_id,
        mode,
        max_players,
        max_undo_count,
        time_limit_ms,
        allow_progress_tiebreak,
        is_private,
        status,
        ${TS_UTC_NULLABLE('started_at')} AS started_at,
        ${TS_UTC_NULLABLE('ended_at')} AS ended_at,
        ${TS_UTC_NULLABLE('retain_until')} AS retain_until,
        ${TS_UTC('created_at')} AS created_at,
        ${TS_UTC('updated_at')} AS updated_at
      FROM public.multiplayer_matches
      WHERE room_id = $1
      LIMIT 1
      `,
      [roomKey],
    );
    const row = result.rows[0];
    return row ? mapMatchRow(row) : null;
  }

  async close(): Promise<void> {
    if (!this.closePromise) {
      this.closePromise = this.pool.end();
    }
    await this.closePromise;
  }
}
