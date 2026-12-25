import {
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  type EngineLimits,
  type EntityDefinition,
  type GoalDefinition,
  type InstanceId,
  type LevelDefinition,
  type LevelValidationResult,
  type PartialEngineLimits,
  type SpaceDefinition,
  type SpaceId,
  type ValidationIssue,
} from '@parabox/shared';
import {
  compareBinaryStrings,
  DIRECTIONS,
  inspectSpaceOpenings,
  isBoxKind,
  isContainerKind,
  isInsideBounds,
  isStaticTargetContainerKind,
  occupancyKey,
} from '../model/geometry.js';
import { getEntityDefinitionColor, normalizeLimits } from '../model/types.js';
import {
  formatEpsSpaceId,
  hasReservedVirtualPrefix,
  parseVirtualSpaceId,
} from '../model/virtualSpaces.js';
import { applyMove } from '../rules/moveResolver.js';
import { buildInitialEngineState, compileStaticLevel } from './compileLevel.js';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

type AnyContainerEntityDef = Extract<
  EntityDefinition,
  { kind: 'container_box' | 'recursive_box' | 'infinity_box' | 'epsilon_box' }
>;

type StaticTargetContainerEntityDef = Extract<
  EntityDefinition,
  { kind: 'container_box' | 'recursive_box' | 'infinity_box' }
>;

function isContainerEntityDef(entity: EntityDefinition): entity is AnyContainerEntityDef {
  return isContainerKind(entity.kind);
}

function isStaticTargetContainerEntityDef(
  entity: EntityDefinition,
): entity is StaticTargetContainerEntityDef {
  return isStaticTargetContainerKind(entity.kind);
}

function isPositiveInteger(n: number): boolean {
  return Number.isInteger(n) && n >= 1;
}

function validateLimitsValues(limits: EngineLimits, errors: ValidationIssue[]): boolean {
  let ok = true;
  const checkField = (name: keyof EngineLimits, value: number) => {
    if (!isPositiveInteger(value)) {
      errors.push({
        rule: 6,
        severity: 'error',
        code: 'INVALID_LIMITS',
        message: `Limit ${name} must be a positive integer`,
        path: `limits.${name}`,
      });
      ok = false;
    }
  };
  checkField('maxGridWidth', limits.maxGridWidth);
  checkField('maxGridHeight', limits.maxGridHeight);
  checkField('maxSpaces', limits.maxSpaces);
  checkField('maxContainmentDepth', limits.maxContainmentDepth);
  checkField('maxEntitiesPerSpace', limits.maxEntitiesPerSpace);
  checkField('maxResolutionStepsPerMove', limits.maxResolutionStepsPerMove);
  if (limits.maxReferencesPerSpace !== null && !isPositiveInteger(limits.maxReferencesPerSpace)) {
    errors.push({
      rule: 6,
      severity: 'error',
      code: 'INVALID_LIMITS',
      message: 'Limit maxReferencesPerSpace must be a positive integer or null',
      path: 'limits.maxReferencesPerSpace',
    });
    ok = false;
  }
  return ok;
}

