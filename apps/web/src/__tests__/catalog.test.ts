import { describe, expect, it } from 'vitest';
import {
  buildReplayFromInputs,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import { CURATED_LEVELS } from '../data/catalog';
import { SAMPLE_REPLAYS } from '../data/sampleReplays';

describe('Curated catalog levels & sample replays', () => {
  it('all curated levels pass validateLevel with zero errors and solve cleanly', () => {
    expect(CURATED_LEVELS.length).toBeGreaterThanOrEqual(5);

    for (const entry of CURATED_LEVELS) {
      const validation = validateLevel(entry.level);
      expect(validation.valid, `Level ${entry.id} failed validation: ${JSON.stringify(validation.errors)}`).toBe(true);
      expect(validation.errors).toHaveLength(0);

      const replay = buildReplayFromInputs(
        entry.level,
        { mode: 'competitive', maxUndoCount: 10 },
        entry.solutionInputs,
        { executionTimeMs: 1_000 },
      );
      const verification = verifyReplay(entry.level, replay);
      expect(verification.valid, `Replay for ${entry.id} failed verifyReplay`).toBe(true);
      if (verification.valid) {
        expect(verification.solved, `Level ${entry.id} solution did not solve`).toBe(true);
        expect(verification.moveCount).toBe(entry.solutionInputs.length);
      }
    }
  });

  it('includes recursive self-containment paradox and shared spaces in catalog', () => {
    const ouroboros = CURATED_LEVELS.find((c) => c.id === 'ouroboros-paradox');
    expect(ouroboros).toBeDefined();
    const ouroValidation = validateLevel(ouroboros!.level);
    expect(ouroValidation.valid).toBe(true);
    expect(ouroValidation.metrics.cyclicSpaceIds).toContain('loop');

    const twinPortals = CURATED_LEVELS.find((c) => c.id === 'twin-portals');
    expect(twinPortals).toBeDefined();
    const sharedRefs = twinPortals!.level.entities.filter(
      (e) => (e.kind === 'container_box' || e.kind === 'recursive_box') && e.targetSpaceId === 'shared',
    );
    expect(sharedRefs.length).toBe(2);
  });

  it('sample replays match expected validity including @25 checkpoint and tampered rejection', () => {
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
