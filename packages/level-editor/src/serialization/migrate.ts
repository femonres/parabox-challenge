import {
  API_PAYLOAD_LIMITS,
  CURRENT_LEVEL_SCHEMA_VERSION,
  LevelDefinitionSchema,
  type Direction,
  type LevelDefinition,
} from '@parabox/shared';
import {
  DIRECTIONS,
  encodeUtf8,
  getBorderCellsForSide,
  getCentralOpeningCell,
} from '@parabox/game-engine';
import { clonePlainValue } from '../document/clone.js';

export type LevelUpcaster = (raw: Record<string, unknown>) => Record<string, unknown>;

export interface MigrateLevelOptions {
  /**
   * Optional custom upcaster table (`fromVersion -> upcaster`).
   * Defaults to the built-in `LEVEL_UPCASTERS` registry.
   */
  readonly upcasters?: Readonly<Record<number, LevelUpcaster>>;
  /**
   * Target schema version to migrate to. Defaults to `CURRENT_LEVEL_SCHEMA_VERSION`.
   */
  readonly targetVersion?: number;
}

export type MigrateLevelErrorCode =
  | 'INVALID_LEVEL_OBJECT'
  | 'MISSING_SCHEMA_VERSION'
  | 'INVALID_SCHEMA_VERSION'
  | 'UNSUPPORTED_FUTURE_SCHEMA_VERSION'
  | 'MISSING_UPCASTER'
  | 'UPCASTER_FAILED';

export type MigrateLevelResult =
  | {
      readonly ok: true;
      readonly data: Record<string, unknown>;
      readonly migratedFromVersion: number;
      readonly migratedToVersion: number;
    }
  | {
      readonly ok: false;
      readonly code: MigrateLevelErrorCode;
      readonly message: string;
    };

export type DeserializeLevelErrorCode =
  | MigrateLevelErrorCode
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_JSON'
  | 'SCHEMA_VALIDATION_FAILED';

export type DeserializeLevelResult =
  | {
      readonly ok: true;
      readonly level: LevelDefinition;
      readonly migratedFromVersion: number;
    }
  | {
      readonly ok: false;
      readonly code: DeserializeLevelErrorCode;
      readonly message: string;
      readonly issues?: ReadonlyArray<string>;
    };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPosObj(value: unknown): value is { x: number; y: number } {
  return (
    isPlainObject(value) &&
    typeof value.x === 'number' &&
    Number.isInteger(value.x) &&
    value.x >= 0 &&
    typeof value.y === 'number' &&
    Number.isInteger(value.y) &&
    value.y >= 0
  );
}

/**
 * Built-in `v1 -> v2` upcaster (ADR-0007 §2.1):
 * - Wraps every space referenced by a v1 container/recursive box in a +2 perimeter wall ring,
 *   shifting interior walls, goals, specialTiles, and entities by `(+1, +1)` and leaving open
 *   only the central cells corresponding to active `openings[side] === true`.
 * - Removes the deprecated `openings` field from container/recursive entities.
 * - Guarantees exactly 1 required `Player Goal` (adds one in the player's space if missing,
 *   and downgrades extras to `required: false` if more than one existed).
 * - Sets `levelSchemaVersion: 2`.
 */