function findCyclicSpacesAndMaxDepth(
  orderedSpaceIds: ReadonlyArray<SpaceId>,
  adjacency: ReadonlyMap<SpaceId, ReadonlyArray<SpaceId>>,
  rootSpaceId: SpaceId,
  maxAllowedDepth: number,
): { cyclicSpaceIds: SpaceId[]; maxAcyclicDepth: number } {
  // Tarjan's SCC in O(V + E) to detect all spaces participating in cycles (including self-loops).
  let nextIndex = 0;
  const indices = new Map<SpaceId, number>();
  const lowlink = new Map<SpaceId, number>();
  const onStack = new Set<SpaceId>();
  const stack: SpaceId[] = [];
  const cyclicSet = new Set<SpaceId>();

  const strongConnect = (v: SpaceId): void => {
    indices.set(v, nextIndex);
    lowlink.set(v, nextIndex);
    nextIndex += 1;
    stack.push(v);
    onStack.add(v);

    const neighbors = adjacency.get(v) ?? [];
    for (const w of neighbors) {
      if (w === v) {
        cyclicSet.add(v);
      }
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: SpaceId[] = [];
      while (true) {
        const w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
        if (w === v) break;
      }
      if (component.length >= 2) {
        for (const id of component) {
          cyclicSet.add(id);
        }
      }
    }
  };

  for (const id of orderedSpaceIds) {
    if (!indices.has(id)) {
      strongConnect(id);
    }
  }

  // Compute maximum simple-path containment depth (root -> child = 1, ...).
  // Memoize DAG nodes for O(V + E) performance on diamond graphs; cap DFS steps for safety.
  const dagDepthMemo = new Map<SpaceId, number>();
  const pathVisited = new Set<SpaceId>();
  let maxAcyclicDepth = 0;
  let dfsBudget = 50_000;

  const dfsDepth = (spaceId: SpaceId): number => {
    if (dfsBudget <= 0) return 0;
    dfsBudget -= 1;

    const isCyclic = cyclicSet.has(spaceId);
    if (!isCyclic && dagDepthMemo.has(spaceId)) {
      return dagDepthMemo.get(spaceId)!;
    }

    pathVisited.add(spaceId);
    let best = 0;
    const neighbors = adjacency.get(spaceId) ?? [];
    for (const next of neighbors) {
      if (pathVisited.has(next)) {
        continue;
      }
      const sub = 1 + dfsDepth(next);
      if (sub > best) {
        best = sub;
      }
      if (best > maxAllowedDepth) {
        break;
      }
    }
    pathVisited.delete(spaceId);

    if (!isCyclic) {
      dagDepthMemo.set(spaceId, best);
    }
    return best;
  };

  if (adjacency.has(rootSpaceId)) {
    maxAcyclicDepth = Math.max(maxAcyclicDepth, dfsDepth(rootSpaceId));
  }

  // Also inspect unreachable components so invalid deep chains outside root are caught.
  for (const id of orderedSpaceIds) {
    if (maxAcyclicDepth > maxAllowedDepth) break;
    if (!dagDepthMemo.has(id)) {
      const d = dfsDepth(id);
      if (d > maxAcyclicDepth) {
        maxAcyclicDepth = d;
      }
    }
  }

  return {
    cyclicSpaceIds: Array.from(cyclicSet).sort(compareBinaryStrings),
    maxAcyclicDepth,
  };
}

function areRequiredGoalsConflicting(a: GoalDefinition, b: GoalDefinition): boolean {
  if (!a.required || !b.required) return false;
  if (a.kind === 'player' && b.kind !== 'player') return true;
  if (b.kind === 'player' && a.kind !== 'player') return true;
  if (a.kind === 'colored' && b.kind === 'colored' && a.requiredColor !== b.requiredColor) {
    return true;
  }
  return false;
}

/**
 * Validates a `LevelDefinition` against all 7 mandatory publishing rules of GR-09
 * and configurable `EngineLimits`, without throwing on malformed levels.
 */
