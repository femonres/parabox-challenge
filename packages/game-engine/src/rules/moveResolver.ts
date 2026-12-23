import type {
  Direction,
  EngineEvent,
  EntityId,
  GridPos,
  InstanceId,
  MoveCause,
  RejectionReason,
  SpaceId,
} from '@parabox/shared';
import { computeStateHashFromParts } from '../hash/canonical.js';
import { trimUndoChain } from '../history/history.js';
import {
  compareBinaryStrings,
  DIRECTION_VECTORS,
  getCentralOpeningCell,
  isAtCentralExitCell,
  isContainerKind,
  isInsideBounds,
  occupancyKey,
  OPPOSITE_DIRECTION,
} from '../model/geometry.js';
import {
  isSpaceWall,
  type EngineState,
  type EntityDelta,
  type EntityState,
  type StepResult,
  type UndoNode,
} from '../model/types.js';
import { buildGoalStateChangedEvents, evaluateGoalProgress } from './goals.js';

type JournalEntry =
  | { readonly kind: 'entity'; readonly entityId: EntityId; readonly hadEntry: boolean; readonly prev: EntityState | undefined }
  | { readonly kind: 'occ'; readonly key: string; readonly hadEntry: boolean; readonly prev: EntityId | null | undefined }
  | { readonly kind: 'orig'; readonly entityId: EntityId }
  | { readonly kind: 'visited'; readonly key: string };

interface Savepoint {
  readonly journalLen: number;
  readonly eventsLen: number;
}

interface MoveContext {
  readonly baseState: EngineState;
  readonly workingEntities: Map<EntityId, EntityState>;
  readonly workingOccupancy: Map<string, EntityId | null>;
  readonly changedOriginal: Map<EntityId, EntityDelta>;
  readonly journal: JournalEntry[];
  readonly events: EngineEvent[];
  readonly activePushKeys: Set<string>;
  readonly activeEntryKeys: Set<string>;
  readonly visitedSubStates: Set<string>;
  resolutionSteps: number; // Never rolled back: guarantees anti-DoS bound (GE-04)
}

type InternalResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: RejectionReason;
      readonly spaceId?: SpaceId;
      readonly pos?: GridPos;
      readonly direction?: Direction;
      readonly blockingEntityId?: EntityId;
    };

function isHardAbortReason(reason: RejectionReason): boolean {
  return (
    reason === 'CYCLE_DETECTED' ||
    reason === 'MAX_DEPTH_EXCEEDED' ||
    reason === 'MAX_RESOLUTION_STEPS_EXCEEDED'
  );
}

function getWorkingEntity(ctx: MoveContext, entityId: EntityId): EntityState {
  return ctx.workingEntities.get(entityId) ?? ctx.baseState.entities.get(entityId)!;
}

function getWorkingOccupancy(
  ctx: MoveContext,
  spaceId: SpaceId,
  x: number,
  y: number,
): EntityId | undefined {
  const key = occupancyKey(spaceId, x, y);
  if (ctx.workingOccupancy.has(key)) {
    const val = ctx.workingOccupancy.get(key);
    return val === null ? undefined : val;
  }
  return ctx.baseState.occupancyIndex.get(key);
}

function takeSavepoint(ctx: MoveContext): Savepoint {
  return {
    journalLen: ctx.journal.length,
    eventsLen: ctx.events.length,
  };
}

function restoreSavepoint(ctx: MoveContext, sp: Savepoint): void {
  for (let i = ctx.journal.length - 1; i >= sp.journalLen; i -= 1) {
    const entry = ctx.journal[i]!;
    switch (entry.kind) {
      case 'entity':
        if (entry.hadEntry && entry.prev !== undefined) {
          ctx.workingEntities.set(entry.entityId, entry.prev);
        } else {
          ctx.workingEntities.delete(entry.entityId);
        }
        break;
      case 'occ':
        if (entry.hadEntry && entry.prev !== undefined) {
          ctx.workingOccupancy.set(entry.key, entry.prev);
        } else {
          ctx.workingOccupancy.delete(entry.key);
        }
        break;
      case 'orig':
        ctx.changedOriginal.delete(entry.entityId);
        break;
      case 'visited':
        ctx.visitedSubStates.delete(entry.key);
        break;
    }
  }
  ctx.journal.length = sp.journalLen;
  ctx.events.length = sp.eventsLen;
}

