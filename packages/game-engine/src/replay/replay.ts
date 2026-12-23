import {
  CHECKPOINT_INTERVAL,
  CURRENT_REPLAY_FORMAT_VERSION,
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  ENGINE_RULES_VERSION,
  REPLAY_STORAGE_LIMITS,
  type EngineAction,
  type EngineModeConfig,
  type LevelDefinition,
  type ReplayCheckpoint,
  type ReplayInput,
  type ReplayModeConfig,
  type ReplayPayload,
  type ReplayVerificationResult,
  type VerifyReplayOptions,
} from '@parabox/shared';
import { createInitialState, step } from '../engine.js';
import { extractCanonicalEntitiesSnapshot } from '../hash/canonical.js';
import type { EngineState, EntityState, StepResult } from '../model/types.js';

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

function isCompatibleEngineRulesVersion(replayVersion: string, currentVersion: string): boolean {
  const replayMatch = SEMVER_RE.exec(replayVersion);
  const currentMatch = SEMVER_RE.exec(currentVersion);
  if (!replayMatch || !currentMatch) return false;
  return replayMatch[1] === currentMatch[1];
}

function isValidMaxUndoCount(value: number | undefined): boolean {
  return value === undefined || (Number.isInteger(value) && value >= 0);
}

function areSnapshotsEqual(
  orderedEntityIds: ReadonlyArray<string>,
  entities: ReadonlyMap<string, EntityState>,
  snapshot: ReplayCheckpoint['entitiesSnapshot'],
): boolean {
  if (snapshot.length !== orderedEntityIds.length) {
    return false;
  }
  for (let i = 0; i < orderedEntityIds.length; i += 1) {
    const entityId = orderedEntityIds[i]!;
    const entity = entities.get(entityId)!;
    const item = snapshot[i]!;
    if (
      item.entityId !== entity.entityId ||
      item.spaceId !== entity.spaceId ||
      item.x !== entity.position.x ||
      item.y !== entity.position.y ||
      item.containmentStack.length !== entity.containmentStack.length
    ) {
      return false;
    }
    for (let s = 0; s < entity.containmentStack.length; s += 1) {
      if (item.containmentStack[s] !== entity.containmentStack[s]) {
        return false;
      }
    }
  }
  return true;
}

export interface ReplayRecorderState {
  readonly replayFormatVersion: number;
  readonly levelId: string;
  readonly levelVersionId?: string;
  readonly levelSchemaVersion: number;
  readonly engineRulesVersion: string;
  readonly modeConfig: ReplayModeConfig;
  readonly initialStateHash: string;
  readonly inputs: ReadonlyArray<ReplayInput>;
  readonly stepHashes: ReadonlyArray<string>;
  readonly checkpoints: ReadonlyArray<ReplayCheckpoint>;
  readonly validMoveSeq: number;
}

export function createReplayRecorder(
  initialState: EngineState,
  options?: { readonly levelVersionId?: string },
): ReplayRecorderState {
  const modeConfig: ReplayModeConfig =
    initialState.mode === 'competitive'
      ? {
          mode: 'competitive',
          maxUndoCount: initialState.maxUndoCount ?? DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
        }
      : { mode: 'normal' };

  return {
    replayFormatVersion: CURRENT_REPLAY_FORMAT_VERSION,
    levelId: initialState.compiled.levelId,
    ...(options?.levelVersionId !== undefined ? { levelVersionId: options.levelVersionId } : {}),
    levelSchemaVersion: initialState.compiled.levelSchemaVersion,
    engineRulesVersion: initialState.compiled.engineRulesVersion,
    modeConfig,
    initialStateHash: initialState.stateHash,
    inputs: [],
    stepHashes: [],
    checkpoints: [],
    validMoveSeq: 0,
  };
}

/**
 * Purely records an accepted action into an immutable `ReplayRecorderState`,
 * capturing `stepHashes` on every valid directional move and checkpoints every 25 valid moves (GR-12).
 */
export function recordReplayStep(
  recorder: ReplayRecorderState,
  action: EngineAction,
  result: StepResult,
): ReplayRecorderState {
  if (!result.accepted) {
    return recorder;
  }

  const nextInputs: ReplayInput[] = [...recorder.inputs, action];
  if (!result.countsAsValidMove) {
    return {
      ...recorder,
      inputs: nextInputs,
    };
  }

  const nextValidMoveSeq = recorder.validMoveSeq + 1;
  const nextStepHashes = [...recorder.stepHashes, result.stateHash];
  const nextCheckpoints =
    nextValidMoveSeq % CHECKPOINT_INTERVAL === 0
      ? [
          ...recorder.checkpoints,
          {
            moveSeq: nextValidMoveSeq,
            moveCount: result.nextState.moveCount,
            undoCount: result.nextState.undoCount,
            stateHash: result.stateHash,
            entitiesSnapshot: extractCanonicalEntitiesSnapshot(result.nextState),
          },
        ]
      : recorder.checkpoints;

  return {
    ...recorder,
    inputs: nextInputs,
    stepHashes: nextStepHashes,
    checkpoints: nextCheckpoints,
    validMoveSeq: nextValidMoveSeq,
  };
}

