-- ============================================================================
-- Seed:    supabase/seed.sql
-- Project: Parabox Challenge (Local development & deterministic testing only)
-- Notes:   100% idempotent, fixed fictional UUIDs, zero real credentials/PII.
--          All seeded LevelDefinition JSONB documents (levelSchemaVersion: 3)
--          pass LevelDefinitionSchema + validateLevel(), and all seeded replays
--          (engineRulesVersion: '3.0.0') are genuine gzip-compressed outputs
--          verified by @parabox/game-engine verifyReplay() with bit-for-bit
--          parity against apps/api/src/seedFixtures.ts.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Placeholder Auth Users (no passwords; cannot sign in) & Profiles
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'alice.seed@example.invalid', '{}'::jsonb),
  ('22222222-2222-4222-8222-222222222222', 'bob.seed@example.invalid', '{}'::jsonb),
  ('33333333-3333-4333-8333-333333333333', 'carol.seed@example.invalid', '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, username, avatar_url, created_at, updated_at)
VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    'Alice_Parabox',
    'https://example.invalid/avatars/alice.png',
    TIMESTAMPTZ '2026-01-01T10:00:00Z',
    TIMESTAMPTZ '2026-01-01T10:00:00Z'
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'Bob_Recursive',
    'https://example.invalid/avatars/bob.png',
    TIMESTAMPTZ '2026-01-01T10:05:00Z',
    TIMESTAMPTZ '2026-01-01T10:05:00Z'
  ),
  (
    '33333333-3333-4333-8333-333333333333',
    'Carol_Solver',
    NULL,
    TIMESTAMPTZ '2026-01-01T10:10:00Z',
    TIMESTAMPTZ '2026-01-01T10:10:00Z'
  )
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Friendships (Alice <-> Bob accepted; Carol has no friendship with Alice)
-- ----------------------------------------------------------------------------

