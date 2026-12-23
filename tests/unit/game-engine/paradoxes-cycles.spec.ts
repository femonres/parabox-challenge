import { describe, expect, it } from 'vitest';
import { createInitialState, step } from '@parabox/game-engine';
import { deepFreeze } from './helpers/deep-freeze.js';
import {
  allOpenings,
  makeContainerBox,
  makeGoal,
  makeLevel,
  makeOpenings,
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
        makeContainerBox('r-self', 'I_R', 's-r', 2, 2, 's-r', makeOpenings({ LEFT: true }), {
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
    // Space s-a (3x3): wall(2,1), player at (0,1), box-a (recursive -> s-b) at (1,1)
    // Space s-b (3x3): wall(2,1), box-b (recursive -> s-a) at (0,1)
    // Player pushes RIGHT:
    //   1) tries to push box-a -> blocked by wall(2,1) in s-a -> enters box-a into s-b(0,1)?
    // Wait: we want pushing box-a -> push enters s-b -> pushes box-b -> box-b enters or pushes in s-a?
    // Even directer:
    // Space s-a (3x3): wall(2,1) -> wait if box-a is at (1,1), player at (0,1):
    //   box-a has NO wall behind it? If box-a IS blocked by wall(2,1), player enters box-a -> pushes box-b at s-b(0,1) RIGHT -> box-b is blocked by wall(2,1)? No, put wall at s-b(1,1) -> box-b blocked -> wait: if box-b has player or box-a inside?
    // Let us build the exact EC-24 cycle:
    //   s-a (3x3): player(0,1), box-a(1,1 -> targets s-b), wall(2,1).
    //   s-b (3x3): box-b(0,1 -> targets s-a), wall(1,1).
    //   s-a central entry for LEFT is (0,1) which has player!
    //   Wait: when player moves RIGHT at s-a(0,1):
    //     player pushes box-a -> blocked by wall(2,1) -> player tries to ENTER box-a (LEFT -> s-b(0,1)) ->
    //     s-b(0,1) is occupied by box-b -> resolvePush(box-b, RIGHT) ->
    //     box-b blocked by wall(1,1) -> box-b tries to ENTER box-b? No, box-b targets s-a!
    //     Wait: box-b targets s-a, so box-b enters s-a? No, box-b is blocked by wall(1,1) in s-b, NOT by a container!
    //   For box-b to try to enter box-a, box-b must push AGAINST box-a or another container!
    //   Look:
    //   s-a (3x3): box-a at (1,1) (targets s-b, openings LEFT: true), wall at (2,1). Player at (0,1) moves RIGHT:
    //     player tries to push box-a -> fails (wall at 2,1) -> player tries to ENTER box-a into s-b(0,1).
    //     s-b (3x3): box-c at (0,1) (solid_box), box-b at (1,1) (targets s-a, openings LEFT: true), wall at (2,1).
    //     Entering s-b(0,1) pushes box-c RIGHT against box-b -> box-b blocked by wall(2,1) ->
    //     box-c tries to ENTER box-b into s-a(0,1) ->
    //     s-a(0,1) is occupied by player! So pushing s-a(0,1) RIGHT invokes resolvePush(player, s-a, 0, 1, RIGHT) -> CYCLE_DETECTED!!
    const level = makeLevel({
      rootSpaceId: 's-a',
      spaces: [
        makeSpace('s-a', 3, 3, {
          walls: [{ x: 2, y: 1 }],
          goals: [makeGoal('g-1', 0, 2, 'player')],
        }),
        makeSpace('s-b', 3, 3, {
          walls: [{ x: 2, y: 1 }],
        }),
      ],
      entities: [
        makePlayer('s-a', 0, 1),
        makeContainerBox('box-a', 'I_A', 's-a', 1, 1, 's-b', allOpenings(), {
          kind: 'recursive_box',
        }),
        makeSolidBox('box-c', 's-b', 0, 1, ['I_A']),
        makeContainerBox('box-b', 'I_B', 's-b', 1, 1, 's-a', allOpenings(), {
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
        makeContainerBox('r-self', 'I_R', 's-r', 3, 2, 's-r', makeOpenings({ LEFT: true }), {
          kind: 'recursive_box',
        }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    let state = init.state;
    for (let depth = 1; depth <= 16; depth += 1) {
      // Move RIGHT from (0,2) -> (1,2) -> (2,2) -> enter r-self at (3,2) back to (0,2)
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

    // Walk back to (2,2) and attempt entry #17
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
    // 10 solid boxes in a row -> requires > 8 resolution steps!
    const boxes = Array.from({ length: 10 }, (_, idx) =>
      makeSolidBox(`b-${idx}`, 'root', idx + 1, 1),
    );
    const level = makeLevel({
      limits: { maxResolutionStepsPerMove: 8 },
      spaces: [
        makeSpace('root', 15, 3, {
          goals: [makeGoal('g-1', 14, 1, 'box')],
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
