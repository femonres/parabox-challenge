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
  isContainerKind,
  isInsideBounds,
  occupancyKey,
  OPPOSITE_DIRECTION,
  transformDirection,
} from '../model/geometry.js';
import {
  isSpaceWall,
  type CompiledSpace,
  type EngineState,
  type EntityDelta,
  type EntityState,
  type StepResult,
  type UndoNode,
} from '../model/types.js';
import {
  formatEpsAnchorId,
  formatInfAnchorId,
  formatInfSpaceId,
  getEffectiveSpace,
  getVirtualAnchorAtCell,
  getVirtualAnchorEntity,
  parseVirtualSpaceId,
  resolveVirtualAnchorById,
} from '../model/virtualSpaces.js';
import { buildGoalStateChangedEvents, evaluateGoalProgress } from './goals.js';
import {
  computeActiveChannelSet,
  isCellGatePassable,
  isCellIce,
  isCellOneWayPassable,
} from './specialTiles.js';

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
  readonly activeChannels: ReadonlySet<string>; // Evaluated once on baseState (ADR-0008 §2.4)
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
  | { readonly ok: true; readonly landingDir?: Direction }
  | {
      readonly ok: false;
      readonly reason: RejectionReason;
      readonly spaceId?: SpaceId;
      readonly pos?: GridPos;
      readonly direction?: Direction;
      readonly blockingEntityId?: EntityId;
    };

type EntryCheckResult =
  | { readonly ok: true; readonly entryPos: GridPos }
  | {
      readonly ok: false;
      readonly reason:
        | 'OPENING_NOT_CENTERED_OR_EVEN_SIDE'
        | 'OPENING_MISSING'
        | 'BLOCKED_BY_GATE'
        | 'BLOCKED_BY_ONE_WAY';
      readonly pos?: GridPos;
    };

function isHardAbortReason(reason: RejectionReason): boolean {
  return (
    reason === 'CYCLE_DETECTED' ||
    reason === 'MAX_DEPTH_EXCEEDED' ||
    reason === 'MAX_RESOLUTION_STEPS_EXCEEDED'
  );
}

/**
 * Checks whether an entity moving inward in `innerDir` can enter `destSpace` across `entrySide`:
 * odd perpendicular side, non-wall center cell, open gate (if any), and compatible one_way (if any).
 */
function checkCompiledSpaceEntry(
  destSpace: CompiledSpace,
  entrySide: Direction,
  innerDir: Direction,
  activeChannels: ReadonlySet<string>,
): EntryCheckResult {
  const entryPos = getCentralOpeningCell(destSpace.width, destSpace.height, entrySide);
  if (entryPos === null) {
    return { ok: false, reason: 'OPENING_NOT_CENTERED_OR_EVEN_SIDE' };
  }
  if (isSpaceWall(destSpace, entryPos)) {
    return { ok: false, reason: 'OPENING_MISSING', pos: entryPos };
  }
  if (!isCellGatePassable(destSpace, entryPos.x, entryPos.y, activeChannels)) {
    return { ok: false, reason: 'BLOCKED_BY_GATE', pos: entryPos };
  }
  if (!isCellOneWayPassable(destSpace, entryPos.x, entryPos.y, innerDir)) {
    return { ok: false, reason: 'BLOCKED_BY_ONE_WAY', pos: entryPos };
  }
  return { ok: true, entryPos };
}

function getWorkingEntity(ctx: MoveContext, entityId: EntityId): EntityState {
  const working = ctx.workingEntities.get(entityId);
  if (working !== undefined) return working;
  const base = ctx.baseState.entities.get(entityId);
  if (base !== undefined) return base;
  const virtualAnchor = resolveVirtualAnchorById(ctx.baseState.compiled, entityId);
  if (virtualAnchor !== null) return virtualAnchor;
  throw new Error(`Unknown entityId "${entityId}" during move resolution`);
}

