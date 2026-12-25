import * as z from 'zod';
import { EntityKindSchema } from './level.js';
import {
  DirectionSchema,
  EngineStatusSchema,
  EntityIdSchema,
  GoalIdSchema,
  GridPosSchema,
  InstanceIdSchema,
  Sha256HexSchema,
  SpaceIdSchema,
} from './primitives.js';

export const EngineActionSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('move'),
    direction: DirectionSchema,
  }),
  z.strictObject({
    type: z.literal('undo'),
  }),
  z.strictObject({
    type: z.literal('reset'),
  }),
]);

export const EngineActionTypeSchema = z.enum(['move', 'undo', 'reset']);

export const RejectionReasonSchema = z.enum([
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
]);

export const MoveCauseSchema = z.enum(['direct', 'pushed', 'swallowed', 'swapped']);

export const GoalProgressSchema = z.strictObject({
  totalRequired: z.number().int().nonnegative(),
  satisfiedRequired: z.number().int().nonnegative(),
  totalOptional: z.number().int().nonnegative(),
  satisfiedOptional: z.number().int().nonnegative(),
  progressBps: z.number().int().min(0).max(10_000),
  satisfiedGoalIds: z.array(GoalIdSchema),
});

export const EntityMovedEventSchema = z.strictObject({
  type: z.literal('entity_moved'),
  eventIndex: z.number().int().nonnegative(),
  stepDepth: z.number().int().nonnegative(),
  entityId: EntityIdSchema,
  entityKind: EntityKindSchema,
  spaceId: SpaceIdSchema,
  fromPos: GridPosSchema,
  toPos: GridPosSchema,
  direction: DirectionSchema,
  cause: MoveCauseSchema,
});

export const EnteredBoxEventSchema = z.strictObject({
  type: z.literal('entered_box'),
  eventIndex: z.number().int().nonnegative(),
  stepDepth: z.number().int().nonnegative(),
  entityId: EntityIdSchema,
  entityKind: EntityKindSchema,
  fromSpaceId: SpaceIdSchema,
  fromPos: GridPosSchema,
  toSpaceId: SpaceIdSchema,
  toPos: GridPosSchema,
  containerEntityId: EntityIdSchema,
  containerInstanceId: InstanceIdSchema,
  entrySide: DirectionSchema,
  direction: DirectionSchema,
  newContainmentDepth: z.number().int().positive(),
  cause: MoveCauseSchema,
});

export const ExitedBoxEventSchema = z.strictObject({
  type: z.literal('exited_box'),
  eventIndex: z.number().int().nonnegative(),
  stepDepth: z.number().int().nonnegative(),
  entityId: EntityIdSchema,
  entityKind: EntityKindSchema,
  fromSpaceId: SpaceIdSchema,
  fromPos: GridPosSchema,
  toSpaceId: SpaceIdSchema,
  toPos: GridPosSchema,
  containerEntityId: EntityIdSchema,
  containerInstanceId: InstanceIdSchema,
  exitSide: DirectionSchema,
  direction: DirectionSchema,
  newContainmentDepth: z.number().int().nonnegative(),
  cause: MoveCauseSchema,
});

export const GoalStateChangedEventSchema = z.strictObject({
  type: z.literal('goal_state_changed'),
  eventIndex: z.number().int().nonnegative(),
  goalId: GoalIdSchema,
  spaceId: SpaceIdSchema,
  required: z.boolean(),
  satisfied: z.boolean(),
});

export const LevelSolvedEventSchema = z.strictObject({
  type: z.literal('level_solved'),
  eventIndex: z.number().int().nonnegative(),
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  stateHash: Sha256HexSchema,
});

export const UndoAppliedEventSchema = z.strictObject({
  type: z.literal('undo_applied'),
  eventIndex: z.number().int().nonnegative(),
  restoredMoveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().positive(),
  remainingUndos: z.number().int().nonnegative().nullable(),
  stateHash: Sha256HexSchema,
});

export const ResetAppliedEventSchema = z.strictObject({
  type: z.literal('reset_applied'),
  eventIndex: z.number().int().nonnegative(),
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  remainingUndos: z.number().int().nonnegative().nullable(),
  stateHash: Sha256HexSchema,
});

export const ActionRejectedEventSchema = z.strictObject({
  type: z.literal('action_rejected'),
  eventIndex: z.number().int().nonnegative(),
  actionType: EngineActionTypeSchema,
  reason: RejectionReasonSchema,
  spaceId: SpaceIdSchema.optional(),
  pos: GridPosSchema.optional(),
  direction: DirectionSchema.optional(),
  blockingEntityId: EntityIdSchema.optional(),
});

export const EngineEventSchema = z.discriminatedUnion('type', [
  EntityMovedEventSchema,
  EnteredBoxEventSchema,
  ExitedBoxEventSchema,
  GoalStateChangedEventSchema,
  LevelSolvedEventSchema,
  UndoAppliedEventSchema,
  ResetAppliedEventSchema,
  ActionRejectedEventSchema,
]);

export const MiniBoardOptionsSchema = z.strictObject({
  focus: z.enum(['player_space', 'root_space']).optional(),
});

export const MiniBoardEntityTupleSchema = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
]);

export const MiniBoardViewSchema = z.strictObject({
  v: z.literal(1),
  activeSpaceIndex: z.number().int().nonnegative(),
  playerDepth: z.number().int().nonnegative(),
  parentContainerIndex: z.number().int().nonnegative().nullable(),
  entities: z.array(MiniBoardEntityTupleSchema),
  satisfiedRequired: z.number().int().nonnegative(),
  totalRequired: z.number().int().nonnegative(),
  progressBps: z.number().int().min(0).max(10_000),
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  status: EngineStatusSchema,
});

export const MiniBoardPatchSchema = z.strictObject({
  v: z.literal(1),
  activeSpaceIndex: z.number().int().nonnegative(),
  updated: z.array(MiniBoardEntityTupleSchema),
  removedEntityIndices: z.array(z.number().int().nonnegative()),
  satisfiedRequired: z.number().int().nonnegative(),
  progressBps: z.number().int().min(0).max(10_000),
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  status: EngineStatusSchema,
});

export const MiniBoardUpdateSchema = z.union([MiniBoardViewSchema, MiniBoardPatchSchema]);

export type EngineAction = z.infer<typeof EngineActionSchema>;
export type EngineActionType = z.infer<typeof EngineActionTypeSchema>;
export type RejectionReason = z.infer<typeof RejectionReasonSchema>;
export type MoveCause = z.infer<typeof MoveCauseSchema>;
export type GoalProgress = z.infer<typeof GoalProgressSchema>;
export type EngineEvent = z.infer<typeof EngineEventSchema>;
export type MiniBoardOptions = z.infer<typeof MiniBoardOptionsSchema>;
export type MiniBoardEntityTuple = z.infer<typeof MiniBoardEntityTupleSchema>;
export type MiniBoardView = z.infer<typeof MiniBoardViewSchema>;
export type MiniBoardPatch = z.infer<typeof MiniBoardPatchSchema>;
export type MiniBoardUpdate = z.infer<typeof MiniBoardUpdateSchema>;
