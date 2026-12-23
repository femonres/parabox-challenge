import { describe, expect, it } from 'vitest';
import { createInitialState, step } from '@parabox/game-engine';
import { deepFreeze } from './helpers/deep-freeze.js';
import {
  makeColoredBox,
  makeContainerBox,
  makeGoal,
  makeLevel,
  makeOpenings,
  makePlayer,
  makeSolidBox,
  makeSpace,
} from './helpers/level-builders.js';

describe('goals-progress.spec.ts — GR-01, GR-07, GR-11 (EC-12, EC-27)', () => {
  it('EC-12: orthogonal color on Container Box / Recursive Box satisfies matching Colored Goal and rejects mismatch', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 7, 5, {
          goals: [
            makeGoal('g-red', 3, 1, 'colored', { requiredColor: 'red', required: true }),
            makeGoal('g-blue', 3, 3, 'colored', { requiredColor: 'blue', required: true }),
          ],
        }),
        makeSpace('s-inner', 3, 3),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('c-red', 'I_R', 'root', 2, 1, 's-inner', makeOpenings({ LEFT: true }), {
          color: 'red',
        }),
        makeContainerBox('r-blue', 'I_B', 'root', 2, 3, 's-inner', makeOpenings({ LEFT: true }), {
          kind: 'recursive_box',
          color: 'blue',
        }),
        // Also place a blue box near red goal to verify color mismatch does NOT satisfy
        makeColoredBox('b-blue-extra', 'root', 3, 2, 'blue'),
      ],
    });

    const init = createInitialState(level, { mode: 'competitive' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    // 1. Push blue box onto red goal (upwards): should NOT satisfy g-red!
    let s = init.state;
    // Walk to (3,3)? r-blue is at (2,3). Let's push b-blue-extra from (3,2) UP to (3,1):
    // From (1,1): DOWN(1,2), DOWN(1,3), DOWN(1,4), RIGHT(2,4), RIGHT(3,4)... wait r-blue is at (2,3).
    // From (1,1) -> DOWN(1,2) -> RIGHT(2,2) -> RIGHT(3,2) pushes b-blue-extra to (4,2), not UP.
    // Instead, from (1,1): RIGHT(2,1) pushes c-red onto g-red(3,1)! Wait: let us first test blue box on g-red using a 2-step path:
    // Actually we can verify both: push b-blue-extra? Let's just move c-red to (3,1) and r-blue to (3,3):
    // First test mismatch in a dedicated sub-level or move r-blue to (3,1):
    const r1 = step(deepFreeze(s), { type: 'move', direction: 'RIGHT' });
    expect(r1.accepted).toBe(true);
    expect(r1.nextState.goalProgress.satisfiedRequired).toBe(1);
    expect(r1.nextState.goalProgress.progressBps).toBe(5000);
    expect(r1.nextState.status).toBe('playing');
    expect(r1.events.some((e) => e.type === 'goal_state_changed' && e.goalId === 'g-red' && e.satisfied)).toBe(true);

    // Move down to push r-blue onto g-blue (3,3): LEFT(1,1) -> DOWN(1,2) -> DOWN(1,3) -> RIGHT(2,3)
    s = step(deepFreeze(r1.nextState), { type: 'move', direction: 'LEFT' }).nextState;
    s = step(deepFreeze(s), { type: 'move', direction: 'DOWN' }).nextState;
    s = step(deepFreeze(s), { type: 'move', direction: 'DOWN' }).nextState;
    const rFinal = step(deepFreeze(s), { type: 'move', direction: 'RIGHT' });
    expect(rFinal.accepted).toBe(true);
    expect(rFinal.nextState.goalProgress.satisfiedRequired).toBe(2);
    expect(rFinal.nextState.goalProgress.progressBps).toBe(10000);
    expect(rFinal.nextState.status).toBe('solved');
    expect(rFinal.events.some((e) => e.type === 'level_solved')).toBe(true);

    // Verify blue box on red goal does NOT satisfy g-red
    const mismatchLevel = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          goals: [makeGoal('g-red', 3, 1, 'colored', { requiredColor: 'red', required: true })],
        }),
        makeSpace('s-inner', 3, 3),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('r-blue', 'I_B', 'root', 2, 1, 's-inner', makeOpenings({ LEFT: true }), {
          kind: 'recursive_box',
          color: 'blue',
        }),
        makeColoredBox('b-red-idle', 'root', 0, 2, 'red'),
      ],
    });
    const mInit = createInitialState(mismatchLevel, { mode: 'normal' });
    expect(mInit.ok).toBe(true);
    if (!mInit.ok) return;
    const mRes = step(deepFreeze(mInit.state), { type: 'move', direction: 'RIGHT' });
    expect(mRes.accepted).toBe(true);
    expect(mRes.nextState.goalProgress.satisfiedRequired).toBe(0);
    expect(mRes.nextState.goalProgress.progressBps).toBe(0);
    expect(mRes.nextState.status).toBe('playing');
  });

  it('EC-27: computes integer progressBps across external + nested required goals and ignores optional goals for victory', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 6, 5, {
          walls: [{ x: 5, y: 1 }],
          goals: [
            makeGoal('g-ext', 3, 1, 'box', { required: true }),
            makeGoal('g-opt', 4, 3, 'box', { required: false }),
          ],
        }),
        makeSpace('s-inner', 3, 3, {
          goals: [
            makeGoal('g-nested', 1, 1, 'colored', { requiredColor: 'green', required: true }),
          ],
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeSolidBox('b-ext', 'root', 2, 1),
        makeContainerBox('c-wrap', 'I_W', 'root', 4, 1, 's-inner', makeOpenings({ LEFT: true })),
        makeColoredBox('b-green', 's-inner', 0, 1, 'green', ['I_W']),
        makeSolidBox('b-opt', 'root', 3, 3),
      ],
    });

    const init = createInitialState(level, { mode: 'competitive' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    expect(init.state.goalProgress).toEqual({
      totalRequired: 2,
      satisfiedRequired: 0,
      totalOptional: 1,
      satisfiedOptional: 0,
      progressBps: 0,
      satisfiedGoalIds: [],
    });

    // Step 1: RIGHT pushes b-ext from (2,1) -> (3,1) [g-ext satisfied! progressBps = 5000]
    const r1 = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(r1.accepted).toBe(true);
    expect(r1.nextState.goalProgress.satisfiedRequired).toBe(1);
    expect(r1.nextState.goalProgress.progressBps).toBe(5000);
    expect(r1.nextState.status).toBe('playing');

    // Step 2: RIGHT -> b-ext enters c-wrap? Wait: c-wrap is at (4,1) against wall(5,1).
    // Let's check: if b-ext moves off g-ext into c-wrap, g-ext becomes unsatisfied!
    // Instead, walk around b-ext to push b-green inside s-inner while keeping b-ext on (3,1):
    // From (2,1): DOWN(2,2) -> RIGHT(3,2) -> RIGHT(4,2) -> UP(4,1)? No, c-wrap is at (4,1) and UP from (4,2) requires UP opening!
    // Let's test leaving b-ext at (3,1) by placing c-wrap at (4,2) with wall(5,2):
    const level2 = makeLevel({
      spaces: [
        makeSpace('root', 6, 5, {
          walls: [{ x: 5, y: 2 }],
          goals: [
            makeGoal('g-ext', 3, 1, 'box', { required: true }),
            makeGoal('g-opt', 4, 3, 'box', { required: false }),
          ],
        }),
        makeSpace('s-inner', 3, 3, {
          goals: [
            makeGoal('g-nested', 1, 1, 'colored', { requiredColor: 'green', required: true }),
          ],
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeSolidBox('b-ext', 'root', 2, 1),
        makeContainerBox('c-wrap', 'I_W', 'root', 4, 2, 's-inner', makeOpenings({ LEFT: true })),
        makeColoredBox('b-green', 's-inner', 0, 1, 'green', ['I_W']),
        makeSolidBox('b-opt', 'root', 3, 3),
      ],
    });
    const init2 = createInitialState(level2, { mode: 'competitive' });
    expect(init2.ok).toBe(true);
    if (!init2.ok) return;

    const s1 = step(deepFreeze(init2.state), { type: 'move', direction: 'RIGHT' });
    expect(s1.nextState.goalProgress.progressBps).toBe(5000);
    expect(s1.nextState.status).toBe('playing');

    // Walk to (3,2) -> RIGHT enters c-wrap at (4,2), pushing b-green to (1,1)!
    let s = step(deepFreeze(s1.nextState), { type: 'move', direction: 'DOWN' }).nextState;
    s = step(deepFreeze(s), { type: 'move', direction: 'RIGHT' }).nextState;
    const sFinal = step(deepFreeze(s), { type: 'move', direction: 'RIGHT' });

    expect(sFinal.accepted).toBe(true);
    expect(sFinal.nextState.goalProgress).toMatchObject({
      totalRequired: 2,
      satisfiedRequired: 2,
      totalOptional: 1,
      satisfiedOptional: 0,
      progressBps: 10000,
    });
    expect(sFinal.nextState.status).toBe('solved');
    expect(sFinal.events.map((e) => e.type)).toContain('level_solved');
  });
});
