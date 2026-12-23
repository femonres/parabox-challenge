import type {
  ColorId,
  EngineLimits,
  EntityDefinition,
  GoalDefinition,
  GridPos,
  LevelCategory,
  LevelDefinition,
  Openings,
  SolvabilityStatus,
  SpaceDefinition,
  SpecialTileDefinition,
} from '@parabox/shared';

export function makeOpenings(partial?: Partial<Openings>): Openings {
  return {
    UP: partial?.UP ?? false,
    DOWN: partial?.DOWN ?? false,
    LEFT: partial?.LEFT ?? false,
    RIGHT: partial?.RIGHT ?? false,
  };
}

export function allOpenings(): Openings {
  return { UP: true, DOWN: true, LEFT: true, RIGHT: true };
}

export function makeSpace(
  spaceId: string,
  width: number,
  height: number,
  options?: {
    readonly walls?: ReadonlyArray<GridPos>;
    readonly goals?: ReadonlyArray<GoalDefinition>;
    readonly specialTiles?: ReadonlyArray<SpecialTileDefinition>;
  },
): SpaceDefinition {
  return {
    spaceId,
    width,
    height,
    walls: options?.walls ? [...options.walls] : [],
    goals: options?.goals ? [...options.goals] : [],
    specialTiles: options?.specialTiles ? [...options.specialTiles] : [],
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

export function makeContainerBox(
  entityId: string,
  instanceId: string,
  spaceId: string,
  x: number,
  y: number,
  targetSpaceId: string,
  openings: Openings,
  options?: {
    readonly kind?: 'container_box' | 'recursive_box';
    readonly color?: ColorId | null;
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
    openings,
    color: options?.color ?? null,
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
    levelSchemaVersion: params.levelSchemaVersion ?? 1,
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
