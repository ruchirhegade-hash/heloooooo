import type { AnswerEntry, FootballPrompt, MatchResult } from '../types.ts';
import { TIERS } from './constants.ts';

const SPECIAL_CHAR_MAP: Record<string, string> = {
  ø: 'o',
  Ø: 'o',
  ł: 'l',
  Ł: 'l',
  ß: 'ss',
  đ: 'd',
  Đ: 'd',
  ð: 'd',
  Ð: 'd',
  æ: 'ae',
  Æ: 'ae',
  œ: 'oe',
  Œ: 'oe',
  þ: 'th',
  Þ: 'th',
  ı: 'i',
  İ: 'i',
  ş: 's',
  Ş: 's',
  ğ: 'g',
  Ğ: 'g',
  ț: 't',
  Ț: 't',
  ș: 's',
  Ș: 's',
  ă: 'a',
  Ă: 'a',
};

const CLUB_PREFIXES = new Set([
  'the',
  'fc',
  'cf',
  'ac',
  'sc',
  'as',
  'ss',
  'ssc',
  'cd',
  'ca',
  'fk',
  'nk',
  'sk',
  'afc',
  'rcd',
  'ud',
  'sd',
  'rc',
  'ogc',
  'osc',
  'rb',
  'vfb',
  'vfl',
  'tsv',
  'sv',
  'bv',
  'fsv',
  'krc',
  'rsc',
  'ifk',
  'sl',
  'us',
  'uc',
  '1',
]);

const CLUB_SUFFIXES = new Set(['fc', 'cf', 'sc', 'afc', 'ac', 'bk', 'if', 'fk', 'sk', 'sv']);

export function normalizeText(raw: string): string {
  const s = raw.trim();
  if (!s) return '';

  let replaced = '';
  for (const ch of s) {
    replaced += SPECIAL_CHAR_MAP[ch] ?? ch;
  }

  return replaced
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b[a-z](?:\.[a-z])+\.?/g, (m) => m.replace(/\./g, ''))
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function stripClubNoise(normalized: string): string {
  const tokens = normalized.split(' ').filter(Boolean);
  if (tokens.length <= 1) return normalized;

  let start = 0;
  let end = tokens.length;

  while (start < end - 1 && CLUB_PREFIXES.has(tokens[start])) {
    start++;
  }
  while (end - start > 1 && CLUB_SUFFIXES.has(tokens[end - 1])) {
    end--;
  }

  return tokens.slice(start, end).join(' ');
}

function compactSpaces(s: string): string {
  return s.replace(/\s+/g, '');
}

/**
 * Light phonetic skeleton for forgiving vowel/double-letter football misspellings:
 * e.g. "barcalona" -> "barcalona" / "brcln", "ibrahimovic" vs "ibrahimvic", "haland" vs "haaland"
 */
function collapseRepeats(s: string): string {
  return s.replace(/([a-z])\1+/g, '$1');
}

function phoneticKey(s: string): string {
  return collapseRepeats(
    compactSpaces(s)
      .replace(/ph/g, 'f')
      .replace(/ck/g, 'k')
      .replace(/c(?=[eiy])/g, 's')
      .replace(/c/g, 'k')
      .replace(/z/g, 's')
      .replace(/y/g, 'i')
      .replace(/w/g, 'v')
      .replace(/h/g, ''),
  );
}

function extractDigits(s: string): string {
  return s.replace(/[^0-9]/g, '');
}

/**
 * Optimal String Alignment (Damerau-Levenshtein) distance.
 * Adjacent transpositions ("bayren" -> "bayern", "barcelnoa" -> "barcelona") count as 1 edit.
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function maxAllowedEdits(len: number): number {
  if (len <= 4) return 0;
  if (len <= 7) return 1;
  if (len <= 12) return 2;
  return 3;
}

function isFirstCharSafe(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a[0] === b[0]) return true;
  return a.length >= 2 && b.length >= 2 && a[1] === b[0] && a[0] === b[1];
}

/**
 * Allows a 4-char input to match a 5-char target ONLY when the single omitted
 * character is an internal vowel leaving a vowel-starved typo (<= 1 vowel,
 * e.g. "mssi" -> "messi"), preventing false positives between distinct
 * 4/5-letter names like "kane" vs "keane" / "kante" or "klose" vs "klos".
 */
function isInternalVowelDrop(shortStr: string, longStr: string): boolean {
  if (shortStr.length !== 4 || longStr.length !== 5) return false;
  if (shortStr[0] !== longStr[0]) return false;
  if (shortStr.replace(/[^aeiou]/g, '').length > 1) return false;
  for (let i = 1; i < 4; i++) {
    if ('aeiou'.includes(longStr[i]) && longStr.slice(0, i) + longStr.slice(i + 1) === shortStr) {
      return true;
    }
  }
  return false;
}

