import {
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  type Direction,
  type EngineAction,
  type EngineEvent,
  type EngineMode,
  type LevelDefinition,
} from '@parabox/shared';
import {
  DIRECTIONS,
  createInitialState,
  getEffectiveSpace,
  isVirtualSpaceId,
  step,
  type CompiledStaticLevel,
  type EngineState,
} from '@parabox/game-engine';

export interface BfsSolverOptions {
  readonly maxNodes?: number;
  readonly maxDepth?: number;
  readonly mode?: EngineMode;
  readonly maxUndoCount?: number;
}

export interface BfsSolutionMetrics {
  readonly portalTransitions: number;
  readonly distinctDirections: number;
  readonly usedSwallow: boolean;
  readonly usedSwap: boolean;
  readonly usedIce: boolean;
  readonly usedVirtualSpace: boolean;
}

export type BfsSolveResult =
  | ({
      readonly solved: true;
      readonly moves: ReadonlyArray<Direction>;
      readonly inputs: ReadonlyArray<EngineAction>;
      readonly parMoves: number;
      readonly visitedNodes: number;
    } & BfsSolutionMetrics)
  | {
      readonly solved: false;
      readonly reason: 'INVALID_LEVEL' | 'UNSOLVABLE' | 'NODE_LIMIT_EXCEEDED';
      readonly visitedNodes: number;
    };

export interface ExploreReachableOptions {
  readonly maxNodes?: number;
  readonly maxDepth?: number;
  readonly minDepth?: number;
  readonly maxSamples?: number;
}

export interface ReachableStateSample extends BfsSolutionMetrics {
  readonly state: EngineState;
  readonly depth: number;
  readonly moves: ReadonlyArray<Direction>;
}

const DEFAULT_MAX_NODES = 15_000;
const DEFAULT_MAX_DEPTH = 64;

/**
 * Collision-free, fast board fingerprint excluding moveCount and undoCount
 * so BFS deduplicates identical board states regardless of path length.
 */
function buildBoardKey(state: EngineState): string {
  let key = state.status === 'solved' ? '1' : '0';
  for (const entityId of state.compiled.orderedEntityIds) {
    const e = state.entities.get(entityId)!;
    key += `|${e.spaceId.length}:${e.spaceId}:${e.position.x},${e.position.y}:`;
    for (let i = 0; i < e.containmentStack.length; i += 1) {
      const inst = e.containmentStack[i]!;
      key += `${inst.length}:${inst},`;
    }
  }
  return key;
}

function directionBit(direction: Direction): number {
  switch (direction) {
    case 'UP':
      return 1;
    case 'DOWN':
      return 2;
    case 'LEFT':
      return 4;
    case 'RIGHT':
      return 8;
  }
}

function countBits(mask: number): number {
  return (
    (mask & 1 ? 1 : 0) +
    (mask & 2 ? 1 : 0) +
    (mask & 4 ? 1 : 0) +
    (mask & 8 ? 1 : 0)
  );
}

interface StepFeatureDelta {
  readonly portalTransitions: number;
  readonly usedSwallow: boolean;
  readonly usedSwap: boolean;
  readonly usedIce: boolean;
  readonly usedVirtualSpace: boolean;
}

function inspectStepEvents(
  compiled: CompiledStaticLevel,
  events: ReadonlyArray<EngineEvent>,
): StepFeatureDelta {
  let portalTransitions = 0;
  let usedSwallow = false;
  let usedSwap = false;
  let usedIce = false;
  let usedVirtualSpace = false;

  for (const ev of events) {
    if (ev.type === 'entered_box') {
      portalTransitions += 1;
      if (ev.cause === 'swallowed') {
        usedSwallow = true;
      }
      if (isVirtualSpaceId(ev.fromSpaceId) || isVirtualSpaceId(ev.toSpaceId)) {
        usedVirtualSpace = true;
      }
      const sp = getEffectiveSpace(compiled, ev.toSpaceId);
      if (
        sp?.specialTilesByCell
          .get(`${ev.toPos.x}:${ev.toPos.y}`)
          ?.some((t) => t.tileType === 'ice')
      ) {
        usedIce = true;
      }
    } else if (ev.type === 'exited_box') {
      portalTransitions += 1;
      if (isVirtualSpaceId(ev.fromSpaceId) || isVirtualSpaceId(ev.toSpaceId)) {
        usedVirtualSpace = true;
      }
      const sp = getEffectiveSpace(compiled, ev.toSpaceId);
      if (
        sp?.specialTilesByCell
          .get(`${ev.toPos.x}:${ev.toPos.y}`)
          ?.some((t) => t.tileType === 'ice')
      ) {
        usedIce = true;
      }
    } else if (ev.type === 'entity_moved') {
      if (ev.cause === 'swapped') {
        usedSwap = true;
      }
      if (isVirtualSpaceId(ev.spaceId)) {
        usedVirtualSpace = true;
      }
      const sp = getEffectiveSpace(compiled, ev.spaceId);
      if (
        sp?.specialTilesByCell
          .get(`${ev.toPos.x}:${ev.toPos.y}`)
          ?.some((t) => t.tileType === 'ice')
      ) {
        usedIce = true;
      }
    }
  }

  return {
    portalTransitions,
    usedSwallow,
    usedSwap,
    usedIce,
    usedVirtualSpace,
  };
}

