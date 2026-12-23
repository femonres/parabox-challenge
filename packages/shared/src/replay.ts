import * as z from 'zod';
import { CHECKPOINT_INTERVAL, REPLAY_STORAGE_LIMITS } from './constants.js';
import { EngineActionSchema, RejectionReasonSchema } from './engine.js';
import { PartialEngineLimitsSchema } from './level.js';
import {
  EngineModeSchema,
  EngineStatusSchema,
  EntityIdSchema,
  InstanceIdSchema,
  NonEmptyIdSchema,
  ReplayCompressionCodecSchema,
  SemVerSchema,
  Sha256HexSchema,
  SpaceIdSchema,
} from './primitives.js';

export const ReplayInputSchema = EngineActionSchema;

export const CanonicalEntitySnapshotSchema = z.strictObject({
  entityId: EntityIdSchema,
  spaceId: SpaceIdSchema,
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  containmentStack: z.array(InstanceIdSchema),
});

export const ReplayCheckpointSchema = z.strictObject({
  moveSeq: z
    .number()
    .int()
    .positive()
    .refine(
      (n) => n % CHECKPOINT_INTERVAL === 0,
      `moveSeq must be a positive multiple of ${CHECKPOINT_INTERVAL}`,
    ),
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  stateHash: Sha256HexSchema,
  entitiesSnapshot: z.array(CanonicalEntitySnapshotSchema),
});

export const ReplayFinalResultSchema = z
  .strictObject({
    solved: z.boolean(),
    status: EngineStatusSchema,
    finalStateHash: Sha256HexSchema,
  })
  .superRefine((res, ctx) => {
    if ((res.status === 'solved') !== res.solved) {
      ctx.addIssue({
        code: 'custom',
        path: ['solved'],
        message: 'solved boolean must match status === "solved"',
      });
    }
  });

export const ReplayModeConfigSchema = z.strictObject({
  mode: EngineModeSchema,
  maxUndoCount: z.number().int().nonnegative().optional(),
});

export const ReplayPayloadSchema = z.strictObject({
  replayFormatVersion: z.number().int().positive(),
  levelId: NonEmptyIdSchema,
  levelVersionId: z.uuid().optional(),
  levelSchemaVersion: z.number().int().positive(),
  engineRulesVersion: SemVerSchema,
  modeConfig: ReplayModeConfigSchema,
  initialStateHash: Sha256HexSchema,
  inputs: z.array(ReplayInputSchema).max(REPLAY_STORAGE_LIMITS.maxInputsDefault),
  stepHashes: z.array(Sha256HexSchema),
  checkpoints: z.array(ReplayCheckpointSchema),
  finalResult: ReplayFinalResultSchema,
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  executionTimeMs: z.number().int().nonnegative(),
});

export const VerifyReplayOptionsSchema = z.strictObject({
  expectedModeConfig: ReplayModeConfigSchema.optional(),
  limits: PartialEngineLimitsSchema.optional(),
  maxInputs: z.number().int().positive().optional(),
});

export const ReplayFailureReasonSchema = z.enum([
  'UNSUPPORTED_REPLAY_FORMAT',
  'INCOMPATIBLE_ENGINE_VERSION',
  'LEVEL_MISMATCH',
  'MODE_CONFIG_MISMATCH',
  'INVALID_LEVEL',
  'INPUT_LIMIT_EXCEEDED',
  'INITIAL_HASH_MISMATCH',
  'INVALID_INPUT_IN_REPLAY',
  'STEP_HASH_MISMATCH',
  'STEP_HASH_COUNT_MISMATCH',
  'INVALID_CHECKPOINT_SCHEDULE',
  'CHECKPOINT_MISMATCH',
  'CHECKPOINT_COUNT_MISMATCH',
  'COUNTER_MISMATCH',
  'FINAL_STATUS_MISMATCH',
  'FINAL_HASH_MISMATCH',
]);

export const ReplayVerificationResultSchema = z.discriminatedUnion('valid', [
  z.strictObject({
    valid: z.literal(true),
    solved: z.boolean(),
    status: EngineStatusSchema,
    finalStateHash: Sha256HexSchema,
    moveCount: z.number().int().nonnegative(),
    undoCount: z.number().int().nonnegative(),
    validatedMoveSeqs: z.number().int().nonnegative(),
    validatedCheckpoints: z.number().int().nonnegative(),
  }),
  z.strictObject({
    valid: z.literal(false),
    reason: ReplayFailureReasonSchema,
    failedInputIndex: z.number().int().nonnegative().optional(),
    failedMoveSeq: z.number().int().positive().optional(),
    rejectedReason: RejectionReasonSchema.optional(),
    expectedHash: Sha256HexSchema.optional(),
    actualHash: Sha256HexSchema.optional(),
  }),
]);

export const StoredReplayEnvelopeSchema = z.strictObject({
  codec: ReplayCompressionCodecSchema,
  uncompressedBytes: z
    .number()
    .int()
    .positive()
    .max(REPLAY_STORAGE_LIMITS.maxUncompressedBytes),
  compressedBytes: z
    .number()
    .int()
    .positive()
    .max(REPLAY_STORAGE_LIMITS.maxCompressedBytes),
  replayFormatVersion: z.number().int().positive(),
  engineRulesVersion: SemVerSchema,
  finalStateHash: Sha256HexSchema,
});

export type ReplayInput = z.infer<typeof ReplayInputSchema>;
export type CanonicalEntitySnapshot = z.infer<typeof CanonicalEntitySnapshotSchema>;
export type ReplayCheckpoint = z.infer<typeof ReplayCheckpointSchema>;
export type ReplayFinalResult = z.infer<typeof ReplayFinalResultSchema>;
export type ReplayModeConfig = z.infer<typeof ReplayModeConfigSchema>;
export type ReplayPayload = z.infer<typeof ReplayPayloadSchema>;
export type VerifyReplayOptions = z.infer<typeof VerifyReplayOptionsSchema>;
export type ReplayFailureReason = z.infer<typeof ReplayFailureReasonSchema>;
export type ReplayVerificationResult = z.infer<typeof ReplayVerificationResultSchema>;
export type StoredReplayEnvelope = z.infer<typeof StoredReplayEnvelopeSchema>;