INSERT INTO public.friendships (id, requester_id, addressee_id, status, created_at, updated_at)
VALUES (
  '44444444-4444-4444-8444-444444444401',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  'accepted',
  TIMESTAMPTZ '2026-01-02T12:00:00Z',
  TIMESTAMPTZ '2026-01-02T12:05:00Z'
)
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Levels & Immutable Level Versions
--    - 2 official/competitive verified public levels (#1 and #2)
--    - 1 community unverified friends-only level (#3)
--    - 1 archived official verified public level (#4, DB-03)
-- ----------------------------------------------------------------------------

INSERT INTO public.levels (
  id,
  author_id,
  title,
  visibility,
  category,
  solvability_status,
  competitive_enabled,
  published_version_id,
  archived_at,
  created_at,
  updated_at
)
VALUES
  (
    '55555555-5555-4555-8555-555555555501',
    '11111111-1111-4111-8111-111111111111',
    'Intro Recursive Push',
    'public',
    'official',
    'verified',
    true,
    NULL,
    NULL,
    TIMESTAMPTZ '2026-01-03T09:00:00Z',
    TIMESTAMPTZ '2026-01-03T09:00:00Z'
  ),
  (
    '55555555-5555-4555-8555-555555555502',
    '11111111-1111-4111-8111-111111111111',
    'Twin Containers',
    'public',
    'competitive',
    'verified',
    true,
    NULL,
    NULL,
    TIMESTAMPTZ '2026-01-04T09:00:00Z',
    TIMESTAMPTZ '2026-01-04T09:00:00Z'
  ),
  (
    '55555555-5555-4555-8555-555555555503',
    '11111111-1111-4111-8111-111111111111',
    'Friends Sandbox Draft',
    'friends',
    'community',
    'unverified',
    false,
    NULL,
    NULL,
    TIMESTAMPTZ '2026-01-05T09:00:00Z',
    TIMESTAMPTZ '2026-01-05T09:00:00Z'
  ),
  (
    '55555555-5555-4555-8555-555555555504',
    '22222222-2222-4222-8222-222222222222',
    'Legacy Vault Puzzle',
    'public',
    'official',
    'verified',
    true,
    NULL,
    TIMESTAMPTZ '2026-01-10T10:00:00Z',
    TIMESTAMPTZ '2026-01-06T09:00:00Z',
    TIMESTAMPTZ '2026-01-10T10:00:00Z'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.level_versions (
  id,
  level_id,
  version_number,
  schema_version,
  definition,
  default_time_limit_ms,
  validation_warnings,
  created_at
)
VALUES
  (
    '66666666-6666-4666-8666-666666666601',
    '55555555-5555-4555-8555-555555555501',
    1,
    3,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555501",
      "levelSchemaVersion": 3,
      "title": "Intro Recursive Push",
      "category": "official",
      "solvabilityStatus": "verified",
      "defaultTimeLimitMs": 180000,
      "rootSpaceId": "root",
      "spaces": [
        {
          "spaceId": "root",
          "width": 5,
          "height": 5,
          "themeColor": "slate",
          "walls": [
            {"x": 0, "y": 0}, {"x": 1, "y": 0}, {"x": 2, "y": 0}, {"x": 3, "y": 0}, {"x": 4, "y": 0},
            {"x": 0, "y": 4}, {"x": 1, "y": 4}, {"x": 2, "y": 4}, {"x": 3, "y": 4}, {"x": 4, "y": 4},
            {"x": 4, "y": 1}, {"x": 4, "y": 2}, {"x": 4, "y": 3}
          ],
          "goals": [
            {"goalId": "g_player_root", "position": {"x": 1, "y": 2}, "kind": "player", "requiredColor": null, "required": true}
          ],
          "specialTiles": []
        },
        {
          "spaceId": "inner_a",
          "width": 3,
          "height": 3,
          "themeColor": "cyan",
          "walls": [
            {"x": 0, "y": 0}, {"x": 1, "y": 0}, {"x": 2, "y": 0},
            {"x": 0, "y": 2}, {"x": 1, "y": 2}, {"x": 2, "y": 2}
          ],
          "goals": [
            {"goalId": "g_box_inner", "position": {"x": 2, "y": 1}, "kind": "box", "requiredColor": null, "required": true}
          ],
          "specialTiles": []
        }
      ],
      "entities": [
        {"entityId": "player_1", "kind": "player", "spaceId": "root", "position": {"x": 1, "y": 2}},
        {"entityId": "box_1", "kind": "solid_box", "spaceId": "root", "position": {"x": 2, "y": 2}},
        {
          "entityId": "container_1",
          "kind": "container_box",
          "spaceId": "root",
          "position": {"x": 3, "y": 2},
          "instanceId": "inst_inner_a_1",
          "targetSpaceId": "inner_a",
          "color": null
        }
      ]
    }$json$::jsonb,
    180000,
    '[]'::jsonb,
    TIMESTAMPTZ '2026-01-03T09:00:00Z'
  ),
  (
    '66666666-6666-4666-8666-666666666602',
    '55555555-5555-4555-8555-555555555502',
    1,
    3,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555502",
      "levelSchemaVersion": 3,
      "title": "Twin Containers",
      "category": "competitive",
      "solvabilityStatus": "verified",
      "defaultTimeLimitMs": 240000,
      "rootSpaceId": "root",
      "spaces": [
        {
          "spaceId": "root",
          "width": 5,
          "height": 5,
          "themeColor": "slate",
          "walls": [
            {"x": 0, "y": 0}, {"x": 4, "y": 0}, {"x": 0, "y": 4}, {"x": 4, "y": 4}
          ],
          "goals": [
            {"goalId": "g_blue_root", "position": {"x": 3, "y": 3}, "kind": "colored", "requiredColor": "blue", "required": true},
            {"goalId": "g_player_root", "position": {"x": 1, "y": 3}, "kind": "player", "requiredColor": null, "required": true}
          ],
          "specialTiles": []
        },
        {
          "spaceId": "vault_blue",
          "width": 3,
          "height": 3,
          "themeColor": "blue",
          "walls": [
            {"x": 0, "y": 0}, {"x": 1, "y": 0}, {"x": 2, "y": 0},
            {"x": 2, "y": 1},
            {"x": 0, "y": 2}, {"x": 1, "y": 2}, {"x": 2, "y": 2}
          ],
          "goals": [
            {"goalId": "g_box_vault", "position": {"x": 1, "y": 1}, "kind": "box", "requiredColor": null, "required": true}
          ],
          "specialTiles": []
        }
      ],
      "entities": [
        {"entityId": "player_1", "kind": "player", "spaceId": "root", "position": {"x": 1, "y": 1}},
        {"entityId": "cbox_blue", "kind": "colored_box", "spaceId": "root", "position": {"x": 2, "y": 3}, "color": "blue"},
        {
          "entityId": "container_vault",
          "kind": "container_box",
          "spaceId": "root",
          "position": {"x": 3, "y": 1},
          "instanceId": "inst_vault_1",
          "targetSpaceId": "vault_blue",
          "color": "blue"
        },
        {"entityId": "box_inner", "kind": "solid_box", "spaceId": "vault_blue", "position": {"x": 0, "y": 1}}
      ]
    }$json$::jsonb,
    240000,
    '[]'::jsonb,
    TIMESTAMPTZ '2026-01-04T09:00:00Z'
  ),
  (
    '66666666-6666-4666-8666-666666666603',
    '55555555-5555-4555-8555-555555555503',
    1,
    3,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555503",
      "levelSchemaVersion": 3,
      "title": "Friends Sandbox Draft",
      "category": "community",
      "solvabilityStatus": "unverified",
      "defaultTimeLimitMs": 300000,
      "rootSpaceId": "root",
      "spaces": [
        {
          "spaceId": "root",
          "width": 5,
          "height": 5,
          "themeColor": "slate",
          "walls": [{"x": 2, "y": 0}, {"x": 2, "y": 4}],
          "goals": [
            {"goalId": "g_box_1", "position": {"x": 3, "y": 2}, "kind": "box", "requiredColor": null, "required": true},
            {"goalId": "g_player_1", "position": {"x": 2, "y": 2}, "kind": "player", "requiredColor": null, "required": true}
          ],
          "specialTiles": []
        }
      ],
      "entities": [
        {"entityId": "player_1", "kind": "player", "spaceId": "root", "position": {"x": 1, "y": 2}},
        {"entityId": "box_1", "kind": "solid_box", "spaceId": "root", "position": {"x": 2, "y": 2}}
      ]
    }$json$::jsonb,
    300000,
    '[]'::jsonb,
    TIMESTAMPTZ '2026-01-05T09:00:00Z'
  ),
  (
    '66666666-6666-4666-8666-666666666604',
    '55555555-5555-4555-8555-555555555504',
    1,
    3,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555504",
      "levelSchemaVersion": 3,
      "title": "Legacy Vault Puzzle",
      "category": "official",
      "solvabilityStatus": "verified",
      "defaultTimeLimitMs": 180000,
      "rootSpaceId": "root",
      "spaces": [
        {
          "spaceId": "root",
          "width": 5,
          "height": 5,
          "themeColor": "slate",
          "walls": [{"x": 4, "y": 2}],
          "goals": [
            {"goalId": "g_box_legacy", "position": {"x": 3, "y": 2}, "kind": "box", "requiredColor": null, "required": true},
            {"goalId": "g_player_legacy", "position": {"x": 2, "y": 2}, "kind": "player", "requiredColor": null, "required": true}
          ],
          "specialTiles": []
        }
      ],
      "entities": [
        {"entityId": "player_1", "kind": "player", "spaceId": "root", "position": {"x": 1, "y": 2}},
        {"entityId": "box_legacy", "kind": "solid_box", "spaceId": "root", "position": {"x": 2, "y": 2}}
      ]
    }$json$::jsonb,
    180000,
    '[]'::jsonb,
    TIMESTAMPTZ '2026-01-06T09:00:00Z'
  )
