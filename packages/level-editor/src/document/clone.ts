import type {
  EntityDefinition,
  GoalDefinition,
  GridPos,
  LevelDefinition,
  PartialEngineLimits,
  SpaceDefinition,
  SpecialTileDefinition,
} from '@parabox/shared';

export function clonePos(pos: GridPos): GridPos {
  return { x: pos.x, y: pos.y };
}

export function clonePlainValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => clonePlainValue(item));
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    const entry = src[key];
    if (entry !== undefined) {
      out[key] = clonePlainValue(entry);
    }
  }
  return out;
}

export function cloneLimits(limits: PartialEngineLimits): PartialEngineLimits {
  const out: { -readonly [K in keyof PartialEngineLimits]: PartialEngineLimits[K] } = {};
  if (limits.maxGridWidth !== undefined) out.maxGridWidth = limits.maxGridWidth;
  if (limits.maxGridHeight !== undefined) out.maxGridHeight = limits.maxGridHeight;
  if (limits.maxSpaces !== undefined) out.maxSpaces = limits.maxSpaces;
  if (limits.maxContainmentDepth !== undefined) {
    out.maxContainmentDepth = limits.maxContainmentDepth;
  }
  if (limits.maxEntitiesPerSpace !== undefined) {
    out.maxEntitiesPerSpace = limits.maxEntitiesPerSpace;
  }
  if (limits.maxReferencesPerSpace !== undefined) {
    out.maxReferencesPerSpace = limits.maxReferencesPerSpace;
  }
  if (limits.maxResolutionStepsPerMove !== undefined) {
    out.maxResolutionStepsPerMove = limits.maxResolutionStepsPerMove;
  }
  return out;
}

export function cloneGoal(goal: GoalDefinition): GoalDefinition {
  return {
    goalId: goal.goalId,
    position: clonePos(goal.position),
    kind: goal.kind,
    requiredColor: goal.requiredColor,
    required: goal.required,
  };
}

export function cloneSpecialTile(tile: SpecialTileDefinition): SpecialTileDefinition {
  return {
    tileId: tile.tileId,
    position: clonePos(tile.position),
    tileType: tile.tileType,
    config: clonePlainValue(tile.config) as Record<string, unknown>,
  };
}

export function cloneSpace(space: SpaceDefinition): SpaceDefinition {
  return {
    spaceId: space.spaceId,
    width: space.width,
    height: space.height,
    walls: space.walls.map(clonePos),
    goals: space.goals.map(cloneGoal),
    specialTiles: space.specialTiles.map(cloneSpecialTile),
    ...(space.themeColor !== undefined ? { themeColor: space.themeColor } : {}),
  };
}

export function cloneEntity(entity: EntityDefinition): EntityDefinition {
  const stackProp =
    entity.initialContainmentStack !== undefined
      ? { initialContainmentStack: [...entity.initialContainmentStack] }
      : {};

  switch (entity.kind) {
    case 'player':
      return {
        entityId: entity.entityId,
        kind: 'player',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        ...stackProp,
      };
    case 'solid_box':
      return {
        entityId: entity.entityId,
        kind: 'solid_box',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        ...stackProp,
      };
    case 'colored_box':
      return {
        entityId: entity.entityId,
        kind: 'colored_box',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        color: entity.color,
        ...stackProp,
      };
    case 'swap_box':
      return {
        entityId: entity.entityId,
        kind: 'swap_box',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        ...(entity.color !== undefined ? { color: entity.color } : {}),
        ...stackProp,
      };
    case 'container_box':
    case 'recursive_box':
    case 'infinity_box':
      return {
        entityId: entity.entityId,
        kind: entity.kind,
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        instanceId: entity.instanceId,
        targetSpaceId: entity.targetSpaceId,
        color: entity.color,
        ...(entity.immovable !== undefined ? { immovable: entity.immovable } : {}),
        ...(entity.flipH !== undefined ? { flipH: entity.flipH } : {}),
        ...(entity.flipV !== undefined ? { flipV: entity.flipV } : {}),
        ...stackProp,
      };
    case 'epsilon_box':
      return {
        entityId: entity.entityId,
        kind: 'epsilon_box',
        spaceId: entity.spaceId,
        position: clonePos(entity.position),
        instanceId: entity.instanceId,
        color: entity.color,
        ...(entity.immovable !== undefined ? { immovable: entity.immovable } : {}),
        ...(entity.flipH !== undefined ? { flipH: entity.flipH } : {}),
        ...(entity.flipV !== undefined ? { flipV: entity.flipV } : {}),
        ...stackProp,
      };
  }
}

export function cloneLevel(level: LevelDefinition): LevelDefinition {
  return {
    levelId: level.levelId,
    levelSchemaVersion: level.levelSchemaVersion,
    title: level.title,
    category: level.category,
    solvabilityStatus: level.solvabilityStatus,
    defaultTimeLimitMs: level.defaultTimeLimitMs,
    rootSpaceId: level.rootSpaceId,
    ...(level.limits !== undefined ? { limits: cloneLimits(level.limits) } : {}),
    spaces: level.spaces.map(cloneSpace),
    entities: level.entities.map(cloneEntity),
  };
}
