-- ============================================================================
-- Migration: 20261223000001_initial_schema.sql
-- Project:   Parabox Challenge
-- Engine:    PostgreSQL 16 (Supabase)
-- Mode:      Forward-only
-- Decisions: DB-01, DB-02, DB-03, DB-04, DB-05, DB-06 (docs/DATABASE_DESIGN.md,
--            docs/ADR/0004-database-schema-and-rls-decisions.md)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Shared trigger helper functions (hardened search_path)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_profile_username_normalized()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.username IS NOT NULL THEN
    NEW.username_normalized := lower(NEW.username);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_friendship_identity_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.requester_id <> OLD.requester_id
     OR NEW.addressee_id <> OLD.addressee_id
     OR NEW.created_at <> OLD.created_at
  THEN
    RAISE EXCEPTION 'Cannot modify immutable friendship identity columns'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_level_authoritative_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF NEW.author_id <> OLD.author_id
       OR NEW.category <> OLD.category
       OR NEW.solvability_status <> OLD.solvability_status
       OR NEW.competitive_enabled <> OLD.competitive_enabled
       OR NEW.published_version_id IS DISTINCT FROM OLD.published_version_id
       OR NEW.created_at <> OLD.created_at
    THEN
      RAISE EXCEPTION 'Authoritative level fields may only be modified by server service_role'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_level_version_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'level_versions snapshots are immutable (API-05)'
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_private_challenge_immutable_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF NEW.creator_id <> OLD.creator_id
       OR NEW.level_version_id <> OLD.level_version_id
       OR NEW.invite_code <> OLD.invite_code
       OR NEW.created_at <> OLD.created_at
    THEN
      RAISE EXCEPTION 'Immutable private_challenge fields cannot be modified by clients'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. public.profiles
-- ----------------------------------------------------------------------------

CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  username_normalized TEXT NOT NULL,
  avatar_url TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT profiles_username_format_chk
    CHECK (username ~ '^[a-zA-Z0-9_-]{3,32}$'),
  CONSTRAINT profiles_username_normalized_chk
    CHECK (
      username_normalized = lower(username)
      AND username_normalized ~ '^[a-z0-9_-]{3,32}$'
    ),
  CONSTRAINT profiles_username_normalized_key
    UNIQUE (username_normalized),
  CONSTRAINT profiles_avatar_url_chk
    CHECK (
      avatar_url IS NULL
      OR (char_length(avatar_url) <= 2048 AND avatar_url ~ '^https?://')
    )
);

CREATE TRIGGER trg_profiles_sync_username_normalized
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_profile_username_normalized();

CREATE TRIGGER trg_profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. public.friendships
-- ----------------------------------------------------------------------------

CREATE TABLE public.friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT friendships_no_self_chk
    CHECK (requester_id <> addressee_id),
  CONSTRAINT friendships_status_chk
    CHECK (status IN ('pending', 'accepted', 'declined', 'blocked'))
);

CREATE UNIQUE INDEX friendships_pair_uidx
  ON public.friendships (
    LEAST(requester_id, addressee_id),
    GREATEST(requester_id, addressee_id)
  );

CREATE INDEX friendships_requester_status_idx
  ON public.friendships (requester_id, status, created_at DESC, id DESC);

CREATE INDEX friendships_addressee_status_idx
  ON public.friendships (addressee_id, status, created_at DESC, id DESC);

CREATE TRIGGER trg_friendships_prevent_identity_change
  BEFORE UPDATE ON public.friendships
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_friendship_identity_change();

CREATE TRIGGER trg_friendships_set_updated_at
  BEFORE UPDATE ON public.friendships
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. public.levels (DB-03: archived_at soft-delete + delete protection)
-- ----------------------------------------------------------------------------

CREATE TABLE public.levels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private',
  category TEXT NOT NULL DEFAULT 'community',
  solvability_status TEXT NOT NULL DEFAULT 'unverified',
  competitive_enabled BOOLEAN NOT NULL DEFAULT false,
  published_version_id UUID NULL,
  archived_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT levels_title_length_chk
    CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT levels_visibility_chk
    CHECK (visibility IN ('private', 'friends', 'public')),
  CONSTRAINT levels_category_chk
    CHECK (category IN ('official', 'community', 'competitive')),
  CONSTRAINT levels_solvability_status_chk
    CHECK (solvability_status IN ('unverified', 'author_tested', 'verified')),
  CONSTRAINT levels_competitive_requires_verified_chk
    CHECK (NOT competitive_enabled OR solvability_status = 'verified')
);

