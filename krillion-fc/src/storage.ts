import { getDepthMilestone, TIER_ORDER } from './engine/constants.ts';
import type {
  ArchiveProgress,
  CategoryProgress,
  GameMode,
  PlayerStats,
  SavedDailyRecord,
  TierId,
} from './types.ts';

const STORAGE_KEY = 'krillion-fc:stats:v1';
const DEFAULT_MAX_RECENT_PROMPTS = 28;

function emptyTierCounts(): Record<TierId, number> {
  return {
    miss: 0,
    'tap-in': 0,
    'too-clever': 0,
    squad: 0,
    'cult-hero': 0,
    'deep-cut': 0,
    krillion: 0,
  };
}

function createDefaultStats(): PlayerStats {
  return {
    gamesPlayed: 0,
    dailyStreak: 0,
    bestStreak: 0,
    lastDailyDate: null,
    bestDepth: 0,
    totalDepthSum: 0,
    krillionHits: 0,
    tooCleverHits: 0,
    tierCounts: emptyTierCounts(),
    dailyHistory: {},
    archiveBest: {},
    categoryBest: {},
    bestSurvivalRounds: 0,
    bestSurvivalDepth: 0,
    recentPromptIds: [],
  };
}

function normalizeTierCounts(raw?: Partial<Record<TierId, number>>): Record<TierId, number> {
  const counts = emptyTierCounts();
  if (!raw) return counts;
  for (const tier of TIER_ORDER) {
    const val = raw[tier];
    counts[tier] = typeof val === 'number' && Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  }
  return counts;
}

export function loadStats(): PlayerStats {
  const defaults = createDefaultStats();
  if (typeof window === 'undefined') return defaults;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PlayerStats>;

    const dailyHistory: Record<string, SavedDailyRecord> =
      parsed.dailyHistory && typeof parsed.dailyHistory === 'object' ? { ...parsed.dailyHistory } : {};

    const archiveBest: Record<number, ArchiveProgress> =
      parsed.archiveBest && typeof parsed.archiveBest === 'object' ? { ...parsed.archiveBest } : {};

    const categoryBest: Record<string, CategoryProgress> =
      parsed.categoryBest && typeof parsed.categoryBest === 'object' ? { ...parsed.categoryBest } : {};

    let tierCounts = normalizeTierCounts(parsed.tierCounts);
    let totalDepthSum =
      typeof parsed.totalDepthSum === 'number' && Number.isFinite(parsed.totalDepthSum)
        ? Math.max(0, parsed.totalDepthSum)
        : 0;

    // Graceful migration from v1 saves that lacked tierCounts / totalDepthSum
    if (!parsed.tierCounts && Object.keys(dailyHistory).length > 0) {
      tierCounts = emptyTierCounts();
      let summed = 0;
      for (const rec of Object.values(dailyHistory)) {
        if (typeof rec.totalDepth === 'number' && Number.isFinite(rec.totalDepth)) {
          summed += rec.totalDepth;
        }
        if (Array.isArray(rec.tiers)) {
          for (const t of rec.tiers) {
            if (t in tierCounts) {
              tierCounts[t] += 1;
            }
          }
        }
      }
      if (parsed.totalDepthSum === undefined) {
        totalDepthSum = summed;
      }
    }

    const recentPromptIds = Array.isArray(parsed.recentPromptIds)
      ? parsed.recentPromptIds.filter((id): id is string => typeof id === 'string')
      : [];

    return {
      ...defaults,
      gamesPlayed: typeof parsed.gamesPlayed === 'number' ? Math.max(0, parsed.gamesPlayed) : 0,
      dailyStreak: typeof parsed.dailyStreak === 'number' ? Math.max(0, parsed.dailyStreak) : 0,
      bestStreak: typeof parsed.bestStreak === 'number' ? Math.max(0, parsed.bestStreak) : 0,
      lastDailyDate: typeof parsed.lastDailyDate === 'string' ? parsed.lastDailyDate : null,
      bestDepth: typeof parsed.bestDepth === 'number' ? Math.max(0, parsed.bestDepth) : 0,
      totalDepthSum,
      krillionHits: typeof parsed.krillionHits === 'number' ? Math.max(0, parsed.krillionHits) : 0,
      tooCleverHits: typeof parsed.tooCleverHits === 'number' ? Math.max(0, parsed.tooCleverHits) : 0,
      tierCounts,
      dailyHistory,
      archiveBest,
      categoryBest,
      bestSurvivalRounds:
        typeof parsed.bestSurvivalRounds === 'number' ? Math.max(0, parsed.bestSurvivalRounds) : 0,
      bestSurvivalDepth:
        typeof parsed.bestSurvivalDepth === 'number' ? Math.max(0, parsed.bestSurvivalDepth) : 0,
      recentPromptIds,
    };
  } catch {
    return defaults;
  }
}

export function saveStats(stats: PlayerStats): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

function isNextDay(prevDateKey: string, nextDateKey: string): boolean {
  const [py, pm, pd] = prevDateKey.split('-').map(Number);
  const [ny, nm, nd] = nextDateKey.split('-').map(Number);
  if (!py || !pm || !pd || !ny || !nm || !nd) return false;
  const prevUtc = Date.UTC(py, pm - 1, pd);
  const nextUtc = Date.UTC(ny, nm - 1, nd);
  return nextUtc - prevUtc === 86_400_000;
}

/**
 * Returns the player's currently live daily streak as of todayDateKey.
 * Returns 0 if lastDailyDate is older than yesterday.
 */