ON CONFLICT (id) DO NOTHING;

-- Link published_version_id idempotently after versions exist.
UPDATE public.levels
SET published_version_id = '66666666-6666-4666-8666-666666666601'
WHERE id = '55555555-5555-4555-8555-555555555501' AND published_version_id IS NULL;

UPDATE public.levels
SET published_version_id = '66666666-6666-4666-8666-666666666602'
WHERE id = '55555555-5555-4555-8555-555555555502' AND published_version_id IS NULL;

UPDATE public.levels
SET published_version_id = '66666666-6666-4666-8666-666666666603'
WHERE id = '55555555-5555-4555-8555-555555555503' AND published_version_id IS NULL;

UPDATE public.levels
SET published_version_id = '66666666-6666-4666-8666-666666666604'
WHERE id = '55555555-5555-4555-8555-555555555504' AND published_version_id IS NULL;

-- ----------------------------------------------------------------------------
-- 4. Level Attempts (competitive completed + normal active)
-- ----------------------------------------------------------------------------

INSERT INTO public.level_attempts (
  id,
  user_id,
  level_version_id,
  mode,
  max_undo_count,
  started_at,
  completed_at,
  status
)
VALUES
  (
    '77777777-7777-4777-8777-777777777701',
    '11111111-1111-4111-8111-111111111111',
    '66666666-6666-4666-8666-666666666601',
    'competitive',
    10,
    TIMESTAMPTZ '2026-12-20T12:00:00.000Z',
    TIMESTAMPTZ '2026-12-20T12:00:14.500Z',
    'completed'
  ),
  (
    '77777777-7777-4777-8777-777777777702',
    '22222222-2222-4222-8222-222222222222',
    '66666666-6666-4666-8666-666666666601',
    'competitive',
    10,
    TIMESTAMPTZ '2026-12-20T12:10:00.000Z',
    TIMESTAMPTZ '2026-12-20T12:10:14.500Z',
    'completed'
  ),
  (
    '77777777-7777-4777-8777-777777777703',
    '33333333-3333-4333-8333-333333333333',
    '66666666-6666-4666-8666-666666666601',
    'competitive',
    10,
    TIMESTAMPTZ '2026-12-20T12:20:00.000Z',
    TIMESTAMPTZ '2026-12-20T12:20:19.200Z',
    'completed'
  ),
  (
    '77777777-7777-4777-8777-777777777704',
    '22222222-2222-4222-8222-222222222222',
    '66666666-6666-4666-8666-666666666604',
    'competitive',
    10,
    TIMESTAMPTZ '2026-01-08T15:00:00.000Z',
    TIMESTAMPTZ '2026-01-08T15:00:04.200Z',
    'completed'
  ),
  (
    '77777777-7777-4777-8777-777777777705',
    '11111111-1111-4111-8111-111111111111',
    '66666666-6666-4666-8666-666666666602',
    'normal',
    NULL,
    TIMESTAMPTZ '2026-12-22T09:00:00.000Z',
    NULL,
    'active'
  )
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. Solutions (DB-01 compressed gzip BYTEA, GR-10 shared tie Alice & Bob)
--    Level #1: Alice (6 moves, 14500ms) -> rank 1
--              Bob   (6 moves, 14500ms) -> rank 1 (shared tie, later timestamp)
--              Carol (7 moves, 19200ms) -> rank 3 (RANK() skips 2)
--    Level #4: Bob   (1 move,   4200ms) -> archived level, excluded from MV
-- ----------------------------------------------------------------------------

