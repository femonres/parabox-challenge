import { gzipSync } from 'node:zlib';
import type { LevelDefinition, ReplayInput } from '@parabox/shared';
import { buildReplayFromInputs } from '@parabox/game-engine';
import type {
  StoredAttemptRecord,
  StoredDailyChallengeRecord,
  StoredFriendshipRecord,
  StoredLevelRecord,
  StoredLevelVersionRecord,
  StoredMultiplayerMatchRecord,
  StoredMultiplayerParticipantRecord,
  StoredPrivateChallengeParticipantRecord,
  StoredPrivateChallengeRecord,
  StoredProfileRecord,
  StoredSolutionRecord,
} from './types.js';

export const SEED_IDS = {
  aliceId: '11111111-1111-4111-8111-111111111111',
  bobId: '22222222-2222-4222-8222-222222222222',
  carolId: '33333333-3333-4333-8333-333333333333',
  friendshipAliceBobId: '44444444-4444-4444-8444-444444444401',
  level1Id: '55555555-5555-4555-8555-555555555501',
  level2Id: '55555555-5555-4555-8555-555555555502',
  level3Id: '55555555-5555-4555-8555-555555555503',
  level4ArchivedId: '55555555-5555-4555-8555-555555555504',
  version1Id: '66666666-6666-4666-8666-666666666601',
  version2Id: '66666666-6666-4666-8666-666666666602',
  version3Id: '66666666-6666-4666-8666-666666666603',
  version4ArchivedId: '66666666-6666-4666-8666-666666666604',
  attempt1Id: '77777777-7777-4777-8777-777777777701',
  attempt2Id: '77777777-7777-4777-8777-777777777702',
  attempt3Id: '77777777-7777-4777-8777-777777777703',
  attempt4Id: '77777777-7777-4777-8777-777777777704',
  attempt5ActiveId: '77777777-7777-4777-8777-777777777705',
  solution1AliceId: '88888888-8888-4888-8888-888888888801',
  solution2BobId: '88888888-8888-4888-8888-888888888802',
  solution3CarolId: '88888888-8888-4888-8888-888888888803',
  solution4BobArchivedId: '88888888-8888-4888-8888-888888888804',
  dailyChallengeId: '99999999-9999-4999-8999-999999999901',
  privateChallengeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  privateChallengeCode: 'PBOX-SEED01',
  privateParticipantAliceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaab01',
  privateParticipantBobId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaab02',
  match1FinishedId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
  match2AbortedId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02',
} as const;

export interface SeedDataset {
  readonly profiles: StoredProfileRecord[];
  readonly friendships: StoredFriendshipRecord[];
  readonly levels: StoredLevelRecord[];
  readonly levelVersions: StoredLevelVersionRecord[];
  readonly attempts: StoredAttemptRecord[];
  readonly solutions: StoredSolutionRecord[];
  readonly dailyChallenges: StoredDailyChallengeRecord[];
  readonly privateChallenges: StoredPrivateChallengeRecord[];
  readonly privateChallengeParticipants: StoredPrivateChallengeParticipantRecord[];
  readonly multiplayerMatches: StoredMultiplayerMatchRecord[];
  readonly multiplayerParticipants: StoredMultiplayerParticipantRecord[];
}

