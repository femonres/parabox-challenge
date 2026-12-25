import { gzipSync, zstdCompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { API_PAYLOAD_LIMITS, type LevelDefinition } from '@parabox/shared';
import { buildReplayFromInputs } from '@parabox/game-engine';
import {
  ApiError,
  CreatedIdCursorSchema,
  LeaderboardCursorSchema,
  compressReplayPayload,
  decodeCursor,
  decompressReplayPayload,
  encodeCursor,
} from '../index.js';

const SIMPLE_LEVEL: LevelDefinition = {
  levelId: 'comp-test-level',
  levelSchemaVersion: 3,
  title: 'Compression Test Level',
  category: 'official',
  solvabilityStatus: 'verified',
  defaultTimeLimitMs: 120000,
  rootSpaceId: 'root',
  spaces: [
    {
      spaceId: 'root',
      width: 5,
      height: 5,
      themeColor: 'slate',
      walls: [],
      goals: [
        {
          goalId: 'g1',
          position: { x: 3, y: 2 },
          kind: 'box',
          requiredColor: null,
          required: true,
        },
        {
          goalId: 'g_player',
          position: { x: 2, y: 2 },
          kind: 'player',
          requiredColor: null,
          required: true,
        },
      ],
      specialTiles: [],
    },
  ],
  entities: [
    { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
    { entityId: 'box_1', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
  ],
};

describe('compression and cursor helpers', () => {
  it('round-trips replay payloads with gzip and zstd', async () => {
    const replay = buildReplayFromInputs(
      SIMPLE_LEVEL,
      { mode: 'competitive', maxUndoCount: 10 },
      [{ type: 'move', direction: 'RIGHT' }],
    );

    for (const codec of ['gzip', 'zstd'] as const) {
      const compressed = await compressReplayPayload(replay, codec);
      expect(compressed.codec).toBe(codec);
      expect(compressed.compressedBytes).toBe(compressed.bytes.byteLength);
      expect(compressed.uncompressedBytes).toBe(Buffer.byteLength(JSON.stringify(replay), 'utf8'));

      const decompressed = await decompressReplayPayload(compressed.bytes, codec);
      expect(JSON.parse(decompressed.toString('utf8'))).toEqual(replay);
    }
  });

  it('rejects gzip and zstd zip bombs exceeding 2 MB uncompressed with 413', async () => {
    const bombSource = Buffer.alloc(API_PAYLOAD_LIMITS.replayUncompressedBytes + 1024 * 1024, 0x41);
    const gzipBomb = gzipSync(bombSource);
    const zstdBomb = zstdCompressSync(bombSource);

    expect(gzipBomb.byteLength).toBeLessThan(API_PAYLOAD_LIMITS.replayCompressedBytes);
    expect(zstdBomb.byteLength).toBeLessThan(API_PAYLOAD_LIMITS.replayCompressedBytes);

    await expect(decompressReplayPayload(gzipBomb, 'gzip')).rejects.toMatchObject({
      name: 'ApiError',
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });

    await expect(decompressReplayPayload(zstdBomb, 'zstd')).rejects.toMatchObject({
      name: 'ApiError',
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('rejects compressed payloads exceeding 512 KB with 413', async () => {
    const oversizedCompressed = Buffer.alloc(API_PAYLOAD_LIMITS.replayCompressedBytes + 1, 0x01);

    await expect(decompressReplayPayload(oversizedCompressed, 'gzip')).rejects.toBeInstanceOf(
      ApiError,
    );
    await expect(decompressReplayPayload(oversizedCompressed, 'gzip')).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
    await expect(decompressReplayPayload(oversizedCompressed, 'zstd')).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('rejects corrupted compressed payloads with 400 VALIDATION_ERROR', async () => {
    const garbage = Buffer.from('not-a-valid-compressed-stream', 'utf8');
    await expect(decompressReplayPayload(garbage, 'gzip')).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
    await expect(decompressReplayPayload(garbage, 'zstd')).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('round-trips Base64URL cursors and rejects malformed or cross-schema tokens', () => {
    const createdCursor = {
      k: 'ci' as const,
      createdAt: '2026-12-20T12:00:14.500Z',
      id: '55555555-5555-4555-8555-555555555501',
    };
    const token = encodeCursor(createdCursor);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(token, CreatedIdCursorSchema)).toEqual(createdCursor);

    const lbCursor = {
      k: 'lb' as const,
      moveCount: 6,
      durationMs: 14500,
      solutionId: '88888888-8888-4888-8888-888888888801',
    };
    const lbToken = encodeCursor(lbCursor);
    expect(decodeCursor(lbToken, LeaderboardCursorSchema)).toEqual(lbCursor);

    // Cross-endpoint cursor reuse must fail
    expect(() => decodeCursor(lbToken, CreatedIdCursorSchema)).toThrowError(ApiError);
    expect(() => decodeCursor('not!valid!cursor', CreatedIdCursorSchema)).toThrowError(ApiError);
    expect(() =>
      decodeCursor(Buffer.from('{"k":"ci"}').toString('base64url'), CreatedIdCursorSchema),
    ).toThrowError(ApiError);
    expect(() => decodeCursor('a'.repeat(513), CreatedIdCursorSchema)).toThrowError(ApiError);
    expect(() => decodeCursor(`${token}=`, CreatedIdCursorSchema)).toThrowError(ApiError);
  });
});