INSERT INTO public.solutions (
  id,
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
  replay_compressed_bytes,
  created_at,
  updated_at
)
VALUES
  (
    '88888888-8888-4888-8888-888888888801',
    '77777777-7777-4777-8777-777777777701',
    '11111111-1111-4111-8111-111111111111',
    '66666666-6666-4666-8666-666666666601',
    6,
    0,
    14500,
    '3.0.0',
    1,
    '8bf40f8920c9655879a146fc8f8dc0ff63b2a969308c50fefc9a8d92c57c4cb5',
    decode(
      '1f8b0800000000000013bd534d6fd4400cfd2f3e87caf3edc9b5a2800497f271413d783c9e36229bac36d90a54ed7f47d96e813b081f9e64ebd9f33cb69fe0a0fb917fdccc871daf5ff4b00cf304bde960d4471ddf55e8215cecd519fc06f4e23e1b1ab8245c2a9cf3e2c55e9dc16f402feeb3fdcefb280fbae35fefbb0e74ba1f26bd3d8ebafc0a83bbc22b840e7673d5eb796ac33df44f670f7a9079b7d775588747dd28fcfdf354e7ebf938add01b3c75304cc33af0f871e555dff2f2003d94640bb9ca3910b1d198157da18499223126ac2e35e312b5d64c2cce19d11c4b69a9652b05236c55f7c77581feeb13ac3ff69b90dd7c56508783cafa2cfcf6dd9bb79fe0d4fd0fcefbd737ff8c72d7c1b2ea7efb2ddd7a84d8922dad48921232138ba76422abb1868c575f98532c9838a00fd617b6c236061b9a65092e41078d7d8aa4566b431bb016d38c284b54a6d2bc412d4e83674a8ea455cac67babe46bac4c51b6f957214a952c49d4e05d26f23188c1dcc825e392b8260eb3a74c4538e5eab3f1b955db3c9209041d1413bd21166c1a90b98496726657325749d532abb736d946c5bbc28ad916a91263e268d1c7b695a058b26956886374596c664fe2ed26525c242c186271befa9894d9544d8ae29cd1e42afbad91ad616c942d4a8e2150ca6c7c6c428daa606bd115cb39668724019b36c94c355b0949bc9400771dc883cab7fd3c4ce72dbceba00d138fb7ba1cc7753b8f651e1fb542bf1e8eba8d93d7e302fd4bf842fff328fe5ad4a93b6fd4e5f66207c7df97881de87795e3b6669f869d7e58a0373e209e7e0243f6ec7a8c040000',
      'hex'
    ),
    'gzip',
    1164,
    597,
    TIMESTAMPTZ '2026-12-20T12:00:14.500Z',
    TIMESTAMPTZ '2026-12-20T12:00:14.500Z'
  ),
  (
    '88888888-8888-4888-8888-888888888802',
    '77777777-7777-4777-8777-777777777702',
    '22222222-2222-4222-8222-222222222222',
    '66666666-6666-4666-8666-666666666601',
    6,
    0,
    14500,
    '3.0.0',
    1,
    '8bf40f8920c9655879a146fc8f8dc0ff63b2a969308c50fefc9a8d92c57c4cb5',
    decode(
      '1f8b0800000000000013bd534d6fd4400cfd2f3e87caf3edc9b5a2800497f271413d783c9e36229bac36d90a54ed7f47d96e813b081f9e64ebd9f33cb69fe0a0fb917fdccc871daf5ff4b00cf304bde960d4471ddf55e8215cecd519fc06f4e23e1b1ab8245c2a9cf3e2c55e9dc16f402feeb3fdcefb280fbae35fefbb0e74ba1f26bd3d8ebafc0a83bbc22b840e7673d5eb796ac33df44f670f7a9079b7d775588747dd28fcfdf354e7ebf938add01b3c75304cc33af0f871e555dff2f2003d94640bb9ca3910b1d198157da18499223126ac2e35e312b5d64c2cce19d11c4b69a9652b05236c55f7c77581feeb13ac3ff69b90dd7c56508783cafa2cfcf6dd9bb79fe0d4fd0fcefbd737ff8c72d7c1b2ea7efb2ddd7a84d8922dad48921232138ba76422abb1868c575f98532c9838a00fd617b6c236061b9a65092e41078d7d8aa4566b431bb016d38c284b54a6d2bc412d4e83674a8ea455cac67babe46bac4c51b6f957214a952c49d4e05d26f23188c1dcc825e392b8260eb3a74c4538e5eab3f1b955db3c9209041d1413bd21166c1a90b98496726657325749d532abb736d946c5bbc28ad916a91263e268d1c7b695a058b26956886374596c664fe2ed26525c242c186271befa9894d9544d8ae29cd1e42afbad91ad616c942d4a8e2150ca6c7c6c428daa606bd115cb39668724019b36c94c355b0949bc9400771dc883cab7fd3c4ce72dbceba00d138fb7ba1cc7753b8f651e1fb542bf1e8eba8d93d7e302fd4bf842fff328fe5ad4a93b6fd4e5f66207c7df97881de87795e3b6669f869d7e58a0373e209e7e0243f6ec7a8c040000',
      'hex'
    ),
    'gzip',
    1164,
    597,
    TIMESTAMPTZ '2026-12-20T12:10:14.500Z',
    TIMESTAMPTZ '2026-12-20T12:10:14.500Z'
  ),
  (
    '88888888-8888-4888-8888-888888888803',
    '77777777-7777-4777-8777-777777777703',
    '33333333-3333-4333-8333-333333333333',
    '66666666-6666-4666-8666-666666666601',
    7,
    1,
    19200,
    '3.0.0',
    1,
    'f5015cfe4cf44768abad11bdc42909b2d86b82a5fc6fe961b172a2ebd549b3e6',
    decode(
      '1f8b0800000000000013bd534d8b1c470cfd2f3ab78daa4af5d55713c78604c2fae362f6209554de2633ddc34ccf62b3ec7f373d3bbbf621b784e8f040e249f528de7b80a31d76fcfded72dcf3fad98ea76999617403ececde76ef154688d77a7501daa03cb74f850eae0bd70b97bd74ad5717a00dca73fb543ff73eb43bdbf3cbfb61009bbf4eb3dd9c77767a1943788daf1106d82f6a6f96b94f5f617cb87430425bf6075ba775bab78dc2df3ecdbabc59cef30aa3c3c701a6795a27de7d5879b5777cba8311247b2941b9c652d859aa862425632da93066d490bb0bb9f4de5d92105cb39a447aeed537c104dbd5c3793dc1f8e501d6ef874dc87eb928d0e9686d7d12fee92f781c5e08e759975ffb7f58b879fffbbb8fff13e78fdfdefe6794db014eab1db6efb5ed534059b39150f405ad70f035678d813926f6d59ab62815c5a1766cc1730d94a91647160b969e618064ea726ed4cdd78c0eab884a2e395425ef5d95d4d061702ee69ea4896c73a7315069d5b2c000be48a15e14b164b32a5ca3d5de7b13c690a5b02f7cb95e25b99882b596ad21719748140906e0a81ed56a88dd524e116b9286642524af2442883d99666c8c9c6ae5d43d9aba9425f76e9bd5b1c49635e52c4a5a3b27d296090d23994b8e447d46eb1c8d826fc13a59ac288dbca752638001724a35f99c8a37ed99a56b106c45893d7655e7d4aa73a411459baf5dc8792b123a71281636153da28bad1bb54e94536161754eb491af58c56b49523cc7de52b79a9cb8ecd99b68a42ac112dc0ed0eeacfd7d58a6f9e2fcdb01fa34f3eec64ee7ddba45f2b4ecee4d615c8f67db1cc1ebf904e3f3f84aff3588ff5ad4e37031e535ef79b884ec39fd03d8376be7cda91fa7bdfd7982d1558ff8f803eb37d50000050000',
      'hex'
    ),
    'gzip',
    1280,
    652,
    TIMESTAMPTZ '2026-12-20T12:20:19.200Z',
    TIMESTAMPTZ '2026-12-20T12:20:19.200Z'
  ),
  (
    '88888888-8888-4888-8888-888888888804',
    '77777777-7777-4777-8777-777777777704',
    '22222222-2222-4222-8222-222222222222',
    '66666666-6666-4666-8666-666666666604',
    1,
    0,
    4200,
    '3.0.0',
    1,
    '2a2d8ac7a2601080967cbb91bf208d06e573fdc66b7228f339a37d4ccec53959',
    decode(
      '1f8b0800000000000013a551c16ee32010fd9739d30a8c01e36ba5ddf6d04bdaddcb2a070243836a836570d42acabfaf709c76effb0e4f9ad1bc99c7e30c334e83f9fc91e6d194df38e79022f48cc080271c9e1cf42036dcadd456ea6ee515b4854db06d587572c3dd4a6da5ee565ef1ad7bb1471ccdd77d4e00e35b88b85b06cc5f6de0f7f49e028131397c48d18737e8cf6b053dd8344e58420927ac23e6e35774e9212db140cfe8854088a10433bc1453f0d1e4637d9bf2dcd14e68d6a0e0423a653c6ac5196b95e898d71c99b4c2724d5b2fb941c918b5dea3a0da799450b74e4bc9d0ff3943f99caa9131ad0e5c98d196abf1ddd3cfc757b8ec09e482533d8e55028d695c67ac328da48c76544b650f07cd0ebea19da31285e2de59290faa693acfb9365cb9d65ab4826ba1614fc01ed1be4f29c4d5c59e800fd10c3bcccb506a3c390d2774d09779c17adf9425437f6b6fe3ff86f2dfa62e64cde0963d81e5fb272801fc40bbd4605ec388cf19fab6a1f4f217f2772fa78b020000',
      'hex'
    ),
    'gzip',
    651,
    382,
    TIMESTAMPTZ '2026-01-08T15:00:04.200Z',
    TIMESTAMPTZ '2026-01-08T15:00:04.200Z'
  )
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. Daily Challenges (1 curated verified competitive level)
-- ----------------------------------------------------------------------------

