import * as z from 'zod';
import { MAX_MULTIPLAYER_PLAYERS, MIN_MULTIPLAYER_PLAYERS } from './constants.js';
import {
  EngineEventSchema,
  MiniBoardUpdateSchema,
  MiniBoardViewSchema,
  RejectionReasonSchema,
} from './engine.js';
import { DirectionSchema, Sha256HexSchema } from './primitives.js';

export const MultiplayerModeSchema = z.enum(['first_to_solve', 'competitive_moves']);

export const MultiplayerPhaseSchema = z.enum([
  'waiting',
  'countdown',
  'playing',
  'finished',
  'aborted',
]);

export const MultiplayerOutcomeSchema = z.enum(['win', 'loss', 'tie', 'aborted']);

export const MultiplayerRoomConfigSchema = z.strictObject({
  mode: MultiplayerModeSchema,
  maxPlayers: z.number().int().min(MIN_MULTIPLAYER_PLAYERS).max(MAX_MULTIPLAYER_PLAYERS),
  maxUndoCount: z.number().int().nonnegative(),
  timeLimitMs: z.number().int().positive(),
  allowProgressTiebreak: z.boolean(),
});

// Client -> Server Colyseus messages (API_CONTRACTS.md §3)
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

export const WsClientMessageSchema = z.discriminatedUnion('type', [
  WsReadyMessageSchema,
  WsMoveMessageSchema,
  WsUndoMessageSchema,
  WsResetMessageSchema,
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
  players: z.record(z.string(), MultiplayerPlayerSnapshotSchema),
});

export const MultiplayerStandingEntrySchema = z.strictObject({
  userId: z.uuid(),
  username: z.string().min(1).max(32),
  rank: z.number().int().positive(),
  outcome: MultiplayerOutcomeSchema,
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  progressBps: z.number().int().min(0).max(10_000),
  solved: z.boolean(),
  durationMs: z.number().int().nonnegative().nullable(),
});

// Server -> Client Colyseus events (API_CONTRACTS.md §3)
export const WsMatchStartEventSchema = z.strictObject({
  type: z.literal('match_start'),
  roomId: z.string().min(1).max(64),
  levelVersionId: z.uuid(),
  startedAtMs: z.number().int().nonnegative(),
  config: MultiplayerRoomConfigSchema,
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
  reason: RejectionReasonSchema,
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
});

export const WsServerEventSchema = z.discriminatedUnion('type', [
  WsMatchStartEventSchema,
  WsActionAppliedEventSchema,
  WsOpponentMiniBoardPatchEventSchema,
  WsActionRejectedEventSchema,
  WsPlayerFinishedEventSchema,
  WsMatchFinishedEventSchema,
]);

export type MultiplayerMode = z.infer<typeof MultiplayerModeSchema>;
export type MultiplayerPhase = z.infer<typeof MultiplayerPhaseSchema>;
export type MultiplayerOutcome = z.infer<typeof MultiplayerOutcomeSchema>;
export type MultiplayerRoomConfig = z.infer<typeof MultiplayerRoomConfigSchema>;
export type WsReadyMessage = z.infer<typeof WsReadyMessageSchema>;
export type WsMoveMessage = z.infer<typeof WsMoveMessageSchema>;
export type WsUndoMessage = z.infer<typeof WsUndoMessageSchema>;
export type WsResetMessage = z.infer<typeof WsResetMessageSchema>;
export type WsClientMessage = z.infer<typeof WsClientMessageSchema>;
export type MultiplayerPlayerSnapshot = z.infer<typeof MultiplayerPlayerSnapshotSchema>;
export type MultiplayerRoomStateSnapshot = z.infer<typeof MultiplayerRoomStateSnapshotSchema>;
export type MultiplayerStandingEntry = z.infer<typeof MultiplayerStandingEntrySchema>;
export type WsServerEvent = z.infer<typeof WsServerEventSchema>;
