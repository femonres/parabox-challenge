import {
  DEFAULT_ENGINE_LIMITS,
  type ColorId,
  type EngineEvent,
  type EngineLimits,
  type EngineMode,
  type EngineStatus,
  type EntityDefinition,
  type EntityId,
  type GoalDefinition,
  type GoalProgress,
  type GridPos,
  type InstanceId,
  type PartialEngineLimits,
  type RejectionReason,
  type SpaceId,
  type SpecialTileDefinition,
  type ValidationIssue,
} from '@parabox/shared';

export interface EntityState {
  readonly entityId: EntityId;
  readonly kind: EntityDefinition['kind'];
  readonly spaceId: SpaceId;
  readonly position: GridPos;
  readonly containmentStack: ReadonlyArray<InstanceId>;
  readonly color: ColorId | null;
  readonly instanceId: InstanceId | null;
  readonly targetSpaceId: SpaceId | null;
  readonly immovable: boolean;
  readonly flipH: boolean;
  readonly flipV: boolean;
}

export interface CompiledPressurePlate {
  readonly spaceId: SpaceId;
  readonly x: number;
  readonly y: number;
  readonly channel: string;
}

export interface CompiledSpace {
  readonly spaceId: SpaceId;
  readonly spaceIndex: number;
  readonly width: number;
  readonly height: number;
  readonly wallMask: ReadonlyArray<boolean>;
  readonly goals: ReadonlyArray<GoalDefinition>;
  readonly specialTiles: ReadonlyArray<SpecialTileDefinition>;
  readonly specialTilesByCell: ReadonlyMap<string, ReadonlyArray<SpecialTileDefinition>>;
}

export interface CompiledStaticLevel {
  readonly levelId: string;
  readonly levelSchemaVersion: number;
  readonly engineRulesVersion: string;
  readonly rootSpaceId: SpaceId;
  readonly defaultTimeLimitMs: number;
  readonly limits: EngineLimits;
  readonly spacesById: ReadonlyMap<SpaceId, CompiledSpace>;
  readonly orderedSpaceIds: ReadonlyArray<SpaceId>;
  readonly orderedEntityIds: ReadonlyArray<EntityId>;
  readonly entityIndexById: ReadonlyMap<EntityId, number>;
  readonly instanceToEntityId: ReadonlyMap<InstanceId, EntityId>;
  readonly refsByTargetSpaceId: ReadonlyMap<SpaceId, ReadonlyArray<InstanceId>>;
  readonly infinityBaseByTargetSpaceId: ReadonlyMap<SpaceId, InstanceId>;
  readonly pressurePlates: ReadonlyArray<CompiledPressurePlate>;
  readonly gateChannels: ReadonlyArray<string>;
  readonly playerEntityId: EntityId;
  readonly staticDigest: string;
  readonly initialBoardState: ReadonlyMap<EntityId, EntityState>;
  readonly initialOccupancyIndex: ReadonlyMap<string, EntityId>;
  readonly initialGoalProgress: GoalProgress;
  readonly initialStatus: EngineStatus;
}

export interface EntityDelta {
  readonly entityId: EntityId;
  readonly prevSpaceId: SpaceId;
  readonly prevPosition: GridPos;
  readonly prevStack: ReadonlyArray<InstanceId>;
}

export interface UndoDelta {
  readonly moveSeq: number;
  readonly entityChanges: ReadonlyArray<EntityDelta>;
  readonly prevStatus: EngineStatus;
  readonly prevGoalProgress: GoalProgress;
}

export interface UndoNode {
  readonly delta: UndoDelta;
  readonly prev: UndoNode | null;
  readonly length: number;
}

export interface EngineState {
  readonly compiled: CompiledStaticLevel;
  readonly mode: EngineMode;
  readonly maxUndoCount: number | null;
  readonly entities: ReadonlyMap<EntityId, EntityState>;
  readonly occupancyIndex: ReadonlyMap<string, EntityId>;
  readonly status: EngineStatus;
  readonly goalProgress: GoalProgress;
  readonly moveCount: number;
  readonly undoCount: number;
  readonly validMoveSeq: number;
  readonly undoHead: UndoNode | null;
  readonly stateHash: string;
}

export type CreateInitialStateResult =
  | {
      readonly ok: true;
      readonly state: EngineState;
      readonly warnings: ReadonlyArray<ValidationIssue>;
    }
  | {
      readonly ok: false;
      readonly errors: ReadonlyArray<ValidationIssue>;
    };

