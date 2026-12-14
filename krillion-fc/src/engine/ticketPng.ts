import type { GameMode, RoundOutcome, TierId } from '../types.ts';
import { getDepthMilestone, MAX_DEPTH_METERS, TIER_ORDER, TIERS } from './constants.ts';

const FONT_SERIF = '"Newsreader", Georgia, "Times New Roman", serif';
const FONT_SANS = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

const COLORS = {
  bg: '#0e1318',
  sheet: '#141b23',
  band: '#10161d',
  border: 'rgba(255, 255, 255, 0.14)',
  borderStrong: 'rgba(255, 255, 255, 0.24)',
  ink: '#f8fafc',
  inkSecondary: '#a8b5c2',
  inkMuted: '#8d9db0',
  barTrack: 'rgba(255, 255, 255, 0.08)',
  accent: '#22c55e',
};

function formatDateUpper(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey.toUpperCase();
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt
    .toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    })
    .toUpperCase();
}

function getModeSubtitle(mode: GameMode): string {
  switch (mode.kind) {
    case 'daily':
      return `MATCHDAY #${mode.matchdayNumber} · ${formatDateUpper(mode.dateKey)}`;
    case 'archive':
      return `ARCHIVE · ${mode.label.toUpperCase()}`;
    case 'category':
      return `CATEGORY · ${mode.label.toUpperCase()}`;
    case 'sudden-death':
      return 'SUDDEN DEATH · KNOCKOUT CUP';
    case 'unlimited':
      return 'UNLIMITED DIVE';
  }
}

