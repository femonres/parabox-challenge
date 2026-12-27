import type { LevelDefinition } from '@parabox/shared';
import type { VerifiedLevelRecord } from './types.js';

/**
 * Fixed fictional seed UUIDs aligned 1:1 with `supabase/seed.sql`
 * and `apps/api/src/seedFixtures.ts` (v3.0.0).
 */
export const MULTIPLAYER_SEED_IDS = {
  aliceId: '11111111-1111-4111-8111-111111111111',
  bobId: '22222222-2222-4222-8222-222222222222',
  carolId: '33333333-3333-4333-8333-333333333333',
  level1Id: '55555555-5555-4555-8555-555555555501',
  level2Id: '55555555-5555-4555-8555-555555555502',
  level3Id: '55555555-5555-4555-8555-555555555503',
  level4ArchivedId: '55555555-5555-4555-8555-555555555504',
  version1Id: '66666666-6666-4666-8666-666666666601',
  version2Id: '66666666-6666-4666-8666-666666666602',
  version3Id: '66666666-6666-4666-8666-666666666603',
  version4ArchivedId: '66666666-6666-4666-8666-666666666604',
} as const;

export interface SeedLevelEntry extends VerifiedLevelRecord {
  readonly solvabilityStatus: 'unverified' | 'author_tested' | 'verified';
  readonly archivedAt: string | null;
}

export interface MultiplayerSeedData {
  readonly profiles: ReadonlyArray<{ readonly id: string; readonly username: string }>;
  readonly levels: ReadonlyArray<SeedLevelEntry>;
}

/**
 * Creates deterministic seed data matching `supabase/seed.sql` and
 * `apps/api/src/seedFixtures.ts` identically:
 * - version1Id ("Intro Recursive Push"): verified, active
 * - version2Id ("Twin Containers"): verified, active
 * - version3Id ("Friends Sandbox Draft"): unverified, active (excluded from verified pool)
 * - version4ArchivedId ("Legacy Vault Puzzle"): verified, archived (excluded from verified pool)
 */
