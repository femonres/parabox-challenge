import { describe, expect, it } from 'vitest';
import { validateLevel } from '@parabox/game-engine';
import {
  makeColoredBox,
  makeContainerBox,
  makeGoal,
  makeLevel,
  makePerimeterWalls,
  makePlayer,
  makeSolidBox,
  makeSpace,
} from './helpers/level-builders.js';

describe('level-validator.spec.ts — GR-09, GR-03, GR-06 (EC-33, EC-34, v2.0.0 rules & warnings)', () => {
  it('EC-33 Rule 1: rejects 0 players and 2 players with PLAYER_COUNT_INVALID', () => {
    const noPlayer = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          goals: [makeGoal('g1', 1, 1, 'box'), makeGoal('gp', 4, 4, 'player')],
        }),
      ],
      entities: [makeSolidBox('b1', 'root', 2, 2)],
    });
    const r0 = validateLevel(noPlayer);
    expect(r0.valid).toBe(false);
    expect(r0.errors.some((e) => e.rule === 1 && e.code === 'PLAYER_COUNT_INVALID')).toBe(true);

    const twoPlayers = makeLevel({
      spaces: [makeSpace('root', 5, 5, { goals: [makeGoal('g1', 4, 4, 'player')] })],
      entities: [
        makePlayer('root', 1, 1, { entityId: 'p1' }),
        makePlayer('root', 2, 2, { entityId: 'p2' }),
      ],
    });
    const r2 = validateLevel(twoPlayers);
    expect(r2.valid).toBe(false);
    expect(r2.errors.some((e) => e.rule === 1 && e.code === 'PLAYER_COUNT_INVALID')).toBe(true);
  });

  it('EC-33 Rule 2: rejects dangling rootSpaceId, entity.spaceId, targetSpaceId and unknown stack instanceId', () => {
    const dangling = makeLevel({
      rootSpaceId: 'missing-root',
      spaces: [makeSpace('root', 5, 5, { goals: [makeGoal('g1', 4, 4, 'player')] })],
      entities: [
        makePlayer('missing-space', 1, 1, { initialContainmentStack: ['missing-inst'] }),
        makeContainerBox('c1', 'I_1', 'root', 2, 2, 'missing-target'),
      ],
    });
    const res = validateLevel(dangling);
    expect(res.valid).toBe(false);
    expect(res.errors.filter((e) => e.rule === 2 && e.code === 'INVALID_SPACE_REFERENCE').length).toBe(3);
    expect(res.errors.some((e) => e.rule === 2 && e.code === 'INVALID_INSTANCE_REFERENCE')).toBe(true);
  });

  it('EC-33 Rule 3: rejects duplicate IDs, entity overlaps, entities on walls and out-of-bounds walls', () => {
    const invalid = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          walls: [
            { x: 1, y: 1 },
            { x: 1, y: 1 },
            { x: 9, y: 9 },
          ],
          goals: [makeGoal('g1', 4, 4, 'box'), makeGoal('gp', 0, 0, 'player')],
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeSolidBox('b1', 'root', 2, 2),
        makeSolidBox('b1', 'root', 2, 2),
      ],
    });
    const res = validateLevel(invalid);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.rule === 3 && e.code === 'DUPLICATE_ID')).toBe(true);
    expect(res.errors.some((e) => e.rule === 3 && e.code === 'ENTITY_OVERLAP')).toBe(true);
    expect(res.errors.some((e) => e.rule === 3 && e.code === 'DUPLICATE_WALL')).toBe(true);
    expect(res.errors.some((e) => e.rule === 3 && e.code === 'OUT_OF_BOUNDS')).toBe(true);
    expect(res.errors.some((e) => e.rule === 1 && e.code === 'PLAYER_POSITION_INVALID')).toBe(true);
  });

  it('EC-33 Rule 4 (v2.0.0): rejects fully walled target space (NO_OPEN_BORDER_CELLS) and warns on exit-only openings (CONTAINER_EXIT_ONLY_NO_CENTRAL_ENTRY)', () => {
    const sealed = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, { goals: [makeGoal('g1', 4, 4, 'player')] }),
        makeSpace('sealed', 5, 5, { walls: makePerimeterWalls(5, 5) }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('c-sealed', 'I_S', 'root', 2, 2, 'sealed'),
      ],
    });
    const rSealed = validateLevel(sealed);
    expect(rSealed.valid).toBe(false);
    expect(rSealed.errors.some((e) => e.rule === 4 && e.code === 'NO_OPEN_BORDER_CELLS')).toBe(true);

    // 5x5 with lateral gaps (1,0) & (3,0) and central (2,0) walled -> valid with warning CONTAINER_EXIT_ONLY_NO_CENTRAL_ENTRY
    const exitOnly = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, { goals: [makeGoal('g1', 4, 4, 'player')] }),
        makeSpace('s-exit-only', 5, 5, {
          walls: makePerimeterWalls(5, 5, {
            openCells: [
              { x: 1, y: 0 },
              { x: 3, y: 0 },
            ],
          }),
        }),
      ],
      entities: [
        makePlayer('root', 1, 1),
        makeContainerBox('c-exit', 'I_E', 'root', 2, 2, 's-exit-only'),
      ],
    });
    const rWarn = validateLevel(exitOnly);
    expect(rWarn.valid).toBe(true);
    expect(
      rWarn.warnings.some((w) => w.rule === 4 && w.code === 'CONTAINER_EXIT_ONLY_NO_CENTRAL_ENTRY'),
    ).toBe(true);
  });

  it('EC-33 Rule 5 (v2.0.0): enforces mandatory single Player Goal, color compatibility, and non-conflicting required goals', () => {
    const noRequired = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          goals: [makeGoal('g-opt', 2, 2, 'player', { required: false })],
        }),
      ],
      entities: [makePlayer('root', 1, 1)],
    });
    expect(validateLevel(noRequired).errors.some((e) => e.rule === 5 && e.code === 'NO_REQUIRED_GOALS')).toBe(true);

    const missingPlayerGoal = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          goals: [makeGoal('g-box', 3, 2, 'box', { required: true })],
        }),
      ],
      entities: [makePlayer('root', 1, 2), makeSolidBox('b1', 'root', 2, 2)],
    });
    expect(
      validateLevel(missingPlayerGoal).errors.some(
        (e) => e.rule === 5 && e.code === 'MISSING_REQUIRED_PLAYER_GOAL',
      ),
    ).toBe(true);

    const multiplePlayerGoals = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          goals: [
            makeGoal('gp-1', 3, 2, 'player', { required: true }),
            makeGoal('gp-2', 4, 2, 'player', { required: true }),
          ],
        }),
      ],
      entities: [makePlayer('root', 1, 2)],
    });
    expect(
      validateLevel(multiplePlayerGoals).errors.some(
        (e) => e.rule === 5 && e.code === 'MULTIPLE_REQUIRED_PLAYER_GOALS',
      ),
    ).toBe(true);

    const badGoals = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, {
          goals: [
            makeGoal('g-missing-color', 2, 1, 'colored', { requiredColor: null, required: true }),
            makeGoal('g-no-red-box', 2, 2, 'colored', { requiredColor: 'red', required: true }),
            makeGoal('g-conflict-1', 3, 3, 'player', { required: true }),
            makeGoal('g-conflict-2', 3, 3, 'box', { required: true }),
          ],
        }),
      ],
      entities: [makePlayer('root', 1, 1), makeColoredBox('b-blue', 'root', 4, 1, 'blue')],
    });
    const res = validateLevel(badGoals);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.rule === 5 && e.code === 'MISSING_GOAL_COLOR')).toBe(true);
    expect(res.errors.some((e) => e.rule === 5 && e.code === 'GOAL_UNSATISFIABLE_NO_ENTITY')).toBe(true);
    expect(res.errors.some((e) => e.rule === 5 && e.code === 'CONFLICTING_REQUIRED_GOALS')).toBe(true);
  });

  it('EC-33 Rule 6: enforces EngineLimits (33x10, >64 spaces, 257 entities/space, acyclic depth 17) & initialContainmentStack chain', () => {
    const oversized = makeLevel({
      spaces: [makeSpace('root', 33, 10, { goals: [makeGoal('g1', 5, 5, 'player')] })],
      entities: [makePlayer('root', 1, 1)],
    });
    expect(validateLevel(oversized).errors.some((e) => e.rule === 6 && e.code === 'GRID_SIZE_EXCEEDED')).toBe(true);

    const manyBoxes = Array.from({ length: 256 }, (_, i) =>
      makeSolidBox(`b-${i}`, 'root', (i + 1) % 32, Math.floor((i + 1) / 32)),
    );
    const crowded = makeLevel({
      spaces: [
        makeSpace('root', 32, 32, {
          goals: [makeGoal('g1', 31, 31, 'box'), makeGoal('gp', 30, 31, 'player')],
        }),
      ],
      entities: [makePlayer('root', 0, 0), ...manyBoxes],
    });
    expect(
      validateLevel(crowded).errors.some((e) => e.rule === 6 && e.code === 'ENTITIES_PER_SPACE_EXCEEDED'),
    ).toBe(true);

    const spaces65 = Array.from({ length: 65 }, (_, i) =>
      makeSpace(`s-${i}`, 3, 3, {
        goals: i === 0 ? [makeGoal('g1', 2, 2, 'player')] : [],
      }),
    );
    const tooManySpaces = makeLevel({
      rootSpaceId: 's-0',
      spaces: spaces65,
      entities: [makePlayer('s-0', 0, 0)],
    });
    expect(
      validateLevel(tooManySpaces).errors.some((e) => e.rule === 6 && e.code === 'SPACE_COUNT_EXCEEDED'),
    ).toBe(true);

    const deepSpaces = Array.from({ length: 18 }, (_, i) =>
      makeSpace(`d-${i}`, 3, 3, {
        walls: i > 0 ? makePerimeterWalls(3, 3, { openSides: ['LEFT'] }) : [],
        goals: i === 0 ? [makeGoal('g1', 2, 2, 'player')] : [],
      }),
    );
    const deepContainers = Array.from({ length: 17 }, (_, i) =>
      makeContainerBox(`c-${i}`, `I_${i}`, `d-${i}`, 1, 1, `d-${i + 1}`),
    );
    const tooDeep = makeLevel({
      rootSpaceId: 'd-0',
      spaces: deepSpaces,
      entities: [makePlayer('d-0', 0, 0), ...deepContainers],
    });
    const deepRes = validateLevel(tooDeep);
    expect(deepRes.valid).toBe(false);
    expect(deepRes.errors.some((e) => e.rule === 6 && e.code === 'MAX_DEPTH_EXCEEDED')).toBe(true);

    const badChain = makeLevel({
      spaces: [
        makeSpace('root', 5, 5, { goals: [makeGoal('g1', 4, 4, 'player')] }),
        makeSpace('s-a', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }) }),
        makeSpace('s-b', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['LEFT'] }) }),
      ],
      entities: [
        makeContainerBox('ca', 'I_A', 'root', 1, 1, 's-a'),
        makeContainerBox('cb', 'I_B', 'root', 2, 1, 's-b'),
        makePlayer('s-b', 1, 1, { initialContainmentStack: ['I_A'] }),
      ],
    });
    expect(
      validateLevel(badChain).errors.some((e) => e.rule === 6 && e.code === 'INVALID_CONTAINMENT_STACK'),
    ).toBe(true);
  });

  it('EC-34 + Rule 6 & Rule 7: accepts valid structural cycle A <-> B and emits SHARED_SPACE_SPAWN_WITHOUT_STACK + ALREADY_SOLVED_AT_START warnings', () => {
    const cyclicAndWarnings = makeLevel({
      rootSpaceId: 's-a',
      spaces: [
        makeSpace('s-a', 5, 5, { goals: [makeGoal('g1', 2, 2, 'player')] }),
        makeSpace('s-b', 5, 5, {
          walls: makePerimeterWalls(5, 5, { openSides: ['UP', 'DOWN', 'LEFT', 'RIGHT'] }),
        }),
      ],
      entities: [
        makePlayer('s-a', 2, 2),
        makeContainerBox('ca-to-b', 'I_AB', 's-a', 1, 1, 's-b', { kind: 'recursive_box' }),
        makeContainerBox('cb-to-a-1', 'I_BA_1', 's-b', 1, 1, 's-a', { kind: 'recursive_box' }),
        makeContainerBox('cb-to-a-2', 'I_BA_2', 's-b', 3, 1, 's-a', { kind: 'recursive_box' }),
      ],
    });

    const res = validateLevel(cyclicAndWarnings);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.metrics.cyclicSpaceIds).toEqual(['s-a', 's-b']);
    expect(res.warnings.some((w) => w.rule === 6 && w.code === 'SHARED_SPACE_SPAWN_WITHOUT_STACK')).toBe(
      true,
    );
    expect(res.warnings.some((w) => w.rule === 7 && w.code === 'ALREADY_SOLVED_AT_START')).toBe(true);
  });
});
