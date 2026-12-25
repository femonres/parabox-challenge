-- ============================================================================
-- File:    supabase/tests/rls_verification.sql
-- Project: Parabox Challenge
-- Purpose: Self-contained local verification suite validating:
--          1. RLS enabled (relrowsecurity = true) on all 11 domain tables
--          2. mv_global_leaderboard API lockdown (0016_materialized_view_in_api)
--          3. Positive & negative RLS checks for anon and authenticated (A/B/C)
--          4. Authoritative table write denials & DB-03 published-level protection
--          5. DB-01 (BYTEA limits), DB-02 (upsert_best_solution),
--             DB-04 (RANK() shared ties + CONCURRENT refresh),
--             DB-05 (daily_challenges trigger + auto_pool),
--             DB-06 (30-day aborted match retention & purge),
--             v3.0.0 schema_version / engine_rules_version parity
--          6. multiplayer_matches.is_private default, partial index & RLS isolation
-- Usage:   Runs inside BEGIN ... ROLLBACK so seed data stays untouched.
--          Raises an exception (non-zero psql exit with ON_ERROR_STOP=1) on any failure.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- TEST 1 & 2: RLS enabled on all 11 tables + mv_global_leaderboard privileges
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_tables CONSTANT TEXT[] := ARRAY[
    'profiles',
    'friendships',
    'levels',
    'level_versions',
    'level_attempts',
    'solutions',
    'daily_challenges',
    'private_challenges',
    'private_challenge_participants',
    'multiplayer_matches',
    'multiplayer_match_participants'
  ];
  v_tbl TEXT;
  v_rls BOOLEAN;
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    SELECT c.relrowsecurity
    INTO v_rls
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = v_tbl
      AND c.relkind = 'r';

    IF v_rls IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'TEST 1 FAILED: public.% does not have relrowsecurity = true (got %)', v_tbl, v_rls;
    END IF;
  END LOOP;

  IF pg_catalog.has_table_privilege('anon', 'public.mv_global_leaderboard'::regclass, 'SELECT') THEN
    RAISE EXCEPTION 'TEST 2 FAILED: anon must NOT have SELECT privilege on public.mv_global_leaderboard';
  END IF;

  IF pg_catalog.has_table_privilege('authenticated', 'public.mv_global_leaderboard'::regclass, 'SELECT') THEN
    RAISE EXCEPTION 'TEST 2 FAILED: authenticated must NOT have SELECT privilege on public.mv_global_leaderboard';
  END IF;

  IF NOT pg_catalog.has_table_privilege('service_role', 'public.mv_global_leaderboard'::regclass, 'SELECT') THEN
    RAISE EXCEPTION 'TEST 2 FAILED: service_role MUST have SELECT privilege on public.mv_global_leaderboard';
  END IF;

  RAISE NOTICE 'PASS [Test 1 & 2]: All 11 tables have RLS enabled and mv_global_leaderboard is locked down.';
END;
$$;

-- ----------------------------------------------------------------------------
-- TEST 3: anon role positive reads, private table denials, and write denials
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_count INTEGER;
  v_blocked BOOLEAN;
BEGIN
  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);

  -- Positive reads: only public non-archived resources
  SELECT count(*) INTO v_count FROM public.profiles;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon expected 3 profiles, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.levels;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon expected 2 public non-archived levels, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.level_versions;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon expected 2 public non-archived level_versions, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.solutions;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon expected 3 solutions on public non-archived levels, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.daily_challenges;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon expected 1 daily_challenge, got %', v_count;
  END IF;

  -- Negative reads: mv_global_leaderboard and private/auth-only tables must fail
  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.mv_global_leaderboard LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon was allowed to query public.mv_global_leaderboard';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.level_attempts LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon was allowed to query public.level_attempts';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.friendships LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon was allowed to query public.friendships';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.private_challenges LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon was allowed to query public.private_challenges';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.multiplayer_matches LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon was allowed to query public.multiplayer_matches';
  END IF;

  -- Negative writes: anon cannot mutate any table or call admin RPCs
  v_blocked := false;
  BEGIN
    INSERT INTO public.levels (author_id, title)
    VALUES ('11111111-1111-4111-8111-111111111111', 'Anon Injection');
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon was allowed to INSERT into public.levels';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.refresh_global_leaderboard();
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 3 FAILED: anon was allowed to execute refresh_global_leaderboard()';
  END IF;

  RESET ROLE;
  RAISE NOTICE 'PASS [Test 3]: anon role positive reads and negative blocks verified.';
END;
$$;

