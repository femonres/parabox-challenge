-- ============================================================================
-- Seed:    supabase/seed.sql
-- Project: Parabox Challenge (Local development & deterministic testing only)
-- Notes:   100% idempotent, fixed fictional UUIDs, zero real credentials/PII.
--          All seeded LevelDefinition JSONB documents (levelSchemaVersion: 2)
--          pass LevelDefinitionSchema + validateLevel(), and all seeded replays
--          (engineRulesVersion: '2.0.0') are genuine gzip-compressed outputs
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
    2,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555501",
      "levelSchemaVersion": 2,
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
    2,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555502",
      "levelSchemaVersion": 2,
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
    2,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555503",
      "levelSchemaVersion": 2,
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
    2,
    $json${
      "levelId": "55555555-5555-4555-8555-555555555504",
      "levelSchemaVersion": 2,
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
    '2.0.0',
    1,
    '4f1943051a5c64a15287c02b391a534824015d6feaa05c61d74a309c6c4777f0',
    decode(
      '1f8b0800000000000013bd534d6fd4400cfd2f3e87ca9e19cf47ae8802125ccac705f5e08c3d346237596db215a8ea7f47d96e813b081f2cd97af63c8f9f1fe068879dfcb89e8f7b593fdb7119e7097aea6067f7b67babd0035fecc5d985cde5e7f0c990e05270e970ae8b177b71766173f9397cb2df751fea9dede5d7fbae039bbe8e93dd9c76b6fc4a83bbc22b840ef6b3dacb796ae357e81fce11f450e7fdc1d6711def6d83c8f74f93ce2fe7d3b4424ff8d8c1388deb28bb0fabacf646963be82171522e5abd12d758b2279492b18a702bd83470cccdbb589d271fa40c521d7161f4ce672909b6ae87d3ba40ffe501d61f878dc87e3e33d0f168757d227ef3f6f59b8ff0d8fd0fccbb57d7ff0c72dbc1b2da61fb2ddb66849a98bdc690587db166ea3414648748459090545b44d7b458c422a8313bf231604b01256d0b47f1de3b97868c41873050ab2a036aaa0326d6944b41546cd1a5ac924b76434d94b24721e7ea001d84125984ab2b3e1a33596eceb1a17164ef5d55df32c65c7c901a9b4b56a9127323f32459dbc682d8e7c82168d52115520eeab4faeccc4b73d1051d1073dac4c0c1f91282548cd90b3509294207a5c990bd844c2695843907175369542835978da311c6421689d538b3f92170226989b149dd066954824726e11a8310bb9c2abac11712f621bb80c41a9b8920d7489a82782c35d690526a08b71dd43babdf0ef3389d5578db411b27d9ddd872daaddb792cf3eede14faf578b26d9db29e16e89fd317f89f47f1d7a41ebbb3a22eb7173b38fdbe44ecc0be5b3d6d32fb38eeedfd023d05467cfc09ba1f352c8c040000',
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
    '2.0.0',
    1,
    '4f1943051a5c64a15287c02b391a534824015d6feaa05c61d74a309c6c4777f0',
    decode(
      '1f8b0800000000000013bd534d6fd4400cfd2f3e87ca9e19cf47ae8802125ccac705f5e08c3d346237596db215a8ea7f47d96e813b081f2cd97af63c8f9f1fe068879dfcb89e8f7b593fdb7119e7097aea6067f7b67babd0035fecc5d985cde5e7f0c990e05270e970ae8b177b71766173f9397cb2df751fea9dede5d7fbae039bbe8e93dd9c76b6fc4a83bbc22b840ef6b3dacb796ae357e81fce11f450e7fdc1d6711def6d83c8f74f93ce2fe7d3b4424ff8d8c1388deb28bb0fabacf646963be82171522e5abd12d758b2279492b18a702bd83470cccdbb589d271fa40c521d7161f4ce672909b6ae87d3ba40ffe501d61f878dc87e3e33d0f168757d227ef3f6f59b8ff0d8fd0fccbb57d7ff0c72dbc1b2da61fb2ddb66849a98bdc690587db166ea3414648748459090545b44d7b458c422a8313bf231604b01256d0b47f1de3b97868c41873050ab2a036aaa0326d6944b41546cd1a5ac924b76434d94b24721e7ea001d84125984ab2b3e1a33596eceb1a17164ef5d55df32c65c7c901a9b4b56a9127323f32459dbc682d8e7c82168d52115520eeab4faeccc4b73d1051d1073dac4c0c1f91282548cd90b3509294207a5c990bd844c2695843907175369542835978da311c6421689d538b3f92170226989b149dd066954824726e11a8310bb9c2abac11712f621bb80c41a9b8920d7489a82782c35d690526a08b71dd43babdf0ef3389d5578db411b27d9ddd872daaddb792cf3eede14faf578b26d9db29e16e89fd317f89f47f1d7a41ebbb3a22eb7173b38fdbe44ecc0be5b3d6d32fb38eeedfd023d05467cfc09ba1f352c8c040000',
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
    '2.0.0',
    1,
    '6da9d6c49864052d1ab769b9157f9e49952b9fad882ff09ce3b5682feb2a6c57',
    decode(
      '1f8b0800000000000013bd534d8b1c470cfd2f756e1b4955aa8fbe9a38362410d61f17b3075595e46d32d33dccf42c36cbfe77d3b3b36b1f724b880e0f249eaa1ee2bd0777d4c34ebebf5d8e7b593febf1342db31b71703bbdd7ddfbee46c7d77a7581b0417e6e9f0ad05d17ae2f5cf6e2b55e5d206c909fdba7fab9f7a1dde95e5efea7c1e9fc759af5e6bcd3d3cbd8d16b780d6e70fba5eb9b65b6e9ab1b1f2e9d1b5d5bf6075da775bad78d22df3ecd7d79b39ce7d58d088f839be6699d64f7619555dfc9e9ce8d2e71ea5c7af31db9c5923d82940c4d84ad80f5c0319ba7d8c8a30f52aa34422e0c9e7c9692dcf6eae1bc9edcf8e5c1addf0f9b90fd7251d0a7a3b6f549f8a7bfdce3f04238cf7df9b5ff87859bf7bfbffbf83f71fef8eded7f46b91ddc69d5c3765edd8ee2ba70aa594d1823504c4d324a664998ad240c9233f4022912a68c14ba4ad18c66d562d0c66e70da02990f481d2bb4d0ac1694a224952210200408906b625f104bb266caa995d25ac8b9ca66180a5c7a250b99bab6125348190a63c6a0d6984b2746924e2d22b70aca1e3a5a35b28acade0d4ebc89a6c605227760338d4c857230ec1cc532f4da7d4ab90140d712112a11182636158d6e70959b0f1215221436026989a83115518a395016ecd40207d69c8362ab4c81cdabf6da63df5460344bc53cf65e082c48f5dc906a6ddeab4f50913143cf3513b26f8c2942828ec17ccaa4e60617bb941e5b28390660ea2835c5520b72b2a2a114a65a4c7ace6406a5a9af1c33995692d838b9dbc1b53b6d7f1f9669be38ff767036cdb2bbd1d379b76e913c2dbb7bed6e5c8f67dd1c21ebf9e4c6e7f195fe6b10ffb5a8c7e162ca6bded37009d973fa07a7dfb49d37a77e9cf6fae7c98d5808e0f1072b383bc900050000',
      'hex'
    ),
    'gzip',
    1280,
    654,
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
    '2.0.0',
    1,
    '89fae86fea86f7229fba37f24015b821d724ee346ae78bbd2b483f02451d8036',
    decode(
      '1f8b0800000000000013a551bb6ee33010fc97ad9980e24b94da00774991c67934810b3e963111491424ca4860f8df03ca7272fd4d31c02e767607b3279870ecccd79f34f526bfe234c734405b11e8f088dd838716e4869b9544217d2d2fa00236c1b661d5a90d372b8942fa5a5ef0ab7b7207eccdcf7d460087f738e06ee970fe6903bba5b71408f4c9e35d1a427c87f6b456d0824bfd8839e678c432623e5f069feed23264682b7a26108798a3e99eb2c9786fe643d130941cb5a8aa5a4adaa0d15eda8a72c735a2b4dc36d6f8e04c2395a0ca33a7b870568a100c6d980a50b68e4b9ea17d3b41fe1a8b913ead0e7c9cd0e58bf1ddc3dffb6738ef09cc19c7721c8b0474130c6a15d068156ac69a600daf0313b49256b3cad74c2072a10cd6da5acfacd03c502664e535e50af604dc01ddc798e2b0bad813087130dd0ee7a5cb259e397547f4d0e669c172dfe46586f6dadec6ff0de5bf4d9dc99ac1357b02cbef272801fc44b794609e638f8f33b482517afe06ccff459d8b020000',
      'hex'
    ),
    'gzip',
    651,
    381,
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
