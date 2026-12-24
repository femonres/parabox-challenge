import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildReplayFromInputs,
  computeStateHash,
  createInitialState,
  occupancyKey,
  step,
  validateLevel,
  verifyReplay,
} from '@parabox/game-engine';
import type { Direction, EngineAction, EntityDefinition, LevelDefinition } from '@parabox/shared';
import { assertStateMapsUnchanged, deepFreeze, snapshotEngineStateMaps } from './helpers/deep-freeze.js';
import { createDeterministicPrng, type DeterministicPrng } from './helpers/deterministic-prng.js';
import {
  makeContainerBox,
  makeGoal,
  makeLevel,
  makePerimeterWalls,
  makePlayer,
  makeSolidBox,
  makeSpace,
} from './helpers/level-builders.js';

const DIRECTIONS: ReadonlyArray<Direction> = ['UP', 'DOWN', 'LEFT', 'RIGHT'];

/**
 * Strips // line comments and /* block comments * / while preserving string & template literals
 * so static purity checks do not emit false positives on JSDoc comments.
 */
function stripCommentsPreservingStrings(source: string): string {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i]!;
    const next = source[i + 1];

    // Single or double quoted string
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < n) {
        const c = source[i]!;
        out += c;
        if (c === '\\') {
          if (i + 1 < n) {
            out += source[i + 1]!;
            i += 2;
            continue;
          }
        }
        if (c === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        i += 1;
      }
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }
      results.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results;
}

function buildFuzzedLevel(prng: DeterministicPrng, seedIndex: number): LevelDefinition {
  const useCycle = seedIndex % 3 === 0;
  const rootWidth = 5;
  const rootHeight = 5;
  const innerWidth = 3;
  const innerHeight = 3;

  const occupiedRoot = new Set<string>();
  const pickFreeRoot = (): { x: number; y: number } => {
    for (let tries = 0; tries < 50; tries += 1) {
      const x = prng.nextInt(0, rootWidth - 1);
      const y = prng.nextInt(0, rootHeight - 1);
      const k = `${x}:${y}`;
      if (!occupiedRoot.has(k)) {
        occupiedRoot.add(k);
        return { x, y };
      }
    }
    throw new Error('Failed to pick free root cell');
  };

  // Optional 1-2 walls avoiding central cells
  const wallsRoot: Array<{ x: number; y: number }> = [];
  const wallCandidates = [
    { x: 0, y: 0 },
    { x: 4, y: 4 },
    { x: 4, y: 0 },
    { x: 0, y: 4 },
  ];
  const wallCount = prng.nextInt(0, 2);
  for (let w = 0; w < wallCount; w += 1) {
    const wc = wallCandidates[w]!;
    occupiedRoot.add(`${wc.x}:${wc.y}`);
    wallsRoot.push(wc);
  }

  const pPos = pickFreeRoot();
  const c1Pos = pickFreeRoot();
  const b1Pos = pickFreeRoot();
  const b2Pos = pickFreeRoot();
  const goalPos = { x: 4, y: 2 };

  const entities: EntityDefinition[] = [
    makePlayer('root', pPos.x, pPos.y),
    makeContainerBox('c-1', 'I_1', 'root', c1Pos.x, c1Pos.y, 's-inner', {
      kind: useCycle ? 'recursive_box' : 'container_box',
    }),
    makeSolidBox('b-1', 'root', b1Pos.x, b1Pos.y),
    makeSolidBox('b-2', 'root', b2Pos.x, b2Pos.y),
  ];

  if (useCycle) {
    entities.push(
      makeContainerBox('c-rec', 'I_R', 's-inner', 1, 1, 'root', {
        kind: 'recursive_box',
        initialContainmentStack: ['I_1'],
      }),
    );
  } else {
    entities.push(makeSolidBox('b-in', 's-inner', 1, 1, ['I_1']));
  }

  return makeLevel({
    levelId: `fuzz-${seedIndex}`,
    rootSpaceId: 'root',
    spaces: [
      makeSpace('root', rootWidth, rootHeight, {
        walls: wallsRoot,
        goals: [
          makeGoal('g-fuzz', goalPos.x, goalPos.y, 'box', { required: true }),
          makeGoal('g-fuzz-player', 0, 2, 'player', { required: true }),
        ],
      }),
      makeSpace('s-inner', innerWidth, innerHeight, {
        walls: makePerimeterWalls(innerWidth, innerHeight, {
          openSides: ['UP', 'DOWN', 'LEFT', 'RIGHT'],
        }),
      }),
    ],
    entities,
  });
}