function buildSeededSolution(params: {
  id: string;
  attemptId: string;
  userId: string;
  username: string;
  levelVersionId: string;
  level: LevelDefinition;
  inputs: ReadonlyArray<ReplayInput>;
  durationMs: number;
  achievedAt: string;
}): StoredSolutionRecord {
  const replay = buildReplayFromInputs(
    params.level,
    { mode: 'competitive', maxUndoCount: 10 },
    params.inputs,
    {
      levelVersionId: params.levelVersionId,
      executionTimeMs: params.durationMs,
    },
  );
  const jsonBytes = Buffer.from(JSON.stringify(replay), 'utf8');
  const compressed = gzipSync(jsonBytes, { level: 6 });

  return {
    id: params.id,
    attemptId: params.attemptId,
    userId: params.userId,
    username: params.username,
    levelVersionId: params.levelVersionId,
    levelId: params.level.levelId,
    moveCount: replay.moveCount,
    undoCount: replay.undoCount,
    durationMs: params.durationMs,
    engineRulesVersion: replay.engineRulesVersion,
    replayFormatVersion: replay.replayFormatVersion,
    finalStateHash: replay.finalResult.finalStateHash,
    replayPayload: new Uint8Array(compressed),
    replayCompression: 'gzip',
    replayUncompressedBytes: jsonBytes.byteLength,
    replayCompressedBytes: compressed.byteLength,
    createdAt: params.achievedAt,
    updatedAt: params.achievedAt,
  };
}

/**
 * Builds deterministic in-memory fixtures matching `supabase/seed.sql` (v3.0.0) identically.
 */
