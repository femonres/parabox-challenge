import * as z from 'zod';
import {
  API_PAGINATION_DEFAULTS,
  DEFAULT_COMPETITIVE_MAX_UNDO_COUNT,
  MAX_MULTIPLAYER_PLAYERS,
  MIN_MULTIPLAYER_PLAYERS,
} from './constants.js';
import { LevelDefinitionSchema, LevelValidationResultSchema } from './level.js';
import { MultiplayerModeSchema, MultiplayerPhaseSchema } from './multiplayer.js';
import {
  EngineModeSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  LevelCategorySchema,
  LevelVisibilitySchema,
  Sha256HexSchema,
  SolvabilityStatusSchema,
} from './primitives.js';
import { ReplayPayloadSchema } from './replay.js';

// Standard Error Envelope (API_CONTRACTS.md §1)
export const ApiErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'REPLAY_VERIFICATION_FAILED',
  'LEVEL_VALIDATION_FAILED',
  'INTERNAL_ERROR',
]);

export const ApiErrorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: ApiErrorCodeSchema,
    message: z.string().min(1),
    details: z.record(z.string(), z.unknown()).optional(),
    requestId: z.string().min(1),
  }),
});

// Cursor Pagination (API-02)
export const CursorPaginationQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(API_PAGINATION_DEFAULTS.maxLimit)
    .default(API_PAGINATION_DEFAULTS.defaultLimit),
});

export function createCursorPageSchema<T extends z.ZodType>(itemSchema: T) {
  return z.strictObject({
    items: z.array(itemSchema),
    nextCursor: z.string().min(1).nullable(),
    hasMore: z.boolean(),
  });
}

// Health
export const HealthResponseSchema = z.strictObject({
  status: z.literal('ok'),
  service: z.string().min(1),
  version: z.string().min(1),
  engineRulesVersion: z.string().min(1),
  storage: z.enum(['memory', 'postgres']).optional(),
  guestAuthEnabled: z.boolean().optional(),
});

// Profiles & Local/LAN Quick Guest Auth (opt-in via ALLOW_QUICK_GUEST_AUTH=true)
export const UsernameSchema = z
  .string()
  .min(3)
  .max(32)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Username may contain only letters, digits, underscores, and hyphens');

export const GuestTokenRequestSchema = z.strictObject({
  username: UsernameSchema,
  clientId: z.uuid().optional(),
});

export const GuestTokenResponseSchema = z.strictObject({
  token: z.string().min(1),
  userId: z.uuid(),
  username: UsernameSchema,
  expiresInSeconds: z.number().int().positive(),
});

export const PublicProfileSchema = z.strictObject({
  id: z.uuid(),
  username: UsernameSchema,
  avatarUrl: z.url().nullable(),
  createdAt: IsoDateTimeSchema,
});

export const UpdateProfileRequestSchema = z
  .strictObject({
    username: UsernameSchema.optional(),
    avatarUrl: z.url().nullable().optional(),
  })
  .refine((v) => v.username !== undefined || v.avatarUrl !== undefined, {
    message: 'At least one profile field must be provided',
  });

// Levels CRUD & Publish (GR-09)
export const ListLevelsQuerySchema = CursorPaginationQuerySchema.extend({
  category: LevelCategorySchema.optional(),
  visibility: LevelVisibilitySchema.optional(),
  mine: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional(),
});

export const CreateLevelRequestSchema = z.strictObject({
  title: z.string().min(1).max(120),
  visibility: LevelVisibilitySchema.default('private'),
  definition: LevelDefinitionSchema,
});

export const UpdateLevelRequestSchema = z
  .strictObject({
    title: z.string().min(1).max(120).optional(),
    visibility: LevelVisibilitySchema.optional(),
    definition: LevelDefinitionSchema.optional(),
  })
  .refine(
    (v) => v.title !== undefined || v.visibility !== undefined || v.definition !== undefined,
    { message: 'At least one field must be provided to update a level' },
  );

export const PublishLevelRequestSchema = z.strictObject({
  visibility: LevelVisibilitySchema.optional(),
  markAuthorTested: z.boolean().optional(),
  manualValidationDocumented: z.boolean().optional(),
  enableCompetitiveRanking: z.boolean().optional(),
  verificationReplay: ReplayPayloadSchema.optional(),
});

export const ArchiveLevelResponseSchema = z.strictObject({
  levelId: z.uuid(),
  archived: z.boolean(),
  deleted: z.boolean(),
  archivedAt: IsoDateTimeSchema.nullable(),
});

