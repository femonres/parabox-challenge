import * as z from 'zod';
import {
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  MAX_MULTIPLAYER_PLAYERS,
  MIN_MULTIPLAYER_PLAYERS,
} from './constants.js';
import {
  EngineEventSchema,
  MiniBoardUpdateSchema,
  MiniBoardViewSchema,
  RejectionReasonSchema,
} from './engine.js';
import { LevelDefinitionSchema } from './level.js';
import { DirectionSchema, Sha256HexSchema } from './primitives.js';
import { ReplayInputSchema } from './replay.js';

export const MultiplayerModeSchema = z.enum(['first_to_solve', 'competitive_moves']);

export const MultiplayerPhaseSchema = z.enum([
  'waiting',
  'countdown',
  'playing',
  'finished',
  'aborted',
]);

export const MultiplayerOutcomeSchema = z.enum(['win', 'loss', 'tie', 'aborted']);

export const MultiplayerMatchEndReasonSchema = z.enum([
  'solved',
  'all_solved',
  'time_expired',
  'null_match',
  'aborted',
]);

export const WsProtocolRejectionReasonSchema = z.enum([
  'RATE_LIMITED',
  'OUT_OF_ORDER_SEQ',
  'MATCH_NOT_PLAYING',
  'INVALID_MESSAGE',
  'NOT_HOST',
  'LEVEL_NOT_VERIFIED',
  'INVALID_PHASE',
]);

export const WsRejectionReasonSchema = z.union([
  RejectionReasonSchema,
  WsProtocolRejectionReasonSchema,
]);

export const MultiplayerRoomConfigSchema = z.strictObject({
  mode: MultiplayerModeSchema,
  maxPlayers: z.number().int().min(MIN_MULTIPLAYER_PLAYERS).max(MAX_MULTIPLAYER_PLAYERS),
  maxUndoCount: z.number().int().nonnegative(),
  timeLimitMs: z.number().int().positive(),
  allowProgressTiebreak: z.boolean(),
});

export const MultiplayerJoinCreateOptionsSchema = z.strictObject({
  levelVersionId: z.uuid().optional(),
  randomLevel: z.boolean().default(false),
  mode: MultiplayerModeSchema.default('first_to_solve'),
  maxPlayers: z
    .number()
    .int()
    .min(MIN_MULTIPLAYER_PLAYERS)
    .max(MAX_MULTIPLAYER_PLAYERS)
    .default(MAX_MULTIPLAYER_PLAYERS),
  maxUndoCount: z.number().int().nonnegative().default(DEFAULT_COMPETITIVE_MAX_UNDO_COUNT),
  timeLimitMs: z.number().int().positive().max(3_600_000).optional(),
  allowProgressTiebreak: z.boolean().default(false),
  isPrivate: z.boolean().default(false),
});

export const VerifiedLevelOptionSchema = z.strictObject({
  levelVersionId: z.uuid(),
  levelId: z.uuid(),
  title: z.string().min(1).max(120),
  defaultTimeLimitMs: z.number().int().positive(),
});

// Client -> Server Colyseus messages (API_CONTRACTS.md §3, MP-06, MP-07)
export const WsReadyMessageSchema = z.strictObject({
  type: z.literal('ready'),
  ready: z.boolean(),
});

export const WsMoveMessageSchema = z.strictObject({
  type: z.literal('move'),
  seq: z.number().int().nonnegative(),
  direction: DirectionSchema,
});

export const WsUndoMessageSchema = z.strictObject({
  type: z.literal('undo'),
  seq: z.number().int().nonnegative(),
});

export const WsResetMessageSchema = z.strictObject({
  type: z.literal('reset'),
  seq: z.number().int().nonnegative(),
});

export const WsRematchMessageSchema = z.strictObject({
  type: z.literal('rematch'),
});

export const WsSelectLevelMessageSchema = z.strictObject({
  type: z.literal('select_level'),
  levelVersionId: z.uuid().optional(),
  random: z.boolean().optional(),
});

