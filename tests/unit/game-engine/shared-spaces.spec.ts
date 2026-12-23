import { describe, expect, it } from 'vitest';
import { createInitialState, step, validateLevel } from '@parabox/game-engine';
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

describe('shared-spaces.spec.ts — GR-04, GR-05, §11b (EC-18..EC-21)', () => {
  it('EC-18: changes inside shared space reflect across I_1 and I_2 and player exits via LIFO I_1', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 7, 5, {
          walls: [{ x: 3, y: 1 }, { x: 5, y: 3 }],
          goals: [makeGoal('g-1', 6, 4, 'player')],
        }),
        makeSpace('s-shared', 5, 5),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('c1', 'I_1', 'root', 2, 1, 's-shared', allOpenings()),
        makeContainerBox('c2', 'I_2', 'root', 4, 3, 's-shared', allOpenings()),
        makeSolidBox('shared-box', 's-shared', 1, 2, ['I_1']),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    // Enter I_1 -> pushes shared-box to (2,2), player at (0,2), stack [I_1].
    // Wait: both I_1 and I_2 point to the exact same spaceId "s-shared".
    const r1 = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(r1.accepted).toBe(true);
    expect(r1.nextState.entities.get('player-1')?.spaceId).toBe('s-shared');
    expect(r1.nextState.entities.get('player-1')?.containmentStack).toEqual(['I_1']);

    // Push shared-box from (1,2) to (2,2) inside s-shared
    const r2 = step(deepFreeze(r1.nextState), { type: 'move', direction: 'RIGHT' });
    expect(r2.accepted).toBe(true);
    expect(r2.nextState.entities.get('shared-box')?.position).toEqual({ x: 2, y: 2 });
    expect(r2.nextState.entities.get('c1')?.targetSpaceId).toBe('s-shared');
    expect(r2.nextState.entities.get('c2')?.targetSpaceId).toBe('s-shared');

    // Step back LEFT twice to exit through I_1 (LIFO)
    const r3 = step(deepFreeze(r2.nextState), { type: 'move', direction: 'LEFT' });
    expect(r3.accepted).toBe(true);
    const r4 = step(deepFreeze(r3.nextState), { type: 'move', direction: 'LEFT' });
    expect(r4.accepted).toBe(true);
    expect(r4.nextState.entities.get('player-1')?.spaceId).toBe('root');
    expect(r4.nextState.entities.get('player-1')?.position).toEqual({ x: 1, y: 1 });
    expect(r4.events[0]).toMatchObject({
      type: 'exited_box',
      containerInstanceId: 'I_1',
    });
  });

  it('EC-19: moving I_1 externally while Player is inside causes exit adjacent to new position of I_1', () => {
    // Player is inside s-shared with stack [I_1], pushes I_1? No, we test Player exiting after I_1 moves:
    // Setup: Player starts in root, pushes I_1 from (2,2) to (4,2) against wall(5,2), enters I_1,
    // or a box inside s-shared pushes out, or Player starts inside and we push I_1?
    // Wait: if Player is inside s-shared, Player can't move I_1 in root unless another box exits and pushes I_1!
    // Even better: in step 1 Player pushes I_1 from (2,2) to (3,2) against wall(4,2); OR box-pusher inside s-shared with stack [I_2] pushes I_1 from (2,2) to (4,2), then Player (stack [I_1]) exits I_1 at (4,2)!
    const level = makeLevel({
      spaces: [
        makeSpace('root', 7, 5, {
          goals: [makeGoal('g-1', 2, 2, 'player')],
        }),
        makeSpace('s-shared', 5, 5),
      ],
      entities: [
        makeContainerBox('c1', 'I_1', 'root', 3, 2, 's-shared', makeOpenings({ RIGHT: true, LEFT: true })),
        makeContainerBox('c2', 'I_2', 'root', 2, 2, 's-shared', makeOpenings({ RIGHT: true, LEFT: true })),
        makePlayer('s-shared', 3, 2, { initialContainmentStack: ['I_1'] }),
        makeSolidBox('b-push', 's-shared', 4, 2, ['I_2']),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    // 1: Player moves RIGHT -> pushes b-push out via I_2 (at (2,2)) to root(3,2), which pushes I_1 from (3,2) to (4,2)!
    const r1 = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(r1.accepted).toBe(true);
    expect(r1.nextState.entities.get('c1')?.position).toEqual({ x: 4, y: 2 });

    // 2: Player is at s-shared(4,2), walks LEFT -> (3,2) -> (2,2) -> (1,2) -> (0,2) -> exits LEFT through I_1 (now at (4,2)) -> lands at root(3,2)!
    const r2 = step(deepFreeze(r1.nextState), { type: 'move', direction: 'LEFT' });
    const r3 = step(deepFreeze(r2.nextState), { type: 'move', direction: 'LEFT' });
    const r4 = step(deepFreeze(r3.nextState), { type: 'move', direction: 'LEFT' });
    const r5 = step(deepFreeze(r4.nextState), { type: 'move', direction: 'LEFT' });
    const r6 = step(deepFreeze(r5.nextState), { type: 'move', direction: 'LEFT' });
    expect(r6.accepted).toBe(true);
    expect(r6.nextState.entities.get('player-1')?.spaceId).toBe('root');
    expect(r6.nextState.entities.get('player-1')?.position).toEqual({ x: 3, y: 2 });
    const exitEvent = r6.events.find((e) => e.type === 'exited_box');
    expect(exitEvent).toMatchObject({
      type: 'exited_box',
      containerInstanceId: 'I_1',
      toPos: { x: 3, y: 2 },
    });
  });

  it('EC-20: pushed box C exits shared space via its own stack [I_2] while Player keeps [I_1]', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 8, 5, {
          goals: [makeGoal('g-1', 6, 3, 'box')],
        }),
        makeSpace('s-shared', 5, 5),
      ],
      entities: [
        makeContainerBox('c1', 'I_1', 'root', 1, 1, 's-shared', allOpenings()),
        makeContainerBox('c2', 'I_2', 'root', 5, 3, 's-shared', allOpenings()),
        makePlayer('s-shared', 3, 2, { initialContainmentStack: ['I_1'] }),
        makeSolidBox('box-c', 's-shared', 4, 2, ['I_2']),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.nextState.entities.get('box-c')?.spaceId).toBe('root');
    expect(res.nextState.entities.get('box-c')?.position).toEqual({ x: 6, y: 3 });
    expect(res.nextState.entities.get('box-c')?.containmentStack).toEqual([]);
    expect(res.nextState.entities.get('player-1')?.spaceId).toBe('s-shared');
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 4, y: 2 });
    expect(res.nextState.entities.get('player-1')?.containmentStack).toEqual(['I_1']);
    expect(res.events.slice(0, 2).map((e) => e.type)).toEqual(['exited_box', 'entity_moved']);
    expect(res.events[0]).toMatchObject({
      type: 'exited_box',
      entityId: 'box-c',
      containerInstanceId: 'I_2',
    });
  });

  it('EC-21 (§11b): emits warning SHARED_SPACE_SPAWN_WITHOUT_STACK in validation and rejects exit with AMBIGUOUS_EXIT_STACK', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 7, 5, { goals: [makeGoal('g-1', 6, 4, 'player')] }),
        makeSpace('s-shared', 3, 3),
      ],
      entities: [
        makeContainerBox('c1', 'I_1', 'root', 1, 1, 's-shared', allOpenings()),
        makeContainerBox('c2', 'I_2', 'root', 4, 1, 's-shared', allOpenings()),
        // Player spawns inside s-shared WITHOUT initialContainmentStack
        makePlayer('s-shared', 2, 1),
      ],
    });

    const val = validateLevel(level);
    expect(val.valid).toBe(true);
    expect(val.warnings.some((w) => w.code === 'SHARED_SPACE_SPAWN_WITHOUT_STACK')).toBe(true);

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const res = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(false);
    expect(res.rejectedReason).toBe('AMBIGUOUS_EXIT_STACK');
    expect(res.nextState).toBe(s0);
    expect(res.events[0]).toMatchObject({
      type: 'action_rejected',
      reason: 'AMBIGUOUS_EXIT_STACK',
    });
  });
});
