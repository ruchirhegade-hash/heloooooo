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
}

export type GameMode =
  | { kind: 'daily'; dateKey: string; matchdayNumber: number }
  | { kind: 'archive'; packIndex: number; label: string }
  | { kind: 'unlimited'; seed: number }
  | { kind: 'category'; category: CategoryId; label: string };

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
}

export interface PlayerStats {
  gamesPlayed: number;
  dailyStreak: number;
  bestStreak: number;
  lastDailyDate: string | null;
  bestDepth: number;
  krillionHits: number;
  tooCleverHits: number;
  dailyHistory: Record<string, SavedDailyRecord>;
}
