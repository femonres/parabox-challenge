import type {
  EntityDefinition,
  GoalDefinition,
  LevelDefinition,
  Openings,
  SpaceDefinition,
} from '@parabox/shared';
import { CURRENT_LEVEL_SCHEMA_VERSION } from '@parabox/shared';

export const ALL_OPEN: Openings = { UP: true, DOWN: true, LEFT: true, RIGHT: true };

export function makeOpenings(sides: Partial<Openings>): Openings {
  return {
    UP: sides.UP ?? false,
    DOWN: sides.DOWN ?? false,
    LEFT: sides.LEFT ?? false,
    RIGHT: sides.RIGHT ?? false,
  };
}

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

export function makeSpace(
  spaceId: string,
  width: number,
  height: number,
  overrides: Partial<Pick<SpaceDefinition, 'walls' | 'goals' | 'specialTiles'>> = {},
): SpaceDefinition {
  return {
    spaceId,
    width,
    height,
    walls: overrides.walls ?? [],
    goals: overrides.goals ?? [],
    specialTiles: overrides.specialTiles ?? [],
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
