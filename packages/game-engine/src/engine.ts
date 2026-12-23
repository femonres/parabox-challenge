import {
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  type EngineAction,
  type EngineModeConfig,
  type LevelDefinition,
} from '@parabox/shared';
import { applyReset, applyUndo } from './history/history.js';
import { normalizeLimits, type CreateInitialStateResult, type EngineState, type StepResult } from './model/types.js';
import { applyMove } from './rules/moveResolver.js';
import { buildInitialEngineState, compileStaticLevel } from './validation/compileLevel.js';
import { validateLevel } from './validation/validateLevel.js';

/**
 * Purely validates, compiles, and constructs the initial immutable `EngineState`.
 * Never throws on malformed level definitions or invalid limits.
 */
export function createInitialState(
  level: LevelDefinition,
  config: EngineModeConfig,
): CreateInitialStateResult {
  let maxUndoCount: number | null = null;
  if (config.mode === 'competitive') {
    const requested = config.maxUndoCount ?? DEFAULT_COMPETITIVE_MAX_UNDO_COUNT;
    if (!Number.isInteger(requested) || requested < 0) {
      return {
        ok: false,
        errors: [
          {
            rule: 6,
            severity: 'error',
            code: 'INVALID_MODE_CONFIG',
            message: 'maxUndoCount must be a non-negative integer in competitive mode',
            path: 'config.maxUndoCount',
          },
        ],
      };
    }
    maxUndoCount = requested;
  }

  const validation = validateLevel(level, config.limits);
  if (!validation.valid) {
    return { ok: false, errors: validation.errors };
  }

  const limits = normalizeLimits(level.limits, config.limits);
  const compiled = compileStaticLevel(level, limits);
  const state = buildInitialEngineState(compiled, config.mode, maxUndoCount);

  return {
    ok: true,
    state,
    warnings: validation.warnings,
  };
}

/**
 * Executes a single discrete, pure, atomic transition on `state` without mutating it.
 */
export function step(state: EngineState, action: EngineAction): StepResult {
  switch (action.type) {
    case 'move':
      return applyMove(state, action.direction);
    case 'undo':
      return applyUndo(state);
    case 'reset':
      return applyReset(state);
  }
}