CREATE INDEX levels_active_browse_idx
  ON public.levels (visibility, category, created_at DESC, id DESC)
  WHERE archived_at IS NULL;

CREATE INDEX levels_author_idx
  ON public.levels (author_id, created_at DESC, id DESC);

CREATE INDEX levels_daily_pool_idx
  ON public.levels (created_at ASC, id ASC)
  WHERE archived_at IS NULL
    AND visibility = 'public'
    AND solvability_status = 'verified'
    AND competitive_enabled = true;

CREATE TRIGGER trg_levels_guard_authoritative_fields
  BEFORE UPDATE ON public.levels
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_level_authoritative_fields();

CREATE TRIGGER trg_levels_set_updated_at
  BEFORE UPDATE ON public.levels
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. public.level_versions (API-05 immutable snapshots, DB-03 RESTRICT)
-- ----------------------------------------------------------------------------

CREATE TABLE public.level_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  level_id UUID NOT NULL REFERENCES public.levels(id) ON DELETE RESTRICT,
  version_number INTEGER NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  definition JSONB NOT NULL,
  default_time_limit_ms INTEGER NOT NULL DEFAULT 300000,
  validation_warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT level_versions_version_number_chk
    CHECK (version_number >= 1),
  CONSTRAINT level_versions_schema_version_chk
    CHECK (schema_version >= 1),
  CONSTRAINT level_versions_definition_chk
    CHECK (
      jsonb_typeof(definition) = 'object'
      AND octet_length(definition::text) <= 262144
    ),
  CONSTRAINT level_versions_time_limit_chk
    CHECK (default_time_limit_ms > 0),
  CONSTRAINT level_versions_validation_warnings_chk
    CHECK (jsonb_typeof(validation_warnings) = 'array'),
  CONSTRAINT level_versions_level_version_number_key
    UNIQUE (level_id, version_number),
  CONSTRAINT level_versions_id_level_id_key
    UNIQUE (id, level_id)
);

-- Composite FK guarantees published_version_id belongs to the same level (DB-03).
ALTER TABLE public.levels
  ADD CONSTRAINT levels_published_version_fkey
  FOREIGN KEY (published_version_id, id)
  REFERENCES public.level_versions (id, level_id)
  ON DELETE RESTRICT;

CREATE INDEX level_versions_level_created_idx
  ON public.level_versions (level_id, created_at DESC, id DESC);

CREATE TRIGGER trg_level_versions_immutable
  BEFORE UPDATE ON public.level_versions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_level_version_update();

-- ----------------------------------------------------------------------------
-- 5. public.level_attempts (GR-08, GR-10 server-authoritative timestamps)
-- ----------------------------------------------------------------------------

CREATE TABLE public.level_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  level_version_id UUID NOT NULL REFERENCES public.level_versions(id) ON DELETE RESTRICT,
  mode TEXT NOT NULL DEFAULT 'competitive',
  max_undo_count INTEGER NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ NULL,
  status TEXT NOT NULL DEFAULT 'active',
  CONSTRAINT level_attempts_mode_chk
    CHECK (mode IN ('normal', 'competitive')),
  CONSTRAINT level_attempts_max_undo_count_chk
    CHECK (
      (mode = 'normal' AND max_undo_count IS NULL)
      OR (mode = 'competitive' AND max_undo_count IS NOT NULL AND max_undo_count >= 0)
    ),
  CONSTRAINT level_attempts_status_chk
    CHECK (status IN ('active', 'completed', 'abandoned')),
  CONSTRAINT level_attempts_completed_at_chk
    CHECK (
      (status = 'active' AND completed_at IS NULL)
      OR (status IN ('completed', 'abandoned') AND completed_at IS NOT NULL AND completed_at >= started_at)
    )
);

CREATE INDEX level_attempts_user_version_status_idx
  ON public.level_attempts (user_id, level_version_id, status, started_at DESC);

CREATE INDEX level_attempts_level_version_idx
  ON public.level_attempts (level_version_id, started_at DESC);

-- ----------------------------------------------------------------------------
-- 6. public.solutions (DB-01 compressed BYTEA, DB-02 best mark per user/version)
-- ----------------------------------------------------------------------------