INSERT INTO public.daily_challenges (
  id,
  challenge_date,
  level_version_id,
  selection_source,
  selected_by,
  created_at
)
VALUES (
  '99999999-9999-4999-8999-999999999901',
  DATE '2026-12-23',
  '66666666-6666-4666-8666-666666666601',
  'curated',
  '11111111-1111-4111-8111-111111111111',
  TIMESTAMPTZ '2026-12-22T23:00:00Z'
)
ON CONFLICT (challenge_date) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 7. Private Challenge & Participants (Alice & Bob; Carol excluded)
-- ----------------------------------------------------------------------------

INSERT INTO public.private_challenges (
  id,
  creator_id,
  level_version_id,
  invite_code,
  expires_at,
  created_at
)
VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  '11111111-1111-4111-8111-111111111111',
  '66666666-6666-4666-8666-666666666601',
  'PBOX-SEED01',
  TIMESTAMPTZ '2027-12-31T23:59:59Z',
  TIMESTAMPTZ '2026-12-20T11:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.private_challenge_participants (
  id,
  challenge_id,
  user_id,
  solution_id,
  joined_at
)
VALUES
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaab01',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
    '11111111-1111-4111-8111-111111111111',
    '88888888-8888-4888-8888-888888888801',
    TIMESTAMPTZ '2026-12-20T11:00:00Z'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaab02',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
    '22222222-2222-4222-8222-222222222222',
    '88888888-8888-4888-8888-888888888802',
    TIMESTAMPTZ '2026-12-20T11:05:00Z'
  )
