import type { EngineActionType, EntityId, RejectionReason } from '@parabox/shared';
import { computeStateHashFromParts } from '../hash/canonical.js';
import { occupancyKey } from '../model/geometry.js';
import type { EngineState, EntityState, StepResult, UndoNode } from '../model/types.js';

export function rejectAction(
  state: EngineState,
  actionType: EngineActionType,
  reason: RejectionReason,
): StepResult {
  return {
    nextState: state,
    accepted: false,
    countsAsValidMove: false,
    rejectedReason: reason,
    events: [
      {
        type: 'action_rejected',
        eventIndex: 0,
        actionType,
        reason,
      },
    ],
    stateHash: state.stateHash,
  };
}

/**
 * Returns a persistent linked-list head truncated to at most `maxKeep` nodes
 * without mutating any existing `UndoNode` referenced by prior states (GE-02).
 */
export function trimUndoChain(head: UndoNode | null, maxKeep: number): UndoNode | null {
  if (head === null || maxKeep <= 0) {
    return null;
  }
  if (head.length <= maxKeep) {
    return head;
  }

  const keptDeltas = [];
  let cursor: UndoNode | null = head;
  while (cursor !== null && keptDeltas.length < maxKeep) {
    keptDeltas.push(cursor.delta);
    cursor = cursor.prev;
  }

  let rebuilt: UndoNode | null = null;
  for (let i = keptDeltas.length - 1; i >= 0; i -= 1) {
    rebuilt = {
      delta: keptDeltas[i]!,
      prev: rebuilt,
      length: rebuilt === null ? 1 : rebuilt.length + 1,
    };
  }
  return rebuilt;
}

/**
 * Applies `undo` according to GR-08 and GE-02:
 * - Never decrements `moveCount`.
 * - Increments `undoCount`.
 * - In competitive mode, enforces `maxUndoCount` (checks limit before empty stack).
 * - Always recomputes `stateHash` from updated board and counters.
 */
export function applyUndo(state: EngineState): StepResult {
  if (state.mode === 'competitive' && state.status === 'solved') {
    return rejectAction(state, 'undo', 'ALREADY_SOLVED');
  }
  if (state.maxUndoCount !== null && state.undoCount >= state.maxUndoCount) {
    return rejectAction(state, 'undo', 'UNDO_LIMIT_REACHED');
  }
  if (state.undoHead === null) {
    return rejectAction(state, 'undo', 'NOTHING_TO_UNDO');
  }

  const head = state.undoHead;
  const delta = head.delta;

  const nextEntities = new Map<EntityId, EntityState>(state.entities);
  const nextOccupancy = new Map<string, EntityId>(state.occupancyIndex);

  // Clear current positions first to avoid transient key overwrites during swaps.
  for (const change of delta.entityChanges) {
    const current = state.entities.get(change.entityId)!;
    const curKey = occupancyKey(current.spaceId, current.position.x, current.position.y);
    if (nextOccupancy.get(curKey) === change.entityId) {
      nextOccupancy.delete(curKey);
    }
  }

  for (const change of delta.entityChanges) {
    const current = state.entities.get(change.entityId)!;
    const restored: EntityState = {
      ...current,
      spaceId: change.prevSpaceId,
      position: { x: change.prevPosition.x, y: change.prevPosition.y },
      containmentStack: [...change.prevStack],
    };
    nextEntities.set(change.entityId, restored);
    nextOccupancy.set(
      occupancyKey(restored.spaceId, restored.position.x, restored.position.y),
      change.entityId,
    );
  }

  const nextMoveCount = state.moveCount;
  const nextUndoCount = state.undoCount + 1;
  const remainingUndos =
    state.maxUndoCount === null ? null : Math.max(0, state.maxUndoCount - nextUndoCount);
  const nextUndoHead =
    state.maxUndoCount === null ? head.prev : trimUndoChain(head.prev, remainingUndos ?? 0);

  const nextStateHash = computeStateHashFromParts(
    state.compiled.staticDigest,
    state.mode,
    delta.prevStatus,
    nextMoveCount,
    nextUndoCount,
    state.compiled.orderedEntityIds,
    nextEntities,
  );

  const nextState: EngineState = {
    compiled: state.compiled,
    mode: state.mode,
    maxUndoCount: state.maxUndoCount,
    entities: nextEntities,
    occupancyIndex: nextOccupancy,
    status: delta.prevStatus,
    goalProgress: delta.prevGoalProgress,
    moveCount: nextMoveCount,
    undoCount: nextUndoCount,
    validMoveSeq: state.validMoveSeq,
    undoHead: nextUndoHead,
    stateHash: nextStateHash,
  };

  return {
    nextState,
    accepted: true,
    countsAsValidMove: false,
    events: [
      {
        type: 'undo_applied',
        eventIndex: 0,
        restoredMoveCount: nextMoveCount,
        undoCount: nextUndoCount,
        remainingUndos,
        stateHash: nextStateHash,
      },
    ],
    stateHash: nextStateHash,
  };
}

/**
 * Applies `reset` according to GR-08:
 * - Restores board to `initialBoardState` and clears `undoHead`.
 * - In `normal` mode, resets `moveCount` and `undoCount` to 0.
 * - In `competitive` mode, preserves accumulated `moveCount` and `undoCount`.
 * - Always recomputes `stateHash`.
 */
export function applyReset(state: EngineState): StepResult {
  if (state.mode === 'competitive' && state.status === 'solved') {
    return rejectAction(state, 'reset', 'ALREADY_SOLVED');
  }

  const nextMoveCount = state.mode === 'normal' ? 0 : state.moveCount;
  const nextUndoCount = state.mode === 'normal' ? 0 : state.undoCount;
  const remainingUndos =
    state.maxUndoCount === null ? null : Math.max(0, state.maxUndoCount - nextUndoCount);

  const nextStateHash = computeStateHashFromParts(
    state.compiled.staticDigest,
    state.mode,
    state.compiled.initialStatus,
    nextMoveCount,
    nextUndoCount,
    state.compiled.orderedEntityIds,
    state.compiled.initialBoardState,
  );

  const nextState: EngineState = {
    compiled: state.compiled,
    mode: state.mode,
    maxUndoCount: state.maxUndoCount,
    entities: state.compiled.initialBoardState,
    occupancyIndex: state.compiled.initialOccupancyIndex,
    status: state.compiled.initialStatus,
    goalProgress: state.compiled.initialGoalProgress,
    moveCount: nextMoveCount,
    undoCount: nextUndoCount,
    validMoveSeq: state.validMoveSeq,
    undoHead: null,
    stateHash: nextStateHash,
  };

  return {
    nextState,
    accepted: true,
    countsAsValidMove: false,
    events: [
      {
        type: 'reset_applied',
        eventIndex: 0,
        moveCount: nextMoveCount,
        undoCount: nextUndoCount,
        remainingUndos,
        stateHash: nextStateHash,
      },
    ],
    stateHash: nextStateHash,
  };
}
