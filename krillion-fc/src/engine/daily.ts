import type { CategoryId, FootballPrompt } from '../types.ts';
import { ROUNDS_PER_MATCH } from './constants.ts';

const LAUNCH_DATE_UTC = Date.UTC(2026, 11, 1); // Dec 1, 2026 -> Matchday #1

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMatchdayNumber(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = Date.UTC(y, (m || 1) - 1, d || 1);
  const diffDays = Math.floor((utc - LAUNCH_DATE_UTC) / 86_400_000);
  return Math.max(1, diffDays + 1);
}

export function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Deterministically picks 7 prompts for a given seed/date, guaranteeing
 * coverage across all 5 football categories before adding 2 bonus slots.
 */
export function selectBalancedPrompts(
  allPrompts: readonly FootballPrompt[],
  seed: number,
  count: number = ROUNDS_PER_MATCH,
): FootballPrompt[] {
  const rng = mulberry32(seed);
  const byCategory = new Map<CategoryId, FootballPrompt[]>();

  for (const p of allPrompts) {
    const bucket = byCategory.get(p.category) ?? [];
    bucket.push(p);
    byCategory.set(p.category, bucket);
  }

  const chosen: FootballPrompt[] = [];
  const chosenIds = new Set<string>();

  // First pass: one prompt from each category in shuffled order
  const catOrder = seededShuffle(Array.from(byCategory.keys()), rng);
  for (const cat of catOrder) {
    if (chosen.length >= count) break;
    const pool = seededShuffle(byCategory.get(cat) ?? [], rng);
    if (pool.length > 0) {
      chosen.push(pool[0]);
      chosenIds.add(pool[0].id);
    }
  }

  // Second pass: fill remaining slots from unused prompts
  const remaining = seededShuffle(
    allPrompts.filter((p) => !chosenIds.has(p.id)),
    rng,
  );
  for (const p of remaining) {
    if (chosen.length >= count) break;
    chosen.push(p);
    chosenIds.add(p.id);
  }

  return seededShuffle(chosen, rng);
}

export function getDailyPrompts(
  allPrompts: readonly FootballPrompt[],
  dateKey: string,
): FootballPrompt[] {
  const seed = hashString(`krillion-fc-daily:${dateKey}`);
  return selectBalancedPrompts(allPrompts, seed, ROUNDS_PER_MATCH);
}

export interface ArchivePack {
  packIndex: number;
  title: string;
  subtitle: string;
  prompts: FootballPrompt[];
}

const ARCHIVE_TITLES: Array<{ title: string; subtitle: string }> = [
  { title: 'Matchday 1 — World Stage', subtitle: 'Finals, golden boots, and European nights' },
  { title: 'Matchday 2 — Club Heritage', subtitle: 'Historic titles, London clubs, and derby lore' },
  { title: 'Matchday 3 — Transfermarkt', subtitle: 'Crossed divides, club icons, and cult strikers' },
  { title: 'Matchday 4 — Deep Archive', subtitle: 'Forgotten champions, kit classics, and keepers' },
  { title: 'Matchday 5 — Non-League Abyss', subtitle: 'South America, AFCON, and mythical ball knowledge' },
];

export function getArchivePacks(allPrompts: readonly FootballPrompt[]): ArchivePack[] {
  // Interleave prompts across categories so every pack of 7 is balanced and uses each prompt once
  const categories: CategoryId[] = [
    'world-cup',
    'champions-league',
    'premier-league',
    'clubs-leagues',
    'icons-lore',
  ];
  const buckets = categories.map((cat) => allPrompts.filter((p) => p.category === cat));
  const interleaved: FootballPrompt[] = [];
  const maxLen = Math.max(...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen; i++) {
    for (const bucket of buckets) {
      if (bucket[i]) interleaved.push(bucket[i]);
    }
  }

  const packCount = Math.floor(interleaved.length / ROUNDS_PER_MATCH);
  const packs: ArchivePack[] = [];
  for (let idx = 0; idx < packCount; idx++) {
    const meta = ARCHIVE_TITLES[idx] ?? {
      title: `Matchday ${idx + 1}`,
      subtitle: 'Curated 7-round football dive',
    };
    packs.push({
      packIndex: idx,
      title: meta.title,
      subtitle: meta.subtitle,
      prompts: interleaved.slice(idx * ROUNDS_PER_MATCH, (idx + 1) * ROUNDS_PER_MATCH),
    });
  }
  return packs;
}

export function getCategoryPrompts(
  allPrompts: readonly FootballPrompt[],
  category: CategoryId,
  seed: number,
): FootballPrompt[] {
  const rng = mulberry32(seed);
  const matching = allPrompts.filter((p) => p.category === category);
  return seededShuffle(matching, rng).slice(0, Math.min(ROUNDS_PER_MATCH, matching.length));
}
