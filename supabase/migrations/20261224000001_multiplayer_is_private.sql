-- ============================================================================
-- Migration: 20261224000001_multiplayer_is_private.sql
-- Project:   Parabox Challenge (Phase 4.5B-DB / v2.0.0)
-- Engine:    PostgreSQL 16 (Supabase)
-- Mode:      Forward-only, idempotent (IF NOT EXISTS)
-- Scope:     Add public.multiplayer_matches.is_private (ADR-0007), partial
--            discovery index for active public rooms, and least-privilege RLS
--            policy ensuring private rooms (is_private = true) are never
--            exposed to non-participants.
-- ============================================================================

-- 1. Add is_private column (default false preserves existing rooms).
ALTER TABLE public.multiplayer_matches
  ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT false;

-- 2. Partial index for active public room discovery with keyset cursor order
--    matching GET /api/v1/multiplayer/rooms (created_at DESC, room_id DESC).
CREATE INDEX IF NOT EXISTS multiplayer_matches_public_active_idx
  ON public.multiplayer_matches (created_at DESC, room_id DESC)
  WHERE is_private = false
    AND status IN ('waiting', 'countdown', 'playing');

-- 3. Keep RLS strictly enabled with least-privilege visibility:
--    - Participants always see their own matches (public or private, any status)
--      via multiplayer_matches_select_participants.
--    - Authenticated non-participants may discover ONLY active public rooms
--      (is_private = false AND status IN ('waiting', 'countdown', 'playing')).
--    - Private rooms (is_private = true) and finished/aborted rooms are never
--      exposed to non-participants; anon remains completely blocked and all
--      client writes remain denied (service_role only).
ALTER TABLE public.multiplayer_matches ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'multiplayer_matches'
      AND policyname = 'multiplayer_matches_select_public_active'
  ) THEN
    CREATE POLICY multiplayer_matches_select_public_active
      ON public.multiplayer_matches
      FOR SELECT
      TO authenticated
      USING (
        is_private = false
        AND status IN ('waiting', 'countdown', 'playing')
      );
  END IF;
END;
$$;