export function finalizeReplay(
  recorder: ReplayRecorderState,
  finalState: EngineState,
  executionTimeMs = 0,
): ReplayPayload {
  const safeTimeMs =
    Number.isFinite(executionTimeMs) && executionTimeMs >= 0 ? Math.floor(executionTimeMs) : 0;

  return {
    replayFormatVersion: recorder.replayFormatVersion,
    levelId: recorder.levelId,
    ...(recorder.levelVersionId !== undefined ? { levelVersionId: recorder.levelVersionId } : {}),
    levelSchemaVersion: recorder.levelSchemaVersion,
    engineRulesVersion: recorder.engineRulesVersion,
    modeConfig: { ...recorder.modeConfig },
    initialStateHash: recorder.initialStateHash,
    inputs: [...recorder.inputs],
    stepHashes: [...recorder.stepHashes],
    checkpoints: [...recorder.checkpoints],
    finalResult: {
      solved: finalState.status === 'solved',
      status: finalState.status,
      finalStateHash: finalState.stateHash,
    },
    moveCount: finalState.moveCount,
    undoCount: finalState.undoCount,
    executionTimeMs: safeTimeMs,
  };
}

/**
 * Convenience pure builder executing `inputs` against `level` and returning a full `ReplayPayload`.
 * Throws only if `level` fails `createInitialState` validation.
 */
export function buildReplayFromInputs(
  level: LevelDefinition,
  modeConfig: EngineModeConfig,
  inputs: ReadonlyArray<ReplayInput>,
  options?: { readonly levelVersionId?: string; readonly executionTimeMs?: number },
): ReplayPayload {
  const init = createInitialState(level, modeConfig);
  if (!init.ok) {
    throw new Error(
      `Cannot build replay for invalid level "${level.levelId}": ${init.errors.map((e) => e.code).join(', ')}`,
    );
  }
  let state = init.state;
  let recorder = createReplayRecorder(state, {
    ...(options?.levelVersionId !== undefined ? { levelVersionId: options.levelVersionId } : {}),
  });

  for (const input of inputs) {
    const res = step(state, input);
    recorder = recordReplayStep(recorder, input, res);
    if (res.accepted) {
      state = res.nextState;
    }
  }

  return finalizeReplay(recorder, state, options?.executionTimeMs ?? 0);
}

/**
 * Authoritatively verifies a versioned `ReplayPayload` against `level` (GR-12, §7.4).
 * Covers all 16 `ReplayFailureReason` codes, including anti-cheat `expectedModeConfig`.
 */