export const WsClientMessageSchema = z.discriminatedUnion('type', [
  WsReadyMessageSchema,
  WsMoveMessageSchema,
  WsUndoMessageSchema,
  WsResetMessageSchema,
  WsRematchMessageSchema,
  WsSelectLevelMessageSchema,
]);

// Synchronized room state DTOs (mirroring @colyseus/schema fields)
export const MultiplayerPlayerSnapshotSchema = z.strictObject({
  userId: z.uuid(),
  username: z.string().min(1).max(32),
  connected: z.boolean(),
  ready: z.boolean(),
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  progressBps: z.number().int().min(0).max(10_000),
  solved: z.boolean(),
  finishedAtMs: z.number().int().nonnegative().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  miniBoardState: MiniBoardViewSchema.nullable(),
});

export const MultiplayerRoomStateSnapshotSchema = z.strictObject({
  roomId: z.string().min(1).max(64),
  phase: MultiplayerPhaseSchema,
  mode: MultiplayerModeSchema,
  maxPlayers: z.number().int().min(MIN_MULTIPLAYER_PLAYERS).max(MAX_MULTIPLAYER_PLAYERS),
  maxUndoCount: z.number().int().nonnegative(),
  timeLimitMs: z.number().int().positive(),
  allowProgressTiebreak: z.boolean(),
  levelVersionId: z.uuid(),
  startedAtMs: z.number().int().nonnegative().nullable(),
  hostUserId: z.uuid().nullable().optional(),
  matchNumber: z.number().int().positive().optional(),
  isPrivate: z.boolean().optional(),
  countdownEndsAtMs: z.number().int().nonnegative().nullable().optional(),
  endsAtMs: z.number().int().nonnegative().nullable().optional(),
  players: z.record(z.string(), MultiplayerPlayerSnapshotSchema),
});

export const MultiplayerStandingEntrySchema = z.strictObject({
  userId: z.uuid(),
  username: z.string().min(1).max(32),
  rank: z.number().int().positive().nullable(),
  outcome: MultiplayerOutcomeSchema,
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  progressBps: z.number().int().min(0).max(10_000),
  solved: z.boolean(),
  durationMs: z.number().int().nonnegative().nullable(),
});

// Server -> Client Colyseus events (API_CONTRACTS.md §3)
export const WsRoomSyncEventSchema = z.strictObject({
  type: z.literal('room_sync'),
  roomId: z.string().min(1).max(64),
  matchNumber: z.number().int().positive(),
  levelVersionId: z.uuid(),
  levelTitle: z.string().min(1).max(120),
  level: LevelDefinitionSchema,
  appliedInputs: z.array(ReplayInputSchema),
  stateHash: Sha256HexSchema,
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  progressBps: z.number().int().min(0).max(10_000),
  availableLevels: z.array(VerifiedLevelOptionSchema).optional(),
  opponentMiniBoards: z.record(z.string(), MiniBoardViewSchema).optional(),
});

export const WsMatchStartEventSchema = z.strictObject({
  type: z.literal('match_start'),
  roomId: z.string().min(1).max(64),
  levelVersionId: z.uuid(),
  startedAtMs: z.number().int().nonnegative(),
  config: MultiplayerRoomConfigSchema,
  matchNumber: z.number().int().positive().optional(),
  levelTitle: z.string().min(1).max(120).optional(),
  level: LevelDefinitionSchema.optional(),
  endsAtMs: z.number().int().nonnegative().optional(),
});

export const WsActionAppliedEventSchema = z.strictObject({
  type: z.literal('action_applied'),
  seq: z.number().int().nonnegative(),
  events: z.array(EngineEventSchema),
  stateHash: Sha256HexSchema,
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  progressBps: z.number().int().min(0).max(10_000),
});

export const WsOpponentMiniBoardPatchEventSchema = z.strictObject({
  type: z.literal('opponent_miniboard_patch'),
  userId: z.uuid(),
  update: MiniBoardUpdateSchema,
});

export const WsActionRejectedEventSchema = z.strictObject({
  type: z.literal('action_rejected'),
  seq: z.number().int().nonnegative(),
  reason: WsRejectionReasonSchema,
});

