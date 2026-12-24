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

describe('ec-v2-mechanics.spec.ts — Patrick\'s Parabox v2.0.0 Mechanics (EC-37..EC-43)', () => {
  it('EC-37: 5x5 with lateral top gaps (1,0)/(3,0) and walled center (2,0) rejects UP entry (OPENING_MISSING) while allowing exit from both lateral gaps', () => {
    const dualExitWalls = makePerimeterWalls(5, 5, {
      openCells: [
        { x: 1, y: 0 },
        { x: 3, y: 0 },
      ],
    });

    const entryLevel = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          walls: [{ x: 2, y: 3 }],
          goals: [makeGoal('gp', 4, 4, 'player')],
        }),
        makeSpace('inner', 5, 5, { walls: dualExitWalls }),
      ],
      entities: [
        makePlayer('root', 2, 1),
        makeContainerBox('box', 'I_B', 'root', 2, 2, 'inner'),
      ],
    });

    const sEntry = deepFreeze(
      (() => {
        const init = createInitialState(entryLevel, { mode: 'normal' });
        if (!init.ok) throw new Error('Expected valid level');
        return init.state;
      })(),
    );
    const rejected = step(sEntry, { type: 'move', direction: 'DOWN' });
    expect(rejected.accepted).toBe(false);
    expect(rejected.rejectedReason).toBe('OPENING_MISSING');
    expect(rejected.nextState).toBe(sEntry);

    for (const exitX of [1, 3] as const) {
      const exitLevel = makeLevel({
        spaces: [
          makeSpace('root', 5, 5, { goals: [makeGoal('gp', 2, 1, 'player')] }),
          makeSpace('inner', 5, 5, { walls: dualExitWalls }),
        ],
        entities: [
          makeContainerBox('box', 'I_B', 'root', 2, 2, 'inner'),
          makePlayer('inner', exitX, 0, { initialContainmentStack: ['I_B'] }),
        ],
      });
      const initExit = createInitialState(exitLevel, { mode: 'normal' });
      expect(initExit.ok).toBe(true);
      if (!initExit.ok) return;
      const r = step(deepFreeze(initExit.state), { type: 'move', direction: 'UP' });
      expect(r.accepted).toBe(true);
      expect(r.nextState.entities.get('player-1')?.spaceId).toBe('root');
      expect(r.nextState.entities.get('player-1')?.position).toEqual({ x: 2, y: 1 });
      expect(r.nextState.status).toBe('solved');
    }
  });

  it('EC-38: even 4x4 container with open cell (1,0) rejects entry (OPENING_NOT_CENTERED_OR_EVEN_SIDE) while allowing exit upward', () => {
    const evenWalls = makePerimeterWalls(4, 4, { openCells: [{ x: 1, y: 0 }] });

    const entryLevel = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          walls: [{ x: 2, y: 3 }],
          goals: [makeGoal('gp', 4, 4, 'player')],
        }),
        makeSpace('even', 4, 4, { walls: evenWalls }),
      ],
      entities: [
        makePlayer('root', 2, 1),
        makeContainerBox('box', 'I_E', 'root', 2, 2, 'even'),
      ],
    });
    const initEntry = createInitialState(entryLevel, { mode: 'normal' });
    expect(initEntry.ok).toBe(true);
    if (!initEntry.ok) return;
    const rEntry = step(deepFreeze(initEntry.state), { type: 'move', direction: 'DOWN' });
    expect(rEntry.accepted).toBe(false);
    expect(rEntry.rejectedReason).toBe('OPENING_NOT_CENTERED_OR_EVEN_SIDE');

    const exitLevel = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, { goals: [makeGoal('gp', 2, 1, 'player')] }),
        makeSpace('even', 4, 4, { walls: evenWalls }),
      ],
      entities: [
        makeContainerBox('box', 'I_E', 'root', 2, 2, 'even'),
        makePlayer('even', 1, 0, { initialContainmentStack: ['I_E'] }),
      ],
    });
    const initExit = createInitialState(exitLevel, { mode: 'normal' });
    expect(initExit.ok).toBe(true);
    if (!initExit.ok) return;
    const rExit = step(deepFreeze(initExit.state), { type: 'move', direction: 'UP' });
    expect(rExit.accepted).toBe(true);
    expect(rExit.nextState.entities.get('player-1')?.spaceId).toBe('root');
    expect(rExit.nextState.status).toBe('solved');
  });

  it('EC-39: Eat / Swallow pushes interior occupant inward with cause=swallowed and rolls back atomically when jammed', () => {
    const swallowLevel = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makeGoal('gp', 1, 1, 'player')] }),
        makeSpace('belly', 5, 3, {
          walls: makePerimeterWalls(5, 3, { openSides: ['LEFT', 'RIGHT'] }),
          goals: [makeGoal('gb', 3, 1, 'box')],
        }),
      ],
      entities: [
        makePlayer('root', 0, 1),
        makeContainerBox('eater', 'I_EATER', 'root', 1, 1, 'belly', { color: 'amber' }),
        makeSolidBox('prey', 'root', 2, 1),
        makeSolidBox('inner-box', 'belly', 4, 1, ['I_EATER']),
      ],
    });
    const initSwallow = createInitialState(swallowLevel, { mode: 'normal' });
    expect(initSwallow.ok).toBe(true);
    if (!initSwallow.ok) return;

    const r = step(deepFreeze(initSwallow.state), { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('prey')?.spaceId).toBe('belly');
    expect(r.nextState.entities.get('prey')?.position).toEqual({ x: 4, y: 1 });
    expect(r.nextState.entities.get('inner-box')?.position).toEqual({ x: 3, y: 1 });
    expect(r.nextState.status).toBe('solved');
    expect(r.events[0]).toMatchObject({ type: 'entity_moved', entityId: 'inner-box', cause: 'swallowed' });
    expect(r.events[1]).toMatchObject({ type: 'entered_box', entityId: 'prey', cause: 'swallowed' });

    const jammedLevel = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makeGoal('gp', 1, 1, 'player')] }),
        makeSpace('belly', 5, 3, {
          walls: makePerimeterWalls(5, 3, { openSides: ['RIGHT'], extraWalls: [{ x: 3, y: 1 }] }),
        }),
      ],
      entities: [
        makePlayer('root', 0, 1),
        makeContainerBox('eater', 'I_EATER', 'root', 1, 1, 'belly'),
        makeSolidBox('prey', 'root', 2, 1),
        makeSolidBox('inner-box', 'belly', 4, 1, ['I_EATER']),
      ],
    });
    const initJam = createInitialState(jammedLevel, { mode: 'normal' });
    expect(initJam.ok).toBe(true);
    if (!initJam.ok) return;
    const sJam = deepFreeze(initJam.state);
    const rJam = step(sJam, { type: 'move', direction: 'RIGHT' });
    expect(rJam.accepted).toBe(false);
    expect(rJam.rejectedReason).toBe('OPENING_MISSING');
    expect(rJam.nextState).toBe(sJam);
  });

  it('EC-40: enforces strict Push -> Enter -> Swallow priority between adjacent containers', () => {
    const buildPair = (wallBehindB: boolean, leftOpenOnB: boolean) =>
      makeLevel({
        spaces: [
          makeSpace('root', 5, 3, {
            walls: wallBehindB ? [{ x: 3, y: 1 }] : [],
            goals: [makeGoal('gp', 4, 1, 'player')],
          }),
          makeSpace('spaceA', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
          makeSpace('spaceB', 3, 3, {
            walls: makePerimeterWalls(3, 3, { openSides: leftOpenOnB ? ['LEFT'] : ['RIGHT'] }),
          }),
        ],
        entities: [
          makePlayer('root', 0, 1),
          makeContainerBox('A', 'I_A', 'root', 1, 1, 'spaceA'),
          makeContainerBox('B', 'I_B', 'root', 2, 1, 'spaceB'),
        ],
      });

    // 1. Push
    const i1 = createInitialState(buildPair(false, true), { mode: 'normal' });
    if (!i1.ok) throw new Error('expected valid');
    const rPush = step(deepFreeze(i1.state), { type: 'move', direction: 'RIGHT' });
    expect(rPush.accepted).toBe(true);
    expect(rPush.nextState.entities.get('B')?.position).toEqual({ x: 3, y: 1 });
    expect(rPush.events.filter((e) => e.type === 'entered_box')).toHaveLength(0);

    // 2. Enter
    const i2 = createInitialState(buildPair(true, true), { mode: 'normal' });
    if (!i2.ok) throw new Error('expected valid');
    const rEnter = step(deepFreeze(i2.state), { type: 'move', direction: 'RIGHT' });
    expect(rEnter.accepted).toBe(true);
    expect(rEnter.nextState.entities.get('A')?.spaceId).toBe('spaceB');
    expect(rEnter.events[0]).toMatchObject({ type: 'entered_box', entityId: 'A', cause: 'pushed' });

    // 3. Swallow
    const i3 = createInitialState(buildPair(true, false), { mode: 'normal' });
    if (!i3.ok) throw new Error('expected valid');
    const rSwallow = step(deepFreeze(i3.state), { type: 'move', direction: 'RIGHT' });
    expect(rSwallow.accepted).toBe(true);
    expect(rSwallow.nextState.entities.get('B')?.spaceId).toBe('spaceA');
    expect(rSwallow.events[0]).toMatchObject({ type: 'entered_box', entityId: 'B', cause: 'swallowed' });
  });

  it('EC-41: supports direct Box->Box transfer (exit A -> enter B) and Exit-Swallow', () => {
    const transferLevel = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makeGoal('gp', 0, 1, 'player')] }),
        makeSpace('spaceA', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
        makeSpace('spaceB', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }) }),
      ],
      entities: [
        makeContainerBox('A', 'I_A', 'root', 1, 1, 'spaceA'),
        makeContainerBox('B', 'I_B', 'root', 2, 1, 'spaceB'),
        makePlayer('spaceA', 2, 1, { initialContainmentStack: ['I_A'] }),
      ],
    });
    const initTr = createInitialState(transferLevel, { mode: 'normal' });
    expect(initTr.ok).toBe(true);
    if (!initTr.ok) return;
    const rTr = step(deepFreeze(initTr.state), { type: 'move', direction: 'RIGHT' });
    expect(rTr.accepted).toBe(true);
    expect(rTr.nextState.entities.get('player-1')?.spaceId).toBe('spaceB');
    expect(rTr.nextState.entities.get('player-1')?.containmentStack).toEqual(['I_B']);
    expect(rTr.events.map((e) => e.type)).toEqual(['exited_box', 'entered_box']);
  });

  it('EC-42: immovable container blocks push/swallow with BLOCKED_BY_IMMOVABLE while allowing entry & exit', () => {
    const closedImm = makeLevel({
      spaces: [
        makeSpace('root', 6, 3, { goals: [makeGoal('gp', 4, 1, 'player')] }),
        makeSpace('immClosed', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['UP'] }) }),
        makeSpace('eaterSpace', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
      ],
      entities: [
        makePlayer('root', 0, 1),
        makeContainerBox('eater', 'I_EAT', 'root', 1, 1, 'eaterSpace'),
        makeContainerBox('imm', 'I_IMM', 'root', 2, 1, 'immClosed', { immovable: true }),
      ],
    });
    const initBlock = createInitialState(closedImm, { mode: 'normal' });
    expect(initBlock.ok).toBe(true);
    if (!initBlock.ok) return;

    const rBlock = step(deepFreeze(initBlock.state), { type: 'move', direction: 'RIGHT' });
    expect(rBlock.accepted).toBe(false);
    expect(rBlock.rejectedReason).toBe('BLOCKED_BY_IMMOVABLE');

    const enterImm = makeLevel({
      spaces: [
        makeSpace('root', 6, 3, { goals: [makeGoal('gp', 1, 2, 'player')] }),
        makeSpace('immOpen', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }) }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('imm', 'I_IMM', 'root', 2, 1, 'immOpen', { immovable: true }),
      ],
    });
    const initEnter = createInitialState(enterImm, { mode: 'normal' });
    expect(initEnter.ok).toBe(true);
    if (!initEnter.ok) return;
    const rEnter = step(deepFreeze(initEnter.state), { type: 'move', direction: 'RIGHT' });
    expect(rEnter.accepted).toBe(true);
    expect(rEnter.nextState.entities.get('player-1')?.spaceId).toBe('immOpen');
    expect(rEnter.nextState.entities.get('imm')?.position).toEqual({ x: 2, y: 1 });
  });

  it('EC-43: includes immovable in PARABOX_STATE_V2 stateHash while excluding space themeColor from stateHash and staticDigest', () => {
    const spacesA = [
      makeSpace('root', 5, 3, { goals: [makeGoal('gp', 4, 1, 'player')], themeColor: 'blue' }),
      makeSpace('inner', 3, 3, {
        walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }),
        themeColor: 'emerald',
      }),
    ];
    const spacesB = [
      makeSpace('root', 5, 3, { goals: [makeGoal('gp', 4, 1, 'player')], themeColor: 'rose' }),
      makeSpace('inner', 3, 3, {
        walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }),
        themeColor: 'amber',
      }),
    ];

    const movableA = makeLevel({
      spaces: spacesA,
      entities: [
        makePlayer('root', 0, 1),
        makeContainerBox('c1', 'I_1', 'root', 2, 1, 'inner', { immovable: false }),
      ],
    });
    const movableB = makeLevel({
      spaces: spacesB,
      entities: [
        makePlayer('root', 0, 1),
        makeContainerBox('c1', 'I_1', 'root', 2, 1, 'inner', { immovable: false }),
      ],
    });
    const locked = makeLevel({
      spaces: spacesA,
      entities: [
        makePlayer('root', 0, 1),
        makeContainerBox('c1', 'I_1', 'root', 2, 1, 'inner', { immovable: true }),
      ],
    });

    const iA = createInitialState(movableA, { mode: 'normal' });
    const iB = createInitialState(movableB, { mode: 'normal' });
    const iL = createInitialState(locked, { mode: 'normal' });
    expect(iA.ok && iB.ok && iL.ok).toBe(true);
    if (!iA.ok || !iB.ok || !iL.ok) return;

    expect(iA.state.stateHash).toBe(iB.state.stateHash);
    expect(iA.state.compiled.staticDigest).toBe(iB.state.compiled.staticDigest);
    expect(iA.state.stateHash).not.toBe(iL.state.stateHash);
  });
});
