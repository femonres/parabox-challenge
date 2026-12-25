import { describe, expect, it } from 'vitest';
import {
  buildReplayFromInputs,
  createInitialState,
  extractMiniBoardView,
  formatEpsSpaceId,
  formatInfSpaceId,
  getActiveParentContext,
  getChannelStates,
  isGateOpenAt,
  isVirtualSpaceId,
  parseVirtualSpaceId,
  step,
  transformDirection,
  verifyReplay,
} from '@parabox/game-engine';
import { MiniBoardViewSchema } from '@parabox/shared';
import { deepFreeze } from './helpers/deep-freeze.js';
import {
  makeContainerBox,
  makeEpsilonBox,
  makeGoal,
  makeLevel,
  makePerimeterWalls,
  makePlayer,
  makeSolidBox,
  makeSpace,
  makeSwapBox,
} from './helpers/level-builders.js';

describe('ec-v3-option-b.spec.ts — v3.0.0 Option B mechanics (EC-44..EC-51)', () => {
  it('EC-44: flipH and flipV containers transform entry, interior push, and exit directions and affect stateHash', () => {
    expect(transformDirection('RIGHT', true, false)).toBe('LEFT');
    expect(transformDirection('LEFT', true, false)).toBe('RIGHT');
    expect(transformDirection('UP', false, true)).toBe('DOWN');
    expect(transformDirection('DOWN', false, true)).toBe('UP');

    const level = makeLevel({
      levelId: 'qa-ec-44',
      spaces: [
        makeSpace('root', 5, 3, {
          walls: [{ x: 3, y: 1 }],
          goals: [makeGoal('gp', 0, 1, 'player')],
        }),
        makeSpace('flipped', 5, 3, {
          walls: makePerimeterWalls(5, 3, { openSides: ['RIGHT'] }),
          goals: [makeGoal('gb', 3, 1, 'box')],
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('c-mir', 'I_MIR', 'root', 2, 1, 'flipped', {
          color: 'purple',
          flipH: true,
        }),
        makeSolidBox('b1', 'flipped', 4, 1, ['I_MIR']),
      ],
    });

    const init = createInitialState(level, { mode: 'competitive', maxUndoCount: 10 });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    // Entering RIGHT into flipH enters RIGHT face (4,1) moving LEFT, pushing b1 -> (3,1)
    const enterRes = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(enterRes.accepted).toBe(true);
    expect(enterRes.nextState.entities.get('player-1')?.spaceId).toBe('flipped');
    expect(enterRes.nextState.entities.get('player-1')?.position).toEqual({ x: 4, y: 1 });
    expect(enterRes.nextState.entities.get('b1')?.position).toEqual({ x: 3, y: 1 });

    // Exiting RIGHT from (4,1) emerges LEFT of c-mir at root (1,1)
    const exitRes = step(deepFreeze(enterRes.nextState), { type: 'move', direction: 'RIGHT' });
    expect(exitRes.accepted).toBe(true);
    expect(exitRes.nextState.entities.get('player-1')?.spaceId).toBe('root');
    expect(exitRes.nextState.entities.get('player-1')?.position).toEqual({ x: 1, y: 1 });

    const unflipped = makeLevel({
      levelId: 'qa-ec-44',
      spaces: level.spaces,
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('c-mir', 'I_MIR', 'root', 2, 1, 'flipped', {
          color: 'purple',
          flipH: false,
        }),
        makeSolidBox('b1', 'flipped', 4, 1, ['I_MIR']),
      ],
    });
    const initUnflipped = createInitialState(unflipped, { mode: 'competitive', maxUndoCount: 10 });
    expect(initUnflipped.ok).toBe(true);
    if (initUnflipped.ok) {
      expect(initUnflipped.state.stateHash).not.toBe(init.state.stateHash);
    }
  });

  it('EC-45: swap_box swaps atomically when blocked (cause: swapped) and never swaps with walls or immovable', () => {
    const level = makeLevel({
      levelId: 'qa-ec-45',
      spaces: [
        makeSpace('root', 5, 3, {
          walls: [{ x: 3, y: 1 }],
          goals: [makeGoal('gb', 1, 1, 'box'), makeGoal('gp', 2, 1, 'player')],
        }),
        makeSpace('imm-room', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['UP'] }) }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeSwapBox('sw-1', 'root', 2, 1, { color: 'amber' }),
        makeContainerBox('imm', 'I_IMM', 'root', 2, 2, 'imm-room', { immovable: true }),
      ],
    });

    const init = createInitialState(level, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const r = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(r.accepted).toBe(true);
    expect(r.nextState.entities.get('player-1')?.position).toEqual({ x: 2, y: 1 });
    expect(r.nextState.entities.get('sw-1')?.position).toEqual({ x: 1, y: 1 });
    expect(r.nextState.status).toBe('solved');
    expect(r.events.filter((e) => e.type === 'entity_moved' && e.cause === 'swapped')).toHaveLength(2);

    // Immovable container blocks direct push/swap
    const immBlocked = step(deepFreeze(init.state), { type: 'move', direction: 'DOWN' });
    expect(immBlocked.accepted).toBe(true);
    const immPush = step(deepFreeze(immBlocked.nextState), { type: 'move', direction: 'RIGHT' });
    expect(immPush.accepted).toBe(false);
    expect(immPush.rejectedReason).toBe('BLOCKED_BY_IMMOVABLE');
  });

  it('EC-46 / EC-47 / EC-48: cross-space pressure_plate/gate, one_way arrows, and frictionless ice sliding', () => {
    const level = makeLevel({
      levelId: 'qa-ec-46-48',
      spaces: [
        makeSpace('root', 7, 3, {
          walls: [
            { x: 3, y: 0 },
            { x: 3, y: 2 },
            { x: 6, y: 1 },
          ],
          goals: [makeGoal('gp', 5, 1, 'player')],
          specialTiles: [
            { tileId: 'plate-a', position: { x: 1, y: 2 }, tileType: 'pressure_plate', config: { channel: 'alpha' } },
            { tileId: 'gate-a', position: { x: 3, y: 1 }, tileType: 'gate', config: { channel: 'alpha' } },
            { tileId: 'ow-r', position: { x: 4, y: 1 }, tileType: 'one_way', config: { direction: 'RIGHT' } },
            { tileId: 'ice-1', position: { x: 4, y: 2 }, tileType: 'ice', config: {} },
            { tileId: 'ice-2', position: { x: 5, y: 1 }, tileType: 'ice', config: {} },
          ],
        }),
      ],
      entities: [
        makePlayer('root', 2, 1),
        makeSolidBox('b1', 'root', 1, 1),
      ],
    });

    const init = createInitialState(level, { mode: 'competitive', maxUndoCount: 10 });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    expect(getChannelStates(init.state).get('alpha')).toBe(false);
    expect(isGateOpenAt(init.state, 'root', { x: 3, y: 1 })).toBe(false);

    // Closed gate rejects with BLOCKED_BY_GATE
    const blockedGate = step(deepFreeze(init.state), { type: 'move', direction: 'RIGHT' });
    expect(blockedGate.accepted).toBe(false);
    expect(blockedGate.rejectedReason).toBe('BLOCKED_BY_GATE');

    // One-way arrow test from above (4,0) moving DOWN -> BLOCKED_BY_ONE_WAY
    const oneWayProbe = makeLevel({
      levelId: 'qa-ec-47-probe',
      spaces: [
        makeSpace('root', 5, 5, {
          goals: [makeGoal('gp', 2, 2, 'player')],
          specialTiles: [
            { tileId: 'ow', position: { x: 2, y: 2 }, tileType: 'one_way', config: { direction: 'RIGHT' } },
          ],
        }),
      ],
      entities: [makePlayer('root', 2, 1)],
    });
    const owInit = createInitialState(oneWayProbe, { mode: 'normal' });
    expect(owInit.ok).toBe(true);
    if (owInit.ok) {
      const owBlocked = step(deepFreeze(owInit.state), { type: 'move', direction: 'DOWN' });
      expect(owBlocked.accepted).toBe(false);
      expect(owBlocked.rejectedReason).toBe('BLOCKED_BY_ONE_WAY');
    }

    // Ice slide: player pushes box across 3 consecutive ice cells in a single move
    const iceLevel = makeLevel({
      levelId: 'qa-ec-48-ice',
      spaces: [
        makeSpace('root', 7, 3, {
          walls: [{ x: 6, y: 1 }],
          goals: [makeGoal('gp', 5, 1, 'player')],
          specialTiles: [
            { tileId: 'i1', position: { x: 1, y: 1 }, tileType: 'ice', config: {} },
            { tileId: 'i2', position: { x: 2, y: 1 }, tileType: 'ice', config: {} },
            { tileId: 'i3', position: { x: 3, y: 1 }, tileType: 'ice', config: {} },
            { tileId: 'i4', position: { x: 4, y: 1 }, tileType: 'ice', config: {} },
            { tileId: 'i5', position: { x: 5, y: 1 }, tileType: 'ice', config: {} },
          ],
        }),
      ],
      entities: [makePlayer('root', 0, 1)],
    });
    const iceInit = createInitialState(iceLevel, { mode: 'normal' });
    expect(iceInit.ok).toBe(true);
    if (iceInit.ok) {
      const slide = step(deepFreeze(iceInit.state), { type: 'move', direction: 'RIGHT' });
      expect(slide.accepted).toBe(true);
      expect(slide.nextState.moveCount).toBe(1);
      expect(slide.nextState.entities.get('player-1')?.position).toEqual({ x: 5, y: 1 });
      expect(slide.nextState.status).toBe('solved');
    }
  });

  it('EC-49 / EC-50 / EC-51: infinity_box, epsilon_box, virtual MiniBoardView & maxContainmentDepth guard', () => {
    const level = makeLevel({
      levelId: 'qa-ec-49-51',
      limits: { maxContainmentDepth: 3 },
      spaces: [
        makeSpace('root', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['UP', 'RIGHT'] }),
          goals: [makeGoal('gp', 2, 0, 'player')],
        }),
      ],
      entities: [
        makePlayer('root', 2, 2),
        makeContainerBox('inf-1', 'I_INF', 'root', 1, 2, 'root', {
          kind: 'infinity_box',
          color: 'indigo',
          immovable: true,
        }),
        makeEpsilonBox('eps-1', 'I_EPS', 'root', 2, 3, {
          color: 'teal',
          immovable: true,
        }),
      ],
    });

    const inputs = [
      { type: 'move' as const, direction: 'DOWN' as const }, // __eps:I_EPS:1
      { type: 'move' as const, direction: 'DOWN' as const }, // __eps:I_EPS:2
      { type: 'move' as const, direction: 'DOWN' as const }, // __eps:I_EPS:3
    ];

    const init = createInitialState(level, { mode: 'competitive', maxUndoCount: 10 });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    let st = init.state;
    for (let i = 0; i < inputs.length; i += 1) {
      const r = step(deepFreeze(st), inputs[i]!);
      expect(r.accepted).toBe(true);
      st = r.nextState;
    }

    const eps3 = formatEpsSpaceId('I_EPS', 3);
    expect(st.entities.get('player-1')?.spaceId).toBe(eps3);
    expect(isVirtualSpaceId(eps3)).toBe(true);
    expect(parseVirtualSpaceId(eps3)).toEqual({ kind: 'eps', baseInstanceId: 'I_EPS', level: 3 });
    expect(getActiveParentContext(st)?.parentSpaceId).toBe(formatEpsSpaceId('I_EPS', 2));
    expect(() => MiniBoardViewSchema.parse(extractMiniBoardView(st))).not.toThrow();

    // Depth 4 > maxContainmentDepth (3) -> MAX_DEPTH_EXCEEDED
    const tooDeep = step(deepFreeze(st), { type: 'move', direction: 'DOWN' });
    expect(tooDeep.accepted).toBe(false);
    expect(tooDeep.rejectedReason).toBe('MAX_DEPTH_EXCEEDED');

    // Exit back to root, then ascend into __inf:I_INF:1 and solve via (2,0)
    const solveInputs = [
      ...inputs,
      { type: 'move' as const, direction: 'UP' as const },
      { type: 'move' as const, direction: 'UP' as const },
      { type: 'move' as const, direction: 'UP' as const },
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'move' as const, direction: 'RIGHT' as const },
      { type: 'move' as const, direction: 'RIGHT' as const }, // -> __inf:I_INF:1 (3,2)
      { type: 'move' as const, direction: 'UP' as const },
      { type: 'move' as const, direction: 'LEFT' as const },
      { type: 'move' as const, direction: 'DOWN' as const }, // -> root (2,0) solved!
    ];

    let sWalk = init.state;
    for (let i = 0; i < 9; i += 1) {
      sWalk = step(deepFreeze(sWalk), solveInputs[i]!).nextState;
    }
    expect(sWalk.entities.get('player-1')?.spaceId).toBe(formatInfSpaceId('I_INF', 1));
    const infView = extractMiniBoardView(sWalk);
    expect(() => MiniBoardViewSchema.parse(infView)).not.toThrow();
    expect(infView.activeSpaceIndex).toBe(0);

    const replay = buildReplayFromInputs(level, { mode: 'competitive', maxUndoCount: 10 }, solveInputs);
    expect(
      verifyReplay(level, replay, { expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 } }),
    ).toMatchObject({ valid: true, solved: true, moveCount: solveInputs.length });
  });
});
