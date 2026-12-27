import type { MultiplayerStandingEntry } from '@parabox/shared';
import type { ComputeStandingsParams, StandingsPlayerInput, StandingsResult } from './types.js';

const MAX_ROOM_ID_LENGTH = 64;

/**
 * Generates an immutable persistence key for `public.multiplayer_matches.room_id`
 * without colliding with `UNIQUE (room_id)` across rematches (MP-06):
 * match #1 -> `<roomId>`, rematch #N >= 2 -> `<roomId>#<N>` (bounded to 64 chars).
 */
export function buildPersistedRoomKey(roomId: string, matchNumber: number): string {
  const normalizedRoomId = roomId.trim();
  if (normalizedRoomId.length === 0) {
    throw new Error('roomId must not be empty');
  }
  if (!Number.isInteger(matchNumber) || matchNumber < 1) {
    throw new Error('matchNumber must be a positive integer');
  }

  if (matchNumber === 1) {
    return normalizedRoomId.slice(0, MAX_ROOM_ID_LENGTH);
  }

  const suffix = `#${matchNumber}`;
  const maxPrefixLength = MAX_ROOM_ID_LENGTH - suffix.length;
  return `${normalizedRoomId.slice(0, maxPrefixLength)}${suffix}`;
}

function compareUserId(a: StandingsPlayerInput, b: StandingsPlayerInput): number {
  return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
}

function compareUnsolved(a: StandingsPlayerInput, b: StandingsPlayerInput): number {
  if (b.progressBps !== a.progressBps) return b.progressBps - a.progressBps;
  if (a.moveCount !== b.moveCount) return a.moveCount - b.moveCount;
  return compareUserId(a, b);
}

function toNullStandings(
  players: ReadonlyArray<StandingsPlayerInput>,
  reason: 'null_match' | 'aborted',
): StandingsResult {
  const sorted = [...players].sort(compareUnsolved);
  const standings: MultiplayerStandingEntry[] = sorted.map((p) => ({
    userId: p.userId,
    username: p.username,
    rank: null,
    outcome: 'aborted',
    moveCount: p.moveCount,
    undoCount: p.undoCount,
    progressBps: p.progressBps,
    solved: false,
    durationMs: null,
  }));

  return {
    standings,
    isNullMatch: true,
    reason,
  };
}

export function buildAbortedStandings(
  players: ReadonlyArray<StandingsPlayerInput>,
): StandingsResult {
  return toNullStandings(players, 'aborted');
}

function assignRankedOutcomes<T extends StandingsPlayerInput>(
  rankedGroups: ReadonlyArray<{ player: T; rank: number }>,
): MultiplayerStandingEntry[] {
  const firstPlaceCount = rankedGroups.filter((entry) => entry.rank === 1).length;
  return rankedGroups.map(({ player, rank }) => ({
    userId: player.userId,
    username: player.username,
    rank,
    outcome: rank === 1 ? (firstPlaceCount > 1 ? 'tie' : 'win') : 'loss',
    moveCount: player.moveCount,
    undoCount: player.undoCount,
    progressBps: player.progressBps,
    solved: player.solved,
    durationMs: player.solved ? player.durationMs : null,
  }));
}

/**
 * Pure, deterministic standings computation implementing GR-11 / MP-03:
 * - `first_to_solve`: lowest `finishedAtMs` wins; exact same `finishedAtMs` yields shared tie (`rank: 1`).
 * - `competitive_moves`: solvers ordered by `(moveCount ASC, durationMs ASC)` with shared ties;
 *   if no one solves and `allowProgressTiebreak === false` (default), returns null match
 *   (`isNullMatch: true`, `reason: 'null_match'`, all `rank: null`, `outcome: 'aborted'`).
 */
