import { LevelValidationResultSchema, ReplayPayloadSchema, type ReplayInput } from '@parabox/shared';
import { describe, expect, it } from 'vitest';
import {
  buildReplayFromInputs,
  computeStateHash,
  createInitialState,
  createReplayRecorder,
  diffMiniBoardView,
  extractMiniBoardView,
  finalizeReplay,
  recordReplayStep,
  step,
  validateLevel,
  verifyReplay,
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

describe('validateLevel v2.0.0: 7 GR-09 rules + warnings', () => {
  it('emits v2 warnings (CONTAINER_EXIT_ONLY_NO_CENTRAL_ENTRY, SHARED_SPACE_SPAWN_WITHOUT_STACK, ALREADY_SOLVED_AT_START)', () => {
    // 1. CONTAINER_EXIT_ONLY_NO_CENTRAL_ENTRY (even 4x4 with open border cell, no odd central entry)
    const lvlExitOnly = makeLevel(
      'warn-exit-only',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] }),
        makeSpace('inner', 4, 4, { walls: makePerimeterWalls(4, 4, { openCells: [{ x: 1, y: 0 }] }) }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'c',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 'inner',
          color: null,
        },
      ],
    );
    const r1 = validateLevel(lvlExitOnly);
    expect(() => LevelValidationResultSchema.parse(r1)).not.toThrow();
    expect(r1.valid).toBe(true);
    expect(
      r1.warnings.some((w) => w.rule === 4 && w.code === 'CONTAINER_EXIT_ONLY_NO_CENTRAL_ENTRY'),
    ).toBe(true);

    // 2. SHARED_SPACE_SPAWN_WITHOUT_STACK (omitted and explicit [])
    const lvlShared = makeLevel(
      'warn-shared',
      [
        makeSpace('root', 6, 5, { goals: [makePlayerGoal('g1', 5, 1)] }),
        makeSpace('shared', 3, 3),
      ],
      [
        {
          entityId: 'i1',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 'shared',
          color: null,
        },
        {
          entityId: 'i2',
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
          initialContainmentStack: [],
        },
      ],
    );
    const r2 = validateLevel(lvlShared);
    expect(r2.valid).toBe(true);
    expect(r2.warnings.some((w) => w.rule === 6 && w.code === 'SHARED_SPACE_SPAWN_WITHOUT_STACK')).toBe(
      true,
    );

    // 3. ALREADY_SOLVED_AT_START
    const lvlSolved = makeLevel(
      'warn-solved',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 1, 1)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
    );
    const r3 = validateLevel(lvlSolved);
    expect(r3.valid).toBe(true);
    expect(r3.warnings.some((w) => w.rule === 7 && w.code === 'ALREADY_SOLVED_AT_START')).toBe(true);
  });

  it('rejects sealed containers (NO_OPEN_BORDER_CELLS) and enforces exactly 1 required Player Goal', () => {
    const sealed = makeLevel(
      'err-sealed',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('gp', 4, 1)] }),
        makeSpace('inner', 3, 3, { walls: makePerimeterWalls(3, 3) }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
        {
          entityId: 'c',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 'inner',
          color: null,
        },
      ],
    );
    expect(
      validateLevel(sealed).errors.some((e) => e.rule === 4 && e.code === 'NO_OPEN_BORDER_CELLS'),
    ).toBe(true);

    const noPlayerGoal = makeLevel(
      'err-no-pg',
      [makeSpace('root', 5, 3, { goals: [makeBoxGoal('gb', 3, 1)] })],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
        { entityId: 'b', kind: 'solid_box', spaceId: 'root', position: { x: 1, y: 1 } },
      ],
    );
    expect(
      validateLevel(noPlayerGoal).errors.some(
        (e) => e.rule === 5 && e.code === 'MISSING_REQUIRED_PLAYER_GOAL',
      ),
    ).toBe(true);

    const twoPlayerGoals = makeLevel(
      'err-two-pg',
      [
        makeSpace('root', 5, 3, {
          goals: [makePlayerGoal('gp1', 3, 1), makePlayerGoal('gp2', 4, 1)],
        }),
      ],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } }],
    );
    expect(
      validateLevel(twoPlayerGoals).errors.some(
        (e) => e.rule === 5 && e.code === 'MULTIPLE_REQUIRED_PLAYER_GOALS',
      ),
    ).toBe(true);
  });

  it('catches conflicting required goals, unsatisfiable colored goals, bad stacks, and invalid limits', () => {
    const lvlConflict = makeLevel(
      'err-conflict',
      [
        makeSpace('root', 5, 3, {
          goals: [makePlayerGoal('gp', 2, 1), makeBoxGoal('gb', 2, 1)],
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
        { entityId: 'b', kind: 'solid_box', spaceId: 'root', position: { x: 1, y: 1 } },
      ],
    );
    expect(validateLevel(lvlConflict).errors.some((e) => e.code === 'CONFLICTING_REQUIRED_GOALS')).toBe(
      true,
    );

    const lvlMissingColor = makeLevel(
      'err-color',
      [
        makeSpace('root', 5, 3, {
          goals: [makePlayerGoal('gp', 4, 1), makeColoredGoal('gc', 2, 1, 'purple')],
        }),
      ],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
        { entityId: 'b', kind: 'colored_box', spaceId: 'root', position: { x: 1, y: 1 }, color: 'red' },
      ],
    );
    expect(validateLevel(lvlMissingColor).errors.some((e) => e.code === 'GOAL_UNSATISFIABLE_NO_ENTITY')).toBe(
      true,
    );

    const lvlBadStack = makeLevel(
      'err-stack',
      [
        makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] }),
        makeSpace('s1', 3, 3),
        makeSpace('s2', 3, 3),
      ],
      [
        {
          entityId: 'c1',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 's1',
          color: null,
        },
        {
          entityId: 'c2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 3, y: 1 },
          instanceId: 'I_2',
          targetSpaceId: 's2',
          color: null,
        },
        {
          entityId: 'p',
          kind: 'player',
          spaceId: 's1',
          position: { x: 1, y: 1 },
          initialContainmentStack: ['I_2'],
        },
      ],
    );
    expect(validateLevel(lvlBadStack).errors.some((e) => e.code === 'INVALID_CONTAINMENT_STACK')).toBe(
      true,
    );

    const lvlBadLimit = makeLevel(
      'err-limit',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 1)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } }],
      { limits: { maxResolutionStepsPerMove: 0 } },
    );
    expect(validateLevel(lvlBadLimit).errors.some((e) => e.code === 'INVALID_LIMITS')).toBe(true);
  });

  it('catches unreachable deep chains and diamond DAGs cleanly without hanging', () => {
    const spaces = Array.from({ length: 18 }, (_, i) =>
      i === 0 ? makeSpace('root', 3, 3, { goals: [makePlayerGoal('g', 2, 1)] }) : makeSpace(`d${i}`, 3, 3),
    );
    const entities = [
      { entityId: 'p', kind: 'player' as const, spaceId: 'root', position: { x: 0, y: 1 } },
      ...Array.from({ length: 17 }, (_, i) => ({
        entityId: `a${i}`,
        kind: 'container_box' as const,
        spaceId: i === 0 ? 'root' : `d${i}`,
        position: { x: 1, y: 0 },
        instanceId: `IA_${i}`,
        targetSpaceId: `d${i + 1}`,
        color: null,
      })),
      ...Array.from({ length: 17 }, (_, i) => ({
        entityId: `b${i}`,
        kind: 'container_box' as const,
        spaceId: i === 0 ? 'root' : `d${i}`,
        position: { x: 1, y: 2 },
        instanceId: `IB_${i}`,
        targetSpaceId: `d${i + 1}`,
        color: null,
      })),
    ];
    const res = validateLevel(makeLevel('diamond', spaces, entities));
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === 'MAX_DEPTH_EXCEEDED')).toBe(true);
  });

  it('enforces configurable maxReferencesPerSpace when non-null', () => {
    const level = makeLevel(
      'max-refs',
      [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g', 4, 1)] }), makeSpace('s', 3, 3)],
      [
        { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 1 } },
        {
          entityId: 'c1',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 1, y: 1 },
          instanceId: 'I_1',
          targetSpaceId: 's',
          color: null,
        },
        {
          entityId: 'c2',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 2, y: 1 },
          instanceId: 'I_2',
          targetSpaceId: 's',
          color: null,
        },
      ],
      { limits: { maxReferencesPerSpace: 1 } },
    );
    expect(validateLevel(level).errors.some((e) => e.code === 'REFERENCES_PER_SPACE_EXCEEDED')).toBe(
      true,
    );
  });

  it('rejects reserved virtual ID prefixes (__inf / __eps) in user levels', () => {
    const reserved = makeLevel(
      'err-reserved',
      [makeSpace('__inf:bad:1', 5, 3, { goals: [makePlayerGoal('gp', 4, 1)] })],
      [{ entityId: '__eps_x', kind: 'player', spaceId: '__inf:bad:1', position: { x: 1, y: 1 } }],
    );
    const res = validateLevel(reserved);
    expect(res.valid).toBe(false);
    expect(res.errors.filter((e) => e.code === 'RESERVED_VIRTUAL_ID_PREFIX').length).toBeGreaterThanOrEqual(2);
  });
});

