export {
  CHECKPOINT_INTERVAL,
  CURRENT_LEVEL_SCHEMA_VERSION,
  CURRENT_REPLAY_FORMAT_VERSION,
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  DEFAULT_ENGINE_LIMITS,
  ENGINE_RULES_VERSION,
} from '@parabox/shared';

export type {
  CreateInitialStateResult,
  EngineState,
  EntityDelta,
  EntityState,
  CompiledSpace,
  CompiledStaticLevel,
  StepResult,
  UndoDelta,
  UndoNode,
} from './model/types.js';

export {
  compareBinaryStrings,
  countActiveOpenings,
  DIRECTIONS,
  DIRECTION_VECTORS,
  encodeOpeningsMask,
  getBorderCellsForSide,
  getCentralOpeningCell,
  getOpenBorderCells,
  canEnterSpaceFromSide,
  inspectSpaceOpenings,
  inspectSpaceSideOpening,
  isAtCentralExitCell,
  isBoxKind,
  isContainerKind,
  isInsideBounds,
  isSideLengthOddForDirection,
  occupancyKey,
  OPPOSITE_DIRECTION,
  type SpaceSideOpeningInfo,
} from './model/geometry.js';

export { normalizeLimits, isSpaceWall } from './model/types.js';

export { encodeUtf8, sha256Bytes, sha256Hex } from './hash/sha256.js';
export {
  canonicalJsonValue,
  computeBoardHash,
  computeStateHash,
  computeStaticDigest,
  extractCanonicalEntitiesSnapshot,
} from './hash/canonical.js';

export { validateLevel } from './validation/validateLevel.js';
export { compileStaticLevel, buildInitialEngineState } from './validation/compileLevel.js';
export { createInitialState, step } from './engine.js';
export { diffMiniBoardView, extractMiniBoardView } from './events/miniBoard.js';

export {
  buildReplayFromInputs,
  createReplayRecorder,
  finalizeReplay,
  recordReplayStep,
  verifyReplay,
  type ReplayRecorderState,
} from './replay/replay.js';
