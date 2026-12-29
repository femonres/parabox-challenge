import { createHash, randomUUID } from 'node:crypto';
import type {
  ArchiveLevelResponse,
  FriendshipStatus,
  LevelSummary,
  PublicProfile,
} from '@parabox/shared';
import { conflict, notFound } from '../errors.js';
import { createSeedDataset } from '../seedFixtures.js';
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
} from '../types.js';
import type {
  ApiRepository,
  CreateAttemptInput,
  CreateLevelInput,
  CreatePrivateChallengeInput,
  CreateRoomInput,
  LeaderboardQueryInput,
  ListFriendsFilter,
  ListLevelsFilter,
  ListRoomsFilter,
  PublishLevelInput,
  UpdateLevelInput,
} from './types.js';

function pairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function compareCreatedDescIdDesc(
  a: { readonly createdAt: string; readonly id: string },
  b: { readonly createdAt: string; readonly id: string },
): number {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (ta !== tb) return tb - ta;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

function isBeforeCreatedIdCursor(
  item: { readonly createdAt: string; readonly id: string },
  cursor: { readonly createdAt: string; readonly id: string },
): boolean {
  const tItem = Date.parse(item.createdAt);
  const tCursor = Date.parse(cursor.createdAt);
  if (tItem !== tCursor) return tItem < tCursor;
  return item.id < cursor.id;
}

function isAfterLeaderboardCursor(
  row: { readonly moveCount: number; readonly durationMs: number; readonly solutionId: string },
  cursor: { readonly moveCount: number; readonly durationMs: number; readonly solutionId: string },
): boolean {
  if (row.moveCount !== cursor.moveCount) return row.moveCount > cursor.moveCount;
  if (row.durationMs !== cursor.durationMs) return row.durationMs > cursor.durationMs;
  return row.solutionId > cursor.solutionId;
}

function isBeforeRoomCursor(
  item: { readonly createdAt: string; readonly roomId: string },
  cursor: { readonly createdAt: string; readonly roomId: string },
): boolean {
  const tItem = Date.parse(item.createdAt);
  const tCursor = Date.parse(cursor.createdAt);
  if (tItem !== tCursor) return tItem < tCursor;
  return item.roomId < cursor.roomId;
}

function toPublicProfile(profile: StoredProfileRecord): PublicProfile {
  return {
    id: profile.id,
    username: profile.username,
    avatarUrl: profile.avatarUrl,
    createdAt: profile.createdAt,
  };
}

function computeSharedRanks(solutions: ReadonlyArray<StoredSolutionRecord>, profiles: ReadonlyMap<string, StoredProfileRecord>): RankedLeaderboardRow[] {
  const sorted = [...solutions].sort((a, b) => {
    if (a.moveCount !== b.moveCount) return a.moveCount - b.moveCount;
    if (a.durationMs !== b.durationMs) return a.durationMs - b.durationMs;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const rows: RankedLeaderboardRow[] = [];
  let prevRank = 0;
  let prevMoves = -1;
  let prevDuration = -1;

  for (let i = 0; i < sorted.length; i += 1) {
    const sol = sorted[i]!;
    const rank =
      i > 0 && sol.moveCount === prevMoves && sol.durationMs === prevDuration
        ? prevRank
        : i + 1;
    prevRank = rank;
    prevMoves = sol.moveCount;
    prevDuration = sol.durationMs;

    const profile = profiles.get(sol.userId);
    rows.push({
      rank,
      solutionId: sol.id,
      userId: sol.userId,
      username: profile?.username ?? sol.username,
      avatarUrl: profile?.avatarUrl ?? null,
      moveCount: sol.moveCount,
      durationMs: sol.durationMs,
      achievedAt: sol.updatedAt,
    });
  }

  return rows;
}

export class InMemoryApiRepository implements ApiRepository {
  private readonly profiles = new Map<string, StoredProfileRecord>();
  private readonly friendships = new Map<string, StoredFriendshipRecord>();
  private readonly levels = new Map<string, StoredLevelRecord>();
  private readonly levelVersions = new Map<string, StoredLevelVersionRecord>();
  private readonly attempts = new Map<string, StoredAttemptRecord>();
  private readonly solutions = new Map<string, StoredSolutionRecord>();
  private readonly dailyChallenges = new Map<string, StoredDailyChallengeRecord>();
  private readonly privateChallenges = new Map<string, StoredPrivateChallengeRecord>();
  private readonly privateParticipants = new Map<string, StoredPrivateChallengeParticipantRecord>();
  private readonly matches = new Map<string, StoredMultiplayerMatchRecord>();
  private readonly matchParticipants = new Map<string, StoredMultiplayerParticipantRecord>();

  constructor(options?: { readonly seed?: boolean }) {
    if (options?.seed !== false) {
      this.loadSeedData();
    }
  }

  private loadSeedData(): void {
    const seed = createSeedDataset();
    for (const p of seed.profiles) this.profiles.set(p.id, { ...p });
    for (const f of seed.friendships) this.friendships.set(f.id, { ...f });
    for (const l of seed.levels) this.levels.set(l.id, { ...l });
    for (const lv of seed.levelVersions) this.levelVersions.set(lv.id, { ...lv });
    for (const a of seed.attempts) this.attempts.set(a.id, { ...a });
    for (const s of seed.solutions) {
      this.solutions.set(s.id, { ...s, replayPayload: s.replayPayload.slice() });
    }
    for (const dc of seed.dailyChallenges) this.dailyChallenges.set(dc.challengeDate, { ...dc });
    for (const pc of seed.privateChallenges) this.privateChallenges.set(pc.id, { ...pc });
    for (const pp of seed.privateChallengeParticipants) {
      this.privateParticipants.set(pp.id, { ...pp });
    }
    for (const m of seed.multiplayerMatches) this.matches.set(m.id, { ...m });
    for (const mp of seed.multiplayerParticipants) this.matchParticipants.set(mp.id, { ...mp });
  }

  public insertProfileForTests(profile: StoredProfileRecord): void {
    this.profiles.set(profile.id, { ...profile });
  }

  public getMultiplayerMatchByRoomIdForTests(roomId: string): StoredMultiplayerMatchRecord | null {
    for (const match of this.matches.values()) {
      if (match.roomId === roomId) {
        return { ...match };
      }
    }
    return null;
  }

  private getAuthorUsername(authorId: string, fallback: string): string {
    return this.profiles.get(authorId)?.username ?? fallback;
  }

  private getVersionsForLevel(levelId: string): StoredLevelVersionRecord[] {
    const list: StoredLevelVersionRecord[] = [];
    for (const v of this.levelVersions.values()) {
      if (v.levelId === levelId) list.push(v);
    }
    return list.sort((a, b) => b.versionNumber - a.versionNumber);
  }

  private buildSummary(level: StoredLevelRecord, version: StoredLevelVersionRecord): LevelSummary {
    return {
      id: level.id,
      authorId: level.authorId,
      authorUsername: this.getAuthorUsername(level.authorId, level.authorUsername),
      title: level.title,
      visibility: level.visibility,
      category: level.category,
      solvabilityStatus: level.solvabilityStatus,
      competitiveEnabled: level.competitiveEnabled,
      publishedVersionId: level.publishedVersionId,
      defaultTimeLimitMs: version.defaultTimeLimitMs,
      createdAt: level.createdAt,
      updatedAt: level.updatedAt,
    };
  }

  private findAcceptedFriendIds(userId: string): Set<string> {
    const set = new Set<string>();
    for (const f of this.friendships.values()) {
      if (f.status !== 'accepted') continue;
      if (f.requesterId === userId) set.add(f.addresseeId);
      if (f.addresseeId === userId) set.add(f.requesterId);
    }
    return set;
  }

  private isEligibleForGlobalLeaderboard(level: StoredLevelRecord): boolean {
    return (
      level.visibility === 'public' &&
      level.competitiveEnabled &&
      level.solvabilityStatus === 'verified' &&
      level.archivedAt === null
    );
  }

  // --- Profiles ---

  public async getProfileById(userId: string): Promise<StoredProfileRecord | null> {
    const p = this.profiles.get(userId);
    return p ? { ...p } : null;
  }

  public async getProfileByUsername(username: string): Promise<StoredProfileRecord | null> {
    const normalized = username.toLowerCase();
    for (const p of this.profiles.values()) {
      if (p.usernameNormalized === normalized) return { ...p };
    }
    return null;
  }

  public async updateProfile(
    userId: string,
    patch: { readonly username?: string; readonly avatarUrl?: string | null },
    nowIso: string,
  ): Promise<StoredProfileRecord> {
    const existing = this.profiles.get(userId);
    if (!existing) {
      throw notFound('Profile not found');
    }

    let nextUsername = existing.username;
    let nextNormalized = existing.usernameNormalized;
    if (patch.username !== undefined) {
      const candidateNormalized = patch.username.toLowerCase();
      for (const p of this.profiles.values()) {
        if (p.id !== userId && p.usernameNormalized === candidateNormalized) {
          throw conflict('Username is already taken', { field: 'username' });
        }
      }
      nextUsername = patch.username;
      nextNormalized = candidateNormalized;
    }

    const updated: StoredProfileRecord = {
      ...existing,
      username: nextUsername,
      usernameNormalized: nextNormalized,
      avatarUrl: patch.avatarUrl !== undefined ? patch.avatarUrl : existing.avatarUrl,
      updatedAt: nowIso,
    };
    this.profiles.set(userId, updated);
    return { ...updated };
  }

  public async ensureGuestProfile(
    userId: string,
    username: string,
    nowIso: string,
  ): Promise<StoredProfileRecord> {
    const existing = this.profiles.get(userId);
    if (existing) {
      return { ...existing };
    }
    const record: StoredProfileRecord = {
      id: userId,
      username,
      usernameNormalized: username.toLowerCase(),
      avatarUrl: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.profiles.set(userId, record);
    return { ...record };
  }

  // --- Friendships ---

  public async isAcceptedFriend(userAId: string, userBId: string): Promise<boolean> {
    const target = pairKey(userAId, userBId);
    for (const f of this.friendships.values()) {
      if (f.status === 'accepted' && pairKey(f.requesterId, f.addresseeId) === target) {
        return true;
      }
    }
    return false;
  }

  public async listFriends(filter: ListFriendsFilter): Promise<FriendWithProfile[]> {
    const rows: StoredFriendshipRecord[] = [];
    for (const f of this.friendships.values()) {
      if (f.requesterId !== filter.userId && f.addresseeId !== filter.userId) continue;
      if (filter.status !== undefined && f.status !== filter.status) continue;
      rows.push(f);
    }
    rows.sort(compareCreatedDescIdDesc);

    const afterCursor = filter.cursor
      ? rows.filter((r) => isBeforeCreatedIdCursor(r, filter.cursor!))
      : rows;

    const result: FriendWithProfile[] = [];
    for (const f of afterCursor.slice(0, filter.limit + 1)) {
      const isOutgoing = f.requesterId === filter.userId;
      const otherId = isOutgoing ? f.addresseeId : f.requesterId;
      const other = this.profiles.get(otherId);
      if (!other) continue;
      result.push({
        friendship: { ...f },
        otherUser: toPublicProfile(other),
        direction: isOutgoing ? 'outgoing' : 'incoming',
      });
    }
    return result;
  }

  public async getFriendshipById(friendshipId: string): Promise<StoredFriendshipRecord | null> {
    const f = this.friendships.get(friendshipId);
    return f ? { ...f } : null;
  }

  public async getFriendshipBetween(
    userAId: string,
    userBId: string,
  ): Promise<StoredFriendshipRecord | null> {
    const target = pairKey(userAId, userBId);
    for (const f of this.friendships.values()) {
      if (pairKey(f.requesterId, f.addresseeId) === target) {
        return { ...f };
      }
    }
    return null;
  }

  public async createFriendRequest(
    requesterId: string,
    addresseeId: string,
    nowIso: string,
  ): Promise<FriendWithProfile> {
    const existing = await this.getFriendshipBetween(requesterId, addresseeId);
    if (existing !== null) {
      throw conflict('A friendship or request already exists between these users');
    }
    const addressee = this.profiles.get(addresseeId);
    if (!addressee) {
      throw notFound('User profile not found');
    }

    const record: StoredFriendshipRecord = {
      id: randomUUID(),
      requesterId,
      addresseeId,
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.friendships.set(record.id, record);

    return {
      friendship: { ...record },
      otherUser: toPublicProfile(addressee),
      direction: 'outgoing',
    };
  }

  public async updateFriendshipStatus(
    friendshipId: string,
    status: FriendshipStatus,
    viewerId: string,
    nowIso: string,
  ): Promise<FriendWithProfile> {
    const existing = this.friendships.get(friendshipId);
    if (!existing) {
      throw notFound('Friend request not found');
    }
    const updated: StoredFriendshipRecord = {
      ...existing,
      status,
      updatedAt: nowIso,
    };
    this.friendships.set(friendshipId, updated);
    const isOutgoing = updated.requesterId === viewerId;
    const otherId = isOutgoing ? updated.addresseeId : updated.requesterId;
    const other = this.profiles.get(otherId);
    if (!other) {
      throw notFound('User profile not found');
    }
    return {
      friendship: { ...updated },
      otherUser: toPublicProfile(other),
      direction: isOutgoing ? 'outgoing' : 'incoming',
    };
  }

  public async deleteFriendship(friendshipId: string): Promise<void> {
    this.friendships.delete(friendshipId);
  }

  // --- Levels & Versions ---

  public async listLevels(filter: ListLevelsFilter): Promise<LevelSummary[]> {
    const friendIds =
      filter.viewerId !== null ? this.findAcceptedFriendIds(filter.viewerId) : new Set<string>();

    const eligible: StoredLevelRecord[] = [];
    for (const l of this.levels.values()) {
      if (l.archivedAt !== null) continue;
      if (filter.mine) {
        if (filter.viewerId === null || l.authorId !== filter.viewerId) continue;
      } else {
        const visible =
          l.visibility === 'public' ||
          (filter.viewerId !== null && l.authorId === filter.viewerId) ||
          (l.visibility === 'friends' && friendIds.has(l.authorId));
        if (!visible) continue;
      }
      if (filter.category !== undefined && l.category !== filter.category) continue;
      if (filter.visibility !== undefined && l.visibility !== filter.visibility) continue;
      eligible.push(l);
    }

    eligible.sort(compareCreatedDescIdDesc);
    const sliced = filter.cursor
      ? eligible.filter((l) => isBeforeCreatedIdCursor(l, filter.cursor!))
      : eligible;

    const summaries: LevelSummary[] = [];
    for (const l of sliced.slice(0, filter.limit + 1)) {
      const version =
        (l.publishedVersionId ? this.levelVersions.get(l.publishedVersionId) : undefined) ??
        this.getVersionsForLevel(l.id)[0];
      if (!version) continue;
      summaries.push(this.buildSummary(l, version));
    }
    return summaries;
  }

  public async getLevelById(levelId: string): Promise<StoredLevelRecord | null> {
    const l = this.levels.get(levelId);
    if (!l) return null;
    return {
      ...l,
      authorUsername: this.getAuthorUsername(l.authorId, l.authorUsername),
    };
  }

  public async getLevelVersionById(versionId: string): Promise<StoredLevelVersionRecord | null> {
    const v = this.levelVersions.get(versionId);
    return v ? { ...v } : null;
  }

  public async getLatestLevelVersion(levelId: string): Promise<StoredLevelVersionRecord | null> {
    const latest = this.getVersionsForLevel(levelId)[0];
    return latest ? { ...latest } : null;
  }

  public async getLevelSummaryByVersionId(versionId: string): Promise<{
    readonly level: StoredLevelRecord;
    readonly version: StoredLevelVersionRecord;
    readonly summary: LevelSummary;
  } | null> {
    const version = this.levelVersions.get(versionId);
    if (!version) return null;
    const level = this.levels.get(version.levelId);
    if (!level) return null;
    const hydrated: StoredLevelRecord = {
      ...level,
      authorUsername: this.getAuthorUsername(level.authorId, level.authorUsername),
    };
    return {
      level: hydrated,
      version: { ...version },
      summary: this.buildSummary(hydrated, version),
    };
  }

  public async createLevel(input: CreateLevelInput): Promise<LevelWithVersion> {
    const author = this.profiles.get(input.authorId);
    if (!author) {
      throw notFound('Author profile not found');
    }
    const levelId = randomUUID();
    const versionId = randomUUID();

    // Authoritative server initialization: never trust client category/solvabilityStatus (GR-09).
    const level: StoredLevelRecord = {
      id: levelId,
      authorId: input.authorId,
      authorUsername: author.username,
      title: input.title,
      visibility: input.visibility,
      category: 'community',
      solvabilityStatus: 'unverified',
      competitiveEnabled: false,
      publishedVersionId: null,
      archivedAt: null,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };

    const version: StoredLevelVersionRecord = {
      id: versionId,
      levelId,
      versionNumber: 1,
      schemaVersion: input.definition.levelSchemaVersion,
      definition: structuredClone(input.definition),
      defaultTimeLimitMs: input.definition.defaultTimeLimitMs,
      validationWarnings: structuredClone([...input.validationWarnings]),
      createdAt: input.nowIso,
    };

    this.levels.set(levelId, level);
    this.levelVersions.set(versionId, version);
    return { level: { ...level }, version: { ...version } };
  }

  public async updateLevel(input: UpdateLevelInput): Promise<LevelWithVersion> {
    const existing = this.levels.get(input.levelId);
    if (!existing) {
      throw notFound('Level not found');
    }

    const updatedLevel: StoredLevelRecord = {
      ...existing,
      authorUsername: this.getAuthorUsername(existing.authorId, existing.authorUsername),
      title: input.title ?? existing.title,
      visibility: input.visibility ?? existing.visibility,
      updatedAt: input.nowIso,
    };
    this.levels.set(input.levelId, updatedLevel);

    let version: StoredLevelVersionRecord | undefined;
    if (input.definition !== undefined) {
      const currentVersions = this.getVersionsForLevel(input.levelId);
      const nextVersionNumber = (currentVersions[0]?.versionNumber ?? 0) + 1;
      version = {
        id: randomUUID(),
        levelId: input.levelId,
        versionNumber: nextVersionNumber,
        schemaVersion: input.definition.levelSchemaVersion,
        definition: structuredClone(input.definition),
        defaultTimeLimitMs: input.definition.defaultTimeLimitMs,
        validationWarnings: structuredClone([...(input.validationWarnings ?? [])]),
        createdAt: input.nowIso,
      };
      this.levelVersions.set(version.id, version);
    } else {
      version = this.getVersionsForLevel(input.levelId)[0];
    }

    if (!version) {
      throw notFound('Level version not found');
    }
    return { level: { ...updatedLevel }, version: { ...version } };
  }

  public async deleteOrArchiveLevel(levelId: string, nowIso: string): Promise<ArchiveLevelResponse> {
    const existing = this.levels.get(levelId);
    if (!existing) {
      throw notFound('Level not found');
    }
    if (existing.archivedAt !== null) {
      return {
        levelId,
        archived: true,
        deleted: false,
        archivedAt: existing.archivedAt,
      };
    }

    const hasVersions = this.getVersionsForLevel(levelId).length > 0;
    let hasSolutions = false;
    for (const s of this.solutions.values()) {
      const ver = this.levelVersions.get(s.levelVersionId);
      if (ver?.levelId === levelId) {
        hasSolutions = true;
        break;
      }
    }

    if (existing.publishedVersionId !== null || hasVersions || hasSolutions) {
      const archived: StoredLevelRecord = {
        ...existing,
        archivedAt: nowIso,
        updatedAt: nowIso,
      };
      this.levels.set(levelId, archived);
      return {
        levelId,
        archived: true,
        deleted: false,
        archivedAt: nowIso,
      };
    }

    this.levels.delete(levelId);
    return {
      levelId,
      archived: false,
      deleted: true,
      archivedAt: null,
    };
  }

  public async publishLevel(input: PublishLevelInput): Promise<LevelWithVersion> {
    const existing = this.levels.get(input.levelId);
    if (!existing) {
      throw notFound('Level not found');
    }
    const version = this.levelVersions.get(input.versionId);
    if (!version || version.levelId !== input.levelId) {
      throw notFound('Level version not found');
    }

    const updated: StoredLevelRecord = {
      ...existing,
      authorUsername: this.getAuthorUsername(existing.authorId, existing.authorUsername),
      visibility: input.visibility,
      category: input.category,
      solvabilityStatus: input.solvabilityStatus,
      competitiveEnabled: input.competitiveEnabled,
      publishedVersionId: version.id,
      updatedAt: input.nowIso,
    };
    this.levels.set(input.levelId, updated);
    return { level: { ...updated }, version: { ...version } };
  }

  // --- Attempts & Solutions ---

  public async createAttempt(input: CreateAttemptInput): Promise<StoredAttemptRecord> {
    const version = this.levelVersions.get(input.levelVersionId);
    if (!version) {
      throw notFound('Level version not found');
    }
    const record: StoredAttemptRecord = {
      id: randomUUID(),
      userId: input.userId,
      levelVersionId: input.levelVersionId,
      levelId: version.levelId,
      mode: input.mode,
      maxUndoCount: input.maxUndoCount,
      startedAt: input.startedAt,
      completedAt: null,
      status: 'active',
    };
    this.attempts.set(record.id, record);
    return { ...record };
  }

  public async getAttemptById(attemptId: string): Promise<StoredAttemptRecord | null> {
    const a = this.attempts.get(attemptId);
    return a ? { ...a } : null;
  }

  public async completeAttemptAndUpsertSolution(
    input: CompleteAttemptAndUpsertInput,
  ): Promise<CompleteAttemptAndUpsertResult> {
    const attempt = this.attempts.get(input.attemptId);
    if (!attempt || attempt.userId !== input.userId || attempt.status !== 'active') {
      throw conflict('Attempt is no longer active');
    }

    const completedAttempt: StoredAttemptRecord = {
      ...attempt,
      status: 'completed',
      completedAt: input.completedAt,
    };
    this.attempts.set(attempt.id, completedAttempt);

    const version = this.levelVersions.get(input.levelVersionId);
    const level = version ? this.levels.get(version.levelId) : undefined;
    const profile = this.profiles.get(input.userId);

    // DB-02: preserve solutions.id when updating the user's best mark.
    let existingSolution: StoredSolutionRecord | undefined;
    for (const s of this.solutions.values()) {
      if (s.userId === input.userId && s.levelVersionId === input.levelVersionId) {
        existingSolution = s;
        break;
      }
    }

    let solutionId: string;
    let improved = false;

    if (!existingSolution) {
      solutionId = randomUUID();
      improved = true;
      const record: StoredSolutionRecord = {
        id: solutionId,
        attemptId: input.attemptId,
        userId: input.userId,
        username: profile?.username ?? 'unknown',
        levelVersionId: input.levelVersionId,
        levelId: version?.levelId ?? '',
        moveCount: input.moveCount,
        undoCount: input.undoCount,
        durationMs: input.durationMs,
        engineRulesVersion: input.engineRulesVersion,
        replayFormatVersion: input.replayFormatVersion,
        finalStateHash: input.finalStateHash,
        replayPayload: input.replayPayload.slice(),
        replayCompression: input.replayCompression,
        replayUncompressedBytes: input.replayUncompressedBytes,
        replayCompressedBytes: input.replayCompressedBytes,
        createdAt: input.completedAt,
        updatedAt: input.completedAt,
      };
      this.solutions.set(solutionId, record);
    } else {
      solutionId = existingSolution.id;
      const isBetter =
        input.moveCount < existingSolution.moveCount ||
        (input.moveCount === existingSolution.moveCount &&
          input.durationMs < existingSolution.durationMs);
      if (isBetter) {
        improved = true;
        const updated: StoredSolutionRecord = {
          ...existingSolution,
          attemptId: input.attemptId,
          username: profile?.username ?? existingSolution.username,
          moveCount: input.moveCount,
          undoCount: input.undoCount,
          durationMs: input.durationMs,
          engineRulesVersion: input.engineRulesVersion,
          replayFormatVersion: input.replayFormatVersion,
          finalStateHash: input.finalStateHash,
          replayPayload: input.replayPayload.slice(),
          replayCompression: input.replayCompression,
          replayUncompressedBytes: input.replayUncompressedBytes,
          replayCompressedBytes: input.replayCompressedBytes,
          updatedAt: input.completedAt,
        };
        this.solutions.set(solutionId, updated);
      }
    }

    // Link user's best solution to active private challenges for this level version.
    const nowMs = Date.parse(input.nowIso);
    for (const participant of this.privateParticipants.values()) {
      if (participant.userId !== input.userId) continue;
      const challenge = this.privateChallenges.get(participant.challengeId);
      if (!challenge) continue;
      if (challenge.levelVersionId !== input.levelVersionId) continue;
      if (Date.parse(challenge.expiresAt) <= nowMs) continue;
      if (participant.solutionId !== solutionId) {
        this.privateParticipants.set(participant.id, {
          ...participant,
          solutionId,
        });
      }
    }

    let rank: number | null = null;
    if (level && this.isEligibleForGlobalLeaderboard(level)) {
      const versionSolutions = [...this.solutions.values()].filter(
        (s) => s.levelVersionId === input.levelVersionId,
      );
      const ranked = computeSharedRanks(versionSolutions, this.profiles);
      rank = ranked.find((r) => r.userId === input.userId)?.rank ?? null;
    }

    return { solutionId, improved, rank };
  }

  public async getSolutionWithAccessContext(
    solutionId: string,
    viewerId: string | null,
  ): Promise<SolutionWithAccessContext | null> {
    const solution = this.solutions.get(solutionId);
    if (!solution) return null;
    const version = this.levelVersions.get(solution.levelVersionId);
    if (!version) return null;
    const level = this.levels.get(version.levelId);
    if (!level) return null;

    const isAcceptedFriendOfAuthor =
      viewerId !== null ? await this.isAcceptedFriend(level.authorId, viewerId) : false;

    let isPrivateChallengeMember = false;
    if (viewerId !== null) {
      for (const participant of this.privateParticipants.values()) {
        if (participant.solutionId !== solutionId) continue;
        const challenge = this.privateChallenges.get(participant.challengeId);
        if (!challenge) continue;
        if (challenge.creatorId === viewerId) {
          isPrivateChallengeMember = true;
          break;
        }
        for (const p2 of this.privateParticipants.values()) {
          if (p2.challengeId === challenge.id && p2.userId === viewerId) {
            isPrivateChallengeMember = true;
            break;
          }
        }
        if (isPrivateChallengeMember) break;
      }
    }

    const hydratedLevel: StoredLevelRecord = {
      ...level,
      authorUsername: this.getAuthorUsername(level.authorId, level.authorUsername),
    };
    const profile = this.profiles.get(solution.userId);

    return {
      solution: {
        ...solution,
        username: profile?.username ?? solution.username,
        replayPayload: solution.replayPayload.slice(),
      },
      level: hydratedLevel,
      isAcceptedFriendOfAuthor,
      isPrivateChallengeMember,
    };
  }

  // --- Leaderboards ---

  public async getLeaderboard(input: LeaderboardQueryInput): Promise<RankedLeaderboardRow[]> {
    const version = this.levelVersions.get(input.levelVersionId);
    if (!version) return [];
    const level = this.levels.get(version.levelId);
    if (!level) return [];

    let candidates: StoredSolutionRecord[];
    if (input.scope === 'global') {
      if (!this.isEligibleForGlobalLeaderboard(level)) {
        return [];
      }
      candidates = [...this.solutions.values()].filter(
        (s) => s.levelVersionId === input.levelVersionId,
      );
    } else {
      if (input.viewerId === null) {
        return [];
      }
      const allowedUsers = this.findAcceptedFriendIds(input.viewerId);
      allowedUsers.add(input.viewerId);
      candidates = [...this.solutions.values()].filter(
        (s) => s.levelVersionId === input.levelVersionId && allowedUsers.has(s.userId),
      );
    }

    const ranked = computeSharedRanks(candidates, this.profiles);
    const afterCursor = input.cursor
      ? ranked.filter((row) => isAfterLeaderboardCursor(row, input.cursor!))
      : ranked;

    return afterCursor.slice(0, input.limit + 1);
  }

  // --- Daily Challenges (DB-05) ---

  public async getDailyChallengeByDate(
    challengeDate: string,
  ): Promise<DailyChallengeWithLevel | null> {
    const dc = this.dailyChallenges.get(challengeDate);
    if (!dc) return null;
    const loaded = await this.getLevelSummaryByVersionId(dc.levelVersionId);
    if (!loaded) return null;
    return { challenge: { ...dc }, level: loaded.summary };
  }

  public async getOrSelectDailyChallenge(
    challengeDate: string,
    nowIso: string,
  ): Promise<DailyChallengeWithLevel | null> {
    const existing = await this.getDailyChallengeByDate(challengeDate);
    if (existing !== null) return existing;

    // Mirror public.select_daily_challenge_from_pool(DATE) exactly.
    const candidates: Array<{
      readonly versionId: string;
      readonly lastUsedDate: string | null;
      readonly hash: string;
    }> = [];

    for (const level of this.levels.values()) {
      if (
        level.archivedAt !== null ||
        level.visibility !== 'public' ||
        level.solvabilityStatus !== 'verified' ||
        !level.competitiveEnabled ||
        level.publishedVersionId === null
      ) {
        continue;
      }

      let lastUsedDate: string | null = null;
      for (const dc of this.dailyChallenges.values()) {
        if (dc.levelVersionId !== level.publishedVersionId) continue;
        if (lastUsedDate === null || dc.challengeDate > lastUsedDate) {
          lastUsedDate = dc.challengeDate;
        }
      }

      const hash = createHash('md5')
        .update(`${challengeDate}:${level.publishedVersionId}`, 'utf8')
        .digest('hex');

      candidates.push({
        versionId: level.publishedVersionId,
        lastUsedDate,
        hash,
      });
    }

    if (candidates.length === 0) {
      return null;
    }

    candidates.sort((a, b) => {
      if (a.lastUsedDate === null && b.lastUsedDate !== null) return -1;
      if (a.lastUsedDate !== null && b.lastUsedDate === null) return 1;
      if (a.lastUsedDate !== null && b.lastUsedDate !== null && a.lastUsedDate !== b.lastUsedDate) {
        return a.lastUsedDate < b.lastUsedDate ? -1 : 1;
      }
      if (a.hash !== b.hash) return a.hash < b.hash ? -1 : 1;
      return a.versionId < b.versionId ? -1 : a.versionId > b.versionId ? 1 : 0;
    });

    const selected = candidates[0]!;
    const record: StoredDailyChallengeRecord = {
      id: randomUUID(),
      challengeDate,
      levelVersionId: selected.versionId,
      selectionSource: 'auto_pool',
      selectedBy: null,
      createdAt: nowIso,
    };
    this.dailyChallenges.set(challengeDate, record);

    const loaded = await this.getLevelSummaryByVersionId(selected.versionId);
    if (!loaded) return null;
    return { challenge: { ...record }, level: loaded.summary };
  }

  // --- Private Challenges ---

  public async createPrivateChallenge(
    input: CreatePrivateChallengeInput,
  ): Promise<StoredPrivateChallengeRecord> {
    for (const c of this.privateChallenges.values()) {
      if (c.inviteCode === input.inviteCode) {
        throw conflict('Invite code collision');
      }
    }
    const record: StoredPrivateChallengeRecord = {
      id: randomUUID(),
      creatorId: input.creatorId,
      levelVersionId: input.levelVersionId,
      inviteCode: input.inviteCode,
      expiresAt: input.expiresAt,
      createdAt: input.nowIso,
    };
    this.privateChallenges.set(record.id, record);

    const participant: StoredPrivateChallengeParticipantRecord = {
      id: randomUUID(),
      challengeId: record.id,
      userId: input.creatorId,
      solutionId: null,
      joinedAt: input.nowIso,
    };
    this.privateParticipants.set(participant.id, participant);
    return { ...record };
  }

  public async getPrivateChallengeByCode(code: string): Promise<PrivateChallengeDetailRow | null> {
    let challenge: StoredPrivateChallengeRecord | undefined;
    for (const c of this.privateChallenges.values()) {
      if (c.inviteCode === code) {
        challenge = c;
        break;
      }
    }
    if (!challenge) return null;

    const loaded = await this.getLevelSummaryByVersionId(challenge.levelVersionId);
    if (!loaded) return null;

    const participants = [...this.privateParticipants.values()]
      .filter((p) => p.challengeId === challenge.id)
      .map((p) => {
        const profile = this.profiles.get(p.userId);
        const sol = p.solutionId ? this.solutions.get(p.solutionId) : undefined;
        return {
          userId: p.userId,
          username: profile?.username ?? 'unknown',
          avatarUrl: profile?.avatarUrl ?? null,
          joinedAt: p.joinedAt,
          solutionId: sol ? sol.id : null,
          moveCount: sol ? sol.moveCount : null,
          durationMs: sol ? sol.durationMs : null,
        };
      })
      .sort((a, b) => {
        if (a.moveCount !== null && b.moveCount === null) return -1;
        if (a.moveCount === null && b.moveCount !== null) return 1;
        if (a.moveCount !== null && b.moveCount !== null && a.moveCount !== b.moveCount) {
          return a.moveCount - b.moveCount;
        }
        if (a.durationMs !== null && b.durationMs !== null && a.durationMs !== b.durationMs) {
          return a.durationMs - b.durationMs;
        }
        return Date.parse(a.joinedAt) - Date.parse(b.joinedAt);
      });

    return {
      challenge: { ...challenge },
      level: loaded.summary,
      participants,
    };
  }

  public async isPrivateChallengeMember(challengeId: string, userId: string): Promise<boolean> {
    const challenge = this.privateChallenges.get(challengeId);
    if (!challenge) return false;
    if (challenge.creatorId === userId) return true;
    for (const p of this.privateParticipants.values()) {
      if (p.challengeId === challengeId && p.userId === userId) {
        return true;
      }
    }
    return false;
  }

  public async joinPrivateChallenge(
    challengeId: string,
    userId: string,
    nowIso: string,
  ): Promise<void> {
    for (const p of this.privateParticipants.values()) {
      if (p.challengeId === challengeId && p.userId === userId) {
        return; // Idempotent
      }
    }
    const record: StoredPrivateChallengeParticipantRecord = {
      id: randomUUID(),
      challengeId,
      userId,
      solutionId: null,
      joinedAt: nowIso,
    };
    this.privateParticipants.set(record.id, record);
  }

  // --- Multiplayer Rooms ---

  public async listActiveRooms(filter: ListRoomsFilter): Promise<RoomDiscoveryRow[]> {
    const active: StoredMultiplayerMatchRecord[] = [];
    for (const match of this.matches.values()) {
      if (
        match.isPrivate === false &&
        (match.status === 'waiting' ||
          match.status === 'countdown' ||
          match.status === 'playing')
      ) {
        active.push(match);
      }
    }

    active.sort((a, b) => {
      const ta = Date.parse(a.createdAt);
      const tb = Date.parse(b.createdAt);
      if (ta !== tb) return tb - ta;
      return a.roomId < b.roomId ? 1 : a.roomId > b.roomId ? -1 : 0;
    });

    const afterCursor = filter.cursor
      ? active.filter((m) => isBeforeRoomCursor(m, filter.cursor!))
      : active;

    return afterCursor.slice(0, filter.limit + 1).map((m) => {
      let playerCount = 0;
      for (const p of this.matchParticipants.values()) {
        if (p.matchId === m.id) playerCount += 1;
      }
      return {
        roomId: m.roomId,
        levelVersionId: m.levelVersionId,
        mode: m.mode,
        phase: m.status,
        playerCount,
        maxPlayers: m.maxPlayers,
        isPrivate: m.isPrivate,
        createdAt: m.createdAt,
      };
    });
  }

  public async createRoom(input: CreateRoomInput): Promise<StoredMultiplayerMatchRecord> {
    const record: StoredMultiplayerMatchRecord = {
      id: randomUUID(),
      roomId: input.roomId,
      levelVersionId: input.levelVersionId,
      mode: input.mode,
      maxPlayers: input.maxPlayers,
      maxUndoCount: input.maxUndoCount,
      timeLimitMs: input.timeLimitMs,
      allowProgressTiebreak: input.allowProgressTiebreak,
      status: 'waiting',
      isPrivate: input.isPrivate,
      startedAt: null,
      endedAt: null,
      retainUntil: null,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };
    this.matches.set(record.id, record);
    return { ...record };
  }
}
