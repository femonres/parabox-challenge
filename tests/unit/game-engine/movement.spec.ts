import { describe, expect, it } from 'vitest';
import { createInitialState, step } from '@parabox/game-engine';
import { assertStateMapsUnchanged, deepFreeze, snapshotEngineStateMaps } from './helpers/deep-freeze.js';
import { makeGoal, makeLevel, makePlayer, makeSolidBox, makeSpace } from './helpers/level-builders.js';

describe('movement.spec.ts — GR-01, GR-02 (EC-01..EC-05, EC-36)', () => {
  it('EC-01: moves Player onto an empty adjacent cell and increments moveCount/validMoveSeq by 1', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          goals: [makeGoal('g-1', 4, 4, 'player')],
        }),
      ],
      entities: [makePlayer('root', 1, 1)],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const snap = snapshotEngineStateMaps(s0);
    const res = step(s0, { type: 'move', direction: 'RIGHT' });

    assertStateMapsUnchanged(s0, snap);
    expect(res.accepted).toBe(true);
    expect(res.countsAsValidMove).toBe(true);
    expect(res.nextState.moveCount).toBe(1);
    expect(res.nextState.validMoveSeq).toBe(1);
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 2, y: 1 });
    expect(res.events).toHaveLength(1);
    expect(res.events[0]).toMatchObject({
      type: 'entity_moved',
      eventIndex: 0,
      stepDepth: 0,
      entityId: 'player-1',
      spaceId: 'root',
      fromPos: { x: 1, y: 1 },
      toPos: { x: 2, y: 1 },
      direction: 'RIGHT',
      cause: 'direct',
    });
    expect(res.stateHash).toBe(res.nextState.stateHash);
    expect(res.stateHash).not.toBe(s0.stateHash);
  });

  it('EC-02: rejects movement against a Wall atomically (BLOCKED_BY_WALL)', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          walls: [{ x: 2, y: 1 }],
          goals: [makeGoal('g-1', 4, 4, 'player')],
        }),
      ],
      entities: [makePlayer('root', 1, 1)],
    });

    const init = createInitialState(level, { mode: 'competitive' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const snap = snapshotEngineStateMaps(s0);
    const res = step(s0, { type: 'move', direction: 'RIGHT' });

    assertStateMapsUnchanged(s0, snap);
    expect(res.accepted).toBe(false);
    expect(res.countsAsValidMove).toBe(false);
    expect(res.rejectedReason).toBe('BLOCKED_BY_WALL');
    expect(res.nextState).toBe(s0);
    expect(res.stateHash).toBe(s0.stateHash);
    expect(res.events).toHaveLength(1);
    expect(res.events[0]).toMatchObject({
      type: 'action_rejected',
      actionType: 'move',
      reason: 'BLOCKED_BY_WALL',
      direction: 'RIGHT',
    });
  });

  it('EC-03: pushes a 3-box chain atomically in a single moveCount + 1 with causal stepDepth 0..3', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 7, 3, {
          goals: [makeGoal('g-1', 6, 1, 'box'), makeGoal('g-p', 6, 2, 'player')],
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeSolidBox('b1', 'root', 2, 1),
        makeSolidBox('b2', 'root', 3, 1),
        makeSolidBox('b3', 'root', 4, 1),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.countsAsValidMove).toBe(true);
    expect(res.nextState.moveCount).toBe(1);
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 2, y: 1 });
    expect(res.nextState.entities.get('b1')?.position).toEqual({ x: 3, y: 1 });
    expect(res.nextState.entities.get('b2')?.position).toEqual({ x: 4, y: 1 });
    expect(res.nextState.entities.get('b3')?.position).toEqual({ x: 5, y: 1 });

    const movedEvents = res.events.filter((e) => e.type === 'entity_moved');
    expect(movedEvents).toHaveLength(4);
    // Check causal resolution: stepDepth values cover 0, 1, 2, 3 and only player has cause "direct".
    const depths = movedEvents.map((e) => e.stepDepth).sort((a, b) => a - b);
    expect(depths).toEqual([0, 1, 2, 3]);
    expect(movedEvents.find((e) => e.entityId === 'player-1')?.cause).toBe('direct');
    expect(movedEvents.filter((e) => e.cause === 'pushed').map((e) => e.entityId).sort()).toEqual([
      'b1',
      'b2',
      'b3',
    ]);
  });

  it('EC-04: moving away from an adjacent box does not pull the box (no pulling)', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          goals: [makeGoal('g-1', 4, 1, 'player')],
        }),
      ],
      entities: [makeSolidBox('b1', 'root', 1, 1), makePlayer('root', 2, 1)],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const res = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(res.accepted).toBe(true);
    expect(res.nextState.entities.get('player-1')?.position).toEqual({ x: 3, y: 1 });
    expect(res.nextState.entities.get('b1')?.position).toEqual({ x: 1, y: 1 });
    expect(res.events).toHaveLength(1);
    expect(res.events[0]?.type).toBe('entity_moved');
  });

  it('EC-05: rejects movement out of rootSpace boundary with BLOCKED_BY_BOUNDARY', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          goals: [makeGoal('g-1', 4, 4, 'player')],
        }),
      ],
      entities: [makePlayer('root', 0, 2)],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const s0 = deepFreeze(init.state);
    const res = step(s0, { type: 'move', direction: 'LEFT' });
    expect(res.accepted).toBe(false);
    expect(res.rejectedReason).toBe('BLOCKED_BY_BOUNDARY');
    expect(res.nextState).toBe(s0);
    expect(res.events[0]).toMatchObject({
      type: 'action_rejected',
      reason: 'BLOCKED_BY_BOUNDARY',
    });
  });

  it('EC-36: loads SpecialTile placeholder and steps across it as deterministic no-op in MVP', () => {
    const level = makeLevel({
      spaces: [
        makeSpace('root', 5, 3, {
          goals: [makeGoal('g-1', 3, 1, 'box'), makeGoal('g-p', 2, 1, 'player')],
          specialTiles: [
            {
              tileId: 'tile-1',
              position: { x: 2, y: 1 },
              tileType: 'future_teleporter_placeholder',
              config: { enabled: false, target: 'none' },
            },
          ],
        }),
      ],
      entities: [makePlayer('root', 0, 1), makeSolidBox('b1', 'root', 1, 1)],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const r1 = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(r1.accepted).toBe(true);
    expect(r1.nextState.entities.get('b1')?.position).toEqual({ x: 2, y: 1 });
    expect(r1.nextState.status).toBe('playing');

    const r2 = step(deepFreeze(r1.nextState), { type: 'move', direction: 'RIGHT' });
    expect(r2.accepted).toBe(true);
    expect(r2.nextState.entities.get('player-1')?.position).toEqual({ x: 2, y: 1 });
    expect(r2.nextState.entities.get('b1')?.position).toEqual({ x: 3, y: 1 });
    expect(r2.nextState.status).toBe('solved');
  });
});
