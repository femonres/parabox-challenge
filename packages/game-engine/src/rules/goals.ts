import type {
  EngineEvent,
  EntityId,
  GoalDefinition,
  GoalId,
  GoalProgress,
} from '@parabox/shared';
import { isBoxKind, occupancyKey } from '../model/geometry.js';
import type { CompiledStaticLevel, EntityState } from '../model/types.js';

export function isGoalSatisfied(
  goal: GoalDefinition,
  occupant: EntityState | undefined,
): boolean {
  if (!occupant) return false;
  switch (goal.kind) {
    case 'player':
      return occupant.kind === 'player';
    case 'box':
      return isBoxKind(occupant.kind);
    case 'colored':
      return isBoxKind(occupant.kind) && occupant.color === goal.requiredColor;
  }
}

export function evaluateGoalProgress(
  compiled: CompiledStaticLevel,
  occupancyIndex: ReadonlyMap<string, EntityId>,
  entities: ReadonlyMap<EntityId, EntityState>,
): GoalProgress {
  let totalRequired = 0;
  let satisfiedRequired = 0;
  let totalOptional = 0;
  let satisfiedOptional = 0;
  const satisfiedGoalIds: GoalId[] = [];

  for (const spaceId of compiled.orderedSpaceIds) {
    const space = compiled.spacesById.get(spaceId)!;
    for (const goal of space.goals) {
      const occId = occupancyIndex.get(occupancyKey(spaceId, goal.position.x, goal.position.y));
      const occupant = occId !== undefined ? entities.get(occId) : undefined;
      const satisfied = isGoalSatisfied(goal, occupant);

      if (goal.required) {
        totalRequired += 1;
        if (satisfied) satisfiedRequired += 1;
      } else {
        totalOptional += 1;
        if (satisfied) satisfiedOptional += 1;
      }

      if (satisfied) {
        satisfiedGoalIds.push(goal.goalId);
      }
    }
  }

  const progressBps =
    totalRequired > 0 ? Math.floor((satisfiedRequired * 10_000) / totalRequired) : 0;

  return {
    totalRequired,
    satisfiedRequired,
    totalOptional,
    satisfiedOptional,
    progressBps,
    satisfiedGoalIds,
  };
}

/**
 * Emits `goal_state_changed` events in deterministic order for every goal whose
 * satisfaction state flipped between `prevProgress` and `nextProgress`.
 */
export function buildGoalStateChangedEvents(
  compiled: CompiledStaticLevel,
  prevProgress: GoalProgress,
  nextProgress: GoalProgress,
  startEventIndex: number,
): EngineEvent[] {
  const prevSet = new Set(prevProgress.satisfiedGoalIds);
  const nextSet = new Set(nextProgress.satisfiedGoalIds);
  const events: EngineEvent[] = [];
  let eventIndex = startEventIndex;

  for (const spaceId of compiled.orderedSpaceIds) {
    const space = compiled.spacesById.get(spaceId)!;
    for (const goal of space.goals) {
      const wasSatisfied = prevSet.has(goal.goalId);
      const isSatisfied = nextSet.has(goal.goalId);
      if (wasSatisfied !== isSatisfied) {
        events.push({
          type: 'goal_state_changed',
          eventIndex,
          goalId: goal.goalId,
          spaceId,
          required: goal.required,
          satisfied: isSatisfied,
        });
        eventIndex += 1;
      }
    }
  }

  return events;
}
