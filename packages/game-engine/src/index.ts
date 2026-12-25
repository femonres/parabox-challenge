export {
  CHECKPOINT_INTERVAL,
  CURRENT_LEVEL_SCHEMA_VERSION,
  CURRENT_REPLAY_FORMAT_VERSION,
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  DEFAULT_ENGINE_LIMITS,
  ENGINE_RULES_VERSION,
} from '@parabox/shared';

export type {
  CompiledPressurePlate,
  CompiledSpace,
  CompiledStaticLevel,
  CreateInitialStateResult,
  EngineState,
  EntityDelta,
  EntityState,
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
  isStaticTargetContainerKind,
  occupancyKey,
  OPPOSITE_DIRECTION,
  transformDirection,
  type SpaceSideOpeningInfo,
} from './model/geometry.js';

export {
  EPS_ANCHOR_COORD,
  EPS_ANCHOR_PREFIX,
  EPS_SPACE_PREFIX,
  EPS_SPACE_SIZE,
  INF_ANCHOR_COORD,
  INF_ANCHOR_PREFIX,
  INF_SPACE_PREFIX,
  INF_SPACE_SIZE,
  formatEpsAnchorId,
  formatEpsSpaceId,
  formatInfAnchorId,
  formatInfSpaceId,
  getActiveParentContext,
  getEffectiveSpace,
  getVirtualAnchorEntity,
  hasReservedVirtualPrefix,
  isVirtualSpaceId,
  parseVirtualAnchorId,
  parseVirtualSpaceId,
  type ActiveParentContext,
  type ParsedVirtualSpaceId,
} from './model/virtualSpaces.js';

export { getChannelStates, isGateOpenAt } from './rules/specialTiles.js';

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
