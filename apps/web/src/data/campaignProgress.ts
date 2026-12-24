import { ALL_CAMPAIGN_LEVELS, computeCampaignStars } from './campaign';

export const CAMPAIGN_PROGRESS_STORAGE_KEY = 'parabox.campaign.progress.v2';

export interface CampaignLevelRecord {
  readonly bestMoves: number;
  readonly stars: 1 | 2 | 3;
}

export interface CampaignProgressState {
  readonly completed: Readonly<Record<string, CampaignLevelRecord>>;
  readonly unlockAll: boolean;
}

const EMPTY_PROGRESS: CampaignProgressState = {
  completed: {},
  unlockAll: false,
};

function isValidRecord(val: unknown): val is CampaignLevelRecord {
  if (!val || typeof val !== 'object') {
    return false;
  }
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.bestMoves === 'number' &&
    Number.isInteger(obj.bestMoves) &&
    obj.bestMoves >= 0 &&
    (obj.stars === 1 || obj.stars === 2 || obj.stars === 3)
  );
}

export function loadCampaignProgress(): CampaignProgressState {
  if (typeof window === 'undefined') {
    return EMPTY_PROGRESS;
  }
  try {
    const raw = window.localStorage.getItem(CAMPAIGN_PROGRESS_STORAGE_KEY);
    if (!raw) {
      return EMPTY_PROGRESS;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return EMPTY_PROGRESS;
    }
    const record = parsed as Record<string, unknown>;
    const completed: Record<string, CampaignLevelRecord> = {};
    if (record.completed && typeof record.completed === 'object') {
      for (const [id, entry] of Object.entries(record.completed as Record<string, unknown>)) {
        if (isValidRecord(entry)) {
          completed[id] = { bestMoves: entry.bestMoves, stars: entry.stars };
        }
      }
    }
    return {
      completed,
      unlockAll: record.unlockAll === true,
    };
  } catch {
    return EMPTY_PROGRESS;
  }
}

export function saveCampaignProgress(state: CampaignProgressState): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(CAMPAIGN_PROGRESS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function recordCampaignSolve(
  prev: CampaignProgressState,
  levelId: string,
  moves: number,
  parMoves: number,
): CampaignProgressState {
  const existing = prev.completed[levelId];
  const stars = computeCampaignStars(moves, parMoves);
  const bestMoves = existing ? Math.min(existing.bestMoves, moves) : moves;
  const bestStars = existing ? (Math.max(existing.stars, stars) as 1 | 2 | 3) : stars;

  const next: CampaignProgressState = {
    ...prev,
    completed: {
      ...prev.completed,
      [levelId]: { bestMoves, stars: bestStars },
    },
  };
  saveCampaignProgress(next);
  return next;
}

export function isCampaignLevelUnlocked(
  progress: CampaignProgressState,
  levelId: string,
): boolean {
  if (progress.unlockAll) {
    return true;
  }
  const index = ALL_CAMPAIGN_LEVELS.findIndex((entry) => entry.id === levelId);
  if (index <= 0) {
    return true;
  }
  const prevLevel = ALL_CAMPAIGN_LEVELS[index - 1];
  return prevLevel !== undefined && progress.completed[prevLevel.id] !== undefined;
}