function setWorkingOccupancy(ctx: MoveContext, key: string, value: EntityId | null): void {
  const hadEntry = ctx.workingOccupancy.has(key);
  const prev = ctx.workingOccupancy.get(key);
  ctx.journal.push({ kind: 'occ', key, hadEntry, prev });
  ctx.workingOccupancy.set(key, value);
}

function relocateEntity(
  ctx: MoveContext,
  entityId: EntityId,
  toSpaceId: SpaceId,
  toPos: GridPos,
  nextStack: ReadonlyArray<InstanceId>,
): void {
  const current = getWorkingEntity(ctx, entityId);
  const fromKey = occupancyKey(current.spaceId, current.position.x, current.position.y);
  const toKey = occupancyKey(toSpaceId, toPos.x, toPos.y);

  if (!ctx.changedOriginal.has(entityId)) {
    const baseEntity = ctx.baseState.entities.get(entityId)!;
    ctx.changedOriginal.set(entityId, {
      entityId,
      prevSpaceId: baseEntity.spaceId,
      prevPosition: { x: baseEntity.position.x, y: baseEntity.position.y },
      prevStack: [...baseEntity.containmentStack],
    });
    ctx.journal.push({ kind: 'orig', entityId });
  }

  const hadEntity = ctx.workingEntities.has(entityId);
  const prevEntity = ctx.workingEntities.get(entityId);
  ctx.journal.push({ kind: 'entity', entityId, hadEntry: hadEntity, prev: prevEntity });

  const updated: EntityState = {
    ...current,
    spaceId: toSpaceId,
    position: { x: toPos.x, y: toPos.y },
    containmentStack: [...nextStack],
  };
  ctx.workingEntities.set(entityId, updated);

  if (fromKey !== toKey) {
    if (getWorkingOccupancy(ctx, current.spaceId, current.position.x, current.position.y) === entityId) {
      setWorkingOccupancy(ctx, fromKey, null);
    }
    setWorkingOccupancy(ctx, toKey, entityId);
  }
}

function hashDeltaOverlay(ctx: MoveContext): string {
  if (ctx.workingEntities.size === 0) return '';
  const ids = Array.from(ctx.workingEntities.keys()).sort(compareBinaryStrings);
  const tuples: unknown[] = [];
  for (const id of ids) {
    const e = ctx.workingEntities.get(id)!;
    tuples.push([id, e.spaceId, e.position.x, e.position.y, e.containmentStack.length]);
  }
  return JSON.stringify(tuples);
}

interface ExitHop {
  readonly fromSpaceId: SpaceId;
  readonly fromPos: GridPos;
  readonly toSpaceId: SpaceId;
  readonly toPos: GridPos;
  readonly containerEntityId: EntityId;
  readonly containerInstanceId: InstanceId;
  readonly newContainmentDepth: number;
}