CREATE TABLE public.solutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL REFERENCES public.level_attempts(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  level_version_id UUID NOT NULL REFERENCES public.level_versions(id) ON DELETE RESTRICT,
  move_count INTEGER NOT NULL,
  undo_count INTEGER NOT NULL,
  duration_ms BIGINT NOT NULL,
  engine_rules_version TEXT NOT NULL,
  replay_format_version INTEGER NOT NULL,
  final_state_hash TEXT NOT NULL,
  replay_payload BYTEA NOT NULL,
  replay_compression TEXT NOT NULL,
  replay_uncompressed_bytes INTEGER NOT NULL,
  replay_compressed_bytes INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT solutions_attempt_id_key
    UNIQUE (attempt_id),
  CONSTRAINT solutions_user_level_version_key
    UNIQUE (user_id, level_version_id),
  CONSTRAINT solutions_move_count_chk
    CHECK (move_count >= 0),
  CONSTRAINT solutions_undo_count_chk
    CHECK (undo_count >= 0),
  CONSTRAINT solutions_duration_ms_chk
    CHECK (duration_ms >= 0),
  CONSTRAINT solutions_engine_rules_version_chk
    CHECK (engine_rules_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  CONSTRAINT solutions_replay_format_version_chk
    CHECK (replay_format_version >= 1),
  CONSTRAINT solutions_final_state_hash_chk
    CHECK (final_state_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT solutions_replay_compression_chk
    CHECK (replay_compression IN ('gzip', 'zstd')),
  CONSTRAINT solutions_replay_uncompressed_bytes_chk
    CHECK (replay_uncompressed_bytes > 0 AND replay_uncompressed_bytes <= 2097152),
  CONSTRAINT solutions_replay_compressed_bytes_chk
    CHECK (replay_compressed_bytes > 0 AND replay_compressed_bytes <= 524288),
  CONSTRAINT solutions_replay_payload_size_chk
    CHECK (octet_length(replay_payload) = replay_compressed_bytes)
);

-- Cursor keyset index for leaderboards & friends rankings (GR-10, API-02).
CREATE INDEX solutions_leaderboard_cursor_idx
  ON public.solutions (level_version_id, move_count ASC, duration_ms ASC, id ASC);

CREATE INDEX solutions_user_updated_idx
  ON public.solutions (user_id, updated_at DESC, id DESC);

CREATE OR REPLACE FUNCTION public.validate_solution_attempt_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_attempt RECORD;
BEGIN
  SELECT la.user_id, la.level_version_id, la.status
  INTO v_attempt
  FROM public.level_attempts la
  WHERE la.id = NEW.attempt_id;

  IF NOT FOUND
     OR v_attempt.user_id <> NEW.user_id
     OR v_attempt.level_version_id <> NEW.level_version_id
     OR v_attempt.status <> 'completed'
  THEN
    RAISE EXCEPTION 'solutions.attempt_id must reference a completed attempt of the same user_id and level_version_id'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_solutions_validate_attempt
  BEFORE INSERT OR UPDATE ON public.solutions
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_solution_attempt_match();

CREATE TRIGGER trg_solutions_set_updated_at
  BEFORE UPDATE ON public.solutions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Trigger preventing direct DELETE on levels that have versions or solutions (DB-03).
CREATE OR REPLACE FUNCTION public.prevent_published_level_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.published_version_id IS NOT NULL
     OR EXISTS (
       SELECT 1
       FROM public.level_versions lv
       WHERE lv.level_id = OLD.id
     )
     OR EXISTS (
       SELECT 1
       FROM public.solutions s
       JOIN public.level_versions lv ON lv.id = s.level_version_id
       WHERE lv.level_id = OLD.id
     )
  THEN
    RAISE EXCEPTION 'Cannot delete level with existing versions or solutions; archive via archived_at instead (DB-03)'
      USING ERRCODE = 'restrict_violation';
  END IF;

  RETURN OLD;
END;
$$;

CREATE TRIGGER trg_levels_prevent_published_delete
  BEFORE DELETE ON public.levels
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_published_level_delete();

-- ----------------------------------------------------------------------------
-- 7. public.daily_challenges (DB-05 hybrid curated/auto_pool, GR-09 verified)
-- ----------------------------------------------------------------------------

CREATE TABLE public.daily_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_date DATE NOT NULL,
  level_version_id UUID NOT NULL REFERENCES public.level_versions(id) ON DELETE RESTRICT,
  selection_source TEXT NOT NULL,
  selected_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT daily_challenges_date_key
    UNIQUE (challenge_date),
  CONSTRAINT daily_challenges_selection_source_chk
    CHECK (selection_source IN ('curated', 'auto_pool')),
  CONSTRAINT daily_challenges_auto_pool_selected_by_chk
    CHECK (selection_source <> 'auto_pool' OR selected_by IS NULL)
);

CREATE INDEX daily_challenges_level_version_date_idx
  ON public.daily_challenges (level_version_id, challenge_date DESC);

CREATE OR REPLACE FUNCTION public.validate_daily_challenge_level()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_eligible BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.level_versions lv
    JOIN public.levels l ON l.id = lv.level_id
    WHERE lv.id = NEW.level_version_id
      AND l.archived_at IS NULL
      AND l.visibility = 'public'
      AND l.solvability_status = 'verified'
      AND l.competitive_enabled = true
  )
  INTO v_eligible;

  IF NOT v_eligible THEN
    RAISE EXCEPTION 'daily_challenges requires a non-archived, public, verified, competitive_enabled level (DB-05/GR-09)'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_daily_challenges_validate_level
  BEFORE INSERT OR UPDATE ON public.daily_challenges
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_daily_challenge_level();

