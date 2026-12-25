import { describe, expect, it } from 'vitest';
import {
  buildReplayFromInputs,
  createInitialState,
  extractMiniBoardView,
  formatEpsSpaceId,
  formatInfSpaceId,
  step,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import {
  EngineEventSchema,
  LevelDefinitionSchema,
  MiniBoardViewSchema,
  ReplayPayloadSchema,
  type EngineAction,
  type EngineModeConfig,
  type LevelDefinition,
  type ReplayCheckpoint,
  type ReplayPayload,
} from '@parabox/shared';
import gf01 from './fixtures/GF-01-basic-movement.fixture.json' with { type: 'json' };
import gf02 from './fixtures/GF-02-recursive-entry.fixture.json' with { type: 'json' };
import gf03 from './fixtures/GF-03-orthogonal-color-goals.fixture.json' with { type: 'json' };
import gf04 from './fixtures/GF-04-recursive-exit-nested.fixture.json' with { type: 'json' };
import gf05 from './fixtures/GF-05-shared-spaces-lifo.fixture.json' with { type: 'json' };
import gf06 from './fixtures/GF-06-paradoxes-cycles-limits.fixture.json' with { type: 'json' };
import gf07 from './fixtures/GF-07-modes-undo-reset.fixture.json' with { type: 'json' };
import gf08 from './fixtures/GF-08-long-competitive-55moves.fixture.json' with { type: 'json' };
import gf09 from './fixtures/GF-09-long-normal-reset-52moves.fixture.json' with { type: 'json' };
import gf10 from './fixtures/GF-10-miniboard-projection.fixture.json' with { type: 'json' };
import gf11 from './fixtures/GF-11-multi-opening-swallow.fixture.json' with { type: 'json' };
import gf12 from './fixtures/GF-12-direct-transfer-immovable.fixture.json' with { type: 'json' };
import gf13 from './fixtures/GF-13-flip-swap-special-tiles.fixture.json' with { type: 'json' };
import gf14 from './fixtures/GF-14-infinity-epsilon-virtual.fixture.json' with { type: 'json' };
import { deepFreeze } from './helpers/deep-freeze.js';
import { makeGoal, makeLevel, makePerimeterWalls, makePlayer, makeSpace } from './helpers/level-builders.js';

interface GoldenFixture {
  readonly fixtureFormatVersion: number;
  readonly fixtureId: string;
  readonly title: string;
  readonly coveredScenarios: ReadonlyArray<string>;
  readonly level: LevelDefinition;
  readonly modeConfig: EngineModeConfig;
  readonly expectedWarnings: ReadonlyArray<string>;
  readonly initialStateHash: string;
  readonly inputs: ReadonlyArray<EngineAction>;
  readonly expectedStepEvents: ReadonlyArray<{
    readonly inputIndex: number;
    readonly accepted: boolean;
    readonly countsAsValidMove: boolean;
    readonly eventTypes: ReadonlyArray<string>;
  }>;
  readonly stepHashes: ReadonlyArray<string>;
  readonly checkpoints: ReadonlyArray<ReplayCheckpoint>;
  readonly finalResult: {
    readonly solved: boolean;
    readonly status: 'playing' | 'solved';
    readonly finalStateHash: string;
  };
  readonly moveCount: number;
  readonly undoCount: number;
  readonly progressBps: number;
  readonly replayPayload: ReplayPayload;
}

const FIXTURES: ReadonlyArray<GoldenFixture> = [
  gf01,
  gf02,
  gf03,
  gf04,
  gf05,
  gf06,
  gf07,
  gf08,
  gf09,
  gf10,
  gf11,
  gf12,
  gf13,
  gf14,
] as unknown as ReadonlyArray<GoldenFixture>;

describe('golden-fixtures.spec.ts — Integral execution & Zod validation of GF-01..GF-14 (v3.0.0)', () => {
  it('covers all 14 golden fixtures GF-01..GF-14 including v3.0.0 Option B GF-13 & GF-14', () => {
    expect(FIXTURES.map((f) => f.fixtureId)).toEqual([
      'GF-01',
      'GF-02',
      'GF-03',
      'GF-04',
      'GF-05',
      'GF-06',
      'GF-07',
      'GF-08',
      'GF-09',
      'GF-10',
      'GF-11',
      'GF-12',
      'GF-13',
      'GF-14',
    ]);

    // Verify GF-08 long competitive invariants
    const f08 = FIXTURES[7]!;
    expect(f08.modeConfig.mode).toBe('competitive');
    expect(f08.stepHashes.length).toBeGreaterThanOrEqual(55);
    expect(f08.moveCount).toBe(55);
    expect(f08.undoCount).toBe(3);
    expect(f08.checkpoints.map((c) => c.moveSeq)).toEqual([25, 50]);

    // Verify GF-09 long normal reset differential invariant (validMoveSeq 52 vs moveCount 38)
    const f09 = FIXTURES[8]!;
    expect(f09.modeConfig.mode).toBe('normal');
    expect(f09.stepHashes).toHaveLength(52);
    expect(f09.moveCount).toBe(38);
    expect(f09.checkpoints.map((c) => c.moveSeq)).toEqual([25, 50]);
    expect(f09.checkpoints[0]?.moveCount).toBe(11);
    expect(f09.checkpoints[1]?.moveCount).toBe(36);

    // Verify GF-11 Eat/Swallow (cause: 'swallowed') and lateral exit through (1,0) with central (2,0) walled
    const f11 = FIXTURES[10]!;
    const init11 = createInitialState(f11.level, f11.modeConfig);
    expect(init11.ok).toBe(true);
    if (init11.ok) {
      const swallowStep = step(deepFreeze(init11.state), f11.inputs[0]!);
      expect(swallowStep.accepted).toBe(true);
      expect(swallowStep.events[0]).toMatchObject({
        type: 'entered_box',
        entityId: 'prey-1',
        cause: 'swallowed',
      });
    }

    // Verify GF-12 Direct Box->Box transfer (exit A -> enter B) and immovable BLOCKED_BY_IMMOVABLE
    const f12 = FIXTURES[11]!;
    const init12 = createInitialState(f12.level, f12.modeConfig);
    expect(init12.ok).toBe(true);
    if (init12.ok) {
      let s = init12.state;
      for (let i = 0; i < 3; i += 1) {
        s = step(deepFreeze(s), f12.inputs[i]!).nextState;
      }
      const transferStep = step(deepFreeze(s), f12.inputs[3]!);
      expect(transferStep.accepted).toBe(true);
      expect(transferStep.events.map((e) => e.type)).toEqual(['exited_box', 'entered_box']);
      expect(transferStep.events[0]).toMatchObject({ type: 'exited_box', containerInstanceId: 'I_A' });
      expect(transferStep.events[1]).toMatchObject({ type: 'entered_box', containerInstanceId: 'I_B' });

      // Pushing an immovable container with closed entry face yields BLOCKED_BY_IMMOVABLE
      const immovableProbe = makeLevel({
        levelId: 'gf-12-immovable-probe',
        spaces: [
          makeSpace('root', 5, 5, { goals: [makeGoal('gp', 4, 4, 'player')] }),
          makeSpace('imm-closed', 3, 3, { walls: makePerimeterWalls(3, 3, { openSides: ['UP'] }) }),
        ],
        entities: [
          makePlayer('root', 1, 2),
          {
            entityId: 'imm-box',
            kind: 'container_box',
            spaceId: 'root',
            position: { x: 2, y: 2 },
            instanceId: 'I_IMM',
            targetSpaceId: 'imm-closed',
            color: null,
            immovable: true,
          },
        ],
      });
      const immInit = createInitialState(immovableProbe, { mode: 'normal' });
      expect(immInit.ok).toBe(true);
      if (immInit.ok) {
        const blocked = step(deepFreeze(immInit.state), { type: 'move', direction: 'RIGHT' });
        expect(blocked.accepted).toBe(false);
        expect(blocked.rejectedReason).toBe('BLOCKED_BY_IMMOVABLE');
      }
    }

    // Verify GF-13 flipH, swap_box (cause: swapped), gate/pressure_plate, one_way, and ice
    const f13 = FIXTURES[12]!;
    const init13 = createInitialState(f13.level, f13.modeConfig);
    expect(init13.ok).toBe(true);
    if (init13.ok) {
      let s = init13.state;
      // Moving DOWN then RIGHT x2 hits closed gate before swap activates pressure_plate
      const d = step(deepFreeze(s), { type: 'move', direction: 'DOWN' }).nextState;
      const r = step(deepFreeze(d), { type: 'move', direction: 'RIGHT' }).nextState;
      const gateBlocked = step(deepFreeze(r), { type: 'move', direction: 'RIGHT' });
      expect(gateBlocked.accepted).toBe(false);
      expect(gateBlocked.rejectedReason).toBe('BLOCKED_BY_GATE');

      // Step 5 (index 4) triggers atomic swap with cause: 'swapped'
      for (let i = 0; i < 4; i += 1) {
        s = step(deepFreeze(s), f13.inputs[i]!).nextState;
      }
      const swapRes = step(deepFreeze(s), f13.inputs[4]!);
      expect(swapRes.accepted).toBe(true);
      expect(swapRes.events.filter((e) => e.type === 'entity_moved' && e.cause === 'swapped')).toHaveLength(2);
    }

    // Verify GF-14 virtual __eps & __inf spaces, undo/reset, and MiniBoardView validity
    const f14 = FIXTURES[13]!;
    const init14 = createInitialState(f14.level, f14.modeConfig);
    expect(init14.ok).toBe(true);
    if (init14.ok) {
      let s = init14.state;
      // Step 0 -> __eps:I_EPS:1, Step 1 -> __eps:I_EPS:2
      s = step(deepFreeze(s), f14.inputs[0]!).nextState;
      expect(s.entities.get('player-1')?.spaceId).toBe(formatEpsSpaceId('I_EPS', 1));
      expect(() => MiniBoardViewSchema.parse(extractMiniBoardView(s))).not.toThrow();
      s = step(deepFreeze(s), f14.inputs[1]!).nextState;
      expect(s.entities.get('player-1')?.spaceId).toBe(formatEpsSpaceId('I_EPS', 2));
      expect(() => MiniBoardViewSchema.parse(extractMiniBoardView(s))).not.toThrow();

      // Continue through reset + __inf:I_INF:1 at step index 10
      for (let i = 2; i <= 10; i += 1) {
        s = step(deepFreeze(s), f14.inputs[i]!).nextState;
      }
      expect(s.entities.get('player-1')?.spaceId).toBe(formatInfSpaceId('I_INF', 1));
      expect(() => MiniBoardViewSchema.parse(extractMiniBoardView(s))).not.toThrow();
    }
  });

  it.each(FIXTURES)('$fixtureId: passes Zod schemas, validateLevel, step-by-step execution and verifyReplay', (fixture) => {
    expect(fixture.fixtureFormatVersion).toBe(1);

    // 1. Zod validation of level & replay payload
    const levelParse = LevelDefinitionSchema.safeParse(fixture.level);
    expect(levelParse.success).toBe(true);
    const replayParse = ReplayPayloadSchema.safeParse(fixture.replayPayload);
    expect(replayParse.success).toBe(true);

    // 2. Structural & topological validation
    const val = validateLevel(fixture.level);
    expect(val.valid).toBe(true);
    expect(val.warnings.map((w) => w.code)).toEqual(fixture.expectedWarnings);

    // 3. Initial state & step-by-step execution
    const init = createInitialState(fixture.level, fixture.modeConfig);
    expect(init.ok).toBe(true);
    if (!init.ok) return;
    expect(init.state.stateHash).toBe(fixture.initialStateHash);

    let state = init.state;
    const observedStepHashes: string[] = [];

    for (let i = 0; i < fixture.inputs.length; i += 1) {
      const action = fixture.inputs[i]!;
      const res = step(deepFreeze(state), action);
      const expectedStep = fixture.expectedStepEvents[i]!;
      expect(res.accepted).toBe(expectedStep.accepted);
      expect(res.countsAsValidMove).toBe(expectedStep.countsAsValidMove);
      expect(res.events.map((e) => e.type)).toEqual(expectedStep.eventTypes);

      for (const ev of res.events) {
        expect(EngineEventSchema.safeParse(ev).success).toBe(true);
      }

      if (res.countsAsValidMove) {
        observedStepHashes.push(res.stateHash);
      }
      state = res.nextState;
    }

    expect(observedStepHashes).toEqual(fixture.stepHashes);
    expect(state.moveCount).toBe(fixture.moveCount);
    expect(state.undoCount).toBe(fixture.undoCount);
    expect(state.goalProgress.progressBps).toBe(fixture.progressBps);
    expect(state.status).toBe(fixture.finalResult.status);
    expect(state.stateHash).toBe(fixture.finalResult.finalStateHash);

    // 4. Replay builder parity & authoritative verification
    const rebuilt = buildReplayFromInputs(fixture.level, fixture.modeConfig, fixture.inputs, {
      executionTimeMs: fixture.replayPayload.executionTimeMs,
    });
    expect(rebuilt).toEqual(fixture.replayPayload);

    const verified = verifyReplay(fixture.level, fixture.replayPayload, {
      expectedModeConfig: fixture.modeConfig,
    });
    expect(verified).toEqual({
      valid: true,
      solved: fixture.finalResult.solved,
      status: fixture.finalResult.status,
      finalStateHash: fixture.finalResult.finalStateHash,
      moveCount: fixture.moveCount,
      undoCount: fixture.undoCount,
      validatedMoveSeqs: fixture.stepHashes.length,
      validatedCheckpoints: fixture.checkpoints.length,
    });
  });
});
