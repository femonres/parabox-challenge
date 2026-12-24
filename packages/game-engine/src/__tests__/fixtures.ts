import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  type Direction,
  type EntityDefinition,
  type GoalDefinition,
  type GridPos,
  type LevelDefinition,
  type SpaceDefinition,
} from '@parabox/shared';
import { getBorderCellsForSide, getCentralOpeningCell } from '../model/geometry.js';

export function makeBoxGoal(goalId: string, x: number, y: number, required = true): GoalDefinition {
  return { goalId, position: { x, y }, kind: 'box', requiredColor: null, required };
}

export function makePlayerGoal(
  goalId: string,
  x: number,
  y: number,
  required = true,
): GoalDefinition {
  return { goalId, position: { x, y }, kind: 'player', requiredColor: null, required };
}

export function makeColoredGoal(
  goalId: string,
  x: number,
  y: number,
  requiredColor: string,
  required = true,
): GoalDefinition {
  return { goalId, position: { x, y }, kind: 'colored', requiredColor, required };
}

/**
 * Generates perimeter walls for `width x height`, leaving open either:
 * - all central cells of `openSides` (when odd), or
 * - exact coordinates in `openCells`.
 */
export function makePerimeterWalls(
  width: number,
  height: number,
  options: {
    readonly openSides?: ReadonlyArray<Direction>;
    readonly openCells?: ReadonlyArray<GridPos>;
    readonly extraWalls?: ReadonlyArray<GridPos>;
  } = {},
): GridPos[] {
  const openSet = new Set<string>();
  for (const side of options.openSides ?? []) {
    const center = getCentralOpeningCell(width, height, side);
    if (center) {
      openSet.add(`${center.x}:${center.y}`);
    }
  }
  for (const cell of options.openCells ?? []) {
    openSet.add(`${cell.x}:${cell.y}`);
  }

  const wallSet = new Set<string>();
  const walls: GridPos[] = [];
  const pushWall = (x: number, y: number) => {
    const key = `${x}:${y}`;
    if (!openSet.has(key) && !wallSet.has(key)) {
      wallSet.add(key);
      walls.push({ x, y });
    }
  };

  for (const side of ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const) {
    for (const cell of getBorderCellsForSide(width, height, side)) {
      pushWall(cell.x, cell.y);
    }
  }
  for (const extra of options.extraWalls ?? []) {
    pushWall(extra.x, extra.y);
  }
  return walls;
}

export function makeSpace(
  spaceId: string,
  width: number,
  height: number,
  overrides: Partial<Pick<SpaceDefinition, 'walls' | 'goals' | 'specialTiles' | 'themeColor'>> = {},
): SpaceDefinition {
  return {
    spaceId,
    width,
    height,
    walls: overrides.walls ?? [],
    goals: overrides.goals ?? [],
    specialTiles: overrides.specialTiles ?? [],
    ...(overrides.themeColor !== undefined ? { themeColor: overrides.themeColor } : {}),
  };
}

export function makeLevel(
  levelId: string,
  spaces: SpaceDefinition[],
  entities: EntityDefinition[],
  overrides: Partial<
    Pick<
      LevelDefinition,
      'rootSpaceId' | 'title' | 'category' | 'solvabilityStatus' | 'defaultTimeLimitMs' | 'limits'
    >
  > = {},
): LevelDefinition {
  return {
    levelId,
    levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
    title: overrides.title ?? `Test ${levelId}`,
    category: overrides.category ?? 'community',
    solvabilityStatus: overrides.solvabilityStatus ?? 'unverified',
    defaultTimeLimitMs: overrides.defaultTimeLimitMs ?? 120_000,
    rootSpaceId: overrides.rootSpaceId ?? spaces[0]!.spaceId,
    ...(overrides.limits !== undefined ? { limits: overrides.limits } : {}),
    spaces,
    entities,
  };
}

export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Map) {
    for (const [k, v] of value.entries()) {
      deepFreeze(k);
      deepFreeze(v);
    }
    return Object.freeze(value);
  }
  if (value instanceof Set) {
    for (const v of value.values()) {
      deepFreeze(v);
    }
    return Object.freeze(value);
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    const prop = (value as Record<string, unknown>)[key];
    deepFreeze(prop);
  }
  return Object.freeze(value);
}
