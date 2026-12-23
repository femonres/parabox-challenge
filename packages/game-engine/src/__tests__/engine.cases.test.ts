import {
  EngineEventSchema,
  MiniBoardUpdateSchema,
  MiniBoardViewSchema,
  ReplayVerificationResultSchema,
} from '@parabox/shared';
import { describe, expect, it } from 'vitest';
import {
  buildReplayFromInputs,
  computeBoardHash,
  computeStateHash,
  createInitialState,
  diffMiniBoardView,
  extractMiniBoardView,
  step,
  validateLevel,
  verifyReplay,
  type EngineState,
} from '../index.js';
import {
  ALL_OPEN,
  deepFreeze,
  makeBoxGoal,
  makeColoredGoal,
  makeLevel,
  makeOpenings,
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

describe('Engine edge-case catalog EC-01..EC-36', () => {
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
      [makeSpace('root', 7, 3, { goals: [makeBoxGoal('g1', 6, 1)] })],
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
        makeSpace('root', 6, 3, { goals: [makeBoxGoal('g1', 5, 1)] }),
        makeSpace('inner', 3, 3),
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
          openings: makeOpenings({ LEFT: true }),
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

  it('EC-07: blocked container with LEFT opening lets player enter central cell', () => {
    const level = makeLevel(
      'ec-07',
      [
        makeSpace('root', 4, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 0, 1)] }),
        makeSpace('inner', 5, 5),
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
          openings: makeOpenings({ LEFT: true }),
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
        makeSpace('inner', 5, 3, { goals: [makeBoxGoal('g1', 4, 1)] }),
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
          openings: makeOpenings({ LEFT: true }),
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
        makeSpace('inner', 5, 3, { walls: [{ x: 1, y: 1 }] }),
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
          openings: makeOpenings({ LEFT: true }),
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

  it('EC-10: blocked container without opening on entry side rejects with OPENING_MISSING', () => {
    const level = makeLevel(
      'ec-10',
      [
        makeSpace('root', 4, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 0, 1)] }),
        makeSpace('inner', 3, 3),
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
          openings: makeOpenings({ RIGHT: true }),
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
        makeSpace('root', 5, 3, { walls: [{ x: 4, y: 1 }] }),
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
          openings: ALL_OPEN,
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
          openings: ALL_OPEN,
          color: 'red',
        },
        {
          entityId: 'blueR',
          kind: 'recursive_box',
          spaceId: 'root',
          position: { x: 2, y: 2 },
          instanceId: 'I_BLUE',
          targetSpaceId: 's2',
          openings: ALL_OPEN,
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
    expect(r4.nextState.goalProgress.satisfiedRequired).toBe(2);
    expect(r4.nextState.status).toBe('solved');
    assertEventsValid(r4.events);
  });

  it('EC-13: exiting through right central opening places player outside container and pops stack', () => {
    const level = makeLevel(
      'ec-13',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] }),
        makeSpace('inner', 3, 3),
      ],
      [
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          openings: makeOpenings({ RIGHT: true }),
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

  it('EC-14: exiting from non-central edge cell is rejected', () => {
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
          openings: ALL_OPEN,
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
    expect(r.accepted).toBe(false);
    expect(r.rejectedReason).toBe('OPENING_NOT_CENTERED_OR_EVEN_SIDE');
    assertEventsValid(r.events);
  });

  it('EC-15: exiting through side with opening disabled rejects with OPENING_MISSING', () => {
    const level = makeLevel(
      'ec-15',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] }),
        makeSpace('inner', 3, 3),
      ],
      [
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          openings: makeOpenings({ LEFT: true }),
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
    expect(r.rejectedReason).toBe('OPENING_MISSING');
    assertEventsValid(r.events);
  });

  it('EC-16: exiting into a wall rejects with BLOCKED_BY_WALL', () => {
    const level = makeLevel(
      'ec-16',
      [
        makeSpace('root', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 0, 1)] }),
        makeSpace('inner', 3, 3),
      ],
      [
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          openings: makeOpenings({ RIGHT: true }),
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
        makeSpace('root', 6, 3, { goals: [makeBoxGoal('g1', 4, 1)] }),
        makeSpace('inner', 3, 3),
      ],
      [
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'inner',
          openings: makeOpenings({ RIGHT: true }),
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
          goals: [makeBoxGoal('g1', 5, 1)],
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
          openings: ALL_OPEN,
          color: null,
        },
        {
          entityId: 'inst2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 3 },
          instanceId: 'I_2',
          targetSpaceId: 'shared',
          openings: ALL_OPEN,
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
    const r1 = step(s0, { type: 'move', direction: 'RIGHT' }); // enter I_1 -> (0,1) shared
    expect(r1.nextState.entities.get('p')!.containmentStack).toEqual(['I_1']);
    const r2 = step(r1.nextState, { type: 'move', direction: 'RIGHT' }); // push c to (2,1) shared
    expect(r2.nextState.entities.get('c')!.position).toEqual({ x: 2, y: 1 });
    // Both I_1 and I_2 reference the same logical space 'shared'.
    expect(r2.nextState.entities.get('inst1')!.targetSpaceId).toBe('shared');
    expect(r2.nextState.entities.get('inst2')!.targetSpaceId).toBe('shared');
    const r3 = step(r2.nextState, { type: 'move', direction: 'LEFT' }); // (1,1) -> (0,1) shared
    expect(r3.accepted).toBe(true);
    expect(r3.nextState.entities.get('p')!.spaceId).toBe('shared');
    expect(r3.nextState.entities.get('p')!.position).toEqual({ x: 0, y: 1 });
    const r4 = step(r3.nextState, { type: 'move', direction: 'LEFT' }); // exit LEFT via I_1 -> (1,1) root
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
          openings: ALL_OPEN,
          color: null,
        },
        {
          entityId: 'inst2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 5, y: 3 },
          instanceId: 'I_2',
          targetSpaceId: 'shared',
          openings: ALL_OPEN,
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
    // Simulate container moved externally while player holds stack [I_1].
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
        makeSpace('root', 6, 5, { goals: [makeBoxGoal('g1', 3, 3)] }),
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
          openings: ALL_OPEN,
          color: null,
        },
        {
          entityId: 'inst2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 3 },
          instanceId: 'I_2',
          targetSpaceId: 'shared',
          openings: ALL_OPEN,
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
          openings: ALL_OPEN,
          color: null,
        },
        {
          entityId: 'inst2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 3 },
          instanceId: 'I_2',
          targetSpaceId: 'shared',
          openings: ALL_OPEN,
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
          openings: ALL_OPEN,
          color: null,
        },
        {
          entityId: 'boxB',
          kind: 'container_box',
          spaceId: 'spaceA',
          position: { x: 2, y: 1 },
          instanceId: 'I_B',
          targetSpaceId: 'spaceB',
          openings: ALL_OPEN,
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
          openings: makeOpenings({ LEFT: true }),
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

  it('EC-24: circular push cycle (A -> B -> enters B -> pushes A) aborts atomically with CYCLE_DETECTED', () => {
    const level = makeLevel(
      'ec-24',
      [
        makeSpace('sR', 5, 3, { walls: [{ x: 3, y: 1 }], goals: [makePlayerGoal('g1', 4, 1)] }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'sR', position: { x: 1, y: 1 } },
        {
          entityId: 'R',
          kind: 'recursive_box',
          spaceId: 'sR',
          position: { x: 2, y: 1 },
          instanceId: 'I_R',
          targetSpaceId: 'sR',
          openings: makeOpenings({ LEFT: true }),
          color: null,
        },
        { entityId: 'c', kind: 'solid_box', spaceId: 'sR', position: { x: 0, y: 1 } },
      ],
    );
    // Player -> right pushes R (blocked by wall at 3,1) -> enters R at (0,1) -> pushes c RIGHT -> pushes player RIGHT (activePushKeys!) -> CYCLE_DETECTED!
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
          openings: makeOpenings({ LEFT: true }),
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
      // Step back to (1,1) to prepare next entry into R.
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
      [makeSpace('root', 15, 3, { goals: [makeBoxGoal('g1', 14, 1)] })],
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

  it('EC-27: combined required goals (external + nested) + optional goal compute exact progressBps', () => {
    const level = makeLevel(
      'ec-27',
      [
        makeSpace('root', 6, 4, {
          walls: [{ x: 4, y: 2 }],
          goals: [makeBoxGoal('gExt', 3, 1, true), makeBoxGoal('gOpt', 5, 3, false)],
        }),
        makeSpace('inner', 5, 3, {
          goals: [makeColoredGoal('gIn', 2, 1, 'red', true)],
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
          openings: makeOpenings({ LEFT: true }),
          color: null,
        },
        { entityId: 'rBox', kind: 'colored_box', spaceId: 'inner', position: { x: 1, y: 1 }, color: 'red' },
      ],
    );
    let t = mustInit(level);
    t = step(t, { type: 'move', direction: 'RIGHT' }).nextState; // b1 -> (3,1) satisfies gExt
    expect(t.goalProgress.progressBps).toBe(5000);
    expect(t.status).toBe('playing');
    t = step(t, { type: 'move', direction: 'DOWN' }).nextState; // p -> (2,2)
    t = step(t, { type: 'move', direction: 'RIGHT' }).nextState; // enter cont -> (0,1) inner
    const solveStep = step(t, { type: 'move', direction: 'RIGHT' }); // push rBox -> (2,1) satisfies gIn
    expect(solveStep.nextState.goalProgress.satisfiedRequired).toBe(2);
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

    // Custom room maxUndoCount = 3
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
    // 26 toggling moves + 2 undos + 4 moves to (4,0) => 30 valid moves, 2 undos, solved!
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

  it('EC-32: visual/metadata differences (title, executionTimeMs) do not affect stateHash', () => {
    const levelA = makeLevel(
      'ec-32',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
      { title: 'Theme Blue', defaultTimeLimitMs: 60_000 },
    );
    const levelB = makeLevel(
      'ec-32',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] })],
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

  it('EC-33: validateLevel catches invalid levels across GR-09 rules 1..6', () => {
    const baseSpace = makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] });

    // 0 players
    expect(
      validateLevel(
        makeLevel('v-0p', [baseSpace], [{ entityId: 'b', kind: 'solid_box', spaceId: 'root', position: { x: 1, y: 1 } }]),
      ).errors.some((e) => e.rule === 1 && e.code === 'PLAYER_COUNT_INVALID'),
    ).toBe(true);

    // 2 players
    expect(
      validateLevel(
        makeLevel('v-2p', [baseSpace], [
          { entityId: 'p1', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
          { entityId: 'p2', kind: 'player', spaceId: 'root', position: { x: 2, y: 1 } },
        ]),
      ).errors.some((e) => e.rule === 1 && e.code === 'PLAYER_COUNT_INVALID'),
    ).toBe(true);

    // Dangling targetSpaceId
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
            openings: ALL_OPEN,
            color: null,
          },
        ]),
      ).errors.some((e) => e.rule === 2 && e.code === 'INVALID_SPACE_REFERENCE'),
    ).toBe(true);

    // Duplicate IDs
    expect(
      validateLevel(
        makeLevel('v-dup', [baseSpace], [
          { entityId: 'dup', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
          { entityId: 'dup', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 1 } },
        ]),
      ).errors.some((e) => e.rule === 3 && e.code === 'DUPLICATE_ID'),
    ).toBe(true);

    // Opening on even side (4x5 with UP opening)
    expect(
      validateLevel(
        makeLevel(
          'v-even',
          [baseSpace, makeSpace('even', 4, 5)],
          [
            { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
            {
              entityId: 'c',
              kind: 'container_box',
              spaceId: 'root',
              position: { x: 2, y: 1 },
              instanceId: 'I_1',
              targetSpaceId: 'even',
              openings: makeOpenings({ UP: true }),
              color: null,
            },
          ],
        ),
      ).errors.some((e) => e.rule === 4 && e.code === 'EVEN_SIDE_WITH_OPENING'),
    ).toBe(true);

    // 0 required goals
    expect(
      validateLevel(
        makeLevel(
          'v-nogoal',
          [makeSpace('root', 5, 3, { goals: [makePlayerGoal('opt', 4, 1, false)] })],
          [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
        ),
      ).errors.some((e) => e.rule === 5 && e.code === 'NO_REQUIRED_GOALS'),
    ).toBe(true);

    // Acyclic depth 17 > 16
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
        openings: ALL_OPEN,
        color: null,
      })),
    ];
    expect(
      validateLevel(makeLevel('v-deep', deepSpaces, deepEntities)).errors.some(
        (e) => e.rule === 6 && e.code === 'MAX_DEPTH_EXCEEDED',
      ),
    ).toBe(true);

    // Grid width 33 > 32
    expect(
      validateLevel(
        makeLevel(
          'v-grid',
          [makeSpace('root', 33, 10, { goals: [makePlayerGoal('g', 4, 1)] })],
          [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
        ),
      ).errors.some((e) => e.rule === 6 && e.code === 'GRID_SIZE_EXCEEDED'),
    ).toBe(true);

    // 257 entities in one space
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
          openings: ALL_OPEN,
          color: null,
        },
        {
          entityId: 'toA',
          kind: 'recursive_box',
          spaceId: 'B',
          position: { x: 2, y: 1 },
          instanceId: 'I_A',
          targetSpaceId: 'A',
          openings: ALL_OPEN,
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
          openings: ALL_OPEN,
          color: null,
        },
      ],
    );
    const s0 = mustInit(level, { mode: 'competitive' });
    const v0 = extractMiniBoardView(s0);
    expect(() => MiniBoardViewSchema.parse(v0)).not.toThrow();
    expect(v0.activeSpaceIndex).toBe(1); // 'root' = 0, 's1' = 1
    expect(v0.playerDepth).toBe(1);
    expect(v0.entities).toHaveLength(2); // only p and b inside s1
    expect(diffMiniBoardView(v0, v0)).toBeNull();

    const s1 = step(s0, { type: 'move', direction: 'RIGHT' }).nextState;
    const v1 = extractMiniBoardView(s1);
    const patch = diffMiniBoardView(v0, v1);
    expect(patch).not.toBeNull();
    expect(() => MiniBoardUpdateSchema.parse(patch)).not.toThrow();
    expect(patch && 'updated' in patch).toBe(true);
    if (patch && 'updated' in patch) {
      expect(patch.updated).toHaveLength(1); // only player moved; box b omitted
      expect(patch.removedEntityIndices).toEqual([]);
    }
    expect(JSON.stringify(patch).length).toBeLessThan(160);

    // Root focus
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
});
