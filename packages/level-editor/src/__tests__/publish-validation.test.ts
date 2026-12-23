import { describe, expect, it } from 'vitest';
import type { LevelDefinition, ReplayPayload } from '@parabox/shared';
import { buildReplayFromInputs } from '@parabox/game-engine';
import {
  createBlankLevel,
  createStarterTemplates,
  suggestCentralOpeningCells,
  validateForPublish,
} from '../index.js';

function makeSolvedReplay(level: LevelDefinition, mode: 'normal' | 'competitive' = 'competitive'): ReplayPayload {
  return buildReplayFromInputs(
    level,
    mode === 'competitive' ? { mode: 'competitive', maxUndoCount: 10 } : { mode: 'normal' },
    [{ type: 'move', direction: 'RIGHT' }],
  );
}

describe('suggestCentralOpeningCells', () => {
  it('identifies odd sides and exact central opening coordinates (GR-03)', () => {
    expect(suggestCentralOpeningCells({ width: 5, height: 5 })).toEqual([
      { side: 'UP', oddSide: true, sideLength: 5, cell: { x: 2, y: 0 } },
      { side: 'DOWN', oddSide: true, sideLength: 5, cell: { x: 2, y: 4 } },
      { side: 'LEFT', oddSide: true, sideLength: 5, cell: { x: 0, y: 2 } },
      { side: 'RIGHT', oddSide: true, sideLength: 5, cell: { x: 4, y: 2 } },
    ]);

    expect(suggestCentralOpeningCells({ width: 4, height: 5 })).toEqual([
      { side: 'UP', oddSide: false, sideLength: 4, cell: null },
      { side: 'DOWN', oddSide: false, sideLength: 4, cell: null },
      { side: 'LEFT', oddSide: true, sideLength: 5, cell: { x: 0, y: 2 } },
      { side: 'RIGHT', oddSide: true, sideLength: 5, cell: { x: 3, y: 2 } },
    ]);

    expect(suggestCentralOpeningCells({ width: 4, height: 4 }).every((s) => s.cell === null)).toBe(
      true,
    );
  });
});

