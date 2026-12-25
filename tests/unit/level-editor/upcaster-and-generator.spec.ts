import { describe, expect, it } from 'vitest';
import { LevelDefinitionSchema, type ProceduralDifficulty } from '@parabox/shared';
import { validateLevel, verifyReplay } from '@parabox/game-engine';
import {
  deserializeLevel,
  generateProceduralLevel,
  migrateLevel,
  solveLevelBfs,
} from '@parabox/level-editor';

const TIERS: ReadonlyArray<ProceduralDifficulty> = ['intro', 'standard', 'advanced', 'paradox'];

const MIN_PAR_BY_TIER: Record<ProceduralDifficulty, number> = {
  intro: 8,
  standard: 12,
  advanced: 15,
  paradox: 14,
};

describe('level-editor v3.0.0 — upcaster v1->v2->v3 and BFS anti-trivial procedural generator', () => {
  it('upcasts legacy v1 level JSON (v1 -> v2 -> v3) and v2 JSON (v2 -> v3) cleanly', () => {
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

    const migratedV1 = migrateLevel(legacyV1);
    expect(migratedV1.ok).toBe(true);
    if (!migratedV1.ok) return;

    expect(migratedV1.migratedFromVersion).toBe(1);
    expect(migratedV1.migratedToVersion).toBe(3);
    const levelV3 = LevelDefinitionSchema.parse(migratedV1.data);
    expect(levelV3.levelSchemaVersion).toBe(3);

    const inner = levelV3.spaces.find((s) => s.spaceId === 'inner');
    expect(inner).toBeDefined();
    expect(inner?.width).toBe(5);
    expect(inner?.height).toBe(5);
    expect(inner?.walls.some((w) => w.x === 0 && w.y === 2)).toBe(false);
    expect(inner?.walls.some((w) => w.x === 4 && w.y === 2)).toBe(true);

    const cont = levelV3.entities.find((e) => e.entityId === 'cont-1');
    expect(cont && 'openings' in cont).toBe(false);

    const playerGoalCount = levelV3.spaces
      .flatMap((s) => s.goals)
      .filter((g) => g.kind === 'player' && g.required).length;
    expect(playerGoalCount).toBe(1);
    expect(validateLevel(levelV3).valid).toBe(true);

    const parsedV1 = deserializeLevel(JSON.stringify(legacyV1));
    expect(parsedV1.ok).toBe(true);
    if (parsedV1.ok) {
      expect(parsedV1.migratedFromVersion).toBe(1);
      expect(parsedV1.level.levelSchemaVersion).toBe(3);
    }

    // Also verify direct v2 -> v3 upcast
    const legacyV2 = migrateLevel(legacyV1, { targetVersion: 2 });
    expect(legacyV2.ok).toBe(true);
    if (legacyV2.ok) {
      const v2ToV3 = deserializeLevel(JSON.stringify(legacyV2.data));
      expect(v2ToV3.ok).toBe(true);
      if (v2ToV3.ok) {
        expect(v2ToV3.migratedFromVersion).toBe(2);
        expect(v2ToV3.level.levelSchemaVersion).toBe(3);
      }
    }
  });

  it('generates deterministic, anti-trivial BFS-solved and verifyReplay-certified v3 puzzles in all 4 tiers', () => {
    for (const difficulty of TIERS) {
      const a = generateProceduralLevel({ seed: `qa-seed-${difficulty}`, difficulty });
      const b = generateProceduralLevel({ seed: `qa-seed-${difficulty}`, difficulty });

      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(() => LevelDefinitionSchema.parse(a.level)).not.toThrow();
      expect(a.level.levelSchemaVersion).toBe(3);

      const validation = validateLevel(a.level);
      expect(validation.valid).toBe(true);
      expect(validation.warnings.some((w) => w.code === 'ALREADY_SOLVED_AT_START')).toBe(false);
      expect(a.parMoves).toBeGreaterThanOrEqual(MIN_PAR_BY_TIER[difficulty]);
      expect(a.solutionInputs).toHaveLength(a.parMoves);

      const bfs = solveLevelBfs(a.level, {
        maxNodes: 6_000,
        maxDepth: 36,
        mode: 'competitive',
        maxUndoCount: 10,
      });
      expect(bfs.solved).toBe(true);
      if (bfs.solved) {
        expect(bfs.parMoves).toBe(a.parMoves);
        expect(bfs.portalTransitions).toBeGreaterThanOrEqual(2);
        expect(bfs.distinctDirections).toBeGreaterThanOrEqual(3);
      }

      const verified = verifyReplay(a.level, a.verificationReplay, {
        expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
      });
      expect(verified).toMatchObject({
        valid: true,
        solved: true,
        moveCount: a.parMoves,
      });
    }
  }, 15_000);
});
