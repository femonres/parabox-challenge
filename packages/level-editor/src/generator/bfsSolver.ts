import {
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  type Direction,
  type EngineAction,
  type EngineMode,
  type LevelDefinition,
} from '@parabox/shared';
import {
  DIRECTIONS,
  createInitialState,
  step,
  type EngineState,
} from '@parabox/game-engine';

export interface BfsSolverOptions {
  readonly maxNodes?: number;
  readonly maxDepth?: number;
  readonly mode?: EngineMode;
  readonly maxUndoCount?: number;
}

export type BfsSolveResult =
  | {
      readonly solved: true;
      readonly moves: ReadonlyArray<Direction>;
      readonly inputs: ReadonlyArray<EngineAction>;
      readonly parMoves: number;
      readonly visitedNodes: number;
    }
  | {
      readonly solved: false;
      readonly reason: 'INVALID_LEVEL' | 'UNSOLVABLE' | 'NODE_LIMIT_EXCEEDED';
      readonly visitedNodes: number;
    };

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

interface QueueNode {
  readonly state: EngineState;
  readonly depth: number;
  readonly parent: number;
  readonly move: Direction | null;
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
 * Finds the shortest solution (`parMoves`) and returns actions ready for `buildReplayFromInputs`.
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
    };
  }

  const visited = new Set<string>([buildBoardKey(init.state)]);
  const queue: QueueNode[] = [{ state: init.state, depth: 0, parent: -1, move: null }];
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

      if (res.nextState.status === 'solved') {
        const moves = reconstructMoves(queue, currentIndex);
        moves.push(direction);
        return {
          solved: true,
          moves,
          inputs: moves.map((d) => ({ type: 'move' as const, direction: d })),
          parMoves: moves.length,
          visitedNodes: visited.size + 1,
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
      });
    }
  }

  return {
    solved: false,
    reason: 'UNSOLVABLE',
    visitedNodes: visited.size,
  };
}
