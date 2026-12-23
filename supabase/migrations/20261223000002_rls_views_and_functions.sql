-- ============================================================================
-- Migration: 20261223000002_rls_views_and_functions.sql
-- Project:   Parabox Challenge
-- Engine:    PostgreSQL 16 (Supabase)
-- Mode:      Forward-only
-- Scope:     mv_global_leaderboard (DB-04), service_role RPCs (DB-02/04/05/06),
--            least-privilege table grants, and RLS policies on all 11 tables.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Materialized View: public.mv_global_leaderboard (DB-04, GR-10, API-02)
-- ----------------------------------------------------------------------------

CREATE MATERIALIZED VIEW public.mv_global_leaderboard AS
SELECT
  s.id AS solution_id,
  s.level_version_id,
  s.user_id,
  p.username,
  p.avatar_url,
  s.move_count,
  s.duration_ms,
  RANK() OVER (
    PARTITION BY s.level_version_id
    ORDER BY s.move_count ASC, s.duration_ms ASC
  )::INTEGER AS rank,
  s.updated_at AS achieved_at
FROM public.solutions s
JOIN public.profiles p ON p.id = s.user_id
JOIN public.level_versions lv ON lv.id = s.level_version_id
JOIN public.levels l ON l.id = lv.level_id
WHERE l.visibility = 'public'
  AND l.competitive_enabled = true
  AND l.solvability_status = 'verified'
  AND l.archived_at IS NULL
WITH DATA;

-- Required for REFRESH MATERIALIZED VIEW CONCURRENTLY (DB-04).
CREATE UNIQUE INDEX mv_global_leaderboard_solution_uidx
  ON public.mv_global_leaderboard (solution_id);

-- Keyset cursor index matching API-02 & GR-10 ordering.
CREATE INDEX mv_global_leaderboard_cursor_idx
  ON public.mv_global_leaderboard (
    level_version_id,
    move_count ASC,
    duration_ms ASC,
    solution_id ASC
  );

-- Fast rank lookup for a specific user on a level version.
CREATE INDEX mv_global_leaderboard_user_version_idx
  ON public.mv_global_leaderboard (level_version_id, user_id);

-- Supabase Security Advisor 0016_materialized_view_in_api:
-- Materialized views do not support RLS; block direct PostgREST access.
REVOKE ALL ON public.mv_global_leaderboard FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mv_global_leaderboard TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Administrative Service Functions (service_role only, hardened search_path)
-- ----------------------------------------------------------------------------