export function validateLevel(
  level: LevelDefinition,
  overrideLimits?: PartialEngineLimits,
): LevelValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const limits = normalizeLimits(level.limits, overrideLimits);
  const limitsValid = validateLimitsValues(limits, errors);

  // Index spaces and detect duplicate spaceIds (Rule 3) + grid size limits (Rule 6).
  const spaceMap = new Map<SpaceId, SpaceDefinition>();
  const spaceWallSets = new Map<SpaceId, Set<string>>();
  const seenSpaceIds = new Set<SpaceId>();
  const seenGoalIds = new Set<string>();
  const seenTileIds = new Set<string>();

  if (limitsValid && (level.spaces.length === 0 || level.spaces.length > limits.maxSpaces)) {
    errors.push({
      rule: 6,
      severity: 'error',
      code: 'SPACE_COUNT_EXCEEDED',
      message: `Level space count (${level.spaces.length}) must be between 1 and ${limits.maxSpaces}`,
      path: 'spaces',
    });
  }

  for (let si = 0; si < level.spaces.length; si += 1) {
    const space = level.spaces[si]!;
    if (hasReservedVirtualPrefix(space.spaceId)) {
      errors.push({
        rule: 3,
        severity: 'error',
        code: 'RESERVED_VIRTUAL_ID_PREFIX',
        message: `spaceId "${space.spaceId}" uses a reserved virtual prefix (__inf / __eps)`,
        path: `spaces[${si}].spaceId`,
      });
    }
    if (seenSpaceIds.has(space.spaceId)) {
      errors.push({
        rule: 3,
        severity: 'error',
        code: 'DUPLICATE_ID',
        message: `Duplicate spaceId "${space.spaceId}"`,
        path: `spaces[${si}].spaceId`,
      });
      continue;
    }
    seenSpaceIds.add(space.spaceId);
    spaceMap.set(space.spaceId, space);

    if (
      !isPositiveInteger(space.width) ||
      !isPositiveInteger(space.height) ||
      (limitsValid && (space.width > limits.maxGridWidth || space.height > limits.maxGridHeight))
    ) {
      errors.push({
        rule: 6,
        severity: 'error',
        code: 'GRID_SIZE_EXCEEDED',
        message: `Space "${space.spaceId}" size ${space.width}x${space.height} exceeds allowed bounds (${limits.maxGridWidth}x${limits.maxGridHeight})`,
        path: `spaces[${si}]`,
      });
    }

    const wallSet = new Set<string>();
    for (let wi = 0; wi < space.walls.length; wi += 1) {
      const w = space.walls[wi]!;
      if (!isInsideBounds(space.width, space.height, w.x, w.y)) {
        errors.push({
          rule: 3,
          severity: 'error',
          code: 'OUT_OF_BOUNDS',
          message: `Wall at (${w.x}, ${w.y}) is outside space "${space.spaceId}"`,
          path: `spaces[${si}].walls[${wi}]`,
        });
        continue;
      }
      const wKey = `${w.x}:${w.y}`;
      if (wallSet.has(wKey)) {
        errors.push({
          rule: 3,
          severity: 'error',
          code: 'DUPLICATE_WALL',
          message: `Duplicate wall at (${w.x}, ${w.y}) in space "${space.spaceId}"`,
          path: `spaces[${si}].walls[${wi}]`,
        });
      } else {
        wallSet.add(wKey);
      }
    }
    spaceWallSets.set(space.spaceId, wallSet);

    for (let ti = 0; ti < space.specialTiles.length; ti += 1) {
      const tile = space.specialTiles[ti]!;
      if (hasReservedVirtualPrefix(tile.tileId)) {
        errors.push({
          rule: 3,
          severity: 'error',
          code: 'RESERVED_VIRTUAL_ID_PREFIX',
          message: `tileId "${tile.tileId}" uses a reserved virtual prefix (__inf / __eps)`,
          path: `spaces[${si}].specialTiles[${ti}].tileId`,
        });
      }
      if (seenTileIds.has(tile.tileId)) {
        errors.push({
          rule: 3,
          severity: 'error',
          code: 'DUPLICATE_ID',
          message: `Duplicate tileId "${tile.tileId}"`,
          path: `spaces[${si}].specialTiles[${ti}].tileId`,
        });
      } else {
        seenTileIds.add(tile.tileId);
      }
      if (!isInsideBounds(space.width, space.height, tile.position.x, tile.position.y)) {
        errors.push({
          rule: 3,
          severity: 'error',
          code: 'OUT_OF_BOUNDS',
          message: `SpecialTile "${tile.tileId}" is outside space "${space.spaceId}"`,
          path: `spaces[${si}].specialTiles[${ti}].position`,
        });
      }
    }

    for (let gi = 0; gi < space.goals.length; gi += 1) {
      const goal = space.goals[gi]!;
      if (hasReservedVirtualPrefix(goal.goalId)) {
        errors.push({
          rule: 3,
          severity: 'error',
          code: 'RESERVED_VIRTUAL_ID_PREFIX',
          message: `goalId "${goal.goalId}" uses a reserved virtual prefix (__inf / __eps)`,
          path: `spaces[${si}].goals[${gi}].goalId`,
        });
      }
      if (seenGoalIds.has(goal.goalId)) {
        errors.push({
          rule: 3,
          severity: 'error',
          code: 'DUPLICATE_ID',
          message: `Duplicate goalId "${goal.goalId}"`,
          path: `spaces[${si}].goals[${gi}].goalId`,
        });
      } else {
        seenGoalIds.add(goal.goalId);
      }
    }
  }

  // Rule 2: rootSpaceId must exist.
  if (!spaceMap.has(level.rootSpaceId)) {
    errors.push({
      rule: 2,
      severity: 'error',
      code: 'INVALID_SPACE_REFERENCE',
      message: `rootSpaceId "${level.rootSpaceId}" does not exist in spaces`,
      path: 'rootSpaceId',
    });
  }

  // Scan entities for Rules 1, 2, 3, 4, 6.
  const seenEntityIds = new Set<string>();
  const seenInstanceIds = new Set<InstanceId>();
  const instanceMap = new Map<
    InstanceId,
    Extract<
      EntityDefinition,
      { kind: 'container_box' | 'recursive_box' | 'infinity_box' | 'epsilon_box' }
    >
  >();
  const occupiedCells = new Set<string>();
  const entitiesCountBySpace = new Map<SpaceId, number>();
  const refsCountByTargetSpace = new Map<SpaceId, number>();
  const adjacencySets = new Map<SpaceId, Set<SpaceId>>();
  for (const id of spaceMap.keys()) {
    adjacencySets.set(id, new Set());
  }

  let playerCount = 0;
  let boxCount = 0;
  const availableBoxColors = new Set<string>();

  for (let ei = 0; ei < level.entities.length; ei += 1) {
    const entity = level.entities[ei]!;

    if (hasReservedVirtualPrefix(entity.entityId)) {
      errors.push({
        rule: 3,
        severity: 'error',
        code: 'RESERVED_VIRTUAL_ID_PREFIX',
        message: `entityId "${entity.entityId}" uses a reserved virtual prefix (__inf / __eps)`,
        path: `entities[${ei}].entityId`,
      });
    }

    if (seenEntityIds.has(entity.entityId)) {
      errors.push({
        rule: 3,
        severity: 'error',
        code: 'DUPLICATE_ID',
        message: `Duplicate entityId "${entity.entityId}"`,
        path: `entities[${ei}].entityId`,
      });
    } else {
      seenEntityIds.add(entity.entityId);
    }

    if (entity.kind === 'player') {
      playerCount += 1;
    } else if (isBoxKind(entity.kind)) {
      boxCount += 1;
      const color = getEntityDefinitionColor(entity);
      if (color !== null) {
        availableBoxColors.add(color);
      }
    }

    const space = spaceMap.get(entity.spaceId);
    if (!space) {
      errors.push({
        rule: 2,
        severity: 'error',
        code: 'INVALID_SPACE_REFERENCE',
        message: `Entity "${entity.entityId}" references unknown spaceId "${entity.spaceId}"`,
        path: `entities[${ei}].spaceId`,
      });
    } else {
      entitiesCountBySpace.set(
        entity.spaceId,
        (entitiesCountBySpace.get(entity.spaceId) ?? 0) + 1,
      );

      if (!isInsideBounds(space.width, space.height, entity.position.x, entity.position.y)) {
        errors.push({
          rule: entity.kind === 'player' ? 1 : 3,
          severity: 'error',
          code: entity.kind === 'player' ? 'PLAYER_POSITION_INVALID' : 'OUT_OF_BOUNDS',
          message: `Entity "${entity.entityId}" at (${entity.position.x}, ${entity.position.y}) is outside space "${entity.spaceId}"`,
          path: `entities[${ei}].position`,
        });
      } else {
        const wallSet = spaceWallSets.get(entity.spaceId)!;
        if (wallSet.has(`${entity.position.x}:${entity.position.y}`)) {
          errors.push({
            rule: entity.kind === 'player' ? 1 : 3,
            severity: 'error',
            code: entity.kind === 'player' ? 'PLAYER_POSITION_INVALID' : 'ENTITY_ON_WALL',
            message: `Entity "${entity.entityId}" overlaps a wall at (${entity.position.x}, ${entity.position.y}) in space "${entity.spaceId}"`,
            path: `entities[${ei}].position`,
          });
        }
        const occ = occupancyKey(entity.spaceId, entity.position.x, entity.position.y);
        if (occupiedCells.has(occ)) {
          errors.push({
            rule: 3,
            severity: 'error',
            code: 'ENTITY_OVERLAP',
            message: `Multiple entities occupy (${entity.position.x}, ${entity.position.y}) in space "${entity.spaceId}"`,
            path: `entities[${ei}].position`,
          });
        } else {
          occupiedCells.add(occ);
        }
      }
    }

    if (isContainerEntityDef(entity)) {
      if (hasReservedVirtualPrefix(entity.instanceId)) {
        errors.push({
          rule: 3,
          severity: 'error',
          code: 'RESERVED_VIRTUAL_ID_PREFIX',
          message: `instanceId "${entity.instanceId}" uses a reserved virtual prefix (__inf / __eps)`,
          path: `entities[${ei}].instanceId`,
        });
      }
      if (seenInstanceIds.has(entity.instanceId)) {
        errors.push({
          rule: 3,
          severity: 'error',
          code: 'DUPLICATE_ID',
          message: `Duplicate instanceId "${entity.instanceId}"`,
          path: `entities[${ei}].instanceId`,
        });
      } else {
        seenInstanceIds.add(entity.instanceId);
        instanceMap.set(entity.instanceId, entity);
      }

      if (isStaticTargetContainerEntityDef(entity)) {
        const targetSpace = spaceMap.get(entity.targetSpaceId);
        if (!targetSpace) {
          errors.push({
            rule: 2,
            severity: 'error',
            code: 'INVALID_SPACE_REFERENCE',
            message: `Container "${entity.entityId}" references unknown targetSpaceId "${entity.targetSpaceId}"`,
            path: `entities[${ei}].targetSpaceId`,
          });
        } else {
          refsCountByTargetSpace.set(
            entity.targetSpaceId,
            (refsCountByTargetSpace.get(entity.targetSpaceId) ?? 0) + 1,
          );
          if (space) {
            adjacencySets.get(entity.spaceId)?.add(entity.targetSpaceId);
          }

          // Rule 4 (v3.0.0 Option A, GR-03/GR-04): non-wall perimeter cells (including gate tiles).
          const sideInfo = inspectSpaceOpenings(targetSpace);
          const totalOpenBorderCells = DIRECTIONS.reduce(
            (sum, side) => sum + sideInfo[side].openCells.length,
            0,
          );
          if (totalOpenBorderCells === 0) {
            errors.push({
              rule: 4,
              severity: 'error',
              code: 'NO_OPEN_BORDER_CELLS',
              message: `Container "${entity.entityId}" targets space "${targetSpace.spaceId}" with zero open border cells`,
              path: `entities[${ei}].targetSpaceId`,
            });
          } else if (!DIRECTIONS.some((side) => sideInfo[side].canEnter)) {
            warnings.push({
              rule: 4,
              severity: 'warning',
              code: 'CONTAINER_EXIT_ONLY_NO_CENTRAL_ENTRY',
              message: `Container "${entity.entityId}" targets space "${targetSpace.spaceId}" with border exits only and no odd-side central entry`,
              path: `entities[${ei}].targetSpaceId`,
            });
          }
        }
      }
    }
  }

  // Rule 1: exactly one initial player.
  if (playerCount !== 1) {
    errors.push({
      rule: 1,
      severity: 'error',
      code: 'PLAYER_COUNT_INVALID',
      message: `Level must define exactly 1 player entity (found ${playerCount})`,
      path: 'entities',
    });
  }

  // Rule 5: goal validation (v2.0.0 requires exactly 1 required Player Goal).
  let requiredGoalCount = 0;
  let requiredPlayerGoalCount = 0;
  for (let si = 0; si < level.spaces.length; si += 1) {
    const space = level.spaces[si]!;
    if (!spaceMap.has(space.spaceId) || spaceMap.get(space.spaceId) !== space) {
      continue;
    }
    const wallSet = spaceWallSets.get(space.spaceId)!;
    const requiredGoalsByCell = new Map<string, GoalDefinition[]>();

    for (let gi = 0; gi < space.goals.length; gi += 1) {
      const goal = space.goals[gi]!;
      const goalPath = `spaces[${si}].goals[${gi}]`;
      if (goal.required) {
        requiredGoalCount += 1;
        if (goal.kind === 'player') {
          requiredPlayerGoalCount += 1;
        }
      }

      if (!isInsideBounds(space.width, space.height, goal.position.x, goal.position.y)) {
        errors.push({
          rule: 5,
          severity: 'error',
          code: 'OUT_OF_BOUNDS',
          message: `Goal "${goal.goalId}" at (${goal.position.x}, ${goal.position.y}) is outside space "${space.spaceId}"`,
          path: `${goalPath}.position`,
        });
      } else if (wallSet.has(`${goal.position.x}:${goal.position.y}`)) {
        errors.push({
          rule: 5,
          severity: 'error',
          code: 'GOAL_ON_WALL',
          message: `Goal "${goal.goalId}" overlaps a wall at (${goal.position.x}, ${goal.position.y}) in space "${space.spaceId}"`,
          path: `${goalPath}.position`,
        });
      }

      if (goal.kind === 'colored') {
        if (goal.requiredColor === null) {
          errors.push({
            rule: 5,
            severity: 'error',
            code: 'MISSING_GOAL_COLOR',
            message: `Colored goal "${goal.goalId}" requires a non-null requiredColor`,
            path: `${goalPath}.requiredColor`,
          });
        } else if (!availableBoxColors.has(goal.requiredColor)) {
          errors.push({
            rule: 5,
            severity: 'error',
            code: 'GOAL_UNSATISFIABLE_NO_ENTITY',
            message: `Colored goal "${goal.goalId}" requires color "${goal.requiredColor}", but no box with that color exists in the level`,
            path: `${goalPath}.requiredColor`,
          });
        }
      } else {
        if (goal.requiredColor !== null) {
          errors.push({
            rule: 5,
            severity: 'error',
            code: 'UNEXPECTED_GOAL_COLOR',
            message: `Goal "${goal.goalId}" of kind "${goal.kind}" must have requiredColor set to null`,
            path: `${goalPath}.requiredColor`,
          });
        }
        if (goal.kind === 'box' && boxCount === 0) {
          errors.push({
            rule: 5,
            severity: 'error',
            code: 'GOAL_UNSATISFIABLE_NO_ENTITY',
            message: `Box goal "${goal.goalId}" has no box entities in the level`,
            path: goalPath,
          });
        }
      }

      if (goal.required) {
        const cellKey = `${goal.position.x}:${goal.position.y}`;
        const existing = requiredGoalsByCell.get(cellKey) ?? [];
        for (const other of existing) {
          if (areRequiredGoalsConflicting(other, goal)) {
            errors.push({
              rule: 5,
              severity: 'error',
              code: 'CONFLICTING_REQUIRED_GOALS',
              message: `Required goal "${goal.goalId}" conflicts with "${other.goalId}" at (${goal.position.x}, ${goal.position.y}) in space "${space.spaceId}"`,
              path: goalPath,
            });
          }
        }
        existing.push(goal);
        requiredGoalsByCell.set(cellKey, existing);
      }
    }
  }

  if (requiredGoalCount === 0) {
    errors.push({
      rule: 5,
      severity: 'error',
      code: 'NO_REQUIRED_GOALS',
      message: 'Level must define at least one required goal (required: true)',
      path: 'spaces',
    });
  }
  if (requiredPlayerGoalCount === 0) {
    errors.push({
      rule: 5,
      severity: 'error',
      code: 'MISSING_REQUIRED_PLAYER_GOAL',
      message: 'Level must define exactly one required player goal (kind: "player", required: true)',
      path: 'spaces',
    });
  } else if (requiredPlayerGoalCount > 1) {
    errors.push({
      rule: 5,
      severity: 'error',
      code: 'MULTIPLE_REQUIRED_PLAYER_GOALS',
      message: `Level must define exactly one required player goal (found ${requiredPlayerGoalCount})`,
      path: 'spaces',
    });
  }

  // Rule 6: entity/reference limits, initialContainmentStack coherence, cycles & max acyclic depth.
  if (limitsValid) {
    for (const [spaceId, count] of entitiesCountBySpace) {
      if (count > limits.maxEntitiesPerSpace) {
        errors.push({
          rule: 6,
          severity: 'error',
          code: 'ENTITIES_PER_SPACE_EXCEEDED',
          message: `Space "${spaceId}" has ${count} entities, exceeding maxEntitiesPerSpace (${limits.maxEntitiesPerSpace})`,
          path: 'entities',
        });
      }
    }
    if (limits.maxReferencesPerSpace !== null) {
      for (const [spaceId, refs] of refsCountByTargetSpace) {
        if (refs > limits.maxReferencesPerSpace) {
          errors.push({
            rule: 6,
            severity: 'error',
            code: 'REFERENCES_PER_SPACE_EXCEEDED',
            message: `Space "${spaceId}" has ${refs} physical references, exceeding maxReferencesPerSpace (${limits.maxReferencesPerSpace})`,
            path: 'entities',
          });
        }
      }
    }
  }

  // Validate initialContainmentStack and confirmed §11b warning for shared-space spawns.
  for (let ei = 0; ei < level.entities.length; ei += 1) {
    const entity = level.entities[ei]!;
    const stack = entity.initialContainmentStack;
    const refCount = refsCountByTargetSpace.get(entity.spaceId) ?? 0;

    if (!stack || stack.length === 0) {
      if (refCount >= 2 && spaceMap.has(entity.spaceId)) {
        warnings.push({
          rule: 6,
          severity: 'warning',
          code: 'SHARED_SPACE_SPAWN_WITHOUT_STACK',
          message: `Entity "${entity.entityId}" spawns inside shared space "${entity.spaceId}" (${refCount} references) without initialContainmentStack`,
          path: `entities[${ei}].initialContainmentStack`,
        });
      }
      continue;
    }

    if (limitsValid && stack.length > limits.maxContainmentDepth) {
      errors.push({
        rule: 6,
        severity: 'error',
        code: 'MAX_DEPTH_EXCEEDED',
        message: `Entity "${entity.entityId}" initialContainmentStack depth (${stack.length}) exceeds maxContainmentDepth (${limits.maxContainmentDepth})`,
        path: `entities[${ei}].initialContainmentStack`,
      });
    }

    let allRefsExist = true;
    for (let k = 0; k < stack.length; k += 1) {
      const instId = stack[k]!;
      if (!instanceMap.has(instId)) {
        allRefsExist = false;
        errors.push({
          rule: 2,
          severity: 'error',
          code: 'INVALID_INSTANCE_REFERENCE',
          message: `Entity "${entity.entityId}" initialContainmentStack[${k}] references unknown instanceId "${instId}"`,
          path: `entities[${ei}].initialContainmentStack[${k}]`,
        });
      }
    }

    if (allRefsExist && (spaceMap.has(entity.spaceId) || parseVirtualSpaceId(entity.spaceId) !== null)) {
      for (let k = 0; k < stack.length; k += 1) {
        const inst = instanceMap.get(stack[k]!)!;
        const instTargetSpace =
          inst.kind === 'epsilon_box' ? formatEpsSpaceId(inst.instanceId, 1) : inst.targetSpaceId;
        const expectedNextSpace =
          k < stack.length - 1 ? instanceMap.get(stack[k + 1]!)!.spaceId : entity.spaceId;
        if (instTargetSpace !== expectedNextSpace) {
          errors.push({
            rule: 6,
            severity: 'error',
            code: 'INVALID_CONTAINMENT_STACK',
            message: `Entity "${entity.entityId}" initialContainmentStack is inconsistent at index ${k}: instance "${inst.instanceId}" targets "${instTargetSpace}", expected "${expectedNextSpace}"`,
            path: `entities[${ei}].initialContainmentStack[${k}]`,
          });
        }
      }
    }
  }

  const orderedSpaceIds = Array.from(spaceMap.keys()).sort(compareBinaryStrings);
  const adjacency = new Map<SpaceId, ReadonlyArray<SpaceId>>();
  for (const id of orderedSpaceIds) {
    adjacency.set(id, Array.from(adjacencySets.get(id) ?? []).sort(compareBinaryStrings));
  }

  const { cyclicSpaceIds, maxAcyclicDepth } = findCyclicSpacesAndMaxDepth(
    orderedSpaceIds,
    adjacency,
    level.rootSpaceId,
    limitsValid ? limits.maxContainmentDepth : 0,
  );

  if (limitsValid && maxAcyclicDepth > limits.maxContainmentDepth) {
    errors.push({
      rule: 6,
      severity: 'error',
      code: 'MAX_DEPTH_EXCEEDED',
      message: `Acyclic containment depth (${maxAcyclicDepth}) exceeds maxContainmentDepth (${limits.maxContainmentDepth})`,
      path: 'entities',
    });
  }

  // Rule 7: dry-run compilation + 4-direction step check when Rules 1..6 pass.
  if (errors.length === 0) {
    try {
      const compiled = compileStaticLevel(level, limits);
      const initialState = buildInitialEngineState(
        compiled,
        'competitive',
        DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
      );
      if (!SHA256_HEX_RE.test(initialState.stateHash)) {
        errors.push({
          rule: 7,
          severity: 'error',
          code: 'DRY_RUN_FAILED',
          message: 'Initial state hash failed format check during dry-run',
        });
      }
      if (initialState.status === 'solved') {
        warnings.push({
          rule: 7,
          severity: 'warning',
          code: 'ALREADY_SOLVED_AT_START',
          message: 'All required goals are already satisfied in the initial state',
        });
      }
      for (const direction of DIRECTIONS) {
        const res = applyMove(initialState, direction);
        if (!SHA256_HEX_RE.test(res.stateHash)) {
          errors.push({
            rule: 7,
            severity: 'error',
            code: 'DRY_RUN_FAILED',
            message: `Dry-run move ${direction} produced invalid stateHash`,
          });
        }
      }
    } catch (err) {
      errors.push({
        rule: 7,
        severity: 'error',
        code: 'DRY_RUN_FAILED',
        message: `Dry-run execution threw an error: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    metrics: {
      spaceCount: spaceMap.size,
      entityCount: level.entities.length,
      maxAcyclicDepth,
      cyclicSpaceIds,
    },
  };
}