interface QueueNode {
  readonly state: EngineState;
  readonly depth: number;
  readonly parent: number;
  readonly move: Direction | null;
  readonly portalTransitions: number;
  readonly dirMask: number;
  readonly flags: number; // 1=swallow, 2=swap, 4=ice, 8=virtual
}

const FLAG_SWALLOW = 1;
const FLAG_SWAP = 2;
const FLAG_ICE = 4;
const FLAG_VIRTUAL = 8;

function mergeFlags(prev: number, delta: StepFeatureDelta): number {
  return (
    prev |
    (delta.usedSwallow ? FLAG_SWALLOW : 0) |
    (delta.usedSwap ? FLAG_SWAP : 0) |
    (delta.usedIce ? FLAG_ICE : 0) |
    (delta.usedVirtualSpace ? FLAG_VIRTUAL : 0)
  );
}

function flagsToMetrics(
  portalTransitions: number,
  dirMask: number,
  flags: number,
): BfsSolutionMetrics {
  return {
    portalTransitions,
    distinctDirections: countBits(dirMask),
    usedSwallow: (flags & FLAG_SWALLOW) !== 0,
    usedSwap: (flags & FLAG_SWAP) !== 0,
    usedIce: (flags & FLAG_ICE) !== 0,
    usedVirtualSpace: (flags & FLAG_VIRTUAL) !== 0,
  };
}

function reconstructMoves(nodes: ReadonlyArray<QueueNode>, goalIndex: number): Direction[] {
  const reversed: Direction[] = [];
  let cursor = goalIndex;
  while (cursor > 0) {
    const node = nodes[cursor]!;
    if (node.move !== null) {
      reversed.push(node.move);
    }
    cursor = node.parent;
  }
  reversed.reverse();
  return reversed;
}

/**
 * Deterministic bounded breadth-first solver over valid directional moves.
 * Finds the shortest solution (`parMoves`) and returns actions ready for `buildReplayFromInputs`
 * along with structural/mechanic metrics observed along the optimal path.
 */
export function solveLevelBfs(
  level: LevelDefinition,
  options?: BfsSolverOptions,
): BfsSolveResult {
  const maxNodes =
    options?.maxNodes !== undefined && Number.isInteger(options.maxNodes) && options.maxNodes >= 1
      ? options.maxNodes
      : DEFAULT_MAX_NODES;
  const maxDepth =
    options?.maxDepth !== undefined && Number.isInteger(options.maxDepth) && options.maxDepth >= 0
      ? options.maxDepth
      : DEFAULT_MAX_DEPTH;
  const mode: EngineMode = options?.mode ?? 'competitive';
  const maxUndoCount =
    mode === 'competitive'
      ? (options?.maxUndoCount ?? DEFAULT_COMPETITIVE_MAX_UNDO_COUNT)
      : undefined;

  const init = createInitialState(
    level,
    mode === 'competitive'
      ? { mode: 'competitive', ...(maxUndoCount !== undefined ? { maxUndoCount } : {}) }
      : { mode: 'normal' },
  );
  if (!init.ok) {
    return { solved: false, reason: 'INVALID_LEVEL', visitedNodes: 0 };
  }

  if (init.state.status === 'solved') {
    return {
      solved: true,
      moves: [],
      inputs: [],
      parMoves: 0,
      visitedNodes: 1,
      portalTransitions: 0,
      distinctDirections: 0,
      usedSwallow: false,
      usedSwap: false,
      usedIce: false,
      usedVirtualSpace: false,
    };
  }

  const visited = new Set<string>([buildBoardKey(init.state)]);
  const queue: QueueNode[] = [
    {
      state: init.state,
      depth: 0,
      parent: -1,
      move: null,
      portalTransitions: 0,
      dirMask: 0,
      flags: 0,
    },
  ];
  let head = 0;

  while (head < queue.length) {
    const currentIndex = head;
    const current = queue[currentIndex]!;
    head += 1;

    if (current.depth >= maxDepth) {
      continue;
    }

    for (const direction of DIRECTIONS) {
      const res = step(current.state, { type: 'move', direction });
      if (!res.accepted) {
        continue;
      }

      const delta = inspectStepEvents(current.state.compiled, res.events);
      const nextPortal = current.portalTransitions + delta.portalTransitions;
      const nextDirMask = current.dirMask | directionBit(direction);
      const nextFlags = mergeFlags(current.flags, delta);

      if (res.nextState.status === 'solved') {
        const moves = reconstructMoves(queue, currentIndex);
        moves.push(direction);
        return {
          solved: true,
          moves,
          inputs: moves.map((d) => ({ type: 'move' as const, direction: d })),
          parMoves: moves.length,
          visitedNodes: visited.size + 1,
          ...flagsToMetrics(nextPortal, nextDirMask, nextFlags),
        };
      }

      const key = buildBoardKey(res.nextState);
      if (visited.has(key)) {
        continue;
      }

      if (visited.size >= maxNodes) {
        return {
          solved: false,
          reason: 'NODE_LIMIT_EXCEEDED',
          visitedNodes: visited.size,
        };
      }

      visited.add(key);
      queue.push({
        state: res.nextState,
        depth: current.depth + 1,
        parent: currentIndex,
        move: direction,
        portalTransitions: nextPortal,
        dirMask: nextDirMask,
        flags: nextFlags,
      });
    }
  }

  return {
    solved: false,
    reason: 'UNSOLVABLE',
    visitedNodes: visited.size,
  };
}

