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

describe('recursive-entry-exit.spec.ts — GR-03, GR-04, §11a (EC-06..EC-11, EC-13..EC-17, EC-22)', () => {
  it('EC-06: push-before-enter priority displaces container B when space behind B is free', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 6, 3, { goals: [makeGoal('g-1', 5, 2, 'player')] }),
        makeSpace('s-b', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }),
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.nextState.entities.get('player-1')?.spaceId).toBe('root');
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 2, y: 1 });
    expect(res.nextState.entities.get('player-1')?.containmentStack).toEqual([]);
    expect(res.nextState.entities.get('box-b')?.position).toEqual({ x: 3, y: 1 });
    expect(res.events.every((e) => e.type === 'entity_moved')).toBe(true);
  });

  it('EC-07: enters blocked container B on central cell of entrySide and pushes I_B to stack', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          walls: [{ x: 3, y: 1 }],
          goals: [makeGoal('g-1', 0, 2, 'player')],
        }),
        makeSpace('s-b', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['LEFT'] }),
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    const p = res.nextState.entities.get('player-1');
    expect(p?.spaceId).toBe('s-b');
    expect(p?.position).toEqual({ x: 0, y: 2 });
    expect(p?.containmentStack).toEqual(['I_B']);
    expect(res.events).toHaveLength(1);
    expect(res.events[0]?.type).toBe('entered_box');
  });

  it('EC-07/GE-03: verifies entered_box payload fields when entering blocked container B', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          walls: [{ x: 3, y: 1 }],
          goals: [makeGoal('g-1', 4, 2, 'player')],
        }),
        makeSpace('s-b', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['LEFT'] }),
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.events).toEqual([
      {
        type: 'entered_box',
        eventIndex: 0,
        stepDepth: 0,
        entityId: 'player-1',
        entityKind: 'player',
        fromSpaceId: 'root',
        fromPos: { x: 1, y: 1 },
        toSpaceId: 's-b',
        toPos: { x: 0, y: 2 },
        containerEntityId: 'box-b',
        containerInstanceId: 'I_B',
        entrySide: 'LEFT',
        direction: 'RIGHT',
        newContainmentDepth: 1,
        cause: 'direct',
      },
    ]);
  });

  it('EC-08: pushes inner box occupying central entry cell atomically when entering', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          walls: [{ x: 3, y: 1 }],
          goals: [makeGoal('g-1', 1, 2, 'box'), makeGoal('g-p', 4, 2, 'player')],
        }),
        makeSpace('s-b', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['LEFT'] }),
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
        makeSolidBox('inner-c', 's-b', 0, 2, ['I_B']),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.nextState.entities.get('inner-c')?.position).toEqual({ x: 1, y: 2 });
    expect(res.nextState.entities.get('player-1')?.spaceId).toBe('s-b');
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 0, y: 2 });
    expect(res.events.map((e) => e.type)).toEqual(['entity_moved', 'entered_box']);
  });

  it('EC-09: cancels atomically when inner box at central entry cell is blocked by a Wall', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          walls: [{ x: 3, y: 1 }],
          goals: [makeGoal('g-1', 4, 2, 'player')],
        }),
        makeSpace('s-b', 5, 5, {
          walls: makePerimeterWalls(5, 5, {
            openSides: ['LEFT'],
            extraWalls: [{ x: 1, y: 2 }],
          }),
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
        makeSolidBox('inner-c', 's-b', 0, 2, ['I_B']),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const res = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(false);
    expect(res.rejectedReason).toBe('BLOCKED_BY_WALL');
    expect(res.nextState).toBe(s0);
  });

  it('EC-10: rejects entry when container lacks opening on entrySide (OPENING_MISSING)', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          walls: [{ x: 3, y: 1 }],
          goals: [makeGoal('g-1', 4, 2, 'player')],
        }),
        makeSpace('s-b', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['RIGHT'] }),
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const res = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(false);
    expect(res.rejectedReason).toBe('OPENING_MISSING');
    expect(res.nextState).toBe(s0);
  });

  it('EC-11: pushes solid box S into blocked container B (S receives [I_B], Player advances)', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 6, 3, {
          walls: [{ x: 4, y: 1 }],
          goals: [makeGoal('g-1', 5, 2, 'player')],
        }),
        makeSpace('s-b', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openSides: ['UP', 'DOWN', 'LEFT', 'RIGHT'] }),
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeSolidBox('box-s', 'root', 2, 1),
        makeContainerBox('box-b', 'I_B', 'root', 3, 1, 's-b'),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.nextState.entities.get('box-s')?.spaceId).toBe('s-b');
    expect(res.nextState.entities.get('box-s')?.position).toEqual({ x: 0, y: 1 });
    expect(res.nextState.entities.get('box-s')?.containmentStack).toEqual(['I_B']);
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 2, y: 1 });
    expect(res.events).toHaveLength(2);
    expect(res.events[0]).toMatchObject({ type: 'entered_box', entityId: 'box-s', cause: 'pushed' });
    expect(res.events[1]).toMatchObject({ type: 'entity_moved', entityId: 'player-1', cause: 'direct' });
  });

  it('EC-13: exits container B from central RIGHT edge to (B.x + 1, B.y) and pops I_B', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, { goals: [makeGoal('g-1', 3, 1, 'player')] }),
        makeSpace('s-b', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['RIGHT'] }),
        }),
      ],
      entities: [
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
        makePlayer('s-b', 4, 2, { initialContainmentStack: ['I_B'] }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.nextState.entities.get('player-1')?.spaceId).toBe('root');
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 3, y: 1 });
    expect(res.nextState.entities.get('player-1')?.containmentStack).toEqual([]);
    expect(res.events[0]).toMatchObject({
      type: 'exited_box',
      exitSide: 'RIGHT',
      newContainmentDepth: 0,
      containerInstanceId: 'I_B',
    });
  });

  it('EC-14 (v2.0.0 Option A): exits container B from non-central open border cell (4, 0) in 5x5 space', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, { goals: [makeGoal('g-1', 4, 2, 'player')] }),
        makeSpace('s-b', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openCells: [{ x: 4, y: 0 }] }),
        }),
      ],
      entities: [
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
        makePlayer('s-b', 4, 0, { initialContainmentStack: ['I_B'] }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.nextState.entities.get('player-1')?.spaceId).toBe('root');
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 3, y: 1 });
    expect(res.events[0]).toMatchObject({ type: 'exited_box', exitSide: 'RIGHT' });
  });

  it('EC-15 (v2.0.0 Option A): rejects exit toward walled border cell with BLOCKED_BY_WALL', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, { goals: [makeGoal('g-1', 4, 2, 'player')] }),
        makeSpace('s-b', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }),
        }),
      ],
      entities: [
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
        makePlayer('s-b', 1, 1, { initialContainmentStack: ['I_B'] }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const res = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(false);
    expect(res.rejectedReason).toBe('BLOCKED_BY_WALL');
    expect(res.nextState).toBe(s0);
  });

  it('EC-16: rejects exit when outer cell (B.x + 1, B.y) is a Wall (BLOCKED_BY_WALL)', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          walls: [{ x: 3, y: 1 }],
          goals: [makeGoal('g-1', 4, 2, 'player')],
        }),
        makeSpace('s-b', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['RIGHT'] }),
        }),
      ],
      entities: [
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
        makePlayer('s-b', 4, 2, { initialContainmentStack: ['I_B'] }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const res = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(false);
    expect(res.rejectedReason).toBe('BLOCKED_BY_WALL');
    expect(res.nextState).toBe(s0);
  });

  it('EC-17 (§11a): pushes outer box C atomically on exit (subcase A), and cancels atomically if C is blocked (subcase B)', () => {
    const levelA = makeLevel({
      spaces: [
        makeSpace('root', 6, 3, {
          goals: [makeGoal('g-1', 4, 1, 'box'), makeGoal('g-p', 3, 1, 'player')],
        }),
        makeSpace('s-b', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }),
        }),
      ],
      entities: [
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
        makeSolidBox('box-c', 'root', 3, 1),
        makePlayer('s-b', 2, 1, { initialContainmentStack: ['I_B'] }),
      ],
    });

    const initA = createInitialState(levelA, { mode: 'normal' });
    expect(initA.ok).toBe(true);
    if (!initA.ok) return;

    const resA = step(deepFreeze(initA.state), { type: 'move', direction: 'RIGHT' });
    expect(resA.accepted).toBe(true);
    expect(resA.nextState.entities.get('box-c')?.position).toEqual({ x: 4, y: 1 });
    expect(resA.nextState.entities.get('player-1')?.spaceId).toBe('root');
    expect(resA.nextState.entities.get('player-1')?.position).toEqual({ x: 3, y: 1 });
    expect(resA.nextState.entities.get('player-1')?.containmentStack).toEqual([]);
    expect(resA.events.slice(0, 2).map((e) => e.type)).toEqual(['entity_moved', 'exited_box']);

    const levelB = makeLevel({
      spaces: [
        makeSpace('root', 6, 3, {
          walls: [{ x: 4, y: 1 }],
          goals: [makeGoal('g-1', 5, 2, 'box'), makeGoal('g-p', 5, 1, 'player')],
        }),
        makeSpace('s-b', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }),
        }),
      ],
      entities: [
        makeContainerBox('box-b', 'I_B', 'root', 2, 1, 's-b'),
        makeSolidBox('box-c', 'root', 3, 1),
        makePlayer('s-b', 2, 1, { initialContainmentStack: ['I_B'] }),
      ],
    });

    const initB = createInitialState(levelB, { mode: 'normal' });
    expect(initB.ok).toBe(true);
    if (!initB.ok) return;

    const sB0 = deepFreeze(initB.state);
    const resB = step(sB0, { type: 'move', direction: 'RIGHT' });
    expect(resB.accepted).toBe(false);
    expect(resB.rejectedReason).toBe('BLOCKED_BY_WALL');
    expect(resB.nextState).toBe(sB0);
  });

  it('EC-22: chained nested exit B -> A -> root emits 2 sequential exited_box events in inner-to-outer order', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, { goals: [makeGoal('g-1', 2, 1, 'player')] }),
        makeSpace('s-a', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['RIGHT'] }),
        }),
        makeSpace('s-b', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }),
        }),
      ],
      entities: [
        makeContainerBox('box-a', 'I_A', 'root', 1, 1, 's-a'),
        makeContainerBox('box-b', 'I_B', 's-a', 4, 2, 's-b', {
          initialContainmentStack: ['I_A'],
        }),
        makePlayer('s-b', 2, 1, { initialContainmentStack: ['I_A', 'I_B'] }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.nextState.entities.get('player-1')?.spaceId).toBe('root');
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 2, y: 1 });
    expect(res.nextState.entities.get('player-1')?.containmentStack).toEqual([]);

    const exits = res.events.filter((e) => e.type === 'exited_box');
    expect(exits).toHaveLength(2);
    expect(exits[0]).toMatchObject({
      type: 'exited_box',
      fromSpaceId: 's-b',
      toSpaceId: 's-a',
      containerInstanceId: 'I_B',
      newContainmentDepth: 1,
    });
    expect(exits[1]).toMatchObject({
      type: 'exited_box',
      fromSpaceId: 's-a',
      toSpaceId: 'root',
      containerInstanceId: 'I_A',
      newContainmentDepth: 0,
    });
  });
});
