import { API_PAYLOAD_LIMITS, type LevelDefinition } from '@parabox/shared';
import { canonicalJsonValue, compareBinaryStrings, encodeUtf8 } from '@parabox/game-engine';
import { cloneEntity, cloneGoal, cloneLimits, clonePos } from '../document/clone.js';

export interface SerializeLevelOptions {
  readonly pretty?: boolean;
}

export type SerializeLevelResult =
  | {
      readonly ok: true;
      readonly json: string;
      readonly byteLength: number;
      readonly level: LevelDefinition;
    }
  | {
      readonly ok: false;
      readonly code: 'LEVEL_TOO_LARGE' | 'SERIALIZATION_FAILED';
      readonly message: string;
      readonly byteLength?: number;
      readonly maxBytes?: number;
    };

/**
 * Returns a detached, canonically ordered copy of `level` using binary UTF-16
 * code-unit ordering (`compareBinaryStrings`, never `localeCompare`).
 *
 * Preserves duplicate walls and LIFO `initialContainmentStack` order intentionally
 * so structural validation and runtime semantics remain unaltered.
 */
export function canonicalizeLevel(level: LevelDefinition): LevelDefinition {
  const orderedSpaces = [...level.spaces]
    .sort((a, b) => compareBinaryStrings(a.spaceId, b.spaceId))
    .map((space) => ({
      spaceId: space.spaceId,
      width: space.width,
      height: space.height,
      walls: [...space.walls]
        .sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x))
        .map(clonePos),
      goals: [...space.goals]
        .sort((a, b) => compareBinaryStrings(a.goalId, b.goalId))
        .map(cloneGoal),
      specialTiles: [...space.specialTiles]
        .sort((a, b) => compareBinaryStrings(a.tileId, b.tileId))
        .map((tile) => ({
          tileId: tile.tileId,
          position: clonePos(tile.position),
          tileType: tile.tileType,
          config: canonicalJsonValue(tile.config) as Record<string, unknown>,
        })),
      ...(space.themeColor !== undefined ? { themeColor: space.themeColor } : {}),
    }));

  const orderedEntities = [...level.entities]
    .sort((a, b) => compareBinaryStrings(a.entityId, b.entityId))
    .map(cloneEntity);

  const canonicalLimits =
    level.limits !== undefined
      ? (canonicalJsonValue(cloneLimits(level.limits)) as LevelDefinition['limits'])
      : undefined;

  return {
    levelId: level.levelId,
    levelSchemaVersion: level.levelSchemaVersion,
    title: level.title,
    category: level.category,
    solvabilityStatus: level.solvabilityStatus,
    defaultTimeLimitMs: level.defaultTimeLimitMs,
    rootSpaceId: level.rootSpaceId,
    ...(canonicalLimits !== undefined ? { limits: canonicalLimits } : {}),
    spaces: orderedSpaces,
    entities: orderedEntities,
  };
}

/**
 * Serializes a canonically ordered `LevelDefinition` to UTF-8 JSON and verifies
 * that its byte size does not exceed `API_PAYLOAD_LIMITS.levelJsonBytes` (256 KB),
 * using `@parabox/game-engine`'s pure `encodeUtf8`.
 */
export function serializeLevel(
  level: LevelDefinition,
  options?: SerializeLevelOptions,
): SerializeLevelResult {
  let canonical: LevelDefinition;
  let json: string;
  try {
    canonical = canonicalizeLevel(level);
    json = JSON.stringify(canonical, null, options?.pretty ? 2 : undefined);
  } catch (err) {
    return {
      ok: false,
      code: 'SERIALIZATION_FAILED',
      message: `Failed to serialize level: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const byteLength = encodeUtf8(json).byteLength;
  const maxBytes = API_PAYLOAD_LIMITS.levelJsonBytes;
  if (byteLength > maxBytes) {
    return {
      ok: false,
      code: 'LEVEL_TOO_LARGE',
      message: `Serialized level is ${byteLength} bytes, exceeding limit of ${maxBytes} bytes`,
      byteLength,
      maxBytes,
    };
  }

  return {
    ok: true,
    json,
    byteLength,
    level: canonical,
  };
}
