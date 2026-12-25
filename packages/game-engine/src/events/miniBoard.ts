import type {
  MiniBoardEntityTuple,
  MiniBoardOptions,
  MiniBoardPatch,
  MiniBoardView,
} from '@parabox/shared';
import type { EngineState } from '../model/types.js';
import { getEffectiveSpace, parseVirtualAnchorId } from '../model/virtualSpaces.js';

/**
 * Projects a compact dynamic view of the active space (default: player's current space)
 * so Colyseus rooms with up to 8 players can stream live opponent mini-boards (MP-02)
 * without resending static walls, UUIDs, or all spaces.
 */
export function extractMiniBoardView(
  state: EngineState,
  options?: MiniBoardOptions,
): MiniBoardView {
  const focus = options?.focus ?? 'player_space';
  const player = state.entities.get(state.compiled.playerEntityId)!;
  const activeSpaceId = focus === 'root_space' ? state.compiled.rootSpaceId : player.spaceId;
  const activeSpace = getEffectiveSpace(state.compiled, activeSpaceId)!;

  const entities: MiniBoardEntityTuple[] = [];
  for (let i = 0; i < state.compiled.orderedEntityIds.length; i += 1) {
    const entityId = state.compiled.orderedEntityIds[i]!;
    const entity = state.entities.get(entityId)!;
    if (entity.spaceId === activeSpaceId) {
      entities.push([i, entity.position.x, entity.position.y]);
    }
  }

  const topInstanceId = player.containmentStack.at(-1);
  let parentContainerIndex: number | null = null;
  if (topInstanceId !== undefined) {
    const parentEntityId = state.compiled.instanceToEntityId.get(topInstanceId);
    if (parentEntityId !== undefined) {
      parentContainerIndex = state.compiled.entityIndexById.get(parentEntityId) ?? null;
    } else {
      const parsedAnchor = parseVirtualAnchorId(topInstanceId);
      if (parsedAnchor) {
        const baseEntityId = state.compiled.instanceToEntityId.get(parsedAnchor.baseInstanceId);
        if (baseEntityId !== undefined) {
          parentContainerIndex = state.compiled.entityIndexById.get(baseEntityId) ?? null;
        }
      }
    }
  }

  return {
    v: 1,
    activeSpaceIndex: activeSpace.spaceIndex,
    playerDepth: player.containmentStack.length,
    parentContainerIndex,
    entities,
    satisfiedRequired: state.goalProgress.satisfiedRequired,
    totalRequired: state.goalProgress.totalRequired,
    progressBps: state.goalProgress.progressBps,
    moveCount: state.moveCount,
    undoCount: state.undoCount,
    status: state.status,
  };
}

/**
 * Computes a minimal delta between two consecutive MiniBoardView snapshots.
 * Returns a full `MiniBoardView` whenever `activeSpaceIndex`, `playerDepth`, or
 * `parentContainerIndex` changed (including self-containment entries), `null` when
 * nothing changed, or a compact `MiniBoardPatch` otherwise.
 */
export function diffMiniBoardView(
  prev: MiniBoardView,
  next: MiniBoardView,
): MiniBoardView | MiniBoardPatch | null {
  if (
    prev.activeSpaceIndex !== next.activeSpaceIndex ||
    prev.playerDepth !== next.playerDepth ||
    prev.parentContainerIndex !== next.parentContainerIndex
  ) {
    return next;
  }

  const prevByIndex = new Map<number, readonly [number, number]>();
  for (const [idx, x, y] of prev.entities) {
    prevByIndex.set(idx, [x, y]);
  }

  const nextIndices = new Set<number>();
  const updated: MiniBoardEntityTuple[] = [];
  for (const tuple of next.entities) {
    const [idx, x, y] = tuple;
    nextIndices.add(idx);
    const prevPos = prevByIndex.get(idx);
    if (!prevPos || prevPos[0] !== x || prevPos[1] !== y) {
      updated.push([idx, x, y]);
    }
  }

  const removedEntityIndices: number[] = [];
  for (const [idx] of prev.entities) {
    if (!nextIndices.has(idx)) {
      removedEntityIndices.push(idx);
    }
  }
  removedEntityIndices.sort((a, b) => a - b);

  const metaChanged =
    prev.satisfiedRequired !== next.satisfiedRequired ||
    prev.totalRequired !== next.totalRequired ||
    prev.progressBps !== next.progressBps ||
    prev.moveCount !== next.moveCount ||
    prev.undoCount !== next.undoCount ||
    prev.status !== next.status;

  if (updated.length === 0 && removedEntityIndices.length === 0 && !metaChanged) {
    return null;
  }

  return {
    v: 1,
    activeSpaceIndex: next.activeSpaceIndex,
    updated,
    removedEntityIndices,
    satisfiedRequired: next.satisfiedRequired,
    progressBps: next.progressBps,
    moveCount: next.moveCount,
    undoCount: next.undoCount,
    status: next.status,
  };
}
