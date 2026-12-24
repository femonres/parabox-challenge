import { describe, expect, it } from 'vitest';
import { createInitialState, step } from '@parabox/game-engine';
import { deepFreeze } from './helpers/deep-freeze.js';
import {
  makeContainerBox,
  makeGoal,
  makeLevel,
  makePerimeterWalls,
  makePlayer,
  makeSolidBox,
  makeSpace,
} from './helpers/level-builders.js';

describe('paradoxes-cycles.spec.ts — GR-06, GE-04 (EC-23..EC-26)', () => {
  it('EC-23: allows valid self-containment entry when Recursive Box R targets its own space S_R', () => {
    const level = makeLevel({
      rootSpaceId: 's-r',
      spaces: [
        makeSpace('s-r', 5, 5, {
          walls: [{ x: 3, y: 2 }],
          goals: [makeGoal('g-1', 0, 2, 'player')],
        }),
      ],
      entities: [
        makePlayer('s-r', 1, 2),
        makeContainerBox('r-self', 'I_R', 's-r', 2, 2, 's-r', {
          kind: 'recursive_box',
        }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.nextState.entities.get('player-1')?.spaceId).toBe('s-r');
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 0, y: 2 });
    expect(res.nextState.entities.get('player-1')?.containmentStack).toEqual(['I_R']);
    expect(res.events[0]).toMatchObject({
      type: 'entered_box',
      fromSpaceId: 's-r',
      toSpaceId: 's-r',
      containerInstanceId: 'I_R',
      newContainmentDepth: 1,
    });
    expect(res.nextState.status).toBe('solved');
  });

  it('EC-24: detects circular resolution cycle (A blocked -> pushes into B -> pushes A) and cancels atomically', () => {
    const level = makeLevel({
      rootSpaceId: 's-a',
      spaces: [
        makeSpace('s-a', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openCells: [{ x: 0, y: 1 }, { x: 0, y: 2 }] }),
          goals: [makeGoal('g-1', 0, 2, 'player')],
        }),
        makeSpace('s-b', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }),
        }),
      ],
      entities: [
        makePlayer('s-a', 0, 1),
        makeContainerBox('box-a', 'I_A', 's-a', 1, 1, 's-b', {
          kind: 'recursive_box',
        }),
        makeSolidBox('box-c', 's-b', 0, 1, ['I_A']),
        makeContainerBox('box-b', 'I_B', 's-b', 1, 1, 's-a', {
          kind: 'recursive_box',
          initialContainmentStack: ['I_A'],
        }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const res = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(false);
    expect(res.rejectedReason).toBe('CYCLE_DETECTED');
    expect(res.nextState).toBe(s0);
    expect(res.nextState.moveCount).toBe(0);
  });

  it('EC-25: enforces maxContainmentDepth (16) and rejects entry #17 with MAX_DEPTH_EXCEEDED', () => {
    const level = makeLevel({
      rootSpaceId: 's-r',
      spaces: [
        makeSpace('s-r', 5, 5, {
          walls: [{ x: 4, y: 2 }],
          goals: [makeGoal('g-1', 0, 0, 'player')],
        }),
      ],
      entities: [
        makePlayer('s-r', 2, 2),
        makeContainerBox('r-self', 'I_R', 's-r', 3, 2, 's-r', {
          kind: 'recursive_box',
        }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    let state = init.state;
    for (let depth = 1; depth <= 16; depth += 1) {
      if (depth > 1) {
        const m1 = step(deepFreeze(state), { type: 'move', direction: 'RIGHT' });
        expect(m1.accepted).toBe(true);
        state = m1.nextState;
        const m2 = step(deepFreeze(state), { type: 'move', direction: 'RIGHT' });
        expect(m2.accepted).toBe(true);
        state = m2.nextState;
      }
      const enterRes = step(deepFreeze(state), { type: 'move', direction: 'RIGHT' });
      expect(enterRes.accepted).toBe(true);
      state = enterRes.nextState;
      expect(state.entities.get('player-1')?.containmentStack).toHaveLength(depth);
    }

    state = step(deepFreeze(state), { type: 'move', direction: 'RIGHT' }).nextState;
    state = step(deepFreeze(state), { type: 'move', direction: 'RIGHT' }).nextState;

    const frozen16 = deepFreeze(state);
    const res17 = step(frozen16, { type: 'move', direction: 'RIGHT' });
    expect(res17.accepted).toBe(false);
    expect(res17.rejectedReason).toBe('MAX_DEPTH_EXCEEDED');
    expect(res17.nextState).toBe(frozen16);
    expect(res17.nextState.entities.get('player-1')?.containmentStack).toHaveLength(16);
  });

  it('EC-26: aborts cleanly with MAX_RESOLUTION_STEPS_EXCEEDED when chain exceeds configured limit (8)', () => {
    const boxes = Array.from({ length: 10 }, (_, idx) =>
      makeSolidBox(`b-${idx}`, 'root', idx + 1, 1),
    );
    const level = makeLevel({
      limits: { maxResolutionStepsPerMove: 8 },
      spaces: [
        makeSpace('root', 15, 3, {
          goals: [makeGoal('g-1', 14, 1, 'box'), makeGoal('g-p', 13, 1, 'player')],
        }),
      ],
      entities: [makePlayer('root', 0, 1), ...boxes],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const res = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(false);
    expect(res.rejectedReason).toBe('MAX_RESOLUTION_STEPS_EXCEEDED');
    expect(res.nextState).toBe(s0);
  });
});
