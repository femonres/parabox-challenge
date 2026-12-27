export const CURRENT_LEVEL_SCHEMA_VERSION = 3 as const;
export const CURRENT_REPLAY_FORMAT_VERSION = 1 as const;
export const ENGINE_RULES_VERSION = '3.0.0' as const;

export const CHECKPOINT_INTERVAL = 25 as const;
export const DEFAULT_COMPETITIVE_MAX_UNDO_COUNT = 10 as const;

export const MIN_MULTIPLAYER_PLAYERS = 2 as const;
export const MAX_MULTIPLAYER_PLAYERS = 8 as const;
export const MULTIPLAYER_ROOM_NAME = 'parabox_match' as const;
export const DEFAULT_RECONNECTION_GRACE_SECONDS = 30 as const;
export const DEFAULT_MULTIPLAYER_COUNTDOWN_MS = 3_000 as const;
export const MINIBOARD_BROADCAST_INTERVAL_MS = 200 as const;

export const DEFAULT_ENGINE_LIMITS = {
  maxGridWidth: 32,
  maxGridHeight: 32,
  maxSpaces: 64,
  maxContainmentDepth: 16,
  maxEntitiesPerSpace: 256,
  maxReferencesPerSpace: null as number | null,
  maxResolutionStepsPerMove: 1024,
} as const;

export const REPLAY_STORAGE_LIMITS = {
  maxInputsDefault: 20_000,
  maxUncompressedBytes: 2 * 1024 * 1024, // 2 MB
  maxCompressedBytes: 512 * 1024, // 512 KB (BYTEA gzip/zstd)
  supportedCodecs: ['gzip', 'zstd'] as const,
} as const;

export const API_PAYLOAD_LIMITS = {
  defaultJsonBytes: 16 * 1024, // 16 KB
  levelJsonBytes: 256 * 1024, // 256 KB
  replayUncompressedBytes: REPLAY_STORAGE_LIMITS.maxUncompressedBytes,
  replayCompressedBytes: REPLAY_STORAGE_LIMITS.maxCompressedBytes,
} as const;

export const API_PAGINATION_DEFAULTS = {
  defaultLimit: 20,
  maxLimit: 100,
} as const;

export const API_RATE_LIMITS = {
  publicReadPerMinByIp: 120,
  authenticatedReadPerMinByUser: 180,
  startAttemptPerMinByUser: 30,
  submitSolutionPerMinByUser: 10,
  submitSolutionPerMinByIp: 20,
  editLevelPerMinByUser: 15,
  publishLevelPerMinByUser: 5,
  socialAndRoomsPerMinByUser: 20,
  joinPrivateChallengePerMin: 10,
  wsSustainedMessagesPerSec: 20,
  wsBurstMessages: 30,
} as const;