function getWorkingOccupancy(
  ctx: MoveContext,
  spaceId: SpaceId,
  x: number,
  y: number,
): EntityId | undefined {
  const anchor = getVirtualAnchorAtCell(ctx.baseState.compiled, spaceId, x, y);
  if (anchor !== undefined) {
    return anchor.entityId;
  }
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

/**
 * Slides `entityId` across contiguous `ice` tiles within the same atomic `step()` (ADR-0008 §2.4.4).
 * Never invoked after `swapped`. Stops cleanly on obstacles or slide cycles; aborts on safety step cap.
 */
function applyIceSlideIfNeeded(
  entityId: EntityId,
  initialSlideDir: Direction,
  stepDepth: number,
  cause: MoveCause,
  ctx: MoveContext,
): InternalResult {
  const { compiled } = ctx.baseState;
  let slideDir: Direction = initialSlideDir;
  let current = getWorkingEntity(ctx, entityId);
  let space = getEffectiveSpace(compiled, current.spaceId);
  if (!space || !isCellIce(space, current.position.x, current.position.y)) {
    return { ok: true, landingDir: slideDir };
  }

  const visited = new Set<string>([
    `${current.spaceId.length}:${current.spaceId}:${current.position.x}:${current.position.y}:${slideDir}`,
  ]);

  while (space && isCellIce(space, current.position.x, current.position.y)) {
    const sp = takeSavepoint(ctx);
    const eventsBefore = ctx.events.length;
    const stepRes = resolvePush(entityId, slideDir, stepDepth, cause, ctx, true);
    if (!stepRes.ok) {
      restoreSavepoint(ctx, sp);
      if (stepRes.reason === 'MAX_RESOLUTION_STEPS_EXCEEDED') {
        return stepRes;
      }
      // Clean stop on the ice cell before obstacle / cycle.
      break;
    }

    // If a swap occurred during sliding, do not continue sliding after swap.
    let didSwap = false;
    for (let i = eventsBefore; i < ctx.events.length; i += 1) {
      const ev = ctx.events[i]!;
      if (ev.type === 'entity_moved' && ev.entityId === entityId && ev.cause === 'swapped') {
        didSwap = true;
      }
    }
    if (didSwap) {
      break;
    }

    if (stepRes.landingDir !== undefined) {
      slideDir = stepRes.landingDir;
    }

    current = getWorkingEntity(ctx, entityId);
    const key = `${current.spaceId.length}:${current.spaceId}:${current.position.x}:${current.position.y}:${slideDir}`;
    if (visited.has(key)) {
      break;
    }
    visited.add(key);
    space = getEffectiveSpace(compiled, current.spaceId);
  }

  return { ok: true, landingDir: slideDir };
}

/**
 * Attempts to swallow `targetId` into movable container `swallowerId` through `swallower`'s
 * front side transformed by `(flipH, flipV)` (ADR-0008 §2.2).
 */
function trySwallowEntity(
  swallowerId: EntityId,
  swallowerBaseStack: ReadonlyArray<InstanceId>,
  targetId: EntityId,
  targetSpaceId: SpaceId,
  targetPos: GridPos,
  moveDir: Direction,
  stepDepth: number,
  ctx: MoveContext,
): { readonly attempted: false } | ({ readonly attempted: true } & InternalResult) {
  const compiled = ctx.baseState.compiled;
  const swallower = getWorkingEntity(ctx, swallowerId);
  if (
    !isContainerKind(swallower.kind) ||
    swallower.immovable ||
    swallower.instanceId === null ||
    swallower.targetSpaceId === null
  ) {
    return { attempted: false };
  }

  const destSpace = getEffectiveSpace(compiled, swallower.targetSpaceId);
  if (!destSpace) {
    return { attempted: false };
  }

  // Flip/Mirror transform: front face `moveDir` maps to inner side `innerEntrySide`, pushing inward opposite.
  const innerEntrySide = transformDirection(moveDir, swallower.flipH, swallower.flipV);
  const inwardDir = OPPOSITE_DIRECTION[innerEntrySide];
  const entryCheck = checkCompiledSpaceEntry(
    destSpace,
    innerEntrySide,
    inwardDir,
    ctx.activeChannels,
  );
  if (!entryCheck.ok) {
    return { attempted: false };
  }

  const target = getWorkingEntity(ctx, targetId);
  if (target.immovable) {
    return {
      attempted: true,
      ok: false,
      reason: 'BLOCKED_BY_IMMOVABLE',
      spaceId: targetSpaceId,
      pos: targetPos,
      direction: moveDir,
      blockingEntityId: targetId,
    };
  }

  const swallowPos = entryCheck.entryPos;
  const swallowKey = `${targetId}|${swallower.instanceId}|${innerEntrySide}`;
  if (ctx.activeEntryKeys.has(swallowKey)) {
    return {
      attempted: true,
      ok: false,
      reason: 'CYCLE_DETECTED',
      spaceId: destSpace.spaceId,
      pos: swallowPos,
      direction: moveDir,
      blockingEntityId: targetId,
    };
  }

  if (swallowerBaseStack.length + 1 > compiled.limits.maxContainmentDepth) {
    return {
      attempted: true,
      ok: false,
      reason: 'MAX_DEPTH_EXCEEDED',
      spaceId: destSpace.spaceId,
      pos: swallowPos,
      direction: moveDir,
      blockingEntityId: targetId,
    };
  }

  const savepoint = takeSavepoint(ctx);
  ctx.activeEntryKeys.add(swallowKey);
  try {
    const innerOccupantId = getWorkingOccupancy(ctx, destSpace.spaceId, swallowPos.x, swallowPos.y);
    if (innerOccupantId !== undefined) {
      if (innerOccupantId === swallowerId || innerOccupantId === targetId) {
        restoreSavepoint(ctx, savepoint);
        return {
          attempted: true,
          ok: false,
          reason: 'CYCLE_DETECTED',
          spaceId: destSpace.spaceId,
          pos: swallowPos,
          direction: inwardDir,
          blockingEntityId: innerOccupantId,
        };
      }

      const innerRes = resolvePush(innerOccupantId, inwardDir, stepDepth + 1, 'swallowed', ctx);
      if (!innerRes.ok) {
        restoreSavepoint(ctx, savepoint);
        return { attempted: true, ...innerRes };
      }
    }

    if (getWorkingOccupancy(ctx, destSpace.spaceId, swallowPos.x, swallowPos.y) !== undefined) {
      restoreSavepoint(ctx, savepoint);
      return {
        attempted: true,
        ok: false,
        reason: 'CYCLE_DETECTED',
        spaceId: destSpace.spaceId,
        pos: swallowPos,
        direction: inwardDir,
        blockingEntityId: targetId,
      };
    }

    const freshSwallower = getWorkingEntity(ctx, swallowerId);
    const freshTarget = getWorkingEntity(ctx, targetId);
    if (
      freshSwallower.spaceId !== swallower.spaceId ||
      freshSwallower.position.x !== swallower.position.x ||
      freshSwallower.position.y !== swallower.position.y ||
      freshTarget.spaceId !== targetSpaceId ||
      freshTarget.position.x !== targetPos.x ||
      freshTarget.position.y !== targetPos.y
    ) {
      restoreSavepoint(ctx, savepoint);
      return {
        attempted: true,
        ok: false,
        reason: 'CYCLE_DETECTED',
        spaceId: targetSpaceId,
        pos: targetPos,
        direction: moveDir,
        blockingEntityId: targetId,
      };
    }

    const swallowedStack = [...swallowerBaseStack, swallower.instanceId];
    relocateEntity(ctx, targetId, destSpace.spaceId, swallowPos, swallowedStack);

    ctx.events.push({
      type: 'entered_box',
      eventIndex: ctx.events.length,
      stepDepth,
      entityId: targetId,
      entityKind: freshTarget.kind,
      fromSpaceId: targetSpaceId,
      fromPos: { x: targetPos.x, y: targetPos.y },
      toSpaceId: destSpace.spaceId,
      toPos: swallowPos,
      containerEntityId: swallowerId,
      containerInstanceId: swallower.instanceId,
      entrySide: innerEntrySide,
      direction: inwardDir,
      newContainmentDepth: swallowedStack.length,
      cause: 'swallowed',
    });

    return { attempted: true, ok: true, landingDir: inwardDir };
  } finally {
    ctx.activeEntryKeys.delete(swallowKey);
  }
}

interface ExitHop {
  readonly fromSpaceId: SpaceId;
  readonly fromPos: GridPos;
  readonly toSpaceId: SpaceId;
  readonly toPos: GridPos;
  readonly containerEntityId: EntityId;
  readonly containerInstanceId: InstanceId;
  readonly exitSide: Direction;
  readonly direction: Direction;
  readonly newContainmentDepth: number;
}

function emitExitHops(
  ctx: MoveContext,
  hops: ReadonlyArray<ExitHop>,
  entityId: EntityId,
  entityKind: EntityState['kind'],
  stepDepth: number,
  cause: MoveCause,
): void {
  for (const hop of hops) {
    ctx.events.push({
      type: 'exited_box',
      eventIndex: ctx.events.length,
      stepDepth,
      entityId,
      entityKind,
      fromSpaceId: hop.fromSpaceId,
      fromPos: hop.fromPos,
      toSpaceId: hop.toSpaceId,
      toPos: hop.toPos,
      containerEntityId: hop.containerEntityId,
      containerInstanceId: hop.containerInstanceId,
      exitSide: hop.exitSide,
      direction: hop.direction,
      newContainmentDepth: hop.newContainmentDepth,
      cause,
    });
  }
}

function resolveExitChain(
  entityId: EntityId,
  initialSpaceId: SpaceId,
  initialPos: GridPos,
  initialDirection: Direction,
  stepDepth: number,
  cause: MoveCause,
  ctx: MoveContext,
): InternalResult {
  const compiled = ctx.baseState.compiled;
  const entity = getWorkingEntity(ctx, entityId);

  const simStack: InstanceId[] = [...entity.containmentStack];
  const hops: ExitHop[] = [];
  const chainKeys = new Set<string>();

  let frameSpaceId = initialSpaceId;
  let framePos: GridPos = initialPos;
  let frameDir: Direction = initialDirection;

  while (true) {
    ctx.resolutionSteps += 1;
    if (ctx.resolutionSteps > compiled.limits.maxResolutionStepsPerMove) {
      return {
        ok: false,
        reason: 'MAX_RESOLUTION_STEPS_EXCEEDED',
        spaceId: frameSpaceId,
        pos: framePos,
        direction: frameDir,
      };
    }

    const frameSpace = getEffectiveSpace(compiled, frameSpaceId)!;
    if (isSpaceWall(frameSpace, framePos)) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_WALL',
        spaceId: frameSpaceId,
        pos: framePos,
        direction: frameDir,
      };
    }

    // Resolve parent container (virtual ∞ ascending, virtual ε LIFO chain, or static container).
    let parentEntity: EntityState;
    let parentSpaceId: SpaceId;
    let parentPos: GridPos;
    let parentInstanceId: InstanceId;
    let parentEntityId: EntityId;

    const parsedVirtual = parseVirtualSpaceId(frameSpaceId);
    if (parsedVirtual?.kind === 'inf') {
      const nextLevel = parsedVirtual.level + 1;
      if (nextLevel > compiled.limits.maxContainmentDepth) {
        return {
          ok: false,
          reason: 'MAX_DEPTH_EXCEEDED',
          spaceId: frameSpaceId,
          pos: framePos,
          direction: frameDir,
        };
      }
      const nextInfSpaceId = formatInfSpaceId(parsedVirtual.baseInstanceId, nextLevel);
      const anchor = getVirtualAnchorEntity(compiled, nextInfSpaceId)!;
      parentEntity = anchor;
      parentSpaceId = nextInfSpaceId;
      parentPos = anchor.position;
      parentInstanceId = formatInfAnchorId(parsedVirtual.baseInstanceId, nextLevel);
      parentEntityId = parentInstanceId;
    } else if (parsedVirtual?.kind === 'eps') {
      const expectedParentId =
        parsedVirtual.level === 1
          ? parsedVirtual.baseInstanceId
          : formatEpsAnchorId(parsedVirtual.baseInstanceId, parsedVirtual.level - 1);
      const topInstanceId = simStack.at(-1);
      if (topInstanceId === expectedParentId) {
        simStack.pop();
      }
      parentInstanceId = expectedParentId;
      const realParentId = compiled.instanceToEntityId.get(parentInstanceId);
      if (realParentId !== undefined) {
        parentEntityId = realParentId;
        parentEntity = getWorkingEntity(ctx, parentEntityId);
      } else {
        const anchor = resolveVirtualAnchorById(compiled, parentInstanceId)!;
        parentEntityId = anchor.entityId;
        parentEntity = anchor;
      }
      parentSpaceId = parentEntity.spaceId;
      parentPos = parentEntity.position;
    } else {
      const refs = compiled.refsByTargetSpaceId.get(frameSpaceId) ?? [];
      const infBase = compiled.infinityBaseByTargetSpaceId.get(frameSpaceId);
      const topInstanceId = simStack.at(-1);

      if (topInstanceId !== undefined && refs.includes(topInstanceId)) {
        parentInstanceId = topInstanceId;
        simStack.pop();
        parentEntityId = compiled.instanceToEntityId.get(parentInstanceId)!;
        parentEntity = getWorkingEntity(ctx, parentEntityId);
        parentSpaceId = parentEntity.spaceId;
        parentPos = parentEntity.position;
      } else if (infBase !== undefined) {
        // ADR-0008 §2.5.1: exiting targetSpaceId of an infinity_box with empty/exhausted stack ascends to __inf:<base>:1.
        const infSpaceId = formatInfSpaceId(infBase, 1);
        const anchor = getVirtualAnchorEntity(compiled, infSpaceId)!;
        parentEntity = anchor;
        parentSpaceId = infSpaceId;
        parentPos = anchor.position;
        parentInstanceId = formatInfAnchorId(infBase, 1);
        parentEntityId = parentInstanceId;
      } else if (refs.length === 0) {
        return {
          ok: false,
          reason: 'BLOCKED_BY_BOUNDARY',
          spaceId: frameSpaceId,
          pos: framePos,
          direction: frameDir,
        };
      } else if (refs.length === 1) {
        parentInstanceId = refs[0]!;
        parentEntityId = compiled.instanceToEntityId.get(parentInstanceId)!;
        parentEntity = getWorkingEntity(ctx, parentEntityId);
        parentSpaceId = parentEntity.spaceId;
        parentPos = parentEntity.position;
      } else {
        return {
          ok: false,
          reason: 'AMBIGUOUS_EXIT_STACK',
          spaceId: frameSpaceId,
          pos: framePos,
          direction: frameDir,
        };
      }
    }

    const chainKey = `${entityId}|exit|${parentInstanceId}|${frameDir}`;
    if (chainKeys.has(chainKey)) {
      return {
        ok: false,
        reason: 'CYCLE_DETECTED',
        spaceId: frameSpaceId,
        pos: framePos,
        direction: frameDir,
      };
    }
    chainKeys.add(chainKey);

    // Flip/Mirror transform on exit (ADR-0008 §2.2).
    const outerDir = transformDirection(frameDir, parentEntity.flipH, parentEntity.flipV);
    const { dx, dy } = DIRECTION_VECTORS[outerDir];
    const parentSpace = getEffectiveSpace(compiled, parentSpaceId)!;
    const outX = parentPos.x + dx;
    const outY = parentPos.y + dy;

    if (!isInsideBounds(parentSpace.width, parentSpace.height, outX, outY)) {
      hops.push({
        fromSpaceId: frameSpaceId,
        fromPos: { x: framePos.x, y: framePos.y },
        toSpaceId: parentSpace.spaceId,
        toPos: { x: parentPos.x, y: parentPos.y },
        containerEntityId: parentEntityId,
        containerInstanceId: parentInstanceId,
        exitSide: outerDir,
        direction: outerDir,
        newContainmentDepth: simStack.length,
      });
      frameSpaceId = parentSpace.spaceId;
      framePos = { x: parentPos.x, y: parentPos.y };
      frameDir = outerDir;
      continue;
    }

    const outPos: GridPos = { x: outX, y: outY };
    if (isSpaceWall(parentSpace, outPos)) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_WALL',
        spaceId: parentSpace.spaceId,
        pos: outPos,
        direction: outerDir,
      };
    }
    if (!isCellGatePassable(parentSpace, outPos.x, outPos.y, ctx.activeChannels)) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_GATE',
        spaceId: parentSpace.spaceId,
        pos: outPos,
        direction: outerDir,
      };
    }
    if (!isCellOneWayPassable(parentSpace, outPos.x, outPos.y, outerDir)) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_ONE_WAY',
        spaceId: parentSpace.spaceId,
        pos: outPos,
        direction: outerDir,
      };
    }

    const outerOccupantId = getWorkingOccupancy(ctx, parentSpace.spaceId, outPos.x, outPos.y);
    if (outerOccupantId === undefined) {
      hops.push({
        fromSpaceId: frameSpaceId,
        fromPos: { x: framePos.x, y: framePos.y },
        toSpaceId: parentSpace.spaceId,
        toPos: outPos,
        containerEntityId: parentEntityId,
        containerInstanceId: parentInstanceId,
        exitSide: outerDir,
        direction: outerDir,
        newContainmentDepth: simStack.length,
      });
      relocateEntity(ctx, entityId, parentSpace.spaceId, outPos, simStack);
      emitExitHops(ctx, hops, entityId, entity.kind, stepDepth, cause);
      return { ok: true, landingDir: outerDir };
    }

    // Branch 1 (§11a confirmed, GR-04): push symmetry on exit reuses resolvePush in outerDir.
    const pushSavepoint = takeSavepoint(ctx);
    const pushRes = resolvePush(outerOccupantId, outerDir, stepDepth + 1, 'pushed', ctx);
    if (pushRes.ok) {
      if (getWorkingOccupancy(ctx, parentSpace.spaceId, outPos.x, outPos.y) !== undefined) {
        restoreSavepoint(ctx, pushSavepoint);
        return {
          ok: false,
          reason: 'CYCLE_DETECTED',
          spaceId: parentSpace.spaceId,
          pos: outPos,
          direction: outerDir,
          blockingEntityId: outerOccupantId,
        };
      }
      hops.push({
        fromSpaceId: frameSpaceId,
        fromPos: { x: framePos.x, y: framePos.y },
        toSpaceId: parentSpace.spaceId,
        toPos: outPos,
        containerEntityId: parentEntityId,
        containerInstanceId: parentInstanceId,
        exitSide: outerDir,
        direction: outerDir,
        newContainmentDepth: simStack.length,
      });
      relocateEntity(ctx, entityId, parentSpace.spaceId, outPos, simStack);
      emitExitHops(ctx, hops, entityId, entity.kind, stepDepth, cause);
      return { ok: true, landingDir: outerDir };
    }

    restoreSavepoint(ctx, pushSavepoint);
    if (isHardAbortReason(pushRes.reason)) {
      return pushRes;
    }

    // Branch 2 (v2.0.0 §14.4 + v3.0.0 flip/virtual): direct Box→Box transfer (exit A -> enter B).
    let transferFailure: InternalResult | undefined;
    const outerOccupant = getWorkingEntity(ctx, outerOccupantId);
    if (
      isContainerKind(outerOccupant.kind) &&
      outerOccupant.instanceId !== null &&
      outerOccupant.targetSpaceId !== null
    ) {
      const destSpace = getEffectiveSpace(compiled, outerOccupant.targetSpaceId)!;
      const innerEntrySide = transformDirection(
        OPPOSITE_DIRECTION[outerDir],
        outerOccupant.flipH,
        outerOccupant.flipV,
      );
      const innerDir = transformDirection(outerDir, outerOccupant.flipH, outerOccupant.flipV);
      const entryCheck = checkCompiledSpaceEntry(
        destSpace,
        innerEntrySide,
        innerDir,
        ctx.activeChannels,
      );
      if (!entryCheck.ok) {
        transferFailure = {
          ok: false,
          reason: entryCheck.reason,
          spaceId: destSpace.spaceId,
          ...(entryCheck.pos !== undefined ? { pos: entryCheck.pos } : {}),
          direction: outerDir,
          blockingEntityId: outerOccupantId,
        };
      } else {
        const entryPos = entryCheck.entryPos;
        const transferKey = `${entityId}|${outerOccupant.instanceId}|${innerEntrySide}`;
        if (ctx.activeEntryKeys.has(transferKey)) {
          return {
            ok: false,
            reason: 'CYCLE_DETECTED',
            spaceId: destSpace.spaceId,
            pos: entryPos,
            direction: outerDir,
            blockingEntityId: outerOccupantId,
          };
        }

        const isVirtualInfDescent = parseVirtualSpaceId(outerOccupant.spaceId)?.kind === 'inf';
        const nextStackLen = isVirtualInfDescent ? 0 : simStack.length + 1;
        if (nextStackLen > compiled.limits.maxContainmentDepth) {
          return {
            ok: false,
            reason: 'MAX_DEPTH_EXCEEDED',
            spaceId: destSpace.spaceId,
            pos: entryPos,
            direction: outerDir,
            blockingEntityId: outerOccupantId,
          };
        }

        const transferSavepoint = takeSavepoint(ctx);
        ctx.activeEntryKeys.add(transferKey);
        try {
          const innerOccupantId = getWorkingOccupancy(ctx, destSpace.spaceId, entryPos.x, entryPos.y);
          let innerBlocked: InternalResult | undefined;
          if (innerOccupantId !== undefined) {
            if (innerOccupantId === entityId) {
              restoreSavepoint(ctx, transferSavepoint);
              return {
                ok: false,
                reason: 'CYCLE_DETECTED',
                spaceId: destSpace.spaceId,
                pos: entryPos,
                direction: innerDir,
                blockingEntityId: entityId,
              };
            }
            const innerRes = resolvePush(innerOccupantId, innerDir, stepDepth + 1, 'pushed', ctx);
            if (!innerRes.ok) {
              restoreSavepoint(ctx, transferSavepoint);
              if (isHardAbortReason(innerRes.reason)) {
                return innerRes;
              }
              innerBlocked = innerRes;
            }
          }

          if (innerBlocked === undefined) {
            if (getWorkingOccupancy(ctx, destSpace.spaceId, entryPos.x, entryPos.y) !== undefined) {
              restoreSavepoint(ctx, transferSavepoint);
              return {
                ok: false,
                reason: 'CYCLE_DETECTED',
                spaceId: destSpace.spaceId,
                pos: entryPos,
                direction: innerDir,
                blockingEntityId: entityId,
              };
            }
            const freshEntity = getWorkingEntity(ctx, entityId);
            if (
              freshEntity.spaceId !== initialSpaceId ||
              freshEntity.position.x !== initialPos.x ||
              freshEntity.position.y !== initialPos.y
            ) {
              restoreSavepoint(ctx, transferSavepoint);
              return {
                ok: false,
                reason: 'CYCLE_DETECTED',
                spaceId: destSpace.spaceId,
                pos: entryPos,
                direction: innerDir,
                blockingEntityId: entityId,
              };
            }

            hops.push({
              fromSpaceId: frameSpaceId,
              fromPos: { x: framePos.x, y: framePos.y },
              toSpaceId: parentSpace.spaceId,
              toPos: outPos,
              containerEntityId: parentEntityId,
              containerInstanceId: parentInstanceId,
              exitSide: outerDir,
              direction: outerDir,
              newContainmentDepth: simStack.length,
            });
            const transferStack = isVirtualInfDescent ? [] : [...simStack, outerOccupant.instanceId];
            relocateEntity(ctx, entityId, destSpace.spaceId, entryPos, transferStack);
            emitExitHops(ctx, hops, entityId, freshEntity.kind, stepDepth, cause);
            ctx.events.push({
              type: 'entered_box',
              eventIndex: ctx.events.length,
              stepDepth,
              entityId,
              entityKind: freshEntity.kind,
              fromSpaceId: parentSpace.spaceId,
              fromPos: outPos,
              toSpaceId: destSpace.spaceId,
              toPos: entryPos,
              containerEntityId: outerOccupantId,
              containerInstanceId: outerOccupant.instanceId,
              entrySide: innerEntrySide,
              direction: innerDir,
              newContainmentDepth: Math.max(1, transferStack.length),
              cause,
            });
            return { ok: true, landingDir: innerDir };
          }

          transferFailure = innerBlocked;
        } finally {
          ctx.activeEntryKeys.delete(transferKey);
        }
      }
    }

    // Branch 3 (v2.0.0 §14.4): Exit-Swallow using the exiting container's post-exit stack.
    const swallowRes = trySwallowEntity(
      entityId,
      simStack,
      outerOccupantId,
      parentSpace.spaceId,
      outPos,
      outerDir,
      stepDepth,
      ctx,
    );
    if (swallowRes.attempted) {
      if (swallowRes.ok) {
        hops.push({
          fromSpaceId: frameSpaceId,
          fromPos: { x: framePos.x, y: framePos.y },
          toSpaceId: parentSpace.spaceId,
          toPos: outPos,
          containerEntityId: parentEntityId,
          containerInstanceId: parentInstanceId,
          exitSide: outerDir,
          direction: outerDir,
          newContainmentDepth: simStack.length,
        });
        relocateEntity(ctx, entityId, parentSpace.spaceId, outPos, simStack);
        emitExitHops(ctx, hops, entityId, entity.kind, stepDepth, cause);
        return { ok: true, landingDir: outerDir };
      }
      return swallowRes;
    }

    return transferFailure ?? pushRes;
  }
}

