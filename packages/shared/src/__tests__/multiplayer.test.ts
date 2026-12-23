import { describe, expect, it } from 'vitest';
import {
  MultiplayerRoomStateSnapshotSchema,
  WsClientMessageSchema,
  WsServerEventSchema,
} from '../index.js';

const USER_ID = '550e8400-e29b-41d4-a716-446655440000';
const LEVEL_VER_ID = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';
const SAMPLE_HASH = 'c'.repeat(64);

describe('@parabox/shared — Colyseus multiplayer protocol schemas', () => {
  it('validates client -> server WS messages', () => {
    expect(WsClientMessageSchema.safeParse({ type: 'ready', ready: true }).success).toBe(true);
    expect(
      WsClientMessageSchema.safeParse({ type: 'move', seq: 1, direction: 'LEFT' }).success,
    ).toBe(true);
    expect(WsClientMessageSchema.safeParse({ type: 'undo', seq: 2 }).success).toBe(true);
    expect(WsClientMessageSchema.safeParse({ type: 'reset', seq: 3 }).success).toBe(true);
    expect(WsClientMessageSchema.safeParse({ type: 'move', seq: -1, direction: 'UP' }).success).toBe(
      false,
    );
  });

  it('validates room snapshot with live mini-board and 8-player capacity (MP-01, MP-02, MP-04)', () => {
    const snapshot = {
      roomId: 'room_abc',
      phase: 'playing',
      mode: 'competitive_moves',
      maxPlayers: 8,
      maxUndoCount: 10,
      timeLimitMs: 180_000,
      allowProgressTiebreak: true,
      levelVersionId: LEVEL_VER_ID,
      startedAtMs: 1_766_500_000_000,
      players: {
        [USER_ID]: {
          userId: USER_ID,
          username: 'player_one',
          connected: true,
          ready: true,
          moveCount: 14,
          undoCount: 2,
          progressBps: 5000,
          solved: false,
          finishedAtMs: null,
          durationMs: null,
          miniBoardState: {
            v: 1,
            activeSpaceIndex: 0,
            playerDepth: 0,
            parentContainerIndex: null,
            entities: [[0, 2, 2]],
            satisfiedRequired: 1,
            totalRequired: 2,
            progressBps: 5000,
            moveCount: 14,
            undoCount: 2,
            status: 'playing',
          },
        },
      },
    };

    expect(MultiplayerRoomStateSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it('validates server -> client WS events including opponent mini-board patches and match_finished', () => {
    const serverEvents = [
      {
        type: 'match_start',
        roomId: 'room_abc',
        levelVersionId: LEVEL_VER_ID,
        startedAtMs: 1_766_500_000_000,
        config: {
          mode: 'first_to_solve',
          maxPlayers: 8,
          maxUndoCount: 10,
          timeLimitMs: 120_000,
          allowProgressTiebreak: false,
        },
      },
      {
        type: 'action_applied',
        seq: 1,
        events: [],
        stateHash: SAMPLE_HASH,
        moveCount: 1,
        undoCount: 0,
        progressBps: 0,
      },
      {
        type: 'opponent_miniboard_patch',
        userId: USER_ID,
        update: {
          v: 1,
          activeSpaceIndex: 0,
          updated: [[0, 3, 2]],
          removedEntityIndices: [],
          satisfiedRequired: 1,
          progressBps: 5000,
          moveCount: 15,
          undoCount: 2,
          status: 'playing',
        },
      },
      {
        type: 'action_rejected',
        seq: 2,
        reason: 'UNDO_LIMIT_REACHED',
      },
      {
        type: 'player_finished',
        userId: USER_ID,
        moveCount: 22,
        durationMs: 31_400,
        finishedAtMs: 1_766_500_031_400,
      },
      {
        type: 'match_finished',
        roomId: 'room_abc',
        mode: 'first_to_solve',
        finishedAtMs: 1_766_500_031_400,
        standings: [
          {
            userId: USER_ID,
            username: 'player_one',
            rank: 1,
            outcome: 'win',
            moveCount: 22,
            undoCount: 2,
            progressBps: 10_000,
            solved: true,
            durationMs: 31_400,
          },
        ],
      },
    ] as const;

    for (const ev of serverEvents) {
      expect(WsServerEventSchema.safeParse(ev).success).toBe(true);
    }
  });
});
