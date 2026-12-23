import {
  ENGINE_RULES_VERSION,
  type EngineLimits,
  type EngineMode,
  type EntityId,
  type InstanceId,
  type LevelDefinition,
  type SpaceDefinition,
  type SpaceId,
} from '@parabox/shared';
import { computeStateHashFromParts, computeStaticDigest } from '../hash/canonical.js';
import { compareBinaryStrings, isContainerKind, occupancyKey } from '../model/geometry.js';
import {
  toEntityState,
  type CompiledSpace,
  type CompiledStaticLevel,
  type EngineState,
  type EntityState,
} from '../model/types.js';
import { evaluateGoalProgress } from '../rules/goals.js';

export function compileStaticLevel(
  level: LevelDefinition,
  limits: EngineLimits,
): CompiledStaticLevel {
  const orderedSpaces: SpaceDefinition[] = [...level.spaces].sort((a, b) =>
    compareBinaryStrings(a.spaceId, b.spaceId),
  );
  const orderedSpaceIds: SpaceId[] = orderedSpaces.map((s) => s.spaceId);

  const spacesById = new Map<SpaceId, CompiledSpace>();
  for (let i = 0; i < orderedSpaces.length; i += 1) {
    const space = orderedSpaces[i]!;
    const wallMask = new Array<boolean>(space.width * space.height).fill(false);
    for (const wall of space.walls) {
      wallMask[wall.y * space.width + wall.x] = true;
    }

    const sortedGoals = [...space.goals]
      .sort((a, b) => compareBinaryStrings(a.goalId, b.goalId))
      .map((g) => ({
        goalId: g.goalId,
        position: { x: g.position.x, y: g.position.y },
        kind: g.kind,
        requiredColor: g.requiredColor,
        required: g.required,
      }));

    const sortedSpecialTiles = [...space.specialTiles]
      .sort((a, b) => compareBinaryStrings(a.tileId, b.tileId))
      .map((t) => ({
        tileId: t.tileId,
        position: { x: t.position.x, y: t.position.y },
        tileType: t.tileType,
        config: { ...t.config },
      }));

    spacesById.set(space.spaceId, {
      spaceId: space.spaceId,
      spaceIndex: i,
      width: space.width,
      height: space.height,
      wallMask,
      goals: sortedGoals,
      specialTiles: sortedSpecialTiles,
    });
  }

  const orderedEntityDefs = [...level.entities].sort((a, b) =>
    compareBinaryStrings(a.entityId, b.entityId),
  );
  const orderedEntityIds: EntityId[] = [];
  const entityIndexById = new Map<EntityId, number>();
  const initialBoardState = new Map<EntityId, EntityState>();
  const initialOccupancyIndex = new Map<string, EntityId>();
  const instanceToEntityId = new Map<InstanceId, EntityId>();
  const refsByTargetSpaceIdMutable = new Map<SpaceId, InstanceId[]>();
  let playerEntityId = '';

  for (let i = 0; i < orderedEntityDefs.length; i += 1) {
    const def = orderedEntityDefs[i]!;
    const entityState = toEntityState(def);
    orderedEntityIds.push(def.entityId);
    entityIndexById.set(def.entityId, i);
    initialBoardState.set(def.entityId, entityState);
    initialOccupancyIndex.set(
      occupancyKey(entityState.spaceId, entityState.position.x, entityState.position.y),
      entityState.entityId,
    );

    if (entityState.kind === 'player') {
      playerEntityId = entityState.entityId;
    }
    if (
      isContainerKind(entityState.kind) &&
      entityState.instanceId !== null &&
      entityState.targetSpaceId !== null
    ) {
      instanceToEntityId.set(entityState.instanceId, entityState.entityId);
      const list = refsByTargetSpaceIdMutable.get(entityState.targetSpaceId);
      if (list) {
        list.push(entityState.instanceId);
      } else {
        refsByTargetSpaceIdMutable.set(entityState.targetSpaceId, [entityState.instanceId]);
      }
    }
  }

  const refsByTargetSpaceId = new Map<SpaceId, ReadonlyArray<InstanceId>>();
  for (const [spaceId, refs] of refsByTargetSpaceIdMutable) {
    refsByTargetSpaceId.set(spaceId, [...refs].sort(compareBinaryStrings));
  }

  const staticDigest = computeStaticDigest(level, orderedSpaces, ENGINE_RULES_VERSION);

  const partialCompiled: CompiledStaticLevel = {
    levelId: level.levelId,
    levelSchemaVersion: level.levelSchemaVersion,
    engineRulesVersion: ENGINE_RULES_VERSION,
    rootSpaceId: level.rootSpaceId,
    defaultTimeLimitMs: level.defaultTimeLimitMs,
    limits,
    spacesById,
    orderedSpaceIds,
    orderedEntityIds,
    entityIndexById,
    instanceToEntityId,
    refsByTargetSpaceId,
    playerEntityId,
    staticDigest,
    initialBoardState,
    initialOccupancyIndex,
    initialGoalProgress: {
      totalRequired: 0,
      satisfiedRequired: 0,
      totalOptional: 0,
      satisfiedOptional: 0,
      progressBps: 0,
      satisfiedGoalIds: [],
    },
    initialStatus: 'playing',
  };

  const initialGoalProgress = evaluateGoalProgress(
    partialCompiled,
    initialOccupancyIndex,
    initialBoardState,
  );
  const initialStatus =
    initialGoalProgress.totalRequired > 0 &&
    initialGoalProgress.satisfiedRequired === initialGoalProgress.totalRequired
      ? 'solved'
      : 'playing';

  return {
    ...partialCompiled,
    initialGoalProgress,
    initialStatus,
  };
}

export function buildInitialEngineState(
  compiled: CompiledStaticLevel,
  mode: EngineMode,
  maxUndoCount: number | null,
): EngineState {
  const stateHash = computeStateHashFromParts(
    compiled.staticDigest,
    mode,
    compiled.initialStatus,
    0,
    0,
    compiled.orderedEntityIds,
    compiled.initialBoardState,
  );

  return {
    compiled,
    mode,
    maxUndoCount,
    entities: compiled.initialBoardState,
    occupancyIndex: compiled.initialOccupancyIndex,
    status: compiled.initialStatus,
    goalProgress: compiled.initialGoalProgress,
    moveCount: 0,
    undoCount: 0,
    validMoveSeq: 0,
    undoHead: null,
    stateHash,
  };
}
