import type { PlayerStats, SavedDailyRecord, TierId } from './types.ts';

const STORAGE_KEY = 'krillion-fc:stats:v1';

const DEFAULT_STATS: PlayerStats = {
  gamesPlayed: 0,
  dailyStreak: 0,
  bestStreak: 0,
  lastDailyDate: null,
  bestDepth: 0,
  krillionHits: 0,
  tooCleverHits: 0,
  dailyHistory: {},
};

export function loadStats(): PlayerStats {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATS, dailyHistory: {} };
    const parsed = JSON.parse(raw) as Partial<PlayerStats>;
    return {
      ...DEFAULT_STATS,
      ...parsed,
      dailyHistory: parsed.dailyHistory ?? {},
    };
  } catch {
    return { ...DEFAULT_STATS, dailyHistory: {} };
  }
}

export function saveStats(stats: PlayerStats): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

function isNextDay(prevDateKey: string, nextDateKey: string): boolean {
  const [py, pm, pd] = prevDateKey.split('-').map(Number);
  const [ny, nm, nd] = nextDateKey.split('-').map(Number);
  const prevUtc = Date.UTC(py, pm - 1, pd);
  const nextUtc = Date.UTC(ny, nm - 1, nd);
  return nextUtc - prevUtc === 86_400_000;
}

export function recordGameResult(
  stats: PlayerStats,
  params: {
    daily?: { dateKey: string; matchdayNumber: number };
    totalPoints: number;
    totalDepth: number;
    tiers: TierId[];
  },
): PlayerStats {
  const next: PlayerStats = {
    ...stats,
    dailyHistory: { ...stats.dailyHistory },
    gamesPlayed: stats.gamesPlayed + 1,
    bestDepth: Math.max(stats.bestDepth, params.totalDepth),
    krillionHits: stats.krillionHits + params.tiers.filter((t) => t === 'krillion').length,
    tooCleverHits: stats.tooCleverHits + params.tiers.filter((t) => t === 'too-clever').length,
  };

  if (params.daily && !next.dailyHistory[params.daily.dateKey]) {
    const record: SavedDailyRecord = {
      dateKey: params.daily.dateKey,
      matchdayNumber: params.daily.matchdayNumber,
      totalPoints: params.totalPoints,
      totalDepth: params.totalDepth,
      tiers: params.tiers,
      completedAt: new Date().toISOString(),
    };
    next.dailyHistory[params.daily.dateKey] = record;

    if (next.lastDailyDate && isNextDay(next.lastDailyDate, params.daily.dateKey)) {
      next.dailyStreak += 1;
    } else if (next.lastDailyDate !== params.daily.dateKey) {
      next.dailyStreak = 1;
    }
    next.lastDailyDate = params.daily.dateKey;
    next.bestStreak = Math.max(next.bestStreak, next.dailyStreak);
  }

  saveStats(next);
  return next;
}
