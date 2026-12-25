import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  type ColorId,
  type Direction,
  type EngineLimits,
  type EntityDefinition,
  type GoalDefinition,
  type GridPos,
  type LevelCategory,
  type LevelDefinition,
  type SolvabilityStatus,
  type SpaceDefinition,
  type SpecialTileDefinition,
} from '@parabox/shared';
import { getBorderCellsForSide, getCentralOpeningCell } from '@parabox/game-engine';

/**
 * Generates perimeter walls for `width x height`, leaving open either:
 * - central cells of `openSides` (when the side length is odd), or
 * - explicit coordinates in `openCells`.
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
  const pushWall = (x: number, y: number): void => {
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
  options?: {
    readonly walls?: ReadonlyArray<GridPos>;
    readonly goals?: ReadonlyArray<GoalDefinition>;
    readonly specialTiles?: ReadonlyArray<SpecialTileDefinition>;
    readonly themeColor?: ColorId | null;
  },
): SpaceDefinition {
  return {
    spaceId,
    width,
    height,
    walls: options?.walls ? [...options.walls] : [],
    goals: options?.goals ? [...options.goals] : [],
    specialTiles: options?.specialTiles ? [...options.specialTiles] : [],
    ...(options?.themeColor !== undefined ? { themeColor: options.themeColor } : {}),
  };
}

export function makeGoal(
  goalId: string,
  x: number,
  y: number,
  kind: GoalDefinition['kind'],
  options?: {
    readonly requiredColor?: ColorId | null;
    readonly required?: boolean;
  },
): GoalDefinition {
  return {
    goalId,
    position: { x, y },
    kind,
    requiredColor: options?.requiredColor ?? null,
    required: options?.required ?? true,
  };
}

export function makePlayer(
  spaceId: string,
  x: number,
  y: number,
  options?: {
    readonly entityId?: string;
    readonly initialContainmentStack?: ReadonlyArray<string>;
  },
): EntityDefinition {
  return {
    entityId: options?.entityId ?? 'player-1',
    kind: 'player',
    spaceId,
    position: { x, y },
    ...(options?.initialContainmentStack !== undefined
      ? { initialContainmentStack: [...options.initialContainmentStack] }
      : {}),
  };
}

export function makeSolidBox(
  entityId: string,
  spaceId: string,
  x: number,
  y: number,
  initialContainmentStack?: ReadonlyArray<string>,
): EntityDefinition {
  return {
    entityId,
    kind: 'solid_box',
    spaceId,
    position: { x, y },
    ...(initialContainmentStack !== undefined
      ? { initialContainmentStack: [...initialContainmentStack] }
      : {}),
  };
}

export function makeColoredBox(
  entityId: string,
  spaceId: string,
  x: number,
  y: number,
  color: ColorId,
  initialContainmentStack?: ReadonlyArray<string>,
): EntityDefinition {
  return {
    entityId,
    kind: 'colored_box',
    spaceId,
    position: { x, y },
    color,
    ...(initialContainmentStack !== undefined
      ? { initialContainmentStack: [...initialContainmentStack] }
      : {}),
  };
}

export function makeSwapBox(
  entityId: string,
  spaceId: string,
  x: number,
  y: number,
  options?: {
    readonly color?: ColorId | null;
    readonly initialContainmentStack?: ReadonlyArray<string>;
  },
): EntityDefinition {
  return {
    entityId,
    kind: 'swap_box',
    spaceId,
    position: { x, y },
    ...(options?.color !== undefined ? { color: options.color } : {}),
    ...(options?.initialContainmentStack !== undefined
      ? { initialContainmentStack: [...options.initialContainmentStack] }
      : {}),
  };
}

export function makeContainerBox(
  entityId: string,
  instanceId: string,
  spaceId: string,
  x: number,
  y: number,
  targetSpaceId: string,
  options?: {
    readonly kind?: 'container_box' | 'recursive_box' | 'infinity_box';
    readonly color?: ColorId | null;
    readonly immovable?: boolean;
    readonly flipH?: boolean;
    readonly flipV?: boolean;
    readonly initialContainmentStack?: ReadonlyArray<string>;
  },
): EntityDefinition {
  return {
    entityId,
    kind: options?.kind ?? 'container_box',
    spaceId,
    position: { x, y },
    instanceId,
    targetSpaceId,
    color: options?.color ?? null,
    ...(options?.immovable !== undefined ? { immovable: options.immovable } : {}),
    ...(options?.flipH !== undefined ? { flipH: options.flipH } : {}),
    ...(options?.flipV !== undefined ? { flipV: options.flipV } : {}),
    ...(options?.initialContainmentStack !== undefined
      ? { initialContainmentStack: [...options.initialContainmentStack] }
      : {}),
  };
}

export function makeEpsilonBox(
  entityId: string,
  instanceId: string,
  spaceId: string,
  x: number,
  y: number,
  options?: {
    readonly color?: ColorId | null;
    readonly immovable?: boolean;
    readonly flipH?: boolean;
    readonly flipV?: boolean;
    readonly initialContainmentStack?: ReadonlyArray<string>;
  },
): EntityDefinition {
  return {
    entityId,
    kind: 'epsilon_box',
    spaceId,
    position: { x, y },
    instanceId,
    color: options?.color ?? null,
    ...(options?.immovable !== undefined ? { immovable: options.immovable } : {}),
    ...(options?.flipH !== undefined ? { flipH: options.flipH } : {}),
    ...(options?.flipV !== undefined ? { flipV: options.flipV } : {}),
    ...(options?.initialContainmentStack !== undefined
      ? { initialContainmentStack: [...options.initialContainmentStack] }
      : {}),
  };
}

export function makeLevel(params: {
  readonly levelId?: string;
  readonly levelSchemaVersion?: number;
  readonly title?: string;
  readonly category?: LevelCategory;
  readonly solvabilityStatus?: SolvabilityStatus;
  readonly defaultTimeLimitMs?: number;
  readonly rootSpaceId?: string;
  readonly limits?: Partial<EngineLimits>;
  readonly spaces: ReadonlyArray<SpaceDefinition>;
  readonly entities: ReadonlyArray<EntityDefinition>;
}): LevelDefinition {
  return {
    levelId: params.levelId ?? 'lvl-test',
    levelSchemaVersion: params.levelSchemaVersion ?? CURRENT_LEVEL_SCHEMA_VERSION,
    title: params.title ?? 'Test Level',
    category: params.category ?? 'official',
    solvabilityStatus: params.solvabilityStatus ?? 'verified',
    defaultTimeLimitMs: params.defaultTimeLimitMs ?? 120_000,
    rootSpaceId: params.rootSpaceId ?? params.spaces[0]?.spaceId ?? 'root',
    ...(params.limits !== undefined ? { limits: params.limits } : {}),
    spaces: [...params.spaces],
    entities: [...params.entities],
  };
}
