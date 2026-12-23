import { describe, expect, it } from 'vitest';
import {
  buildReplayFromInputs,
  createInitialState,
  step,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import {
  EngineEventSchema,
  LevelDefinitionSchema,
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
import { deepFreeze } from './helpers/deep-freeze.js';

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
] as unknown as ReadonlyArray<GoldenFixture>;

describe('golden-fixtures.spec.ts — Integral execution & Zod validation of GF-01..GF-10', () => {
  it('covers all 10 golden fixtures GF-01..GF-10 with explicit long fixtures GF-08 & GF-09', () => {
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
