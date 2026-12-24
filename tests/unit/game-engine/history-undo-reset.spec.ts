import { describe, expect, it } from 'vitest';
import { computeBoardHash, createInitialState, step, type UndoNode } from '@parabox/game-engine';
import { deepFreeze } from './helpers/deep-freeze.js';
import { makeGoal, makeLevel, makePlayer, makeSolidBox, makeSpace } from './helpers/level-builders.js';

function countUndoChainLength(head: UndoNode | null): number {
  let count = 0;
  let curr = head;
  while (curr !== null) {
    count += 1;
    curr = curr.prev;
  }
  return count;
}

describe('history-undo-reset.spec.ts — GR-08, GE-02 (EC-28, EC-29, memory & O(1) compaction)', () => {
  const buildOscillationLevel = () =>
    makeLevel({
      spaces: [
        makeSpace('root', 7, 5, {
          goals: [makeGoal('g-1', 5, 2, 'box'), makeGoal('g-p', 6, 4, 'player')],
        }),
      ],
      entities: [makePlayer('root', 1, 2), makeSolidBox('box-1', 'root', 4, 2)],
    });

  it('EC-28: normal mode allows unlimited undo without discounting moveCount, rejects #16 with NOTHING_TO_UNDO, and reset clears counters to 0', () => {
    const level = buildOscillationLevel();
    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const initialBoardHash = computeBoardHash(init.state);
    let state = init.state;

    // 15 valid directional moves
    for (let i = 0; i < 15; i += 1) {
      const dir = i % 2 === 0 ? 'RIGHT' : 'LEFT';
      const r = step(deepFreeze(state), { type: 'move', direction: dir });
      expect(r.accepted).toBe(true);
      state = r.nextState;
    }
    expect(state.moveCount).toBe(15);
    expect(state.undoCount).toBe(0);

    // 15 undos: moveCount must stay 15!
    for (let u = 1; u <= 15; u += 1) {
      const r = step(deepFreeze(state), { type: 'undo' });
      expect(r.accepted).toBe(true);
      expect(r.countsAsValidMove).toBe(false);
      expect(r.nextState.moveCount).toBe(15);
      expect(r.nextState.undoCount).toBe(u);
      expect(r.events[0]).toMatchObject({
        type: 'undo_applied',
        restoredMoveCount: 15,
        undoCount: u,
        remainingUndos: null,
      });
      state = r.nextState;
    }
    expect(computeBoardHash(state)).toBe(initialBoardHash);

    // Undo #16 -> NOTHING_TO_UNDO
    const frozenEmpty = deepFreeze(state);
    const rej = step(frozenEmpty, { type: 'undo' });
    expect(rej.accepted).toBe(false);
    expect(rej.rejectedReason).toBe('NOTHING_TO_UNDO');
    expect(rej.nextState).toBe(frozenEmpty);

    // Move once more then reset -> normal mode resets moveCount and undoCount to 0
    state = step(deepFreeze(state), { type: 'move', direction: 'UP' }).nextState;
    expect(state.moveCount).toBe(16);
    const resetRes = step(deepFreeze(state), { type: 'reset' });
    expect(resetRes.accepted).toBe(true);
    expect(resetRes.nextState.moveCount).toBe(0);
    expect(resetRes.nextState.undoCount).toBe(0);
    expect(resetRes.nextState.undoHead).toBeNull();
    expect(computeBoardHash(resetRes.nextState)).toBe(initialBoardHash);
    expect(resetRes.events[0]).toMatchObject({
      type: 'reset_applied',
      moveCount: 0,
      undoCount: 0,
      remainingUndos: null,
    });

    // Post-victory in normal mode: move rejected (ALREADY_SOLVED), undo/reset allowed locally
    const solveLevel = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          goals: [makeGoal('g-1', 3, 1, 'box'), makeGoal('g-p', 2, 1, 'player')],
        }),
      ],
      entities: [makePlayer('root', 1, 1), makeSolidBox('b1', 'root', 2, 1)],
    });
    const sInit = createInitialState(solveLevel, { mode: 'normal' });
    expect(sInit.ok).toBe(true);
    if (!sInit.ok) return;
    const solved = step(deepFreeze(sInit.state), { type: 'move', direction: 'RIGHT' }).nextState;
    expect(solved.status).toBe('solved');
    expect(step(deepFreeze(solved), { type: 'move', direction: 'LEFT' }).rejectedReason).toBe('ALREADY_SOLVED');
    expect(step(deepFreeze(solved), { type: 'undo' }).accepted).toBe(true);
    expect(step(deepFreeze(solved), { type: 'reset' }).accepted).toBe(true);
  });

  it('EC-29: competitive mode enforces maxUndoCount (10 and custom 3), preserves accumulated counters on reset, and blocks post-victory undo/reset', () => {
    const level = buildOscillationLevel();

    // Default maxUndoCount = 10
    const init10 = createInitialState(level, { mode: 'competitive' });
    expect(init10.ok).toBe(true);
    if (!init10.ok) return;
    let state = init10.state;

    for (let i = 0; i < 12; i += 1) {
      state = step(deepFreeze(state), { type: 'move', direction: i % 2 === 0 ? 'RIGHT' : 'LEFT' }).nextState;
    }
    expect(state.moveCount).toBe(12);

    for (let u = 1; u <= 10; u += 1) {
      const r = step(deepFreeze(state), { type: 'undo' });
      expect(r.accepted).toBe(true);
      expect(r.nextState.moveCount).toBe(12);
      expect(r.nextState.undoCount).toBe(u);
      expect(r.events[0]).toMatchObject({
        type: 'undo_applied',
        remainingUndos: 10 - u,
      });
      state = r.nextState;
    }

    // Undo #11 -> UNDO_LIMIT_REACHED
    const frozen10 = deepFreeze(state);
    const rej11 = step(frozen10, { type: 'undo' });
    expect(rej11.accepted).toBe(false);
    expect(rej11.rejectedReason).toBe('UNDO_LIMIT_REACHED');
    expect(rej11.nextState).toBe(frozen10);

    // Reset in competitive preserves moveCount=12 & undoCount=10
    const resetRes = step(frozen10, { type: 'reset' });
    expect(resetRes.accepted).toBe(true);
    expect(resetRes.nextState.moveCount).toBe(12);
    expect(resetRes.nextState.undoCount).toBe(10);
    expect(resetRes.nextState.undoHead).toBeNull();
    expect(computeBoardHash(resetRes.nextState)).toBe(computeBoardHash(init10.state));
    // Still cannot undo after reset because all 10 undos were spent
    expect(step(deepFreeze(resetRes.nextState), { type: 'undo' }).rejectedReason).toBe('UNDO_LIMIT_REACHED');

    // Custom room maxUndoCount = 3
    const init3 = createInitialState(level, { mode: 'competitive', maxUndoCount: 3 });
    expect(init3.ok).toBe(true);
    if (!init3.ok) return;
    let s3 = init3.state;
    for (let i = 0; i < 5; i += 1) {
      s3 = step(deepFreeze(s3), { type: 'move', direction: i % 2 === 0 ? 'RIGHT' : 'LEFT' }).nextState;
    }
    for (let u = 0; u < 3; u += 1) {
      s3 = step(deepFreeze(s3), { type: 'undo' }).nextState;
    }
    expect(step(deepFreeze(s3), { type: 'undo' }).rejectedReason).toBe('UNDO_LIMIT_REACHED');

    // Post-victory in competitive mode: move, undo, reset all rejected with ALREADY_SOLVED
    const solveLevel = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          goals: [makeGoal('g-1', 3, 1, 'box'), makeGoal('g-p', 2, 1, 'player')],
        }),
      ],
      entities: [makePlayer('root', 1, 1), makeSolidBox('b1', 'root', 2, 1)],
    });
    const csInit = createInitialState(solveLevel, { mode: 'competitive' });
    expect(csInit.ok).toBe(true);
    if (!csInit.ok) return;
    const cSolved = step(deepFreeze(csInit.state), { type: 'move', direction: 'RIGHT' }).nextState;
    expect(cSolved.status).toBe('solved');
    expect(step(deepFreeze(cSolved), { type: 'move', direction: 'LEFT' }).rejectedReason).toBe('ALREADY_SOLVED');
    expect(step(deepFreeze(cSolved), { type: 'undo' }).rejectedReason).toBe('ALREADY_SOLVED');
    expect(step(deepFreeze(cSolved), { type: 'reset' }).rejectedReason).toBe('ALREADY_SOLVED');
  });

  it('GE-02: preserves zero-copy CompiledStaticLevel reference and bounds competitive undoHead retention to remainingUndos', () => {
    const level = buildOscillationLevel();
    const init = createInitialState(level, { mode: 'competitive', maxUndoCount: 10 });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const compiledRef = init.state.compiled;
    let state = init.state;

    for (let i = 0; i < 100; i += 1) {
      state = step(state, { type: 'move', direction: i % 2 === 0 ? 'RIGHT' : 'LEFT' }).nextState;
      expect(state.compiled).toBe(compiledRef);
      expect(countUndoChainLength(state.undoHead)).toBeLessThanOrEqual(10);
    }

    // Spend 4 undos -> remainingUndos = 6; next moves cap chain at 6
    for (let u = 0; u < 4; u += 1) {
      state = step(state, { type: 'undo' }).nextState;
    }
    for (let i = 0; i < 20; i += 1) {
      state = step(state, { type: 'move', direction: i % 2 === 0 ? 'RIGHT' : 'LEFT' }).nextState;
    }
    expect(countUndoChainLength(state.undoHead)).toBeLessThanOrEqual(6);

    // Spend remaining 6 undos -> remainingUndos = 0; further moves retain 0 undo nodes
    for (let u = 0; u < 6; u += 1) {
      state = step(state, { type: 'undo' }).nextState;
    }
    state = step(state, { type: 'move', direction: 'RIGHT' }).nextState;
    expect(countUndoChainLength(state.undoHead)).toBe(0);
  });

  it('GE-02: sustains 10,000 moves + 1,000 undos in normal mode with O(1) per-step behavior and bounded memory', () => {
    const level = buildOscillationLevel();
    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const compiledRef = init.state.compiled;
    let state = init.state;

    const startHeap = process.memoryUsage().heapUsed;
    const t0 = performance.now();

    for (let i = 0; i < 10_000; i += 1) {
      const r = step(state, { type: 'move', direction: i % 2 === 0 ? 'RIGHT' : 'LEFT' });
      if (!r.accepted) throw new Error(`Unexpected rejection at step ${i}`);
      state = r.nextState;
    }
    expect(state.compiled).toBe(compiledRef);
    expect(state.moveCount).toBe(10_000);
    expect(state.undoHead?.length).toBe(10_000);

    for (let u = 0; u < 1_000; u += 1) {
      const r = step(state, { type: 'undo' });
      if (!r.accepted) throw new Error(`Unexpected undo rejection at ${u}`);
      state = r.nextState;
    }

    const elapsedMs = performance.now() - t0;
    const heapDeltaMb = (process.memoryUsage().heapUsed - startHeap) / (1024 * 1024);

    expect(state.moveCount).toBe(10_000);
    expect(state.undoCount).toBe(1_000);
    expect(state.undoHead?.length).toBe(9_000);
    // Generous sanity bounds confirming O(1) linked deltas (no quadratic clone blowup)
    expect(elapsedMs).toBeLessThan(10_000);
    expect(heapDeltaMb).toBeLessThan(128);
  });
});