-- ----------------------------------------------------------------------------
-- TEST 4: authenticated RLS isolation (Alice vs Bob vs Carol),
--         authoritative write denials, and DB-03 published-level DELETE block
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_alice CONSTANT UUID := '11111111-1111-4111-8111-111111111111';
  v_bob   CONSTANT UUID := '22222222-2222-4222-8222-222222222222';
  v_carol CONSTANT UUID := '33333333-3333-4333-8333-333333333333';
  v_lvl1  CONSTANT UUID := '55555555-5555-4555-8555-555555555501';
  v_lvl3  CONSTANT UUID := '55555555-5555-4555-8555-555555555503';
  v_lvl4  CONSTANT UUID := '55555555-5555-4555-8555-555555555504';
  v_lv1   CONSTANT UUID := '66666666-6666-4666-8666-666666666601';
  v_lv2   CONSTANT UUID := '66666666-6666-4666-8666-666666666602';
  v_pc1   CONSTANT UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';

  v_count INTEGER;
  v_rows INTEGER;
  v_blocked BOOLEAN;
  v_draft_id UUID;
  v_friendship_id UUID;
  v_probe BOOLEAN;
BEGIN
  -- === 4A: Authenticated as Alice ===
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_alice::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_alice::text, 'role', 'authenticated')::text, true);

  -- Profiles: own update succeeds; Bob's update hits 0 rows; DELETE denied
  UPDATE public.profiles
  SET avatar_url = 'https://example.invalid/avatars/alice-v2.png'
  WHERE id = v_alice;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice could not update her own profile';
  END IF;

  UPDATE public.profiles
  SET avatar_url = 'https://example.invalid/avatars/hijack.png'
  WHERE id = v_bob;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice updated Bob profile (rows=%)', v_rows;
  END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM public.profiles WHERE id = v_alice;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice was allowed to DELETE from public.profiles';
  END IF;

  -- Levels visibility: Alice sees her 3 levels (public #1, #2 + friends #3), not Bob's archived #4
  SELECT count(*) INTO v_count FROM public.levels;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice expected 3 visible levels, got %', v_count;
  END IF;

  -- Levels escalation guard: author cannot self-promote solvability_status or competitive_enabled
  v_blocked := false;
  BEGIN
    UPDATE public.levels
    SET solvability_status = 'verified', competitive_enabled = true
    WHERE id = v_lvl3;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice was allowed to escalate authoritative fields on public.levels';
  END IF;

  -- Levels normal update by author succeeds
  UPDATE public.levels SET title = 'Friends Sandbox Draft (Edited)' WHERE id = v_lvl3;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice could not rename her own level';
  END IF;

  -- Levels INSERT with official/competitive denied by RLS WITH CHECK
  v_blocked := false;
  BEGIN
    INSERT INTO public.levels (author_id, title, category)
    VALUES (v_alice, 'Unauthorized Official', 'official');
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice was allowed to INSERT an official level directly';
  END IF;

  -- Levels draft INSERT + DELETE without versions succeeds
  INSERT INTO public.levels (author_id, title, visibility)
  VALUES (v_alice, 'Temporary Empty Draft', 'private')
  RETURNING id INTO v_draft_id;

  DELETE FROM public.levels WHERE id = v_draft_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice could not delete her empty unpublished draft';
  END IF;

  -- DB-03: Author attempting DELETE on published level MUST fail with restrict_violation
  v_blocked := false;
  BEGIN
    DELETE FROM public.levels WHERE id = v_lvl1;
  EXCEPTION WHEN restrict_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: DB-03 trigger did not block DELETE on published level';
  END IF;

  -- level_attempts: Alice sees only her own 2 attempts; writes denied
  SELECT count(*) INTO v_count FROM public.level_attempts;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice expected 2 own attempts, got %', v_count;
  END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.level_attempts (user_id, level_version_id, mode, max_undo_count)
    VALUES (v_alice, v_lv1, 'competitive', 10);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated was allowed to INSERT into public.level_attempts';
  END IF;

  -- solutions: INSERT / UPDATE / DELETE denied
  v_blocked := false;
  BEGIN
    INSERT INTO public.solutions (
      attempt_id, user_id, level_version_id, move_count, undo_count, duration_ms,
      engine_rules_version, replay_format_version, final_state_hash,
      replay_payload, replay_compression, replay_uncompressed_bytes, replay_compressed_bytes
    )
    VALUES (
      '77777777-7777-4777-8777-777777777705', v_alice, v_lv2, 1, 0, 1000,
      '3.0.0', 1, repeat('a', 64), decode('1f8b0800', 'hex'), 'gzip', 10, 4
    );
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated was allowed to INSERT into public.solutions';
  END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.solutions SET move_count = 1 WHERE user_id = v_alice;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated was allowed to UPDATE public.solutions';
  END IF;

  v_blocked := false;
  BEGIN
    DELETE FROM public.solutions WHERE user_id = v_alice;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated was allowed to DELETE from public.solutions';
  END IF;

  -- daily_challenges: INSERT / UPDATE / DELETE denied
  v_blocked := false;
  BEGIN
    INSERT INTO public.daily_challenges (challenge_date, level_version_id, selection_source, selected_by)
    VALUES (DATE '2026-12-25', v_lv2, 'curated', v_alice);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated was allowed to INSERT into public.daily_challenges';
  END IF;

  -- multiplayer_matches & participants: Alice sees her 2 matches; writes denied
  SELECT count(*) INTO v_count FROM public.multiplayer_matches;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice expected 2 multiplayer_matches, got %', v_count;
  END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.multiplayer_matches (room_id, level_version_id, mode, time_limit_ms)
    VALUES ('room_client_spoof', v_lv1, 'first_to_solve', 60000);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated was allowed to INSERT into public.multiplayer_matches';
  END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.multiplayer_match_participants SET outcome = 'win' WHERE user_id = v_alice;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated was allowed to UPDATE public.multiplayer_match_participants';
  END IF;

  -- private_challenge_participants: Alice sees both members, cannot spoof solution_id via UPDATE
  SELECT count(*) INTO v_count FROM public.private_challenge_participants;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'TEST 4A FAILED: Alice expected 2 private_challenge_participants, got %', v_count;
  END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.private_challenge_participants SET solution_id = NULL WHERE user_id = v_alice;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated was allowed to UPDATE private_challenge_participants';
  END IF;

  -- mv_global_leaderboard SELECT denied for authenticated
  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.mv_global_leaderboard LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated was allowed to SELECT from public.mv_global_leaderboard';
  END IF;

  -- Admin service_role RPCs denied for authenticated
  v_blocked := false;
  BEGIN
    PERFORM public.refresh_global_leaderboard();
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated executed refresh_global_leaderboard()';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.select_daily_challenge_from_pool(DATE '2026-12-24');
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated executed select_daily_challenge_from_pool()';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.purge_expired_aborted_matches(now());
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated executed purge_expired_aborted_matches()';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM * FROM public.upsert_best_solution(
      '77777777-7777-4777-8777-777777777705', v_alice, v_lv2, 1, 0, 1000,
      '3.0.0', 1, repeat('a', 64), decode('1f8b0800', 'hex'), 'gzip', 10, 4
    );
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4A FAILED: authenticated executed upsert_best_solution()';
  END IF;

  -- Membership helper anti-oracle check: Alice cannot probe Bob's membership
  SELECT public.is_private_challenge_member(v_pc1, v_bob) INTO v_probe;
  IF v_probe IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'TEST 4A FAILED: is_private_challenge_member leaked another user membership';
  END IF;

  -- === 4B: Authenticated as Bob (friend of Alice + author of archived level #4) ===
  PERFORM set_config('request.jwt.claim.sub', v_bob::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_bob::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count FROM public.levels;
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'TEST 4B FAILED: Bob expected 4 visible levels (public #1/#2 + friends #3 + own archived #4), got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.solutions WHERE level_version_id = '66666666-6666-4666-8666-666666666604';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST 4B FAILED: Bob should see his own solution on archived level #4, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.multiplayer_matches;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST 4B FAILED: Bob expected 1 multiplayer match (finished only), got %', v_count;
  END IF;

  -- === 4C: Authenticated as Carol (non-friend of Alice, non-participant) ===
  PERFORM set_config('request.jwt.claim.sub', v_carol::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_carol::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count FROM public.levels;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol expected only 2 public non-archived levels, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.solutions;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol expected 3 public solutions (excluding archived level #4), got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.level_attempts;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol expected only 1 own attempt, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.friendships;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol should see 0 friendships, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.private_challenges;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol should see 0 private_challenges, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.private_challenge_participants;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol should see 0 private_challenge_participants, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.multiplayer_matches;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol should see 0 multiplayer_matches, got %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.multiplayer_match_participants;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol should see 0 multiplayer_match_participants, got %', v_count;
  END IF;

  -- Carol cannot self-join private_challenge_participants directly by challenge_id UUID
  v_blocked := false;
  BEGIN
    INSERT INTO public.private_challenge_participants (challenge_id, user_id)
    VALUES (v_pc1, v_carol);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol bypassed invite_code and inserted into private_challenge_participants';
  END IF;

  -- Friendships state machine: Carol cannot pre-accept; can send pending; cannot self-accept; Bob accepts
  v_blocked := false;
  BEGIN
    INSERT INTO public.friendships (requester_id, addressee_id, status)
    VALUES (v_carol, v_bob, 'accepted');
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol was allowed to insert a pre-accepted friendship';
  END IF;

  INSERT INTO public.friendships (requester_id, addressee_id, status)
  VALUES (v_carol, v_bob, 'pending')
  RETURNING id INTO v_friendship_id;

  UPDATE public.friendships SET status = 'accepted' WHERE id = v_friendship_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Carol (requester) was allowed to accept her own friend request';
  END IF;

  -- Switch to Bob (addressee) to accept
  PERFORM set_config('request.jwt.claim.sub', v_bob::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_bob::text, 'role', 'authenticated')::text, true);

  UPDATE public.friendships SET status = 'accepted' WHERE id = v_friendship_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'TEST 4C FAILED: Bob (addressee) could not accept pending friend request';
  END IF;

  RESET ROLE;
  RAISE NOTICE 'PASS [Test 4]: authenticated RLS isolation (Alice/Bob/Carol), write blocks, and DB-03 verified.';
END;
$$;

-- ----------------------------------------------------------------------------
-- TEST 5: Functional verification of DB-01, DB-02, DB-03, DB-04, DB-05, DB-06
--         executed as service_role
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_alice   CONSTANT UUID := '11111111-1111-4111-8111-111111111111';
  v_bob     CONSTANT UUID := '22222222-2222-4222-8222-222222222222';
  v_carol   CONSTANT UUID := '33333333-3333-4333-8333-333333333333';
  v_lvl1    CONSTANT UUID := '55555555-5555-4555-8555-555555555501';
  v_lv1     CONSTANT UUID := '66666666-6666-4666-8666-666666666601';
  v_lv2     CONSTANT UUID := '66666666-6666-4666-8666-666666666602';
  v_lv3     CONSTANT UUID := '66666666-6666-4666-8666-666666666603';
  v_lv4     CONSTANT UUID := '66666666-6666-4666-8666-666666666604';
  v_sol_carol CONSTANT UUID := '88888888-8888-4888-8888-888888888803';

  v_blocked BOOLEAN;
  v_constraint TEXT;
  v_rank_alice INTEGER;
  v_rank_bob INTEGER;
  v_rank_carol INTEGER;
  v_count INTEGER;

  v_att_db01 UUID;
  v_att_worse UUID;
  v_att_tie UUID;
  v_att_better UUID;
  v_upsert_rec RECORD;
  v_move_count INTEGER;
  v_duration_ms BIGINT;

  v_pub_unverified_lvl UUID;
  v_pub_unverified_ver UUID;
  v_daily_1 public.daily_challenges;
  v_daily_2 public.daily_challenges;

  v_recent_aborted_id UUID;
  v_recent_retain TIMESTAMPTZ;
  v_purged INTEGER;
BEGIN
  SET LOCAL ROLE service_role;

  -- === 5.1 DB-03: service_role also blocked from deleting published levels & mutating versions ===
  v_blocked := false;
  BEGIN
    DELETE FROM public.levels WHERE id = v_lvl1;
  EXCEPTION WHEN restrict_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.1 FAILED: DB-03 did not block service_role DELETE on published level';
  END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.level_versions SET default_time_limit_ms = 99999 WHERE id = v_lv1;
  EXCEPTION WHEN restrict_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.1 FAILED: level_versions immutability trigger did not block UPDATE';
  END IF;

  -- === 5.2 level_attempts max_undo_count CHECK ===
  v_blocked := false;
  BEGIN
    INSERT INTO public.level_attempts (user_id, level_version_id, mode, max_undo_count)
    VALUES (v_carol, v_lv2, 'normal', 5);
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    v_blocked := (v_constraint = 'level_attempts_max_undo_count_chk');
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.2 FAILED: normal mode with non-null max_undo_count was not rejected';
  END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.level_attempts (user_id, level_version_id, mode, max_undo_count)
    VALUES (v_carol, v_lv2, 'competitive', NULL);
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    v_blocked := (v_constraint = 'level_attempts_max_undo_count_chk');
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.2 FAILED: competitive mode with null max_undo_count was not rejected';
  END IF;

  -- === 5.3 DB-01: BYTEA payload size & limit CHECK constraints ===
  INSERT INTO public.level_attempts (user_id, level_version_id, mode, max_undo_count, started_at, completed_at, status)
  VALUES (v_carol, v_lv2, 'competitive', 10, now() - INTERVAL '10 seconds', now(), 'completed')
  RETURNING id INTO v_att_db01;

  v_blocked := false;
  BEGIN
    INSERT INTO public.solutions (
      attempt_id, user_id, level_version_id, move_count, undo_count, duration_ms,
      engine_rules_version, replay_format_version, final_state_hash,
      replay_payload, replay_compression, replay_uncompressed_bytes, replay_compressed_bytes
    )
    VALUES (
      v_att_db01, v_carol, v_lv2, 5, 0, 5000,
      '3.0.0', 1, repeat('b', 64), decode('1f8b0800', 'hex'), 'gzip', 100, 999
    );
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    v_blocked := (v_constraint = 'solutions_replay_payload_size_chk');
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.3 FAILED: DB-01 octet_length mismatch was not rejected';
  END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.solutions (
      attempt_id, user_id, level_version_id, move_count, undo_count, duration_ms,
      engine_rules_version, replay_format_version, final_state_hash,
      replay_payload, replay_compression, replay_uncompressed_bytes, replay_compressed_bytes
    )
    VALUES (
      v_att_db01, v_carol, v_lv2, 5, 0, 5000,
      '3.0.0', 1, repeat('b', 64), decode('1f8b0800', 'hex'), 'gzip', 2097153, 4
    );
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    v_blocked := (v_constraint = 'solutions_replay_uncompressed_bytes_chk');
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.3 FAILED: DB-01 uncompressed > 2 MB limit was not rejected';
  END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.solutions (
      attempt_id, user_id, level_version_id, move_count, undo_count, duration_ms,
      engine_rules_version, replay_format_version, final_state_hash,
      replay_payload, replay_compression, replay_uncompressed_bytes, replay_compressed_bytes
    )
    VALUES (
      v_att_db01, v_carol, v_lv2, 5, 0, 5000,
      '3.0.0', 1, repeat('b', 64), decode(repeat('00', 524289), 'hex'), 'zstd', 1048576, 524289
    );
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    v_blocked := (v_constraint = 'solutions_replay_compressed_bytes_chk');
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.3 FAILED: DB-01 compressed > 512 KB limit was not rejected';
  END IF;

  -- === 5.4 DB-04: Initial mv_global_leaderboard RANK() shared ties & archived exclusion ===
  SELECT rank INTO v_rank_alice FROM public.mv_global_leaderboard WHERE level_version_id = v_lv1 AND user_id = v_alice;
  SELECT rank INTO v_rank_bob   FROM public.mv_global_leaderboard WHERE level_version_id = v_lv1 AND user_id = v_bob;
  SELECT rank INTO v_rank_carol FROM public.mv_global_leaderboard WHERE level_version_id = v_lv1 AND user_id = v_carol;

  IF v_rank_alice <> 1 OR v_rank_bob <> 1 OR v_rank_carol <> 3 THEN
    RAISE EXCEPTION 'TEST 5.4 FAILED: expected ranks (Alice=1, Bob=1, Carol=3), got (%, %, %)',
      v_rank_alice, v_rank_bob, v_rank_carol;
  END IF;

  SELECT count(*) INTO v_count FROM public.mv_global_leaderboard WHERE level_version_id = v_lv4;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 5.4 FAILED: archived level #4 must not appear in mv_global_leaderboard (rows=%)', v_count;
  END IF;

  -- === 5.5 DB-02 (upsert_best_solution) + DB-04 (REFRESH MATERIALIZED VIEW CONCURRENTLY) ===
  INSERT INTO public.level_attempts (user_id, level_version_id, mode, max_undo_count, started_at, completed_at, status)
  VALUES (v_carol, v_lv1, 'competitive', 10, now() - INTERVAL '30 seconds', now() - INTERVAL '5 seconds', 'completed')
  RETURNING id INTO v_att_worse;

  INSERT INTO public.level_attempts (user_id, level_version_id, mode, max_undo_count, started_at, completed_at, status)
  VALUES (v_carol, v_lv1, 'competitive', 10, now() - INTERVAL '25 seconds', now() - INTERVAL '4 seconds', 'completed')
  RETURNING id INTO v_att_tie;

  INSERT INTO public.level_attempts (user_id, level_version_id, mode, max_undo_count, started_at, completed_at, status)
  VALUES (v_carol, v_lv1, 'competitive', 10, now() - INTERVAL '20 seconds', now() - INTERVAL '8 seconds', 'completed')
  RETURNING id INTO v_att_better;

  -- Worse attempt must NOT overwrite
  SELECT * INTO v_upsert_rec FROM public.upsert_best_solution(
    v_att_worse, v_carol, v_lv1, 10, 2, 25000,
    '3.0.0', 1, repeat('c', 64), decode('1f8b080000000000', 'hex'), 'gzip', 64, 8
  );
  IF v_upsert_rec.improved IS DISTINCT FROM false OR v_upsert_rec.solution_id <> v_sol_carol THEN
    RAISE EXCEPTION 'TEST 5.5 FAILED: worse attempt should return (%, false), got (%, %)',
      v_sol_carol, v_upsert_rec.solution_id, v_upsert_rec.improved;
  END IF;

  -- Equal attempt must NOT overwrite
  SELECT * INTO v_upsert_rec FROM public.upsert_best_solution(
    v_att_tie, v_carol, v_lv1, 7, 1, 19200,
    '3.0.0', 1, repeat('d', 64), decode('1f8b080000000000', 'hex'), 'gzip', 64, 8
  );
  IF v_upsert_rec.improved IS DISTINCT FROM false OR v_upsert_rec.solution_id <> v_sol_carol THEN
    RAISE EXCEPTION 'TEST 5.5 FAILED: equal attempt should return (%, false), got (%, %)',
      v_sol_carol, v_upsert_rec.solution_id, v_upsert_rec.improved;
  END IF;

  -- Better attempt MUST update in-place preserving solutions.id
  SELECT * INTO v_upsert_rec FROM public.upsert_best_solution(
    v_att_better, v_carol, v_lv1, 6, 0, 12000,
    '3.0.0', 1, repeat('e', 64), decode('1f8b080000000000', 'hex'), 'gzip', 64, 8
  );
  IF v_upsert_rec.improved IS DISTINCT FROM true OR v_upsert_rec.solution_id <> v_sol_carol THEN
    RAISE EXCEPTION 'TEST 5.5 FAILED: better attempt should preserve id % with improved=true, got (%, %)',
      v_sol_carol, v_upsert_rec.solution_id, v_upsert_rec.improved;
  END IF;

  SELECT s.move_count, s.duration_ms INTO v_move_count, v_duration_ms
  FROM public.solutions s WHERE s.id = v_sol_carol;
  IF v_move_count <> 6 OR v_duration_ms <> 12000 THEN
    RAISE EXCEPTION 'TEST 5.5 FAILED: updated solution values expected (6, 12000), got (%, %)',
      v_move_count, v_duration_ms;
  END IF;

  -- Concurrent refresh via service_role RPC
  PERFORM public.refresh_global_leaderboard();

  SELECT rank INTO v_rank_carol FROM public.mv_global_leaderboard WHERE level_version_id = v_lv1 AND user_id = v_carol;
  SELECT rank INTO v_rank_alice FROM public.mv_global_leaderboard WHERE level_version_id = v_lv1 AND user_id = v_alice;
  SELECT rank INTO v_rank_bob   FROM public.mv_global_leaderboard WHERE level_version_id = v_lv1 AND user_id = v_bob;

  IF v_rank_carol <> 1 OR v_rank_alice <> 2 OR v_rank_bob <> 2 THEN
    RAISE EXCEPTION 'TEST 5.5 FAILED: post-refresh ranks expected (Carol=1, Alice=2, Bob=2), got (%, %, %)',
      v_rank_carol, v_rank_alice, v_rank_bob;
  END IF;

  -- === 5.6 DB-05: daily_challenges validation trigger + select_daily_challenge_from_pool ===
  -- Reject unverified friends-only level #3
  v_blocked := false;
  BEGIN
    INSERT INTO public.daily_challenges (challenge_date, level_version_id, selection_source, selected_by)
    VALUES (DATE '2026-12-26', v_lv3, 'curated', v_alice);
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.6 FAILED: daily_challenges accepted unverified level #3';
  END IF;

  -- Reject archived level #4
  v_blocked := false;
  BEGIN
    INSERT INTO public.daily_challenges (challenge_date, level_version_id, selection_source, selected_by)
    VALUES (DATE '2026-12-27', v_lv4, 'curated', v_alice);
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.6 FAILED: daily_challenges accepted archived level #4';
  END IF;

  -- Reject public but unverified community level
  INSERT INTO public.levels (author_id, title, visibility, category, solvability_status, competitive_enabled)
  VALUES (v_alice, 'Public Unverified Level', 'public', 'community', 'unverified', false)
  RETURNING id INTO v_pub_unverified_lvl;

  INSERT INTO public.level_versions (level_id, version_number, schema_version, definition, default_time_limit_ms)
  VALUES (v_pub_unverified_lvl, 1, 3, '{}'::jsonb, 120000)
  RETURNING id INTO v_pub_unverified_ver;

  v_blocked := false;
  BEGIN
    INSERT INTO public.daily_challenges (challenge_date, level_version_id, selection_source, selected_by)
    VALUES (DATE '2026-12-28', v_pub_unverified_ver, 'curated', v_alice);
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 5.6 FAILED: daily_challenges accepted public unverified level';
  END IF;

  -- Auto-pool deterministic fallback picks unused verified competitive Level #2 (avoids Level #1)
  SELECT * INTO v_daily_1 FROM public.select_daily_challenge_from_pool(DATE '2026-12-24');
  IF v_daily_1.level_version_id <> v_lv2
     OR v_daily_1.selection_source <> 'auto_pool'
     OR v_daily_1.selected_by IS NOT NULL
  THEN
    RAISE EXCEPTION 'TEST 5.6 FAILED: select_daily_challenge_from_pool unexpected result: %', v_daily_1;
  END IF;

  -- Idempotency on repeat call for same date
  SELECT * INTO v_daily_2 FROM public.select_daily_challenge_from_pool(DATE '2026-12-24');
  IF v_daily_2.id <> v_daily_1.id OR v_daily_2.level_version_id <> v_daily_1.level_version_id THEN
    RAISE EXCEPTION 'TEST 5.6 FAILED: select_daily_challenge_from_pool was not idempotent';
  END IF;

  -- === 5.7 DB-06: multiplayer_matches aborted retention trigger & 30-day purge ===
  INSERT INTO public.multiplayer_matches (
    room_id, level_version_id, mode, max_players, max_undo_count, time_limit_ms,
    allow_progress_tiebreak, status, started_at, ended_at
  )
  VALUES (
    'room_recent_aborted_5d', v_lv1, 'first_to_solve', 4, 10, 180000,
    false, 'aborted', now() - INTERVAL '5 days 1 minute', now() - INTERVAL '5 days'
  )
  RETURNING id, retain_until INTO v_recent_aborted_id, v_recent_retain;

  IF v_recent_retain IS NULL OR v_recent_retain <= now() THEN
    RAISE EXCEPTION 'TEST 5.7 FAILED: recent aborted match retain_until not auto-set to +30 days (got %)', v_recent_retain;
  END IF;

  -- Verify both seeded matches exist with is_private = false before purge
  SELECT count(*) INTO v_count
  FROM public.multiplayer_matches
  WHERE id IN (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'
  )
    AND is_private = false;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'TEST 5.7 FAILED: expected both seeded multiplayer_matches with is_private = false (found %)', v_count;
  END IF;

  SELECT public.purge_expired_aborted_matches(now()) INTO v_purged;
  IF v_purged <> 1 THEN
    RAISE EXCEPTION 'TEST 5.7 FAILED: expected purge_expired_aborted_matches() to delete 1 match, deleted %', v_purged;
  END IF;

  -- Expired aborted match + participant must be gone
  SELECT count(*) INTO v_count
  FROM public.multiplayer_matches
  WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 5.7 FAILED: expired aborted match was not purged';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.multiplayer_match_participants
  WHERE match_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 5.7 FAILED: expired aborted match participants did not cascade delete';
  END IF;

  -- Recent aborted match (< 30 days) and finished match must remain intact
  SELECT count(*) INTO v_count
  FROM public.multiplayer_matches
  WHERE id IN (v_recent_aborted_id, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01');
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'TEST 5.7 FAILED: expected recent aborted and finished matches to remain (found %)', v_count;
  END IF;

  -- === 5.8 v3.0.0 seed parity assertions (schema_version = 3, engine_rules_version = '3.0.0') ===
  SELECT count(*) INTO v_count
  FROM public.level_versions
  WHERE id IN (v_lv1, v_lv2, v_lv3, v_lv4)
    AND schema_version = 3
    AND (definition ->> 'levelSchemaVersion')::integer = 3;
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'TEST 5.8 FAILED: expected all 4 seeded level_versions at schema_version = 3 (found %)', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM public.solutions
  WHERE id IN (
    '88888888-8888-4888-8888-888888888801',
    '88888888-8888-4888-8888-888888888802',
    '88888888-8888-4888-8888-888888888803',
    '88888888-8888-4888-8888-888888888804'
  )
    AND engine_rules_version = '3.0.0';
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'TEST 5.8 FAILED: expected all 4 seeded solutions at engine_rules_version = 3.0.0 (found %)', v_count;
  END IF;

  RESET ROLE;
  RAISE NOTICE 'PASS [Test 5]: DB-01, DB-02, DB-03, DB-04, DB-05, DB-06, and v3.0.0 parity verified successfully.';
END;
$$;

-- ----------------------------------------------------------------------------
-- TEST 6: multiplayer_matches.is_private (default false, partial index & RLS)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_alice CONSTANT UUID := '11111111-1111-4111-8111-111111111111';
  v_carol CONSTANT UUID := '33333333-3333-4333-8333-333333333333';
  v_lv1   CONSTANT UUID := '66666666-6666-4666-8666-666666666601';

  v_public_active_id UUID;
  v_public_is_private BOOLEAN;
  v_private_active_id UUID;
  v_private_is_private BOOLEAN;
  v_count INTEGER;
  v_blocked BOOLEAN;
  v_index_exists BOOLEAN;
BEGIN
  -- Verify partial index exists for active public room discovery
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'multiplayer_matches'
      AND indexname = 'multiplayer_matches_public_active_idx'
  )
  INTO v_index_exists;

  IF NOT v_index_exists THEN
    RAISE EXCEPTION 'TEST 6 FAILED: missing index public.multiplayer_matches_public_active_idx';
  END IF;

  -- As service_role: verify seeded matches have is_private = false, and create active public + private rooms
  SET LOCAL ROLE service_role;

  SELECT count(*) INTO v_count
  FROM public.multiplayer_matches
  WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01'
    AND is_private = false;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: seeded finished match expected is_private = false';
  END IF;

  -- Omit is_private to verify DEFAULT false
  INSERT INTO public.multiplayer_matches (
    room_id, level_version_id, mode, max_players, max_undo_count, time_limit_ms,
    allow_progress_tiebreak, status
  )
  VALUES (
    'room_test_public_active', v_lv1, 'first_to_solve', 4, 10, 180000,
    true, 'waiting'
  )
  RETURNING id, is_private INTO v_public_active_id, v_public_is_private;

  IF v_public_is_private IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'TEST 6 FAILED: is_private default expected false, got %', v_public_is_private;
  END IF;

  INSERT INTO public.multiplayer_match_participants (match_id, user_id, outcome)
  VALUES (v_public_active_id, v_alice, 'aborted');

  -- Explicit is_private = true active room
  INSERT INTO public.multiplayer_matches (
    room_id, level_version_id, mode, max_players, max_undo_count, time_limit_ms,
    allow_progress_tiebreak, status, is_private
  )
  VALUES (
    'room_test_private_active', v_lv1, 'competitive_moves', 4, 10, 180000,
    true, 'waiting', true
  )
  RETURNING id, is_private INTO v_private_active_id, v_private_is_private;

  IF v_private_is_private IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'TEST 6 FAILED: private room expected is_private = true, got %', v_private_is_private;
  END IF;

  INSERT INTO public.multiplayer_match_participants (match_id, user_id, outcome)
  VALUES (v_private_active_id, v_alice, 'aborted');

  -- As authenticated Alice (participant): sees BOTH active public and active private rooms, cannot mutate is_private
  RESET ROLE;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_alice::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_alice::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count
  FROM public.multiplayer_matches
  WHERE id IN (v_public_active_id, v_private_active_id);
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: participant Alice should see both active public and private rooms (got %)', v_count;
  END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.multiplayer_matches SET is_private = false WHERE id = v_private_active_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 6 FAILED: authenticated client was allowed to UPDATE multiplayer_matches.is_private';
  END IF;

  -- As authenticated Carol (non-participant): discovers active public room, CANNOT see active private room or participants
  PERFORM set_config('request.jwt.claim.sub', v_carol::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_carol::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count
  FROM public.multiplayer_matches
  WHERE id = v_public_active_id;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: authenticated Carol should discover active public room (got %)', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM public.multiplayer_matches
  WHERE id = v_private_active_id;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: private room (is_private = true) leaked to non-participant Carol (got %)', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM public.multiplayer_match_participants
  WHERE match_id IN (v_public_active_id, v_private_active_id);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: non-participant Carol saw multiplayer_match_participants rows (got %)', v_count;
  END IF;

  -- As anon: multiplayer_matches remains completely blocked
  RESET ROLE;
  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.multiplayer_matches WHERE id = v_public_active_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 6 FAILED: anon was allowed to query active public room in multiplayer_matches';
  END IF;

  RESET ROLE;
  RAISE NOTICE 'PASS [Test 6]: multiplayer_matches.is_private default, partial index, and private-room RLS verified.';
END;
$$;

ROLLBACK;
