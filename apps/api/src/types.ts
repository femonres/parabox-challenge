import type { Context } from 'hono';
import type {
  API_RATE_LIMITS,
  AttemptStatus,
  EngineMode,
  FriendshipStatus,
  LevelCategory,
  LevelDefinition,
  LevelSummary,
  LevelVisibility,
  MultiplayerMode,
  MultiplayerOutcome,
  MultiplayerPhase,
  PublicProfile,
  ReplayCompressionCodec,
  SolvabilityStatus,
  ValidationIssue,
} from '@parabox/shared';

export type ClockFn = () => number;

export interface AuthUser {
  readonly userId: string;
  readonly email?: string;
  readonly role?: string;
}

export interface ApiEnv {
  Variables: {
    requestId: string;
    user: AuthUser | null;
    clientIp: string;
  };
}

export interface StoredProfileRecord {
  readonly id: string;
  readonly username: string;
  readonly usernameNormalized: string;
  readonly avatarUrl: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoredFriendshipRecord {
  readonly id: string;
  readonly requesterId: string;
  readonly addresseeId: string;
  readonly status: FriendshipStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoredLevelRecord {
  readonly id: string;
  readonly authorId: string;
  readonly authorUsername: string;
  readonly title: string;
  readonly visibility: LevelVisibility;
  readonly category: LevelCategory;
  readonly solvabilityStatus: SolvabilityStatus;
  readonly competitiveEnabled: boolean;
  readonly publishedVersionId: string | null;
  readonly archivedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoredLevelVersionRecord {
  readonly id: string;
  readonly levelId: string;
  readonly versionNumber: number;
  readonly schemaVersion: number;
  readonly definition: LevelDefinition;
  readonly defaultTimeLimitMs: number;
  readonly validationWarnings: ReadonlyArray<ValidationIssue>;
  readonly createdAt: string;
}

export interface StoredAttemptRecord {
  readonly id: string;
  readonly userId: string;
  readonly levelVersionId: string;
  readonly levelId: string;
  readonly mode: EngineMode;
  readonly maxUndoCount: number | null;
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly status: AttemptStatus;
}

export interface StoredSolutionRecord {
  readonly id: string;
  readonly attemptId: string;
  readonly userId: string;
  readonly username: string;
  readonly levelVersionId: string;
  readonly levelId: string;
  readonly moveCount: number;
  readonly undoCount: number;
  readonly durationMs: number;
  readonly engineRulesVersion: string;
  readonly replayFormatVersion: number;
  readonly finalStateHash: string;
  readonly replayPayload: Uint8Array;
  readonly replayCompression: ReplayCompressionCodec;
  readonly replayUncompressedBytes: number;
  readonly replayCompressedBytes: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoredDailyChallengeRecord {
  readonly id: string;
  readonly challengeDate: string;
  readonly levelVersionId: string;
  readonly selectionSource: 'curated' | 'auto_pool';
  readonly selectedBy: string | null;
  readonly createdAt: string;
}

export interface StoredPrivateChallengeRecord {
  readonly id: string;
  readonly creatorId: string;
  readonly levelVersionId: string;
  readonly inviteCode: string;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface StoredPrivateChallengeParticipantRecord {
  readonly id: string;
  readonly challengeId: string;
  readonly userId: string;
  readonly solutionId: string | null;
  readonly joinedAt: string;
}

export interface StoredMultiplayerMatchRecord {
  readonly id: string;
  readonly roomId: string;
  readonly levelVersionId: string;
  readonly mode: MultiplayerMode;
  readonly maxPlayers: number;
  readonly maxUndoCount: number;
  readonly timeLimitMs: number;
  readonly allowProgressTiebreak: boolean;
  readonly status: MultiplayerPhase;
  readonly isPrivate: boolean;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly retainUntil: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoredMultiplayerParticipantRecord {
  readonly id: string;
  readonly matchId: string;
  readonly userId: string;
  readonly rank: number | null;
  readonly moveCount: number;
  readonly undoCount: number;
  readonly durationMs: number | null;
  readonly progressBps: number;
  readonly solved: boolean;
  readonly outcome: MultiplayerOutcome;
  readonly createdAt: string;
}

export interface RankedLeaderboardRow {
  readonly rank: number;
  readonly solutionId: string;
  readonly userId: string;
  readonly username: string;
  readonly avatarUrl: string | null;
  readonly moveCount: number;
  readonly durationMs: number;
  readonly achievedAt: string;
}

export interface LevelWithVersion {
  readonly level: StoredLevelRecord;
  readonly version: StoredLevelVersionRecord;
}

export interface DailyChallengeWithLevel {
  readonly challenge: StoredDailyChallengeRecord;
  readonly level: LevelSummary;
}

export interface PrivateChallengeDetailRow {
  readonly challenge: StoredPrivateChallengeRecord;
  readonly level: LevelSummary;
  readonly participants: ReadonlyArray<{
    readonly userId: string;
    readonly username: string;
    readonly avatarUrl: string | null;
    readonly joinedAt: string;
    readonly solutionId: string | null;
    readonly moveCount: number | null;
    readonly durationMs: number | null;
  }>;
}

export interface SolutionWithAccessContext {
  readonly solution: StoredSolutionRecord;
  readonly level: StoredLevelRecord;
  readonly isAcceptedFriendOfAuthor: boolean;
  readonly isPrivateChallengeMember: boolean;
}

export interface CompleteAttemptAndUpsertInput {
  readonly attemptId: string;
  readonly userId: string;
  readonly levelVersionId: string;
  readonly completedAt: string;
  readonly moveCount: number;
  readonly undoCount: number;
  readonly durationMs: number;
  readonly engineRulesVersion: string;
  readonly replayFormatVersion: number;
  readonly finalStateHash: string;
  readonly replayPayload: Uint8Array;
  readonly replayCompression: ReplayCompressionCodec;
  readonly replayUncompressedBytes: number;
  readonly replayCompressedBytes: number;
  readonly refreshGlobalLeaderboard: boolean;
  readonly nowIso: string;
}

export interface CompleteAttemptAndUpsertResult {
  readonly solutionId: string;
  readonly improved: boolean;
  readonly rank: number | null;
}

export interface FriendWithProfile {
  readonly friendship: StoredFriendshipRecord;
  readonly otherUser: PublicProfile;
  readonly direction: 'incoming' | 'outgoing';
}

export interface RoomDiscoveryRow {
  readonly roomId: string;
  readonly levelVersionId: string;
  readonly mode: MultiplayerMode;
  readonly phase: MultiplayerPhase;
  readonly playerCount: number;
  readonly maxPlayers: number;
  readonly isPrivate: boolean;
  readonly createdAt: string;
}

export interface RateLimitRuleConfig {
  readonly limit: number;
  readonly windowMs: number;
}

export type RateLimitsConfig = {
  readonly [K in keyof typeof API_RATE_LIMITS]: number;
};

export interface JwtVerifier {
  verify(token: string): Promise<AuthUser>;
}

export interface CreateApiAppOptions {
  readonly repository: import('./repository/types.js').ApiRepository;
  readonly jwtVerifier: JwtVerifier;
  readonly corsOrigins?: ReadonlyArray<string>;
  readonly allowLanCors?: boolean;
  readonly rateLimiter?: import('./rateLimiter.js').SlidingWindowRateLimiter;
  readonly rateLimits?: Partial<RateLimitsConfig>;
  readonly clock?: ClockFn;
  readonly replayCompression?: ReplayCompressionCodec;
  readonly serviceName?: string;
  readonly serviceVersion?: string;
  readonly trustProxyHeaders?: boolean;
  readonly getClientIp?: (c: Context<ApiEnv>) => string | undefined;
  readonly allowQuickGuestAuth?: boolean;
  readonly guestJwtSecret?: string;
}
