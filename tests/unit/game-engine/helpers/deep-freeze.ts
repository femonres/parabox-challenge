import type { EngineState, EntityState } from '@parabox/game-engine';

/**
 * Recursively freezes plain objects and arrays (skipping Map/Set internal slots
 * which JS does not make immutable via Object.freeze — verified separately below).
 */
export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const obj = value as unknown as object;
  if (seen.has(obj)) {
    return value;
  }
  seen.add(obj);

  if (obj instanceof Map) {
    for (const [k, v] of obj.entries()) {
      deepFreeze(k, seen);
      deepFreeze(v, seen);
    }
    return value;
  }

  if (obj instanceof Set) {
    for (const v of obj.values()) {
      deepFreeze(v, seen);
    }
    return value;
  }

  if (Array.isArray(obj)) {
    for (const item of obj) {
      deepFreeze(item, seen);
    }
    Object.freeze(obj);
    return value;
  }

  for (const key of Reflect.ownKeys(obj)) {
    const prop = (obj as Record<PropertyKey, unknown>)[key];
    deepFreeze(prop, seen);
  }
  Object.freeze(obj);
  return value;
}

export interface EngineStateMapSnapshot {
  readonly entitiesEntries: ReadonlyArray<readonly [string, EntityState]>;
  readonly occupancyEntries: ReadonlyArray<readonly [string, string]>;
  readonly entityCount: number;
  readonly occupancyCount: number;
  readonly stateHash: string;
  readonly moveCount: number;
  readonly undoCount: number;
  readonly validMoveSeq: number;
}

/**
 * Captures exact Map entries of an EngineState before `step(state, action)` so tests
 * can prove Map instances were never mutated in place.
 */
export function snapshotEngineStateMaps(state: EngineState): EngineStateMapSnapshot {
  return {
    entitiesEntries: Array.from(state.entities.entries()),
    occupancyEntries: Array.from(state.occupancyIndex.entries()),
    entityCount: state.entities.size,
    occupancyCount: state.occupancyIndex.size,
    stateHash: state.stateHash,
    moveCount: state.moveCount,
    undoCount: state.undoCount,
    validMoveSeq: state.validMoveSeq,
  };
}

/**
 * Asserts strict non-mutation of all EngineState Maps and scalar counters against a prior snapshot.
 */
export function assertStateMapsUnchanged(
  state: EngineState,
  snapshot: EngineStateMapSnapshot,
): void {
  if (state.stateHash !== snapshot.stateHash) {
    throw new Error(`State hash mutated in place: ${snapshot.stateHash} -> ${state.stateHash}`);
  }
  if (
    state.moveCount !== snapshot.moveCount ||
    state.undoCount !== snapshot.undoCount ||
    state.validMoveSeq !== snapshot.validMoveSeq
  ) {
    throw new Error('EngineState counters mutated in place');
  }
  if (state.entities.size !== snapshot.entityCount) {
    throw new Error(
      `state.entities size mutated: ${snapshot.entityCount} -> ${state.entities.size}`,
    );
  }
  for (const [id, prevEntity] of snapshot.entitiesEntries) {
    const current = state.entities.get(id);
    if (current !== prevEntity) {
      throw new Error(`state.entities entry "${id}" mutated or replaced in place`);
    }
  }
  if (state.occupancyIndex.size !== snapshot.occupancyCount) {
    throw new Error(
      `state.occupancyIndex size mutated: ${snapshot.occupancyCount} -> ${state.occupancyIndex.size}`,
    );
  }
  for (const [key, prevOccupant] of snapshot.occupancyEntries) {
    if (state.occupancyIndex.get(key) !== prevOccupant) {
      throw new Error(`state.occupancyIndex key "${key}" mutated in place`);
    }
  }
}