-- ----------------------------------------------------------------------------
-- 8. public.private_challenges
-- ----------------------------------------------------------------------------

CREATE TABLE public.private_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  level_version_id UUID NOT NULL REFERENCES public.level_versions(id) ON DELETE RESTRICT,
  invite_code TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT private_challenges_invite_code_key
    UNIQUE (invite_code),
  CONSTRAINT private_challenges_invite_code_format_chk
    CHECK (invite_code ~ '^[A-Z0-9-]{6,24}$'),
  CONSTRAINT private_challenges_expires_after_created_chk
    CHECK (expires_at > created_at)
);

CREATE INDEX private_challenges_creator_idx
  ON public.private_challenges (creator_id, created_at DESC, id DESC);

CREATE INDEX private_challenges_expires_idx
  ON public.private_challenges (expires_at);

CREATE TRIGGER trg_private_challenges_guard_immutable
  BEFORE UPDATE ON public.private_challenges
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_private_challenge_immutable_fields();

-- ----------------------------------------------------------------------------
-- 9. public.private_challenge_participants
-- ----------------------------------------------------------------------------

CREATE TABLE public.private_challenge_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id UUID NOT NULL REFERENCES public.private_challenges(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  solution_id UUID NULL REFERENCES public.solutions(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT private_challenge_participants_challenge_user_key
    UNIQUE (challenge_id, user_id)
);

CREATE INDEX private_challenge_participants_user_idx
  ON public.private_challenge_participants (user_id, joined_at DESC);

CREATE INDEX private_challenge_participants_solution_idx
  ON public.private_challenge_participants (solution_id)
  WHERE solution_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.validate_private_challenge_participant_solution()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_valid BOOLEAN;
BEGIN
  IF NEW.solution_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.solutions s
    JOIN public.private_challenges pc ON pc.id = NEW.challenge_id
    WHERE s.id = NEW.solution_id
      AND s.user_id = NEW.user_id
      AND s.level_version_id = pc.level_version_id
  )
  INTO v_valid;

  IF NOT v_valid THEN
    RAISE EXCEPTION 'private_challenge_participants.solution_id must belong to the same user_id and challenge level_version_id'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_private_challenge_participants_validate_solution
  BEFORE INSERT OR UPDATE ON public.private_challenge_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_private_challenge_participant_solution();

-- ----------------------------------------------------------------------------
-- 10. public.multiplayer_matches (GR-11, MP-01, MP-04, DB-06 retention)
-- ----------------------------------------------------------------------------