interface CandidateString {
  text: string;
  stripped: string;
  compact: string;
  deduped: string;
  phonetic: string;
  tokens: string[];
  isPrimary: boolean;
  entry: AnswerEntry;
}

function buildCandidates(prompt: FootballPrompt): CandidateString[] {
  const list: CandidateString[] = [];
  for (const entry of prompt.answers) {
    const forms: Array<{ str: string; isPrimary: boolean }> = [
      { str: entry.display, isPrimary: true },
      ...(entry.aliases ?? []).map((a) => ({ str: a, isPrimary: false })),
    ];

    for (const { str, isPrimary } of forms) {
      const norm = normalizeText(str);
      if (!norm) continue;
      const stripped = stripClubNoise(norm);
      const compact = compactSpaces(stripped);
      list.push({
        text: norm,
        stripped,
        compact,
        deduped: collapseRepeats(compact),
        phonetic: phoneticKey(stripped),
        tokens: stripped.split(' ').filter(Boolean),
        isPrimary,
        entry,
      });
    }
  }
  return list;
}

function makeHit(
  entry: AnswerEntry,
  submitted: string,
  matchKind: 'exact' | 'alias' | 'autocorrect',
  editDistance = 0,
): MatchResult {
  const meta = TIERS[entry.tier];
  const autocorrected = matchKind === 'autocorrect';
  return {
    matched: true,
    entry,
    tier: entry.tier,
    points: meta.points,
    depthMeters: meta.depthMeters,
    matchKind,
    submitted,
    autocorrected,
    editDistance,
  };
}