export const WsPlayerFinishedEventSchema = z.strictObject({
  type: z.literal('player_finished'),
  userId: z.uuid(),
  moveCount: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  finishedAtMs: z.number().int().nonnegative(),
});

export const WsMatchFinishedEventSchema = z.strictObject({
  type: z.literal('match_finished'),
  roomId: z.string().min(1).max(64),
  mode: MultiplayerModeSchema,
  finishedAtMs: z.number().int().nonnegative(),
  standings: z.array(MultiplayerStandingEntrySchema),
  matchNumber: z.number().int().positive().optional(),
  isNullMatch: z.boolean().optional(),
  reason: MultiplayerMatchEndReasonSchema.optional(),
});

export const WsRematchResetEventSchema = z.strictObject({
  type: z.literal('rematch_reset'),
  roomId: z.string().min(1).max(64),
  matchNumber: z.number().int().positive(),
  levelVersionId: z.uuid(),
  levelTitle: z.string().min(1).max(120),
});

export const WsServerEventSchema = z.discriminatedUnion('type', [
  WsRoomSyncEventSchema,
  WsMatchStartEventSchema,
  WsActionAppliedEventSchema,
  WsOpponentMiniBoardPatchEventSchema,
  WsActionRejectedEventSchema,
  WsPlayerFinishedEventSchema,
  WsMatchFinishedEventSchema,
  WsRematchResetEventSchema,
]);

export type MultiplayerMode = z.infer<typeof MultiplayerModeSchema>;
export type MultiplayerPhase = z.infer<typeof MultiplayerPhaseSchema>;
export type MultiplayerOutcome = z.infer<typeof MultiplayerOutcomeSchema>;
export type MultiplayerMatchEndReason = z.infer<typeof MultiplayerMatchEndReasonSchema>;
export type WsProtocolRejectionReason = z.infer<typeof WsProtocolRejectionReasonSchema>;
export type WsRejectionReason = z.infer<typeof WsRejectionReasonSchema>;
export type MultiplayerRoomConfig = z.infer<typeof MultiplayerRoomConfigSchema>;
export type MultiplayerJoinCreateOptions = z.infer<typeof MultiplayerJoinCreateOptionsSchema>;
export type VerifiedLevelOption = z.infer<typeof VerifiedLevelOptionSchema>;
export type WsReadyMessage = z.infer<typeof WsReadyMessageSchema>;
export type WsMoveMessage = z.infer<typeof WsMoveMessageSchema>;
export type WsUndoMessage = z.infer<typeof WsUndoMessageSchema>;
export type WsResetMessage = z.infer<typeof WsResetMessageSchema>;
export type WsRematchMessage = z.infer<typeof WsRematchMessageSchema>;
export type WsSelectLevelMessage = z.infer<typeof WsSelectLevelMessageSchema>;
export type WsClientMessage = z.infer<typeof WsClientMessageSchema>;
export type MultiplayerPlayerSnapshot = z.infer<typeof MultiplayerPlayerSnapshotSchema>;
export type MultiplayerRoomStateSnapshot = z.infer<typeof MultiplayerRoomStateSnapshotSchema>;
export type MultiplayerStandingEntry = z.infer<typeof MultiplayerStandingEntrySchema>;
export type WsRoomSyncEvent = z.infer<typeof WsRoomSyncEventSchema>;
export type WsMatchStartEvent = z.infer<typeof WsMatchStartEventSchema>;
export type WsActionAppliedEvent = z.infer<typeof WsActionAppliedEventSchema>;
export type WsOpponentMiniBoardPatchEvent = z.infer<typeof WsOpponentMiniBoardPatchEventSchema>;
export type WsActionRejectedEvent = z.infer<typeof WsActionRejectedEventSchema>;
export type WsPlayerFinishedEvent = z.infer<typeof WsPlayerFinishedEventSchema>;
export type WsMatchFinishedEvent = z.infer<typeof WsMatchFinishedEventSchema>;
export type WsRematchResetEvent = z.infer<typeof WsRematchResetEventSchema>;
export type WsServerEvent = z.infer<typeof WsServerEventSchema>;