ON CONFLICT (challenge_id, user_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 8. Multiplayer Matches (1 finished + 1 expired aborted > 30 days, DB-06)
-- ----------------------------------------------------------------------------

INSERT INTO public.multiplayer_matches (
  id,
  room_id,
  level_version_id,
  mode,
  max_players,
  max_undo_count,
  time_limit_ms,
  allow_progress_tiebreak,
  status,
  is_private,
  started_at,
  ended_at,
  retain_until,
  created_at,
  updated_at
)
VALUES
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
    'room_seed_finished_01',
    '66666666-6666-4666-8666-666666666601',
    'competitive_moves',
    4,
    10,
    180000,
    true,
    'finished',
    false,
    TIMESTAMPTZ '2026-12-20T18:00:00Z',
    TIMESTAMPTZ '2026-12-20T18:01:30Z',
    NULL,
    TIMESTAMPTZ '2026-12-20T17:59:00Z',
    TIMESTAMPTZ '2026-12-20T18:01:30Z'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02',
    'room_seed_aborted_expired_01',
    '66666666-6666-4666-8666-666666666602',
    'first_to_solve',
    2,
    10,
    240000,
    false,
    'aborted',
    false,
    TIMESTAMPTZ '2025-01-10T10:00:00Z',
    TIMESTAMPTZ '2025-01-10T10:05:00Z',
    NULL,
    TIMESTAMPTZ '2025-01-10T09:59:00Z',
    TIMESTAMPTZ '2025-01-10T10:05:00Z'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.multiplayer_match_participants (
  id,
  match_id,
  user_id,
  rank,
  move_count,
  undo_count,
  duration_ms,
  progress_bps,
  solved,
  outcome,
  created_at
)
VALUES
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbc01',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
    '11111111-1111-4111-8111-111111111111',
    1,
    6,
    0,
    14500,
    10000,
    true,
    'tie',
    TIMESTAMPTZ '2026-12-20T18:00:00Z'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbc02',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
    '22222222-2222-4222-8222-222222222222',
    1,
    6,
    0,
    14500,
    10000,
    true,
    'tie',
    TIMESTAMPTZ '2026-12-20T18:00:00Z'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbc03',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02',
    '11111111-1111-4111-8111-111111111111',
    NULL,
    3,
    0,
    NULL,
    2500,
    false,
    'aborted',
    TIMESTAMPTZ '2025-01-10T10:00:00Z'
  )
ON CONFLICT (match_id, user_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 9. Populate Global Leaderboard Materialized View (DB-04)
-- ----------------------------------------------------------------------------

REFRESH MATERIALIZED VIEW public.mv_global_leaderboard;