function upcastV1ToV2(raw: Record<string, unknown>): Record<string, unknown> {
  const next = clonePlainValue(raw) as Record<string, unknown>;
  next.levelSchemaVersion = 2;

  const rawSpaces = Array.isArray(next.spaces) ? next.spaces : null;
  const rawEntities = Array.isArray(next.entities) ? next.entities : null;
  if (!rawSpaces || !rawEntities) {
    return next;
  }

  // 1. Aggregate open sides per referenced targetSpaceId and strip `openings`.
  const openSidesByTarget = new Map<string, Set<Direction>>();
  for (const entity of rawEntities) {
    if (!isPlainObject(entity)) continue;
    if (entity.kind !== 'container_box' && entity.kind !== 'recursive_box') continue;

    if (typeof entity.targetSpaceId === 'string') {
      let sideSet = openSidesByTarget.get(entity.targetSpaceId);
      if (!sideSet) {
        sideSet = new Set<Direction>();
        openSidesByTarget.set(entity.targetSpaceId, sideSet);
      }
      if (isPlainObject(entity.openings)) {
        for (const side of DIRECTIONS) {
          if (entity.openings[side] === true) {
            sideSet.add(side);
          }
        }
      }
    }
    delete entity.openings;
  }

  // 2. Wrap every referenced space in a +2 perimeter wall ring and shift interior coordinates.
  const shiftedSpaceIds = new Set<string>();
  for (const space of rawSpaces) {
    if (!isPlainObject(space) || typeof space.spaceId !== 'string') continue;
    const openSides = openSidesByTarget.get(space.spaceId);
    if (!openSides) continue;
    if (
      typeof space.width !== 'number' ||
      !Number.isInteger(space.width) ||
      space.width < 1 ||
      typeof space.height !== 'number' ||
      !Number.isInteger(space.height) ||
      space.height < 1
    ) {
      continue;
    }

    const newWidth = space.width + 2;
    const newHeight = space.height + 2;
    space.width = newWidth;
    space.height = newHeight;
    shiftedSpaceIds.add(space.spaceId);

    const openBorderKeys = new Set<string>();
    for (const side of openSides) {
      const center = getCentralOpeningCell(newWidth, newHeight, side);
      if (center) {
        openBorderKeys.add(`${center.x}:${center.y}`);
      }
    }

    const wallKeys = new Set<string>();
    const nextWalls: Array<{ x: number; y: number }> = [];
    const addWall = (x: number, y: number) => {
      const key = `${x}:${y}`;
      if (!wallKeys.has(key)) {
        wallKeys.add(key);
        nextWalls.push({ x, y });
      }
    };

    for (const side of DIRECTIONS) {
      for (const cell of getBorderCellsForSide(newWidth, newHeight, side)) {
        if (!openBorderKeys.has(`${cell.x}:${cell.y}`)) {
          addWall(cell.x, cell.y);
        }
      }
    }

    if (Array.isArray(space.walls)) {
      for (const wall of space.walls) {
        if (isPosObj(wall)) {
          addWall(wall.x + 1, wall.y + 1);
        }
      }
    }
    space.walls = nextWalls;

    if (Array.isArray(space.goals)) {
      for (const goal of space.goals) {
        if (isPlainObject(goal) && isPosObj(goal.position)) {
          goal.position = { x: goal.position.x + 1, y: goal.position.y + 1 };
        }
      }
    }

    if (Array.isArray(space.specialTiles)) {
      for (const tile of space.specialTiles) {
        if (isPlainObject(tile) && isPosObj(tile.position)) {
          tile.position = { x: tile.position.x + 1, y: tile.position.y + 1 };
        }
      }
    }
  }

  for (const entity of rawEntities) {
    if (!isPlainObject(entity) || typeof entity.spaceId !== 'string') continue;
    if (shiftedSpaceIds.has(entity.spaceId) && isPosObj(entity.position)) {
      entity.position = { x: entity.position.x + 1, y: entity.position.y + 1 };
    }
  }

  // 3. Ensure exactly 1 required Player Goal exists.
  const existingGoalIds = new Set<string>();
  let requiredPlayerGoals = 0;
  for (const space of rawSpaces) {
    if (!isPlainObject(space) || !Array.isArray(space.goals)) continue;
    for (const goal of space.goals) {
      if (!isPlainObject(goal)) continue;
      if (typeof goal.goalId === 'string') {
        existingGoalIds.add(goal.goalId);
      }
      if (goal.kind === 'player' && goal.required === true) {
        if (requiredPlayerGoals === 0) {
          requiredPlayerGoals = 1;
        } else {
          goal.required = false;
        }
      }
    }
  }

  if (requiredPlayerGoals === 0) {
    const player = rawEntities.find(
      (e): e is Record<string, unknown> => isPlainObject(e) && e.kind === 'player',
    );
    const preferredSpaceId =
      player && typeof player.spaceId === 'string'
        ? player.spaceId
        : typeof next.rootSpaceId === 'string'
          ? next.rootSpaceId
          : undefined;
    const targetSpace = rawSpaces.find(
      (s): s is Record<string, unknown> => isPlainObject(s) && s.spaceId === preferredSpaceId,
    );

    if (
      targetSpace &&
      typeof targetSpace.width === 'number' &&
      Number.isInteger(targetSpace.width) &&
      typeof targetSpace.height === 'number' &&
      Number.isInteger(targetSpace.height) &&
      Array.isArray(targetSpace.goals)
    ) {
      const blocked = new Set<string>();
      if (Array.isArray(targetSpace.walls)) {
        for (const w of targetSpace.walls) {
          if (isPosObj(w)) blocked.add(`${w.x}:${w.y}`);
        }
      }
      for (const g of targetSpace.goals) {
        if (isPlainObject(g) && g.required === true && isPosObj(g.position)) {
          blocked.add(`${g.position.x}:${g.position.y}`);
        }
      }
      const playerKey =
        player && isPosObj(player.position) && player.spaceId === targetSpace.spaceId
          ? `${player.position.x}:${player.position.y}`
          : null;

      let chosen: { x: number; y: number } | null = null;
      // Prefer a non-wall, non-required-goal cell not occupied by the player (avoids accidental pre-solved levels).
      for (let y = 0; y < targetSpace.height && !chosen; y += 1) {
        for (let x = 0; x < targetSpace.width && !chosen; x += 1) {
          const key = `${x}:${y}`;
          if (!blocked.has(key) && key !== playerKey) {
            chosen = { x, y };
          }
        }
      }
      if (!chosen && player && isPosObj(player.position)) {
        chosen = { x: player.position.x, y: player.position.y };
      }

      if (chosen) {
        let goalId = 'migrated-player-goal';
        let suffix = 2;
        while (existingGoalIds.has(goalId)) {
          goalId = `migrated-player-goal-${suffix}`;
          suffix += 1;
        }
        targetSpace.goals.push({
          goalId,
          position: chosen,
          kind: 'player',
          requiredColor: null,
          required: true,
        });
      }
    }
  }

  return next;
}

