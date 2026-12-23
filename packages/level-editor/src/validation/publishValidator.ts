import {
  API_PAYLOAD_LIMITS,
  LevelDefinitionSchema,
  ReplayPayloadSchema,
  type Direction,
  type GridPos,
  type LevelCategory,
  type LevelDefinition,
  type LevelValidationResult,
  type PartialEngineLimits,
  type ReplayFailureReason,
  type ReplayModeConfig,
  type ReplayPayload,
  type ReplayVerificationResult,
  type SolvabilityStatus,
  type SpaceDefinition,
  type ValidationIssue,
} from '@parabox/shared';
import {
  DIRECTIONS,
  getCentralOpeningCell,
  isSideLengthOddForDirection,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import { serializeLevel } from '../serialization/serialize.js';

export interface OpeningCellSuggestion {
  readonly side: Direction;
  readonly oddSide: boolean;
  readonly sideLength: number;
  readonly cell: GridPos | null;
}

export type PublishErrorCode =
  | 'SCHEMA_VALIDATION_FAILED'
  | 'LEVEL_TOO_LARGE'
  | 'OFFICIAL_SOLVABILITY_REQUIRED'
  | 'COMPETITIVE_REPLAY_REQUIRED'
  | 'VERIFICATION_REPLAY_INVALID'
  | 'VERIFICATION_REPLAY_NOT_SOLVED';

export interface PublishError {
  readonly code: PublishErrorCode;
  readonly message: string;
  readonly path?: string;
  readonly replayReason?: ReplayFailureReason;
}

export interface PublishValidationOptions {
  readonly limits?: PartialEngineLimits;
  readonly verificationReplay?: ReplayPayload;
  readonly expectedModeConfig?: ReplayModeConfig;
  readonly markAuthorTested?: boolean;
  readonly manualValidationDocumented?: boolean;
  readonly enableCompetitiveRanking?: boolean;
}

export interface PublishValidationResult {
  readonly publishable: boolean;
  readonly structural: LevelValidationResult;
  readonly serializedBytes: number;
  readonly maxSerializedBytes: number;
  readonly effectiveCategory: LevelCategory;
  readonly effectiveSolvabilityStatus: SolvabilityStatus;
  readonly competitiveEligible: boolean;
  readonly replayVerification?: ReplayVerificationResult;
  readonly errors: ReadonlyArray<PublishError>;
  readonly warnings: ReadonlyArray<ValidationIssue>;
}

/**
 * Helper for UI layers (`apps/web`) to highlight which sides of a space are odd
 * and where each central opening cell sits without duplicating GR-03 geometry rules.
 */
export function suggestCentralOpeningCells(
  space: Pick<SpaceDefinition, 'width' | 'height'>,
): ReadonlyArray<OpeningCellSuggestion> {
  return DIRECTIONS.map((side) => {
    const sideLength = side === 'UP' || side === 'DOWN' ? space.width : space.height;
    const oddSide = isSideLengthOddForDirection(space.width, space.height, side);
    const cell = getCentralOpeningCell(space.width, space.height, side);
    return {
      side,
      oddSide,
      sideLength,
      cell,
    };
  });
}

/**
 * Performs structural validation (GR-09 7 rules), serialized UTF-8 byte budget check (256 KB),
 * optional/required replay verification via `verifyReplay`, and 3-category solvability policy
 * (`community`, `official`, `competitive`).
 *
 * Anti-cheat: never trusts client-supplied `level.solvabilityStatus`; computes
 * `effectiveSolvabilityStatus` strictly from verification results and explicit options.
 */
export function validateForPublish(
  level: LevelDefinition,
  options?: PublishValidationOptions,
): PublishValidationResult {
  const maxSerializedBytes = API_PAYLOAD_LIMITS.levelJsonBytes;
  const errors: PublishError[] = [];

  const schemaCheck = LevelDefinitionSchema.safeParse(level);
  if (!schemaCheck.success) {
    for (const issue of schemaCheck.error.issues) {
      errors.push({
        code: 'SCHEMA_VALIDATION_FAILED',
        message: issue.message,
        ...(issue.path.length > 0 ? { path: issue.path.join('.') } : {}),
      });
    }
  }

  const structural: LevelValidationResult = schemaCheck.success
    ? validateLevel(level, options?.limits)
    : {
        valid: false,
        errors: [],
        warnings: [],
        metrics: {
          spaceCount: Array.isArray(level?.spaces) ? level.spaces.length : 0,
          entityCount: Array.isArray(level?.entities) ? level.entities.length : 0,
          maxAcyclicDepth: 0,
          cyclicSpaceIds: [],
        },
      };

  let serializedBytes = 0;
  if (schemaCheck.success) {
    const serialized = serializeLevel(level);
    if (serialized.ok) {
      serializedBytes = serialized.byteLength;
    } else {
      serializedBytes = serialized.byteLength ?? 0;
      errors.push({
        code: serialized.code === 'LEVEL_TOO_LARGE' ? 'LEVEL_TOO_LARGE' : 'SCHEMA_VALIDATION_FAILED',
        message: serialized.message,
      });
    }
  }

  let replayVerification: ReplayVerificationResult | undefined;
  let replayVerifiedSolved = false;

  if (options?.verificationReplay !== undefined) {
    const replaySchemaCheck = ReplayPayloadSchema.safeParse(options.verificationReplay);
    if (!replaySchemaCheck.success) {
      errors.push({
        code: 'VERIFICATION_REPLAY_INVALID',
        message: `Verification replay failed schema validation: ${replaySchemaCheck.error.issues[0]?.message ?? 'unknown'}`,
        path: 'verificationReplay',
      });
    } else if (schemaCheck.success) {
      replayVerification = verifyReplay(level, replaySchemaCheck.data, {
        ...(options.expectedModeConfig !== undefined
          ? { expectedModeConfig: options.expectedModeConfig }
          : {}),
        ...(options.limits !== undefined ? { limits: options.limits } : {}),
      });
      if (!replayVerification.valid) {
        errors.push({
          code: 'VERIFICATION_REPLAY_INVALID',
          message: `Verification replay failed with reason "${replayVerification.reason}"`,
          path: 'verificationReplay',
          replayReason: replayVerification.reason,
        });
      } else if (!replayVerification.solved) {
        errors.push({
          code: 'VERIFICATION_REPLAY_NOT_SOLVED',
          message: 'Verification replay is valid but does not reach a solved state',
          path: 'verificationReplay',
        });
      } else {
        replayVerifiedSolved = true;
      }
    }
  }

  const effectiveCategory: LevelCategory = schemaCheck.success ? level.category : 'community';
  const requiresCompetitiveReplay =
    effectiveCategory === 'competitive' || options?.enableCompetitiveRanking === true;

  if (requiresCompetitiveReplay) {
    if (options?.verificationReplay === undefined) {
      errors.push({
        code: 'COMPETITIVE_REPLAY_REQUIRED',
        message:
          'Competitive levels (or levels enabling competitive ranking) require a valid solved verificationReplay',
        path: 'verificationReplay',
      });
    }
  } else if (effectiveCategory === 'official') {
    if (options?.verificationReplay === undefined && options?.manualValidationDocumented !== true) {
      errors.push({
        code: 'OFFICIAL_SOLVABILITY_REQUIRED',
        message:
          'Official levels require either a valid solved verificationReplay or manualValidationDocumented: true',
        path: 'solvabilityStatus',
      });
    }
  }

  let effectiveSolvabilityStatus: SolvabilityStatus;
  if (replayVerifiedSolved) {
    effectiveSolvabilityStatus = 'verified';
  } else if (
    (effectiveCategory === 'community' && options?.markAuthorTested === true) ||
    (effectiveCategory === 'official' && options?.manualValidationDocumented === true) ||
    (effectiveCategory === 'competitive' && options?.markAuthorTested === true)
  ) {
    effectiveSolvabilityStatus = 'author_tested';
  } else {
    effectiveSolvabilityStatus = 'unverified';
  }

  const publishable = schemaCheck.success && structural.valid && errors.length === 0;
  const competitiveEligible =
    schemaCheck.success &&
    structural.valid &&
    errors.length === 0 &&
    effectiveSolvabilityStatus === 'verified';

  return {
    publishable,
    structural,
    serializedBytes,
    maxSerializedBytes,
    effectiveCategory,
    effectiveSolvabilityStatus,
    competitiveEligible,
    ...(replayVerification !== undefined ? { replayVerification } : {}),
    errors,
    warnings: structural.warnings,
  };
}
