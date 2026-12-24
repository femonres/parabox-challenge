import { describe, expect, it } from 'vitest';
import {
  compareBinaryStrings,
  computeBoardHash,
  computeStateHash,
  createInitialState,
  sha256Hex,
  step,
} from '@parabox/game-engine';
import type { LevelDefinition } from '@parabox/shared';
import { deepFreeze } from './helpers/deep-freeze.js';
import { makeGoal, makeLevel, makePlayer, makeSolidBox, makeSpace } from './helpers/level-builders.js';

describe('hash-sha256.spec.ts — GE-01, GR-12 (NIST FIPS 180-4, EC-32, binary ordering)', () => {
  it('matches all 8 verified NIST FIPS 180-4 and UTF-8 multibyte SHA-256 test vectors', () => {
    const vectors: ReadonlyArray<readonly [string, string]> = [
      ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
      ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
      ['a'.repeat(55), '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
      [
        'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
        '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
      ],
      ['a'.repeat(64), 'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'],
      [
        'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
        'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1',
      ],
      ['a'.repeat(1_000_000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
      ['parabox-π-📦-ñ', '25dcbcc9676428de8dff0717057cc75b7dad3d9f13b5e19f0ba52235e1a6e05c'],
    ];

    for (const [input, expectedHex] of vectors) {
      const actual = sha256Hex(input);
      expect(actual).toMatch(/^[0-9a-f]{64}$/);
      expect(actual).toBe(expectedHex);
    }
  });

  it('maintains invariant state.stateHash === computeStateHash(state) across move, rejected move, undo and reset', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 6, 3, {
          walls: [{ x: 0, y: 1 }],
          goals: [makeGoal('g-1', 4, 1, 'box'), makeGoal('g-p', 5, 2, 'player')],
        }),
      ],
      entities: [makePlayer('root', 1, 1), makeSolidBox('b1', 'root', 2, 1)],
    });

    const init = createInitialState(level, { mode: 'competitive', maxUndoCount: 5 });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    let state = init.state;
    expect(state.stateHash).toBe(computeStateHash(state));
    const initialBoardHash = computeBoardHash(state);

    // Accepted move
    const rMove = step(deepFreeze(state), { type: 'move', direction: 'RIGHT' });
    expect(rMove.accepted).toBe(true);
    expect(rMove.stateHash).toBe(rMove.nextState.stateHash);
    expect(rMove.nextState.stateHash).toBe(computeStateHash(rMove.nextState));
    state = rMove.nextState;

    // Rejected move
    const rLeft1 = step(deepFreeze(state), { type: 'move', direction: 'LEFT' });
    const rRejected = step(deepFreeze(rLeft1.nextState), { type: 'move', direction: 'LEFT' });
    expect(rRejected.accepted).toBe(false);
    expect(rRejected.stateHash).toBe(computeStateHash(rRejected.nextState));

    // Undo: recomputes stateHash (differs from initial because moveCount & undoCount changed),
    // while computeBoardHash matches prior geometry!
    const rUndo = step(deepFreeze(state), { type: 'undo' });
    expect(rUndo.accepted).toBe(true);
    expect(rUndo.stateHash).toBe(rUndo.nextState.stateHash);
    expect(rUndo.nextState.stateHash).toBe(computeStateHash(rUndo.nextState));
    expect(rUndo.nextState.stateHash).not.toBe(init.state.stateHash);
    expect(computeBoardHash(rUndo.nextState)).toBe(initialBoardHash);

    // Reset: recomputes stateHash and restores board geometry
    const rReset = step(deepFreeze(rUndo.nextState), { type: 'reset' });
    expect(rReset.accepted).toBe(true);
    expect(rReset.stateHash).toBe(rReset.nextState.stateHash);
    expect(rReset.nextState.stateHash).toBe(computeStateHash(rReset.nextState));
    expect(computeBoardHash(rReset.nextState)).toBe(initialBoardHash);
  });

  it('EC-32: excludes visual/metadata fields (title, category, defaultTimeLimitMs, maxUndoCount) from stateHash', () => {
    const baseLevel = makeLevel({
      levelId: 'lvl-ec32',
      title: 'Title One',
      category: 'official',
      solvabilityStatus: 'verified',
      defaultTimeLimitMs: 60_000,
      spaces: [
        makeSpace('root', 5, 3, {
          goals: [makeGoal('g-1', 3, 1, 'box'), makeGoal('g-p', 4, 2, 'player')],
        }),
      ],
      entities: [makePlayer('root', 1, 1), makeSolidBox('b1', 'root', 2, 1)],
    });

    const variantLevel: LevelDefinition = {
      ...baseLevel,
      title: 'Totally Different Title With Camera Hint 🎨',
      category: 'competitive',
      solvabilityStatus: 'author_tested',
      defaultTimeLimitMs: 999_999,
    };

    const initA = createInitialState(baseLevel, { mode: 'competitive', maxUndoCount: 10 });
    const initB = createInitialState(variantLevel, { mode: 'competitive', maxUndoCount: 2 });
    expect(initA.ok && initB.ok).toBe(true);
    if (!initA.ok || !initB.ok) return;

    expect(initA.state.stateHash).toBe(initB.state.stateHash);
    const stepA = step(deepFreeze(initA.state), { type: 'move', direction: 'RIGHT' });
    const stepB = step(deepFreeze(initB.state), { type: 'move', direction: 'RIGHT' });
    expect(stepA.stateHash).toBe(stepB.stateHash);
  });

  it('uses binary UTF-16 ordering (no localeCompare) and injective tuple encoding preventing delimiter collisions', () => {
    // Binary order puts uppercase ASCII ('Z' = 90) before '_' (95) before lowercase ('a' = 97).
    const ids = ['a', '_1', 'Z', 'space|1', 'space"1'];
    const sorted = [...ids].sort(compareBinaryStrings);
    expect(sorted).toEqual(['Z', '_1', 'a', 'space"1', 'space|1']);

    // Delimiter collision immunity: ("a|b", "c") vs ("a", "b|c")
    const lvl1 = makeLevel({
      levelId: 'a|b',
      rootSpaceId: 'c',
      spaces: [makeSpace('c', 3, 3, { goals: [makeGoal('g1', 2, 1, 'player')] })],
      entities: [makePlayer('c', 0, 1)],
    });
    const lvl2 = makeLevel({
      levelId: 'a',
      rootSpaceId: 'b|c',
      spaces: [makeSpace('b|c', 3, 3, { goals: [makeGoal('g1', 2, 1, 'player')] })],
      entities: [makePlayer('b|c', 0, 1)],
    });
    const i1 = createInitialState(lvl1, { mode: 'normal' });
    const i2 = createInitialState(lvl2, { mode: 'normal' });
    expect(i1.ok && i2.ok).toBe(true);
    if (!i1.ok || !i2.ok) return;
    expect(i1.state.stateHash).not.toBe(i2.state.stateHash);
  });
});