export const LevelSummarySchema = z.strictObject({
  id: z.uuid(),
  authorId: z.uuid(),
  authorUsername: UsernameSchema,
  title: z.string().min(1).max(120),
  visibility: LevelVisibilitySchema,
  category: LevelCategorySchema,
  solvabilityStatus: SolvabilityStatusSchema,
  competitiveEnabled: z.boolean(),
  publishedVersionId: z.uuid().nullable(),
  defaultTimeLimitMs: z.number().int().positive(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export const LevelsPageSchema = createCursorPageSchema(LevelSummarySchema);

export const LevelDetailResponseSchema = z.strictObject({
  level: LevelSummarySchema,
  versionId: z.uuid(),
  definition: LevelDefinitionSchema,
});

export const PublishLevelResponseSchema = z.strictObject({
  level: LevelSummarySchema,
  publishedVersionId: z.uuid(),
  validation: LevelValidationResultSchema,
});

// Attempts & Solutions (GR-08, GR-10, GR-12)
export const AttemptStatusSchema = z.enum(['active', 'completed', 'abandoned']);

export const StartAttemptRequestSchema = z.strictObject({
  levelVersionId: z.uuid(),
  mode: EngineModeSchema.default('competitive'),
  maxUndoCount: z.number().int().nonnegative().optional(),
});

export const StartAttemptResponseSchema = z.strictObject({
  attemptId: z.uuid(),
  levelVersionId: z.uuid(),
  mode: EngineModeSchema,
  maxUndoCount: z.number().int().nonnegative().nullable(),
  startedAt: IsoDateTimeSchema,
  status: AttemptStatusSchema,
});

export const SubmitSolutionRequestSchema = z.strictObject({
  attemptId: z.uuid(),
  replayPayload: ReplayPayloadSchema,
});

export const SubmitSolutionResponseSchema = z.strictObject({
  solutionId: z.uuid(),
  attemptId: z.uuid(),
  levelVersionId: z.uuid(),
  moveCount: z.number().int().nonnegative(),
  undoCount: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  finalStateHash: Sha256HexSchema,
  rank: z.number().int().positive().nullable(),
  improved: z.boolean(),
});

export const ReplayResponseSchema = z.strictObject({
  solutionId: z.uuid(),
  levelVersionId: z.uuid(),
  userId: z.uuid(),
  username: UsernameSchema,
  moveCount: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  replayPayload: ReplayPayloadSchema,
});

// Leaderboards (GR-10, API-02)
export const LeaderboardScopeSchema = z.enum(['global', 'friends']);

export const LeaderboardQuerySchema = CursorPaginationQuerySchema.extend({
  scope: LeaderboardScopeSchema.default('global'),
});

export const LeaderboardEntrySchema = z.strictObject({
  rank: z.number().int().positive(),
  solutionId: z.uuid(),
  userId: z.uuid(),
  username: UsernameSchema,
  avatarUrl: z.url().nullable(),
  moveCount: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  achievedAt: IsoDateTimeSchema,
});

export const LeaderboardPageSchema = createCursorPageSchema(LeaderboardEntrySchema);

// Friends
export const FriendshipStatusSchema = z.enum(['pending', 'accepted', 'declined', 'blocked']);
export const FriendshipDirectionSchema = z.enum(['incoming', 'outgoing']);

export const ListFriendsQuerySchema = CursorPaginationQuerySchema.extend({
  status: FriendshipStatusSchema.optional(),
});

export const SendFriendRequestSchema = z.strictObject({
  addresseeUsername: UsernameSchema,
});

export const RespondFriendRequestSchema = z.strictObject({
  action: z.enum(['accept', 'decline', 'block']),
});

export const FriendEntrySchema = z.strictObject({
  friendshipId: z.uuid(),
  user: PublicProfileSchema,
  status: FriendshipStatusSchema,
  direction: FriendshipDirectionSchema,
  createdAt: IsoDateTimeSchema,
});

export const FriendsPageSchema = createCursorPageSchema(FriendEntrySchema);

// Private & Daily Challenges
export const InviteCodeSchema = z
  .string()
  .min(6)
  .max(24)
  .regex(/^[A-Z0-9-]+$/, 'Invite code must be uppercase alphanumeric');

export const CreatePrivateChallengeRequestSchema = z.strictObject({
  levelVersionId: z.uuid(),
  expiresAt: IsoDateTimeSchema,
});

export const PrivateChallengeResponseSchema = z.strictObject({
  id: z.uuid(),
  creatorId: z.uuid(),
  levelVersionId: z.uuid(),
  inviteCode: InviteCodeSchema,
  expiresAt: IsoDateTimeSchema,
  createdAt: IsoDateTimeSchema,
});

export const PrivateChallengeParticipantSchema = z.strictObject({
  userId: z.uuid(),
  username: UsernameSchema,
  avatarUrl: z.url().nullable(),
  joinedAt: IsoDateTimeSchema,
  solutionId: z.uuid().nullable(),
  moveCount: z.number().int().nonnegative().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
});

export const PrivateChallengeDetailResponseSchema = z.strictObject({
  challenge: PrivateChallengeResponseSchema,
  level: LevelSummarySchema,
  participants: z.array(PrivateChallengeParticipantSchema),
});

export const DailyChallengeResponseSchema = z.strictObject({
  challengeDate: IsoDateSchema,
  levelVersionId: z.uuid(),
  level: LevelSummarySchema,
});

// Multiplayer Room HTTP Discovery
export const CreateMultiplayerRoomRequestSchema = z.strictObject({
  levelVersionId: z.uuid(),
  mode: MultiplayerModeSchema,
  maxPlayers: z
    .number()
    .int()
    .min(MIN_MULTIPLAYER_PLAYERS)
    .max(MAX_MULTIPLAYER_PLAYERS)
    .default(MAX_MULTIPLAYER_PLAYERS),
  maxUndoCount: z.number().int().nonnegative().default(DEFAULT_COMPETITIVE_MAX_UNDO_COUNT),
  timeLimitMs: z.number().int().positive().optional(),
  allowProgressTiebreak: z.boolean().default(false),
  isPrivate: z.boolean().default(false),
});

export const MultiplayerRoomSummarySchema = z.strictObject({
  roomId: z.string().min(1).max(64),
  levelVersionId: z.uuid(),
  mode: MultiplayerModeSchema,
  phase: MultiplayerPhaseSchema,
  playerCount: z.number().int().nonnegative(),
  maxPlayers: z.number().int().min(MIN_MULTIPLAYER_PLAYERS).max(MAX_MULTIPLAYER_PLAYERS),
  isPrivate: z.boolean(),
});

export const MultiplayerRoomsPageSchema = createCursorPageSchema(MultiplayerRoomSummarySchema);

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
export type CursorPaginationQuery = z.infer<typeof CursorPaginationQuerySchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type GuestTokenRequest = z.infer<typeof GuestTokenRequestSchema>;
export type GuestTokenResponse = z.infer<typeof GuestTokenResponseSchema>;
export type PublicProfile = z.infer<typeof PublicProfileSchema>;
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;
export type ListLevelsQuery = z.infer<typeof ListLevelsQuerySchema>;
export type CreateLevelRequest = z.infer<typeof CreateLevelRequestSchema>;
export type UpdateLevelRequest = z.infer<typeof UpdateLevelRequestSchema>;
export type PublishLevelRequest = z.infer<typeof PublishLevelRequestSchema>;
export type ArchiveLevelResponse = z.infer<typeof ArchiveLevelResponseSchema>;
export type LevelSummary = z.infer<typeof LevelSummarySchema>;
export type LevelsPage = z.infer<typeof LevelsPageSchema>;
export type LevelDetailResponse = z.infer<typeof LevelDetailResponseSchema>;
export type PublishLevelResponse = z.infer<typeof PublishLevelResponseSchema>;
export type AttemptStatus = z.infer<typeof AttemptStatusSchema>;
export type StartAttemptRequest = z.infer<typeof StartAttemptRequestSchema>;
export type StartAttemptResponse = z.infer<typeof StartAttemptResponseSchema>;
export type SubmitSolutionRequest = z.infer<typeof SubmitSolutionRequestSchema>;
export type SubmitSolutionResponse = z.infer<typeof SubmitSolutionResponseSchema>;
export type ReplayResponse = z.infer<typeof ReplayResponseSchema>;
export type LeaderboardScope = z.infer<typeof LeaderboardScopeSchema>;
export type LeaderboardQuery = z.infer<typeof LeaderboardQuerySchema>;
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;
export type LeaderboardPage = z.infer<typeof LeaderboardPageSchema>;
export type FriendshipStatus = z.infer<typeof FriendshipStatusSchema>;
export type FriendshipDirection = z.infer<typeof FriendshipDirectionSchema>;
export type ListFriendsQuery = z.infer<typeof ListFriendsQuerySchema>;
export type SendFriendRequest = z.infer<typeof SendFriendRequestSchema>;
export type RespondFriendRequest = z.infer<typeof RespondFriendRequestSchema>;
export type FriendEntry = z.infer<typeof FriendEntrySchema>;
export type FriendsPage = z.infer<typeof FriendsPageSchema>;
export type CreatePrivateChallengeRequest = z.infer<typeof CreatePrivateChallengeRequestSchema>;
export type PrivateChallengeResponse = z.infer<typeof PrivateChallengeResponseSchema>;
export type PrivateChallengeParticipant = z.infer<typeof PrivateChallengeParticipantSchema>;
export type PrivateChallengeDetailResponse = z.infer<typeof PrivateChallengeDetailResponseSchema>;
export type DailyChallengeResponse = z.infer<typeof DailyChallengeResponseSchema>;
export type CreateMultiplayerRoomRequest = z.infer<typeof CreateMultiplayerRoomRequestSchema>;
export type MultiplayerRoomSummary = z.infer<typeof MultiplayerRoomSummarySchema>;
export type MultiplayerRoomsPage = z.infer<typeof MultiplayerRoomsPageSchema>;