function resolveExitChain(
  entityId: EntityId,
  initialSpaceId: SpaceId,
  initialPos: GridPos,
  direction: Direction,
  stepDepth: number,
  cause: MoveCause,
  ctx: MoveContext,
): InternalResult {
  const compiled = ctx.baseState.compiled;
  const { dx, dy } = DIRECTION_VECTORS[direction];
  const entity = getWorkingEntity(ctx, entityId);

  const simStack: InstanceId[] = [...entity.containmentStack];
  const hops: ExitHop[] = [];
  const chainKeys = new Set<string>();

  let frameSpaceId = initialSpaceId;
  let framePos: GridPos = initialPos;

  while (true) {
    ctx.resolutionSteps += 1;
    if (ctx.resolutionSteps > compiled.limits.maxResolutionStepsPerMove) {
      return {
        ok: false,
        reason: 'MAX_RESOLUTION_STEPS_EXCEEDED',
        spaceId: frameSpaceId,
        pos: framePos,
        direction,
      };
    }

    const frameSpace = compiled.spacesById.get(frameSpaceId)!;
    const refs = compiled.refsByTargetSpaceId.get(frameSpaceId) ?? [];

    if (refs.length === 0) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_BOUNDARY',
        spaceId: frameSpaceId,
        pos: framePos,
        direction,
      };
    }

    if (!isAtCentralExitCell(frameSpace.width, frameSpace.height, framePos, direction)) {
      return {
        ok: false,
        reason: 'OPENING_NOT_CENTERED_OR_EVEN_SIDE',
        spaceId: frameSpaceId,
        pos: framePos,
        direction,
      };
    }

    const topInstanceId = simStack.at(-1);
    let parentInstanceId: InstanceId;
    if (topInstanceId !== undefined && refs.includes(topInstanceId)) {
      parentInstanceId = topInstanceId;
      simStack.pop();
    } else if (refs.length === 1) {
      parentInstanceId = refs[0]!;
    } else {
      return {
        ok: false,
        reason: 'AMBIGUOUS_EXIT_STACK',
        spaceId: frameSpaceId,
        pos: framePos,
        direction,
      };
    }

    const chainKey = `${entityId}|exit|${parentInstanceId}|${direction}`;
    if (chainKeys.has(chainKey)) {
      return {
        ok: false,
        reason: 'CYCLE_DETECTED',
        spaceId: frameSpaceId,
        pos: framePos,
        direction,
      };
    }
    chainKeys.add(chainKey);

    const parentEntityId = compiled.instanceToEntityId.get(parentInstanceId)!;
    const parentEntity = getWorkingEntity(ctx, parentEntityId);
    if (!parentEntity.openings || !parentEntity.openings[direction]) {
      return {
        ok: false,
        reason: 'OPENING_MISSING',
        spaceId: frameSpaceId,
        pos: framePos,
        direction,
        blockingEntityId: parentEntityId,
      };
    }

    const parentSpace = compiled.spacesById.get(parentEntity.spaceId)!;
    const outX = parentEntity.position.x + dx;
    const outY = parentEntity.position.y + dy;

    if (!isInsideBounds(parentSpace.width, parentSpace.height, outX, outY)) {
      // Intermediate hop of a chained exit (B -> A -> outer): use parentEntity.position
      // so every event coordinate remains valid and non-negative per GridPosSchema.
      hops.push({
        fromSpaceId: frameSpaceId,
        fromPos: { x: framePos.x, y: framePos.y },
        toSpaceId: parentSpace.spaceId,
        toPos: { x: parentEntity.position.x, y: parentEntity.position.y },
        containerEntityId: parentEntityId,
        containerInstanceId: parentInstanceId,
        newContainmentDepth: simStack.length,
      });
      frameSpaceId = parentSpace.spaceId;
      framePos = { x: parentEntity.position.x, y: parentEntity.position.y };
      continue;
    }

    const outPos: GridPos = { x: outX, y: outY };
    if (isSpaceWall(parentSpace, outPos)) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_WALL',
        spaceId: parentSpace.spaceId,
        pos: outPos,
        direction,
      };
    }

    const outerOccupantId = getWorkingOccupancy(ctx, parentSpace.spaceId, outPos.x, outPos.y);
    if (outerOccupantId !== undefined) {
      // Confirmed §11a (GR-04): push symmetry on exit reuses resolvePush in the same direction.
      const pushRes = resolvePush(outerOccupantId, direction, stepDepth + 1, 'pushed', ctx);
      if (!pushRes.ok) {
        return pushRes;
      }
      if (getWorkingOccupancy(ctx, parentSpace.spaceId, outPos.x, outPos.y) !== undefined) {
        return {
          ok: false,
          reason: 'CYCLE_DETECTED',
          spaceId: parentSpace.spaceId,
          pos: outPos,
          direction,
          blockingEntityId: outerOccupantId,
        };
      }
    }

    hops.push({
      fromSpaceId: frameSpaceId,
      fromPos: { x: framePos.x, y: framePos.y },
      toSpaceId: parentSpace.spaceId,
      toPos: outPos,
      containerEntityId: parentEntityId,
      containerInstanceId: parentInstanceId,
      newContainmentDepth: simStack.length,
    });

    relocateEntity(ctx, entityId, parentSpace.spaceId, outPos, simStack);

    for (const hop of hops) {
      ctx.events.push({
        type: 'exited_box',
        eventIndex: ctx.events.length,
        stepDepth,
        entityId,
        entityKind: entity.kind,
        fromSpaceId: hop.fromSpaceId,
        fromPos: hop.fromPos,
        toSpaceId: hop.toSpaceId,
        toPos: hop.toPos,
        containerEntityId: hop.containerEntityId,
        containerInstanceId: hop.containerInstanceId,
        exitSide: direction,
        direction,
        newContainmentDepth: hop.newContainmentDepth,
        cause,
      });
    }

    return { ok: true };
  }
}

