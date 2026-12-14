import type { GameMode, RoundOutcome } from '../types.ts';
import { getDepthMilestone, MAX_DEPTH_METERS, TIERS } from './constants.ts';

export function buildShareText(mode: GameMode, outcomes: readonly RoundOutcome[]): string {
  const totalDepth = outcomes.reduce((acc, o) => acc + o.result.depthMeters, 0);
  const milestone = getDepthMilestone(totalDepth);

  let header = 'KRILLION FC';
  if (mode.kind === 'daily') {
    header = `KRILLION FC — Matchday #${mode.matchdayNumber} (${mode.dateKey})`;
  } else if (mode.kind === 'archive') {
    header = `KRILLION FC — ${mode.label}`;
  } else if (mode.kind === 'category') {
    header = `KRILLION FC — ${mode.label}`;
  } else {
    header = 'KRILLION FC — Unlimited Dive';
  }

  const rows = outcomes.map((o, idx) => {
    const meta = TIERS[o.result.tier];
    const meters = o.result.depthMeters > 0 ? `+${o.result.depthMeters.toLocaleString()}m` : '0m';
    const num = String(idx + 1).padStart(2, '0');
    return `${num}  [${meta.symbol}]  ${meta.label.padEnd(18)} ${meters}`;
  });

  const strip = outcomes.map((o) => `[${TIERS[o.result.tier].symbol}]`).join(' ');

  return [
    header,
    `Depth: ${totalDepth.toLocaleString()}m / ${MAX_DEPTH_METERS.toLocaleString()}m — ${milestone.rank}`,
    strip,
    '',
    ...rows,
  ].join('\n');
}