export function computeMatchStandings(params: ComputeStandingsParams): StandingsResult {
  const { mode, allowProgressTiebreak, players, allConnectedSolved = false } = params;

  if (mode === 'first_to_solve') {
    const solvers = players
      .filter(
        (p): p is StandingsPlayerInput & { finishedAtMs: number; durationMs: number } =>
          p.solved && p.finishedAtMs !== null && p.durationMs !== null,
      )
      .sort((a, b) => {
        if (a.finishedAtMs !== b.finishedAtMs) return a.finishedAtMs - b.finishedAtMs;
        if (a.moveCount !== b.moveCount) return a.moveCount - b.moveCount;
        if (a.durationMs !== b.durationMs) return a.durationMs - b.durationMs;
        return compareUserId(a, b);
      });

    if (solvers.length === 0) {
      return toNullStandings(players, 'null_match');
    }

    const rankedSolvers: Array<{ player: StandingsPlayerInput; rank: number }> = [];
    for (let i = 0; i < solvers.length; i += 1) {
      const current = solvers[i]!;
      const prev = i > 0 ? solvers[i - 1]! : null;
      const rank = prev !== null && prev.finishedAtMs === current.finishedAtMs
        ? rankedSolvers[i - 1]!.rank
        : i + 1;
      rankedSolvers.push({ player: current, rank });
    }

    const unsolved = players
      .filter((p) => !p.solved || p.finishedAtMs === null || p.durationMs === null)
      .sort(compareUnsolved);

    const standings: MultiplayerStandingEntry[] = [
      ...assignRankedOutcomes(rankedSolvers),
      ...unsolved.map((p) => ({
        userId: p.userId,
        username: p.username,
        rank: null,
        outcome: 'loss' as const,
        moveCount: p.moveCount,
        undoCount: p.undoCount,
        progressBps: p.progressBps,
        solved: false,
        durationMs: null,
      })),
    ];

    return {
      standings,
      isNullMatch: false,
      reason: 'solved',
    };
  }

  // competitive_moves
  const solvers = players
    .filter(
      (p): p is StandingsPlayerInput & { durationMs: number } =>
        p.solved && p.durationMs !== null,
    )
    .sort((a, b) => {
      if (a.moveCount !== b.moveCount) return a.moveCount - b.moveCount;
      if (a.durationMs !== b.durationMs) return a.durationMs - b.durationMs;
      return compareUserId(a, b);
    });

  if (solvers.length === 0) {
    if (!allowProgressTiebreak) {
      return toNullStandings(players, 'null_match');
    }

    const sortedByProgress = [...players].sort(compareUnsolved);
    const rankedProgress: Array<{ player: StandingsPlayerInput; rank: number }> = [];
    for (let i = 0; i < sortedByProgress.length; i += 1) {
      const current = sortedByProgress[i]!;
      const prev = i > 0 ? sortedByProgress[i - 1]! : null;
      const rank =
        prev !== null &&
        prev.progressBps === current.progressBps &&
        prev.moveCount === current.moveCount
          ? rankedProgress[i - 1]!.rank
          : i + 1;
      rankedProgress.push({ player: current, rank });
    }

    return {
      standings: assignRankedOutcomes(rankedProgress),
      isNullMatch: false,
      reason: 'time_expired',
    };
  }

  const rankedSolvers: Array<{ player: StandingsPlayerInput; rank: number }> = [];
  for (let i = 0; i < solvers.length; i += 1) {
    const current = solvers[i]!;
    const prev = i > 0 ? solvers[i - 1]! : null;
    const rank =
      prev !== null &&
      prev.moveCount === current.moveCount &&
      prev.durationMs === current.durationMs
        ? rankedSolvers[i - 1]!.rank
        : i + 1;
    rankedSolvers.push({ player: current, rank });
  }

  const unsolved = players
    .filter((p) => !p.solved || p.durationMs === null)
    .sort(compareUnsolved);

  const standings: MultiplayerStandingEntry[] = [
    ...assignRankedOutcomes(rankedSolvers),
    ...unsolved.map((p) => ({
      userId: p.userId,
      username: p.username,
      rank: null,
      outcome: 'loss' as const,
      moveCount: p.moveCount,
      undoCount: p.undoCount,
      progressBps: p.progressBps,
      solved: false,
      durationMs: null,
    })),
  ];

  return {
    standings,
    isNullMatch: false,
    reason: allConnectedSolved ? 'all_solved' : 'time_expired',
  };
}