export function createMultiplayerSeedData(): MultiplayerSeedData {
  const level1Def: LevelDefinition = {
    levelId: MULTIPLAYER_SEED_IDS.level1Id,
    levelSchemaVersion: 3,
    title: 'Intro Recursive Push',
    category: 'official',
    solvabilityStatus: 'verified',
    defaultTimeLimitMs: 180_000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [
          { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 },
          { x: 0, y: 4 }, { x: 1, y: 4 }, { x: 2, y: 4 }, { x: 3, y: 4 }, { x: 4, y: 4 },
          { x: 4, y: 1 }, { x: 4, y: 2 }, { x: 4, y: 3 },
        ],
        goals: [
          { goalId: 'g_player_root', position: { x: 1, y: 2 }, kind: 'player', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
      {
        spaceId: 'inner_a',
        width: 3,
        height: 3,
        themeColor: 'cyan',
        walls: [
          { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 },
          { x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 },
        ],
        goals: [
          { goalId: 'g_box_inner', position: { x: 2, y: 1 }, kind: 'box', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
    ],
    entities: [
      { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
      { entityId: 'box_1', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
      {
        entityId: 'container_1',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 3, y: 2 },
        instanceId: 'inst_inner_a_1',
        targetSpaceId: 'inner_a',
        color: null,
      },
    ],
  };

  const level2Def: LevelDefinition = {
    levelId: MULTIPLAYER_SEED_IDS.level2Id,
    levelSchemaVersion: 3,
    title: 'Twin Containers',
    category: 'competitive',
    solvabilityStatus: 'verified',
    defaultTimeLimitMs: 240_000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [
          { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 4 }, { x: 4, y: 4 },
        ],
        goals: [
          { goalId: 'g_blue_root', position: { x: 3, y: 3 }, kind: 'colored', requiredColor: 'blue', required: true },
          { goalId: 'g_player_root', position: { x: 1, y: 3 }, kind: 'player', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
      {
        spaceId: 'vault_blue',
        width: 3,
        height: 3,
        themeColor: 'blue',
        walls: [
          { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 },
          { x: 2, y: 1 },
          { x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 },
        ],
        goals: [
          { goalId: 'g_box_vault', position: { x: 1, y: 1 }, kind: 'box', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
    ],
    entities: [
      { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
      { entityId: 'cbox_blue', kind: 'colored_box', spaceId: 'root', position: { x: 2, y: 3 }, color: 'blue' },
      {
        entityId: 'container_vault',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 3, y: 1 },
        instanceId: 'inst_vault_1',
        targetSpaceId: 'vault_blue',
        color: 'blue',
      },
      { entityId: 'box_inner', kind: 'solid_box', spaceId: 'vault_blue', position: { x: 0, y: 1 } },
    ],
  };

  const level3Def: LevelDefinition = {
    levelId: MULTIPLAYER_SEED_IDS.level3Id,
    levelSchemaVersion: 3,
    title: 'Friends Sandbox Draft',
    category: 'community',
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs: 300_000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [{ x: 2, y: 0 }, { x: 2, y: 4 }],
        goals: [
          { goalId: 'g_box_1', position: { x: 3, y: 2 }, kind: 'box', requiredColor: null, required: true },
          { goalId: 'g_player_1', position: { x: 2, y: 2 }, kind: 'player', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
    ],
    entities: [
      { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
      { entityId: 'box_1', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
    ],
  };

  const level4Def: LevelDefinition = {
    levelId: MULTIPLAYER_SEED_IDS.level4ArchivedId,
    levelSchemaVersion: 3,
    title: 'Legacy Vault Puzzle',
    category: 'official',
    solvabilityStatus: 'verified',
    defaultTimeLimitMs: 180_000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [{ x: 4, y: 2 }],
        goals: [
          { goalId: 'g_box_legacy', position: { x: 3, y: 2 }, kind: 'box', requiredColor: null, required: true },
          { goalId: 'g_player_legacy', position: { x: 2, y: 2 }, kind: 'player', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
    ],
    entities: [
      { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
      { entityId: 'box_legacy', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
    ],
  };

  return {
    profiles: [
      { id: MULTIPLAYER_SEED_IDS.aliceId, username: 'Alice_Parabox' },
      { id: MULTIPLAYER_SEED_IDS.bobId, username: 'Bob_Recursive' },
      { id: MULTIPLAYER_SEED_IDS.carolId, username: 'Carol_Solver' },
    ],
    levels: [
      {
        levelVersionId: MULTIPLAYER_SEED_IDS.version1Id,
        levelId: MULTIPLAYER_SEED_IDS.level1Id,
        title: 'Intro Recursive Push',
        defaultTimeLimitMs: 180_000,
        definition: level1Def,
        solvabilityStatus: 'verified',
        archivedAt: null,
      },
      {
        levelVersionId: MULTIPLAYER_SEED_IDS.version2Id,
        levelId: MULTIPLAYER_SEED_IDS.level2Id,
        title: 'Twin Containers',
        defaultTimeLimitMs: 240_000,
        definition: level2Def,
        solvabilityStatus: 'verified',
        archivedAt: null,
      },
      {
        levelVersionId: MULTIPLAYER_SEED_IDS.version3Id,
        levelId: MULTIPLAYER_SEED_IDS.level3Id,
        title: 'Friends Sandbox Draft',
        defaultTimeLimitMs: 300_000,
        definition: level3Def,
        solvabilityStatus: 'unverified',
        archivedAt: null,
      },
      {
        levelVersionId: MULTIPLAYER_SEED_IDS.version4ArchivedId,
        levelId: MULTIPLAYER_SEED_IDS.level4ArchivedId,
        title: 'Legacy Vault Puzzle',
        defaultTimeLimitMs: 180_000,
        definition: level4Def,
        solvabilityStatus: 'verified',
        archivedAt: '2026-01-10T10:00:00.000Z',
      },
    ],
  };
}
