import { describe, expect, it } from 'vitest';
import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  ENGINE_RULES_VERSION,
  LevelDefinitionSchema,
} from '@parabox/shared';
import {
  buildReplayFromInputs,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import { solveLevelBfs } from '@parabox/level-editor';
import { ALL_CAMPAIGN_LEVELS, CAMPAIGN_WORLDS } from '../data/campaign';
import { CURATED_LEVELS } from '../data/catalog';
import { SAMPLE_REPLAYS } from '../data/sampleReplays';

const WORLD_MIN_PAR: Readonly<Record<number, number>> = {
  1: 8,
  2: 11,
  3: 12,
  4: 13,
  5: 14,
};

describe('Curated catalog levels, 15 BFS-certified Campaign levels, and sample replays (v3.0.0)', () => {
  it('all curated catalog levels (including infinity-mirror-lab) pass schema, validateLevel, and verifyReplay in v3.0.0', () => {
    expect(CURATED_LEVELS.length).toBeGreaterThanOrEqual(7);
    expect(CURATED_LEVELS[0]?.id).toBe('intro-recursive-entry');

    for (const entry of CURATED_LEVELS) {
      expect(() => LevelDefinitionSchema.parse(entry.level)).not.toThrow();
      expect(entry.level.levelSchemaVersion).toBe(CURRENT_LEVEL_SCHEMA_VERSION);

      const validation = validateLevel(entry.level);
      expect(
        validation.valid,
        `Catalog level ${entry.id} failed validation: ${JSON.stringify(validation.errors)}`,
      ).toBe(true);
      expect(validation.errors).toHaveLength(0);

      const replay = buildReplayFromInputs(
        entry.level,
        { mode: 'competitive', maxUndoCount: 10 },
        entry.solutionInputs,
        { executionTimeMs: 1_000 },
      );
      expect(replay.engineRulesVersion).toBe(ENGINE_RULES_VERSION);

      const verification = verifyReplay(entry.level, replay);
      expect(verification.valid, `Replay for ${entry.id} failed verifyReplay`).toBe(true);
      if (verification.valid) {
        expect(verification.solved, `Level ${entry.id} solution did not solve`).toBe(true);
        expect(verification.moveCount).toBe(entry.solutionInputs.length);
        expect(entry.parMoves).toBe(entry.solutionInputs.length);
      }
    }
  });

  it('all 5 Campaign worlds (15 curated v3 levels) pass schema, validateLevel, verifyReplay, BFS optimal parMoves, difficulty bands, and anti-triviality', () => {
    expect(CAMPAIGN_WORLDS).toHaveLength(5);
    expect(ALL_CAMPAIGN_LEVELS).toHaveLength(15);

    const seenIds = new Set<string>();
    for (const entry of ALL_CAMPAIGN_LEVELS) {
      expect(seenIds.has(entry.id)).toBe(false);
      seenIds.add(entry.id);

      expect(() => LevelDefinitionSchema.parse(entry.level)).not.toThrow();
      expect(entry.level.levelSchemaVersion).toBe(CURRENT_LEVEL_SCHEMA_VERSION);

      const validation = validateLevel(entry.level);
      expect(
        validation.valid,
        `Campaign level ${entry.id} failed validation: ${JSON.stringify(validation.errors)}`,
      ).toBe(true);
      expect(validation.errors).toHaveLength(0);

      // BFS optimality & anti-triviality audit
      const bfs = solveLevelBfs(entry.level, { maxNodes: 40_000, maxDepth: 36 });
      expect(bfs.solved, `Campaign level ${entry.id} not solved by BFS`).toBe(true);
      if (bfs.solved) {
        const minPar = WORLD_MIN_PAR[entry.worldIndex] ?? 8;
        expect(
          bfs.parMoves,
          `Campaign level ${entry.id} parMoves (${bfs.parMoves}) below World ${entry.worldIndex} min (${minPar})`,
        ).toBeGreaterThanOrEqual(minPar);
        expect(
          entry.parMoves,
          `Campaign level ${entry.id} declared parMoves (${entry.parMoves}) != BFS optimal (${bfs.parMoves})`,
        ).toBe(bfs.parMoves);
        expect(entry.solutionInputs).toHaveLength(bfs.parMoves);
        expect(
          bfs.portalTransitions,
          `Campaign level ${entry.id} needs >= 2 portalTransitions`,
        ).toBeGreaterThanOrEqual(2);
        expect(
          bfs.distinctDirections,
          `Campaign level ${entry.id} needs >= 3 distinctDirections`,
        ).toBeGreaterThanOrEqual(3);

        if (entry.id === 'w2-2-swallow-rescue') {
          expect(bfs.usedSwallow).toBe(true);
        }
        if (entry.id === 'w2-3-swap-alchemy') {
          expect(bfs.usedSwap).toBe(true);
        }
        if (entry.id === 'w3-3-glacial-portal') {
          expect(bfs.usedIce).toBe(true);
        }
        if (entry.id === 'w5-1-ouroboros-loop') {
          expect(validation.metrics.cyclicSpaceIds.length).toBeGreaterThanOrEqual(1);
        }
        if (entry.id === 'w5-2-infinity-horizon' || entry.id === 'w5-3-epsilon-abyss') {
          expect(bfs.usedVirtualSpace).toBe(true);
        }
      }

      const replay = buildReplayFromInputs(
        entry.level,
        { mode: 'competitive', maxUndoCount: 10 },
        entry.solutionInputs,
        { executionTimeMs: 1_500 },
      );
      const verification = verifyReplay(entry.level, replay);
      expect(
        verification.valid,
        `Campaign replay ${entry.id} failed verifyReplay: ${JSON.stringify(verification)}`,
      ).toBe(true);
      if (verification.valid) {
        expect(verification.solved, `Campaign level ${entry.id} did not reach solved`).toBe(true);
        expect(verification.moveCount).toBe(entry.solutionInputs.length);
      }
    }
  }, 30_000);

  it('includes Ouroboros, shared spaces, multi-gate swallow, and Infinity Mirror Lab in catalog', () => {
    const ouroboros = CURATED_LEVELS.find((c) => c.id === 'ouroboros-paradox');
    expect(ouroboros).toBeDefined();
    const ouroValidation = validateLevel(ouroboros!.level);
    expect(ouroValidation.valid).toBe(true);
    expect(ouroValidation.metrics.cyclicSpaceIds).toContain('loop');

    const twinPortals = CURATED_LEVELS.find((c) => c.id === 'twin-portals');
    expect(twinPortals).toBeDefined();
    const sharedRefs = twinPortals!.level.entities.filter(
      (e) =>
        (e.kind === 'container_box' || e.kind === 'recursive_box') &&
        e.targetSpaceId === 'shared',
    );
    expect(sharedRefs.length).toBe(2);

    const infinityLab = CURATED_LEVELS.find((c) => c.id === 'infinity-mirror-lab');
    expect(infinityLab).toBeDefined();
    expect(infinityLab!.level.entities.some((e) => e.kind === 'swap_box')).toBe(true);
    expect(infinityLab!.level.entities.some((e) => e.kind === 'infinity_box')).toBe(true);
    expect(infinityLab!.level.entities.some((e) => e.kind === 'epsilon_box')).toBe(true);
    expect(
      infinityLab!.level.entities.some((e) => e.kind === 'container_box' && e.flipH === true),
    ).toBe(true);
  });

  it('sample replays match expected validity including v3 Option B, @25 checkpoint, and tampered rejection', () => {
    expect(SAMPLE_REPLAYS.some((s) => s.id === 'sample-infinity-mirror-lab')).toBe(true);

    for (const sample of SAMPLE_REPLAYS) {
      const result = verifyReplay(sample.level, sample.replay);
      expect(result.valid, `Sample ${sample.id} verdict mismatch`).toBe(sample.expectedValid);

      if (sample.id === 'sample-checkpoint-25') {
        expect(result.valid).toBe(true);
        if (result.valid) {
          expect(result.solved).toBe(true);
          expect(result.validatedMoveSeqs).toBeGreaterThanOrEqual(25);
          expect(result.validatedCheckpoints).toBeGreaterThanOrEqual(1);
        }
      }

      if (sample.id === 'sample-tampered') {
        expect(result.valid).toBe(false);
        if (!result.valid) {
          expect(result.reason).toBe('STEP_HASH_MISMATCH');
        }
      }
    }
  });
});
