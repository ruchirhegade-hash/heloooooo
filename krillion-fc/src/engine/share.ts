import type { GameMode, RoundOutcome, SavedDailyRecord, TierId } from '../types.ts';
import { getDepthMilestone, MAX_DEPTH_METERS, TIERS } from './constants.ts';

export interface ShareTextOptions {
  streak?: number;
  isUntimed?: boolean;
  survivedRounds?: number;
}

function buildDepthBar(totalDepth: number, maxDepth: number, width = 10): string {
  const safeMax = Math.max(1, maxDepth);
  const ratio = Math.max(0, Math.min(1, totalDepth / safeMax));
  const filled = Math.round(ratio * width);
  const pct = Math.round(ratio * 100);
  return `${'\u2588'.repeat(filled)}${'\u2591'.repeat(width - filled)} ${pct}%`;
}

function formatPipChunks(tiers: readonly TierId[], chunkSize = 7): string[] {
  const pips = tiers.map((t) => `[${TIERS[t].symbol}]`);
  const lines: string[] = [];
  for (let i = 0; i < pips.length; i += chunkSize) {
    lines.push(pips.slice(i, i + chunkSize).join(' '));
  }
  return lines;
}

export function buildShareText(
  mode: GameMode,
  outcomes: readonly RoundOutcome[],
  options: ShareTextOptions = {},
): string {
  const totalDepth = outcomes.reduce(
    (acc, o) => acc + o.result.depthMeters + (o.bonusMeters ?? 0),
    0,
  );
  const milestone = getDepthMilestone(totalDepth);
  const hits = outcomes.filter((o) => o.result.matched).length;
  const krillions = outcomes.filter((o) => o.result.tier === 'krillion').length;
  const tiers = outcomes.map((o) => o.result.tier);

  let header = 'KRILLION FC';
  if (mode.kind === 'daily') {
    header = `KRILLION FC — Matchday #${mode.matchdayNumber} (${mode.dateKey})`;
  } else if (mode.kind === 'archive') {
    header = `KRILLION FC — ${mode.label}`;
  } else if (mode.kind === 'category') {
    header = `KRILLION FC — ${mode.label}`;
  } else if (mode.kind === 'sudden-death') {
    header = 'KRILLION FC — Sudden Death (Knockout Cup)';
  } else {
    header = 'KRILLION FC — Unlimited Dive';
  }

  if (options.isUntimed) {
    header += ' [Untimed]';
  }

  if (mode.kind === 'sudden-death') {
    const survived = options.survivedRounds ?? hits;
    const summaryBits = [
      `${survived} ${survived === 1 ? 'round' : 'rounds'} survived`,
      `${krillions} ${krillions === 1 ? 'Krillion' : 'Krillions'}`,
    ];
    const pipLines = formatPipChunks(tiers, 7);

    return [
      header,
      `Depth: ${totalDepth.toLocaleString()}m · ${milestone.rank}`,
      summaryBits.join(' · '),
      ...pipLines,
    ].join('\n');
  }

  const bar = buildDepthBar(totalDepth, MAX_DEPTH_METERS, 10);
  const statsParts = [
    bar,
    `${hits}/${outcomes.length}`,
    `${krillions} ${krillions === 1 ? 'Krillion' : 'Krillions'}`,
  ];
  if (mode.kind === 'daily' && options.streak && options.streak > 0) {
    statsParts.push(`${options.streak}d streak`);
  }

  const pipStrip = formatPipChunks(tiers, 7)[0] ?? '';

  const rows = outcomes.map((o, idx) => {
    const meta = TIERS[o.result.tier];
    const roundDepth = o.result.depthMeters + (o.bonusMeters ?? 0);
    const meters = roundDepth > 0 ? `+${roundDepth.toLocaleString()}m` : '0m';
    const num = String(idx + 1).padStart(2, '0');
    return `${num} [${meta.symbol}] ${meta.label} · ${meters}`;
  });

  return [
    header,
    `Depth: ${totalDepth.toLocaleString()}m / ${MAX_DEPTH_METERS.toLocaleString()}m · ${milestone.rank}`,
    statsParts.join(' · '),
    pipStrip,
    '',
    ...rows,
  ].join('\n');
}

/**
 * Rebuilds a proportional-safe share card directly from a saved daily record
 * (used when re-sharing a completed matchday from Home or the Career Ledger).
 */
export function buildDailyRecordShareText(record: SavedDailyRecord, streak?: number): string {
  const milestone = getDepthMilestone(record.totalDepth);
  const hits = record.hits ?? record.tiers.filter((t) => t !== 'miss').length;
  const krillions = record.krillions ?? record.tiers.filter((t) => t === 'krillion').length;
  const bar = buildDepthBar(record.totalDepth, MAX_DEPTH_METERS, 10);

  const statsParts = [
    bar,
    `${hits}/${record.tiers.length}`,
    `${krillions} ${krillions === 1 ? 'Krillion' : 'Krillions'}`,
  ];
  if (streak && streak > 0) {
    statsParts.push(`${streak}d streak`);
  }

  const pipStrip = formatPipChunks(record.tiers, 7)[0] ?? '';
  const rows = record.tiers.map((tier, idx) => {
    const meta = TIERS[tier];
    const meters = meta.depthMeters > 0 ? `+${meta.depthMeters.toLocaleString()}m` : '0m';
    const num = String(idx + 1).padStart(2, '0');
    return `${num} [${meta.symbol}] ${meta.label} · ${meters}`;
  });

  return [
    `KRILLION FC — Matchday #${record.matchdayNumber} (${record.dateKey})`,
    `Depth: ${record.totalDepth.toLocaleString()}m / ${MAX_DEPTH_METERS.toLocaleString()}m · ${milestone.rank}`,
    statsParts.join(' · '),
    pipStrip,
    '',
    ...rows,
  ].join('\n');
}

/**
 * Copies text to clipboard using the modern Clipboard API with a hidden-textarea
 * execCommand('copy') fallback for non-HTTPS or older mobile browsers.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }

  if (typeof document === 'undefined') return false;

  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.setAttribute('aria-hidden', 'true');
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  ta.style.left = '-9999px';
  ta.style.opacity = '0';
  ta.style.pointerEvents = 'none';

  const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.body.appendChild(ta);

  let ok = false;
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(ta);
    activeEl?.focus({ preventScroll: true });
  }

  return ok;
}
