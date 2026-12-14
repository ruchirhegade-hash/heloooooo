import type { CategoryId, FootballPrompt } from '../types.ts';
import { GENERATED_DAILY_SETS } from '../data/generatedDaily.ts';
import { ANSWER_SECONDS, ROUNDS_PER_MATCH } from './constants.ts';

const LAUNCH_DATE_UTC = Date.UTC(2026, 11, 1); // Dec 1, 2026 -> Matchday #1
const SUDDEN_DEATH_MIN_SECONDS = 15;
const SUDDEN_DEATH_STEP_ROUNDS = 3;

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

function prioritizeUnseen(
  prompts: readonly FootballPrompt[],
  recentSet: ReadonlySet<string>,
  rng: () => number,
): FootballPrompt[] {
  if (recentSet.size === 0) {
    return seededShuffle(prompts, rng);
  }
  const unseen = prompts.filter((p) => !recentSet.has(p.id));
  const seen = prompts.filter((p) => recentSet.has(p.id));
  return [...seededShuffle(unseen, rng), ...seededShuffle(seen, rng)];
}

/**
 * Deterministically picks prompts for a given seed/date, guaranteeing
 * coverage across all 5 football categories before adding bonus slots.
 * When `recentIds` is provided (Unlimited mode), unseen prompts are prioritized
 * before wrapping around to recently played prompts.
 */
export function selectBalancedPrompts(
  allPrompts: readonly FootballPrompt[],
  seed: number,
  count: number = ROUNDS_PER_MATCH,
  recentIds?: readonly string[],
): FootballPrompt[] {
  const rng = mulberry32(seed);
  const recentSet = new Set(recentIds ?? []);
  const byCategory = new Map<CategoryId, FootballPrompt[]>();

  for (const p of allPrompts) {
    const bucket = byCategory.get(p.category) ?? [];
    bucket.push(p);
    byCategory.set(p.category, bucket);
  }

  const chosen: FootballPrompt[] = [];
  const chosenIds = new Set<string>();

  // First pass: one prompt from each category in shuffled order (unseen first when recentIds provided)
  const catOrder = seededShuffle(Array.from(byCategory.keys()), rng);
  for (const cat of catOrder) {
    if (chosen.length >= count) break;
    const pool = prioritizeUnseen(byCategory.get(cat) ?? [], recentSet, rng);
    if (pool.length > 0) {
      chosen.push(pool[0]);
      chosenIds.add(pool[0].id);
    }
  }

  // Second pass: fill remaining slots from unused prompts (unseen first when recentIds provided)
  const remaining = prioritizeUnseen(
    allPrompts.filter((p) => !chosenIds.has(p.id)),
    recentSet,
    rng,
  );
  for (const p of remaining) {
    if (chosen.length >= count) break;
    chosen.push(p);
    chosenIds.add(p.id);
  }

  return seededShuffle(chosen, rng);
}

/**
 * Always deterministic by `dateKey` and never affected by `recentIds`.
 * Serves the midnight-generated 7-prompt drop when present for `dateKey`,
 * falling back to the deterministic balanced selector otherwise.
 */
export function getDailyPrompts(
  allPrompts: readonly FootballPrompt[],
  dateKey: string,
): FootballPrompt[] {
  const generated = GENERATED_DAILY_SETS[dateKey];
  if (generated && generated.length === ROUNDS_PER_MATCH) {
    return generated;
  }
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
  recentIds?: readonly string[],
): FootballPrompt[] {
  const rng = mulberry32(seed);
  const recentSet = new Set(recentIds ?? []);
  const matching = allPrompts.filter((p) => p.category === category);
  return prioritizeUnseen(matching, recentSet, rng).slice(
    0,
    Math.min(ROUNDS_PER_MATCH, matching.length),
  );
}

function buildBalancedWaveDeck(
  prompts: readonly FootballPrompt[],
  rng: () => number,
  lastCategory?: CategoryId,
): FootballPrompt[] {
  if (prompts.length === 0) return [];

  const byCategory = new Map<CategoryId, FootballPrompt[]>();
  for (const p of prompts) {
    const bucket = byCategory.get(p.category) ?? [];
    bucket.push(p);
    byCategory.set(p.category, bucket);
  }

  for (const [cat, bucket] of byCategory.entries()) {
    byCategory.set(cat, seededShuffle(bucket, rng));
  }

  const deck: FootballPrompt[] = [];
  let prevCat: CategoryId | undefined = lastCategory;

  while (true) {
    const activeCats = Array.from(byCategory.entries())
      .filter(([, bucket]) => bucket.length > 0)
      .map(([cat]) => cat);
    if (activeCats.length === 0) break;

    const waveOrder = seededShuffle(activeCats, rng);
    if (prevCat && waveOrder.length > 1 && waveOrder[0] === prevCat) {
      const swapIdx = waveOrder.length - 1;
      [waveOrder[0], waveOrder[swapIdx]] = [waveOrder[swapIdx], waveOrder[0]];
    }

    for (const cat of waveOrder) {
      const bucket = byCategory.get(cat);
      const nextPrompt = bucket?.pop();
      if (nextPrompt) {
        deck.push(nextPrompt);
        prevCat = cat;
      }
    }
  }

  return deck;
}

/**
 * Builds a full Sudden Death (Knockout Cup) deck containing every prompt once,
 * ordered unseen-first and dealt in category-balanced waves.
 */
export function getSuddenDeathDeck(
  allPrompts: readonly FootballPrompt[],
  seed: number,
  recentIds?: readonly string[],
): FootballPrompt[] {
  const rng = mulberry32(seed);
  const recentSet = new Set(recentIds ?? []);

  if (recentSet.size === 0) {
    return buildBalancedWaveDeck(allPrompts, rng);
  }

  const unseen = allPrompts.filter((p) => !recentSet.has(p.id));
  const seen = allPrompts.filter((p) => recentSet.has(p.id));
  const unseenDeck = buildBalancedWaveDeck(unseen, rng);
  const lastUnseenCat = unseenDeck[unseenDeck.length - 1]?.category;
  const seenDeck = buildBalancedWaveDeck(seen, rng, lastUnseenCat);

  return [...unseenDeck, ...seenDeck];
}

/**
 * Sudden Death answer timer: starts at 25s and tightens by -1s every 3 rounds
 * survived, down to a 15s floor.
 */
export function getSuddenDeathSeconds(roundIndex: number): number {
  const safeIndex = Math.max(0, Math.floor(roundIndex));
  const reduction = Math.floor(safeIndex / SUDDEN_DEATH_STEP_ROUNDS);
  return Math.max(SUDDEN_DEATH_MIN_SECONDS, ANSWER_SECONDS - reduction);
}
