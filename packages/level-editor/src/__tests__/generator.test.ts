import { describe, expect, it } from 'vitest';
import { LevelDefinitionSchema, type ProceduralDifficulty } from '@parabox/shared';
import {
  DIRECTIONS,
  inspectSpaceOpenings,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import {
  createBlankLevel,
  generateProceduralLevel,
  solveLevelBfs,
} from '../index.js';

const TIERS: ReadonlyArray<ProceduralDifficulty> = ['intro', 'standard', 'advanced', 'paradox'];
const TEST_SEEDS = [
  'alpha-001',
  'beta-002',
  'parabox-hero',
  'café-日本語',
  '123456',
  '',
  'seed-with-special:chars/and|pipes',
  'daily-2026-12-24',
  'zenith-99',
  'ouroboros',
  'quantum-box',
  'cobalt-7',
];

describe('solveLevelBfs', () => {
  it('finds the exact optimal solution for simple and multi-step levels and handles unsolvable/limit states', () => {
    const blank = createBlankLevel();
    const res = solveLevelBfs(blank);
    expect(res.solved).toBe(true);
    if (res.solved) {
      expect(res.parMoves).toBe(1);
      expect(res.moves).toEqual(['RIGHT']);
    }

    // Limit hit
    const limited = solveLevelBfs(blank, { maxNodes: 1, maxDepth: 0 });
    expect(limited.solved).toBe(false);

    // Invalid level (missing player goal)
    const invalid = solveLevelBfs({
      ...blank,
      spaces: [{ ...blank.spaces[0]!, goals: [] }],
    });
    expect(invalid).toEqual({ solved: false, reason: 'INVALID_LEVEL', visitedNodes: 0 });
  });
});

describe('generateProceduralLevel (deterministic, BFS-certified, replay-verified)', () => {
  it('is 100% deterministic for identical (seed, difficulty)', () => {
    for (const difficulty of TIERS) {
      const a = generateProceduralLevel({ seed: 'determinism-check', difficulty });
      const b = generateProceduralLevel({ seed: 'determinism-check', difficulty });
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it('produces valid, unsolved-at-start, parMoves>=4, replay-verified levels across all 4 tiers and arbitrary seeds', () => {
    const startMs = Date.now();
    let count = 0;

    for (const difficulty of TIERS) {
      for (const seed of TEST_SEEDS) {
        const gen = generateProceduralLevel({ seed, difficulty });
        count += 1;

        expect(gen.seed).toBe(seed);
        expect(gen.difficulty).toBe(difficulty);
        expect(() => LevelDefinitionSchema.parse(gen.level)).not.toThrow();

        const validation = validateLevel(gen.level);
        expect(validation.valid, `${difficulty}/${seed}: ${JSON.stringify(validation.errors)}`).toBe(
          true,
        );
        expect(validation.warnings.some((w) => w.code === 'ALREADY_SOLVED_AT_START')).toBe(false);

        expect(gen.parMoves).toBeGreaterThanOrEqual(4);
        expect(gen.solutionInputs).toHaveLength(gen.parMoves);

        const verified = verifyReplay(gen.level, gen.verificationReplay, {
          expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
        });
        expect(verified).toMatchObject({
          valid: true,
          solved: true,
          moveCount: gen.parMoves,
        });

        // Verify tier-specific v2.0.0 signature mechanics
        if (difficulty === 'standard') {
          const hasMultiExitOnlySide = gen.level.spaces.some((space) => {
            const info = inspectSpaceOpenings(space);
            return DIRECTIONS.some((side) => info[side].exitOnly && info[side].openCells.length >= 2);
          });
          expect(hasMultiExitOnlySide, `standard/${seed} missing multi-opening exit-only side`).toBe(
            true,
          );
          expect(gen.level.entities.some((e) => e.kind === 'container_box')).toBe(true);
        }

        if (difficulty === 'advanced') {
          const hasColored = gen.level.entities.some((e) => e.kind === 'colored_box');
          const containers = gen.level.entities.filter(
            (e) => e.kind === 'container_box' || e.kind === 'recursive_box',
          );
          expect(hasColored, `advanced/${seed} missing colored_box`).toBe(true);
          expect(containers.length, `advanced/${seed} should have >=2 containers`).toBeGreaterThanOrEqual(
            2,
          );
        }

        if (difficulty === 'paradox') {
          const hasSelfRef = gen.level.entities.some(
            (e) => e.kind === 'recursive_box' && e.targetSpaceId === e.spaceId,
          );
          expect(hasSelfRef, `paradox/${seed} missing self-referential recursive_box`).toBe(true);
          expect(validation.metrics.cyclicSpaceIds.length).toBeGreaterThanOrEqual(1);
        }
      }
    }

    const elapsedMs = Date.now() - startMs;
    const avgMs = elapsedMs / count;
    expect(avgMs).toBeLessThan(150);
  });

  it('produces varied layouts/titles across distinct seeds', () => {
    const ids = new Set(
      TEST_SEEDS.map((seed) => generateProceduralLevel({ seed, difficulty: 'standard' }).level.levelId),
    );
    expect(ids.size).toBe(TEST_SEEDS.length);
  });
});