function resolvePush(
  entityId: EntityId,
  direction: Direction,
  stepDepth: number,
  cause: MoveCause,
  ctx: MoveContext,
): InternalResult {
  const compiled = ctx.baseState.compiled;

  ctx.resolutionSteps += 1;
  if (ctx.resolutionSteps > compiled.limits.maxResolutionStepsPerMove) {
    return {
      ok: false,
      reason: 'MAX_RESOLUTION_STEPS_EXCEEDED',
      direction,
    };
  }

  const entity = getWorkingEntity(ctx, entityId);
  const { spaceId, position } = entity;
  const pushKey = `${entityId}|${spaceId.length}:${spaceId}|${position.x}|${position.y}|${direction}`;

  // Deliberately excludes containmentStack so infinite recursive entry loops are detected immediately.
  if (ctx.activePushKeys.has(pushKey)) {
    return {
      ok: false,
      reason: 'CYCLE_DETECTED',
      spaceId,
      pos: { x: position.x, y: position.y },
      direction,
      blockingEntityId: entityId,
    };
  }

  const subStateKey = `${pushKey}|${entity.containmentStack.length}|${hashDeltaOverlay(ctx)}`;
  if (ctx.visitedSubStates.has(subStateKey)) {
    return {
      ok: false,
      reason: 'CYCLE_DETECTED',
      spaceId,
      pos: { x: position.x, y: position.y },
      direction,
      blockingEntityId: entityId,
    };
  }

  ctx.activePushKeys.add(pushKey);
  ctx.visitedSubStates.add(subStateKey);
  ctx.journal.push({ kind: 'visited', key: subStateKey });

  try {
    const space = compiled.spacesById.get(spaceId)!;
    const { dx, dy } = DIRECTION_VECTORS[direction];
    const nextX = position.x + dx;
    const nextY = position.y + dy;

    if (!isInsideBounds(space.width, space.height, nextX, nextY)) {
      return resolveExitChain(entityId, spaceId, position, direction, stepDepth, cause, ctx);
    }

    const nextPos: GridPos = { x: nextX, y: nextY };
    if (isSpaceWall(space, nextPos)) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_WALL',
        spaceId,
        pos: nextPos,
        direction,
      };
    }

    const occupantId = getWorkingOccupancy(ctx, spaceId, nextPos.x, nextPos.y);
    if (occupantId === undefined) {
      relocateEntity(ctx, entityId, spaceId, nextPos, entity.containmentStack);
      ctx.events.push({
        type: 'entity_moved',
        eventIndex: ctx.events.length,
        stepDepth,
        entityId,
        entityKind: entity.kind,
        spaceId,
        fromPos: { x: position.x, y: position.y },
        toPos: nextPos,
        direction,
        cause,
      });
      return { ok: true };
    }

    // Attempt 1 (GR-03 priority): always try pushing the occupant BEFORE entering it.
    const savepoint = takeSavepoint(ctx);
    const pushRes = resolvePush(occupantId, direction, stepDepth + 1, 'pushed', ctx);
    if (pushRes.ok) {
      // Defensive check against self-referential re-occupation of nextPos.
      if (getWorkingOccupancy(ctx, spaceId, nextPos.x, nextPos.y) !== undefined) {
        restoreSavepoint(ctx, savepoint);
        return {
          ok: false,
          reason: 'CYCLE_DETECTED',
          spaceId,
          pos: nextPos,
          direction,
          blockingEntityId: occupantId,
        };
      }
      relocateEntity(ctx, entityId, spaceId, nextPos, entity.containmentStack);
      ctx.events.push({
        type: 'entity_moved',
        eventIndex: ctx.events.length,
        stepDepth,
        entityId,
        entityKind: entity.kind,
        spaceId,
        fromPos: { x: position.x, y: position.y },
        toPos: nextPos,
        direction,
        cause,
      });
      return { ok: true };
    }

    restoreSavepoint(ctx, savepoint);

    // Never mask cycle or safety-limit aborts by attempting container entry (GR-06).
    if (isHardAbortReason(pushRes.reason)) {
      return pushRes;
    }

    // Attempt 2 (GR-03): attempt recursive entry only when pushing the occupant was blocked.
    const occupant = getWorkingEntity(ctx, occupantId);
    if (!isContainerKind(occupant.kind) || occupant.instanceId === null || occupant.targetSpaceId === null || occupant.openings === null) {
      return pushRes;
    }

    const entrySide = OPPOSITE_DIRECTION[direction];
    if (!occupant.openings[entrySide]) {
      return {
        ok: false,
        reason: 'OPENING_MISSING',
        spaceId,
        pos: nextPos,
        direction,
        blockingEntityId: occupantId,
      };
    }

    const destSpace = compiled.spacesById.get(occupant.targetSpaceId)!;
    const entryPos = getCentralOpeningCell(destSpace.width, destSpace.height, entrySide);
    if (entryPos === null) {
      return {
        ok: false,
        reason: 'OPENING_NOT_CENTERED_OR_EVEN_SIDE',
        spaceId: destSpace.spaceId,
        direction,
        blockingEntityId: occupantId,
      };
    }

    const entryKey = `${entityId}|${occupant.instanceId}|${entrySide}`;
    if (ctx.activeEntryKeys.has(entryKey)) {
      return {
        ok: false,
        reason: 'CYCLE_DETECTED',
        spaceId: destSpace.spaceId,
        pos: entryPos,
        direction,
        blockingEntityId: occupantId,
      };
    }

    const currentEntity = getWorkingEntity(ctx, entityId);
    if (currentEntity.containmentStack.length + 1 > compiled.limits.maxContainmentDepth) {
      return {
        ok: false,
        reason: 'MAX_DEPTH_EXCEEDED',
        spaceId: destSpace.spaceId,
        pos: entryPos,
        direction,
        blockingEntityId: occupantId,
      };
    }

    if (isSpaceWall(destSpace, entryPos)) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_WALL',
        spaceId: destSpace.spaceId,
        pos: entryPos,
        direction,
      };
    }

    ctx.activeEntryKeys.add(entryKey);
    try {
      const innerOccupantId = getWorkingOccupancy(ctx, destSpace.spaceId, entryPos.x, entryPos.y);
      if (innerOccupantId !== undefined) {
        const innerRes = resolvePush(innerOccupantId, direction, stepDepth + 1, 'pushed', ctx);
        if (!innerRes.ok) {
          return innerRes;
        }
      }

      if (getWorkingOccupancy(ctx, destSpace.spaceId, entryPos.x, entryPos.y) !== undefined) {
        return {
          ok: false,
          reason: 'CYCLE_DETECTED',
          spaceId: destSpace.spaceId,
          pos: entryPos,
          direction,
          blockingEntityId: entityId,
        };
      }

      const freshEntity = getWorkingEntity(ctx, entityId);
      const nextStack = [...freshEntity.containmentStack, occupant.instanceId];
      relocateEntity(ctx, entityId, destSpace.spaceId, entryPos, nextStack);

      ctx.events.push({
        type: 'entered_box',
        eventIndex: ctx.events.length,
        stepDepth,
        entityId,
        entityKind: freshEntity.kind,
        fromSpaceId: spaceId,
        fromPos: { x: position.x, y: position.y },
        toSpaceId: destSpace.spaceId,
        toPos: entryPos,
        containerEntityId: occupantId,
        containerInstanceId: occupant.instanceId,
        entrySide,
        direction,
        newContainmentDepth: nextStack.length,
        cause,
      });
      return { ok: true };
    } finally {
      ctx.activeEntryKeys.delete(entryKey);
    }
  } finally {
    ctx.activePushKeys.delete(pushKey);
  }
}

