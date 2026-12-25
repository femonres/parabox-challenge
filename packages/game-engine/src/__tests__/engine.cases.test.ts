import {
  EngineEventSchema,
  MiniBoardUpdateSchema,
  MiniBoardViewSchema,
  ReplayVerificationResultSchema,
} from '@parabox/shared';
import { describe, expect, it } from 'vitest';
import {
  buildReplayFromInputs,
  canEnterSpaceFromSide,
  computeBoardHash,
  computeStateHash,
  createInitialState,
  diffMiniBoardView,
  extractMiniBoardView,
  formatEpsSpaceId,
  formatInfSpaceId,
  getActiveParentContext,
  getBorderCellsForSide,
  getChannelStates,
  getEffectiveSpace,
  getOpenBorderCells,
  getVirtualAnchorEntity,
  inspectSpaceOpenings,
  inspectSpaceSideOpening,
  isGateOpenAt,
  isVirtualSpaceId,
  parseVirtualSpaceId,
  step,
  transformDirection,
  validateLevel,
  verifyReplay,
  type EngineState,
} from '../index.js';
import {
  deepFreeze,
  makeBoxGoal,
  makeColoredGoal,
  makeLevel,
  makePerimeterWalls,
  makePlayerGoal,
  makeSpace,
} from './fixtures.js';

function mustInit(
  level: Parameters<typeof createInitialState>[0],
  config: Parameters<typeof createInitialState>[1] = { mode: 'normal' },
): EngineState {
  const res = createInitialState(deepFreeze(structuredClone(level)), config);
  if (!res.ok) {
    throw new Error(`Expected valid level, got: ${JSON.stringify(res.errors)}`);
  }
  return res.state;
}

function assertEventsValid(events: readonly unknown[]): void {
  for (const ev of events) {
    expect(() => EngineEventSchema.parse(ev)).not.toThrow();
  }
}

describe('v2.0.0 perimeter geometry helpers', () => {
  it('computes border cells, open border cells, central entry checks, and exitOnly metadata', () => {
    expect(getBorderCellsForSide(3, 3, 'UP')).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]);
    expect(getBorderCellsForSide(3, 3, 'RIGHT')).toEqual([
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ]);
    expect(getBorderCellsForSide(0, 3, 'UP')).toEqual([]);

    // 5x5 with UP gaps at (1,0) and (3,0), central wall at (2,0); LEFT central gap at (0,2)
    const space5 = {
      width: 5,
      height: 5,
      walls: makePerimeterWalls(5, 5, {
        openCells: [
          { x: 1, y: 0 },
          { x: 3, y: 0 },
          { x: 0, y: 2 },
        ],
      }),
    };
    expect(getOpenBorderCells(space5, 'UP')).toEqual([
      { x: 1, y: 0 },
      { x: 3, y: 0 },
    ]);
    expect(canEnterSpaceFromSide(space5, 'UP')).toBe(false);
    expect(canEnterSpaceFromSide(space5, 'LEFT')).toBe(true);
    expect(inspectSpaceSideOpening(space5, 'UP')).toEqual({
      side: 'UP',
      openCells: [
        { x: 1, y: 0 },
        { x: 3, y: 0 },
      ],
      centralCell: { x: 2, y: 0 },
      canEnter: false,
      canExit: true,
      exitOnly: true,
    });

    const all = inspectSpaceOpenings(space5);
    expect(all.LEFT.canEnter).toBe(true);
    expect(all.LEFT.exitOnly).toBe(false);
    expect(all.RIGHT.canExit).toBe(false);
    expect(all.RIGHT.canEnter).toBe(false);

    // Even 4x4 with gap at (1,0) -> exitOnly
    const space4 = {
      width: 4,
      height: 4,
      walls: makePerimeterWalls(4, 4, { openCells: [{ x: 1, y: 0 }] }),
    };
    expect(inspectSpaceSideOpening(space4, 'UP')).toEqual({
      side: 'UP',
      openCells: [{ x: 1, y: 0 }],
      centralCell: null,
      canEnter: false,
      canExit: true,
      exitOnly: true,
    });
  });
});