export function getActiveStreak(stats: PlayerStats, todayDateKey: string): number {
  if (!stats.lastDailyDate || stats.dailyStreak <= 0) return 0;
  if (stats.lastDailyDate === todayDateKey || isNextDay(stats.lastDailyDate, todayDateKey)) {
    return stats.dailyStreak;
  }
  return 0;
}

/**
 * Tracks recently seen prompt IDs (most recent last, deduplicated, capped) so
 * Unlimited, Category, and Sudden Death runs prioritize unseen prompts first.
 */
export function recordRecentPrompts(
  stats: PlayerStats,
  promptIds: readonly string[],
  maxRecent = DEFAULT_MAX_RECENT_PROMPTS,
): PlayerStats {
  if (promptIds.length === 0) return stats;

  const incomingSet = new Set(promptIds);
  const kept = (stats.recentPromptIds ?? []).filter((id) => !incomingSet.has(id));
  const combined = [...kept, ...Array.from(incomingSet)];
  const trimmed = combined.slice(-Math.max(1, maxRecent));

  const next: PlayerStats = {
    ...stats,
    recentPromptIds: trimmed,
  };
  saveStats(next);
  return next;
}

export interface RecordGameParams {
  mode?: GameMode;
  daily?: { dateKey: string; matchdayNumber: number };
  totalPoints: number;
  totalDepth: number;
  tiers: TierId[];
  /** Pass false for untimed practice runs so career stats cannot be farmed. Defaults to true. */
  isOfficial?: boolean;
  /** Optional explicit survived round count for Sudden Death (defaults to valid non-miss count). */
  survivedRounds?: number;
}

export function recordGameResult(stats: PlayerStats, params: RecordGameParams): PlayerStats {
  const dailyInfo =
    params.daily ??
    (params.mode?.kind === 'daily'
      ? { dateKey: params.mode.dateKey, matchdayNumber: params.mode.matchdayNumber }
      : undefined);

  const isDailyReplay = Boolean(dailyInfo && stats.dailyHistory[dailyInfo.dateKey]);
  const isOfficial = (params.isOfficial ?? true) && !isDailyReplay;

  // Do not farm bestDepth, krillionHits, tierCounts, streaks, or mode bests on untimed practice or daily replays
  if (!isOfficial) {
    return stats;
  }

  const nextTierCounts = normalizeTierCounts(stats.tierCounts);
  for (const tier of params.tiers) {
    if (tier in nextTierCounts) {
      nextTierCounts[tier] += 1;
    }
  }

  const hits = params.tiers.filter((t) => t !== 'miss').length;
  const krillions = params.tiers.filter((t) => t === 'krillion').length;
  const tooClevers = params.tiers.filter((t) => t === 'too-clever').length;
  const isSuddenDeath = params.mode?.kind === 'sudden-death';

  const next: PlayerStats = {
    ...stats,
    dailyHistory: { ...stats.dailyHistory },
    archiveBest: { ...stats.archiveBest },
    categoryBest: { ...stats.categoryBest },
    tierCounts: nextTierCounts,
    recentPromptIds: [...(stats.recentPromptIds ?? [])],
    gamesPlayed: stats.gamesPlayed + 1,
    bestDepth: isSuddenDeath ? stats.bestDepth : Math.max(stats.bestDepth, params.totalDepth),
    totalDepthSum: (stats.totalDepthSum ?? 0) + params.totalDepth,
    krillionHits: stats.krillionHits + krillions,
    tooCleverHits: stats.tooCleverHits + tooClevers,
  };

  if (dailyInfo && !next.dailyHistory[dailyInfo.dateKey]) {
    const record: SavedDailyRecord = {
      dateKey: dailyInfo.dateKey,
      matchdayNumber: dailyInfo.matchdayNumber,
      totalPoints: params.totalPoints,
      totalDepth: params.totalDepth,
      tiers: [...params.tiers],
      completedAt: new Date().toISOString(),
      hits,
      krillions,
    };
    next.dailyHistory[dailyInfo.dateKey] = record;

    if (next.lastDailyDate && isNextDay(next.lastDailyDate, dailyInfo.dateKey)) {
      next.dailyStreak += 1;
    } else if (next.lastDailyDate !== dailyInfo.dateKey) {
      next.dailyStreak = 1;
    }
    next.lastDailyDate = dailyInfo.dateKey;
    next.bestStreak = Math.max(next.bestStreak, next.dailyStreak);
  }

  if (params.mode?.kind === 'archive') {
    const prev = next.archiveBest[params.mode.packIndex];
    const bestDepth = Math.max(prev?.bestDepth ?? 0, params.totalDepth);
    next.archiveBest[params.mode.packIndex] = {
      bestDepth,
      rank: getDepthMilestone(bestDepth).rank,
      clears: (prev?.clears ?? 0) + 1,
    };
  }

  if (params.mode?.kind === 'category') {
    const prev = next.categoryBest[params.mode.category];
    next.categoryBest[params.mode.category] = {
      bestDepth: Math.max(prev?.bestDepth ?? 0, params.totalDepth),
      matches: (prev?.matches ?? 0) + 1,
    };
  }

  if (isSuddenDeath) {
    const survived = params.survivedRounds ?? hits;
    next.bestSurvivalRounds = Math.max(next.bestSurvivalRounds, survived);
    next.bestSurvivalDepth = Math.max(next.bestSurvivalDepth, params.totalDepth);
  }

  saveStats(next);
  return next;
}