export interface StepResult {
  readonly nextState: EngineState;
  readonly accepted: boolean;
  readonly countsAsValidMove: boolean;
  readonly events: ReadonlyArray<EngineEvent>;
  readonly rejectedReason?: RejectionReason;
  readonly stateHash: string;
}

export function normalizeLimits(
  ...overrides: ReadonlyArray<PartialEngineLimits | undefined>
): EngineLimits {
  let maxGridWidth: number = DEFAULT_ENGINE_LIMITS.maxGridWidth;
  let maxGridHeight: number = DEFAULT_ENGINE_LIMITS.maxGridHeight;
  let maxSpaces: number = DEFAULT_ENGINE_LIMITS.maxSpaces;
  let maxContainmentDepth: number = DEFAULT_ENGINE_LIMITS.maxContainmentDepth;
  let maxEntitiesPerSpace: number = DEFAULT_ENGINE_LIMITS.maxEntitiesPerSpace;
  let maxReferencesPerSpace: number | null = DEFAULT_ENGINE_LIMITS.maxReferencesPerSpace;
  let maxResolutionStepsPerMove: number = DEFAULT_ENGINE_LIMITS.maxResolutionStepsPerMove;

  for (const override of overrides) {
    if (!override) continue;
    if (override.maxGridWidth !== undefined) maxGridWidth = override.maxGridWidth;
    if (override.maxGridHeight !== undefined) maxGridHeight = override.maxGridHeight;
    if (override.maxSpaces !== undefined) maxSpaces = override.maxSpaces;
    if (override.maxContainmentDepth !== undefined) {
      maxContainmentDepth = override.maxContainmentDepth;
    }
    if (override.maxEntitiesPerSpace !== undefined) {
      maxEntitiesPerSpace = override.maxEntitiesPerSpace;
    }
    if (override.maxReferencesPerSpace !== undefined) {
      maxReferencesPerSpace = override.maxReferencesPerSpace;
    }
    if (override.maxResolutionStepsPerMove !== undefined) {
      maxResolutionStepsPerMove = override.maxResolutionStepsPerMove;
    }
  }

  return {
    maxGridWidth,
    maxGridHeight,
    maxSpaces,
    maxContainmentDepth,
    maxEntitiesPerSpace,
    maxReferencesPerSpace,
    maxResolutionStepsPerMove,
  };
}

export function isSpaceWall(space: CompiledSpace, pos: GridPos): boolean {
  return space.wallMask[pos.y * space.width + pos.x] === true;
}

export function getEntityDefinitionColor(entity: EntityDefinition): ColorId | null {
  switch (entity.kind) {
    case 'player':
    case 'solid_box':
      return null;
    case 'colored_box':
      return entity.color;
    case 'swap_box':
      return entity.color ?? null;
    case 'container_box':
    case 'recursive_box':
    case 'infinity_box':
    case 'epsilon_box':
      return entity.color;
  }
}

export function toEntityState(entity: EntityDefinition): EntityState {
  const position: GridPos = { x: entity.position.x, y: entity.position.y };
  const containmentStack: ReadonlyArray<InstanceId> = entity.initialContainmentStack
    ? [...entity.initialContainmentStack]
    : [];

  if (
    entity.kind === 'container_box' ||
    entity.kind === 'recursive_box' ||
    entity.kind === 'infinity_box'
  ) {
    return {
      entityId: entity.entityId,
      kind: entity.kind,
      spaceId: entity.spaceId,
      position,
      containmentStack,
      color: entity.color,
      instanceId: entity.instanceId,
      targetSpaceId: entity.targetSpaceId,
      immovable: entity.immovable === true,
      flipH: entity.flipH === true,
      flipV: entity.flipV === true,
    };
  }

  if (entity.kind === 'epsilon_box') {
    return {
      entityId: entity.entityId,
      kind: 'epsilon_box',
      spaceId: entity.spaceId,
      position,
      containmentStack,
      color: entity.color,
      instanceId: entity.instanceId,
      targetSpaceId: `__eps:${entity.instanceId}:1`,
      immovable: entity.immovable === true,
      flipH: entity.flipH === true,
      flipV: entity.flipV === true,
    };
  }

  return {
    entityId: entity.entityId,
    kind: entity.kind,
    spaceId: entity.spaceId,
    position,
    containmentStack,
    color: getEntityDefinitionColor(entity),
    instanceId: null,
    targetSpaceId: null,
    immovable: false,
    flipH: false,
    flipV: false,
  };
}