describe('Engine edge-case catalog EC-01..EC-43 (v2.0.0)', () => {
  it('EC-01: basic valid movement into empty cell increments moveCount by 1', () => {
    const level = makeLevel(
      'ec-01',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.countsAsValidMove).toBe(true);
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 2, y: 1 });
    expect(r.nextState.moveCount).toBe(1);
    expect(r.events[0]).toMatchObject({ type: 'entity_moved', cause: 'direct', stepDepth: 0 });
    assertEventsValid(r.events);
  });

  it('EC-02: movement against wall is rejected without altering state or moveCount', () => {
    const level = makeLevel(
      'ec-02',
      [makeSpace('root', 5, 3, { walls: [{ x: 2, y: 1 }], goals: [makePlayerGoal('g1', 4, 1)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(false);
    expect(r.countsAsValidMove).toBe(false);
    expect(r.rejectedReason).toBe('BLOCKED_BY_WALL');
    expect(r.nextState).toBe(s0);
    expect(r.events[0]).toMatchObject({ type: 'action_rejected', reason: 'BLOCKED_BY_WALL' });
    assertEventsValid(r.events);
  });

  it('EC-03: pushing a chain of 3 boxes counts as exactly 1 move', () => {
    const level = makeLevel(
      'ec-03',
      [makeSpace('root', 7, 3, { goals: [makeBoxGoal('g1', 6, 1), makePlayerGoal('gp', 0, 1)] })],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        { entityId: 'b1', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 1 } },
        { entityId: 'b2', kind: 'solid_box', spaceId: 'root', position: { x: 3, y: 1 } },
        { entityId: 'b3', kind: 'solid_box', spaceId: 'root', position: { x: 4, y: 1 } },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.moveCount).toBe(1);
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 2, y: 1 });
    expect(r.nextState.entities.get('b3')!.position).toEqual({ x: 5, y: 1 });
    const moveEvents = r.events.filter((e) => e.type === 'entity_moved');
    expect(moveEvents).toHaveLength(4);
    expect(moveEvents.map((e) => e.stepDepth).sort()).toEqual([0, 1, 2, 3]);
    assertEventsValid(r.events);
  });

  it('EC-04: no pulling when player moves away from adjacent box behind', () => {
    const level = makeLevel(
      'ec-04',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] })],
      [
        { entityId: 'b', kind: 'solid_box', spaceId: 'root', position: { x: 1, y: 1 } },
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 2, y: 1 } },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 3, y: 1 });
    expect(r.nextState.entities.get('b')!.position).toEqual({ x: 1, y: 1 });
    expect(r.events).toHaveLength(1);
    assertEventsValid(r.events);
  });

  it('EC-05: root boundary blocks exiting the universe', () => {
    const level = makeLevel(
      'ec-05',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } }],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'LEFT' });
    expect(r.accepted).toBe(false);
    expect(r.rejectedReason).toBe('BLOCKED_BY_BOUNDARY');
    assertEventsValid(r.events);
  });

  it('EC-06: push-before-enter pushes open container when space behind is free', () => {
    const level = makeLevel(
      'ec-06',
      [
        makeSpace('root', 6, 3, { goals: [makeBoxGoal('g1', 5, 1), makePlayerGoal('gp', 0, 1)] }),
        makeSpace('inner', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }) }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 2, y: 1 });
    expect(r.nextState.entities.get('boxB')!.position).toEqual({ x: 3, y: 1 });
    expect(r.events.filter((e) => e.type === 'entered_box')).toHaveLength(0);
    expect(r.events.filter((e) => e.type === 'entity_moved')).toHaveLength(2);
    assertEventsValid(r.events);
  });

  it('EC-07: blocked container with open central LEFT border cell lets player enter', () => {
    const level = makeLevel(
      'ec-07',
      [
        makeSpace('root', 4, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 0, 1)] }),
        makeSpace('inner', 5, 5, { walls: makePerimeterWalls(5, 5, { openSides: ['LEFT'] }) }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    const player = r.nextState.entities.get('p')!;
    expect(player.spaceId).toBe('inner');
    expect(player.position).toEqual({ x: 0, y: 2 });
    expect(player.containmentStack).toEqual(['I_B']);
    expect(r.events[0]).toMatchObject({
      type: 'entered_box',
      entrySide: 'LEFT',
      direction: 'RIGHT',
      containerInstanceId: 'I_B',
      newContainmentDepth: 1,
    });
    assertEventsValid(r.events);
  });

  it('EC-08: entering blocked container atomically pushes box occupying central entry cell', () => {
    const level = makeLevel(
      'ec-08',
      [
        makeSpace('root', 4, 3, { walls: [{ x: 3, y: 1 }] }),
        makeSpace('inner', 5, 3, {
          walls: makePerimeterWalls(5, 3, { openSides: ['LEFT'] }),
          goals: [makeBoxGoal('g1', 3, 1), makePlayerGoal('gp', 1, 1)],
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
        { entityId: 'c', kind: 'solid_box', spaceId: 'inner', position: { x: 0, y: 1 } },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('c')!.position).toEqual({ x: 1, y: 1 });
    expect(r.nextState.entities.get('p')!.spaceId).toBe('inner');
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 0, y: 1 });
    expect(r.events[0]).toMatchObject({ type: 'entity_moved', entityId: 'c', cause: 'pushed' });
    expect(r.events[1]).toMatchObject({ type: 'entered_box', entityId: 'p', cause: 'direct' });
    assertEventsValid(r.events);
  });

  it('EC-09: entering blocked container cancels atomically if inner central box hits a wall', () => {
    const level = makeLevel(
      'ec-09',
      [
        makeSpace('root', 4, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 0, 1)] }),
        makeSpace('inner', 5, 3, {
          walls: makePerimeterWalls(5, 3, { openSides: ['LEFT'], extraWalls: [{ x: 1, y: 1 }] }),
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
        { entityId: 'c', kind: 'solid_box', spaceId: 'inner', position: { x: 0, y: 1 } },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(false);
    expect(r.rejectedReason).toBe('BLOCKED_BY_WALL');
    expect(r.nextState).toBe(s0);
    assertEventsValid(r.events);
  });

  it('EC-10: blocked container with wall at central entry cell rejects with OPENING_MISSING', () => {
    const level = makeLevel(
      'ec-10',
      [
        makeSpace('root', 4, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 0, 1)] }),
        makeSpace('inner', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(false);
    expect(r.rejectedReason).toBe('OPENING_MISSING');
    assertEventsValid(r.events);
  });

  it('EC-11: pushing a solid box into a blocked open container moves box inside', () => {
    const level = makeLevel(
      'ec-11',
      [
        makeSpace('root', 5, 3, { walls: [{ x: 4, y: 1 }], goals: [makePlayerGoal('gp', 2, 1)] }),
        makeSpace('inner', 3, 3, { goals: [makeBoxGoal('g1', 2, 1)] }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        { entityId: 's', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 1 } },
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 3, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('s')!.spaceId).toBe('inner');
    expect(r.nextState.entities.get('s')!.position).toEqual({ x: 0, y: 1 });
    expect(r.nextState.entities.get('s')!.containmentStack).toEqual(['I_B']);
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 2, y: 1 });
    expect(r.events[0]).toMatchObject({ type: 'entered_box', entityId: 's', cause: 'pushed' });
    expect(r.events[1]).toMatchObject({ type: 'entity_moved', entityId: 'p', cause: 'direct' });
    assertEventsValid(r.events);
  });

  it('EC-12: colored container_box and recursive_box satisfy Colored Goal orthogonally', () => {
    const level = makeLevel(
      'ec-12',
      [
        makeSpace('root', 6, 4, {
          goals: [
            makeColoredGoal('gRed', 3, 1, 'red'),
            makeColoredGoal('gBlue', 3, 2, 'blue'),
            makePlayerGoal('gp', 2, 2),
          ],
        }),
        makeSpace('s1', 3, 3),
        makeSpace('s2', 3, 3),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'redC',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_RED',
          targetSpaceId: 's1',
          color: 'red',
        },
        {
          entityId: 'blueR',
          kind: 'recursive_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'I_BLUE',
          targetSpaceId: 's2',
          color: 'blue',
        },
      ],
    );
    const s0 = mustInit(level);
    const r1 = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r1.nextState.goalProgress.satisfiedRequired).toBe(1);
    expect(r1.nextState.status).toBe('playing');

    const r2 = step(r1.nextState, { type: 'move', direction: 'LEFT' });
    const r3 = step(r2.nextState, { type: 'move', direction: 'DOWN' });
    const r4 = step(r3.nextState, { type: 'move', direction: 'RIGHT' });
    expect(r4.nextState.goalProgress.satisfiedRequired).toBe(3);
    expect(r4.nextState.status).toBe('solved');
    assertEventsValid(r4.events);
  });

  it('EC-13: exiting through right border places player outside container and pops stack', () => {
    const level = makeLevel(
      'ec-13',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] }),
        makeSpace('inner', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
      ],
      [
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'inner',
          position: { x: 2, y: 1 },
          initialContainmentStack: ['I_B'],
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 3, y: 1 });
    expect(r.nextState.entities.get('p')!.containmentStack).toEqual([]);
    expect(r.events[0]).toMatchObject({ type: 'exited_box', exitSide: 'RIGHT', newContainmentDepth: 0 });
    assertEventsValid(r.events);
  });

  it('EC-14 (v2.0.0 Option A): exiting from non-central open border cell succeeds', () => {
    const level = makeLevel(
      'ec-14',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] }),
        makeSpace('inner', 5, 5),
      ],
      [
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'inner',
          position: { x: 4, y: 0 },
          initialContainmentStack: ['I_B'],
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 3, y: 1 });
    expect(r.events[0]).toMatchObject({ type: 'exited_box', exitSide: 'RIGHT' });
    assertEventsValid(r.events);
  });

  it('EC-15 (v2.0.0 Option A): exiting toward walled border cell rejects with BLOCKED_BY_WALL', () => {
    const level = makeLevel(
      'ec-15',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] }),
        makeSpace('inner', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }) }),
      ],
      [
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'inner',
          position: { x: 1, y: 1 },
          initialContainmentStack: ['I_B'],
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(false);
    expect(r.rejectedReason).toBe('BLOCKED_BY_WALL');
    assertEventsValid(r.events);
  });

  it('EC-16: exiting into a wall rejects with BLOCKED_BY_WALL', () => {
    const level = makeLevel(
      'ec-16',
      [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 0, 1)] }),
        makeSpace('inner', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
      ],
      [
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'inner',
          position: { x: 2, y: 1 },
          initialContainmentStack: ['I_B'],
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(false);
    expect(r.rejectedReason).toBe('BLOCKED_BY_WALL');
    assertEventsValid(r.events);
  });

  it('EC-17 (§11a confirmed): exiting pushes outer box atomically in exit direction', () => {
    const level = makeLevel(
      'ec-17',
      [
        makeSpace('root', 6, 3, { goals: [makeBoxGoal('g1', 4, 1), makePlayerGoal('gp', 3, 1)] }),
        makeSpace('inner', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
      ],
      [
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
        { entityId: 'outer', kind: 'solid_box', spaceId: 'root', position: { x: 3, y: 1 } },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'inner',
          position: { x: 2, y: 1 },
          initialContainmentStack: ['I_B'],
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('outer')!.position).toEqual({ x: 4, y: 1 });
    expect(r.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 3, y: 1 });
    expect(r.nextState.status).toBe('solved');
    expect(r.events[0]).toMatchObject({ type: 'entity_moved', entityId: 'outer', cause: 'pushed' });
    expect(r.events[1]).toMatchObject({ type: 'exited_box', entityId: 'p', containerInstanceId: 'I_B' });
    assertEventsValid(r.events);
  });

  it('EC-18: shared space modifies common state and exits via LIFO instance I_1', () => {
    const level = makeLevel(
      'ec-18',
      [
        makeSpace('root', 6, 5, {
          walls: [
            { x: 3, y: 1 },
            { x: 3, y: 3 },
          ],
          goals: [makeBoxGoal('g1', 5, 1), makePlayerGoal('gp', 0, 1)],
        }),
        makeSpace('shared', 3, 3),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'inst1',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 'shared',
          color: null,
        },
        {
          entityId: 'inst2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 3 },
          instanceId: 'I_2',
          targetSpaceId: 'shared',
          color: null,
        },
        {
          entityId: 'c',
          kind: 'solid_box',
          spaceId: 'shared',
          position: { x: 1, y: 1 },
          initialContainmentStack: ['I_1'],
        },
      ],
    );
    const s0 = mustInit(level);
    const r1 = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r1.nextState.entities.get('p')!.containmentStack).toEqual(['I_1']);
    const r2 = step(r1.nextState, { type: 'move', direction: 'RIGHT' });
    expect(r2.nextState.entities.get('c')!.position).toEqual({ x: 2, y: 1 });
    const r3 = step(r2.nextState, { type: 'move', direction: 'LEFT' });
    const r4 = step(r3.nextState, { type: 'move', direction: 'LEFT' });
    expect(r4.accepted).toBe(true);
    expect(r4.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(r4.nextState.entities.get('p')!.position).toEqual({ x: 1, y: 1 });
    expect(r4.events[0]).toMatchObject({ type: 'exited_box', containerInstanceId: 'I_1' });
    assertEventsValid(r4.events);
  });

  it('EC-19: exiting container resolves current position after container was moved', () => {
    const level = makeLevel(
      'ec-19',
      [
        makeSpace('root', 7, 4, { walls: [{ x: 4, y: 1 }], goals: [makePlayerGoal('g1', 6, 2)] }),
        makeSpace('shared', 3, 3),
      ],
      [
        {
          entityId: 'inst1',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 'shared',
          color: null,
        },
        {
          entityId: 'inst2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 5, y: 3 },
          instanceId: 'I_2',
          targetSpaceId: 'shared',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'shared',
          position: { x: 2, y: 1 },
          initialContainmentStack: ['I_1'],
        },
      ],
    );
    const s0 = mustInit(level);
    const movedInst1 = { ...s0.entities.get('inst1')!, position: { x: 4, y: 2 } };
    const nextEntities = new Map(s0.entities);
    nextEntities.set('inst1', movedInst1);
    const nextOcc = new Map(s0.occupancyIndex);
    nextOcc.delete(`${'root'.length}:root:2:1`);
    nextOcc.set(`${'root'.length}:root:4:2`, 'inst1');
    const sMoved: EngineState = {
      ...s0,
      entities: nextEntities,
      occupancyIndex: nextOcc,
    };
    const r = step(sMoved, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 5, y: 2 });
    expect(r.events[0]).toMatchObject({ type: 'exited_box', containerInstanceId: 'I_1' });
    assertEventsValid(r.events);
  });

  it('EC-20: pushing box with stack [I_2] exits box next to I_2 while player keeps [I_1]', () => {
    const level = makeLevel(
      'ec-20',
      [
        makeSpace('root', 6, 5, { goals: [makeBoxGoal('g1', 3, 3), makePlayerGoal('gp', 0, 0)] }),
        makeSpace('shared', 3, 3),
      ],
      [
        {
          entityId: 'inst1',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 'shared',
          color: null,
        },
        {
          entityId: 'inst2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 3 },
          instanceId: 'I_2',
          targetSpaceId: 'shared',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'shared',
          position: { x: 1, y: 1 },
          initialContainmentStack: ['I_1'],
        },
        {
          entityId: 'c',
          kind: 'solid_box',
          spaceId: 'shared',
          position: { x: 2, y: 1 },
          initialContainmentStack: ['I_2'],
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('c')!.spaceId).toBe('root');
    expect(r.nextState.entities.get('c')!.position).toEqual({ x: 3, y: 3 });
    expect(r.nextState.entities.get('c')!.containmentStack).toEqual([]);
    expect(r.nextState.entities.get('p')!.spaceId).toBe('shared');
    expect(r.nextState.entities.get('p')!.containmentStack).toEqual(['I_1']);
    expect(r.events[0]).toMatchObject({ type: 'exited_box', entityId: 'c', containerInstanceId: 'I_2', cause: 'pushed' });
    expect(r.events[1]).toMatchObject({ type: 'entity_moved', entityId: 'p', cause: 'direct' });
    assertEventsValid(r.events);
  });

  it('EC-21 (§11b confirmed): entity spawned in shared space without stack rejects exit with AMBIGUOUS_EXIT_STACK', () => {
    const level = makeLevel(
      'ec-21',
      [
        makeSpace('root', 6, 5, { goals: [makePlayerGoal('g1', 5, 1)] }),
        makeSpace('shared', 3, 3),
      ],
      [
        {
          entityId: 'inst1',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 'shared',
          color: null,
        },
        {
          entityId: 'inst2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 3 },
          instanceId: 'I_2',
          targetSpaceId: 'shared',
          color: null,
        },
        { entityId: 'p', kind: 'player', spaceId: 'shared', position: { x: 2, y: 1 } },
      ],
    );
    const res = createInitialState(level, { mode: 'normal' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.warnings.some((w) => w.code === 'SHARED_SPACE_SPAWN_WITHOUT_STACK')).toBe(true);
    const r = step(res.state, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(false);
    expect(r.rejectedReason).toBe('AMBIGUOUS_EXIT_STACK');
    assertEventsValid(r.events);
  });

  it('EC-22: chained exit B -> A -> root emits 2 sequential exited_box events with LIFO depth', () => {
    const level = makeLevel(
      'ec-22',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 3, 1)] }),
        makeSpace('spaceA', 3, 3),
        makeSpace('spaceB', 3, 3),
      ],
      [
        {
          entityId: 'boxA',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_A',
          targetSpaceId: 'spaceA',
          color: null,
        },
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'spaceA',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'spaceB',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'spaceB',
          position: { x: 2, y: 1 },
          initialContainmentStack: ['I_A', 'I_B'],
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 3, y: 1 });
    expect(r.nextState.entities.get('p')!.containmentStack).toEqual([]);
    const exits = r.events.filter((e) => e.type === 'exited_box');
    expect(exits).toHaveLength(2);
    expect(exits[0]).toMatchObject({
      containerInstanceId: 'I_B',
      fromSpaceId: 'spaceB',
      toSpaceId: 'spaceA',
      newContainmentDepth: 1,
    });
    expect(exits[1]).toMatchObject({
      containerInstanceId: 'I_A',
      fromSpaceId: 'spaceA',
      toSpaceId: 'root',
      toPos: { x: 3, y: 1 },
      newContainmentDepth: 0,
    });
    assertEventsValid(r.events);
  });

  it('EC-23: valid self-containment paradox enters same space without loop', () => {
    const level = makeLevel(
      'ec-23',
      [makeSpace('sR', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 0, 1)] })],
      [
        { entityId: 'p', kind: 'player', spaceId: 'sR', position: { x: 1, y: 1 } },
        {
          entityId: 'R',
          kind: 'recursive_box',
          spaceId: 'sR',
          position: { x: 2, y: 1 },
          instanceId: 'I_R',
          targetSpaceId: 'sR',
          color: null,
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('p')!.spaceId).toBe('sR');
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 0, y: 1 });
    expect(r.nextState.entities.get('p')!.containmentStack).toEqual(['I_R']);
    expect(r.events[0]).toMatchObject({
      type: 'entered_box',
      fromSpaceId: 'sR',
      toSpaceId: 'sR',
      newContainmentDepth: 1,
    });
    assertEventsValid(r.events);
  });

  it('EC-24: circular push cycle aborts atomically with CYCLE_DETECTED', () => {
    const level = makeLevel(
      'ec-24',
      [makeSpace('sR', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 4, 1)] })],
      [
        { entityId: 'p', kind: 'player', spaceId: 'sR', position: { x: 1, y: 1 } },
        {
          entityId: 'R',
          kind: 'recursive_box',
          spaceId: 'sR',
          position: { x: 2, y: 1 },
          instanceId: 'I_R',
          targetSpaceId: 'sR',
          color: null,
        },
        { entityId: 'c', kind: 'solid_box', spaceId: 'sR', position: { x: 0, y: 1 } },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(false);
    expect(r.rejectedReason).toBe('CYCLE_DETECTED');
    expect(r.nextState).toBe(s0);
    expect(r.nextState.moveCount).toBe(0);
    assertEventsValid(r.events);
  });

  it('EC-25: repeated self-entry stops at maxContainmentDepth 16 and rejects entry #17', () => {
    const level = makeLevel(
      'ec-25',
      [makeSpace('sR', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 4, 1)] })],
      [
        { entityId: 'p', kind: 'player', spaceId: 'sR', position: { x: 1, y: 1 } },
        {
          entityId: 'R',
          kind: 'recursive_box',
          spaceId: 'sR',
          position: { x: 2, y: 1 },
          instanceId: 'I_R',
          targetSpaceId: 'sR',
          color: null,
        },
      ],
    );
    let state = mustInit(level);
    for (let depth = 1; depth <= 16; depth += 1) {
      const enter = step(state, { type: 'move', direction: 'RIGHT' });
      expect(enter.accepted).toBe(true);
      state = enter.nextState;
      expect(state.entities.get('p')!.containmentStack).toHaveLength(depth);
      const back = step(state, { type: 'move', direction: 'RIGHT' });
      expect(back.accepted).toBe(true);
      state = back.nextState;
      expect(state.entities.get('p')!.position).toEqual({ x: 1, y: 1 });
    }
    const overflow = step(state, { type: 'move', direction: 'RIGHT' });
    expect(overflow.accepted).toBe(false);
    expect(overflow.rejectedReason).toBe('MAX_DEPTH_EXCEEDED');
    expect(overflow.nextState.entities.get('p')!.containmentStack).toHaveLength(16);
    assertEventsValid(overflow.events);
  });

  it('EC-26: push chain exceeding maxResolutionStepsPerMove aborts atomically', () => {
    const entities = [
      { entityId: 'p', kind: 'player' as const, spaceId: 'root', position: { x: 0, y: 1 } },
      ...Array.from({ length: 10 }, (_, idx) => ({
        entityId: `b${idx}`,
        kind: 'solid_box' as const,
        spaceId: 'root',
        position: { x: idx + 1, y: 1 },
      })),
    ];
    const level = makeLevel(
      'ec-26',
      [makeSpace('root', 15, 3, { goals: [makeBoxGoal('g1', 14, 1), makePlayerGoal('gp', 13, 1)] })],
      entities,
      { limits: { maxResolutionStepsPerMove: 8 } },
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(false);
    expect(r.rejectedReason).toBe('MAX_RESOLUTION_STEPS_EXCEEDED');
    expect(r.nextState).toBe(s0);
    assertEventsValid(r.events);
  });

  it('EC-27: combined required goals (external + nested + player) + optional compute exact progressBps', () => {
    const level = makeLevel(
      'ec-27',
      [
        makeSpace('root', 6, 4, {
          walls: [{ x: 4, y: 2 }],
          goals: [makeBoxGoal('gExt', 3, 1, true), makeBoxGoal('gOpt', 5, 3, false)],
        }),
        makeSpace('inner', 5, 3, {
          walls: makePerimeterWalls(5, 3, { openSides: ['LEFT'] }),
          goals: [makeColoredGoal('gIn', 2, 1, 'red', true), makePlayerGoal('gp', 1, 1, true)],
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        { entityId: 'b1', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 1 } },
        {
          entityId: 'cont',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 3, y: 2 },
          instanceId: 'I_C',
          targetSpaceId: 'inner',
          color: null,
        },
        { entityId: 'rBox', kind: 'colored_box', spaceId: 'inner', position: { x: 1, y: 1 }, color: 'red' },
      ],
    );
    let t = mustInit(level);
    t = step(t, { type: 'move', direction: 'RIGHT' }).nextState; // b1 -> (3,1) satisfies gExt (1/3)
    expect(t.goalProgress.progressBps).toBe(3333);
    expect(t.status).toBe('playing');
    t = step(t, { type: 'move', direction: 'DOWN' }).nextState; // p -> (2,2)
    t = step(t, { type: 'move', direction: 'RIGHT' }).nextState; // enter cont -> (0,1) inner
    const solveStep = step(t, { type: 'move', direction: 'RIGHT' }); // push rBox -> (2,1), p -> (1,1)
    expect(solveStep.nextState.goalProgress.satisfiedRequired).toBe(3);
    expect(solveStep.nextState.goalProgress.satisfiedOptional).toBe(0);
    expect(solveStep.nextState.goalProgress.progressBps).toBe(10_000);
    expect(solveStep.nextState.status).toBe('solved');
    expect(solveStep.events.some((e) => e.type === 'level_solved')).toBe(true);
    assertEventsValid(solveStep.events);
  });

  it('EC-28: normal mode allows unlimited undo without decrementing moveCount and reset clears counters', () => {
    const level = makeLevel(
      'ec-28',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 2)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 0 } }],
    );
    let s = mustInit(level, { mode: 'normal' });
    const initialBoard = computeBoardHash(s);
    const moves = [
      'RIGHT', 'RIGHT', 'RIGHT', 'LEFT', 'LEFT',
      'DOWN', 'RIGHT', 'RIGHT', 'LEFT', 'LEFT',
      'RIGHT', 'DOWN', 'LEFT', 'UP', 'UP',
    ] as const;
    for (const d of moves) {
      const r = step(s, { type: 'move', direction: d });
      expect(r.accepted).toBe(true);
      s = r.nextState;
    }
    expect(s.moveCount).toBe(15);

    for (let i = 1; i <= 15; i += 1) {
      const r = step(s, { type: 'undo' });
      expect(r.accepted).toBe(true);
      s = r.nextState;
      expect(s.moveCount).toBe(15);
      expect(s.undoCount).toBe(i);
      expect(s.stateHash).toBe(computeStateHash(s));
    }
    expect(computeBoardHash(s)).toBe(initialBoard);

    const extraUndo = step(s, { type: 'undo' });
    expect(extraUndo.accepted).toBe(false);
    expect(extraUndo.rejectedReason).toBe('NOTHING_TO_UNDO');

    const reset = step(s, { type: 'reset' });
    expect(reset.accepted).toBe(true);
    expect(reset.nextState.moveCount).toBe(0);
    expect(reset.nextState.undoCount).toBe(0);
    expect(reset.nextState.stateHash).toBe(computeStateHash(reset.nextState));
    assertEventsValid(reset.events);
  });

  it('EC-29: competitive mode enforces maxUndoCount (10 and custom 3) and reset preserves accumulated cost', () => {
    const level = makeLevel(
      'ec-29',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 2)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 0 } }],
    );

    let s = mustInit(level, { mode: 'competitive' });
    for (let i = 0; i < 12; i += 1) {
      s = step(s, { type: 'move', direction: i % 2 === 0 ? 'RIGHT' : 'LEFT' }).nextState;
    }
    for (let i = 1; i <= 10; i += 1) {
      const r = step(s, { type: 'undo' });
      expect(r.accepted).toBe(true);
      s = r.nextState;
      expect(s.moveCount).toBe(12);
      expect(s.undoCount).toBe(i);
    }
    const over = step(s, { type: 'undo' });
    expect(over.accepted).toBe(false);
    expect(over.rejectedReason).toBe('UNDO_LIMIT_REACHED');

    const reset = step(s, { type: 'reset' });
    expect(reset.accepted).toBe(true);
    expect(reset.nextState.moveCount).toBe(12);
    expect(reset.nextState.undoCount).toBe(10);
    expect(reset.nextState.entities.get('p')!.position).toEqual({ x: 0, y: 0 });
    expect(step(reset.nextState, { type: 'undo' }).rejectedReason).toBe('UNDO_LIMIT_REACHED');

    let sc = mustInit(level, { mode: 'competitive', maxUndoCount: 3 });
    for (let i = 0; i < 4; i += 1) {
      sc = step(sc, { type: 'move', direction: i % 2 === 0 ? 'RIGHT' : 'LEFT' }).nextState;
    }
    for (let i = 0; i < 3; i += 1) {
      const r = step(sc, { type: 'undo' });
      expect(r.accepted).toBe(true);
      sc = r.nextState;
    }
    expect(step(sc, { type: 'undo' }).rejectedReason).toBe('UNDO_LIMIT_REACHED');
  });

  it('EC-30 & EC-31: replay round-trip with 30 valid moves + checkpoint at 25 and tamper detection', () => {
    const level = makeLevel(
      'ec-30',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 0)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 0 } }],
    );
    const inputs = [
      ...Array.from({ length: 26 }, (_, i) => ({
        type: 'move' as const,
        direction: i % 2 === 0 ? ('RIGHT' as const) : ('LEFT' as const),
      })),
      { type: 'undo' as const },
      { type: 'undo' as const },
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'move' as const, direction: 'RIGHT' as const },
    ];
    const replay = buildReplayFromInputs(level, { mode: 'competitive', maxUndoCount: 10 }, inputs, {
      executionTimeMs: 4200,
    });
    expect(replay.engineRulesVersion).toBe('3.0.0');
    expect(replay.levelSchemaVersion).toBe(3);
    expect(replay.stepHashes).toHaveLength(30);
    expect(replay.checkpoints).toHaveLength(1);
    expect(replay.checkpoints[0]!.moveSeq).toBe(25);
    expect(replay.finalResult.solved).toBe(true);

    const ok = verifyReplay(level, replay, {
      expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
    });
    expect(() => ReplayVerificationResultSchema.parse(ok)).not.toThrow();
    expect(ok).toMatchObject({
      valid: true,
      solved: true,
      moveCount: 30,
      undoCount: 2,
      validatedMoveSeqs: 30,
      validatedCheckpoints: 1,
    });

    const badHex = '0'.repeat(64);
    expect(
      verifyReplay(level, {
        ...replay,
        stepHashes: replay.stepHashes.map((h, i) => (i === 11 ? badHex : h)),
      }),
    ).toMatchObject({ valid: false, reason: 'STEP_HASH_MISMATCH', failedMoveSeq: 12 });
    expect(
      verifyReplay(level, {
        ...replay,
        checkpoints: [{ ...replay.checkpoints[0]!, stateHash: badHex }],
      }),
    ).toMatchObject({ valid: false, reason: 'CHECKPOINT_MISMATCH', failedMoveSeq: 25 });
    expect(verifyReplay(level, { ...replay, initialStateHash: badHex })).toMatchObject({
      valid: false,
      reason: 'INITIAL_HASH_MISMATCH',
    });
    expect(
      verifyReplay(level, {
        ...replay,
        finalResult: { ...replay.finalResult, finalStateHash: badHex },
      }),
    ).toMatchObject({ valid: false, reason: 'FINAL_HASH_MISMATCH' });
  });

  it('EC-32: visual/metadata differences (title, themeColor, executionTimeMs) do not affect stateHash', () => {
    const levelA = makeLevel(
      'ec-32',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)], themeColor: 'blue' })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
      { title: 'Theme Blue', defaultTimeLimitMs: 60_000 },
    );
    const levelB = makeLevel(
      'ec-32',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)], themeColor: 'amber' })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
      { title: 'Theme Neon Red', defaultTimeLimitMs: 300_000 },
    );
    const ra = buildReplayFromInputs(
      levelA,
      { mode: 'competitive' },
      [{ type: 'move', direction: 'RIGHT' }],
      { executionTimeMs: 100 },
    );
    const rb = buildReplayFromInputs(
      levelB,
      { mode: 'competitive' },
      [{ type: 'move', direction: 'RIGHT' }],
      { executionTimeMs: 99_999 },
    );
    expect(ra.initialStateHash).toBe(rb.initialStateHash);
    expect(ra.finalResult.finalStateHash).toBe(rb.finalResult.finalStateHash);
  });

  it('EC-33: validateLevel catches invalid levels across GR-09 rules 1..6 (v2.0.0)', () => {
    const baseSpace = makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] });

    expect(
      validateLevel(
        makeLevel('v-0p', [baseSpace], [{ entityId: 'b', kind: 'solid_box', spaceId: 'root', position: { x: 1, y: 1 } }]),
      ).errors.some((e) => e.rule === 1 && e.code === 'PLAYER_COUNT_INVALID'),
    ).toBe(true);

    expect(
      validateLevel(
        makeLevel('v-2p', [baseSpace], [
          { entityId: 'p1', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
          { entityId: 'p2', kind: 'player', spaceId: 'root', position: { x: 2, y: 1 } },
        ]),
      ).errors.some((e) => e.rule === 1 && e.code === 'PLAYER_COUNT_INVALID'),
    ).toBe(true);

    expect(
      validateLevel(
        makeLevel('v-ref', [baseSpace], [
          { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
          {
            entityId: 'c',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 2, y: 1 },
            instanceId: 'I_1',
            targetSpaceId: 'missing',
            color: null,
          },
        ]),
      ).errors.some((e) => e.rule === 2 && e.code === 'INVALID_SPACE_REFERENCE'),
    ).toBe(true);

    expect(
      validateLevel(
        makeLevel('v-dup', [baseSpace], [
          { entityId: 'dup', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
          { entityId: 'dup', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 1 } },
        ]),
      ).errors.some((e) => e.rule === 3 && e.code === 'DUPLICATE_ID'),
    ).toBe(true);

    // 100% sealed container space -> NO_OPEN_BORDER_CELLS
    expect(
      validateLevel(
        makeLevel(
          'v-sealed',
          [baseSpace, makeSpace('sealed', 3, 3, { walls: makePerimeterWalls(3, 3) })],
          [
            { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
            {
              entityId: 'c',
              kind: 'container_box',
              spaceId: 'root',
              position: { x: 2, y: 1 },
              instanceId: 'I_1',
              targetSpaceId: 'sealed',
              color: null,
            },
          ],
        ),
      ).errors.some((e) => e.rule === 4 && e.code === 'NO_OPEN_BORDER_CELLS'),
    ).toBe(true);

    expect(
      validateLevel(
        makeLevel(
          'v-nogoal',
          [makeSpace('root', 5, 3, { goals: [makePlayerGoal('opt', 4, 1, false)] })],
          [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
        ),
      ).errors.some((e) => e.rule === 5 && e.code === 'NO_REQUIRED_GOALS'),
    ).toBe(true);

    const deepSpaces = Array.from({ length: 18 }, (_, i) =>
      i === 0 ? makeSpace('s0', 3, 3, { goals: [makePlayerGoal('g', 2, 1)] }) : makeSpace(`s${i}`, 3, 3),
    );
    const deepEntities = [
      { entityId: 'p', kind: 'player' as const, spaceId: 's0', position: { x: 0, y: 1 } },
      ...Array.from({ length: 17 }, (_, i) => ({
        entityId: `c${i}`,
        kind: 'container_box' as const,
        spaceId: `s${i}`,
        position: { x: 1, y: 1 },
        instanceId: `I_${i}`,
        targetSpaceId: `s${i + 1}`,
        color: null,
      })),
    ];
    expect(
      validateLevel(makeLevel('v-deep', deepSpaces, deepEntities)).errors.some(
        (e) => e.rule === 6 && e.code === 'MAX_DEPTH_EXCEEDED',
      ),
    ).toBe(true);

    expect(
      validateLevel(
        makeLevel(
          'v-grid',
          [makeSpace('root', 33, 10, { goals: [makePlayerGoal('g', 4, 1)] })],
          [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
        ),
      ).errors.some((e) => e.rule === 6 && e.code === 'GRID_SIZE_EXCEEDED'),
    ).toBe(true);

    const manyEntities = [
      { entityId: 'p', kind: 'player' as const, spaceId: 'root', position: { x: 0, y: 0 } },
      ...Array.from({ length: 256 }, (_, idx) => ({
        entityId: `b${idx}`,
        kind: 'solid_box' as const,
        spaceId: 'root',
        position: { x: (idx + 1) % 32, y: Math.floor((idx + 1) / 32) },
      })),
    ];
    expect(
      validateLevel(
        makeLevel(
          'v-many',
          [makeSpace('root', 32, 32, { goals: [makePlayerGoal('g', 31, 31)] })],
          manyEntities,
        ),
      ).errors.some((e) => e.rule === 6 && e.code === 'ENTITIES_PER_SPACE_EXCEEDED'),
    ).toBe(true);
  });

  it('EC-34: valid mutual cycle A <-> B passes validateLevel and reports cyclicSpaceIds', () => {
    const level = makeLevel(
      'ec-34',
      [
        makeSpace('A', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] }),
        makeSpace('B', 5, 3),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'A', position: { x: 0, y: 1 } },
        {
          entityId: 'toB',
          kind: 'recursive_box',
          spaceId: 'A',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'B',
          color: null,
        },
        {
          entityId: 'toA',
          kind: 'recursive_box',
          spaceId: 'B',
          position: { x: 2, y: 1 },
          instanceId: 'I_A',
          targetSpaceId: 'A',
          color: null,
        },
      ],
    );
    const res = validateLevel(level);
    expect(res.valid).toBe(true);
    expect(res.metrics.cyclicSpaceIds).toEqual(['A', 'B']);
    expect(res.metrics.maxAcyclicDepth).toBe(1);
  });

  it('EC-35: extractMiniBoardView and diffMiniBoardView support compact MP-02 streaming', () => {
    const level = makeLevel(
      'ec-35',
      [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 4, 1)] }),
        makeSpace('s1', 5, 3),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 's1', position: { x: 1, y: 1 }, initialContainmentStack: ['I_1'] },
        { entityId: 'b', kind: 'solid_box', spaceId: 's1', position: { x: 3, y: 1 } },
        {
          entityId: 'c',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 's1',
          color: null,
        },
      ],
    );
    const s0 = mustInit(level, { mode: 'competitive' });
    const v0 = extractMiniBoardView(s0);
    expect(() => MiniBoardViewSchema.parse(v0)).not.toThrow();
    expect(v0.activeSpaceIndex).toBe(1);
    expect(v0.playerDepth).toBe(1);
    expect(v0.entities).toHaveLength(2);
    expect(diffMiniBoardView(v0, v0)).toBeNull();

    const s1 = step(s0, { type: 'move', direction: 'RIGHT' }).nextState;
    const v1 = extractMiniBoardView(s1);
    const patch = diffMiniBoardView(v0, v1);
    expect(patch).not.toBeNull();
    expect(() => MiniBoardUpdateSchema.parse(patch)).not.toThrow();
    expect(patch && 'updated' in patch).toBe(true);
    if (patch && 'updated' in patch) {
      expect(patch.updated).toHaveLength(1);
      expect(patch.removedEntityIndices).toEqual([]);
    }
    expect(JSON.stringify(patch).length).toBeLessThan(160);

    const vRoot = extractMiniBoardView(s0, { focus: 'root_space' });
    expect(vRoot.activeSpaceIndex).toBe(0);
    expect(vRoot.entities).toHaveLength(1);
  });

  it('EC-36: Special Tile MVP extension loads cleanly and acts as no-op', () => {
    const level = makeLevel(
      'ec-36',
      [
        makeSpace('root', 5, 3, {
          goals: [makePlayerGoal('g1', 4, 1)],
          specialTiles: [
            {
              tileId: 'st1',
              position: { x: 2, y: 1 },
              tileType: 'future_placeholder',
              config: { b: 2, a: 1 },
            },
          ],
        }),
      ],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 2, y: 1 });
  });

  it('EC-37: 5x5 with gaps at (1,0) & (3,0) and wall at (2,0) blocks entry (OPENING_MISSING) but allows exits at both gaps', () => {
    const innerWalls = makePerimeterWalls(5, 5, {
      openCells: [
        { x: 1, y: 0 },
        { x: 3, y: 0 },
      ],
    });
    // Entry test (pushing DOWN into container anchored against wall at (2,3))
    const entryLevel = makeLevel(
      'ec-37-entry',
      [
        makeSpace('root', 5, 5, { walls: [{ x: 2, y: 3 }], goals: [makePlayerGoal('gp', 0, 0)] }),
        makeSpace('inner', 5, 5, { walls: innerWalls }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 2, y: 1 } },
        {
          entityId: 'box',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          color: null,
        },
      ],
    );
    const sEntry = mustInit(entryLevel);
    const rEntry = step(sEntry, { type: 'move', direction: 'DOWN' });
    expect(rEntry.accepted).toBe(false);
    expect(rEntry.rejectedReason).toBe('OPENING_MISSING');

    // Exit test from BOTH (1,0) and (3,0)
    for (const startX of [1, 3]) {
      const exitLevel = makeLevel(
        `ec-37-exit-${startX}`,
        [
          makeSpace('root', 5, 5, { goals: [makePlayerGoal('gp', 2, 1)] }),
          makeSpace('inner', 5, 5, { walls: innerWalls }),
        ],
        [
          {
            entityId: 'box',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 2, y: 2 },
            instanceId: 'I_B',
            targetSpaceId: 'inner',
            color: null,
          },
          {
            entityId: 'p',
            kind: 'player',
            spaceId: 'inner',
            position: { x: startX, y: 0 },
            initialContainmentStack: ['I_B'],
          },
        ],
      );
      const sExit = mustInit(exitLevel);
      const rExit = step(sExit, { type: 'move', direction: 'UP' });
      expect(rExit.accepted).toBe(true);
      expect(rExit.nextState.entities.get('p')!.spaceId).toBe('root');
      expect(rExit.nextState.entities.get('p')!.position).toEqual({ x: 2, y: 1 });
      expect(rExit.nextState.status).toBe('solved');
      assertEventsValid(rExit.events);
    }
  });

  it('EC-38: even 4x4 side with gap at (1,0) blocks entry (OPENING_NOT_CENTERED_OR_EVEN_SIDE) but allows exit', () => {
    const evenWalls = makePerimeterWalls(4, 4, { openCells: [{ x: 1, y: 0 }] });

    const entryLevel = makeLevel(
      'ec-38-entry',
      [
        makeSpace('root', 5, 5, { walls: [{ x: 2, y: 3 }], goals: [makePlayerGoal('gp', 0, 0)] }),
        makeSpace('even', 4, 4, { walls: evenWalls }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 2, y: 1 } },
        {
          entityId: 'box',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'I_E',
          targetSpaceId: 'even',
          color: null,
        },
      ],
    );
    const rEntry = step(mustInit(entryLevel), { type: 'move', direction: 'DOWN' });
    expect(rEntry.accepted).toBe(false);
    expect(rEntry.rejectedReason).toBe('OPENING_NOT_CENTERED_OR_EVEN_SIDE');

    const exitLevel = makeLevel(
      'ec-38-exit',
      [
        makeSpace('root', 5, 5, { goals: [makePlayerGoal('gp', 2, 1)] }),
        makeSpace('even', 4, 4, { walls: evenWalls }),
      ],
      [
        {
          entityId: 'box',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'I_E',
          targetSpaceId: 'even',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'even',
          position: { x: 1, y: 0 },
          initialContainmentStack: ['I_E'],
        },
      ],
    );
    const rExit = step(mustInit(exitLevel), { type: 'move', direction: 'UP' });
    expect(rExit.accepted).toBe(true);
    expect(rExit.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(rExit.nextState.entities.get('p')!.position).toEqual({ x: 2, y: 1 });
    assertEventsValid(rExit.events);
  });

  it('EC-39: Eat / Swallow swallows wall-blocked solid box pushing interior occupant inward, and rolls back if interior jammed', () => {
    const swallowLevel = makeLevel(
      'ec-39',
      [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('gp', 1, 1)] }),
        makeSpace('belly', 5, 3, {
          walls: makePerimeterWalls(5, 3, { openSides: ['LEFT', 'RIGHT'] }),
          goals: [makeBoxGoal('gb', 3, 1)],
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
        {
          entityId: 'eater',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 1 },
          instanceId: 'I_EATER',
          targetSpaceId: 'belly',
          color: 'amber',
        },
        { entityId: 'prey', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 1 } },
        { entityId: 'innerBox', kind: 'solid_box', spaceId: 'belly', position: { x: 4, y: 1 } },
      ],
    );
    const r = step(mustInit(swallowLevel), { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('prey')!.spaceId).toBe('belly');
    expect(r.nextState.entities.get('prey')!.position).toEqual({ x: 4, y: 1 });
    expect(r.nextState.entities.get('prey')!.containmentStack).toEqual(['I_EATER']);
    expect(r.nextState.entities.get('innerBox')!.position).toEqual({ x: 3, y: 1 });
    expect(r.nextState.entities.get('eater')!.position).toEqual({ x: 2, y: 1 });
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 1, y: 1 });
    expect(r.nextState.status).toBe('solved');
    expect(r.events[0]).toMatchObject({
      type: 'entity_moved',
      entityId: 'innerBox',
      direction: 'LEFT',
      cause: 'swallowed',
    });
    expect(r.events[1]).toMatchObject({
      type: 'entered_box',
      entityId: 'prey',
      entrySide: 'RIGHT',
      direction: 'LEFT',
      containerInstanceId: 'I_EATER',
      cause: 'swallowed',
    });
    expect(r.events[2]).toMatchObject({ type: 'entity_moved', entityId: 'eater', cause: 'pushed' });
    assertEventsValid(r.events);

    // Jammed interior must roll back atomically
    const jammedLevel = makeLevel(
      'ec-39-jam',
      [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('gp', 1, 1)] }),
        makeSpace('belly', 5, 3, {
          walls: makePerimeterWalls(5, 3, { openSides: ['RIGHT'], extraWalls: [{ x: 3, y: 1 }] }),
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
        {
          entityId: 'eater',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 1 },
          instanceId: 'I_EATER',
          targetSpaceId: 'belly',
          color: null,
        },
        { entityId: 'prey', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 1 } },
        { entityId: 'innerBox', kind: 'solid_box', spaceId: 'belly', position: { x: 4, y: 1 } },
      ],
    );
    const sJam = mustInit(jammedLevel);
    const rJam = step(sJam, { type: 'move', direction: 'RIGHT' });
    expect(rJam.accepted).toBe(false);
    expect(rJam.rejectedReason).toBe('OPENING_MISSING');
    expect(rJam.nextState).toBe(sJam);
    expect(rJam.nextState.entities.get('prey')!.spaceId).toBe('root');
    expect(rJam.nextState.entities.get('innerBox')!.position).toEqual({ x: 4, y: 1 });
  });

  it('EC-40: enforces strict priority Push -> Enter -> Swallow between adjacent containers', () => {
    const makePair = (wallBehindB: boolean, leftOpenOnB: boolean) =>
      makeLevel(
        'ec-40',
        [
          makeSpace('root', 5, 3, {
            walls: wallBehindB ? [{ x: 3, y: 1 }] : [],
            goals: [makePlayerGoal('gp', 4, 1)],
          }),
          makeSpace('spaceA', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
          makeSpace('spaceB', 3, 3, {
            walls: makePerimeterWalls(3, 3, { openSides: leftOpenOnB ? ['LEFT'] : ['RIGHT'] }),
          }),
        ],
        [
          { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
          {
            entityId: 'A',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 1, y: 1 },
            instanceId: 'I_A',
            targetSpaceId: 'spaceA',
            color: null,
          },
          {
            entityId: 'B',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 2, y: 1 },
            instanceId: 'I_B',
            targetSpaceId: 'spaceB',
            color: null,
          },
        ],
      );

    // 1. Space behind B free -> PUSH (A moves to (2,1), B moves to (3,1))
    const rPush = step(mustInit(makePair(false, true)), { type: 'move', direction: 'RIGHT' });
    expect(rPush.accepted).toBe(true);
    expect(rPush.nextState.entities.get('A')!.spaceId).toBe('root');
    expect(rPush.nextState.entities.get('B')!.position).toEqual({ x: 3, y: 1 });
    expect(rPush.events.filter((e) => e.type === 'entered_box')).toHaveLength(0);

    // 2. B blocked & LEFT open -> ENTER (A enters B, does NOT swallow B)
    const rEnter = step(mustInit(makePair(true, true)), { type: 'move', direction: 'RIGHT' });
    expect(rEnter.accepted).toBe(true);
    expect(rEnter.nextState.entities.get('A')!.spaceId).toBe('spaceB');
    expect(rEnter.nextState.entities.get('A')!.containmentStack).toEqual(['I_B']);
    expect(rEnter.nextState.entities.get('B')!.spaceId).toBe('root');
    expect(rEnter.events[0]).toMatchObject({ type: 'entered_box', entityId: 'A', containerInstanceId: 'I_B', cause: 'pushed' });

    // 3. B blocked & LEFT closed -> SWALLOW (A swallows B)
    const rSwallow = step(mustInit(makePair(true, false)), { type: 'move', direction: 'RIGHT' });
    expect(rSwallow.accepted).toBe(true);
    expect(rSwallow.nextState.entities.get('B')!.spaceId).toBe('spaceA');
    expect(rSwallow.nextState.entities.get('B')!.containmentStack).toEqual(['I_A']);
    expect(rSwallow.nextState.entities.get('A')!.position).toEqual({ x: 2, y: 1 });
    expect(rSwallow.events[0]).toMatchObject({ type: 'entered_box', entityId: 'B', containerInstanceId: 'I_A', cause: 'swallowed' });
    assertEventsValid(rSwallow.events);
  });

  it('EC-41: direct Box→Box transfer (exit A -> enter B) and Exit-Swallow', () => {
    // Direct transfer: player inside A exits RIGHT toward blocked B (with open LEFT) -> enters B directly
    const transferLevel = makeLevel(
      'ec-41-transfer',
      [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('gp', 0, 1)] }),
        makeSpace('spaceA', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
        makeSpace('spaceB', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }) }),
      ],
      [
        {
          entityId: 'A',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 1 },
          instanceId: 'I_A',
          targetSpaceId: 'spaceA',
          color: null,
        },
        {
          entityId: 'B',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'spaceB',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'spaceA',
          position: { x: 2, y: 1 },
          initialContainmentStack: ['I_A'],
        },
      ],
    );
    const rTr = step(mustInit(transferLevel), { type: 'move', direction: 'RIGHT' });
    expect(rTr.accepted).toBe(true);
    expect(rTr.nextState.entities.get('p')!.spaceId).toBe('spaceB');
    expect(rTr.nextState.entities.get('p')!.position).toEqual({ x: 0, y: 1 });
    expect(rTr.nextState.entities.get('p')!.containmentStack).toEqual(['I_B']);
    expect(rTr.events[0]).toMatchObject({ type: 'exited_box', containerInstanceId: 'I_A', toSpaceId: 'root', newContainmentDepth: 0 });
    expect(rTr.events[1]).toMatchObject({ type: 'entered_box', containerInstanceId: 'I_B', toSpaceId: 'spaceB', newContainmentDepth: 1 });
    assertEventsValid(rTr.events);

    // Exit-Swallow: movable container C exits A RIGHT toward wall-blocked solid box S -> swallows S using post-exit stack []
    const exitSwallowLevel = makeLevel(
      'ec-41-exit-swallow',
      [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('gp', 0, 1)] }),
        makeSpace('spaceA', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
        makeSpace('spaceC', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
      ],
      [
        {
          entityId: 'A',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 1 },
          instanceId: 'I_A',
          targetSpaceId: 'spaceA',
          color: null,
        },
        { entityId: 'S', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 1 } },
        {
          entityId: 'C',
          kind: 'container_box',
          spaceId: 'spaceA',
          position: { x: 2, y: 1 },
          instanceId: 'I_C',
          targetSpaceId: 'spaceC',
          initialContainmentStack: ['I_A'],
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 'spaceA',
          position: { x: 1, y: 1 },
          initialContainmentStack: ['I_A'],
        },
      ],
    );
    const rEs = step(mustInit(exitSwallowLevel), { type: 'move', direction: 'RIGHT' });
    expect(rEs.accepted).toBe(true);
    expect(rEs.nextState.entities.get('S')!.spaceId).toBe('spaceC');
    expect(rEs.nextState.entities.get('S')!.containmentStack).toEqual(['I_C']); // post-exit stack of C is [] + I_C
    expect(rEs.nextState.entities.get('C')!.spaceId).toBe('root');
    expect(rEs.nextState.entities.get('C')!.position).toEqual({ x: 2, y: 1 });
    expect(rEs.nextState.entities.get('C')!.containmentStack).toEqual([]);
    expect(rEs.events[0]).toMatchObject({ type: 'entered_box', entityId: 'S', containerInstanceId: 'I_C', cause: 'swallowed' });
    expect(rEs.events[1]).toMatchObject({ type: 'exited_box', entityId: 'C', containerInstanceId: 'I_A' });
    assertEventsValid(rEs.events);
  });

  it('EC-42: immovable container cannot be pushed or swallowed (BLOCKED_BY_IMMOVABLE) but allows entry & exit', () => {
    const level = makeLevel(
      'ec-42',
      [
        makeSpace('root', 6, 3, { goals: [makePlayerGoal('gp', 4, 1)] }),
        makeSpace('immSpace', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['LEFT', 'RIGHT'] }) }),
        makeSpace('eaterSpace', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
        {
          entityId: 'eater',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 1 },
          instanceId: 'I_EAT',
          targetSpaceId: 'eaterSpace',
          color: null,
        },
        {
          entityId: 'imm',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_IMM',
          targetSpaceId: 'immSpace',
          immovable: true,
          color: null,
        },
      ],
    );
    const s0 = mustInit(level);
    expect(s0.entities.get('imm')!.immovable).toBe(true);

    // Eater pushed into immovable (even with free space behind imm!) -> enters imm (immovable didn't move!)
    const rEnter = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(rEnter.accepted).toBe(true);
    expect(rEnter.nextState.entities.get('imm')!.position).toEqual({ x: 2, y: 1 });
    expect(rEnter.nextState.entities.get('eater')!.spaceId).toBe('immSpace');

    // Closed immovable pushed by movable container -> BLOCKED_BY_IMMOVABLE (cannot be swallowed)
    const closedImm = makeLevel(
      'ec-42-swallow',
      [
        makeSpace('root', 6, 3, { goals: [makePlayerGoal('gp', 4, 1)] }),
        makeSpace('immClosed', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['UP'] }) }),
        makeSpace('eaterSpace', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['RIGHT'] }) }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
        {
          entityId: 'eater',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 1 },
          instanceId: 'I_EAT',
          targetSpaceId: 'eaterSpace',
          color: null,
        },
        {
          entityId: 'imm',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_IMM',
          targetSpaceId: 'immClosed',
          immovable: true,
          color: null,
        },
      ],
    );
    const rBlock = step(mustInit(closedImm), { type: 'move', direction: 'RIGHT' });
    expect(rBlock.accepted).toBe(false);
    expect(rBlock.rejectedReason).toBe('BLOCKED_BY_IMMOVABLE');
    assertEventsValid(rBlock.events);
  });

  it('EC-43: immovable state participates in PARABOX_STATE_V2 hash while themeColor is excluded', () => {
    const baseSpaces = [
      makeSpace('root', 5, 3, { goals: [makePlayerGoal('gp', 4, 1)], themeColor: 'blue' }),
      makeSpace('inner', 3, 3, { themeColor: 'green' }),
    ];
    const recoloredSpaces = [
      makeSpace('root', 5, 3, { goals: [makePlayerGoal('gp', 4, 1)], themeColor: 'red' }),
      makeSpace('inner', 3, 3, { themeColor: 'amber' }),
    ];
    const movable = makeLevel('ec-43', baseSpaces, [
      { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
      { entityId: 'c', kind: 'container_box', spaceId: 'root', position: { x: 2, y: 1 }, instanceId: 'I_C', targetSpaceId: 'inner', color: null, immovable: false },
    ]);
    const movableRecolored = makeLevel('ec-43', recoloredSpaces, [
      { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
      { entityId: 'c', kind: 'container_box', spaceId: 'root', position: { x: 2, y: 1 }, instanceId: 'I_C', targetSpaceId: 'inner', color: null, immovable: false },
    ]);
    const locked = makeLevel('ec-43', baseSpaces, [
      { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
      { entityId: 'c', kind: 'container_box', spaceId: 'root', position: { x: 2, y: 1 }, instanceId: 'I_C', targetSpaceId: 'inner', color: null, immovable: true },
    ]);

    const sMov = mustInit(movable);
    const sRec = mustInit(movableRecolored);
    const sLock = mustInit(locked);

    expect(sMov.stateHash).toBe(sRec.stateHash);
    expect(sMov.compiled.staticDigest).toBe(sRec.compiled.staticDigest);
    expect(sMov.stateHash).not.toBe(sLock.stateHash);
  });

  it('EC-44: flipH container mirrors entry, interior push, and exit directions (and transformDirection involution)', () => {
    expect(transformDirection('RIGHT', true, false)).toBe('LEFT');
    expect(transformDirection('UP', false, true)).toBe('DOWN');
    expect(transformDirection('UP', true, true)).toBe('DOWN');
    expect(transformDirection('LEFT', true, true)).toBe('RIGHT');

    const level = makeLevel(
      'ec-44',
      [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('gp', 0, 1)] }),
        makeSpace('mirrored', 5, 3, {
          walls: makePerimeterWalls(5, 3, { openSides: ['RIGHT'] }),
          goals: [makeBoxGoal('gb', 3, 1)],
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'm',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_M',
          targetSpaceId: 'mirrored',
          color: 'blue',
          flipH: true,
        },
        { entityId: 'b', kind: 'solid_box', spaceId: 'mirrored', position: { x: 4, y: 1 } },
      ],
    );
    const s0 = mustInit(level);
    // Moving RIGHT into flipH container enters RIGHT interior cell (4,1) and pushes b LEFT to (3,1)!
    const rEnter = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(rEnter.accepted).toBe(true);
    expect(rEnter.nextState.entities.get('p')!.spaceId).toBe('mirrored');
    expect(rEnter.nextState.entities.get('p')!.position).toEqual({ x: 4, y: 1 });
    expect(rEnter.nextState.entities.get('b')!.position).toEqual({ x: 3, y: 1 });
    expect(rEnter.events[0]).toMatchObject({ type: 'entity_moved', entityId: 'b', direction: 'LEFT' });
    expect(rEnter.events[1]).toMatchObject({
      type: 'entered_box',
      entrySide: 'RIGHT',
      direction: 'LEFT',
    });

    // Exiting RIGHT from (4,1) emerges to the LEFT of container m -> root (1,1)!
    const rExit = step(rEnter.nextState, { type: 'move', direction: 'RIGHT' });
    expect(rExit.accepted).toBe(true);
    expect(rExit.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(rExit.nextState.entities.get('p')!.position).toEqual({ x: 1, y: 1 });
    expect(rExit.events[0]).toMatchObject({ type: 'exited_box', exitSide: 'LEFT', direction: 'LEFT' });
    assertEventsValid(rEnter.events);
    assertEventsValid(rExit.events);

    // flipH participates in PARABOX_STATE_V3 hash
    const unflipped = makeLevel('ec-44', level.spaces, [
      level.entities[0]!,
      { ...(level.entities[1] as Extract<typeof level.entities[number], { kind: 'container_box' }>), flipH: false },
      level.entities[2]!,
    ]);
    expect(mustInit(unflipped).stateHash).not.toBe(s0.stateHash);
  });

  it('EC-45: swap_box swaps atomically when blocked (cause: swapped) and never swaps with immovable or wall', () => {
    const level = makeLevel(
      'ec-45',
      [
        makeSpace('root', 5, 3, {
          walls: [{ x: 3, y: 1 }],
          goals: [makeBoxGoal('gb', 1, 1), makePlayerGoal('gp', 2, 1)],
        }),
        makeSpace('immRoom', 3, 3),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        { entityId: 'sw', kind: 'swap_box', spaceId: 'root', position: { x: 2, y: 1 }, color: 'amber' },
        {
          entityId: 'imm',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'I_IMM',
          targetSpaceId: 'immRoom',
          immovable: true,
          color: null,
        },
      ],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 2, y: 1 });
    expect(r.nextState.entities.get('sw')!.position).toEqual({ x: 1, y: 1 });
    expect(r.nextState.status).toBe('solved');
    expect(r.events.filter((e) => e.type === 'entity_moved' && e.cause === 'swapped')).toHaveLength(2);
    assertEventsValid(r.events);

    // Swap box cannot swap with immovable container
    const immSwapLevel = makeLevel(
      'ec-45-imm',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('gp', 4, 1)] }),
        makeSpace('closed', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['UP'] }) }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
        { entityId: 'sw', kind: 'swap_box', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'imm',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_IMM',
          targetSpaceId: 'closed',
          immovable: true,
          color: null,
        },
      ],
    );
    const rImm = step(mustInit(immSwapLevel), { type: 'move', direction: 'RIGHT' });
    // Note: player swaps with swap_box (since swap_box itself hit immovable), NOT with immovable!
    expect(rImm.accepted).toBe(true);
    expect(rImm.nextState.entities.get('imm')!.position).toEqual({ x: 2, y: 1 });
    expect(rImm.nextState.entities.get('sw')!.position).toEqual({ x: 0, y: 1 });
    expect(rImm.nextState.entities.get('p')!.position).toEqual({ x: 1, y: 1 });
  });

  it('EC-46: cross-space pressure_plate opens gate (and perimeter gate); closed gate rejects with BLOCKED_BY_GATE', () => {
    const level = makeLevel(
      'ec-46',
      [
        makeSpace('root', 6, 3, {
          walls: [{ x: 4, y: 1 }],
          goals: [makePlayerGoal('gp', 2, 1)],
          specialTiles: [
            { tileId: 'g-root', position: { x: 2, y: 1 }, tileType: 'gate', config: { channel: 'alpha' } },
          ],
        }),
        makeSpace('inner', 3, 3, {
          walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }),
          specialTiles: [
            { tileId: 'p-in', position: { x: 1, y: 1 }, tileType: 'pressure_plate', config: { channel: 'alpha' } },
          ],
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'c',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 3, y: 1 },
          instanceId: 'I_C',
          targetSpaceId: 'inner',
          color: null,
        },
        { entityId: 'b', kind: 'solid_box', spaceId: 'inner', position: { x: 0, y: 1 } },
      ],
    );
    const s0 = mustInit(level);
    expect(getChannelStates(s0).get('alpha')).toBe(false);
    expect(isGateOpenAt(s0, 'root', { x: 2, y: 1 })).toBe(false);

    const rBlocked = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(rBlocked.accepted).toBe(false);
    expect(rBlocked.rejectedReason).toBe('BLOCKED_BY_GATE');

    // Place box b onto plate in inner space -> gate in root opens!
    const movedB = { ...s0.entities.get('b')!, position: { x: 1, y: 1 } };
    const nextEntities = new Map(s0.entities);
    nextEntities.set('b', movedB);
    const nextOcc = new Map(s0.occupancyIndex);
    nextOcc.delete(`${'inner'.length}:inner:0:1`);
    nextOcc.set(`${'inner'.length}:inner:1:1`, 'b');
    const sOpen: EngineState = { ...s0, entities: nextEntities, occupancyIndex: nextOcc };
    expect(getChannelStates(sOpen).get('alpha')).toBe(true);
    expect(isGateOpenAt(sOpen, 'root', { x: 2, y: 1 })).toBe(true);

    const rPass = step(sOpen, { type: 'move', direction: 'RIGHT' });
    expect(rPass.accepted).toBe(true);
    expect(rPass.nextState.status).toBe('solved');

    // Entity standing on a closing gate can exit freely (inverted gate starts open, closes once plate active)
    const invLevel = makeLevel(
      'ec-46-exit',
      [
        makeSpace('root', 5, 3, {
          goals: [makePlayerGoal('gp', 2, 1)],
          specialTiles: [
            { tileId: 'p-1', position: { x: 2, y: 1 }, tileType: 'pressure_plate', config: { channel: 'beta' } },
            { tileId: 'g-1', position: { x: 1, y: 1 }, tileType: 'gate', config: { channel: 'beta', inverted: true } },
          ],
        }),
      ],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
    );
    const sInv = mustInit(invLevel);
    expect(isGateOpenAt(sInv, 'root', { x: 1, y: 1 })).toBe(true);
    const rLeave = step(sInv, { type: 'move', direction: 'RIGHT' });
    expect(rLeave.accepted).toBe(true);
    expect(isGateOpenAt(rLeave.nextState, 'root', { x: 1, y: 1 })).toBe(false);
  });

  it('EC-47: one_way allows movement only in config.direction and rejects other 3 with BLOCKED_BY_ONE_WAY', () => {
    const level = makeLevel(
      'ec-47',
      [
        makeSpace('root', 5, 5, {
          goals: [makePlayerGoal('gp', 2, 2)],
          specialTiles: [
            { tileId: 'ow', position: { x: 2, y: 2 }, tileType: 'one_way', config: { direction: 'RIGHT' } },
          ],
        }),
      ],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } }],
    );
    const s0 = mustInit(level);

    // Move right (allowed!)
    const ok = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(ok.accepted).toBe(true);
    expect(ok.nextState.status).toBe('solved');

    // Attempt from top (DOWN), bottom (UP), right (LEFT) -> all rejected!
    for (const [pos, dir] of [
      [{ x: 2, y: 1 }, 'DOWN'],
      [{ x: 2, y: 3 }, 'UP'],
      [{ x: 3, y: 2 }, 'LEFT'],
    ] as const) {
      const l = makeLevel(
        'ec-47-rej',
        level.spaces,
        [{ entityId: 'p', kind: 'player', spaceId: 'root', position: pos }],
      );
      const r = step(mustInit(l), { type: 'move', direction: dir });
      expect(r.accepted).toBe(false);
      expect(r.rejectedReason).toBe('BLOCKED_BY_ONE_WAY');
    }
  });

  it('EC-48: ice slides player and boxes atomically in 1 move until off ice or obstacle', () => {
    const level = makeLevel(
      'ec-48',
      [
        makeSpace('root', 7, 3, {
          walls: [{ x: 6, y: 1 }],
          goals: [makePlayerGoal('gp', 5, 1)],
          specialTiles: [
            { tileId: 'i1', position: { x: 1, y: 1 }, tileType: 'ice', config: {} },
            { tileId: 'i2', position: { x: 2, y: 1 }, tileType: 'ice', config: {} },
            { tileId: 'i3', position: { x: 3, y: 1 }, tileType: 'ice', config: {} },
            { tileId: 'i4', position: { x: 4, y: 1 }, tileType: 'ice', config: {} },
            { tileId: 'i5', position: { x: 5, y: 1 }, tileType: 'ice', config: {} },
          ],
        }),
      ],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } }],
    );
    const s0 = mustInit(level);
    const r = step(s0, { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.moveCount).toBe(1);
    expect(r.nextState.entities.get('p')!.position).toEqual({ x: 5, y: 1 });
    expect(r.nextState.status).toBe('solved');
    assertEventsValid(r.events);
  });

  it('EC-49: infinity_box ascends to virtual __inf:...:1, persists pushed boxes, re-enters flipped, and respects max depth', () => {
    const level = makeLevel(
      'ec-49',
      [
        makeSpace('root', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['UP', 'DOWN', 'LEFT', 'RIGHT'] }),
          goals: [makePlayerGoal('gp', 2, 0)],
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 2, y: 1 } },
        {
          entityId: 'inf',
          kind: 'infinity_box',
          spaceId: 'root',
          position: { x: 1, y: 2 },
          instanceId: 'I_INF',
          targetSpaceId: 'root',
          color: 'indigo',
        },
        { entityId: 'b', kind: 'solid_box', spaceId: 'root', position: { x: 3, y: 2 } },
      ],
      { limits: { maxContainmentDepth: 4 } },
    );
    const s0 = mustInit(level);
    // Push box RIGHT out of root (stack []) -> ascends into __inf:I_INF:1 at (3,2)!
    const s1 = step(s0, { type: 'move', direction: 'RIGHT' }); // player -> (2,2), wait box at (3,2)
    // Move player to (2,2) first:
    const down = step(s0, { type: 'move', direction: 'DOWN' });
    expect(down.accepted).toBe(true);
    const pushBox = step(down.nextState, { type: 'move', direction: 'RIGHT' }); // b -> (4,2)
    expect(pushBox.accepted).toBe(true);
    const pushOut = step(pushBox.nextState, { type: 'move', direction: 'RIGHT' }); // b ascends to __inf:I_INF:1 (3,2)!
    expect(pushOut.accepted).toBe(true);
    const bState = pushOut.nextState.entities.get('b')!;
    expect(bState.spaceId).toBe(formatInfSpaceId('I_INF', 1));
    expect(bState.position).toEqual({ x: 3, y: 2 });
    expect(isVirtualSpaceId(bState.spaceId)).toBe(true);
    expect(parseVirtualSpaceId(bState.spaceId)).toEqual({
      kind: 'inf',
      baseInstanceId: 'I_INF',
      level: 1,
    });

    // Player ascends to __inf:I_INF:1 (3,2) -> pushes b to (4,2) inside virtual space!
    const playerOut = step(pushOut.nextState, { type: 'move', direction: 'RIGHT' });
    expect(playerOut.accepted).toBe(true);
    expect(playerOut.nextState.entities.get('p')!.spaceId).toBe(formatInfSpaceId('I_INF', 1));
    expect(playerOut.nextState.entities.get('p')!.position).toEqual({ x: 3, y: 2 });
    expect(playerOut.nextState.entities.get('b')!.position).toEqual({ x: 4, y: 2 });
    expect(getVirtualAnchorEntity(playerOut.nextState.compiled, formatInfSpaceId('I_INF', 1))?.position).toEqual({
      x: 2,
      y: 2,
    });
    expect(getActiveParentContext(playerOut.nextState)?.parentSpaceId).toBe(
      formatInfSpaceId('I_INF', 2),
    );
    expect(getEffectiveSpace(playerOut.nextState.compiled, formatInfSpaceId('I_INF', 1))?.width).toBe(5);

    // Re-enter virtual anchor (2,2) moving LEFT -> back in root at (4,2) with stack []!
    const reEnter = step(playerOut.nextState, { type: 'move', direction: 'LEFT' });
    expect(reEnter.accepted).toBe(true);
    expect(reEnter.nextState.entities.get('p')!.spaceId).toBe('root');
    expect(reEnter.nextState.entities.get('p')!.position).toEqual({ x: 4, y: 2 });
    expect(reEnter.nextState.entities.get('p')!.containmentStack).toEqual([]);
    // Box b persists inside __inf:I_INF:1!
    expect(reEnter.nextState.entities.get('b')!.spaceId).toBe(formatInfSpaceId('I_INF', 1));
    assertEventsValid(reEnter.events);

    // Undo restores box and player cleanly
    const undone = step(reEnter.nextState, { type: 'undo' });
    expect(undone.accepted).toBe(true);
    expect(undone.nextState.entities.get('p')!.spaceId).toBe(formatInfSpaceId('I_INF', 1));

    // Replay round-trip parity over virtual infinity space
    const replay = buildReplayFromInputs(level, { mode: 'competitive', maxUndoCount: 10 }, [
      { type: 'move', direction: 'DOWN' },
      { type: 'move', direction: 'RIGHT' },
      { type: 'move', direction: 'RIGHT' },
      { type: 'move', direction: 'RIGHT' },
      { type: 'move', direction: 'LEFT' },
    ]);
    expect(verifyReplay(level, replay, { expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 } })).toMatchObject({
      valid: true,
    });
    expect(s1.accepted).toBe(true);

    // Ascending past maxContainmentDepth (4 -> 5) fails atomically with MAX_DEPTH_EXCEEDED
    let ascend = playerOut.nextState; // p at (3,2), b at (4,2) in __inf:I_INF:1
    for (let lvl = 2; lvl <= 4; lvl += 1) {
      const rUp = step(ascend, { type: 'move', direction: 'RIGHT' }); // pushes b -> lvl (3,2), p -> (4,2)
      expect(rUp.accepted).toBe(true);
      const rAsc = step(rUp.nextState, { type: 'move', direction: 'RIGHT' }); // pushes b -> (4,2), p -> lvl (3,2)
      expect(rAsc.accepted).toBe(true);
      expect(rAsc.nextState.entities.get('p')!.spaceId).toBe(formatInfSpaceId('I_INF', lvl));
      ascend = rAsc.nextState;
    }
    // At lvl=4, pushing b at (4,2) rightward attempts to ascend into lvl=5 > maxContainmentDepth (4)
    const overMax = step(ascend, { type: 'move', direction: 'RIGHT' });
    expect(overMax.accepted).toBe(false);
    expect(overMax.rejectedReason).toBe('MAX_DEPTH_EXCEEDED');
    expect(overMax.nextState).toBe(ascend);
  });

  it('EC-50: epsilon_box supports entering depth k>=2, persisting boxes, and exiting LIFO with replay parity', () => {
    const level = makeLevel(
      'ec-50',
      [makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('gp', 0, 1)] })],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'eps',
          kind: 'epsilon_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_EPS',
          color: 'teal',
        },
      ],
    );
    const inputs = [
      { type: 'move' as const, direction: 'RIGHT' as const }, // enter __eps:I_EPS:1 (0,1)
      { type: 'move' as const, direction: 'RIGHT' as const }, // enter core -> __eps:I_EPS:2 (0,1)
      { type: 'move' as const, direction: 'LEFT' as const }, // exit -> __eps:I_EPS:1 (0,1)
      { type: 'move' as const, direction: 'LEFT' as const }, // exit -> root (1,1)
      { type: 'move' as const, direction: 'LEFT' as const }, // root (0,1) solved!
    ];
    let st = mustInit(level, { mode: 'competitive', maxUndoCount: 10 });
    const r1 = step(st, inputs[0]!);
    expect(r1.nextState.entities.get('p')!.spaceId).toBe(formatEpsSpaceId('I_EPS', 1));
    expect(getActiveParentContext(r1.nextState)?.parentSpaceId).toBe('root');

    const r2 = step(r1.nextState, inputs[1]!);
    expect(r2.nextState.entities.get('p')!.spaceId).toBe(formatEpsSpaceId('I_EPS', 2));
    expect(r2.nextState.entities.get('p')!.containmentStack).toEqual(['I_EPS', '__eps_core:I_EPS:1']);
    expect(getActiveParentContext(r2.nextState)?.parentSpaceId).toBe(formatEpsSpaceId('I_EPS', 1));

    const r3 = step(r2.nextState, inputs[2]!);
    expect(r3.nextState.entities.get('p')!.spaceId).toBe(formatEpsSpaceId('I_EPS', 1));
    const r4 = step(r3.nextState, inputs[3]!);
    expect(r4.nextState.entities.get('p')!.spaceId).toBe('root');
    const r5 = step(r4.nextState, inputs[4]!);
    expect(r5.nextState.status).toBe('solved');

    const replay = buildReplayFromInputs(level, { mode: 'competitive', maxUndoCount: 10 }, inputs);
    expect(
      verifyReplay(level, replay, { expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 } }),
    ).toMatchObject({ valid: true, solved: true, moveCount: 5 });
    assertEventsValid(r5.events);
  });

  it('EC-51: MiniBoardView stays schema-valid when player is inside virtual __inf: or __eps: spaces', () => {
    const epsLevel = makeLevel(
      'ec-51-eps',
      [makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('gp', 0, 1)] })],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        { entityId: 'eps', kind: 'epsilon_box', spaceId: 'root', position: { x: 2, y: 1 }, instanceId: 'I_E', color: 'teal' },
      ],
    );
    const s1 = step(mustInit(epsLevel, { mode: 'competitive' }), { type: 'move', direction: 'RIGHT' }).nextState;
    const s2 = step(s1, { type: 'move', direction: 'RIGHT' }).nextState;
    const v1 = extractMiniBoardView(s1);
    const v2 = extractMiniBoardView(s2);
    expect(() => MiniBoardViewSchema.parse(v1)).not.toThrow();
    expect(() => MiniBoardViewSchema.parse(v2)).not.toThrow();
    expect(v1.activeSpaceIndex).toBe(0);
    expect(v2.playerDepth).toBe(2);
    expect(v2.parentContainerIndex).toBe(0); // maps virtual anchor back to base epsilon_box entity index

    // Virtual __inf: space also yields a schema-valid MiniBoardView mapped to the static base space.
    const infLevel = makeLevel(
      'ec-51-inf',
      [
        makeSpace('root', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['RIGHT'] }),
          goals: [makePlayerGoal('gp', 2, 1)],
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 4, y: 2 } },
        {
          entityId: 'inf',
          kind: 'infinity_box',
          spaceId: 'root',
          position: { x: 1, y: 2 },
          instanceId: 'I_INF',
          targetSpaceId: 'root',
          color: 'indigo',
        },
      ],
    );
    const infOut = step(mustInit(infLevel, { mode: 'competitive' }), {
      type: 'move',
      direction: 'RIGHT',
    }).nextState;
    expect(infOut.entities.get('p')!.spaceId).toBe(formatInfSpaceId('I_INF', 1));
    const vInf = extractMiniBoardView(infOut);
    expect(() => MiniBoardViewSchema.parse(vInf)).not.toThrow();
    expect(vInf.activeSpaceIndex).toBe(0);
  });
});