function resolvePush(
  entityId: EntityId,
  direction: Direction,
  stepDepth: number,
  cause: MoveCause,
  ctx: MoveContext,
  skipIce = false,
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

  // v2.0.0 (§14.3): immovable containers (and virtual anchors) can never move or be pushed/swallowed.
  if (entity.immovable) {
    return {
      ok: false,
      reason: 'BLOCKED_BY_IMMOVABLE',
      spaceId,
      pos: { x: position.x, y: position.y },
      direction,
      blockingEntityId: entityId,
    };
  }

  const pushKey = `${entityId}|${spaceId.length}:${spaceId}|${position.x}|${position.y}|${direction}`;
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

  const finalizeLanding = (res: InternalResult): InternalResult => {
    if (!res.ok || skipIce) return res;
    return applyIceSlideIfNeeded(entityId, res.landingDir ?? direction, stepDepth, cause, ctx);
  };

  try {
    const space = getEffectiveSpace(compiled, spaceId)!;
    const { dx, dy } = DIRECTION_VECTORS[direction];
    const nextX = position.x + dx;
    const nextY = position.y + dy;

    if (!isInsideBounds(space.width, space.height, nextX, nextY)) {
      return finalizeLanding(
        resolveExitChain(entityId, spaceId, position, direction, stepDepth, cause, ctx),
      );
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
    if (!isCellGatePassable(space, nextPos.x, nextPos.y, ctx.activeChannels)) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_GATE',
        spaceId,
        pos: nextPos,
        direction,
      };
    }
    if (!isCellOneWayPassable(space, nextPos.x, nextPos.y, direction)) {
      return {
        ok: false,
        reason: 'BLOCKED_BY_ONE_WAY',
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
      return finalizeLanding({ ok: true, landingDir: direction });
    }

    // Attempt 1 (v3.0.0 priority: Push -> Enter -> Swallow -> Swap): try pushing occupant first.
    const pushSavepoint = takeSavepoint(ctx);
    const pushRes = resolvePush(occupantId, direction, stepDepth + 1, 'pushed', ctx);
    if (pushRes.ok) {
      if (getWorkingOccupancy(ctx, spaceId, nextPos.x, nextPos.y) !== undefined) {
        restoreSavepoint(ctx, pushSavepoint);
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
      return finalizeLanding({ ok: true, landingDir: direction });
    }

    restoreSavepoint(ctx, pushSavepoint);
    if (isHardAbortReason(pushRes.reason)) {
      return pushRes;
    }

    // Attempt 2: recursive entry into `occupant` (supports flipH/flipV and virtual ∞/ε spaces).
    let enterFailure: InternalResult | undefined;
    const occupant = getWorkingEntity(ctx, occupantId);
    if (
      isContainerKind(occupant.kind) &&
      occupant.instanceId !== null &&
      occupant.targetSpaceId !== null
    ) {
      const destSpace = getEffectiveSpace(compiled, occupant.targetSpaceId)!;
      const innerEntrySide = transformDirection(
        OPPOSITE_DIRECTION[direction],
        occupant.flipH,
        occupant.flipV,
      );
      const innerDir = transformDirection(direction, occupant.flipH, occupant.flipV);
      const entryCheck = checkCompiledSpaceEntry(
        destSpace,
        innerEntrySide,
        innerDir,
        ctx.activeChannels,
      );
      if (!entryCheck.ok) {
        enterFailure = {
          ok: false,
          reason: entryCheck.reason,
          spaceId: destSpace.spaceId,
          ...(entryCheck.pos !== undefined ? { pos: entryCheck.pos } : {}),
          direction,
          blockingEntityId: occupantId,
        };
      } else {
        const entryPos = entryCheck.entryPos;
        const entryKey = `${entityId}|${occupant.instanceId}|${innerEntrySide}`;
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
        // Descending through a virtual __inf_shell returns to lower level / targetSpaceId with stack [].
        const isVirtualInfDescent = parseVirtualSpaceId(occupant.spaceId)?.kind === 'inf';
        const nextStackLen = isVirtualInfDescent ? 0 : currentEntity.containmentStack.length + 1;
        if (nextStackLen > compiled.limits.maxContainmentDepth) {
          return {
            ok: false,
            reason: 'MAX_DEPTH_EXCEEDED',
            spaceId: destSpace.spaceId,
            pos: entryPos,
            direction,
            blockingEntityId: occupantId,
          };
        }

        const enterSavepoint = takeSavepoint(ctx);
        ctx.activeEntryKeys.add(entryKey);
        try {
          const innerOccupantId = getWorkingOccupancy(ctx, destSpace.spaceId, entryPos.x, entryPos.y);
          let innerBlocked: InternalResult | undefined;
          if (innerOccupantId !== undefined) {
            const innerRes = resolvePush(innerOccupantId, innerDir, stepDepth + 1, 'pushed', ctx);
            if (!innerRes.ok) {
              restoreSavepoint(ctx, enterSavepoint);
              if (isHardAbortReason(innerRes.reason)) {
                return innerRes;
              }
              innerBlocked = innerRes;
            }
          }

          if (innerBlocked === undefined) {
            if (getWorkingOccupancy(ctx, destSpace.spaceId, entryPos.x, entryPos.y) !== undefined) {
              restoreSavepoint(ctx, enterSavepoint);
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
            const nextStack = isVirtualInfDescent
              ? []
              : [...freshEntity.containmentStack, occupant.instanceId];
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
              entrySide: innerEntrySide,
              direction: innerDir,
              newContainmentDepth: Math.max(1, nextStack.length),
              cause,
            });
            return finalizeLanding({ ok: true, landingDir: innerDir });
          }

          enterFailure = innerBlocked;
        } finally {
          ctx.activeEntryKeys.delete(entryKey);
        }
      }
    }

    // Attempt 3: Eat / Swallow when `entity` is a movable container with valid front entry.
    const swallowRes = trySwallowEntity(
      entityId,
      entity.containmentStack,
      occupantId,
      spaceId,
      nextPos,
      direction,
      stepDepth,
      ctx,
    );
    if (swallowRes.attempted) {
      if (swallowRes.ok) {
        const freshEntity = getWorkingEntity(ctx, entityId);
        relocateEntity(ctx, entityId, spaceId, nextPos, freshEntity.containmentStack);
        ctx.events.push({
          type: 'entity_moved',
          eventIndex: ctx.events.length,
          stepDepth,
          entityId,
          entityKind: freshEntity.kind,
          spaceId,
          fromPos: { x: position.x, y: position.y },
          toPos: nextPos,
          direction,
          cause,
        });
        return finalizeLanding({ ok: true, landingDir: direction });
      }
      if (isHardAbortReason(swallowRes.reason)) {
        return swallowRes;
      }
      // Fall through to Swap check only if neither is immovable.
      const freshOcc = getWorkingEntity(ctx, occupantId);
      if (entity.kind !== 'swap_box' && freshOcc.kind !== 'swap_box') {
        return swallowRes;
      }
    }

    // Attempt 4 (v3.0.0 ADR-0008 §2.3): Swap Box atomic position+stack exchange (no ice slide).
    const freshOcc = getWorkingEntity(ctx, occupantId);
    const isSwapPair = entity.kind === 'swap_box' || freshOcc.kind === 'swap_box';
    if (
      isSwapPair &&
      !entity.immovable &&
      !freshOcc.immovable &&
      isCellGatePassable(space, position.x, position.y, ctx.activeChannels)
    ) {
      const entSnap = getWorkingEntity(ctx, entityId);
      const occSnap = getWorkingEntity(ctx, occupantId);
      relocateEntity(ctx, entityId, occSnap.spaceId, occSnap.position, occSnap.containmentStack);
      relocateEntity(ctx, occupantId, entSnap.spaceId, entSnap.position, entSnap.containmentStack);
      ctx.events.push({
        type: 'entity_moved',
        eventIndex: ctx.events.length,
        stepDepth,
        entityId,
        entityKind: entSnap.kind,
        spaceId: entSnap.spaceId,
        fromPos: { x: entSnap.position.x, y: entSnap.position.y },
        toPos: { x: occSnap.position.x, y: occSnap.position.y },
        direction,
        cause: 'swapped',
      });
      ctx.events.push({
        type: 'entity_moved',
        eventIndex: ctx.events.length,
        stepDepth,
        entityId: occupantId,
        entityKind: occSnap.kind,
        spaceId: occSnap.spaceId,
        fromPos: { x: occSnap.position.x, y: occSnap.position.y },
        toPos: { x: entSnap.position.x, y: entSnap.position.y },
        direction: OPPOSITE_DIRECTION[direction],
        cause: 'swapped',
      });
      // Do NOT slide on ice after a swap (ADR-0008 §2.3 / §2.4.4).
      return { ok: true, landingDir: direction };
    }

    if (
      pushRes.reason === 'BLOCKED_BY_IMMOVABLE' &&
      enterFailure !== undefined &&
      !enterFailure.ok &&
      enterFailure.reason === 'OPENING_MISSING'
    ) {
      return pushRes;
    }
    return enterFailure ?? pushRes;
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
    activeChannels: computeActiveChannelSet(state),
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