/**
 * Built-in `v2 -> v3` upcaster (ADR-0008 §2):
 * Lossless schema upgrade — all v2 spaces, perimeter openings, entities, and goals remain
 * valid in v3.0.0 (`flipH`/`flipV` default to `false`, new entity kinds and active special tiles
 * are purely additive).
 */
function upcastV2ToV3(raw: Record<string, unknown>): Record<string, unknown> {
  const next = clonePlainValue(raw) as Record<string, unknown>;
  next.levelSchemaVersion = 3;
  return next;
}

/**
 * Registry of sequential schema upcasters (`v -> v + 1`) up to `CURRENT_LEVEL_SCHEMA_VERSION`.
 */
export const LEVEL_UPCASTERS: Readonly<Record<number, LevelUpcaster>> = {
  1: upcastV1ToV2,
  2: upcastV2ToV3,
};

/**
 * Runs sequential schema upcasters (`v -> v + 1`) up to `targetVersion`
 * (defaults to `CURRENT_LEVEL_SCHEMA_VERSION`), never mutating `raw`.
 */
export function migrateLevel(raw: unknown, options?: MigrateLevelOptions): MigrateLevelResult {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      code: 'INVALID_LEVEL_OBJECT',
      message: 'Level payload must be a JSON object',
    };
  }

  const rawVersion = raw.levelSchemaVersion;
  if (rawVersion === undefined) {
    return {
      ok: false,
      code: 'MISSING_SCHEMA_VERSION',
      message: 'Missing required levelSchemaVersion field',
    };
  }
  if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 1) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA_VERSION',
      message: `levelSchemaVersion must be a positive integer (got ${String(rawVersion)})`,
    };
  }

  const targetVersion = options?.targetVersion ?? CURRENT_LEVEL_SCHEMA_VERSION;
  if (!Number.isInteger(targetVersion) || targetVersion < 1) {
    return {
      ok: false,
      code: 'INVALID_SCHEMA_VERSION',
      message: `targetVersion must be a positive integer (got ${String(targetVersion)})`,
    };
  }

  if (rawVersion > targetVersion) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FUTURE_SCHEMA_VERSION',
      message: `Unsupported future levelSchemaVersion ${rawVersion} (maximum supported is ${targetVersion})`,
    };
  }

  const upcasters = options?.upcasters ?? LEVEL_UPCASTERS;
  let current = clonePlainValue(raw) as Record<string, unknown>;
  let currentVersion = rawVersion;

  while (currentVersion < targetVersion) {
    const upcaster = upcasters[currentVersion];
    if (typeof upcaster !== 'function') {
      return {
        ok: false,
        code: 'MISSING_UPCASTER',
        message: `No upcaster registered to migrate levelSchemaVersion ${currentVersion} -> ${currentVersion + 1}`,
      };
    }

    let next: unknown;
    try {
      next = upcaster(current);
    } catch (err) {
      return {
        ok: false,
        code: 'UPCASTER_FAILED',
        message: `Upcaster v${currentVersion} -> v${currentVersion + 1} threw: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    if (!isPlainObject(next) || next.levelSchemaVersion !== currentVersion + 1) {
      return {
        ok: false,
        code: 'UPCASTER_FAILED',
        message: `Upcaster v${currentVersion} -> v${currentVersion + 1} did not return a valid object with levelSchemaVersion ${currentVersion + 1}`,
      };
    }

    current = next;
    currentVersion += 1;
  }

  return {
    ok: true,
    data: current,
    migratedFromVersion: rawVersion,
    migratedToVersion: currentVersion,
  };
}

/**
 * Safely parses (if string), enforces the 256 KB UTF-8 limit, runs `migrateLevel`,
 * and validates the result against `LevelDefinitionSchema` without throwing.
 */
export function deserializeLevel(
  input: string | unknown,
  options?: MigrateLevelOptions,
): DeserializeLevelResult {
  let raw: unknown = input;

  if (typeof input === 'string') {
    const byteLength = encodeUtf8(input).byteLength;
    const maxBytes = API_PAYLOAD_LIMITS.levelJsonBytes;
    if (byteLength > maxBytes) {
      return {
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Level JSON payload is ${byteLength} bytes, exceeding limit of ${maxBytes} bytes`,
      };
    }

    try {
      raw = JSON.parse(input) as unknown;
    } catch (err) {
      return {
        ok: false,
        code: 'INVALID_JSON',
        message: `Malformed level JSON: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  const migrated = migrateLevel(raw, options);
  if (!migrated.ok) {
    return {
      ok: false,
      code: migrated.code,
      message: migrated.message,
    };
  }

  const parsed = LevelDefinitionSchema.safeParse(migrated.data);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'SCHEMA_VALIDATION_FAILED',
      message: 'Level failed schema validation after migration',
      issues: parsed.error.issues.map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join('.') : '<root>';
        return `${path}: ${issue.message}`;
      }),
    };
  }

  return {
    ok: true,
    level: parsed.data,
    migratedFromVersion: migrated.migratedFromVersion,
  };
}
