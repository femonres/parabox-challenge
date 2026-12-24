import { describe, expect, it } from 'vitest';
import { createInitialState, step, validateLevel } from '@parabox/game-engine';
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

describe('shared-spaces.spec.ts — GR-04, GR-05, §11b (EC-18..EC-21)', () => {
  it('EC-18: changes inside shared space reflect across I_1 and I_2 and player exits via LIFO I_1', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 7, 5, {
          walls: [{ x: 3, y: 1 }, { x: 5, y: 3 }],
          goals: [makeGoal('g-1', 6, 4, 'player')],
        }),
        makeSpace('s-shared', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['UP', 'DOWN', 'LEFT', 'RIGHT'] }),
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('c1', 'I_1', 'root', 2, 1, 's-shared'),
        makeContainerBox('c2', 'I_2', 'root', 4, 3, 's-shared'),
        makeSolidBox('shared-box', 's-shared', 1, 2, ['I_1']),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const r1 = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(r1.accepted).toBe(true);
    expect(r1.nextState.entities.get('player-1')?.spaceId).toBe('s-shared');
    expect(r1.nextState.entities.get('player-1')?.containmentStack).toEqual(['I_1']);

    const r2 = step(deepFreeze(r1.nextState), { type: 'move', direction: 'RIGHT' });
    expect(r2.accepted).toBe(true);
    expect(r2.nextState.entities.get('shared-box')?.position).toEqual({ x: 2, y: 2 });
    expect(r2.nextState.entities.get('c1')?.targetSpaceId).toBe('s-shared');
    expect(r2.nextState.entities.get('c2')?.targetSpaceId).toBe('s-shared');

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
    const level = makeLevel({
      spaces: [
        makeSpace('root', 7, 5, {
          goals: [makeGoal('g-1', 2, 2, 'player')],
        }),
        makeSpace('s-shared', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['LEFT', 'RIGHT'] }),
        }),
      ],
      entities: [
        makeContainerBox('c1', 'I_1', 'root', 3, 2, 's-shared'),
        makeContainerBox('c2', 'I_2', 'root', 2, 2, 's-shared'),
        makePlayer('s-shared', 3, 2, { initialContainmentStack: ['I_1'] }),
        makeSolidBox('b-push', 's-shared', 4, 2, ['I_2']),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const r1 = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(r1.accepted).toBe(true);
    expect(r1.nextState.entities.get('c1')?.position).toEqual({ x: 4, y: 2 });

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
          goals: [makeGoal('g-1', 6, 3, 'box'), makeGoal('g-p', 7, 4, 'player')],
        }),
        makeSpace('s-shared', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['UP', 'DOWN', 'LEFT', 'RIGHT'] }),
        }),
      ],
      entities: [
        makeContainerBox('c1', 'I_1', 'root', 1, 1, 's-shared'),
        makeContainerBox('c2', 'I_2', 'root', 5, 3, 's-shared'),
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
        makeSpace('s-shared', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openSides: ['UP', 'DOWN', 'LEFT', 'RIGHT'] }),
        }),
      ],
      entities: [
        makeContainerBox('c1', 'I_1', 'root', 1, 1, 's-shared'),
        makeContainerBox('c2', 'I_2', 'root', 4, 1, 's-shared'),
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
