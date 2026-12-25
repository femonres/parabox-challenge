import { describe, expect, it } from 'vitest';
import {
  REPLAY_STORAGE_LIMITS,
  ReplayCheckpointSchema,
  ReplayFailureReasonSchema,
  ReplayFinalResultSchema,
  ReplayPayloadSchema,
  ReplayVerificationResultSchema,
  StoredReplayEnvelopeSchema,
  VerifyReplayOptionsSchema,
} from '../index.js';

const HASH_A = '0'.repeat(64);
const HASH_B = 'f'.repeat(64);

describe('@parabox/shared — replay & verification schemas', () => {
  it('enforces checkpoint interval multiples of 25', () => {
    const validCp = {
      moveSeq: 25,
      moveCount: 25,
      undoCount: 1,
      stateHash: HASH_A,
      entitiesSnapshot: [
        { entityId: 'p1', spaceId: 'root', x: 2, y: 2, containmentStack: [] },
      ],
    };

    expect(ReplayCheckpointSchema.safeParse(validCp).success).toBe(true);
    expect(ReplayCheckpointSchema.safeParse({ ...validCp, moveSeq: 24 }).success).toBe(false);
    expect(ReplayCheckpointSchema.safeParse({ ...validCp, moveSeq: 0 }).success).toBe(false);
  });

  it('enforces solved/status consistency in ReplayFinalResultSchema', () => {
    expect(
      ReplayFinalResultSchema.safeParse({
        solved: true,
        status: 'solved',
        finalStateHash: HASH_B,
      }).success,
    ).toBe(true);

    expect(
      ReplayFinalResultSchema.safeParse({
        solved: true,
        status: 'playing',
        finalStateHash: HASH_B,
      }).success,
    ).toBe(false);
  });

  it('validates ReplayPayloadSchema and VerifyReplayOptionsSchema with expectedModeConfig', () => {
    const payload = {
      replayFormatVersion: 1,
      levelId: 'lvl-1',
      levelVersionId: '550e8400-e29b-41d4-a716-446655440000',
      levelSchemaVersion: 3,
      engineRulesVersion: '3.0.0',
      modeConfig: { mode: 'competitive', maxUndoCount: 10 },
      initialStateHash: HASH_A,
      inputs: [{ type: 'move', direction: 'RIGHT' }],
      stepHashes: [HASH_B],
      checkpoints: [],
      finalResult: { solved: true, status: 'solved', finalStateHash: HASH_B },
      moveCount: 1,
      undoCount: 0,
      executionTimeMs: 4200,
    };

    expect(ReplayPayloadSchema.safeParse(payload).success).toBe(true);
    expect(
      VerifyReplayOptionsSchema.safeParse({
        expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
        maxInputs: 20_000,
      }).success,
    ).toBe(true);
  });

  it('enumerates all 16 ReplayFailureReason codes and verifies ReplayVerificationResultSchema', () => {
    expect(ReplayFailureReasonSchema.options).toHaveLength(16);
    expect(ReplayFailureReasonSchema.safeParse('MODE_CONFIG_MISMATCH').success).toBe(true);

    expect(
      ReplayVerificationResultSchema.safeParse({
        valid: true,
        solved: true,
        status: 'solved',
        finalStateHash: HASH_B,
        moveCount: 55,
        undoCount: 3,
        validatedMoveSeqs: 55,
        validatedCheckpoints: 2,
      }).success,
    ).toBe(true);

    expect(
      ReplayVerificationResultSchema.safeParse({
        valid: false,
        reason: 'MODE_CONFIG_MISMATCH',
      }).success,
    ).toBe(true);
  });

  it('validates StoredReplayEnvelopeSchema gzip/zstd codecs and byte bounds (AR-03/DB-01)', () => {
    expect(
      StoredReplayEnvelopeSchema.safeParse({
        codec: 'zstd',
        uncompressedBytes: 120_000,
        compressedBytes: 18_500,
        replayFormatVersion: 1,
        engineRulesVersion: '3.0.0',
        finalStateHash: HASH_B,
      }).success,
    ).toBe(true);

    expect(
      StoredReplayEnvelopeSchema.safeParse({
        codec: 'gzip',
        uncompressedBytes: REPLAY_STORAGE_LIMITS.maxUncompressedBytes + 1,
        compressedBytes: 10_000,
        replayFormatVersion: 1,
        engineRulesVersion: '3.0.0',
        finalStateHash: HASH_B,
      }).success,
    ).toBe(false);

    expect(
      StoredReplayEnvelopeSchema.safeParse({
        codec: 'gzip',
        uncompressedBytes: 600_000,
        compressedBytes: REPLAY_STORAGE_LIMITS.maxCompressedBytes + 1,
        replayFormatVersion: 1,
        engineRulesVersion: '3.0.0',
        finalStateHash: HASH_B,
      }).success,
    ).toBe(false);
  });
});
