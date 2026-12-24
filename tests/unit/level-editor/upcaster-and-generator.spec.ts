import { describe, expect, it } from 'vitest';
import { LevelDefinitionSchema, type ProceduralDifficulty } from '@parabox/shared';
import { validateLevel, verifyReplay } from '@parabox/game-engine';
import {
  deserializeLevel,
  generateProceduralLevel,
  migrateLevel,
} from '@parabox/level-editor';

const TIERS: ReadonlyArray<ProceduralDifficulty> = ['intro', 'standard', 'advanced', 'paradox'];

describe('level-editor v2.0.0 — upcaster v1->v2 and procedural generator determinism & certification', () => {
  it('upcasts legacy v1 level JSON (with openings and missing Player Goal) to valid v2 level', () => {
    const legacyV1 = {
      levelId: 'legacy-v1-test',
      levelSchemaVersion: 1,
      title: 'Legacy v1 Container',
      category: 'official',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 120_000,
      rootSpaceId: 'root',
      spaces: [
        {
          spaceId: 'root',
          width: 5,
          height: 5,
          walls: [],
          goals: [],
          specialTiles: [],
        },
        {
          spaceId: 'inner',
          width: 3,
          height: 3,
          walls: [],
          goals: [
            {
              goalId: 'g-box',
              position: { x: 2, y: 1 },
              kind: 'box',
              requiredColor: null,
              required: true,
            },
          ],
          specialTiles: [],
        },
      ],
      entities: [
        { entityId: 'player-1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
        {
          entityId: 'cont-1',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'inst-1',
          targetSpaceId: 'inner',
          openings: { UP: false, DOWN: false, LEFT: true, RIGHT: false },
          color: null,
        },
        {
          entityId: 'box-1',
          kind: 'solid_box',
          spaceId: 'inner',
          position: { x: 1, y: 1 },
          initialContainmentStack: ['inst-1'],
        },
      ],
    };

    const migrated = migrateLevel(legacyV1);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;

    expect(migrated.migratedFromVersion).toBe(1);
    expect(migrated.migratedToVersion).toBe(2);
    const level = LevelDefinitionSchema.parse(migrated.data);
    expect(level.levelSchemaVersion).toBe(2);

    const inner = level.spaces.find((s) => s.spaceId === 'inner');
    expect(inner).toBeDefined();
    // Wrapped in +2 perimeter ring -> 5x5 with LEFT central cell (0,2) open
    expect(inner?.width).toBe(5);
    expect(inner?.height).toBe(5);
    expect(inner?.walls.some((w) => w.x === 0 && w.y === 2)).toBe(false);
    expect(inner?.walls.some((w) => w.x === 4 && w.y === 2)).toBe(true);

    // Openings field stripped on v2 entities
    const cont = level.entities.find((e) => e.entityId === 'cont-1');
    expect(cont && 'openings' in cont).toBe(false);

    // Mandatory Player Goal synthesized
    const playerGoalCount = level.spaces
      .flatMap((s) => s.goals)
      .filter((g) => g.kind === 'player' && g.required).length;
    expect(playerGoalCount).toBe(1);

    expect(validateLevel(level).valid).toBe(true);

    // Deserialize JSON round-trip also succeeds
    const parsed = deserializeLevel(JSON.stringify(legacyV1));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.migratedFromVersion).toBe(1);
      expect(parsed.level.levelSchemaVersion).toBe(2);
    }
  });

  it('generates deterministic, structurally valid, BFS-solved and verifyReplay-certified puzzles in all 4 tiers', () => {
    for (const difficulty of TIERS) {
      const a = generateProceduralLevel({ seed: `qa-seed-${difficulty}`, difficulty });
      const b = generateProceduralLevel({ seed: `qa-seed-${difficulty}`, difficulty });

      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(() => LevelDefinitionSchema.parse(a.level)).not.toThrow();
      expect(a.level.levelSchemaVersion).toBe(2);

      const validation = validateLevel(a.level);
      expect(validation.valid).toBe(true);
      expect(a.parMoves).toBeGreaterThanOrEqual(4);
      expect(a.solutionInputs).toHaveLength(a.parMoves);

      const verified = verifyReplay(a.level, a.verificationReplay, {
        expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
      });
      expect(verified).toMatchObject({
        valid: true,
        solved: true,
        moveCount: a.parMoves,
      });
    }
  });
});
