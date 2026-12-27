import type {
  EngineAction,
  EngineEvent,
  LevelDefinition,
  MiniBoardEntityTuple,
  MiniBoardPatch,
  MiniBoardUpdate,
  MiniBoardView,
} from '@parabox/shared';
import { createInitialState, step, type EngineState } from '@parabox/game-engine';

export function isFullMiniBoardView(update: MiniBoardUpdate): update is MiniBoardView {
  return 'entities' in update && Array.isArray(update.entities);
}

function normalizeEntities(
  entities: ReadonlyArray<MiniBoardEntityTuple>,
): MiniBoardEntityTuple[] {
  return entities
    .map((tuple): MiniBoardEntityTuple => [tuple[0], tuple[1], tuple[2]])
    .sort((a, b) => a[0] - b[0]);
}

/**
 * Applies either a full `MiniBoardView` or an incremental `MiniBoardPatch` (MP-02)
 * onto the previous opponent snapshot, returning a normalized `MiniBoardView`.
 */
export function applyMiniBoardUpdate(
  prev: MiniBoardView | undefined,
  update: MiniBoardUpdate,
): MiniBoardView {
  if (isFullMiniBoardView(update)) {
    return {
      v: 1,
      activeSpaceIndex: update.activeSpaceIndex,
      playerDepth: update.playerDepth,
      parentContainerIndex: update.parentContainerIndex,
      entities: normalizeEntities(update.entities),
      satisfiedRequired: update.satisfiedRequired,
      totalRequired: update.totalRequired,
      progressBps: update.progressBps,
      moveCount: update.moveCount,
      undoCount: update.undoCount,
      status: update.status,
    };
  }

  const patch: MiniBoardPatch = update;
  const entityMap = new Map<number, MiniBoardEntityTuple>();

  if (prev && prev.activeSpaceIndex === patch.activeSpaceIndex) {
    for (const [idx, x, y] of prev.entities) {
      entityMap.set(idx, [idx, x, y]);
    }
  }

  for (const removedIdx of patch.removedEntityIndices) {
    entityMap.delete(removedIdx);
  }

  for (const [idx, x, y] of patch.updated) {
    entityMap.set(idx, [idx, x, y]);
  }

  const entities = Array.from(entityMap.values()).sort((a, b) => a[0] - b[0]);
  const totalRequired = prev?.totalRequired ?? Math.max(patch.satisfiedRequired, 1);

  return {
    v: 1,
    activeSpaceIndex: patch.activeSpaceIndex,
    playerDepth: prev?.playerDepth ?? 0,
    parentContainerIndex: prev?.parentContainerIndex ?? null,
    entities,
    satisfiedRequired: patch.satisfiedRequired,
    totalRequired,
    progressBps: patch.progressBps,
    moveCount: patch.moveCount,
    undoCount: patch.undoCount,
    status: patch.status,
  };
}

export type ReconstructedAuthoritativeResult =
  | {
      readonly ok: true;
      readonly state: EngineState;
      readonly hashMatched: boolean;
      readonly lastEvents: ReadonlyArray<EngineEvent>;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

/**
 * Deterministically reconstructs the local visual `EngineState` from server-synced
 * `LevelDefinition` and `appliedInputs` (e.g. on initial `room_sync`, `match_start`,
 * or reconnect after `MP-04`), verifying parity with the server's `stateHash`.
 */
export function reconstructAuthoritativeState(
  level: LevelDefinition,
  maxUndoCount: number,
  appliedInputs: ReadonlyArray<EngineAction>,
  expectedHash?: string,
): ReconstructedAuthoritativeResult {
  const init = createInitialState(level, {
    mode: 'competitive',
    maxUndoCount,
  });

  if (!init.ok) {
    const firstErr = init.errors[0]?.message ?? 'Invalid level definition received from server.';
    return { ok: false, error: firstErr };
  }

  let current = init.state;
  let lastEvents: ReadonlyArray<EngineEvent> = [];

  for (const action of appliedInputs) {
    const res = step(current, action);
    current = res.nextState;
    lastEvents = res.events;
  }

  const hashMatched = expectedHash === undefined || current.stateHash === expectedHash;

  return {
    ok: true,
    state: current,
    hashMatched,
    lastEvents,
  };
}