export function verifyReplay(
  level: LevelDefinition,
  replay: ReplayPayload,
  options?: VerifyReplayOptions,
): ReplayVerificationResult {
  // 1. Replay format version.
  if (replay.replayFormatVersion !== CURRENT_REPLAY_FORMAT_VERSION) {
    return { valid: false, reason: 'UNSUPPORTED_REPLAY_FORMAT' };
  }

  // 2. Engine rules SemVer compatibility (MAJOR match, GE-05).
  if (!isCompatibleEngineRulesVersion(replay.engineRulesVersion, ENGINE_RULES_VERSION)) {
    return { valid: false, reason: 'INCOMPATIBLE_ENGINE_VERSION' };
  }

  // 3. Level identity and schema version.
  if (
    level.levelId !== replay.levelId ||
    level.levelSchemaVersion !== replay.levelSchemaVersion
  ) {
    return { valid: false, reason: 'LEVEL_MISMATCH' };
  }

  // 4. Anti-DoS input length cap.
  const maxInputs = options?.maxInputs ?? REPLAY_STORAGE_LIMITS.maxInputsDefault;
  if (replay.inputs.length > maxInputs) {
    return { valid: false, reason: 'INPUT_LIMIT_EXCEEDED' };
  }

  // 5. Checkpoint schedule validation (25, 50, 75, ...).
  for (let k = 0; k < replay.checkpoints.length; k += 1) {
    const expectedMoveSeq = (k + 1) * CHECKPOINT_INTERVAL;
    if (replay.checkpoints[k]!.moveSeq !== expectedMoveSeq) {
      return {
        valid: false,
        reason: 'INVALID_CHECKPOINT_SCHEDULE',
        failedMoveSeq: expectedMoveSeq,
      };
    }
  }

  // 6. Anti-cheat validation of modeConfig (before simulating).
  if (!isValidMaxUndoCount(replay.modeConfig.maxUndoCount)) {
    return { valid: false, reason: 'MODE_CONFIG_MISMATCH' };
  }
  const expectedModeConfig = options?.expectedModeConfig;
  if (expectedModeConfig !== undefined) {
    if (!isValidMaxUndoCount(expectedModeConfig.maxUndoCount)) {
      return { valid: false, reason: 'MODE_CONFIG_MISMATCH' };
    }
    if (replay.modeConfig.mode !== expectedModeConfig.mode) {
      return { valid: false, reason: 'MODE_CONFIG_MISMATCH' };
    }
    if (expectedModeConfig.mode === 'competitive') {
      const expectedMax = expectedModeConfig.maxUndoCount ?? DEFAULT_COMPETITIVE_MAX_UNDO_COUNT;
      const actualMax = replay.modeConfig.maxUndoCount ?? DEFAULT_COMPETITIVE_MAX_UNDO_COUNT;
      if (actualMax !== expectedMax) {
        return { valid: false, reason: 'MODE_CONFIG_MISMATCH' };
      }
    }
  }

  // 7. Compile and initialize engine state using authoritative expectedModeConfig when provided.
  const effectiveModeConfig: EngineModeConfig = {
    ...(expectedModeConfig ?? replay.modeConfig),
    ...(options?.limits !== undefined ? { limits: options.limits } : {}),
  };
  const init = createInitialState(level, effectiveModeConfig);
  if (!init.ok) {
    return { valid: false, reason: 'INVALID_LEVEL' };
  }

  // 8. Verify initial state hash.
  let state = init.state;
  if (state.stateHash !== replay.initialStateHash) {
    return {
      valid: false,
      reason: 'INITIAL_HASH_MISMATCH',
      expectedHash: state.stateHash,
      actualHash: replay.initialStateHash,
    };
  }

  // 9. Replay every action sequentially and verify stepHashes + checkpoints.
  let validMoveSeq = 0;
  let checkpointIdx = 0;

  for (let i = 0; i < replay.inputs.length; i += 1) {
    const input = replay.inputs[i]!;
    const res = step(state, input);
    if (!res.accepted) {
      return {
        valid: false,
        reason: 'INVALID_INPUT_IN_REPLAY',
        failedInputIndex: i,
        ...(res.rejectedReason !== undefined ? { rejectedReason: res.rejectedReason } : {}),
      };
    }

    state = res.nextState;

    if (res.countsAsValidMove) {
      validMoveSeq += 1;
      const expectedStepHash = replay.stepHashes[validMoveSeq - 1];
      if (expectedStepHash === undefined || expectedStepHash !== res.stateHash) {
        return {
          valid: false,
          reason: 'STEP_HASH_MISMATCH',
          failedInputIndex: i,
          failedMoveSeq: validMoveSeq,
          expectedHash: res.stateHash,
          ...(expectedStepHash !== undefined ? { actualHash: expectedStepHash } : {}),
        };
      }

      if (validMoveSeq % CHECKPOINT_INTERVAL === 0) {
        const cp = replay.checkpoints[checkpointIdx];
        if (
          !cp ||
          cp.moveSeq !== validMoveSeq ||
          cp.moveCount !== state.moveCount ||
          cp.undoCount !== state.undoCount ||
          cp.stateHash !== res.stateHash ||
          !areSnapshotsEqual(state.compiled.orderedEntityIds, state.entities, cp.entitiesSnapshot)
        ) {
          return {
            valid: false,
            reason: 'CHECKPOINT_MISMATCH',
            failedInputIndex: i,
            failedMoveSeq: validMoveSeq,
            expectedHash: res.stateHash,
            ...(cp !== undefined ? { actualHash: cp.stateHash } : {}),
          };
        }
        checkpointIdx += 1;
      }
    }
  }

  // 10. Verify counts, final status, and final state hash.
  if (replay.stepHashes.length !== validMoveSeq) {
    return { valid: false, reason: 'STEP_HASH_COUNT_MISMATCH' };
  }

  const expectedCheckpointCount = Math.floor(validMoveSeq / CHECKPOINT_INTERVAL);
  if (replay.checkpoints.length !== expectedCheckpointCount) {
    return { valid: false, reason: 'CHECKPOINT_COUNT_MISMATCH' };
  }

  if (state.moveCount !== replay.moveCount || state.undoCount !== replay.undoCount) {
    return { valid: false, reason: 'COUNTER_MISMATCH' };
  }

  const solved = state.status === 'solved';
  if (solved !== replay.finalResult.solved || state.status !== replay.finalResult.status) {
    return { valid: false, reason: 'FINAL_STATUS_MISMATCH' };
  }

  if (state.stateHash !== replay.finalResult.finalStateHash) {
    return {
      valid: false,
      reason: 'FINAL_HASH_MISMATCH',
      expectedHash: state.stateHash,
      actualHash: replay.finalResult.finalStateHash,
    };
  }

  // 11. Verified!
  return {
    valid: true,
    solved,
    status: state.status,
    finalStateHash: state.stateHash,
    moveCount: state.moveCount,
    undoCount: state.undoCount,
    validatedMoveSeqs: validMoveSeq,
    validatedCheckpoints: checkpointIdx,
  };
}
