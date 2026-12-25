import type { LevelDefinition, ReplayPayload } from '@parabox/shared';
import { buildReplayFromInputs } from '@parabox/game-engine';
import { CURATED_LEVELS } from './catalog';

export interface ReplaySample {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly level: LevelDefinition;
  readonly replay: ReplayPayload;
  readonly expectedValid: boolean;
}

function flipLastHexChar(hex: string): string {
  const last = hex.at(-1) ?? '0';
  const replacement = last === '0' ? '1' : '0';
  return `${hex.slice(0, -1)}${replacement}`;
}

export function createSampleReplays(): ReadonlyArray<ReplaySample> {
  const intro = CURATED_LEVELS.find((c) => c.id === 'intro-recursive-entry')!;
  const swallow = CURATED_LEVELS.find((c) => c.id === 'multi-gate-swallow')!;
  const chromatic = CURATED_LEVELS.find((c) => c.id === 'chromatic-nest')!;
  const ouroboros = CURATED_LEVELS.find((c) => c.id === 'ouroboros-paradox')!;
  const checkpoint = CURATED_LEVELS.find((c) => c.id === 'checkpoint-relay')!;
  const infinityLab = CURATED_LEVELS.find((c) => c.id === 'infinity-mirror-lab')!;

  const introReplay = buildReplayFromInputs(
    intro.level,
    { mode: 'competitive', maxUndoCount: 10 },
    intro.solutionInputs,
    { executionTimeMs: 4_250 },
  );

  const swallowReplay = buildReplayFromInputs(
    swallow.level,
    { mode: 'competitive', maxUndoCount: 10 },
    swallow.solutionInputs,
    { executionTimeMs: 3_120 },
  );

  const chromaticReplay = buildReplayFromInputs(
    chromatic.level,
    { mode: 'competitive', maxUndoCount: 10 },
    chromatic.solutionInputs,
    { executionTimeMs: 2_680 },
  );

  const ouroborosReplay = buildReplayFromInputs(
    ouroboros.level,
    { mode: 'competitive', maxUndoCount: 10 },
    ouroboros.solutionInputs,
    { executionTimeMs: 3_910 },
  );

  const checkpointReplay = buildReplayFromInputs(
    checkpoint.level,
    { mode: 'competitive', maxUndoCount: 10 },
    checkpoint.solutionInputs,
    { executionTimeMs: 14_820 },
  );

  const infinityLabReplay = buildReplayFromInputs(
    infinityLab.level,
    { mode: 'competitive', maxUndoCount: 10 },
    infinityLab.solutionInputs,
    { executionTimeMs: 6_410 },
  );

  const tamperedStepHashes = [...introReplay.stepHashes];
  if (tamperedStepHashes[0] !== undefined) {
    tamperedStepHashes[0] = flipLastHexChar(tamperedStepHashes[0]);
  }
  const tamperedReplay: ReplayPayload = {
    ...introReplay,
    stepHashes: tamperedStepHashes,
  };

  return [
    {
      id: 'sample-recursive-threshold',
      label: 'Verified · Recursive Threshold (7 moves)',
      description: 'Competitive v3.0.0 solve entering & exiting an anchored container.',
      level: intro.level,
      replay: introReplay,
      expectedValid: true,
    },
    {
      id: 'sample-infinity-mirror-lab',
      label: 'Verified · Infinity Mirror Lab (13 moves, v3.0.0 Option B)',
      description:
        'Showcases flipH mirror container, swap_box, pressure_plate/gate circuit, ∞, and ε.',
      level: infinityLab.level,
      replay: infinityLabReplay,
      expectedValid: true,
    },
    {
      id: 'sample-checkpoint-25',
      label: 'Verified · Checkpoint Relay (28 moves, 1 checkpoint @25)',
      description: 'Longer solve verifying periodic GR-12 snapshot checkpoint at valid move #25.',
      level: checkpoint.level,
      replay: checkpointReplay,
      expectedValid: true,
    },
    {
      id: 'sample-multi-gate-swallow',
      label: 'Verified · Multi-Gate Swallow (6 moves)',
      description: 'Eat/Swallow into a 5×5 container followed by lateral exit-only top escape.',
      level: swallow.level,
      replay: swallowReplay,
      expectedValid: true,
    },
    {
      id: 'sample-chromatic-nest',
      label: 'Verified · Chromatic Nest (4 moves)',
      description: 'Push-before-enter colored container & nested colored goal solve.',
      level: chromatic.level,
      replay: chromaticReplay,
      expectedValid: true,
    },
    {
      id: 'sample-ouroboros',
      label: 'Verified · Ouroboros Paradox (5 moves)',
      description: 'Self-containment paradox solve transitioning depth 0 → 1 → 0.',
      level: ouroboros.level,
      replay: ouroborosReplay,
      expectedValid: true,
    },
    {
      id: 'sample-tampered',
      label: 'Tampered · Recursive Threshold (Corrupted stepHash #1)',
      description: 'Deliberately altered stepHashes[0] to demonstrate anti-cheat rejection.',
      level: intro.level,
      replay: tamperedReplay,
      expectedValid: false,
    },
  ];
}

export const SAMPLE_REPLAYS: ReadonlyArray<ReplaySample> = createSampleReplays();