function getFileSlug(mode: GameMode): string {
  switch (mode.kind) {
    case 'daily':
      return `krillion-fc-matchday-${mode.matchdayNumber}-${mode.dateKey}.png`;
    case 'archive':
      return `krillion-fc-archive-${mode.packIndex + 1}.png`;
    case 'category':
      return `krillion-fc-${mode.category}.png`;
    case 'sudden-death':
      return 'krillion-fc-sudden-death.png';
    case 'unlimited':
      return 'krillion-fc-unlimited.png';
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawPitchCrest(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const h = size * 0.78;
  const top = y + (size - h) / 2;
  ctx.save();
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, x, top, size, h, 3);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x + size / 2, top);
  ctx.lineTo(x + size / 2, top + h);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x + size / 2, top + h / 2, size * 0.16, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawHairline(ctx: CanvasRenderingContext2D, x1: number, y: number, x2: number): void {
  ctx.save();
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y + 0.5);
  ctx.lineTo(x2, y + 0.5);
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders a crisp matte editorial Matchday Ticket on an offscreen canvas.
 * Zero emojis, zero glow/blur, strictly flat print geometry.
 */
export function renderMatchdayTicketCanvas(
  mode: GameMode,
  outcomes: readonly RoundOutcome[],
  streak = 0,
): HTMLCanvasElement {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas unavailable for ticket rendering');
  }

  const totalDepth = outcomes.reduce(
    (acc, o) => acc + o.result.depthMeters + (o.bonusMeters ?? 0),
    0,
  );
  const milestone = getDepthMilestone(totalDepth);
  const hits = outcomes.filter((o) => o.result.matched).length;
  const krillions = outcomes.filter((o) => o.result.tier === 'krillion').length;
  const isSuddenDeath = mode.kind === 'sudden-death';

  // 1. Flat dark stadium-night outer ground
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  // 2. Main editorial ticket card
  const pad = 48;
  const cardX = pad;
  const cardY = pad;
  const cardW = W - pad * 2;
  const cardH = H - pad * 2;
  const innerX = cardX + 56;
  const innerW = cardW - 112;
  const innerRight = innerX + innerW;

  ctx.fillStyle = COLORS.sheet;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fill();

  ctx.strokeStyle = COLORS.borderStrong;
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, cardX + 0.75, cardY + 0.75, cardW - 1.5, cardH - 1.5, 20);
  ctx.stroke();

  // Top flat editorial accent bar (solid pitch green, 6px)
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.clip();
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(cardX, cardY, cardW, 6);
  ctx.restore();

  // 3. Header row (crest + wordmark left, mode/date mono right)
  const headerY = cardY + 62;
  drawPitchCrest(ctx, innerX, headerY - 18, 34);

  ctx.fillStyle = COLORS.ink;
  ctx.font = `500 32px ${FONT_SERIF}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Krillion FC', innerX + 48, headerY);

  ctx.fillStyle = COLORS.inkMuted;
  ctx.font = `500 18px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText(getModeSubtitle(mode), innerRight, headerY);

  drawHairline(ctx, innerX, headerY + 38, innerRight);

  // 4. Hero Depth block
  const heroTop = headerY + 84;
  ctx.fillStyle = COLORS.inkMuted;
  ctx.font = `600 17px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(isSuddenDeath ? 'FULL TIME · KNOCKOUT RUN' : 'FULL TIME · TOTAL DEPTH', innerX, heroTop);

  // Streak tag on top-right of hero block if active daily streak
  if (mode.kind === 'daily' && streak > 0) {
    const tagText = `${streak}D STREAK`;
    ctx.font = `600 16px ${FONT_MONO}`;
    const tagW = ctx.measureText(tagText).width + 28;
    const tagX = innerRight - tagW;
    const tagY = heroTop - 24;
    ctx.fillStyle = COLORS.band;
    drawRoundedRect(ctx, tagX, tagY, tagW, 34, 999);
    ctx.fill();
    ctx.strokeStyle = COLORS.borderStrong;
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, tagX + 0.5, tagY + 0.5, tagW - 1, 33, 999);
    ctx.stroke();

    ctx.fillStyle = COLORS.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tagText, tagX + tagW / 2, tagY + 17);
  }

  // Big serif depth figure
  const depthBaseline = heroTop + 112;
  ctx.fillStyle = COLORS.ink;
  ctx.font = `400 112px ${FONT_SERIF}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const depthStr = `${totalDepth.toLocaleString()} m`;
  ctx.fillText(depthStr, innerX, depthBaseline);

  const depthWidth = ctx.measureText(depthStr).width;
  if (!isSuddenDeath) {
    ctx.fillStyle = COLORS.inkMuted;
    ctx.font = `500 26px ${FONT_MONO}`;
    ctx.fillText(`/ ${MAX_DEPTH_METERS.toLocaleString()} m`, innerX + depthWidth + 20, depthBaseline - 8);
  }

  // Rank & zone line
  const rankY = depthBaseline + 46;
  ctx.fillStyle = COLORS.ink;
  ctx.font = `600 28px ${FONT_SANS}`;
  ctx.fillText(milestone.rank, innerX, rankY);

  const rankW = ctx.measureText(milestone.rank).width;
  ctx.fillStyle = COLORS.inkMuted;
  ctx.font = `500 18px ${FONT_MONO}`;
  ctx.fillText(`·  ${milestone.zone.toUpperCase()}`, innerX + rankW + 16, rankY - 2);

  // 5. Flat 3-column hairline KPI band
  const kpiY = rankY + 34;
  const kpiH = 98;
  ctx.fillStyle = COLORS.band;
  drawRoundedRect(ctx, innerX, kpiY, innerW, kpiH, 12);
  ctx.fill();
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1;
  drawRoundedRect(ctx, innerX + 0.5, kpiY + 0.5, innerW - 1, kpiH - 1, 12);
  ctx.stroke();

  const colW = innerW / 3;
  const thirdStatLabel = isSuddenDeath ? 'SURVIVAL RATE' : 'DEPTH REACHED';
  const thirdStatVal = isSuddenDeath
    ? `${hits} ${hits === 1 ? 'ROUND' : 'ROUNDS'}`
    : `${Math.round(Math.min(1, totalDepth / MAX_DEPTH_METERS) * 100)}%`;

  const kpis: Array<{ label: string; value: string; accent?: string }> = [
    {
      label: isSuddenDeath ? 'ROUNDS SURVIVED' : 'VALID PICKS',
      value: isSuddenDeath ? `${hits}` : `${hits} / ${outcomes.length}`,
    },
    {
      label: 'KRILLIONS HIT',
      value: String(krillions),
      accent: krillions > 0 ? TIERS.krillion.color : undefined,
    },
    {
      label: thirdStatLabel,
      value: thirdStatVal,
    },
  ];

  kpis.forEach((item, idx) => {
    const cx = innerX + idx * colW;
    if (idx > 0) {
      ctx.strokeStyle = COLORS.border;
      ctx.beginPath();
      ctx.moveTo(cx + 0.5, kpiY + 14);
      ctx.lineTo(cx + 0.5, kpiY + kpiH - 14);
      ctx.stroke();
    }
    ctx.fillStyle = item.accent ?? COLORS.ink;
    ctx.font = `600 32px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(item.value, cx + 26, kpiY + 52);

    ctx.fillStyle = COLORS.inkMuted;
    ctx.font = `500 14px ${FONT_MONO}`;
    ctx.fillText(item.label, cx + 26, kpiY + 78);
  });

  // 6. Tier breakdown section
  const listTitleY = kpiY + kpiH + 54;
  ctx.fillStyle = COLORS.inkMuted;
  ctx.font = `600 15px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(isSuddenDeath ? 'KNOCKOUT PROGRESSION' : 'ROUND BREAKDOWN', innerX, listTitleY);

  ctx.textAlign = 'right';
  ctx.fillText('SPOILER-FREE CARD', innerRight, listTitleY);
  drawHairline(ctx, innerX, listTitleY + 16, innerRight);

  const listTop = listTitleY + 34;

  if (!isSuddenDeath || outcomes.length <= 7) {
    // 7 crisp editorial rows with flat color-coded tier bars
    const rowH = 74;
    outcomes.slice(0, 7).forEach((o, idx) => {
      const y = listTop + idx * rowH;
      const midY = y + rowH / 2 - 2;
      const meta = TIERS[o.result.tier];
      const roundDepth = o.result.depthMeters + (o.bonusMeters ?? 0);

      // Round index
      ctx.fillStyle = COLORS.inkMuted;
      ctx.font = `500 18px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1).padStart(2, '0'), innerX, midY);

      // Flat solid tier symbol badge
      const badgeX = innerX + 46;
      const badgeSize = 36;
      ctx.fillStyle = meta.color;
      drawRoundedRect(ctx, badgeX, midY - badgeSize / 2, badgeSize, badgeSize, 8);
      ctx.fill();

      ctx.fillStyle = meta.inkColor;
      ctx.font = `700 18px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText(meta.symbol, badgeX + badgeSize / 2, midY + 1);

      // Tier label
      const labelX = badgeX + badgeSize + 18;
      ctx.fillStyle = o.result.tier === 'miss' ? COLORS.inkMuted : COLORS.ink;
      ctx.font = `500 21px ${FONT_SANS}`;
      ctx.textAlign = 'left';
      ctx.fillText(meta.label, labelX, midY);

      // Flat proportional tier depth bar
      const barX = innerX + 335;
      const barW = innerW - 335 - 128;
      const barH = 14;
      const barY = midY - barH / 2;

      ctx.fillStyle = COLORS.barTrack;
      drawRoundedRect(ctx, barX, barY, barW, barH, 4);
      ctx.fill();

      if (roundDepth > 0) {
        const fillRatio = Math.min(1, roundDepth / 1000);
        const fillW = Math.max(12, Math.round(barW * fillRatio));
        ctx.fillStyle = meta.color;
        drawRoundedRect(ctx, barX, barY, fillW, barH, 4);
        ctx.fill();
      }

      // Right-aligned tabular meters
      ctx.fillStyle = roundDepth > 0 ? meta.color : COLORS.inkMuted;
      ctx.font = `600 20px ${FONT_MONO}`;
      ctx.textAlign = 'right';
      ctx.fillText(roundDepth > 0 ? `+${roundDepth.toLocaleString()}m` : '0m', innerRight, midY);

      if (idx < Math.min(outcomes.length, 7) - 1) {
        drawHairline(ctx, innerX, y + rowH - 2, innerRight);
      }
    });
  } else {
    // Multi-round Sudden Death tile grid (up to 35 tiles in 7 columns)
    const cols = 7;
    const gap = 12;
    const tileW = Math.floor((innerW - gap * (cols - 1)) / cols);
    const tileH = 64;
    const maxTiles = Math.min(outcomes.length, 35);

    for (let i = 0; i < maxTiles; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const tx = innerX + col * (tileW + gap);
      const ty = listTop + row * (tileH + gap);
      const meta = TIERS[outcomes[i].result.tier];

      ctx.fillStyle = meta.color;
      drawRoundedRect(ctx, tx, ty, tileW, tileH, 10);
      ctx.fill();

      ctx.fillStyle = meta.inkColor;
      ctx.font = `700 22px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.symbol, tx + tileW / 2, ty + 26);

      ctx.font = `600 13px ${FONT_MONO}`;
      ctx.fillText(String(i + 1).padStart(2, '0'), tx + tileW / 2, ty + 48);
    }

    // Compact tier count legend underneath
    const rowsUsed = Math.ceil(maxTiles / cols);
    const legendY = Math.min(cardY + cardH - 150, listTop + rowsUsed * (tileH + gap) + 28);
    const counts: Record<TierId, number> = {
      miss: 0,
      'tap-in': 0,
      'too-clever': 0,
      squad: 0,
      'cult-hero': 0,
      'deep-cut': 0,
      krillion: 0,
    };
    for (const o of outcomes) counts[o.result.tier] += 1;

    const activeTiers = TIER_ORDER.filter((t) => counts[t] > 0);
    let cursorX = innerX;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const tid of activeTiers) {
      const meta = TIERS[tid];
      const text = `${meta.shortLabel} x${counts[tid]}`;
      ctx.fillStyle = meta.color;
      ctx.fillRect(cursorX, legendY - 6, 12, 12);
      ctx.fillStyle = COLORS.inkSecondary;
      ctx.font = `500 16px ${FONT_MONO}`;
      ctx.fillText(text, cursorX + 18, legendY);
      cursorX += ctx.measureText(text).width + 38;
      if (cursorX > innerRight - 140) break;
    }
  }

  // 7. Editorial footer colophon
  const footerRuleY = cardY + cardH - 86;
  drawHairline(ctx, innerX, footerRuleY, innerRight);

  ctx.fillStyle = COLORS.inkMuted;
  ctx.font = `500 15px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('KRILLION FC · FOOTBALL OBSCURITY TRIVIA', innerX, footerRuleY + 42);

  ctx.fillStyle = COLORS.inkSecondary;
  ctx.font = `500 18px ${FONT_SERIF}`;
  ctx.textAlign = 'right';
  ctx.fillText('Know the game deeper.', innerRight, footerRuleY + 42);

  return canvas;
}

async function waitForFonts(timeoutMs = 350): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.ready) return;
  await Promise.race([
    document.fonts.ready.catch(() => {}),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}

function triggerDownload(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Renders the Matchday Ticket PNG on an offscreen canvas and triggers a browser download.
 */
export async function downloadMatchdayTicketPng(
  mode: GameMode,
  outcomes: readonly RoundOutcome[],
  streak = 0,
): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  try {
    await waitForFonts();
    const canvas = renderMatchdayTicketCanvas(mode, outcomes, streak);
    const filename = getFileSlug(mode);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/png');
    });

    if (blob) {
      const url = URL.createObjectURL(blob);
      triggerDownload(url, filename);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      return true;
    }

    const dataUrl = canvas.toDataURL('image/png');
    triggerDownload(dataUrl, filename);
    return true;
  } catch {
    return false;
  }
}