-- DB-02: Atomic upsert keeping only the best (move_count ASC, duration_ms ASC)
-- solution per (user_id, level_version_id) while preserving solutions.id.
CREATE OR REPLACE FUNCTION public.upsert_best_solution(
  p_attempt_id UUID,
  p_user_id UUID,
  p_level_version_id UUID,
  p_move_count INTEGER,
  p_undo_count INTEGER,
  p_duration_ms BIGINT,
  p_engine_rules_version TEXT,
  p_replay_format_version INTEGER,
  p_final_state_hash TEXT,
  p_replay_payload BYTEA,
  p_replay_compression TEXT,
  p_replay_uncompressed_bytes INTEGER,
  p_replay_compressed_bytes INTEGER
)
RETURNS TABLE (
  solution_id UUID,
  improved BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_solution_id UUID;
BEGIN
  INSERT INTO public.solutions (
    attempt_id,
    user_id,
    level_version_id,
    move_count,
    undo_count,
    duration_ms,
    engine_rules_version,
    replay_format_version,
    final_state_hash,
    replay_payload,
    replay_compression,
    replay_uncompressed_bytes,
    replay_compressed_bytes
  )
  VALUES (
    p_attempt_id,
    p_user_id,
    p_level_version_id,
    p_move_count,
    p_undo_count,
    p_duration_ms,
    p_engine_rules_version,
    p_replay_format_version,
    p_final_state_hash,
    p_replay_payload,
    p_replay_compression,
    p_replay_uncompressed_bytes,
    p_replay_compressed_bytes
  )
  ON CONFLICT (user_id, level_version_id) DO UPDATE
    SET attempt_id = EXCLUDED.attempt_id,
        move_count = EXCLUDED.move_count,
        undo_count = EXCLUDED.undo_count,
        duration_ms = EXCLUDED.duration_ms,
        engine_rules_version = EXCLUDED.engine_rules_version,
        replay_format_version = EXCLUDED.replay_format_version,
        final_state_hash = EXCLUDED.final_state_hash,
        replay_payload = EXCLUDED.replay_payload,
        replay_compression = EXCLUDED.replay_compression,
        replay_uncompressed_bytes = EXCLUDED.replay_uncompressed_bytes,
        replay_compressed_bytes = EXCLUDED.replay_compressed_bytes,
        updated_at = now()
    WHERE (EXCLUDED.move_count, EXCLUDED.duration_ms)
        < (public.solutions.move_count, public.solutions.duration_ms)
  RETURNING public.solutions.id
  INTO v_solution_id;

  IF FOUND THEN
    solution_id := v_solution_id;
    improved := true;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT s.id
  INTO v_solution_id
  FROM public.solutions s
  WHERE s.user_id = p_user_id
    AND s.level_version_id = p_level_version_id;

  solution_id := v_solution_id;
  improved := false;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_best_solution(
  UUID, UUID, UUID, INTEGER, INTEGER, BIGINT, TEXT, INTEGER, TEXT, BYTEA, TEXT, INTEGER, INTEGER
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_best_solution(
  UUID, UUID, UUID, INTEGER, INTEGER, BIGINT, TEXT, INTEGER, TEXT, BYTEA, TEXT, INTEGER, INTEGER
) TO service_role;

-- DB-04: Non-blocking concurrent refresh of mv_global_leaderboard.
CREATE OR REPLACE FUNCTION public.refresh_global_leaderboard()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_global_leaderboard;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_global_leaderboard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_global_leaderboard() TO service_role;

-- DB-05: Deterministic auto-pool fallback for daily_challenges avoiding recent repeats.
CREATE OR REPLACE FUNCTION public.select_daily_challenge_from_pool(
  p_challenge_date DATE
)
RETURNS public.daily_challenges
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.daily_challenges;
  v_selected_version_id UUID;
BEGIN
  IF p_challenge_date IS NULL THEN
    RAISE EXCEPTION 'p_challenge_date must not be null'
      USING ERRCODE = 'null_value_not_allowed';
  END IF;

  SELECT dc.*
  INTO v_existing
  FROM public.daily_challenges dc
  WHERE dc.challenge_date = p_challenge_date;

  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SELECT l.published_version_id
  INTO v_selected_version_id
  FROM public.levels l
  LEFT JOIN LATERAL (
    SELECT MAX(dc.challenge_date) AS last_used_date
    FROM public.daily_challenges dc
    WHERE dc.level_version_id = l.published_version_id
  ) usage ON true
  WHERE l.archived_at IS NULL
    AND l.visibility = 'public'
    AND l.solvability_status = 'verified'
    AND l.competitive_enabled = true
    AND l.published_version_id IS NOT NULL
  ORDER BY
    usage.last_used_date ASC NULLS FIRST,
    md5(p_challenge_date::text || ':' || l.published_version_id::text) ASC,
    l.published_version_id ASC
  LIMIT 1;

  IF v_selected_version_id IS NULL THEN
    RAISE EXCEPTION 'No eligible verified competitive public level available for daily challenge pool (DB-05)'
      USING ERRCODE = 'no_data_found';
  END IF;

  INSERT INTO public.daily_challenges (
    challenge_date,
    level_version_id,
    selection_source,
    selected_by
  )
  VALUES (
    p_challenge_date,
    v_selected_version_id,
    'auto_pool',
    NULL
  )
  ON CONFLICT (challenge_date) DO NOTHING;

  SELECT dc.*
  INTO v_existing
  FROM public.daily_challenges dc
  WHERE dc.challenge_date = p_challenge_date;

  RETURN v_existing;
END;
$$;

REVOKE ALL ON FUNCTION public.select_daily_challenge_from_pool(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.select_daily_challenge_from_pool(DATE) TO service_role;

-- DB-06: 30-day retention purge for aborted multiplayer matches.
CREATE OR REPLACE FUNCTION public.purge_expired_aborted_matches(
  p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deleted_count INTEGER;
BEGIN
  DELETE FROM public.multiplayer_matches
  WHERE status = 'aborted'
    AND retain_until IS NOT NULL
    AND retain_until <= p_now;

  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
  RETURN v_deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_aborted_matches(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_aborted_matches(TIMESTAMPTZ) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Non-recursive RLS Membership Helper Functions (self-bound to auth.uid())
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_accepted_friend(
  p_other_user_id UUID,
  p_current_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_other_user_id IS NULL
     OR p_current_user_id IS NULL
     OR p_current_user_id IS DISTINCT FROM (SELECT auth.uid())
  THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.friendships f
    WHERE LEAST(f.requester_id, f.addressee_id) = LEAST(p_current_user_id, p_other_user_id)
      AND GREATEST(f.requester_id, f.addressee_id) = GREATEST(p_current_user_id, p_other_user_id)
      AND f.status = 'accepted'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_private_challenge_member(
  p_challenge_id UUID,
  p_current_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_challenge_id IS NULL
     OR p_current_user_id IS NULL
     OR p_current_user_id IS DISTINCT FROM (SELECT auth.uid())
  THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.private_challenges pc
    WHERE pc.id = p_challenge_id
      AND pc.creator_id = p_current_user_id
  )
  OR EXISTS (
    SELECT 1
    FROM public.private_challenge_participants pcp
    WHERE pcp.challenge_id = p_challenge_id
      AND pcp.user_id = p_current_user_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.can_access_private_challenge_solution(
  p_solution_id UUID,
  p_current_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_solution_id IS NULL
     OR p_current_user_id IS NULL
     OR p_current_user_id IS DISTINCT FROM (SELECT auth.uid())
  THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.private_challenge_participants pcp
    JOIN public.private_challenges pc ON pc.id = pcp.challenge_id
    WHERE pcp.solution_id = p_solution_id
      AND (
        pc.creator_id = p_current_user_id
        OR EXISTS (
          SELECT 1
          FROM public.private_challenge_participants pcp_me
          WHERE pcp_me.challenge_id = pc.id
            AND pcp_me.user_id = p_current_user_id
        )
      )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_multiplayer_match_participant(
  p_match_id UUID,
  p_current_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_match_id IS NULL
     OR p_current_user_id IS NULL
     OR p_current_user_id IS DISTINCT FROM (SELECT auth.uid())
  THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.multiplayer_match_participants mmp
    WHERE mmp.match_id = p_match_id
      AND mmp.user_id = p_current_user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_accepted_friend(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_accepted_friend(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_private_challenge_member(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_private_challenge_member(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_access_private_challenge_solution(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_private_challenge_solution(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_multiplayer_match_participant(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_multiplayer_match_participant(UUID, UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Least-Privilege Base Table Grants (Defense-in-Depth alongside RLS)
-- ----------------------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- service_role has full access to domain tables + SELECT on mv_global_leaderboard.
GRANT ALL ON public.profiles,
  public.friendships,
  public.levels,
  public.level_versions,
  public.level_attempts,
  public.solutions,
  public.daily_challenges,
  public.private_challenges,
  public.private_challenge_participants,
  public.multiplayer_matches,
  public.multiplayer_match_participants
TO service_role;

GRANT SELECT ON public.mv_global_leaderboard TO service_role;

-- anon: strictly read-only on public-capable tables (RLS filters rows further).
GRANT SELECT ON public.profiles,
  public.levels,
  public.level_versions,
  public.solutions,
  public.daily_challenges
TO anon;

-- authenticated: minimum necessary table verbs (authoritative tables are SELECT-only).
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.friendships TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.levels TO authenticated;
GRANT SELECT, INSERT ON public.level_versions TO authenticated;
GRANT SELECT ON public.level_attempts TO authenticated;
GRANT SELECT ON public.solutions TO authenticated;
GRANT SELECT ON public.daily_challenges TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.private_challenges TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.private_challenge_participants TO authenticated;
GRANT SELECT ON public.multiplayer_matches TO authenticated;
GRANT SELECT ON public.multiplayer_match_participants TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Enable Row Level Security (All 11 Domain Tables)
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.level_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.level_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_challenge_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.multiplayer_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.multiplayer_match_participants ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 6. RLS Policies (Explicit TO roles + (SELECT auth.uid()) initPlan optimization)
-- ----------------------------------------------------------------------------

-- 6.1 public.profiles
CREATE POLICY profiles_select_public
  ON public.profiles
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY profiles_insert_own
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY profiles_update_own
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

-- 6.2 public.friendships
CREATE POLICY friendships_select_participants
  ON public.friendships
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) IN (requester_id, addressee_id));

CREATE POLICY friendships_insert_requester
  ON public.friendships
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = requester_id
    AND status = 'pending'
  );

CREATE POLICY friendships_update_addressee
  ON public.friendships
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT auth.uid()) = addressee_id
    AND status = 'pending'
  )
  WITH CHECK (
    (SELECT auth.uid()) = addressee_id
    AND status IN ('accepted', 'declined', 'blocked')
  );

CREATE POLICY friendships_delete_participants
  ON public.friendships
  FOR DELETE
  TO authenticated
  USING (
    ((SELECT auth.uid()) = requester_id AND status <> 'blocked')
    OR (SELECT auth.uid()) = addressee_id
  );

-- 6.3 public.levels
CREATE POLICY levels_select_anon_public
  ON public.levels
  FOR SELECT
  TO anon
  USING (
    visibility = 'public'
    AND archived_at IS NULL
  );

CREATE POLICY levels_select_authenticated
  ON public.levels
  FOR SELECT
  TO authenticated
  USING (
    (visibility = 'public' AND archived_at IS NULL)
    OR (SELECT auth.uid()) = author_id
    OR (
      visibility = 'friends'
      AND archived_at IS NULL
      AND public.is_accepted_friend(author_id, (SELECT auth.uid()))
    )
  );

CREATE POLICY levels_insert_author
  ON public.levels
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = author_id
    AND category = 'community'
    AND solvability_status = 'unverified'
    AND competitive_enabled = false
    AND published_version_id IS NULL
    AND archived_at IS NULL
  );

CREATE POLICY levels_update_author
  ON public.levels
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = author_id)
  WITH CHECK ((SELECT auth.uid()) = author_id);

-- Drafts without versions may be deleted by author; levels with versions/solutions
-- are blocked unconditionally by trg_levels_prevent_published_delete (DB-03).
CREATE POLICY levels_delete_author
  ON public.levels
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = author_id);

-- 6.4 public.level_versions (immutable snapshots; no client UPDATE/DELETE)
CREATE POLICY level_versions_select_anon_public
  ON public.level_versions
  FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1
      FROM public.levels l
      WHERE l.id = level_versions.level_id
        AND l.visibility = 'public'
        AND l.archived_at IS NULL
    )
  );

CREATE POLICY level_versions_select_authenticated
  ON public.level_versions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.levels l
      WHERE l.id = level_versions.level_id
        AND (
          (l.visibility = 'public' AND l.archived_at IS NULL)
          OR l.author_id = (SELECT auth.uid())
          OR (
            l.visibility = 'friends'
            AND l.archived_at IS NULL
            AND public.is_accepted_friend(l.author_id, (SELECT auth.uid()))
          )
        )
    )
  );

CREATE POLICY level_versions_insert_author
  ON public.level_versions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.levels l
      WHERE l.id = level_versions.level_id
        AND l.author_id = (SELECT auth.uid())
        AND l.archived_at IS NULL
    )
  );

-- 6.5 public.level_attempts (authoritative: read-own only, zero client writes)
CREATE POLICY level_attempts_select_own
  ON public.level_attempts
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 6.6 public.solutions (authoritative: read-only, zero client writes)
CREATE POLICY solutions_select_anon_public
  ON public.solutions
  FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1
      FROM public.level_versions lv
      JOIN public.levels l ON l.id = lv.level_id
      WHERE lv.id = solutions.level_version_id
        AND l.visibility = 'public'
        AND l.archived_at IS NULL
    )
  );

CREATE POLICY solutions_select_authenticated
  ON public.solutions
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR EXISTS (
      SELECT 1
      FROM public.level_versions lv
      JOIN public.levels l ON l.id = lv.level_id
      WHERE lv.id = solutions.level_version_id
        AND (
          (l.visibility = 'public' AND l.archived_at IS NULL)
          OR l.author_id = (SELECT auth.uid())
          OR (
            l.visibility = 'friends'
            AND l.archived_at IS NULL
            AND public.is_accepted_friend(l.author_id, (SELECT auth.uid()))
          )
        )
    )
    OR public.can_access_private_challenge_solution(solutions.id, (SELECT auth.uid()))
  );