export function applyMove(state: EngineState, direction: Direction): StepResult {
  if (state.status === 'solved') {
    return {
      nextState: state,
      accepted: false,
      countsAsValidMove: false,
      rejectedReason: 'ALREADY_SOLVED',
      events: [
        {
          type: 'action_rejected',
          eventIndex: 0,
          actionType: 'move',
          reason: 'ALREADY_SOLVED',
          direction,
        },
      ],
      stateHash: state.stateHash,
    };
  }

  const ctx: MoveContext = {
    baseState: state,
    workingEntities: new Map(),
    workingOccupancy: new Map(),
    changedOriginal: new Map(),
    journal: [],
    events: [],
    activePushKeys: new Set(),
    activeEntryKeys: new Set(),
    visitedSubStates: new Set(),
    resolutionSteps: 0,
  };

  const result = resolvePush(state.compiled.playerEntityId, direction, 0, 'direct', ctx);
  if (!result.ok) {
    return {
      nextState: state,
      accepted: false,
      countsAsValidMove: false,
      rejectedReason: result.reason,
      events: [
        {
          type: 'action_rejected',
          eventIndex: 0,
          actionType: 'move',
          reason: result.reason,
          ...(result.spaceId !== undefined ? { spaceId: result.spaceId } : {}),
          ...(result.pos !== undefined ? { pos: result.pos } : {}),
          direction,
          ...(result.blockingEntityId !== undefined
            ? { blockingEntityId: result.blockingEntityId }
            : {}),
        },
      ],
      stateHash: state.stateHash,
    };
  }

  // Atomic commit: construct new maps sharing unmodified EntityState objects by reference.
  const nextEntities = new Map<EntityId, EntityState>(state.entities);
  for (const [entityId, entity] of ctx.workingEntities) {
    nextEntities.set(entityId, entity);
  }

  const nextOccupancy = new Map<string, EntityId>(state.occupancyIndex);
  for (const [key, occupantId] of ctx.workingOccupancy) {
    if (occupantId === null) {
      nextOccupancy.delete(key);
    } else {
      nextOccupancy.set(key, occupantId);
    }
  }

  const nextGoalProgress = evaluateGoalProgress(state.compiled, nextOccupancy, nextEntities);
  const goalEvents = buildGoalStateChangedEvents(
    state.compiled,
    state.goalProgress,
    nextGoalProgress,
    ctx.events.length,
  );
  const events: EngineEvent[] = [...ctx.events, ...goalEvents];

  const isSolved =
    nextGoalProgress.totalRequired > 0 &&
    nextGoalProgress.satisfiedRequired === nextGoalProgress.totalRequired;
  const nextStatus = isSolved ? 'solved' : 'playing';

  const nextMoveCount = state.moveCount + 1;
  const nextValidMoveSeq = state.validMoveSeq + 1;

  const nextStateHash = computeStateHashFromParts(
    state.compiled.staticDigest,
    state.mode,
    nextStatus,
    nextMoveCount,
    state.undoCount,
    state.compiled.orderedEntityIds,
    nextEntities,
  );

  if (isSolved) {
    events.push({
      type: 'level_solved',
      eventIndex: events.length,
      moveCount: nextMoveCount,
      undoCount: state.undoCount,
      stateHash: nextStateHash,
    });
  }

  const undoDelta = {
    moveSeq: nextValidMoveSeq,
    entityChanges: Array.from(ctx.changedOriginal.values()).sort((a, b) =>
      compareBinaryStrings(a.entityId, b.entityId),
    ),
    prevStatus: state.status,
    prevGoalProgress: state.goalProgress,
  };

  let nextUndoHead: UndoNode | null = {
    delta: undoDelta,
    prev: state.undoHead,
    length: state.undoHead === null ? 1 : state.undoHead.length + 1,
  };

  if (state.maxUndoCount !== null) {
    const remainingUndos = Math.max(0, state.maxUndoCount - state.undoCount);
    nextUndoHead = trimUndoChain(nextUndoHead, remainingUndos);
  }

  const nextState: EngineState = {
    compiled: state.compiled,
    mode: state.mode,
    maxUndoCount: state.maxUndoCount,
    entities: nextEntities,
    occupancyIndex: nextOccupancy,
    status: nextStatus,
    goalProgress: nextGoalProgress,
    moveCount: nextMoveCount,
    undoCount: state.undoCount,
    validMoveSeq: nextValidMoveSeq,
    undoHead: nextUndoHead,
    stateHash: nextStateHash,
  };

  return {
    nextState,
    accepted: true,
    countsAsValidMove: true,
    events,
    stateHash: nextStateHash,
  };
}
