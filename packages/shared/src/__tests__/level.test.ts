import { describe, expect, it } from 'vitest';
import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  DEFAULT_ENGINE_LIMITS,
  ENGINE_RULES_VERSION,
  EngineLimitsSchema,
  EngineModeConfigSchema,
  EntityDefinitionSchema,
  GoalDefinitionSchema,
  LevelDefinitionSchema,
  LevelValidationResultSchema,
  ProceduralDifficultySchema,
} from '../index.js';

describe('@parabox/shared — level schemas', () => {
  it('exposes Phase 4.6 v3.0.0 schema and engine constants', () => {
    expect(CURRENT_LEVEL_SCHEMA_VERSION).toBe(3);
    expect(ENGINE_RULES_VERSION).toBe('3.0.0');
    expect(ProceduralDifficultySchema.options).toEqual([
      'intro',
      'standard',
      'advanced',
      'paradox',
    ]);
  });

  it('validates DEFAULT_ENGINE_LIMITS against EngineLimitsSchema', () => {
    const parsed = EngineLimitsSchema.parse(DEFAULT_ENGINE_LIMITS);
    expect(parsed.maxGridWidth).toBe(32);
    expect(parsed.maxSpaces).toBe(64);
    expect(parsed.maxContainmentDepth).toBe(16);
    expect(parsed.maxEntitiesPerSpace).toBe(256);
    expect(parsed.maxReferencesPerSpace).toBeNull();
    expect(parsed.maxResolutionStepsPerMove).toBe(1024);
  });

  it('enforces GoalDefinitionSchema requiredColor coherence', () => {
    expect(
      GoalDefinitionSchema.safeParse({
        goalId: 'g-red',
        position: { x: 1, y: 1 },
        kind: 'colored',
        requiredColor: 'red',
        required: true,
      }).success,
    ).toBe(true);

    expect(
      GoalDefinitionSchema.safeParse({
        goalId: 'g-colored-missing',
        position: { x: 1, y: 1 },
        kind: 'colored',
        requiredColor: null,
        required: true,
      }).success,
    ).toBe(false);

    expect(
      GoalDefinitionSchema.safeParse({
        goalId: 'g-box-with-color',
        position: { x: 1, y: 1 },
        kind: 'box',
        requiredColor: 'blue',
        required: true,
      }).success,
    ).toBe(false);
  });

  it('supports all 8 mobile entity kinds including swap_box, infinity_box, epsilon_box, flipH/flipV and initialContainmentStack', () => {
    const validEntities = [
      {
        entityId: 'p1',
        kind: 'player',
        spaceId: 's_shared',
        position: { x: 1, y: 1 },
        initialContainmentStack: ['inst_1'],
      },
      {
        entityId: 'b1',
        kind: 'solid_box',
        spaceId: 'root',
        position: { x: 2, y: 2 },
      },
      {
        entityId: 'b2',
        kind: 'colored_box',
        spaceId: 'root',
        position: { x: 3, y: 2 },
        color: 'red',
      },
      {
        entityId: 'sw1',
        kind: 'swap_box',
        spaceId: 'root',
        position: { x: 1, y: 3 },
        color: 'amber',
      },
      {
        entityId: 'c1',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 1 },
        instanceId: 'inst_1',
        targetSpaceId: 's_shared',
        color: 'blue',
        immovable: true,
        flipH: true,
        flipV: false,
      },
      {
        entityId: 'r1',
        kind: 'recursive_box',
        spaceId: 's_shared',
        position: { x: 2, y: 2 },
        instanceId: 'inst_rec',
        targetSpaceId: 's_shared',
        color: null,
        flipV: true,
      },
      {
        entityId: 'inf1',
        kind: 'infinity_box',
        spaceId: 'root',
        position: { x: 4, y: 1 },
        instanceId: 'inst_inf',
        targetSpaceId: 'root',
        color: 'violet',
      },
      {
        entityId: 'eps1',
        kind: 'epsilon_box',
        spaceId: 'root',
        position: { x: 4, y: 3 },
        instanceId: 'inst_eps',
        color: 'cyan',
        flipH: true,
      },
    ] as const;

    for (const entity of validEntities) {
      expect(EntityDefinitionSchema.safeParse(entity).success).toBe(true);
    }

    // Legacy v1 `openings` field is rejected by strict v2 schema (must pass through v1->v2 upcaster).
    expect(
      EntityDefinitionSchema.safeParse({
        entityId: 'c_legacy',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 2, y: 1 },
        instanceId: 'inst_legacy',
        targetSpaceId: 's_shared',
        openings: { UP: false, DOWN: false, LEFT: true, RIGHT: true },
        color: null,
      }).success,
    ).toBe(false);
  });

  it('rejects unknown fields in strict LevelDefinitionSchema and accepts optional SpaceDefinition.themeColor', () => {
    const validLevel = {
      levelId: 'lvl-001',
      levelSchemaVersion: 3,
      title: 'Intro Recursive Box',
      category: 'official',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 120_000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          themeColor: 'amber',
          walls: [{ x: 0, y: 0 }],
          goals: [
            {
              goalId: 'g1',
              position: { x: 3, y: 2 },
              kind: 'player',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [
            {
              tileId: 'st1',
              position: { x: 1, y: 1 },
              tileType: 'placeholder_mvp',
              config: { active: false },
            },
          ],
        },
      ],
      entities: [
        {
          entityId: 'player',
          kind: 'player',
          spaceId: 'root',
          position: { x: 1, y: 2 },
        },
      ],
    };

    expect(LevelDefinitionSchema.safeParse(validLevel).success).toBe(true);
    expect(
      LevelDefinitionSchema.safeParse({ ...validLevel, unexpectedKey: true }).success,
    ).toBe(false);
  });

  it('validates EngineModeConfigSchema and LevelValidationResultSchema', () => {
    expect(
      EngineModeConfigSchema.safeParse({ mode: 'competitive', maxUndoCount: 10 }).success,
    ).toBe(true);

    expect(
      LevelValidationResultSchema.safeParse({
        valid: true,
        errors: [],
        warnings: [
          {
            rule: 6,
            severity: 'warning',
            code: 'SHARED_SPACE_SPAWN_WITHOUT_STACK',
            message: 'Entity spawns in shared space without initialContainmentStack',
            path: 'entities[0]',
          },
        ],
        metrics: {
          spaceCount: 2,
          entityCount: 3,
          maxAcyclicDepth: 1,
          cyclicSpaceIds: ['s_rec'],
        },
      }).success,
    ).toBe(true);
  });
});