describe('verifyReplay v2.0.0: all 16 ReplayFailureReason codes & normal reset invariant', () => {
  const level = makeLevel(
    'replay-16',
    [makeSpace('root', 5, 3, { goals: [makePlayerGoal('g1', 4, 0)] })],
    [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 0 } }],
  );

  const inputs: ReplayInput[] = [
    ...Array.from({ length: 26 }, (_, i) => ({
      type: 'move' as const,
      direction: i % 2 === 0 ? ('RIGHT' as const) : ('LEFT' as const),
    })),
  ];
  const validReplay = buildReplayFromInputs(
    level,
    { mode: 'competitive', maxUndoCount: 10 },
    inputs,
    { executionTimeMs: 1234 },
  );
  const badHex = 'f'.repeat(64);

  it('validates ReplayPayloadSchema and covers all 16 failure codes', () => {
    expect(() => ReplayPayloadSchema.parse(validReplay)).not.toThrow();

    // 1. UNSUPPORTED_REPLAY_FORMAT
    expect(verifyReplay(level, { ...validReplay, replayFormatVersion: 99 })).toMatchObject({
      valid: false,
      reason: 'UNSUPPORTED_REPLAY_FORMAT',
    });

    // 2. INCOMPATIBLE_ENGINE_VERSION (v2.0.0 and v4.0.0 are incompatible with 3.0.0)
    expect(verifyReplay(level, { ...validReplay, engineRulesVersion: '2.0.0' })).toMatchObject({
      valid: false,
      reason: 'INCOMPATIBLE_ENGINE_VERSION',
    });
    expect(verifyReplay(level, { ...validReplay, engineRulesVersion: '4.0.0' })).toMatchObject({
      valid: false,
      reason: 'INCOMPATIBLE_ENGINE_VERSION',
    });

    // 3. LEVEL_MISMATCH
    expect(verifyReplay(level, { ...validReplay, levelId: 'other' })).toMatchObject({
      valid: false,
      reason: 'LEVEL_MISMATCH',
    });

    // 4. INPUT_LIMIT_EXCEEDED
    expect(verifyReplay(level, validReplay, { maxInputs: 5 })).toMatchObject({
      valid: false,
      reason: 'INPUT_LIMIT_EXCEEDED',
    });

    // 5. INVALID_CHECKPOINT_SCHEDULE
    expect(
      verifyReplay(level, {
        ...validReplay,
        checkpoints: [{ ...validReplay.checkpoints[0]!, moveSeq: 20 }],
      }),
    ).toMatchObject({ valid: false, reason: 'INVALID_CHECKPOINT_SCHEDULE' });

    // 6. MODE_CONFIG_MISMATCH
    expect(
      verifyReplay(level, validReplay, {
        expectedModeConfig: { mode: 'normal' },
      }),
    ).toMatchObject({ valid: false, reason: 'MODE_CONFIG_MISMATCH' });
    expect(
      verifyReplay(level, validReplay, {
        expectedModeConfig: { mode: 'competitive', maxUndoCount: 3 },
      }),
    ).toMatchObject({ valid: false, reason: 'MODE_CONFIG_MISMATCH' });

    // 7. INVALID_LEVEL
    const invalidLevel = makeLevel(
      'replay-16',
      [makeSpace('root', 5, 3)],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 0 } }],
    );
    expect(verifyReplay(invalidLevel, validReplay)).toMatchObject({
      valid: false,
      reason: 'INVALID_LEVEL',
    });

    // 8. INITIAL_HASH_MISMATCH
    expect(verifyReplay(level, { ...validReplay, initialStateHash: badHex })).toMatchObject({
      valid: false,
      reason: 'INITIAL_HASH_MISMATCH',
    });

    // 9. INVALID_INPUT_IN_REPLAY
    expect(
      verifyReplay(level, {
        ...validReplay,
        inputs: [{ type: 'move', direction: 'UP' }],
      }),
    ).toMatchObject({
      valid: false,
      reason: 'INVALID_INPUT_IN_REPLAY',
      failedInputIndex: 0,
      rejectedReason: 'BLOCKED_BY_BOUNDARY',
    });

    // 10. STEP_HASH_MISMATCH
    expect(
      verifyReplay(level, {
        ...validReplay,
        stepHashes: validReplay.stepHashes.map((h, i) => (i === 0 ? badHex : h)),
      }),
    ).toMatchObject({ valid: false, reason: 'STEP_HASH_MISMATCH', failedMoveSeq: 1 });

    // 11. CHECKPOINT_MISMATCH
    expect(
      verifyReplay(level, {
        ...validReplay,
        checkpoints: [{ ...validReplay.checkpoints[0]!, moveCount: 99 }],
      }),
    ).toMatchObject({ valid: false, reason: 'CHECKPOINT_MISMATCH', failedMoveSeq: 25 });

    // 12. STEP_HASH_COUNT_MISMATCH
    expect(
      verifyReplay(level, {
        ...validReplay,
        stepHashes: [...validReplay.stepHashes, badHex],
      }),
    ).toMatchObject({ valid: false, reason: 'STEP_HASH_COUNT_MISMATCH' });

    // 13. CHECKPOINT_COUNT_MISMATCH
    expect(
      verifyReplay(level, {
        ...validReplay,
        checkpoints: [
          ...validReplay.checkpoints,
          { ...validReplay.checkpoints[0]!, moveSeq: 50 },
        ],
      }),
    ).toMatchObject({ valid: false, reason: 'CHECKPOINT_COUNT_MISMATCH' });

    // 14. COUNTER_MISMATCH
    expect(verifyReplay(level, { ...validReplay, moveCount: 99 })).toMatchObject({
      valid: false,
      reason: 'COUNTER_MISMATCH',
    });

    // 15. FINAL_STATUS_MISMATCH
    expect(
      verifyReplay(level, {
        ...validReplay,
        finalResult: { ...validReplay.finalResult, solved: true, status: 'solved' },
      }),
    ).toMatchObject({ valid: false, reason: 'FINAL_STATUS_MISMATCH' });

    // 16. FINAL_HASH_MISMATCH
    expect(
      verifyReplay(level, {
        ...validReplay,
        finalResult: { ...validReplay.finalResult, finalStateHash: badHex },
      }),
    ).toMatchObject({ valid: false, reason: 'FINAL_HASH_MISMATCH' });
  });

  it('tracks validMoveSeq independently of moveCount after normal-mode reset', () => {
    const normalInputs: ReplayInput[] = [
      ...Array.from({ length: 15 }, (_, i) => ({
        type: 'move' as const,
        direction: i % 2 === 0 ? ('RIGHT' as const) : ('LEFT' as const),
      })),
      { type: 'reset' },
      ...Array.from({ length: 15 }, (_, i) => ({
        type: 'move' as const,
        direction: i % 2 === 0 ? ('RIGHT' as const) : ('LEFT' as const),
      })),
    ];
    const replay = buildReplayFromInputs(level, { mode: 'normal' }, normalInputs);
    expect(replay.stepHashes).toHaveLength(30);
    expect(replay.moveCount).toBe(15);
    expect(replay.checkpoints).toHaveLength(1);
    expect(replay.checkpoints[0]!.moveSeq).toBe(25);
    expect(replay.checkpoints[0]!.moveCount).toBe(10);

    const verified = verifyReplay(level, replay, { expectedModeConfig: { mode: 'normal' } });
    expect(verified).toMatchObject({
      valid: true,
      moveCount: 15,
      validatedMoveSeqs: 30,
      validatedCheckpoints: 1,
    });
  });

  it('blocks post-solve actions in competitive mode while allowing undo/reset in normal mode', () => {
    const shortLevel = makeLevel(
      'solved-lock',
      [makeSpace('root', 3, 1, { goals: [makePlayerGoal('g1', 1, 0)] })],
      [{ entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 0, y: 0 } }],
    );
    const comp = createInitialState(shortLevel, { mode: 'competitive' });
    expect(comp.ok).toBe(true);
    if (!comp.ok) return;
    const compSolved = step(comp.state, { type: 'move', direction: 'RIGHT' }).nextState;
    expect(compSolved.status).toBe('solved');
    expect(step(compSolved, { type: 'move', direction: 'RIGHT' }).rejectedReason).toBe(
      'ALREADY_SOLVED',
    );
    expect(step(compSolved, { type: 'undo' }).rejectedReason).toBe('ALREADY_SOLVED');
    expect(step(compSolved, { type: 'reset' }).rejectedReason).toBe('ALREADY_SOLVED');

    const norm = createInitialState(shortLevel, { mode: 'normal' });
    expect(norm.ok).toBe(true);
    if (!norm.ok) return;
    const normSolved = step(norm.state, { type: 'move', direction: 'RIGHT' }).nextState;
    expect(step(normSolved, { type: 'move', direction: 'RIGHT' }).rejectedReason).toBe(
      'ALREADY_SOLVED',
    );
    expect(step(normSolved, { type: 'undo' }).accepted).toBe(true);
    expect(step(normSolved, { type: 'reset' }).accepted).toBe(true);
  });

  it('diffMiniBoardView returns full MiniBoardView when playerDepth changes inside self-contained box', () => {
    const selfLevel = makeLevel(
      'self-mini',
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
    const init = createInitialState(selfLevel, { mode: 'competitive' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;
    const v0 = extractMiniBoardView(init.state);
    const s1 = step(init.state, { type: 'move', direction: 'RIGHT' }).nextState;
    const v1 = extractMiniBoardView(s1);
    expect(v0.activeSpaceIndex).toBe(v1.activeSpaceIndex);
    expect(v1.playerDepth).toBe(1);
    const diff = diffMiniBoardView(v0, v1);
    expect(diff).toEqual(v1);
  });

  it('passes deterministic seeded fuzzing on recursive/shared spaces with swallow/transfer and replay parity', () => {
    const fuzzLevel = deepFreeze(
      makeLevel(
        'fuzz-recursive-v2',
        [
          makeSpace('root', 5, 5, {
            walls: [{ x: 4, y: 2 }],
            goals: [makeBoxGoal('g1', 4, 4), makePlayerGoal('gp', 0, 4)],
          }),
          makeSpace('shared', 5, 5),
        ],
        [
          { entityId: 'p', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
          {
            entityId: 'r1',
            kind: 'recursive_box',
            spaceId: 'root',
            position: { x: 3, y: 2 },
            instanceId: 'I_R1',
            targetSpaceId: 'shared',
            color: null,
          },
          {
            entityId: 'r2',
            kind: 'recursive_box',
            spaceId: 'shared',
            position: { x: 2, y: 2 },
            instanceId: 'I_R2',
            targetSpaceId: 'root',
            color: null,
          },
          { entityId: 'b1', kind: 'solid_box', spaceId: 'shared', position: { x: 1, y: 2 } },
          {
            entityId: 'b2',
            kind: 'colored_box',
            spaceId: 'root',
            position: { x: 2, y: 2 },
            color: 'red',
          },
        ],
      ),
    );

    const init = createInitialState(fuzzLevel, { mode: 'normal' });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    let state = init.state;
    let recorder = createReplayRecorder(state);
    let seed = 0x12345678;
    const nextRand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    const dirs = ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const;

    for (let i = 0; i < 400; i += 1) {
      const roll = nextRand() % 20;
      const action =
        roll === 0
          ? ({ type: 'undo' } as const)
          : roll === 1
            ? ({ type: 'reset' } as const)
            : ({ type: 'move', direction: dirs[nextRand() % 4]! } as const);

      const prevHash = state.stateHash;
      const res = step(state, action);
      expect(res.stateHash).toBe(computeStateHash(res.nextState));
      if (!res.accepted) {
        expect(res.nextState.stateHash).toBe(prevHash);
      } else {
        recorder = recordReplayStep(recorder, action, res);
        state = res.nextState;
      }
      if (state.status === 'solved') break;
    }

    const replay = finalizeReplay(recorder, state, 2500);
    const verified = verifyReplay(fuzzLevel, replay, { expectedModeConfig: { mode: 'normal' } });
    expect(verified.valid).toBe(true);
  });
});
