-- ============================================================================
-- Seed:    supabase/seed.sql
-- Project: Parabox Challenge (Local development & deterministic testing only)
-- Notes:   100% idempotent, fixed fictional UUIDs, zero real credentials/PII.
--          All seeded LevelDefinition JSONB documents pass LevelDefinitionSchema
--          + validateLevel(), and all seeded replays are genuine gzip-compressed
--          outputs verified by @parabox/game-engine verifyReplay().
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
    1,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555501",
      "levelSchemaVersion": 1,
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
          "openings": {"UP": false, "DOWN": false, "LEFT": true, "RIGHT": false},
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
    1,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555502",
      "levelSchemaVersion": 1,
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
          "walls": [
            {"x": 0, "y": 0}, {"x": 4, "y": 0}, {"x": 0, "y": 4}, {"x": 4, "y": 4}
          ],
          "goals": [
            {"goalId": "g_blue_root", "position": {"x": 3, "y": 3}, "kind": "colored", "requiredColor": "blue", "required": true}
          ],
          "specialTiles": []
        },
        {
          "spaceId": "vault_blue",
          "width": 3,
          "height": 3,
          "walls": [],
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
          "openings": {"UP": false, "DOWN": false, "LEFT": true, "RIGHT": false},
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
    1,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555503",
      "levelSchemaVersion": 1,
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
          "walls": [{"x": 2, "y": 0}, {"x": 2, "y": 4}],
          "goals": [
            {"goalId": "g_box_1", "position": {"x": 3, "y": 2}, "kind": "box", "requiredColor": null, "required": true}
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
    1,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555504",
      "levelSchemaVersion": 1,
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
          "walls": [{"x": 4, "y": 2}],
          "goals": [
            {"goalId": "g_box_legacy", "position": {"x": 3, "y": 2}, "kind": "box", "requiredColor": null, "required": true}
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
    '1.0.0',
    1,
    'f98036794a4dd951cbbe60b7efd1b26ffd173ff6351661d24cd465313962a6ee',
    decode(
      '1f8b0800000000000203bd53cb8e1c370cfc179edb869e94d457238e0d2497b5934bb007f1e56d64a67b30ddb3b0b1d87f0f7a7636f63d4678288044912a49ac2738ebe9d0bfbd5fcec7befda9e7755a6618fd00077dd4c3478111f22dde5c21ed505fd397701e6e0db709d73ebcc59b2ba41dea6bfa12dffb3ef1831efb8fe7ebfc659af5ee72d0f5df32f8b7eead83018e8be8bb65b6e90b8c4fd70c46e0e578d26ddaa647dd29fdeb1fb32cef96cbbcc1e8ddf300d33c6d533f7cdafaa61ffafa00232497b8f91a957a76551b26df284a699d394b90444cd590b3ba409a4ae962ce5bad4e4bed2cb04f3d5db615c6bf9e60fb76da851c97ab0299cecadb8bf0bb8fbf7ef80ccfc3ffc1f9ed97f73f8d723fc0bae9697f2dddef08885682f729444d121a55d368ae2223b9cc989a318650b26a92884e842a79ee39d4e048146180a855583c21868831b115abdeb81161a288e8538f81824aeacea1d38c351609bea0b5de9961008d454942660d969d48a91eb3af3d1ac55242ccbef552d5bc3772bd4763ec05636f4ead4adf5550a899587b69185835b592a868ac595c6bdea7e6aa1ab71452266f09ad869ed1d8301027dc5538e6a668e202b7e658501b5121a59cad2826875e8a612d31664b584bf52db58044e8d1058301ac5517b1b4d49348cb9e89141d1535f114d04c7c896618b347f412124bc21c7d6c183aaac2fd00fca0fcf76999e6eb16de0f60d3dc0f77ba5e0edb6e8f75393caac0b89d2fba7f67df2e2b8cafe51bfd4753fc6751cfc375a36edec3012edf9de806d0afca977dcd3e4f47fd7d85d1a7ecdcf33f01493f328c040000',
      'hex'
    ),
    'gzip',
    1164,
    598,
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
    '1.0.0',
    1,
    'f98036794a4dd951cbbe60b7efd1b26ffd173ff6351661d24cd465313962a6ee',
    decode(
      '1f8b0800000000000203bd53cb8e1c370cfc179edb869e94d457238e0d2497b5934bb007f1e56d64a67b30ddb3b0b1d87f0f7a7636f63d4678288044912a49ac2738ebe9d0bfbd5fcec7befda9e7755a6618fd00077dd4c3478111f22dde5c21ed505fd397701e6e0db709d73ebcc59b2ba41dea6bfa12dffb3ef1831efb8fe7ebfc659af5ee72d0f5df32f8b7eead83018e8be8bb65b6e90b8c4fd70c46e0e578d26ddaa647dd29fdeb1fb32cef96cbbcc1e8ddf300d33c6d533f7cdafaa61ffafa00232497b8f91a957a76551b26df284a699d394b90444cd590b3ba409a4ae962ce5bad4e4bed2cb04f3d5db615c6bf9e60fb76da851c97ab0299cecadb8bf0bb8fbf7ef80ccfc3ffc1f9ed97f73f8d723fc0bae9697f2dddef08885682f729444d121a55d368ae2223b9cc989a318650b26a92884e842a79ee39d4e048146180a855583c21868831b115abdeb81161a288e8538f81824aeacea1d38c351609bea0b5de9961008d454942660d969d48a91eb3af3d1ac55242ccbef552d5bc3772bd4763ec05636f4ead4adf5550a899587b69185835b592a868ac595c6bdea7e6aa1ab71452266f09ad869ed1d8301027dc5538e6a668e202b7e658501b5121a59cad2826875e8a612d31664b584bf52db58044e8d1058301ac5517b1b4d49348cb9e89141d1535f114d04c7c896618b347f412124bc21c7d6c183aaac2fd00fca0fcf76999e6eb16de0f60d3dc0f77ba5e0edb6e8f75393caac0b89d2fba7f67df2e2b8cafe51bfd4753fc6751cfc375a36edec3012edf9de806d0afca977dcd3e4f47fd7d85d1a7ecdcf33f01493f328c040000',
      'hex'
    ),
    'gzip',
    1164,
    598,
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
    '1.0.0',
    1,
    'e3ea8176f4a8faee813250796fd0d152fde4a79c129890e5d0c2312b8a95141a',
    decode(
      '1f8b0800000000000203bd534d8b1c470cfd2f3ab74d7da84aaabe9a38362410d6762e660f5592cadb64a67b98e9596c96fdefa16767ed3df8e6101d1e483c490fa1f700473beceab7b7cb715fd7bfed789a9619463fc0ceee6df75e6184748d5717c00df8397d0ae7e1da709d70e9cbd7787501dc809fd3a7f8d1f741ee6c5f5feeb7f9cb34dbcd7967a7ef65f0afdd6b0703ec17b537cbdca72f303e5c32184196fdc1d6699dee6da3d4af9f665dde2ce77985d1bbc701a6795aa7bafbb0d6d5ded5d31d8c800ea5788ed66a726c25a32f2d2a952a9234283669dcb32473a1191255edce776667c45514b6a987f37a82f1f303acdf0e9b90fd7251a0d3d1647d12fee92f781cbe13ceb32e2ff39f34dcbcfffdddc7ff89f3c76f6fff33caed00a7d50edb796d3b0af8ed6e9c3a35438cbe91674b997acb810a898bc41955843996ae168cb03b140a2e69431f6100c9dc422ca59894a0b1516655562ea5b89e3cb596ad45a1aee85d2c3e213b8ec571442cdc08062822bd24f18296c9e7180b45448d3d4b68548bbaa8415812532c5c916a17d342da5d4c81130ce0eb657777b145134a443996aa186b705d51bb49ead48d506388de922bd24d2d3b09adb3c0003d07ac1a7b736c9abcc764de2c470ec1b1a3162a32d6e27b8e25ab671361d71a276d21070d308051abb9612244a28c214b47145f89ab26ef585d561fc83bb19c4b2b28cce2583dfad8a86d86b368953de58e957b35631f4372547257a73e85ae86958af850b8384bea24441f1ad7923cfa0ab703c89dc93f87659a2f9f7f3b409fe6babbb1d379b76e963c2dbb7b5318d7e3d9b68fa8ebf904e373f94a7f69c45f16f5385c9ef2ea771a2e267b76ff00f6d5e4bc7deac7696f7f9e60f42538f7f82f05c7d43600050000',
      'hex'
    ),
    'gzip',
    1280,
    651,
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
    '1.0.0',
    1,
    'd216141bc5625e32acc7443df128e4c0fa3110b54f489efe5c7b1af4360d9d91',
    decode(
      '1f8b0800000000000203a5513d6fec2010fc2f5b93080cb6316da4f79222cde5a389aec0b0e4506cb00c3e253add7f8ff0f95ed2bf2946dad5ceee68f604334e83fefa13e751e7579c938f01142330e01187070b0aea0d372b8942f25a5e40056c826dc3aa6b36dcac240ac96b79c18feec91c70d4bfef6378f70177cb80e95f1bd82dbda540608c16ef6270fe1dd469ad408189e384d9677fc432a23f5f828d7771091914a367023ef8ecf5f09475c67b9d0ea0a033ae6951c84ad2be478a8c73cab97595e88d34cef1baa35dcfdaca58d64bd722a786369dc4a6754d2b1894add39213a8b713e4afa91819e3eac0fa194dbe18df3dfcbd7f86f39e40ca3895e35824602bd630c17a5337558dbcd2c6b44270eb58255118ea34678cf6b5704276e8b0366dcfb413bca1b6b31d833d017340f331451f56177b02ce073dec302d432ef1a4381cd182caf382e5bece4b02756d6fe3bf43f96f5367b26670cd9ec0f2f3094a003fd12c2598673fe26302252a4acfdf5cdad1e38b020000',
      'hex'
    ),
    'gzip',
    651,
    380,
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
