export {
  DEFAULT_LEVEL_TIME_LIMIT_MS,
  createBlankLevel,
  createGateTile,
  createIceTile,
  createOneWayTile,
  createPressurePlateTile,
  createStarterTemplates,
  type BlankLevelOptions,
  type StarterTemplate,
  type StarterTemplateId,
} from './document/templates.js';

export type {
  EditorCommand,
  EditorCommandResult,
  EditorDocument,
  EditorDocumentOptions,
  EditorHistorySnapshot,
} from './document/types.js';

export {
  DEFAULT_MAX_HISTORY,
  applyEditorCommand,
  canRedoEditor,
  canUndoEditor,
  createEditorDocument,
  markEditorClean,
  redoEditor,
  undoEditor,
} from './document/editorDocument.js';

export {
  canonicalizeLevel,
  serializeLevel,
  type SerializeLevelOptions,
  type SerializeLevelResult,
} from './serialization/serialize.js';

export {
  LEVEL_UPCASTERS,
  deserializeLevel,
  migrateLevel,
  type DeserializeLevelErrorCode,
  type DeserializeLevelResult,
  type LevelUpcaster,
  type MigrateLevelErrorCode,
  type MigrateLevelOptions,
  type MigrateLevelResult,
} from './serialization/migrate.js';

export {
  suggestCentralOpeningCells,
  validateForPublish,
  type OpeningCellSuggestion,
  type PublishError,
  type PublishErrorCode,
  type PublishValidationOptions,
  type PublishValidationResult,
} from './validation/publishValidator.js';

export {
  exploreReachableStates,
  solveLevelBfs,
  type BfsSolutionMetrics,
  type BfsSolveResult,
  type BfsSolverOptions,
  type ExploreReachableOptions,
  type ReachableStateSample,
} from './generator/bfsSolver.js';

export {
  generateProceduralLevel,
  type GenerateProceduralLevelOptions,
  type GeneratedProceduralLevel,
} from './generator/proceduralGenerator.js';
