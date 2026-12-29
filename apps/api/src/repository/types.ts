import type {
  ArchiveLevelResponse,
  EngineMode,
  FriendshipStatus,
  LevelCategory,
  LevelDefinition,
  LevelSummary,
  LevelVisibility,
  MultiplayerMode,
  SolvabilityStatus,
  ValidationIssue,
} from '@parabox/shared';
import type { CreatedIdCursor, LeaderboardCursor, RoomCursor } from '../cursor.js';
import type {
  CompleteAttemptAndUpsertInput,
  CompleteAttemptAndUpsertResult,
  DailyChallengeWithLevel,
  FriendWithProfile,
  LevelWithVersion,
  PrivateChallengeDetailRow,
  RankedLeaderboardRow,
  RoomDiscoveryRow,
  SolutionWithAccessContext,
  StoredAttemptRecord,
  StoredFriendshipRecord,
  StoredLevelRecord,
  StoredLevelVersionRecord,
  StoredMultiplayerMatchRecord,
  StoredPrivateChallengeRecord,
  StoredProfileRecord,
} from '../types.js';

export interface ListLevelsFilter {
  readonly viewerId: string | null;
  readonly category?: LevelCategory;
  readonly visibility?: LevelVisibility;
  readonly mine?: boolean;
  readonly cursor?: CreatedIdCursor;
  readonly limit: number;
}

export interface CreateLevelInput {
  readonly authorId: string;
  readonly title: string;
  readonly visibility: LevelVisibility;
  readonly definition: LevelDefinition;
  readonly validationWarnings: ReadonlyArray<ValidationIssue>;
  readonly nowIso: string;
}

export interface UpdateLevelInput {
  readonly levelId: string;
  readonly title?: string;
  readonly visibility?: LevelVisibility;
  readonly definition?: LevelDefinition;
  readonly validationWarnings?: ReadonlyArray<ValidationIssue>;
  readonly nowIso: string;
}

export interface PublishLevelInput {
  readonly levelId: string;
  readonly versionId: string;
  readonly visibility: LevelVisibility;
  readonly category: LevelCategory;
  readonly solvabilityStatus: SolvabilityStatus;
  readonly competitiveEnabled: boolean;
  readonly nowIso: string;
  readonly refreshGlobalLeaderboard: boolean;
}

export interface CreateAttemptInput {
  readonly userId: string;
  readonly levelVersionId: string;
  readonly mode: EngineMode;
  readonly maxUndoCount: number | null;
  readonly startedAt: string;
}

export interface LeaderboardQueryInput {
  readonly levelVersionId: string;
  readonly scope: 'global' | 'friends';
  readonly viewerId: string | null;
  readonly cursor?: LeaderboardCursor;
  readonly limit: number;
}

export interface ListFriendsFilter {
  readonly userId: string;
  readonly status?: FriendshipStatus;
  readonly cursor?: CreatedIdCursor;
  readonly limit: number;
}

export interface CreatePrivateChallengeInput {
  readonly creatorId: string;
  readonly levelVersionId: string;
  readonly inviteCode: string;
  readonly expiresAt: string;
  readonly nowIso: string;
}

export interface CreateRoomInput {
  readonly roomId: string;
  readonly levelVersionId: string;
  readonly mode: MultiplayerMode;
  readonly maxPlayers: number;
  readonly maxUndoCount: number;
  readonly timeLimitMs: number;
  readonly allowProgressTiebreak: boolean;
  readonly isPrivate: boolean;
  readonly nowIso: string;
}

export interface ListRoomsFilter {
  readonly cursor?: RoomCursor;
  readonly limit: number;
}

export interface ApiRepository {
  // Profiles
  getProfileById(userId: string): Promise<StoredProfileRecord | null>;
  getProfileByUsername(username: string): Promise<StoredProfileRecord | null>;
  updateProfile(
    userId: string,
    patch: { readonly username?: string; readonly avatarUrl?: string | null },
    nowIso: string,
  ): Promise<StoredProfileRecord>;
  ensureGuestProfile?(
    userId: string,
    username: string,
    nowIso: string,
  ): Promise<StoredProfileRecord>;

  // Friendships
  isAcceptedFriend(userAId: string, userBId: string): Promise<boolean>;
  listFriends(filter: ListFriendsFilter): Promise<FriendWithProfile[]>;
  getFriendshipById(friendshipId: string): Promise<StoredFriendshipRecord | null>;
  getFriendshipBetween(userAId: string, userBId: string): Promise<StoredFriendshipRecord | null>;
  createFriendRequest(
    requesterId: string,
    addresseeId: string,
    nowIso: string,
  ): Promise<FriendWithProfile>;
  updateFriendshipStatus(
    friendshipId: string,
    status: FriendshipStatus,
    viewerId: string,
    nowIso: string,
  ): Promise<FriendWithProfile>;
  deleteFriendship(friendshipId: string): Promise<void>;

  // Levels & Versions
  listLevels(filter: ListLevelsFilter): Promise<LevelSummary[]>;
  getLevelById(levelId: string): Promise<StoredLevelRecord | null>;
  getLevelVersionById(versionId: string): Promise<StoredLevelVersionRecord | null>;
  getLatestLevelVersion(levelId: string): Promise<StoredLevelVersionRecord | null>;
  getLevelSummaryByVersionId(versionId: string): Promise<{
    readonly level: StoredLevelRecord;
    readonly version: StoredLevelVersionRecord;
    readonly summary: LevelSummary;
  } | null>;
  createLevel(input: CreateLevelInput): Promise<LevelWithVersion>;
  updateLevel(input: UpdateLevelInput): Promise<LevelWithVersion>;
  deleteOrArchiveLevel(levelId: string, nowIso: string): Promise<ArchiveLevelResponse>;
  publishLevel(input: PublishLevelInput): Promise<LevelWithVersion>;

  // Attempts & Solutions
  createAttempt(input: CreateAttemptInput): Promise<StoredAttemptRecord>;
  getAttemptById(attemptId: string): Promise<StoredAttemptRecord | null>;
  completeAttemptAndUpsertSolution(
    input: CompleteAttemptAndUpsertInput,
  ): Promise<CompleteAttemptAndUpsertResult>;
  getSolutionWithAccessContext(
    solutionId: string,
    viewerId: string | null,
  ): Promise<SolutionWithAccessContext | null>;

  // Leaderboards
  getLeaderboard(input: LeaderboardQueryInput): Promise<RankedLeaderboardRow[]>;

  // Daily Challenges
  getOrSelectDailyChallenge(challengeDate: string, nowIso: string): Promise<DailyChallengeWithLevel | null>;
  getDailyChallengeByDate(challengeDate: string): Promise<DailyChallengeWithLevel | null>;

  // Private Challenges
  createPrivateChallenge(input: CreatePrivateChallengeInput): Promise<StoredPrivateChallengeRecord>;
  getPrivateChallengeByCode(code: string): Promise<PrivateChallengeDetailRow | null>;
  isPrivateChallengeMember(challengeId: string, userId: string): Promise<boolean>;
  joinPrivateChallenge(challengeId: string, userId: string, nowIso: string): Promise<void>;

  // Multiplayer Rooms
  listActiveRooms(filter: ListRoomsFilter): Promise<RoomDiscoveryRow[]>;
  createRoom(input: CreateRoomInput): Promise<StoredMultiplayerMatchRecord>;

  // Optional cleanup hook
  close?(): Promise<void>;
}
