import type { CategoryId, DepthMilestone, TierId, TierMeta } from '../types.ts';

export const ROUNDS_PER_MATCH = 7;
export const PREVIEW_SECONDS = 3;
export const ANSWER_SECONDS = 25;
export const WRONG_PENALTY_SECONDS = 2.5;
export const MAX_POINTS = ROUNDS_PER_MATCH * 100;
export const MAX_DEPTH_METERS = MAX_POINTS * 10;

export const TIER_ORDER: TierId[] = [
  'miss',
  'tap-in',
  'too-clever',
  'squad',
  'cult-hero',
  'deep-cut',
  'krillion',
];

export const TIERS: Record<TierId, TierMeta> = {
  miss: {
    id: 'miss',
    label: 'Offside',
    shortLabel: 'Offside',
    points: 0,
    depthMeters: 0,
    symbol: 'x',
    color: '#ef4444',
    inkColor: '#ffffff',
    verdict: 'Flag is up. Not on the teamsheet.',
  },
  'tap-in': {
    id: 'tap-in',
    label: 'Tap-In',
    shortLabel: 'Tap-In',
    points: 10,
    depthMeters: 100,
    symbol: 'T',
    color: '#9ca3af',
    inkColor: '#091016',
    verdict: 'Safe finish from two yards out — everyone picks this first.',
  },
  'too-clever': {
    id: 'too-clever',
    label: 'Too Clever',
    shortLabel: 'Too Clever',
    points: 15,
    depthMeters: 150,
    symbol: '!',
    color: '#facc15',
    inkColor: '#091016',
    verdict: 'Yellow card for hipster bait — every trivia nerd reaches for this.',
  },
  squad: {
    id: 'squad',
    label: 'Squad Player',
    shortLabel: 'Squad',
    points: 30,
    depthMeters: 300,
    symbol: 'S',
    color: '#22c55e',
    inkColor: '#091016',
    verdict: 'Dependable shift. Past the casuals, still near the surface.',
  },
  'cult-hero': {
    id: 'cult-hero',
    label: 'Cult Hero',
    shortLabel: 'Cult Hero',
    points: 60,
    depthMeters: 600,
    symbol: 'C',
    color: '#38bdf8',
    inkColor: '#091016',
    verdict: 'Streets will never forget. Genuine ball knowledge.',
  },
  'deep-cut': {
    id: 'deep-cut',
    label: 'Deep Cut',
    shortLabel: 'Deep Cut',
    points: 85,
    depthMeters: 850,
    symbol: 'D',
    color: '#a855f7',
    inkColor: '#ffffff',
    verdict: 'Proper archive territory. Rare pull.',
  },
  krillion: {
    id: 'krillion',
    label: 'One in a Krillion',
    shortLabel: 'Krillion',
    points: 100,
    depthMeters: 1000,
    symbol: 'K',
    color: '#00e5c3',
    inkColor: '#091016',
    verdict: 'Top corner from forty yards. Mythical ball knowledge.',
  },
};

export const CATEGORIES: Record<
  CategoryId,
  { id: CategoryId; label: string; shortLabel: string; accent: string }
> = {
  'world-cup': {
    id: 'world-cup',
    label: 'World Cup & Internationals',
    shortLabel: 'World Cup',
    accent: '#facc15',
  },
  'champions-league': {
    id: 'champions-league',
    label: 'Champions League & Europe',
    shortLabel: 'Europe',
    accent: '#38bdf8',
  },
  'premier-league': {
    id: 'premier-league',
    label: 'Premier League & England',
    shortLabel: 'England',
    accent: '#a855f7',
  },
  'clubs-leagues': {
    id: 'clubs-leagues',
    label: 'Global Clubs & Stadiums',
    shortLabel: 'Global Clubs',
    accent: '#22c55e',
  },
  'icons-lore': {
    id: 'icons-lore',
    label: 'Icons, Numbers & Lore',
    shortLabel: 'Icons & Lore',
    accent: '#ef4444',
  },
};

export const DEPTH_MILESTONES: DepthMilestone[] = [
  {
    depth: 0,
    rank: 'TV Studio Surface',
    zone: 'Touchline',
    subtitle: 'Safe punditry under the broadcast cameras.',
  },
  {
    depth: 1000,
    rank: 'Matchday Regular',
    zone: 'Terraces',
    subtitle: 'Beyond the highlight reels and into real match lore.',
  },
  {
    depth: 2200,
    rank: 'Tactics Nerd',
    zone: 'European Away',
    subtitle: 'You watch Thursday night away legs without blinking.',
  },
  {
    depth: 3500,
    rank: 'Transfermarkt Demon',
    zone: 'Championship Mud',
    subtitle: 'You remember squad numbers from 2007 UEFA Cup ties.',
  },
  {
    depth: 4800,
    rank: 'Basement Scout',
    zone: 'Rainy Tuesday',
    subtitle: 'Deep scouting notebooks. Almost nobody dives this far.',
  },
  {
    depth: 5900,
    rank: 'Football Historian',
    zone: 'Non-League Archive',
    subtitle: 'Pre-war finals, forgotten badges, and cult icons.',
  },
  {
    depth: 6600,
    rank: 'One in a Krillion',
    zone: 'The Trench',
    subtitle: 'Rare, encyclopedic, once-in-a-generation ball knowledge.',
  },
];

export function getDepthMilestone(depthMeters: number): DepthMilestone {
  let current = DEPTH_MILESTONES[0];
  for (const milestone of DEPTH_MILESTONES) {
    if (depthMeters >= milestone.depth) {
      current = milestone;
    }
  }
  return current;
}

export function getNextDepthMilestone(depthMeters: number): DepthMilestone | null {
  for (const milestone of DEPTH_MILESTONES) {
    if (milestone.depth > depthMeters) {
      return milestone;
    }
  }
  return null;
}