export function createSeedDataset(): SeedDataset {
  const level1Def: LevelDefinition = {
    levelId: SEED_IDS.level1Id,
    levelSchemaVersion: 3,
    title: 'Intro Recursive Push',
    category: 'official',
    solvabilityStatus: 'verified',
    defaultTimeLimitMs: 180000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [
          { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 },
          { x: 0, y: 4 }, { x: 1, y: 4 }, { x: 2, y: 4 }, { x: 3, y: 4 }, { x: 4, y: 4 },
          { x: 4, y: 1 }, { x: 4, y: 2 }, { x: 4, y: 3 },
        ],
        goals: [
          { goalId: 'g_player_root', position: { x: 1, y: 2 }, kind: 'player', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
      {
        spaceId: 'inner_a',
        width: 3,
        height: 3,
        themeColor: 'cyan',
        walls: [
          { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 },
          { x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 },
        ],
        goals: [
          { goalId: 'g_box_inner', position: { x: 2, y: 1 }, kind: 'box', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
    ],
    entities: [
      { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
      { entityId: 'box_1', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
      {
        entityId: 'container_1',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 3, y: 2 },
        instanceId: 'inst_inner_a_1',
        targetSpaceId: 'inner_a',
        color: null,
      },
    ],
  };

  const level2Def: LevelDefinition = {
    levelId: SEED_IDS.level2Id,
    levelSchemaVersion: 3,
    title: 'Twin Containers',
    category: 'competitive',
    solvabilityStatus: 'verified',
    defaultTimeLimitMs: 240000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [
          { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 4 }, { x: 4, y: 4 },
        ],
        goals: [
          { goalId: 'g_blue_root', position: { x: 3, y: 3 }, kind: 'colored', requiredColor: 'blue', required: true },
          { goalId: 'g_player_root', position: { x: 1, y: 3 }, kind: 'player', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
      {
        spaceId: 'vault_blue',
        width: 3,
        height: 3,
        themeColor: 'blue',
        walls: [
          { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 },
          { x: 2, y: 1 },
          { x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 },
        ],
        goals: [
          { goalId: 'g_box_vault', position: { x: 1, y: 1 }, kind: 'box', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
    ],
    entities: [
      { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 1 } },
      { entityId: 'cbox_blue', kind: 'colored_box', spaceId: 'root', position: { x: 2, y: 3 }, color: 'blue' },
      {
        entityId: 'container_vault',
        kind: 'container_box',
        spaceId: 'root',
        position: { x: 3, y: 1 },
        instanceId: 'inst_vault_1',
        targetSpaceId: 'vault_blue',
        color: 'blue',
      },
      { entityId: 'box_inner', kind: 'solid_box', spaceId: 'vault_blue', position: { x: 0, y: 1 } },
    ],
  };

  const level3Def: LevelDefinition = {
    levelId: SEED_IDS.level3Id,
    levelSchemaVersion: 3,
    title: 'Friends Sandbox Draft',
    category: 'community',
    solvabilityStatus: 'unverified',
    defaultTimeLimitMs: 300000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [{ x: 2, y: 0 }, { x: 2, y: 4 }],
        goals: [
          { goalId: 'g_box_1', position: { x: 3, y: 2 }, kind: 'box', requiredColor: null, required: true },
          { goalId: 'g_player_1', position: { x: 2, y: 2 }, kind: 'player', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
    ],
    entities: [
      { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
      { entityId: 'box_1', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
    ],
  };

  const level4Def: LevelDefinition = {
    levelId: SEED_IDS.level4ArchivedId,
    levelSchemaVersion: 3,
    title: 'Legacy Vault Puzzle',
    category: 'official',
    solvabilityStatus: 'verified',
    defaultTimeLimitMs: 180000,
    rootSpaceId: 'root',
    spaces: [
      {
        spaceId: 'root',
        width: 5,
        height: 5,
        themeColor: 'slate',
        walls: [{ x: 4, y: 2 }],
        goals: [
          { goalId: 'g_box_legacy', position: { x: 3, y: 2 }, kind: 'box', requiredColor: null, required: true },
          { goalId: 'g_player_legacy', position: { x: 2, y: 2 }, kind: 'player', requiredColor: null, required: true },
        ],
        specialTiles: [],
      },
    ],
    entities: [
      { entityId: 'player_1', kind: 'player', spaceId: 'root', position: { x: 1, y: 2 } },
      { entityId: 'box_legacy', kind: 'solid_box', spaceId: 'root', position: { x: 2, y: 2 } },
    ],
  };

  const profiles: StoredProfileRecord[] = [
    {
      id: SEED_IDS.aliceId,
      username: 'Alice_Parabox',
      usernameNormalized: 'alice_parabox',
      avatarUrl: 'https://example.invalid/avatars/alice.png',
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-01-01T10:00:00.000Z',
    },
    {
      id: SEED_IDS.bobId,
      username: 'Bob_Recursive',
      usernameNormalized: 'bob_recursive',
      avatarUrl: 'https://example.invalid/avatars/bob.png',
      createdAt: '2026-01-01T10:05:00.000Z',
      updatedAt: '2026-01-01T10:05:00.000Z',
    },
    {
      id: SEED_IDS.carolId,
      username: 'Carol_Solver',
      usernameNormalized: 'carol_solver',
      avatarUrl: null,
      createdAt: '2026-01-01T10:10:00.000Z',
      updatedAt: '2026-01-01T10:10:00.000Z',
    },
  ];

  const friendships: StoredFriendshipRecord[] = [
    {
      id: SEED_IDS.friendshipAliceBobId,
      requesterId: SEED_IDS.aliceId,
      addresseeId: SEED_IDS.bobId,
      status: 'accepted',
      createdAt: '2026-01-02T12:00:00.000Z',
      updatedAt: '2026-01-02T12:05:00.000Z',
    },
  ];

  const levels: StoredLevelRecord[] = [
    {
      id: SEED_IDS.level1Id,
      authorId: SEED_IDS.aliceId,
      authorUsername: 'Alice_Parabox',
      title: 'Intro Recursive Push',
      visibility: 'public',
      category: 'official',
      solvabilityStatus: 'verified',
      competitiveEnabled: true,
      publishedVersionId: SEED_IDS.version1Id,
      archivedAt: null,
      createdAt: '2026-01-03T09:00:00.000Z',
      updatedAt: '2026-01-03T09:00:00.000Z',
    },
    {
      id: SEED_IDS.level2Id,
      authorId: SEED_IDS.aliceId,
      authorUsername: 'Alice_Parabox',
      title: 'Twin Containers',
      visibility: 'public',
      category: 'competitive',
      solvabilityStatus: 'verified',
      competitiveEnabled: true,
      publishedVersionId: SEED_IDS.version2Id,
      archivedAt: null,
      createdAt: '2026-01-04T09:00:00.000Z',
      updatedAt: '2026-01-04T09:00:00.000Z',
    },
    {
      id: SEED_IDS.level3Id,
      authorId: SEED_IDS.aliceId,
      authorUsername: 'Alice_Parabox',
      title: 'Friends Sandbox Draft',
      visibility: 'friends',
      category: 'community',
      solvabilityStatus: 'unverified',
      competitiveEnabled: false,
      publishedVersionId: SEED_IDS.version3Id,
      archivedAt: null,
      createdAt: '2026-01-05T09:00:00.000Z',
      updatedAt: '2026-01-05T09:00:00.000Z',
    },
    {
      id: SEED_IDS.level4ArchivedId,
      authorId: SEED_IDS.bobId,
      authorUsername: 'Bob_Recursive',
      title: 'Legacy Vault Puzzle',
      visibility: 'public',
      category: 'official',
      solvabilityStatus: 'verified',
      competitiveEnabled: true,
      publishedVersionId: SEED_IDS.version4ArchivedId,
      archivedAt: '2026-01-10T10:00:00.000Z',
      createdAt: '2026-01-06T09:00:00.000Z',
      updatedAt: '2026-01-10T10:00:00.000Z',
    },
  ];

  const levelVersions: StoredLevelVersionRecord[] = [
    {
      id: SEED_IDS.version1Id,
      levelId: SEED_IDS.level1Id,
      versionNumber: 1,
      schemaVersion: 3,
      definition: level1Def,
      defaultTimeLimitMs: 180000,
      validationWarnings: [],
      createdAt: '2026-01-03T09:00:00.000Z',
    },
    {
      id: SEED_IDS.version2Id,
      levelId: SEED_IDS.level2Id,
      versionNumber: 1,
      schemaVersion: 3,
      definition: level2Def,
      defaultTimeLimitMs: 240000,
      validationWarnings: [],
      createdAt: '2026-01-04T09:00:00.000Z',
    },
    {
      id: SEED_IDS.version3Id,
      levelId: SEED_IDS.level3Id,
      versionNumber: 1,
      schemaVersion: 3,
      definition: level3Def,
      defaultTimeLimitMs: 300000,
      validationWarnings: [],
      createdAt: '2026-01-05T09:00:00.000Z',
    },
    {
      id: SEED_IDS.version4ArchivedId,
      levelId: SEED_IDS.level4ArchivedId,
      versionNumber: 1,
      schemaVersion: 3,
      definition: level4Def,
      defaultTimeLimitMs: 180000,
      validationWarnings: [],
      createdAt: '2026-01-06T09:00:00.000Z',
    },
  ];

  const attempts: StoredAttemptRecord[] = [
    {
      id: SEED_IDS.attempt1Id,
      userId: SEED_IDS.aliceId,
      levelVersionId: SEED_IDS.version1Id,
      levelId: SEED_IDS.level1Id,
      mode: 'competitive',
      maxUndoCount: 10,
      startedAt: '2026-12-20T12:00:00.000Z',
      completedAt: '2026-12-20T12:00:14.500Z',
      status: 'completed',
    },
    {
      id: SEED_IDS.attempt2Id,
      userId: SEED_IDS.bobId,
      levelVersionId: SEED_IDS.version1Id,
      levelId: SEED_IDS.level1Id,
      mode: 'competitive',
      maxUndoCount: 10,
      startedAt: '2026-12-20T12:10:00.000Z',
      completedAt: '2026-12-20T12:10:14.500Z',
      status: 'completed',
    },
    {
      id: SEED_IDS.attempt3Id,
      userId: SEED_IDS.carolId,
      levelVersionId: SEED_IDS.version1Id,
      levelId: SEED_IDS.level1Id,
      mode: 'competitive',
      maxUndoCount: 10,
      startedAt: '2026-12-20T12:20:00.000Z',
      completedAt: '2026-12-20T12:20:19.200Z',
      status: 'completed',
    },
    {
      id: SEED_IDS.attempt4Id,
      userId: SEED_IDS.bobId,
      levelVersionId: SEED_IDS.version4ArchivedId,
      levelId: SEED_IDS.level4ArchivedId,
      mode: 'competitive',
      maxUndoCount: 10,
      startedAt: '2026-01-08T15:00:00.000Z',
      completedAt: '2026-01-08T15:00:04.200Z',
      status: 'completed',
    },
    {
      id: SEED_IDS.attempt5ActiveId,
      userId: SEED_IDS.aliceId,
      levelVersionId: SEED_IDS.version2Id,
      levelId: SEED_IDS.level2Id,
      mode: 'normal',
      maxUndoCount: null,
      startedAt: '2026-12-22T09:00:00.000Z',
      completedAt: null,
      status: 'active',
    },
  ];

  const level1Inputs: ReplayInput[] = [
    { type: 'move', direction: 'RIGHT' },
    { type: 'move', direction: 'RIGHT' },
    { type: 'move', direction: 'RIGHT' },
    { type: 'move', direction: 'LEFT' },
    { type: 'move', direction: 'LEFT' },
    { type: 'move', direction: 'LEFT' },
  ];

  const level1CarolInputs: ReplayInput[] = [
    { type: 'move', direction: 'UP' },
    { type: 'undo' },
    ...level1Inputs,
  ];

  const level4Inputs: ReplayInput[] = [{ type: 'move', direction: 'RIGHT' }];

  const solutions: StoredSolutionRecord[] = [
    buildSeededSolution({
      id: SEED_IDS.solution1AliceId,
      attemptId: SEED_IDS.attempt1Id,
      userId: SEED_IDS.aliceId,
      username: 'Alice_Parabox',
      levelVersionId: SEED_IDS.version1Id,
      level: level1Def,
      inputs: level1Inputs,
      durationMs: 14500,
      achievedAt: '2026-12-20T12:00:14.500Z',
    }),
    buildSeededSolution({
      id: SEED_IDS.solution2BobId,
      attemptId: SEED_IDS.attempt2Id,
      userId: SEED_IDS.bobId,
      username: 'Bob_Recursive',
      levelVersionId: SEED_IDS.version1Id,
      level: level1Def,
      inputs: level1Inputs,
      durationMs: 14500,
      achievedAt: '2026-12-20T12:10:14.500Z',
    }),
    buildSeededSolution({
      id: SEED_IDS.solution3CarolId,
      attemptId: SEED_IDS.attempt3Id,
      userId: SEED_IDS.carolId,
      username: 'Carol_Solver',
      levelVersionId: SEED_IDS.version1Id,
      level: level1Def,
      inputs: level1CarolInputs,
      durationMs: 19200,
      achievedAt: '2026-12-20T12:20:19.200Z',
    }),
    buildSeededSolution({
      id: SEED_IDS.solution4BobArchivedId,
      attemptId: SEED_IDS.attempt4Id,
      userId: SEED_IDS.bobId,
      username: 'Bob_Recursive',
      levelVersionId: SEED_IDS.version4ArchivedId,
      level: level4Def,
      inputs: level4Inputs,
      durationMs: 4200,
      achievedAt: '2026-01-08T15:00:04.200Z',
    }),
  ];

  const dailyChallenges: StoredDailyChallengeRecord[] = [
    {
      id: SEED_IDS.dailyChallengeId,
      challengeDate: '2026-12-23',
      levelVersionId: SEED_IDS.version1Id,
      selectionSource: 'curated',
      selectedBy: SEED_IDS.aliceId,
      createdAt: '2026-12-22T23:00:00.000Z',
    },
  ];

  const privateChallenges: StoredPrivateChallengeRecord[] = [
    {
      id: SEED_IDS.privateChallengeId,
      creatorId: SEED_IDS.aliceId,
      levelVersionId: SEED_IDS.version1Id,
      inviteCode: SEED_IDS.privateChallengeCode,
      expiresAt: '2027-12-31T23:59:59.000Z',
      createdAt: '2026-12-20T11:00:00.000Z',
    },
  ];

  const privateChallengeParticipants: StoredPrivateChallengeParticipantRecord[] = [
    {
      id: SEED_IDS.privateParticipantAliceId,
      challengeId: SEED_IDS.privateChallengeId,
      userId: SEED_IDS.aliceId,
      solutionId: SEED_IDS.solution1AliceId,
      joinedAt: '2026-12-20T11:00:00.000Z',
    },
    {
      id: SEED_IDS.privateParticipantBobId,
      challengeId: SEED_IDS.privateChallengeId,
      userId: SEED_IDS.bobId,
      solutionId: SEED_IDS.solution2BobId,
      joinedAt: '2026-12-20T11:05:00.000Z',
    },
  ];

  const multiplayerMatches: StoredMultiplayerMatchRecord[] = [
    {
      id: SEED_IDS.match1FinishedId,
      roomId: 'room_seed_finished_01',
      levelVersionId: SEED_IDS.version1Id,
      mode: 'competitive_moves',
      maxPlayers: 4,
      maxUndoCount: 10,
      timeLimitMs: 180000,
      allowProgressTiebreak: true,
      status: 'finished',
      isPrivate: false,
      startedAt: '2026-12-20T18:00:00.000Z',
      endedAt: '2026-12-20T18:01:30.000Z',
      retainUntil: null,
      createdAt: '2026-12-20T17:59:00.000Z',
      updatedAt: '2026-12-20T18:01:30.000Z',
    },
    {
      id: SEED_IDS.match2AbortedId,
      roomId: 'room_seed_aborted_expired_01',
      levelVersionId: SEED_IDS.version2Id,
      mode: 'first_to_solve',
      maxPlayers: 2,
      maxUndoCount: 10,
      timeLimitMs: 240000,
      allowProgressTiebreak: false,
      status: 'aborted',
      isPrivate: false,
      startedAt: '2025-01-10T10:00:00.000Z',
      endedAt: '2025-01-10T10:05:00.000Z',
      retainUntil: '2025-02-09T10:05:00.000Z',
      createdAt: '2025-01-10T09:59:00.000Z',
      updatedAt: '2025-01-10T10:05:00.000Z',
    },
  ];

  const multiplayerParticipants: StoredMultiplayerParticipantRecord[] = [
    {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbc01',
      matchId: SEED_IDS.match1FinishedId,
      userId: SEED_IDS.aliceId,
      rank: 1,
      moveCount: 6,
      undoCount: 0,
      durationMs: 14500,
      progressBps: 10000,
      solved: true,
      outcome: 'tie',
      createdAt: '2026-12-20T18:00:00.000Z',
    },
    {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbc02',
      matchId: SEED_IDS.match1FinishedId,
      userId: SEED_IDS.bobId,
      rank: 1,
      moveCount: 6,
      undoCount: 0,
      durationMs: 14500,
      progressBps: 10000,
      solved: true,
      outcome: 'tie',
      createdAt: '2026-12-20T18:00:00.000Z',
    },
    {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbc03',
      matchId: SEED_IDS.match2AbortedId,
      userId: SEED_IDS.aliceId,
      rank: null,
      moveCount: 3,
      undoCount: 0,
      durationMs: null,
      progressBps: 2500,
      solved: false,
      outcome: 'aborted',
      createdAt: '2025-01-10T10:00:00.000Z',
    },
  ];

  return {
    profiles,
    friendships,
    levels,
    levelVersions,
    attempts,
    solutions,
    dailyChallenges,
    privateChallenges,
    privateChallengeParticipants,
    multiplayerMatches,
    multiplayerParticipants,
  };
}
