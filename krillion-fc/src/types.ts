export type ValidTierId =
  | 'tap-in'
  | 'too-clever'
  | 'squad'
  | 'cult-hero'
  | 'deep-cut'
  | 'krillion';

export type TierId = 'miss' | ValidTierId;

export type CategoryId =
  | 'world-cup'
  | 'champions-league'
  | 'premier-league'
  | 'clubs-leagues'
  | 'icons-lore';

export interface AnswerEntry {
  display: string;
  tier: ValidTierId;
  aliases?: string[];
  fact?: string;
}

export interface FootballPrompt {
  id: string;
  category: CategoryId;
  prompt: string;
  hint?: string;
  answers: AnswerEntry[];
}

export interface TierMeta {
  id: TierId;
  label: string;
  shortLabel: string;
  points: number;
  depthMeters: number;
  symbol: string;
  color: string;
  inkColor: string;
  verdict: string;
}

export interface MatchResult {
  matched: boolean;
  entry: AnswerEntry | null;
  tier: TierId;
  points: number;
  depthMeters: number;
  matchKind: 'exact' | 'alias' | 'autocorrect' | 'none';
  submitted: string;
  autocorrected?: boolean;
  nearMiss?: boolean;
  editDistance?: number;
}

export interface RoundOutcome {
  prompt: FootballPrompt;
  result: MatchResult;
  timeRemainingSec: number;
  timedOut: boolean;
  attempts: number;
  wrongGuesses: string[];
  bonusMeters?: number;
  tags?: string[];
}

export type GameMode =
  | { kind: 'daily'; dateKey: string; matchdayNumber: number }
  | { kind: 'archive'; packIndex: number; label: string }
  | { kind: 'unlimited'; seed: number }
  | { kind: 'category'; category: CategoryId; label: string }
  | { kind: 'sudden-death'; seed: number };

export interface DepthMilestone {
  depth: number;
  rank: string;
  zone: string;
  subtitle: string;
}

export interface SavedDailyRecord {
  dateKey: string;
  matchdayNumber: number;
  totalPoints: number;
  totalDepth: number;
  tiers: TierId[];
  completedAt: string;
  hits?: number;
  krillions?: number;
}

export interface ArchiveProgress {
  bestDepth: number;
  rank: string;
  clears: number;
}

export interface CategoryProgress {
  bestDepth: number;
  matches: number;
}

export interface PlayerStats {
  gamesPlayed: number;
  dailyStreak: number;
  bestStreak: number;
  lastDailyDate: string | null;
  bestDepth: number;
  totalDepthSum: number;
  krillionHits: number;
  tooCleverHits: number;
  tierCounts: Record<TierId, number>;
  dailyHistory: Record<string, SavedDailyRecord>;
  archiveBest: Record<number, ArchiveProgress>;
  categoryBest: Record<string, CategoryProgress>;
  bestSurvivalRounds: number;
  bestSurvivalDepth: number;
  recentPromptIds: string[];
}
