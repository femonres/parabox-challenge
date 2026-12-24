import { describe, expect, it } from 'vitest';
import { createInitialState, step, verifyReplay } from '@parabox/game-engine';
import type { LevelDefinition, ReplayFailureReason, ReplayPayload } from '@parabox/shared';
import gf08Raw from './fixtures/GF-08-long-competitive-55moves.fixture.json' with { type: 'json' };
import { makeGoal, makeLevel, makeSpace } from './helpers/level-builders.js';

const gf08 = gf08Raw as unknown as {
  readonly level: LevelDefinition;
  readonly modeConfig: { readonly mode: 'competitive'; readonly maxUndoCount: number };
  readonly replayPayload: ReplayPayload;
};

function cloneReplay(base: ReplayPayload): ReplayPayload {
  return JSON.parse(JSON.stringify(base)) as ReplayPayload;
}

describe('replays-anticheat.spec.ts — GR-12 (EC-30, EC-31 & all 16 ReplayFailureReason codes)', () => {
  it('EC-30: verifies legitimate long competitive replay GF-08 (55 valid moves, 3 undos, 1 reset, 2 checkpoints)', () => {
    const res = verifyReplay(gf08.level, gf08.replayPayload, {
      expectedModeConfig: gf08.modeConfig,
    });
    expect(res).toEqual({
      valid: true,
      solved: true,
      status: 'solved',
      finalStateHash: gf08.replayPayload.finalResult.finalStateHash,
      moveCount: 55,
      undoCount: 3,
      validatedMoveSeqs: 55,
      validatedCheckpoints: 2,
    });
  });

  it('EC-31 + negative matrix: rejects all 16 ReplayFailureReason codes deterministically', () => {
    const observedReasons = new Set<ReplayFailureReason>();

    const flipHex = (hex: string): string => (hex.startsWith('0') ? `1${hex.slice(1)}` : `0${hex.slice(1)}`);

    // 1. UNSUPPORTED_REPLAY_FORMAT
    {
      const r = cloneReplay(gf08.replayPayload);
      const tampered = { ...r, replayFormatVersion: 99 };
      const res = verifyReplay(gf08.level, tampered);
      expect(res).toEqual({ valid: false, reason: 'UNSUPPORTED_REPLAY_FORMAT' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 2. INCOMPATIBLE_ENGINE_VERSION
    {
      const r = cloneReplay(gf08.replayPayload);
      const tampered = { ...r, engineRulesVersion: '1.0.0' };
      const res = verifyReplay(gf08.level, tampered);
      expect(res).toEqual({ valid: false, reason: 'INCOMPATIBLE_ENGINE_VERSION' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 3. LEVEL_MISMATCH
    {
      const r = cloneReplay(gf08.replayPayload);
      const tampered = { ...r, levelId: 'lvl-other' };
      const res = verifyReplay(gf08.level, tampered);
      expect(res).toEqual({ valid: false, reason: 'LEVEL_MISMATCH' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 4. INPUT_LIMIT_EXCEEDED
    {
      const res = verifyReplay(gf08.level, gf08.replayPayload, { maxInputs: 50 });
      expect(res).toEqual({ valid: false, reason: 'INPUT_LIMIT_EXCEEDED' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 5. INVALID_CHECKPOINT_SCHEDULE
    {
      const r = cloneReplay(gf08.replayPayload);
      const checkpoints = [...r.checkpoints];
      checkpoints[0] = { ...checkpoints[0]!, moveSeq: 24 };
      const res = verifyReplay(gf08.level, { ...r, checkpoints });
      expect(res).toMatchObject({ valid: false, reason: 'INVALID_CHECKPOINT_SCHEDULE', failedMoveSeq: 25 });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 6. MODE_CONFIG_MISMATCH (anti-cheat: normal vs competitive, and competitive maxUndoCount mismatch)
    {
      const rNormal = cloneReplay(gf08.replayPayload);
      const res1 = verifyReplay(
        gf08.level,
        { ...rNormal, modeConfig: { mode: 'normal' } },
        { expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 } },
      );
      expect(res1).toEqual({ valid: false, reason: 'MODE_CONFIG_MISMATCH' });

      const rCheatUndo = cloneReplay(gf08.replayPayload);
      const res2 = verifyReplay(
        gf08.level,
        { ...rCheatUndo, modeConfig: { mode: 'competitive', maxUndoCount: 99 } },
        { expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 } },
      );
      expect(res2).toEqual({ valid: false, reason: 'MODE_CONFIG_MISMATCH' });
      if (!res2.valid) observedReasons.add(res2.reason);
    }

    // 7. INVALID_LEVEL
    {
      const invalidLevel = makeLevel({
        levelId: gf08.level.levelId,
        levelSchemaVersion: gf08.level.levelSchemaVersion,
        spaces: [makeSpace('root', 5, 5, { goals: [makeGoal('g', 1, 1, 'player')] })],
        entities: [], // 0 players -> invalid level
      });
      const res = verifyReplay(invalidLevel, gf08.replayPayload);
      expect(res).toEqual({ valid: false, reason: 'INVALID_LEVEL' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 8. INITIAL_HASH_MISMATCH
    {
      const r = cloneReplay(gf08.replayPayload);
      const res = verifyReplay(gf08.level, {
        ...r,
        initialStateHash: flipHex(r.initialStateHash),
      });
      expect(res).toMatchObject({ valid: false, reason: 'INITIAL_HASH_MISMATCH' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 9. INVALID_INPUT_IN_REPLAY (valid LEFT -> (0,2), then invalid LEFT -> BLOCKED_BY_BOUNDARY at index 1)
    {
      const r = cloneReplay(gf08.replayPayload);
      const init = createInitialState(gf08.level, gf08.modeConfig);
      expect(init.ok).toBe(true);
      if (!init.ok) return;
      const firstLeft = step(init.state, { type: 'move', direction: 'LEFT' });
      expect(firstLeft.accepted).toBe(true);
      const badInputs = [
        { type: 'move' as const, direction: 'LEFT' as const },
        { type: 'move' as const, direction: 'LEFT' as const },
      ];
      const res = verifyReplay(gf08.level, {
        ...r,
        inputs: badInputs,
        stepHashes: [firstLeft.stateHash],
        checkpoints: [],
      });
      expect(res).toMatchObject({
        valid: false,
        reason: 'INVALID_INPUT_IN_REPLAY',
        failedInputIndex: 1,
        rejectedReason: 'BLOCKED_BY_BOUNDARY',
      });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 10. STEP_HASH_MISMATCH (EC-31: tamper stepHashes[11])
    {
      const r = cloneReplay(gf08.replayPayload);
      const stepHashes = [...r.stepHashes];
      stepHashes[11] = flipHex(stepHashes[11]!);
      const res = verifyReplay(gf08.level, { ...r, stepHashes });
      expect(res).toMatchObject({
        valid: false,
        reason: 'STEP_HASH_MISMATCH',
        failedMoveSeq: 12,
      });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 11. CHECKPOINT_MISMATCH (EC-31: tamper checkpoints[0].stateHash)
    {
      const r = cloneReplay(gf08.replayPayload);
      const checkpoints = [...r.checkpoints];
      checkpoints[0] = {
        ...checkpoints[0]!,
        stateHash: flipHex(checkpoints[0]!.stateHash),
      };
      const res = verifyReplay(gf08.level, { ...r, checkpoints });
      expect(res).toMatchObject({
        valid: false,
        reason: 'CHECKPOINT_MISMATCH',
        failedMoveSeq: 25,
      });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 12. STEP_HASH_COUNT_MISMATCH (extra trailing hash)
    {
      const r = cloneReplay(gf08.replayPayload);
      const res = verifyReplay(gf08.level, {
        ...r,
        stepHashes: [...r.stepHashes, r.finalResult.finalStateHash],
      });
      expect(res).toEqual({ valid: false, reason: 'STEP_HASH_COUNT_MISMATCH' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 13. CHECKPOINT_COUNT_MISMATCH (drop checkpoint #2 at moveSeq=50 -> wait: step 9 checks cp at index 1 first!
    // Wait: in step 9, when validMoveSeq===50, cp = checkpoints[1] is undefined -> returns CHECKPOINT_MISMATCH!
    // When does CHECKPOINT_COUNT_MISMATCH happen? When replay.checkpoints has an EXTRA checkpoint or e.g. validMoveSeq < 25 and checkpoints has 1? Wait: if validMoveSeq=0..24 and checkpoints has [moveSeq:25], step 9 never checks cp[0] and step 10 catches CHECKPOINT_COUNT_MISMATCH!)
    {
      const r = cloneReplay(gf08.replayPayload);
      const shortInputs = r.inputs.slice(0, 10);
      const shortHashes = r.stepHashes.slice(0, 10);
      const res = verifyReplay(gf08.level, {
        ...r,
        inputs: shortInputs,
        stepHashes: shortHashes,
        checkpoints: [r.checkpoints[0]!], // 1 checkpoint for only 10 valid moves!
      });
      expect(res).toEqual({ valid: false, reason: 'CHECKPOINT_COUNT_MISMATCH' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 14. COUNTER_MISMATCH (falsify moveCount)
    {
      const r = cloneReplay(gf08.replayPayload);
      const res = verifyReplay(gf08.level, { ...r, moveCount: 10 });
      expect(res).toEqual({ valid: false, reason: 'COUNTER_MISMATCH' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 15. FINAL_STATUS_MISMATCH (falsify solved=false when actually solved)
    {
      const r = cloneReplay(gf08.replayPayload);
      const res = verifyReplay(gf08.level, {
        ...r,
        finalResult: { ...r.finalResult, solved: false, status: 'playing' },
      });
      expect(res).toEqual({ valid: false, reason: 'FINAL_STATUS_MISMATCH' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    // 16. FINAL_HASH_MISMATCH (EC-31: tamper finalResult.finalStateHash)
    {
      const r = cloneReplay(gf08.replayPayload);
      const res = verifyReplay(gf08.level, {
        ...r,
        finalResult: {
          ...r.finalResult,
          finalStateHash: flipHex(r.finalResult.finalStateHash),
        },
      });
      expect(res).toMatchObject({ valid: false, reason: 'FINAL_HASH_MISMATCH' });
      if (!res.valid) observedReasons.add(res.reason);
    }

    expect(observedReasons.size).toBe(16);
  });
});
