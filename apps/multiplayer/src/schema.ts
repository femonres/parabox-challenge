import { schema, t, type SchemaType } from '@colyseus/schema';
import {
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  MAX_MULTIPLAYER_PLAYERS,
  type MultiplayerMode,
  type MultiplayerPhase,
} from '@parabox/shared';

export const ParaboxPlayerState = schema(
  {
    sessionId: t.string().default(''),
    userId: t.string().default(''),
    username: t.string().default(''),
    connected: t.boolean().default(true),
    ready: t.boolean().default(false),
    moveCount: t.int32().default(0),
    undoCount: t.int32().default(0),
    progressBps: t.int32().default(0),
    solved: t.boolean().default(false),
    finishedAtMs: t.float64().default(0),
    durationMs: t.float64().default(-1),
  },
  'ParaboxPlayerState',
);

export type ParaboxPlayerState = SchemaType<typeof ParaboxPlayerState>;

export const ParaboxRoomState = schema(
  {
    roomId: t.string().default(''),
    phase: t.string<MultiplayerPhase>().default('waiting'),
    mode: t.string<MultiplayerMode>().default('first_to_solve'),
    maxPlayers: t.int32().default(MAX_MULTIPLAYER_PLAYERS),
    maxUndoCount: t.int32().default(DEFAULT_COMPETITIVE_MAX_UNDO_COUNT),
    timeLimitMs: t.int32().default(180_000),
    allowProgressTiebreak: t.boolean().default(false),
    isPrivate: t.boolean().default(false),
    levelVersionId: t.string().default(''),
    levelTitle: t.string().default(''),
    hostUserId: t.string().default(''),
    matchNumber: t.int32().default(1),
    startedAtMs: t.float64().default(0),
    countdownEndsAtMs: t.float64().default(0),
    endsAtMs: t.float64().default(0),
    players: t.map(ParaboxPlayerState),
  },
  'ParaboxRoomState',
);

export type ParaboxRoomState = SchemaType<typeof ParaboxRoomState>;
