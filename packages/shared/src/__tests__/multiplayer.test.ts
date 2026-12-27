import { describe, expect, it } from 'vitest';
import {
  CURRENT_LEVEL_SCHEMA_VERSION,
  MultiplayerJoinCreateOptionsSchema,
  MultiplayerRoomStateSnapshotSchema,
  VerifiedLevelOptionSchema,
  WsClientMessageSchema,
  WsServerEventSchema,
} from '../index.js';

const USER_ID = '550e8400-e29b-41d4-a716-446655440000';
const LEVEL_ID = '55555555-5555-4555-8555-555555555501';
const LEVEL_VER_ID = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';
const SAMPLE_HASH = 'c'.repeat(64);

const MINIMAL_LEVEL = {
  levelId: LEVEL_ID,
  levelSchemaVersion: CURRENT_LEVEL_SCHEMA_VERSION,
  title: 'Minimal MP Level',
  category: 'official' as const,
  solvabilityStatus: 'verified' as const,
  defaultTimeLimitMs: 120_000,
  rootSpaceId: 'root',
  spaces: [
    {
      spaceId: 'root',
      width: 3,
      height: 3,
      walls: [],
      specialTiles: [],
      goals: [
        {
          goalId: 'g-player',
          position: { x: 2, y: 1 },
          kind: 'player' as const,
          requiredColor: null,
          required: true,
        },
      ],
    },
  ],
  entities: [
    {
      entityId: 'p1',
      kind: 'player' as const,
      spaceId: 'root',
      position: { x: 0, y: 1 },
    },
  ],
};

describe('@parabox/shared — Colyseus multiplayer protocol schemas', () => {
  it('validates client -> server WS messages including rematch (MP-06) and select_level (MP-07)', () => {
    expect(WsClientMessageSchema.safeParse({ type: 'ready', ready: true }).success).toBe(true);
    expect(
      WsClientMessageSchema.safeParse({ type: 'move', seq: 1, direction: 'LEFT' }).success,
    ).toBe(true);
    expect(WsClientMessageSchema.safeParse({ type: 'undo', seq: 2 }).success).toBe(true);
    expect(WsClientMessageSchema.safeParse({ type: 'reset', seq: 3 }).success).toBe(true);
    expect(WsClientMessageSchema.safeParse({ type: 'rematch' }).success).toBe(true);
    expect(
      WsClientMessageSchema.safeParse({ type: 'select_level', levelVersionId: LEVEL_VER_ID })
        .success,
    ).toBe(true);
    expect(
      WsClientMessageSchema.safeParse({ type: 'select_level', random: true }).success,
    ).toBe(true);
    expect(WsClientMessageSchema.safeParse({ type: 'move', seq: -1, direction: 'UP' }).success).toBe(
      false,
    );
  });

  it('validates room creation defaults aligned with GR-11 null-match and MP-01/MP-07', () => {
    const parsed = MultiplayerJoinCreateOptionsSchema.parse({});
    expect(parsed).toEqual({
      randomLevel: false,
      mode: 'first_to_solve',
      maxPlayers: 8,
      maxUndoCount: 10,
      allowProgressTiebreak: false,
      isPrivate: false,
    });

    expect(
      VerifiedLevelOptionSchema.safeParse({
        levelVersionId: LEVEL_VER_ID,
        levelId: LEVEL_ID,
        title: 'Intro Recursive Push',
        defaultTimeLimitMs: 180_000,
      }).success,
    ).toBe(true);
  });

  it('validates room snapshot with live mini-board and 8-player capacity (MP-01, MP-02, MP-04)', () => {
    const snapshot = {
      roomId: 'room_abc',
      phase: 'playing',
      mode: 'competitive_moves',
      maxPlayers: 8,
      maxUndoCount: 10,
      timeLimitMs: 180_000,
      allowProgressTiebreak: false,
      levelVersionId: LEVEL_VER_ID,
      startedAtMs: 1_766_500_000_000,
      hostUserId: USER_ID,
      matchNumber: 2,
      isPrivate: false,
      countdownEndsAtMs: null,
      endsAtMs: 1_766_500_180_000,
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

  it('validates server -> client WS events including room_sync, rematch_reset, null match, and protocol rejections', () => {
    const serverEvents = [
      {
        type: 'room_sync',
        roomId: 'room_abc',
        matchNumber: 1,
        levelVersionId: LEVEL_VER_ID,
        levelTitle: 'Minimal MP Level',
        level: MINIMAL_LEVEL,
        appliedInputs: [{ type: 'move', direction: 'RIGHT' }],
        stateHash: SAMPLE_HASH,
        moveCount: 1,
        undoCount: 0,
        progressBps: 0,
        availableLevels: [
          {
            levelVersionId: LEVEL_VER_ID,
            levelId: LEVEL_ID,
            title: 'Minimal MP Level',
            defaultTimeLimitMs: 120_000,
          },
        ],
      },
      {
        type: 'match_start',
        roomId: 'room_abc',
        levelVersionId: LEVEL_VER_ID,
        startedAtMs: 1_766_500_000_000,
        matchNumber: 1,
        levelTitle: 'Minimal MP Level',
        level: MINIMAL_LEVEL,
        endsAtMs: 1_766_500_120_000,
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
        type: 'action_rejected',
        seq: 3,
        reason: 'RATE_LIMITED',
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
        matchNumber: 1,
        isNullMatch: false,
        reason: 'solved',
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
      {
        type: 'match_finished',
        roomId: 'room_abc',
        mode: 'competitive_moves',
        finishedAtMs: 1_766_500_120_000,
        matchNumber: 2,
        isNullMatch: true,
        reason: 'null_match',
        standings: [
          {
            userId: USER_ID,
            username: 'player_one',
            rank: null,
            outcome: 'aborted',
            moveCount: 9,
            undoCount: 1,
            progressBps: 5000,
            solved: false,
            durationMs: null,
          },
        ],
      },
      {
        type: 'rematch_reset',
        roomId: 'room_abc',
        matchNumber: 3,
        levelVersionId: LEVEL_VER_ID,
        levelTitle: 'Minimal MP Level',
      },
    ] as const;

    for (const ev of serverEvents) {
      expect(WsServerEventSchema.safeParse(ev).success).toBe(true);
    }
  });
});
