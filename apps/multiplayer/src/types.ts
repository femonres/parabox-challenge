import type { Server as HttpServer } from 'node:http';
import type { Server } from '@colyseus/core';
import type {
  LevelDefinition,
  MultiplayerMatchEndReason,
  MultiplayerMode,
  MultiplayerOutcome,
  MultiplayerPhase,
  MultiplayerStandingEntry,
  VerifiedLevelOption,
} from '@parabox/shared';

export type ClockFn = () => number;
export type StorageMode = 'memory' | 'postgres';

export interface AuthenticatedUser {
  readonly userId: string;
  readonly email?: string;
  readonly role?: string;
  readonly username?: string;
}

export interface RoomAuthData {
  readonly userId: string;
  readonly username: string;
  readonly email?: string;
}

export interface MultiplayerJwtVerifier {
  verify(token: string): Promise<AuthenticatedUser>;
}

export interface VerifiedLevelRecord extends VerifiedLevelOption {
  readonly definition: LevelDefinition;
}

export interface PersistedParticipantInput {
  readonly userId: string;
  readonly rank: number | null;
  readonly moveCount: number;
  readonly undoCount: number;
  readonly durationMs: number | null;
  readonly progressBps: number;
  readonly solved: boolean;
  readonly outcome: MultiplayerOutcome;
}

export interface PersistedMatchInput {
  readonly roomKey: string;
  readonly levelVersionId: string;
  readonly mode: MultiplayerMode;
  readonly maxPlayers: number;
  readonly maxUndoCount: number;
  readonly timeLimitMs: number;
  readonly allowProgressTiebreak: boolean;
  readonly isPrivate: boolean;
  readonly status: MultiplayerPhase;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly participants: ReadonlyArray<PersistedParticipantInput>;
}

export interface StoredMultiplayerMatch {
  readonly id: string;
  readonly roomKey: string;
  readonly levelVersionId: string;
  readonly mode: MultiplayerMode;
  readonly maxPlayers: number;
  readonly maxUndoCount: number;
  readonly timeLimitMs: number;
  readonly allowProgressTiebreak: boolean;
  readonly isPrivate: boolean;
  readonly status: MultiplayerPhase;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly retainUntil: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoredMultiplayerParticipant {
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

export interface MultiplayerRepository {
  readonly storageKind: StorageMode;
  listVerifiedLevels(): Promise<VerifiedLevelRecord[]>;
  getVerifiedLevelByVersionId(levelVersionId: string): Promise<VerifiedLevelRecord | null>;
  getUsername(userId: string): Promise<string | null>;
  upsertMatch(input: PersistedMatchInput): Promise<StoredMultiplayerMatch>;
  getMatchByRoomKey(roomKey: string): Promise<StoredMultiplayerMatch | null>;
  close?(): Promise<void>;
}

export interface RateLimiterConfig {
  readonly sustainedPerSec?: number;
  readonly burstCapacity?: number;
  readonly maxViolationsBeforeDisconnect?: number;
  readonly clock?: ClockFn;
}

export interface RateLimitConsumeResult {
  readonly allowed: boolean;
  readonly violations: number;
  readonly shouldDisconnect: boolean;
  readonly remainingTokens: number;
}

export interface StandingsPlayerInput {
  readonly userId: string;
  readonly username: string;
  readonly moveCount: number;
  readonly undoCount: number;
  readonly progressBps: number;
  readonly solved: boolean;
  readonly finishedAtMs: number | null;
  readonly durationMs: number | null;
}

export interface ComputeStandingsParams {
  readonly mode: MultiplayerMode;
  readonly allowProgressTiebreak: boolean;
  readonly players: ReadonlyArray<StandingsPlayerInput>;
  readonly allConnectedSolved?: boolean;
}

export interface StandingsResult {
  readonly standings: MultiplayerStandingEntry[];
  readonly isNullMatch: boolean;
  readonly reason: MultiplayerMatchEndReason;
}

export interface ParaboxRoomMetadata {
  readonly roomId: string;
  readonly levelVersionId: string;
  readonly levelTitle: string;
  readonly mode: MultiplayerMode;
  readonly phase: MultiplayerPhase;
  readonly maxPlayers: number;
  readonly isPrivate: boolean;
  readonly matchNumber: number;
}

export interface RoomRuntimeDeps {
  readonly repository: MultiplayerRepository;
  readonly jwtVerifier: MultiplayerJwtVerifier;
  readonly countdownMs: number;
  readonly graceSeconds: number;
  readonly miniBoardIntervalMs: number;
  readonly clock: ClockFn;
  readonly random: () => number;
  readonly rateLimiter: {
    readonly sustainedPerSec: number;
    readonly burstCapacity: number;
    readonly maxViolationsBeforeDisconnect: number;
  };
}

export interface MultiplayerServerOptions {
  readonly repository?: MultiplayerRepository;
  readonly jwtVerifier?: MultiplayerJwtVerifier;
  readonly jwtSecret?: string;
  readonly jwksUrl?: string;
  readonly allowQuickGuestAuth?: boolean;
  readonly guestJwtSecret?: string;
  readonly port?: number;
  readonly host?: string;
  readonly corsOrigins?: ReadonlyArray<string>;
  readonly corsAllowLan?: boolean;
  readonly countdownMs?: number;
  readonly graceSeconds?: number;
  readonly miniBoardIntervalMs?: number;
  readonly clock?: ClockFn;
  readonly random?: () => number;
  readonly rateLimiter?: Omit<RateLimiterConfig, 'clock'>;
  readonly greet?: boolean;
  readonly gracefullyShutdown?: boolean;
}

export interface MultiplayerServerHandle {
  readonly server: Server;
  readonly httpServer: HttpServer;
  listen(port?: number, host?: string): Promise<number>;
  shutdown(): Promise<void>;
  getPort(): number;
}