CREATE TABLE public.multiplayer_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id TEXT NOT NULL,
  level_version_id UUID NOT NULL REFERENCES public.level_versions(id) ON DELETE RESTRICT,
  mode TEXT NOT NULL,
  max_players INTEGER NOT NULL DEFAULT 8,
  max_undo_count INTEGER NOT NULL DEFAULT 10,
  time_limit_ms INTEGER NOT NULL,
  allow_progress_tiebreak BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'waiting',
  started_at TIMESTAMPTZ NULL,
  ended_at TIMESTAMPTZ NULL,
  retain_until TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT multiplayer_matches_room_id_key
    UNIQUE (room_id),
  CONSTRAINT multiplayer_matches_room_id_len_chk
    CHECK (char_length(room_id) BETWEEN 1 AND 64),
  CONSTRAINT multiplayer_matches_mode_chk
    CHECK (mode IN ('first_to_solve', 'competitive_moves')),
  CONSTRAINT multiplayer_matches_max_players_chk
    CHECK (max_players BETWEEN 2 AND 8),
  CONSTRAINT multiplayer_matches_max_undo_count_chk
    CHECK (max_undo_count >= 0),
  CONSTRAINT multiplayer_matches_time_limit_chk
    CHECK (time_limit_ms > 0),
  CONSTRAINT multiplayer_matches_status_chk
    CHECK (status IN ('waiting', 'countdown', 'playing', 'finished', 'aborted')),
  CONSTRAINT multiplayer_matches_times_chk
    CHECK (ended_at IS NULL OR started_at IS NULL OR ended_at >= started_at),
  CONSTRAINT multiplayer_matches_retain_chk
    CHECK (
      (status = 'aborted' AND retain_until IS NOT NULL)
      OR (status <> 'aborted' AND retain_until IS NULL)
    )
);

CREATE INDEX multiplayer_matches_aborted_retain_idx
  ON public.multiplayer_matches (retain_until)
  WHERE status = 'aborted';

CREATE INDEX multiplayer_matches_level_created_idx
  ON public.multiplayer_matches (level_version_id, created_at DESC, id DESC);

CREATE INDEX multiplayer_matches_status_created_idx
  ON public.multiplayer_matches (status, created_at DESC);

CREATE OR REPLACE FUNCTION public.sync_multiplayer_match_retention()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'aborted' THEN
    IF NEW.retain_until IS NULL THEN
      NEW.retain_until := COALESCE(NEW.ended_at, NEW.created_at, now()) + INTERVAL '30 days';
    END IF;
  ELSE
    NEW.retain_until := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_multiplayer_matches_sync_retention
  BEFORE INSERT OR UPDATE ON public.multiplayer_matches
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_multiplayer_match_retention();

CREATE TRIGGER trg_multiplayer_matches_set_updated_at
  BEFORE UPDATE ON public.multiplayer_matches
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 11. public.multiplayer_match_participants (GR-11)
-- ----------------------------------------------------------------------------

CREATE TABLE public.multiplayer_match_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.multiplayer_matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  rank INTEGER NULL,
  move_count INTEGER NOT NULL DEFAULT 0,
  undo_count INTEGER NOT NULL DEFAULT 0,
  duration_ms BIGINT NULL,
  progress_bps INTEGER NOT NULL DEFAULT 0,
  solved BOOLEAN NOT NULL DEFAULT false,
  outcome TEXT NOT NULL DEFAULT 'aborted',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT multiplayer_match_participants_match_user_key
    UNIQUE (match_id, user_id),
  CONSTRAINT multiplayer_match_participants_rank_chk
    CHECK (rank IS NULL OR rank >= 1),
  CONSTRAINT multiplayer_match_participants_move_count_chk
    CHECK (move_count >= 0),
  CONSTRAINT multiplayer_match_participants_undo_count_chk
    CHECK (undo_count >= 0),
  CONSTRAINT multiplayer_match_participants_duration_ms_chk
    CHECK (duration_ms IS NULL OR duration_ms >= 0),
  CONSTRAINT multiplayer_match_participants_progress_bps_chk
    CHECK (progress_bps BETWEEN 0 AND 10000),
  CONSTRAINT multiplayer_match_participants_outcome_chk
    CHECK (outcome IN ('win', 'loss', 'tie', 'aborted')),
  CONSTRAINT multiplayer_match_participants_solved_duration_chk
    CHECK (NOT solved OR duration_ms IS NOT NULL)
);

CREATE INDEX multiplayer_match_participants_user_idx
  ON public.multiplayer_match_participants (user_id, created_at DESC);

CREATE INDEX multiplayer_match_participants_match_rank_idx
  ON public.multiplayer_match_participants (
    match_id,
    rank ASC NULLS LAST,
    move_count ASC,
    duration_ms ASC NULLS LAST
  );