-- 6.7 public.daily_challenges (authoritative: public read, zero client writes)
CREATE POLICY daily_challenges_select_public
  ON public.daily_challenges
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 6.8 public.private_challenges (members/creator only)
CREATE POLICY private_challenges_select_members
  ON public.private_challenges
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = creator_id
    OR public.is_private_challenge_member(id, (SELECT auth.uid()))
  );

CREATE POLICY private_challenges_insert_creator
  ON public.private_challenges
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = creator_id);

CREATE POLICY private_challenges_update_creator
  ON public.private_challenges
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = creator_id)
  WITH CHECK ((SELECT auth.uid()) = creator_id);

CREATE POLICY private_challenges_delete_creator
  ON public.private_challenges
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = creator_id);

-- 6.9 public.private_challenge_participants
-- Joining via invite_code and linking solution_id are server-authoritative via apps/api.
CREATE POLICY private_challenge_participants_select_members
  ON public.private_challenge_participants
  FOR SELECT
  TO authenticated
  USING (public.is_private_challenge_member(challenge_id, (SELECT auth.uid())));

CREATE POLICY private_challenge_participants_insert_creator_self
  ON public.private_challenge_participants
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND solution_id IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.private_challenges pc
      WHERE pc.id = challenge_id
        AND pc.creator_id = (SELECT auth.uid())
    )
  );

CREATE POLICY private_challenge_participants_delete_own
  ON public.private_challenge_participants
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 6.10 public.multiplayer_matches (authoritative: participants read-only, zero client writes)
CREATE POLICY multiplayer_matches_select_participants
  ON public.multiplayer_matches
  FOR SELECT
  TO authenticated
  USING (public.is_multiplayer_match_participant(id, (SELECT auth.uid())));

-- 6.11 public.multiplayer_match_participants (authoritative: participants read-only, zero client writes)
CREATE POLICY multiplayer_match_participants_select_participants
  ON public.multiplayer_match_participants
  FOR SELECT
  TO authenticated
  USING (public.is_multiplayer_match_participant(match_id, (SELECT auth.uid())));