describe('validateForPublish (GR-09 3-category policy)', () => {
  it('handles community category with anti-cheat solvability derivation', () => {
    const level: LevelDefinition = {
      ...createBlankLevel({ category: 'community' }),
      solvabilityStatus: 'verified', // client claim must NOT be trusted
    };

    const unverified = validateForPublish(level);
    expect(unverified.publishable).toBe(true);
    expect(unverified.effectiveSolvabilityStatus).toBe('unverified');
    expect(unverified.competitiveEligible).toBe(false);

    const authorTested = validateForPublish(level, { markAuthorTested: true });
    expect(authorTested.publishable).toBe(true);
    expect(authorTested.effectiveSolvabilityStatus).toBe('author_tested');
    expect(authorTested.competitiveEligible).toBe(false);

    const withReplay = validateForPublish(level, {
      verificationReplay: makeSolvedReplay(level),
    });
    expect(withReplay.publishable).toBe(true);
    expect(withReplay.effectiveSolvabilityStatus).toBe('verified');
    expect(withReplay.competitiveEligible).toBe(true);
    expect(withReplay.replayVerification).toMatchObject({ valid: true, solved: true });

    // Enabling competitive ranking on a community level requires a solved replay
    const rankingNoReplay = validateForPublish(level, { enableCompetitiveRanking: true });
    expect(rankingNoReplay.publishable).toBe(false);
    expect(rankingNoReplay.errors.map((e) => e.code)).toContain('COMPETITIVE_REPLAY_REQUIRED');
  });

  it('handles official category requiring solved replay or documented manual validation', () => {
    const level = createBlankLevel({ category: 'official' });

    const missingProof = validateForPublish(level);
    expect(missingProof.publishable).toBe(false);
    expect(missingProof.errors.map((e) => e.code)).toContain('OFFICIAL_SOLVABILITY_REQUIRED');

    const manual = validateForPublish(level, { manualValidationDocumented: true });
    expect(manual.publishable).toBe(true);
    expect(manual.effectiveSolvabilityStatus).toBe('author_tested');
    expect(manual.competitiveEligible).toBe(false);

    const verified = validateForPublish(level, {
      verificationReplay: makeSolvedReplay(level),
    });
    expect(verified.publishable).toBe(true);
    expect(verified.effectiveSolvabilityStatus).toBe('verified');
    expect(verified.competitiveEligible).toBe(true);
  });

  it('handles competitive category: requires valid, solved replay and rejects tampered/unsolved replays', () => {
    const level = createBlankLevel({ category: 'competitive' });

    const noReplay = validateForPublish(level, { manualValidationDocumented: true });
    expect(noReplay.publishable).toBe(false);
    expect(noReplay.competitiveEligible).toBe(false);
    expect(noReplay.errors.map((e) => e.code)).toContain('COMPETITIVE_REPLAY_REQUIRED');

    // Valid but unsolved replay
    const unsolvedReplay = buildReplayFromInputs(level, { mode: 'competitive', maxUndoCount: 10 }, [
      { type: 'move', direction: 'UP' },
    ]);
    const unsolvedRes = validateForPublish(level, {
      verificationReplay: unsolvedReplay,
      expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
    });
    expect(unsolvedRes.publishable).toBe(false);
    expect(unsolvedRes.errors.map((e) => e.code)).toContain('VERIFICATION_REPLAY_NOT_SOLVED');
    expect(unsolvedRes.effectiveSolvabilityStatus).toBe('unverified');

    // Tampered replay stepHash
    const solved = makeSolvedReplay(level, 'competitive');
    const tampered: ReplayPayload = {
      ...solved,
      stepHashes: ['0'.repeat(64)],
    };
    const tamperedRes = validateForPublish(level, {
      verificationReplay: tampered,
      expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
    });
    expect(tamperedRes.publishable).toBe(false);
    expect(tamperedRes.errors[0]).toMatchObject({
      code: 'VERIFICATION_REPLAY_INVALID',
      replayReason: 'STEP_HASH_MISMATCH',
    });

    // Mode config mismatch (normal replay submitted where competitive is expected)
    const normalReplay = makeSolvedReplay(level, 'normal');
    const mismatchRes = validateForPublish(level, {
      verificationReplay: normalReplay,
      expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
    });
    expect(mismatchRes.publishable).toBe(false);
    expect(mismatchRes.errors[0]).toMatchObject({
      code: 'VERIFICATION_REPLAY_INVALID',
      replayReason: 'MODE_CONFIG_MISMATCH',
    });

    // Valid solved competitive replay
    const okRes = validateForPublish(level, {
      verificationReplay: solved,
      expectedModeConfig: { mode: 'competitive', maxUndoCount: 10 },
    });
    expect(okRes.publishable).toBe(true);
    expect(okRes.effectiveSolvabilityStatus).toBe('verified');
    expect(okRes.competitiveEligible).toBe(true);
  });

  it('rejects even-side openings and accepts valid cyclic levels', () => {
    const evenLevel: LevelDefinition = {
      ...createBlankLevel(),
      spaces: [
        ...createBlankLevel().spaces,
        {
          spaceId: 'even-room',
          width: 4,
          height: 5,
          walls: [],
          goals: [],
          specialTiles: [],
        },
      ],
      entities: [
        ...createBlankLevel().entities,
        {
          entityId: 'cont-even',
          kind: 'container_box',
          spaceId: 'root',
          position: { x: 0, y: 0 },
          instanceId: 'inst-even',
          targetSpaceId: 'even-room',
          openings: { UP: true, DOWN: false, LEFT: false, RIGHT: false },
          color: null,
        },
      ],
    };

    const evenRes = validateForPublish(evenLevel);
    expect(evenRes.publishable).toBe(false);
    expect(evenRes.structural.errors.some((e) => e.code === 'EVEN_SIDE_WITH_OPENING')).toBe(true);

    const cyclic = createStarterTemplates()[1]!.level;
    const cyclicRes = validateForPublish(cyclic);
    expect(cyclicRes.publishable).toBe(true);
    expect(cyclicRes.structural.metrics.cyclicSpaceIds).toEqual(['inner']);
  });

  it('rejects malformed payloads and levels exceeding 256 KB without throwing', () => {
    const malformed = validateForPublish({} as LevelDefinition);
    expect(malformed.publishable).toBe(false);
    expect(malformed.errors.some((e) => e.code === 'SCHEMA_VALIDATION_FAILED')).toBe(true);

    const base = createBlankLevel();
    const oversized: LevelDefinition = {
      ...base,
      spaces: [
        {
          ...base.spaces[0]!,
          walls: Array.from({ length: 16_000 }, (_, i) => ({
            x: i % 32,
            y: Math.floor(i / 32),
          })),
        },
      ],
    };
    const overRes = validateForPublish(oversized);
    expect(overRes.publishable).toBe(false);
    expect(overRes.errors.some((e) => e.code === 'LEVEL_TOO_LARGE')).toBe(true);
  });
});