describe('purity-fuzzing.spec.ts — Static Purity Audit & Deterministic Fuzzing (100 seeds × 200 actions)', () => {
  it('static purity audit: packages/game-engine/src/** contains zero forbidden imports, DOM, Node IO/crypto, timers, Math.random or localeCompare', () => {
    const thisDir = path.dirname(fileURLToPath(import.meta.url));
    const engineSrcDir = path.resolve(thisDir, '../../../packages/game-engine/src');
    const files = collectTsFiles(engineSrcDir);
    expect(files.length).toBeGreaterThan(0);

    const forbiddenPatterns: ReadonlyArray<{ readonly label: string; readonly regex: RegExp }> = [
      {
        label: 'forbidden import (react/phaser/colyseus/node IO/crypto)',
        regex:
          /from\s+['"](?:react|phaser|@colyseus\/[^'"]+|(?:node:)?(?:fs|net|http|https|crypto|path|os|child_process))['"]/,
      },
      {
        label: 'DOM / network global',
        regex: /\b(?:window|document|fetch|XMLHttpRequest|WebSocket|localStorage)\b|process\.env\b/,
      },
      {
        label: 'non-deterministic clock / random / localeCompare',
        regex: /\b(?:Date\.now|performance\.now|Math\.random|Intl\.Collator)\b|\.localeCompare\s*\(/,
      },
    ];

    const violations: string[] = [];
    for (const file of files) {
      const raw = fs.readFileSync(file, 'utf8');
      const stripped = stripCommentsPreservingStrings(raw);
      for (const { label, regex } of forbiddenPatterns) {
        if (regex.test(stripped)) {
          violations.push(`${path.relative(engineSrcDir, file)} matched ${label}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('deterministic fuzzing (100 seeds × 200 actions): preserves deepFreeze immutability, bounded execution, bijective occupancy, hash invariant & replay round-trip', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const prng = createDeterministicPrng(0x9e3779b9 ^ seed);
      const level = buildFuzzedLevel(prng, seed);

      const validation = validateLevel(level);
      expect(validation.valid).toBe(true);

      const modeConfig =
        seed % 2 === 0
          ? ({ mode: 'competitive', maxUndoCount: 10 } as const)
          : ({ mode: 'normal' } as const);

      const init = createInitialState(level, modeConfig);
      expect(init.ok).toBe(true);
      if (!init.ok) continue;

      let state = init.state;
      const acceptedInputs: EngineAction[] = [];

      for (let stepIdx = 0; stepIdx < 200; stepIdx += 1) {
        const roll = prng.nextInt(0, 99);
        let action: EngineAction;
        if (roll < 82) {
          action = { type: 'move', direction: prng.pick(DIRECTIONS) };
        } else if (roll < 95) {
          action = { type: 'undo' };
        } else {
          action = { type: 'reset' };
        }

        const frozenState = deepFreeze(state);
        const snap = snapshotEngineStateMaps(frozenState);
        const res = step(frozenState, action);

        // 1. Strict non-mutation of prior EngineState objects & Maps
        assertStateMapsUnchanged(frozenState, snap);

        // 2. Hash & atomic rejection invariants
        expect(res.stateHash).toBe(res.nextState.stateHash);
        expect(res.nextState.stateHash).toBe(computeStateHash(res.nextState));

        if (!res.accepted) {
          expect(res.nextState).toBe(frozenState);
          expect(res.countsAsValidMove).toBe(false);
          expect(res.events).toHaveLength(1);
          expect(res.events[0]?.type).toBe('action_rejected');
        } else {
          acceptedInputs.push(action);
          state = res.nextState;

          // 3. Structural invariants: bijective occupancyIndex <-> entities, inside bounds, off walls
          expect(state.occupancyIndex.size).toBe(state.entities.size);
          for (const [entityId, entity] of state.entities) {
            const space = state.compiled.spacesById.get(entity.spaceId);
            expect(space).toBeDefined();
            if (!space) continue;
            expect(entity.position.x).toBeGreaterThanOrEqual(0);
            expect(entity.position.x).toBeLessThan(space.width);
            expect(entity.position.y).toBeGreaterThanOrEqual(0);
            expect(entity.position.y).toBeLessThan(space.height);
            expect(space.wallMask[entity.position.y * space.width + entity.position.x]).toBe(false);
            expect(entity.containmentStack.length).toBeLessThanOrEqual(
              state.compiled.limits.maxContainmentDepth,
            );
            expect(
              state.occupancyIndex.get(occupancyKey(entity.spaceId, entity.position.x, entity.position.y)),
            ).toBe(entityId);
          }
        }
      }

      // 4. Round-trip replay verification on all accepted inputs from this seed
      const replay = buildReplayFromInputs(level, modeConfig, acceptedInputs, {
        executionTimeMs: seed * 10,
      });
      const verified = verifyReplay(level, replay, { expectedModeConfig: modeConfig });
      expect(verified.valid).toBe(true);
      if (verified.valid) {
        expect(verified.finalStateHash).toBe(state.stateHash);
      }
    }
  }, 30_000);
});