export function evaluateAnswer(prompt: FootballPrompt, rawInput: string): MatchResult {
  const submitted = rawInput.trim();
  const norm = normalizeText(submitted);

  if (!norm) {
    return {
      matched: false,
      entry: null,
      tier: 'miss',
      points: 0,
      depthMeters: 0,
      matchKind: 'none',
      submitted,
    };
  }

  const normStripped = stripClubNoise(norm);
  const normCompact = compactSpaces(normStripped);
  const normDeduped = collapseRepeats(normCompact);
  const normPhonetic = phoneticKey(normStripped);
  const inputDigits = extractDigits(norm);
  const candidates = buildCandidates(prompt);

  // 1. Exact match against canonical or alias
  let exactHit: { entry: AnswerEntry; isPrimary: boolean } | null = null;
  for (const c of candidates) {
    if (c.text === norm) {
      if (!exactHit || TIERS[c.entry.tier].points > TIERS[exactHit.entry.tier].points) {
        exactHit = { entry: c.entry, isPrimary: c.isPrimary };
      }
    }
  }
  if (exactHit) {
    return makeHit(exactHit.entry, submitted, exactHit.isPrimary ? 'exact' : 'alias', 0);
  }

  // 2. Exact match after stripping club prefixes/suffixes or missing spaces ("realmadrid", "fc porto")
  let aliasHit: { entry: AnswerEntry; wasTypo: boolean } | null = null;
  for (const c of candidates) {
    const targetDigits = extractDigits(c.text);
    if ((inputDigits || targetDigits) && inputDigits !== targetDigits) continue;

    if (
      normStripped.length >= 3 &&
      (c.stripped === normStripped || c.text === normStripped || c.stripped === norm)
    ) {
      if (!aliasHit || TIERS[c.entry.tier].points > TIERS[aliasHit.entry.tier].points) {
        aliasHit = { entry: c.entry, wasTypo: false };
      }
    } else if (normCompact.length >= 4 && c.compact === normCompact) {
      if (!aliasHit || TIERS[c.entry.tier].points > TIERS[aliasHit.entry.tier].points) {
        aliasHit = { entry: c.entry, wasTypo: true };
      }
    }
  }
  if (aliasHit) {
    return makeHit(aliasHit.entry, submitted, aliasHit.wasTypo ? 'autocorrect' : 'alias', 0);
  }

  // 3. Double-letter collapse & phonetic exact match ("haland" -> "haaland", "mbape" -> "mbappe", "salahh" -> "salah")
  if (normCompact.length >= 4) {
    let phoneticHit: { entry: AnswerEntry; rank: number } | null = null;
    for (const c of candidates) {
      if (c.compact.length < 4) continue;
      const targetDigits = extractDigits(c.text);
      if ((inputDigits || targetDigits) && inputDigits !== targetDigits) continue;

      if (normDeduped === c.deduped) {
        if (
          !phoneticHit ||
          1 < phoneticHit.rank ||
          (phoneticHit.rank === 1 && TIERS[c.entry.tier].points > TIERS[phoneticHit.entry.tier].points)
        ) {
          phoneticHit = { entry: c.entry, rank: 1 };
        }
      } else if (normPhonetic.length >= 4 && normPhonetic === c.phonetic) {
        if (
          !phoneticHit ||
          (phoneticHit.rank === 2 && TIERS[c.entry.tier].points > TIERS[phoneticHit.entry.tier].points)
        ) {
          phoneticHit = { entry: c.entry, rank: 2 };
        }
      }
    }
    if (phoneticHit) {
      return makeHit(phoneticHit.entry, submitted, 'autocorrect', 1);
    }
  }

  // 4. Strong Damerau-Levenshtein autocorrect (full string, compact string, and multi-word token match)
  let bestAuto: { entry: AnswerEntry; score: number; dist: number } | null = null;
  let hasNearMiss = false;

  const queryTokens = normStripped.split(' ').filter(Boolean);

  for (const c of candidates) {
    const targetDigits = extractDigits(c.text);
    if ((inputDigits || targetDigits) && inputDigits !== targetDigits) continue;

    // 4a. Direct / compact comparison
    if (normCompact.length >= 4 && c.compact.length >= 4) {
      const minLen = Math.min(normCompact.length, c.compact.length);
      const maxLen = Math.max(normCompact.length, c.compact.length);
      const ratioLimit = Math.floor(maxLen * 0.22);
      const limit = Math.min(maxAllowedEdits(minLen), ratioLimit);
      const lenDiff = Math.abs(normCompact.length - c.compact.length);
      const firstSafe = isFirstCharSafe(normCompact, c.compact);

      if (lenDiff <= Math.max(limit, 1) + 1) {
        const dist = damerauLevenshtein(normCompact, c.compact);
        const vowelDropOk = dist === 1 && isInternalVowelDrop(normCompact, c.compact);

        if ((dist <= limit && firstSafe && dist / maxLen <= 0.22) || vowelDropOk) {
          const score = dist / maxLen;
          if (
            !bestAuto ||
            score < bestAuto.score - 0.001 ||
            (Math.abs(score - bestAuto.score) <= 0.001 &&
              TIERS[c.entry.tier].points > TIERS[bestAuto.entry.tier].points)
          ) {
            bestAuto = { entry: c.entry, score, dist };
          }
        } else if (firstSafe && dist === limit + 1 && maxLen >= 5 && dist / maxLen <= 0.34) {
          hasNearMiss = true;
        }
      }
    }

    // 4b. Multi-word token-by-token autocorrect (e.g., "notingham forst" -> "nottingham forest")
    if (queryTokens.length >= 2 && queryTokens.length === c.tokens.length) {
      let totalDist = 0;
      let totalLen = 0;
      let allClose = true;

      for (let i = 0; i < queryTokens.length; i++) {
        const qt = queryTokens[i];
        const ct = c.tokens[i];
        const tMin = Math.min(qt.length, ct.length);
        const tMax = Math.max(qt.length, ct.length);
        totalLen += tMax;

        if (qt === ct) continue;
        if (tMin >= 4 && collapseRepeats(qt) === collapseRepeats(ct)) {
          totalDist += 1;
          continue;
        }
        if (tMin < 5 || !isFirstCharSafe(qt, ct)) {
          allClose = false;
          break;
        }
        const d = damerauLevenshtein(qt, ct);
        const tLimit = Math.min(maxAllowedEdits(tMin), Math.floor(tMax * 0.22));
        if (d > tLimit) {
          allClose = false;
          break;
        }
        totalDist += d;
      }

      if (allClose && totalLen > 0) {
        const score = totalDist / totalLen;
        if (score <= 0.22) {
          if (
            !bestAuto ||
            score < bestAuto.score - 0.001 ||
            (Math.abs(score - bestAuto.score) <= 0.001 &&
              TIERS[c.entry.tier].points > TIERS[bestAuto.entry.tier].points)
          ) {
            bestAuto = { entry: c.entry, score, dist: totalDist };
          }
        }
      }
    }
  }

  if (bestAuto) {
    return makeHit(bestAuto.entry, submitted, 'autocorrect', bestAuto.dist);
  }

  return {
    matched: false,
    entry: null,
    tier: 'miss',
    points: 0,
    depthMeters: 0,
    matchKind: 'none',
    submitted,
    nearMiss: hasNearMiss,
  };
}

export function getSampleDeepAnswers(
  prompt: FootballPrompt,
  excludeDisplay?: string,
): {
  krillions: AnswerEntry[];
  deepCuts: AnswerEntry[];
  tooClever: AnswerEntry[];
} {
  const filterOut = (e: AnswerEntry) => e.display !== excludeDisplay;
  return {
    krillions: prompt.answers.filter((a) => a.tier === 'krillion' && filterOut(a)).slice(0, 3),
    deepCuts: prompt.answers.filter((a) => a.tier === 'deep-cut' && filterOut(a)).slice(0, 3),
    tooClever: prompt.answers.filter((a) => a.tier === 'too-clever' && filterOut(a)).slice(0, 2),
  };
}
