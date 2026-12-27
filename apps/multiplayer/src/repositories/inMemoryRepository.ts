import { randomUUID } from 'node:crypto';
import { createMultiplayerSeedData, type SeedLevelEntry } from '../seedData.js';
import type {
  MultiplayerRepository,
  PersistedMatchInput,
  StoredMultiplayerMatch,
  StoredMultiplayerParticipant,
  VerifiedLevelRecord,
} from '../types.js';

const ABORTED_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;

export interface InMemoryMultiplayerRepositoryOptions {
  readonly seed?: boolean;
  readonly now?: () => string;
}

function cloneLevelRecord(entry: SeedLevelEntry): VerifiedLevelRecord {
  return {
    levelVersionId: entry.levelVersionId,
    levelId: entry.levelId,
    title: entry.title,
    defaultTimeLimitMs: entry.defaultTimeLimitMs,
    definition: structuredClone(entry.definition),
  };
}

export class InMemoryMultiplayerRepository implements MultiplayerRepository {
  readonly storageKind = 'memory' as const;

  private readonly usernames = new Map<string, string>();
  private readonly levels = new Map<string, SeedLevelEntry>();
  private readonly matchesByRoomKey = new Map<string, StoredMultiplayerMatch>();
  private readonly participantsByMatchId = new Map<string, Map<string, StoredMultiplayerParticipant>>();
  private readonly now: () => string;

  constructor(options?: InMemoryMultiplayerRepositoryOptions) {
    this.now = options?.now ?? (() => new Date().toISOString());
    if (options?.seed !== false) {
      const seed = createMultiplayerSeedData();
      for (const profile of seed.profiles) {
        this.usernames.set(profile.id, profile.username);
      }
      for (const level of seed.levels) {
        this.levels.set(level.levelVersionId, {
          ...level,
          definition: structuredClone(level.definition),
        });
      }
    }
  }

  upsertProfile(userId: string, username: string): void {
    this.usernames.set(userId, username);
  }

  addLevel(entry: SeedLevelEntry): void {
    this.levels.set(entry.levelVersionId, {
      ...entry,
      definition: structuredClone(entry.definition),
    });
  }

  async listVerifiedLevels(): Promise<VerifiedLevelRecord[]> {
    const items: VerifiedLevelRecord[] = [];
    for (const entry of this.levels.values()) {
      if (entry.solvabilityStatus === 'verified' && entry.archivedAt === null) {
        items.push(cloneLevelRecord(entry));
      }
    }
    return items;
  }

  async getVerifiedLevelByVersionId(levelVersionId: string): Promise<VerifiedLevelRecord | null> {
    const entry = this.levels.get(levelVersionId);
    if (!entry || entry.solvabilityStatus !== 'verified' || entry.archivedAt !== null) {
      return null;
    }
    return cloneLevelRecord(entry);
  }

  async getUsername(userId: string): Promise<string | null> {
    return this.usernames.get(userId) ?? null;
  }

  async upsertMatch(input: PersistedMatchInput): Promise<StoredMultiplayerMatch> {
    const timestamp = this.now();
    const existing = this.matchesByRoomKey.get(input.roomKey);
    const endedAtForRetention = input.endedAt ?? timestamp;
    const retainUntil =
      input.status === 'aborted'
        ? new Date(Date.parse(endedAtForRetention) + ABORTED_RETENTION_MS).toISOString()
        : null;

    const match: StoredMultiplayerMatch = {
      id: existing?.id ?? randomUUID(),
      roomKey: input.roomKey,
      levelVersionId: input.levelVersionId,
      mode: input.mode,
      maxPlayers: input.maxPlayers,
      maxUndoCount: input.maxUndoCount,
      timeLimitMs: input.timeLimitMs,
      allowProgressTiebreak: input.allowProgressTiebreak,
      isPrivate: input.isPrivate,
      status: input.status,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
      retainUntil,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };

    this.matchesByRoomKey.set(input.roomKey, match);

    let participantMap = this.participantsByMatchId.get(match.id);
    if (!participantMap) {
      participantMap = new Map<string, StoredMultiplayerParticipant>();
      this.participantsByMatchId.set(match.id, participantMap);
    }

    for (const participant of input.participants) {
      if (participant.solved && participant.durationMs === null) {
        throw new Error('Solved participant must include non-null durationMs');
      }
      const prev = participantMap.get(participant.userId);
      participantMap.set(participant.userId, {
        id: prev?.id ?? randomUUID(),
        matchId: match.id,
        userId: participant.userId,
        rank: participant.rank,
        moveCount: participant.moveCount,
        undoCount: participant.undoCount,
        durationMs: participant.durationMs,
        progressBps: participant.progressBps,
        solved: participant.solved,
        outcome: participant.outcome,
        createdAt: prev?.createdAt ?? timestamp,
      });
    }

    return { ...match };
  }

  async getMatchByRoomKey(roomKey: string): Promise<StoredMultiplayerMatch | null> {
    const match = this.matchesByRoomKey.get(roomKey);
    return match ? { ...match } : null;
  }

  listMatches(): StoredMultiplayerMatch[] {
    return [...this.matchesByRoomKey.values()].map((m) => ({ ...m }));
  }

  getParticipantsByMatchId(matchId: string): StoredMultiplayerParticipant[] {
    const map = this.participantsByMatchId.get(matchId);
    if (!map) return [];
    return [...map.values()].map((p) => ({ ...p }));
  }
}