/**
 * Bounded BFS state-space explorer used by the procedural generator to sample
 * deep, non-trivial reachable board states for goal placement.
 */
export function exploreReachableStates(
  level: LevelDefinition,
  options?: ExploreReachableOptions,
): ReadonlyArray<ReachableStateSample> {
  const maxNodes =
    options?.maxNodes !== undefined && Number.isInteger(options.maxNodes) && options.maxNodes >= 1
      ? options.maxNodes
      : 4_000;
  const maxDepth =
    options?.maxDepth !== undefined && Number.isInteger(options.maxDepth) && options.maxDepth >= 0
      ? options.maxDepth
      : 28;
  const minDepth =
    options?.minDepth !== undefined && Number.isInteger(options.minDepth) && options.minDepth >= 0
      ? options.minDepth
      : 8;
  const maxSamples =
    options?.maxSamples !== undefined &&
    Number.isInteger(options.maxSamples) &&
    options.maxSamples >= 1
      ? options.maxSamples
      : 400;

  const init = createInitialState(level, { mode: 'normal' });
  if (!init.ok) {
    return [];
  }

  const visited = new Set<string>([buildBoardKey(init.state)]);
  const queue: QueueNode[] = [
    {
      state: init.state,
      depth: 0,
      parent: -1,
      move: null,
      portalTransitions: 0,
      dirMask: 0,
      flags: 0,
    },
  ];
  const samples: ReachableStateSample[] = [];
  let head = 0;

  while (head < queue.length && visited.size < maxNodes) {
    const currentIndex = head;
    const current = queue[currentIndex]!;
    head += 1;

    if (current.depth >= maxDepth) {
      continue;
    }

    for (const direction of DIRECTIONS) {
      const res = step(current.state, { type: 'move', direction });
      if (!res.accepted) {
        continue;
      }

      const key = buildBoardKey(res.nextState);
      if (visited.has(key)) {
        continue;
      }

      const delta = inspectStepEvents(current.state.compiled, res.events);
      const nextDepth = current.depth + 1;
      const nextPortal = current.portalTransitions + delta.portalTransitions;
      const nextDirMask = current.dirMask | directionBit(direction);
      const nextFlags = mergeFlags(current.flags, delta);

      const nodeIndex = queue.length;
      visited.add(key);
      queue.push({
        state: res.nextState,
        depth: nextDepth,
        parent: currentIndex,
        move: direction,
        portalTransitions: nextPortal,
        dirMask: nextDirMask,
        flags: nextFlags,
      });

      if (nextDepth >= minDepth && nextPortal >= 2 && countBits(nextDirMask) >= 3) {
        samples.push({
          state: res.nextState,
          depth: nextDepth,
          moves: reconstructMoves(queue, nodeIndex),
          ...flagsToMetrics(nextPortal, nextDirMask, nextFlags),
        });
        if (samples.length >= maxSamples) {
          return samples;
        }
      }

      if (visited.size >= maxNodes) {
        break;
      }
    }
  }

  return samples;
}
