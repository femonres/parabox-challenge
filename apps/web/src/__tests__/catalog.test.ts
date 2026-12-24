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
import { ALL_CAMPAIGN_LEVELS, CAMPAIGN_WORLDS } from '../data/campaign';
import { CURATED_LEVELS } from '../data/catalog';
import { SAMPLE_REPLAYS } from '../data/sampleReplays';

describe('Curated catalog levels, 15 Campaign levels, and sample replays (v2.0.0)', () => {
  it('all curated catalog levels pass schema, validateLevel, and verifyReplay in v2.0.0', () => {
    expect(CURATED_LEVELS.length).toBeGreaterThanOrEqual(6);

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

  it('all 5 Campaign worlds (15 curated v2 levels) pass schema, validateLevel, and verifyReplay', () => {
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
        expect(entry.parMoves).toBe(entry.solutionInputs.length);
      }
    }
  });

  it('includes recursive self-containment paradox, shared spaces, and multi-gate swallow in catalog', () => {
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

    const swallow = CURATED_LEVELS.find((c) => c.id === 'multi-gate-swallow');
    expect(swallow).toBeDefined();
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
