import { describe, expect, it } from 'vitest';
import {
  EngineActionSchema,
  EngineEventSchema,
  GoalProgressSchema,
  MiniBoardPatchSchema,
  MiniBoardViewSchema,
  RejectionReasonSchema,
} from '../index.js';

const SAMPLE_HASH = 'a'.repeat(64);

describe('@parabox/shared — engine actions, events & mini-board schemas', () => {
  it('validates all EngineAction variants and rejects invalid direction casing', () => {
    expect(EngineActionSchema.safeParse({ type: 'move', direction: 'UP' }).success).toBe(true);
    expect(EngineActionSchema.safeParse({ type: 'undo' }).success).toBe(true);
    expect(EngineActionSchema.safeParse({ type: 'reset' }).success).toBe(true);
    expect(EngineActionSchema.safeParse({ type: 'move', direction: 'up' }).success).toBe(false);
  });

  it('enumerates all 15 RejectionReason codes including BLOCKED_BY_IMMOVABLE, BLOCKED_BY_GATE, and BLOCKED_BY_ONE_WAY', () => {
    const reasons = [
      'ALREADY_SOLVED',
      'BLOCKED_BY_WALL',
      'BLOCKED_BY_BOUNDARY',
      'BLOCKED_BY_ENTITY',
      'BLOCKED_BY_IMMOVABLE',
      'BLOCKED_BY_GATE',
      'BLOCKED_BY_ONE_WAY',
      'OPENING_MISSING',
      'OPENING_NOT_CENTERED_OR_EVEN_SIDE',
      'AMBIGUOUS_EXIT_STACK',
      'CYCLE_DETECTED',
      'MAX_DEPTH_EXCEEDED',
      'MAX_RESOLUTION_STEPS_EXCEEDED',
      'NOTHING_TO_UNDO',
      'UNDO_LIMIT_REACHED',
    ] as const;

    expect(RejectionReasonSchema.options).toHaveLength(15);
    for (const reason of reasons) {
      expect(RejectionReasonSchema.safeParse(reason).success).toBe(true);
    }
  });

  it('validates all 8 discriminated EngineEvent variants', () => {
    const events = [
      {
        type: 'entity_moved',
        eventIndex: 0,
        stepDepth: 0,
        entityId: 'p1',
        entityKind: 'player',
        spaceId: 'root',
        fromPos: { x: 1, y: 1 },
        toPos: { x: 2, y: 1 },
        direction: 'RIGHT',
        cause: 'swapped',
      },
      {
        type: 'entered_box',
        eventIndex: 1,
        stepDepth: 0,
        entityId: 'p1',
        entityKind: 'player',
        fromSpaceId: 'root',
        fromPos: { x: 2, y: 1 },
        toSpaceId: 's1',
        toPos: { x: 0, y: 2 },
        containerEntityId: 'c1',
        containerInstanceId: 'inst1',
        entrySide: 'LEFT',
        direction: 'RIGHT',
        newContainmentDepth: 1,
        cause: 'swallowed',
      },
      {
        type: 'exited_box',
        eventIndex: 2,
        stepDepth: 0,
        entityId: 'p1',
        entityKind: 'player',
        fromSpaceId: 's1',
        fromPos: { x: 4, y: 2 },
        toSpaceId: 'root',
        toPos: { x: 4, y: 1 },
        containerEntityId: 'c1',
        containerInstanceId: 'inst1',
        exitSide: 'RIGHT',
        direction: 'RIGHT',
        newContainmentDepth: 0,
        cause: 'direct',
      },
      {
        type: 'goal_state_changed',
        eventIndex: 3,
        goalId: 'g1',
        spaceId: 'root',
        required: true,
        satisfied: true,
      },
      {
        type: 'level_solved',
        eventIndex: 4,
        moveCount: 12,
        undoCount: 1,
        stateHash: SAMPLE_HASH,
      },
      {
        type: 'undo_applied',
        eventIndex: 0,
        restoredMoveCount: 5,
        undoCount: 1,
        remainingUndos: 9,
        stateHash: SAMPLE_HASH,
      },
      {
        type: 'reset_applied',
        eventIndex: 0,
        moveCount: 5,
        undoCount: 1,
        remainingUndos: 9,
        stateHash: SAMPLE_HASH,
      },
      {
        type: 'action_rejected',
        eventIndex: 0,
        actionType: 'move',
        reason: 'CYCLE_DETECTED',
        spaceId: 'root',
        pos: { x: 1, y: 1 },
        direction: 'RIGHT',
      },
    ] as const;

    for (const event of events) {
      expect(EngineEventSchema.safeParse(event).success).toBe(true);
    }
  });

  it('validates GoalProgress, MiniBoardView and MiniBoardPatch compact contracts', () => {
    expect(
      GoalProgressSchema.safeParse({
        totalRequired: 2,
        satisfiedRequired: 1,
        totalOptional: 1,
        satisfiedOptional: 0,
        progressBps: 5000,
        satisfiedGoalIds: ['g1'],
      }).success,
    ).toBe(true);

    expect(
      GoalProgressSchema.safeParse({
        totalRequired: 2,
        satisfiedRequired: 1,
        totalOptional: 0,
        satisfiedOptional: 0,
        progressBps: 10_001,
        satisfiedGoalIds: [],
      }).success,
    ).toBe(false);

    expect(
      MiniBoardViewSchema.safeParse({
        v: 1,
        activeSpaceIndex: 0,
        playerDepth: 1,
        parentContainerIndex: 2,
        entities: [
          [0, 1, 2],
          [1, 3, 2],
        ],
        satisfiedRequired: 1,
        totalRequired: 2,
        progressBps: 5000,
        moveCount: 7,
        undoCount: 0,
        status: 'playing',
      }).success,
    ).toBe(true);

    expect(
      MiniBoardPatchSchema.safeParse({
        v: 1,
        activeSpaceIndex: 0,
        updated: [[0, 2, 2]],
        removedEntityIndices: [],
        satisfiedRequired: 1,
        progressBps: 5000,
        moveCount: 8,
        undoCount: 0,
        status: 'playing',
      }).success,
    ).toBe(true);
  });
});
