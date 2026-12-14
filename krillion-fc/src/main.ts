import './styles.css';
import { ALL_PROMPTS } from './data/index.ts';
import {
  ANSWER_SECONDS,
  CATEGORIES,
  DEPTH_MILESTONES,
  getDepthMilestone,
  getNextDepthMilestone,
  MAX_DEPTH_METERS,
  PREVIEW_SECONDS,
  TIER_ORDER,
  TIERS,
} from './engine/constants.ts';
import {
  getArchivePacks,
  getDailyPrompts,
  getLocalDateKey,
  getMatchdayNumber,
  getSuddenDeathDeck,
  getSuddenDeathSeconds,
} from './engine/daily.ts';
import { evaluateAnswer, normalizeText } from './engine/matcher.ts';
import { buildDailyRecordShareText, buildShareText, copyToClipboard } from './engine/share.ts';
import { downloadMatchdayTicketPng } from './engine/ticketPng.ts';
import { getActiveStreak, loadStats, recordGameResult, recordRecentPrompts } from './storage.ts';
import { sound } from './audio.ts';
import { PitchScene, type MatchTension } from './pitchScene.ts';
import type {
  FootballPrompt,
  GameMode,
  PlayerStats,
  RoundOutcome,
  TierId,
  ValidTierId,
} from './types.ts';

type ModalKind = 'help' | 'archive' | 'career';
type CopyState = 'idle' | 'copied' | 'error';
type PngState = 'idle' | 'saving' | 'saved' | 'error';

type ScreenState =
  | { kind: 'home' }
  | {
      kind: 'playing';
      mode: GameMode;
      prompts: FootballPrompt[];
      roundIndex: number;
      roundSeconds: number;
      phase: 'preview' | 'answering' | 'reveal';
      previewRemainingMs: number;
      answerRemainingMs: number;
      outcomes: RoundOutcome[];
      currentOutcome: RoundOutcome | null;
      untimed: boolean;
      isDailyReplay: boolean;
      wrongGuesses: string[];
      lastFeedback: { kind: 'wrong' | 'near'; message: string } | null;
      formStreak: number;
      yellowCards: number;
      eliminatedReason: 'offside' | 'double-yellow' | null;
      rankUpTo: string | null;
      revealEnteredAt: number;
    }
  | {
      kind: 'summary';
      mode: GameMode;
      outcomes: RoundOutcome[];
      isUntimed: boolean;
      isDailyReplay: boolean;
      isOfficial: boolean;
      isNewPb: boolean;
      survivedRounds?: number;
      eliminatedReason: 'offside' | 'double-yellow' | null;
      copyState: CopyState;
      pngState: PngState;
    };

const VALID_TIERS: ValidTierId[] = [
  'tap-in',
  'too-clever',
  'squad',
  'cult-hero',
  'deep-cut',
  'krillion',
];

const DEEP_TIERS = new Set<TierId>(['cult-hero', 'deep-cut', 'krillion']);
const REVEAL_ADVANCE_GUARD_MS = 450;

const ICON_CREST = `<svg class="brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2"/><line x1="12" y1="4.5" x2="12" y2="19.5"/><circle cx="12" cy="12" r="3"/></svg>`;
const ICON_ARROW = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8h9"/><path d="M8.75 4.25L12.5 8l-3.75 3.75"/></svg>`;
const ICON_CLOSE = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>`;
const ICON_CHECK = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5"/></svg>`;
const ICON_REPLAY = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a5 5 0 1 1 1.46 3.54"/><path d="M3 4.5V8h3.5"/></svg>`;
const ICON_DOWNLOAD = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.5"/><path d="M5 7.5L8 10.5l3-3"/><path d="M2.5 12.5h11"/></svg>`;

let state: ScreenState = { kind: 'home' };
let stats: PlayerStats = loadStats();
let activeModal: ModalKind | null = null;
let timerPausedByModal = false;
let relaxedClock = false;
let timerHandle: number | null = null;
let lastTickMs = 0;
let lastWholeSec = -1;
let currentTension: MatchTension = 'idle';

const app = document.getElementById('app')!;
const modalRoot = document.getElementById('modal-root')!;
const pitchCanvas = document.getElementById('pitch-canvas') as HTMLCanvasElement;
const pitchScene = new PitchScene(pitchCanvas);

function unlockAudioOnce(): void {
  sound.unlock();
}

window.addEventListener('pointerdown', unlockAudioOnce, { passive: true, once: true });
window.addEventListener('keydown', unlockAudioOnce, { passive: true, once: true });

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setTension(next: MatchTension): void {
  if (currentTension === next) return;
  currentTension = next;
  pitchScene.setMatchTension(next);
}

function stopTimer(): void {
  if (timerHandle !== null) {
    window.clearInterval(timerHandle);
    timerHandle = null;
  }
}

function getOutcomeDepth(o: RoundOutcome): number {
  return o.result.depthMeters + (o.bonusMeters ?? 0);
}

function getCurrentDepth(): number {
  if (state.kind === 'playing') {
    return state.outcomes.reduce((acc, o) => acc + getOutcomeDepth(o), 0);
  }
  if (state.kind === 'summary') {
    return state.outcomes.reduce((acc, o) => acc + getOutcomeDepth(o), 0);
  }
  return 0;
}

function formatDateReadable(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function startMatch(mode: GameMode, prompts: FootballPrompt[]): void {
  stopTimer();
  sound.stopReveal();
  const untimed = mode.kind !== 'daily' && mode.kind !== 'sudden-death' && relaxedClock;
  const roundSeconds = mode.kind === 'sudden-death' ? getSuddenDeathSeconds(0) : ANSWER_SECONDS;
  const isDailyReplay = mode.kind === 'daily' && Boolean(stats.dailyHistory[mode.dateKey]);

  state = {
    kind: 'playing',
    mode,
    prompts,
    roundIndex: 0,
    roundSeconds,
    phase: untimed ? 'answering' : 'preview',
    previewRemainingMs: PREVIEW_SECONDS * 1000,
    answerRemainingMs: roundSeconds * 1000,
    outcomes: [],
    currentOutcome: null,
    untimed,
    isDailyReplay,
    wrongGuesses: [],
    lastFeedback: null,
    formStreak: 0,
    yellowCards: 0,
    eliminatedReason: null,
    rankUpTo: null,
    revealEnteredAt: 0,
  };

  pitchScene.setIdle();

  if (untimed) {
    enterAnsweringPhase();
  } else {
    setTension('preview');
    render();
    startPreviewTimer(true);
  }
}

function startDaily(): void {
  const dateKey = getLocalDateKey();
  const matchdayNumber = getMatchdayNumber(dateKey);
  const prompts = getDailyPrompts(ALL_PROMPTS, dateKey);
  startMatch({ kind: 'daily', dateKey, matchdayNumber }, prompts);
}

function startSuddenDeath(): void {
  const seed = Math.floor(Math.random() * 1_000_000_000) ^ Date.now();
  const prompts = getSuddenDeathDeck(ALL_PROMPTS, seed, stats.recentPromptIds);
  startMatch({ kind: 'sudden-death', seed }, prompts);
}

function startArchive(packIndex: number): void {
  const packs = getArchivePacks(ALL_PROMPTS);
  const pack = packs[packIndex];
  if (!pack) return;
  closeModal();
  startMatch({ kind: 'archive', packIndex, label: pack.title }, pack.prompts);
}

function startPreviewTimer(playInitialBeep: boolean): void {
  stopTimer();
  if (state.kind !== 'playing' || state.phase !== 'preview') return;

  setTension('preview');
  lastTickMs = performance.now();
  lastWholeSec = Math.ceil(state.previewRemainingMs / 1000);
  if (playInitialBeep) {
    sound.playCountdownBeep(false);
  }

  timerHandle = window.setInterval(() => {
    if (state.kind !== 'playing' || state.phase !== 'preview') {
      stopTimer();
      return;
    }
    const now = performance.now();
    const dt = now - lastTickMs;
    lastTickMs = now;
    state.previewRemainingMs = Math.max(0, state.previewRemainingMs - dt);

    const whole = Math.ceil(state.previewRemainingMs / 1000);
    if (whole !== lastWholeSec && whole > 0) {
      lastWholeSec = whole;
      sound.playCountdownBeep(false);
    }

    const numEl = document.getElementById('preview-num');
    if (numEl) numEl.textContent = String(Math.max(1, whole));

    if (state.previewRemainingMs <= 0) {
      enterAnsweringPhase();
    }
  }, 45);
}

function startAnsweringTimer(): void {
  stopTimer();
  if (state.kind !== 'playing' || state.phase !== 'answering') return;

  if (state.untimed) {
    setTension('answering');
    return;
  }

  const initialSecs = state.answerRemainingMs / 1000;
  setTension(initialSecs <= 5 ? 'urgent' : 'answering');
  lastTickMs = performance.now();
  lastWholeSec = Math.ceil(initialSecs);

  timerHandle = window.setInterval(() => {
    if (state.kind !== 'playing' || state.phase !== 'answering') {
      stopTimer();
      return;
    }
    const now = performance.now();
    const dt = now - lastTickMs;
    lastTickMs = now;
    state.answerRemainingMs = Math.max(0, state.answerRemainingMs - dt);

    const secs = state.answerRemainingMs / 1000;
    const whole = Math.ceil(secs);
    if (whole !== lastWholeSec && whole > 0 && whole <= 5) {
      lastWholeSec = whole;
      sound.playUrgentTick();
    }

    if (secs <= 5) {
      setTension('urgent');
    }

    updateClockDom(secs, state.roundSeconds);

    if (state.answerRemainingMs <= 0) {
      const liveText = (document.getElementById('answer-input') as HTMLInputElement | null)?.value ?? '';
      finishRoundOnBuzzer(liveText);
    }
  }, 45);
}

function enterAnsweringPhase(initialChar = ''): void {
  stopTimer();
  if (state.kind !== 'playing') return;
  state.phase = 'answering';
  state.answerRemainingMs = state.roundSeconds * 1000;
  state.wrongGuesses = [];
  state.lastFeedback = null;
  pitchScene.setIdle();
  setTension('answering');
  sound.playCountdownBeep(true);
  render();

  const input = document.getElementById('answer-input') as HTMLInputElement | null;
  if (input) {
    if (initialChar) {
      input.value = initialChar;
    }
    input.focus();
    if (initialChar) {
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  startAnsweringTimer();
}

function updateClockDom(secs: number, totalSecs: number): void {
  const clockEl = document.getElementById('clock-badge');
  const barEl = document.getElementById('clock-bar-fill');
  if (clockEl) {
    clockEl.textContent = `${secs.toFixed(1)}s`;
    clockEl.classList.toggle('urgent', secs <= 5);
    clockEl.classList.toggle('warn', secs > 5 && secs <= 10);
  }
  if (barEl) {
    const pct = Math.max(0, Math.min(100, (secs / Math.max(1, totalSecs)) * 100));
    barEl.style.width = `${pct.toFixed(2)}%`;
    barEl.classList.toggle('urgent', secs <= 5);
    barEl.classList.toggle('warn', secs > 5 && secs <= 10);
  }
}

function handleGuessAttempt(rawInput: string): void {
  if (state.kind !== 'playing' || state.phase !== 'answering') return;

  const trimmed = rawInput.trim();
  const inputEl = document.getElementById('answer-input') as HTMLInputElement | null;
  const boxEl = document.getElementById('answer-box');

  if (!trimmed) {
    triggerInputNudge(boxEl, inputEl);
    return;
  }

  const prompt = state.prompts[state.roundIndex];
  const result = evaluateAnswer(prompt, trimmed);

  if (result.matched) {
    lockRoundOutcome(result, false, false);
    return;
  }

  if (result.nearMiss) {
    sound.playNearMissHint();
    state.lastFeedback = {
      kind: 'near',
      message: `Close on "${trimmed}" — check your spelling.`,
    };
    updateRetryUiInPlace(boxEl, inputEl, false);
    return;
  }

  sound.playWrongBuzz();
  pitchScene.playWrongShot();

  const normGuess = normalizeText(trimmed);
  const alreadyTried = state.wrongGuesses.some((g) => normalizeText(g) === normGuess);
  if (!alreadyTried) {
    state.wrongGuesses.push(trimmed);
  }

  state.lastFeedback = alreadyTried
    ? { kind: 'wrong', message: `Already tried "${trimmed}" — try another answer.` }
    : { kind: 'wrong', message: `Offside — "${trimmed}" isn't on the list. Keep typing.` };

  updateRetryUiInPlace(boxEl, inputEl, true);
}

function triggerInputNudge(boxEl: HTMLElement | null, inputEl: HTMLInputElement | null): void {
  if (boxEl) {
    boxEl.classList.remove('shake');
    void boxEl.offsetWidth;
    boxEl.classList.add('shake');
  }
  inputEl?.focus();
}

function updateRetryUiInPlace(
  boxEl: HTMLElement | null,
  inputEl: HTMLInputElement | null,
  clearBox: boolean,
): void {
  if (state.kind !== 'playing') return;

  if (inputEl) {
    if (clearBox) {
      inputEl.value = '';
    } else if (window.matchMedia?.('(pointer: fine)').matches) {
      inputEl.select();
    }
  }
  triggerInputNudge(boxEl, inputEl);

  const msgEl = document.getElementById('feedback-msg');
  if (msgEl && state.lastFeedback) {
    msgEl.className = `feedback-msg ${state.lastFeedback.kind}`;
    msgEl.textContent = state.lastFeedback.message;
  }

  const listEl = document.getElementById('tried-list');
  if (listEl) {
    listEl.innerHTML = state.wrongGuesses
      .slice(-8)
      .map((g) => `<span class="tried-item">${escapeHtml(g)}</span>`)
      .join('');
  }
}

function finishRoundOnBuzzer(liveText: string): void {
  if (state.kind !== 'playing' || state.phase !== 'answering') return;
  const prompt = state.prompts[state.roundIndex];
  const result = evaluateAnswer(prompt, liveText);
  if (result.matched) {
    lockRoundOutcome(result, false, true);
  } else {
    lockRoundOutcome(result, true, true);
  }
}

function giveUpRound(): void {
  if (state.kind !== 'playing' || state.phase !== 'answering') return;
  const prompt = state.prompts[state.roundIndex];
  lockRoundOutcome(evaluateAnswer(prompt, ''), false, false);
}

function lockRoundOutcome(
  result: ReturnType<typeof evaluateAnswer>,
  timedOut: boolean,
  fromBuzzer: boolean,
): void {
  if (state.kind !== 'playing') return;
  stopTimer();

  const prompt = state.prompts[state.roundIndex];
  const prevRank = getDepthMilestone(getCurrentDepth()).rank;
  const attempts = state.wrongGuesses.length + (result.matched ? 1 : 0);
  const timeRemainingSec = state.untimed
    ? state.roundSeconds
    : Number((state.answerRemainingMs / 1000).toFixed(1));

  const isDeep = DEEP_TIERS.has(result.tier);
  if (isDeep) {
    state.formStreak += 1;
  } else {
    state.formStreak = 0;
  }

  let bonusMeters = 0;
  const tags: string[] = [];

  if (result.matched) {
    if (isDeep && attempts === 1) {
      bonusMeters += 50;
      tags.push('First-Touch +50m');
    }
    if (isDeep && state.formStreak >= 2) {
      bonusMeters += 50;
      tags.push(`Form x${state.formStreak} +50m`);
    }
    if (!state.untimed && (fromBuzzer || timeRemainingSec <= 2.0)) {
      tags.push('Stoppage Time');
    }
  }

  if (state.mode.kind === 'sudden-death') {
    if (result.tier === 'miss') {
      state.eliminatedReason = 'offside';
      tags.push('Red Card');
    } else if (result.tier === 'too-clever') {
      state.yellowCards += 1;
      if (state.yellowCards >= 2) {
        state.eliminatedReason = 'double-yellow';
        tags.push('2nd Yellow — Red Card');
      } else {
        tags.push('Yellow Card 1/2');
      }
    }
  }

  const outcome: RoundOutcome = {
    prompt,
    result,
    timeRemainingSec,
    timedOut: timedOut && !result.matched,
    attempts,
    wrongGuesses: [...state.wrongGuesses],
    bonusMeters: bonusMeters > 0 ? bonusMeters : undefined,
    tags: tags.length > 0 ? tags : undefined,
  };

  state.outcomes.push(outcome);
  state.currentOutcome = outcome;

  const newRank = getDepthMilestone(getCurrentDepth()).rank;
  state.rankUpTo = newRank !== prevRank ? newRank : null;

  state.phase = 'reveal';
  state.revealEnteredAt = performance.now();

  setTension('idle');
  pitchScene.playTierShot(result.tier);
  sound.playTierReveal(result.tier);
  render();
}

function replayCurrentShot(): void {
  if (state.kind !== 'playing' || state.phase !== 'reveal' || !state.currentOutcome) return;
  pitchScene.replayLastShot();
  sound.playTierReveal(state.currentOutcome.result.tier);
}

function advanceRound(): void {
  if (state.kind !== 'playing' || state.phase !== 'reveal') return;
  sound.stopReveal();

  const isFinished =
    state.eliminatedReason !== null || state.roundIndex + 1 >= state.prompts.length;

  if (isFinished) {
    const outcomes = state.outcomes;
    const mode = state.mode;
    const isUntimed = state.untimed;
    const isDailyReplay = state.isDailyReplay;
    const isOfficial = !isUntimed && !isDailyReplay;
    const totalPoints = outcomes.reduce((acc, o) => acc + o.result.points, 0);
    const totalDepth = outcomes.reduce((acc, o) => acc + getOutcomeDepth(o), 0);
    const tiers = outcomes.map((o) => o.result.tier);
    const survivedRounds =
      mode.kind === 'sudden-death'
        ? state.eliminatedReason
          ? Math.max(0, outcomes.length - 1)
          : outcomes.length
        : undefined;

    const prevBest = mode.kind === 'sudden-death' ? stats.bestSurvivalDepth : stats.bestDepth;
    const isNewPb = isOfficial && totalDepth > prevBest && totalDepth > 0;

    stats = recordGameResult(stats, {
      mode,
      daily: mode.kind === 'daily' ? { dateKey: mode.dateKey, matchdayNumber: mode.matchdayNumber } : undefined,
      totalPoints,
      totalDepth,
      tiers,
      isOfficial,
      survivedRounds,
    });
    stats = recordRecentPrompts(
      stats,
      outcomes.map((o) => o.prompt.id),
    );

    state = {
      kind: 'summary',
      mode,
      outcomes,
      isUntimed,
      isDailyReplay,
      isOfficial,
      isNewPb,
      survivedRounds,
      eliminatedReason: state.eliminatedReason,
      copyState: 'idle',
      pngState: 'idle',
    };
    pitchScene.setIdle();
    setTension('idle');
    sound.playFullTimeWhistle();
    render();
    return;
  }

  state.roundIndex += 1;
  state.roundSeconds =
    state.mode.kind === 'sudden-death' ? getSuddenDeathSeconds(state.roundIndex) : ANSWER_SECONDS;
  state.currentOutcome = null;
  state.wrongGuesses = [];
  state.lastFeedback = null;
  state.rankUpTo = null;
  state.previewRemainingMs = PREVIEW_SECONDS * 1000;
  state.answerRemainingMs = state.roundSeconds * 1000;

  pitchScene.setIdle();

  if (state.untimed) {
    enterAnsweringPhase();
  } else {
    state.phase = 'preview';
    setTension('preview');
    render();
    startPreviewTimer(true);
  }
}

function goHome(): void {
  stopTimer();
  sound.stopReveal();
  closeModal();
  state = { kind: 'home' };
  pitchScene.setIdle();
  setTension('idle');
  render();
}

function toggleMuteInPlace(): void {
  const muted = sound.toggleMute();
  const muteBtn = document.getElementById('mute-btn');
  if (muteBtn) {
    muteBtn.textContent = `Sound: ${muted ? 'Off' : 'On'}`;
  }
}

function openModal(kind: ModalKind): void {
  const wasOpen = activeModal !== null;
  activeModal = kind;
  if (!wasOpen && state.kind === 'playing' && (state.phase === 'preview' || state.phase === 'answering')) {
    stopTimer();
    timerPausedByModal = true;
  } else if (!wasOpen) {
    timerPausedByModal = false;
  }
  renderModalDom();
  const closeBtn = modalRoot.querySelector<HTMLButtonElement>('[data-action="close-modal"]');
  closeBtn?.focus();
}

function closeModal(): void {
  if (activeModal === null) return;
  activeModal = null;
  renderModalDom();

  if (timerPausedByModal && state.kind === 'playing') {
    timerPausedByModal = false;
    if (state.phase === 'preview') {
      startPreviewTimer(false);
    } else if (state.phase === 'answering') {
      startAnsweringTimer();
      (document.getElementById('answer-input') as HTMLInputElement | null)?.focus();
    }
  }
}

/* ---------- Renderers ---------- */

function renderNav(): string {
  const muted = sound.isMuted();
  return `
    <header class="nav">
      <button class="brand" data-action="home" aria-label="Top Bins Home">
        ${ICON_CREST}
        <span class="brand-name">Top Bins</span>
      </button>
      <nav class="nav-links" aria-label="Primary">
        ${state.kind !== 'home' ? `<button class="nav-link" data-action="home">Home</button>` : ''}
        <button class="nav-link" data-action="open-archive">Archive</button>
        <button class="nav-link" data-action="open-career">Career</button>
        <button class="nav-link" data-action="open-help">Rules</button>
        <button class="nav-link" id="mute-btn" data-action="toggle-mute">Sound: ${muted ? 'Off' : 'On'}</button>
      </nav>
    </header>
  `;
}

function renderCareerLedger(todayDateKey: string): string {
  const activeStreak = getActiveStreak(stats, todayDateKey);
  const avgDepth = stats.gamesPlayed > 0 ? Math.round(stats.totalDepthSum / stats.gamesPlayed) : 0;
  const maxTierCount = Math.max(1, ...TIER_ORDER.map((t) => stats.tierCounts[t] ?? 0));

  const recentDailies = Object.values(stats.dailyHistory)
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
    .slice(0, 7);

  return `
    <div class="career-ledger">
      <div class="career-metrics">
        <div class="metric-cell">
          <div class="metric-val">${stats.gamesPlayed}</div>
          <div class="metric-label">Official matches</div>
        </div>
        <div class="metric-cell">
          <div class="metric-val">${activeStreak}d<span class="metric-val-sub">/ ${stats.bestStreak}d best</span></div>
          <div class="metric-label">Daily streak</div>
        </div>
        <div class="metric-cell">
          <div class="metric-val">${avgDepth.toLocaleString()}m</div>
          <div class="metric-label">Average depth</div>
        </div>
        <div class="metric-cell">
          <div class="metric-val">${stats.bestDepth.toLocaleString()}m</div>
          <div class="metric-label">Best depth</div>
        </div>
        <div class="metric-cell">
          <div class="metric-val">${stats.krillionHits}</div>
          <div class="metric-label">Krillions hit</div>
        </div>
        <div class="metric-cell">
          <div class="metric-val">${stats.tooCleverHits}</div>
          <div class="metric-label">Too Clever traps</div>
        </div>
      </div>

      <div class="career-section">
        <div class="career-section-head">
          <span class="career-section-title">Sudden Death Record</span>
          <span class="career-survival-line">
            ${
              stats.bestSurvivalRounds > 0
                ? `<strong>${stats.bestSurvivalRounds} ${stats.bestSurvivalRounds === 1 ? 'round' : 'rounds'}</strong> · ${stats.bestSurvivalDepth.toLocaleString()}m`
                : 'No knockout run yet'
            }
          </span>
        </div>
      </div>

      <div class="career-section">
        <div class="career-section-head">
          <span class="career-section-title">Tier Distribution</span>
        </div>
        <div class="tier-dist-list">
          ${TIER_ORDER.map((tid) => {
            const tm = TIERS[tid];
            const count = stats.tierCounts[tid] ?? 0;
            const pct = count > 0 ? Math.max(4, Math.round((count / maxTierCount) * 100)) : 0;
            return `
              <div class="tier-dist-row">
                <span class="tier-dist-name">${escapeHtml(tm.label)}</span>
                <div class="tier-dist-track">
                  <div class="tier-dist-fill" style="width:${pct}%;--tier-color:${tm.color}"></div>
                </div>
                <span class="tier-dist-count">${count}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="career-section">
        <div class="career-section-head">
          <span class="career-section-title">Recent Matchdays</span>
        </div>
        ${
          recentDailies.length > 0
            ? `
              <div class="recent-daily-list">
                ${recentDailies
                  .map((rec) => {
                    const rank = getDepthMilestone(rec.totalDepth).rank;
                    return `
                      <div class="recent-daily-row">
                        <div class="recent-daily-left">
                          <span class="recent-daily-title">Matchday #${rec.matchdayNumber} · ${formatDateReadable(rec.dateKey)}</span>
                          <span class="recent-daily-sub">${rec.totalDepth.toLocaleString()}m · ${escapeHtml(rank)}</span>
                        </div>
                        <div class="recent-daily-right">
                          <div class="micro-strip" aria-hidden="true">
                            ${rec.tiers
                              .map((tid) => `<span class="micro-pip" style="--tier-color:${TIERS[tid].color}"></span>`)
                              .join('')}
                          </div>
                          <button class="btn-mini" data-action="copy-daily-record" data-date="${escapeHtml(rec.dateKey)}">Copy</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
            : `<p class="career-empty">Complete today's Daily Matchday to log your first official card.</p>`
        }
      </div>
    </div>
  `;
}

function renderHome(): string {
  const dateKey = getLocalDateKey();
  const matchdayNum = getMatchdayNumber(dateKey);
  const dailyDone = stats.dailyHistory[dateKey];

  return `
    <main class="home home-clean">
      <section class="hero">
        <div class="hero-kicker">Matchday ${matchdayNum} · ${formatDateReadable(dateKey)}</div>
        <h1 class="hero-title">Know the game deeper.</h1>
        <p class="hero-sub">
          Seven football prompts. Twenty-five seconds each. Obvious tap-ins barely count — rare valid picks unleash worldies.
        </p>
        <div class="hero-actions">
          <button class="btn-primary" data-action="start-daily">
            <span>${dailyDone ? 'Replay Daily Matchday' : 'Play Daily Matchday'}</span>
            ${ICON_ARROW}
          </button>
          <button class="btn-knockout" data-action="start-sudden-death">Sudden Death</button>
        </div>
        ${
          dailyDone
            ? `
              <button
                class="daily-status"
                data-action="copy-daily-record"
                data-date="${escapeHtml(dateKey)}"
                title="Copy today's official matchday card"
              >
                <span>Today</span>
                <strong>${dailyDone.totalDepth.toLocaleString()}m</strong>
                <span>${escapeHtml(getDepthMilestone(dailyDone.totalDepth).rank)}</span>
                <span class="daily-status-action" data-copy-label>Copy card</span>
              </button>
            `
            : ''
        }

        <div class="rarity-ladder" aria-label="Scoring ladder from Tap-In to One in a Krillion">
          ${VALID_TIERS.map((tid) => {
            const tm = TIERS[tid];
            return `
              <div class="ladder-step" style="--step-color:${tm.color}">
                <div class="ladder-name">${escapeHtml(tm.shortLabel)}</div>
                <div class="ladder-m">+${tm.depthMeters}m</div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    </main>
  `;
}

function renderScoreDiagram(s: Extract<ScreenState, { kind: 'playing' }>): string {
  const depthMeters = getCurrentDepth();
  const milestone = getDepthMilestone(depthMeters);
  const nextMilestone = getNextDepthMilestone(depthMeters);
  const isSuddenDeath = s.mode.kind === 'sudden-death';
  const scaleMax = isSuddenDeath
    ? Math.max(3500, Math.ceil((depthMeters + 1000) / 1000) * 1000)
    : MAX_DEPTH_METERS;

  const lastOut = s.phase === 'reveal' ? s.currentOutcome : null;
  const lastDelta = lastOut ? getOutcomeDepth(lastOut) : 0;
  const lastTier = lastOut ? TIERS[lastOut.result.tier] : null;

  const segmentsHtml = s.outcomes
    .map((o, idx) => {
      const d = getOutcomeDepth(o);
      if (d <= 0) return '';
      const pct = Math.min(100, (d / scaleMax) * 100);
      const tm = TIERS[o.result.tier];
      const isNewest = s.phase === 'reveal' && idx === s.outcomes.length - 1;
      return `<span class="sd-seg ${isNewest ? 'newest' : ''}" style="width:${pct.toFixed(3)}%;--seg-color:${tm.color}" title="Round ${idx + 1}: ${escapeHtml(tm.label)} (+${d.toLocaleString()}m)"></span>`;
    })
    .join('');

  const ticks = isSuddenDeath
    ? [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
        depth: Math.round(scaleMax * frac),
        pct: frac * 100,
        label: frac === 0 ? '0' : `${(Math.round(scaleMax * frac) / 1000).toFixed(1).replace(/\.0$/, '')}k`,
      }))
    : [
        ...DEPTH_MILESTONES.filter((m) => m.depth > 0).map((m) => ({
          depth: m.depth,
          pct: (m.depth / scaleMax) * 100,
          label: `${(m.depth / 1000).toFixed(1).replace(/\.0$/, '')}k`,
        })),
        { depth: scaleMax, pct: 100, label: '7k' },
      ];

  const nextText = nextMilestone
    ? `${(nextMilestone.depth - depthMeters).toLocaleString()}m to ${nextMilestone.rank}`
    : 'Max rank reached';

  return `
    <section class="score-diagram" aria-label="Total score diagram: ${depthMeters.toLocaleString()} meters">
      <div class="score-diagram-top">
        <div class="score-readout">
          <span class="score-label">Total Score</span>
          <strong class="score-total">${depthMeters.toLocaleString()}m</strong>
          ${!isSuddenDeath ? `<span class="score-cap">/ ${MAX_DEPTH_METERS.toLocaleString()}m</span>` : ''}
          ${
            lastOut && lastTier
              ? `<span class="score-delta-pill" style="--tier-color:${lastTier.color};--tier-ink:${lastTier.inkColor}">${lastDelta > 0 ? `+${lastDelta.toLocaleString()}m` : '0m'}</span>`
              : ''
          }
        </div>
        <div class="score-rank-meta">
          ${s.formStreak >= 2 ? `<span class="streak-chip">Form x${s.formStreak}</span>` : ''}
          <span class="score-rank-name">${escapeHtml(milestone.rank)}</span>
          <span class="score-next-name">${escapeHtml(nextText)}</span>
        </div>
      </div>

      <div class="score-track-wrap">
        <div class="score-track">
          <div class="score-segs">${segmentsHtml}</div>
          ${ticks
            .filter((t) => t.pct > 0 && t.pct < 100)
            .map(
              (t) =>
                `<span class="score-tick-mark ${depthMeters >= t.depth ? 'reached' : ''}" style="left:${t.pct.toFixed(2)}%"></span>`,
            )
            .join('')}
        </div>
        <div class="score-ruler" aria-hidden="true">
          <span class="score-ruler-lbl reached" style="left:0%">0</span>
          ${ticks
            .map(
              (t) =>
                `<span class="score-ruler-lbl ${depthMeters >= t.depth ? 'reached' : ''} ${t.pct === 100 ? 'end' : ''}" style="left:${t.pct.toFixed(2)}%">${t.label}</span>`,
            )
            .join('')}
        </div>
      </div>
    </section>
  `;
}

function renderPlaying(s: Extract<ScreenState, { kind: 'playing' }>): string {
  const prompt = s.prompts[s.roundIndex];
  const cat = CATEGORIES[prompt.category];
  const depthMeters = getCurrentDepth();
  const nextMilestone = getNextDepthMilestone(depthMeters);
  const secs = s.answerRemainingMs / 1000;
  const isSuddenDeath = s.mode.kind === 'sudden-death';
  const isReveal = s.phase === 'reveal';

  const leftHud = isSuddenDeath
    ? `
      <div class="sd-hud">
        <span class="sd-round-pill">Round ${String(s.roundIndex + 1).padStart(2, '0')}</span>
        <span class="sd-card-pill ${s.eliminatedReason ? 'red' : s.yellowCards === 1 ? 'warn' : ''}">
          ${s.eliminatedReason ? 'RED CARD' : `${s.yellowCards}/2 YC`}
        </span>
      </div>
    `
    : `
      <div class="stepper" aria-label="Round progress">
        ${s.prompts
          .map((_, idx) => {
            const done = s.outcomes[idx];
            const isActive = idx === s.roundIndex && !done;
            const num = String(idx + 1).padStart(2, '0');
            const tm = done ? TIERS[done.result.tier] : null;
            const style = tm ? `style="--step-bg:${tm.color};--step-ink:${tm.inkColor}"` : '';
            const cls = done ? 'done' : isActive ? 'active' : '';
            return `<span class="step-block ${cls}" ${style}>${num}</span>`;
          })
          .join('')}
      </div>
    `;

  const nextMilestoneText = nextMilestone
    ? `${(nextMilestone.depth - depthMeters).toLocaleString()}m to ${nextMilestone.rank}`
    : 'Max rank reached';

  let phaseHtml = '';
  if (s.phase === 'preview') {
    const pSecs = Math.max(1, Math.ceil(s.previewRemainingMs / 1000));
    phaseHtml = `
      <div class="preview-panel">
        <div class="preview-bar"></div>
        <div class="preview-body">
          <div class="preview-left">
            <span class="preview-label">Kickoff in</span>
            <span class="preview-sec" id="preview-num">${pSecs}</span>
            <span class="preview-sub">Start typing to jump straight in</span>
          </div>
          <button class="btn-secondary" data-action="skip-preview">Start now</button>
        </div>
      </div>
    `;
  } else if (s.phase === 'answering') {
    const pct = s.untimed ? 100 : Math.max(0, Math.min(100, (secs / Math.max(1, s.roundSeconds)) * 100));
    const urgencyClass = !s.untimed && secs <= 5 ? 'urgent' : !s.untimed && secs <= 10 ? 'warn' : '';

    phaseHtml = `
      <form id="answer-form" autocomplete="off">
        <div class="answer-box" id="answer-box">
          <div class="clock-bar-track">
            <div
              id="clock-bar-fill"
              class="clock-bar-fill ${urgencyClass}"
              style="width:${pct.toFixed(2)}%"
            ></div>
          </div>
          <div class="input-row">
            <input
              id="answer-input"
              class="guess-input"
              type="text"
              placeholder="Type the rarest valid answer you know..."
              autocomplete="off"
              autocorrect="off"
              autocapitalize="off"
              spellcheck="false"
              enterkeyhint="send"
            />
            <div class="clock-cluster">
              <span id="clock-badge" class="clock-badge ${s.untimed ? 'untimed' : urgencyClass}">
                ${s.untimed ? 'UNTIMED' : `${secs.toFixed(1)}s`}
              </span>
            </div>
            <button type="submit" class="btn-primary">Submit</button>
          </div>
        </div>
      </form>

      <div class="input-footer">
        <span class="feedback-msg ${s.lastFeedback ? s.lastFeedback.kind : ''}" id="feedback-msg">
          ${
            s.lastFeedback
              ? escapeHtml(s.lastFeedback.message)
              : s.untimed
                ? 'Untimed practice — wrong guesses stay open. Typos auto-correct.'
                : 'Wrong guesses keep the clock running with no penalty. Typos auto-correct.'
          }
        </span>
        <div class="input-footer-right">
          <span class="key-hint">Enter submit · Esc clear</span>
          <button type="button" class="btn-text" data-action="give-up">Skip round</button>
        </div>
      </div>
      <div class="tried-list" id="tried-list">
        ${s.wrongGuesses
          .slice(-8)
          .map((g) => `<span class="tried-item">${escapeHtml(g)}</span>`)
          .join('')}
      </div>
    `;
  } else if (s.phase === 'reveal' && s.currentOutcome) {
    const out = s.currentOutcome;
    const meta = TIERS[out.result.tier];
    const totalRoundDepth = getOutcomeDepth(out);
    const isLast = s.eliminatedReason !== null || s.roundIndex + 1 >= s.prompts.length;
    const landedIdx = VALID_TIERS.indexOf(out.result.tier as ValidTierId);

    phaseHtml = `
      <div class="reveal-card" style="--tier-color:${meta.color};--tier-ink:${meta.inkColor}">
        <div class="reveal-banner">
          <div class="reveal-banner-left">
            <span class="tier-label">${escapeHtml(meta.label)}</span>
            ${(out.tags ?? [])
              .map((tag) => `<span class="banner-tag">${escapeHtml(tag)}</span>`)
              .join('')}
          </div>
          <span class="reveal-delta">${totalRoundDepth > 0 ? `+${totalRoundDepth.toLocaleString()} m` : '0 m'}</span>
        </div>

        <div class="reveal-body">
          <div class="reveal-main-row">
            <div class="reveal-copy">
              <h2 class="reveal-answer">
                ${
                  out.result.matched && out.result.entry
                    ? escapeHtml(out.result.entry.display)
                    : out.timedOut
                      ? 'Time expired'
                      : 'Round skipped'
                }
              </h2>
              ${
                out.result.autocorrected && out.result.entry
                  ? `<div class="autocorrect-note">Autocorrected from "${escapeHtml(out.result.submitted)}"</div>`
                  : ''
              }
              <p class="reveal-verdict">${escapeHtml(meta.verdict)}</p>
              ${out.result.entry?.fact ? `<p class="reveal-fact">${escapeHtml(out.result.entry.fact)}</p>` : ''}
            </div>

            <div class="reveal-actions-col">
              <button class="btn-primary" data-action="next-round">
                <span>${isLast ? 'Match report' : 'Next prompt'}</span>
                ${ICON_ARROW}
              </button>
              <button class="btn-icon" data-action="replay-shot" title="Replay goal animation (R)">
                ${ICON_REPLAY}
                <span>Replay shot</span>
              </button>
            </div>
          </div>

          <div class="tier-scale" aria-label="Rarity scale">
            ${VALID_TIERS.map((tid, idx) => {
              const tm = TIERS[tid];
              const isActive = landedIdx === idx;
              const isPassed = landedIdx > idx;
              return `
                <div class="scale-step ${isActive ? 'active' : isPassed ? 'passed' : ''}" style="--step-color:${tm.color}">
                  <div class="scale-bar"></div>
                  <div class="scale-step-name">${escapeHtml(tm.shortLabel)}</div>
                  <div class="scale-step-m">+${tm.depthMeters}m</div>
                </div>
              `;
            }).join('')}
          </div>

          <div class="reveal-footer">
            <span class="attempt-meta">
              ${
                out.result.matched
                  ? `${out.attempts === 1 ? 'First guess' : `Guess ${out.attempts}`}${!s.untimed ? ` · ${(s.roundSeconds - out.timeRemainingSec).toFixed(1)}s` : ''}`
                  : out.wrongGuesses.length > 0
                    ? `${out.wrongGuesses.length} missed ${out.wrongGuesses.length === 1 ? 'guess' : 'guesses'}`
                    : 'No answer locked in'
              } · ${escapeHtml(nextMilestoneText)}
            </span>
            ${
              s.rankUpTo
                ? `<span class="rank-up-pill">Rank Up · ${escapeHtml(s.rankUpTo)}</span>`
                : `<span class="key-hint">Enter next · R replay</span>`
            }
          </div>
        </div>
      </div>

      <div
        class="pitch-replay-zone"
        data-action="replay-shot"
        title="Click pitch to replay shot"
        aria-label="Replay goal animation"
      ></div>
    `;
  }

  return `
    <main class="game ${isReveal ? 'is-reveal' : ''}">
      <div class="game-meta">
        ${leftHud}
        <div class="telemetry">
          <span class="telemetry-round">${isSuddenDeath ? `${s.roundSeconds}s clock` : `Round ${String(s.roundIndex + 1).padStart(2, '0')} / ${String(s.prompts.length).padStart(2, '0')}`}</span>
        </div>
      </div>

      ${renderScoreDiagram(s)}

      ${
        isReveal
          ? `<div class="prompt-ref" title="${escapeHtml(prompt.prompt)}"><span class="prompt-ref-cat">${escapeHtml(cat.shortLabel)}</span>${escapeHtml(prompt.prompt)}</div>`
          : `
            <div class="prompt-head-row">
              <div class="prompt-kicker">${escapeHtml(cat.label)}</div>
            </div>
            <h1 class="prompt-title">${escapeHtml(prompt.prompt)}</h1>
          `
      }

      ${phaseHtml}
    </main>
  `;
}

function renderContextualNextButton(mode: GameMode): string {
  if (mode.kind === 'archive') {
    const packs = getArchivePacks(ALL_PROMPTS);
    const nextPack = packs[mode.packIndex + 1];
    if (nextPack) {
      return `<button class="btn-secondary" data-action="start-archive" data-pack="${nextPack.packIndex}">Next: Matchday ${nextPack.packIndex + 1}</button>`;
    }
    return `<button class="btn-secondary" data-action="start-archive" data-pack="${mode.packIndex}">Replay pack</button>`;
  }
  if (mode.kind === 'sudden-death') {
    return `<button class="btn-knockout" data-action="start-sudden-death">Run Sudden Death again</button>`;
  }
  return `<button class="btn-knockout" data-action="start-sudden-death">Play Sudden Death</button>`;
}

function renderSummary(s: Extract<ScreenState, { kind: 'summary' }>): string {
  const totalDepth = s.outcomes.reduce((acc, o) => acc + getOutcomeDepth(o), 0);
  const milestone = getDepthMilestone(totalDepth);
  const krillions = s.outcomes.filter((o) => o.result.tier === 'krillion').length;
  const totalShots = s.outcomes.reduce((acc, o) => acc + Math.max(1, o.attempts), 0);
  const hits = s.outcomes.filter((o) => o.result.matched).length;
  const isSuddenDeath = s.mode.kind === 'sudden-death';

  const modeTitle =
    s.mode.kind === 'daily'
      ? `Matchday ${s.mode.matchdayNumber} · ${formatDateReadable(s.mode.dateKey)}`
      : s.mode.kind === 'archive'
        ? s.mode.label
        : 'Sudden Death · Knockout Cup';

  let statusFlag = '';
  if (s.eliminatedReason === 'offside') {
    statusFlag = `<div class="summary-flag eliminated">Eliminated · Straight Red Card (Offside)</div>`;
  } else if (s.eliminatedReason === 'double-yellow') {
    statusFlag = `<div class="summary-flag eliminated">Eliminated · Second Yellow Card (Too Clever)</div>`;
  } else if (s.isDailyReplay && s.mode.kind === 'daily') {
    const official = stats.dailyHistory[s.mode.dateKey];
    statusFlag = `<div class="summary-flag">Practice Replay · Official today: ${official ? `${official.totalDepth.toLocaleString()}m` : 'Recorded'}</div>`;
  } else if (s.isUntimed) {
    statusFlag = `<div class="summary-flag">Untimed Practice · Unranked</div>`;
  } else if (s.isNewPb) {
    statusFlag = `<div class="summary-flag pb">New Personal Best</div>`;
  }

  const copyLabel =
    s.copyState === 'copied'
      ? `${ICON_CHECK}<span>Copied to clipboard</span>`
      : s.copyState === 'error'
        ? `<span>Copy failed — try again</span>`
        : `<span>Copy matchday card</span>`;

  const pngLabel =
    s.pngState === 'saved'
      ? `${ICON_CHECK}<span>Ticket saved</span>`
      : s.pngState === 'saving'
        ? `<span>Rendering PNG...</span>`
        : s.pngState === 'error'
          ? `<span>Export failed</span>`
          : `${ICON_DOWNLOAD}<span>Save PNG ticket</span>`;

  return `
    <main class="summary">
      <div class="summary-sheet">
        <section class="summary-head">
          <div class="summary-kicker">Full Time · ${escapeHtml(modeTitle)}</div>
          ${statusFlag}
          <h1 class="summary-depth">${totalDepth.toLocaleString()} m</h1>
          <div class="summary-rank">${escapeHtml(milestone.rank)}</div>
          <p class="summary-sub">${escapeHtml(milestone.subtitle)}</p>

          <div class="summary-strip ${isSuddenDeath ? 'sd-strip' : ''}" aria-label="Round-by-round tier strip">
            ${s.outcomes
              .map((o, idx) => {
                const tm = TIERS[o.result.tier];
                const d = getOutcomeDepth(o);
                return `
                  <div class="strip-tile" style="--tier-color:${tm.color};--tier-ink:${tm.inkColor}" title="Round ${idx + 1}: ${escapeHtml(tm.label)} (${d > 0 ? `+${d}m` : '0m'})">
                    <span class="strip-sym">${escapeHtml(tm.symbol)}</span>
                    <span class="strip-m">${isSuddenDeath ? `#${idx + 1}` : d > 0 ? `+${d}m` : '0m'}</span>
                  </div>
                `;
              })
              .join('')}
          </div>

          <div class="summary-actions">
            <button class="btn-primary" data-action="copy-share">${copyLabel}</button>
            <button class="btn-secondary" data-action="save-png">${pngLabel}</button>
            ${renderContextualNextButton(s.mode)}
            <button class="btn-secondary" data-action="home">Home</button>
          </div>
          ${
            s.copyState === 'error'
              ? `<div class="share-error-note">Clipboard access was blocked by the browser.</div>`
              : ''
          }
        </section>

        <section class="summary-metrics">
          <div class="metric-cell">
            <div class="metric-val">${isSuddenDeath ? `${s.survivedRounds ?? hits}` : `${hits} / ${s.outcomes.length}`}</div>
            <div class="metric-label">${isSuddenDeath ? 'Rounds survived' : 'Valid answers'}</div>
          </div>
          <div class="metric-cell">
            <div class="metric-val">${krillions}</div>
            <div class="metric-label">Krillions</div>
          </div>
          <div class="metric-cell">
            <div class="metric-val">${totalShots}</div>
            <div class="metric-label">Total guesses</div>
          </div>
        </section>

        <section class="report-list">
          ${s.outcomes
            .map((o, idx) => {
              const meta = TIERS[o.result.tier];
              const d = getOutcomeDepth(o);
              return `
                <article class="report-row">
                  <div class="report-top">
                    <div class="report-q">${String(idx + 1).padStart(2, '0')} · ${escapeHtml(o.prompt.prompt)}</div>
                    <span class="report-tier-pill" style="--tier-color:${meta.color};--tier-ink:${meta.inkColor}">
                      ${escapeHtml(meta.label)} · ${d > 0 ? `+${d}m` : '0m'}
                    </span>
                  </div>
                  <div class="report-pick">
                    Your pick:
                    <strong>
                      ${
                        o.result.matched && o.result.entry
                          ? escapeHtml(o.result.entry.display)
                          : o.timedOut
                            ? 'Timed out'
                            : 'Skipped'
                      }
                    </strong>
                    ${o.result.autocorrected ? '<span class="report-tags">(autocorrected)</span>' : ''}
                    ${
                      o.tags && o.tags.length > 0
                        ? `<span class="report-tags">· ${escapeHtml(o.tags.join(' · '))}</span>`
                        : ''
                    }
                  </div>
                  ${o.result.entry?.fact ? `<div class="report-fact">${escapeHtml(o.result.entry.fact)}</div>` : ''}
                </article>
              `;
            })
            .join('')}
        </section>
      </div>
    </main>
  `;
}

function renderArchiveModalContent(): string {
  const packs = getArchivePacks(ALL_PROMPTS);
  return `
    <div class="modal-head">
      <h2>Matchday Archive</h2>
      <button class="nav-link" data-action="close-modal" aria-label="Close">${ICON_CLOSE}</button>
    </div>
    <div class="modal-sub-bar">
      <span class="modal-sub-copy">Curated 7-prompt matchdays from the vault.</span>
      <label class="toggle-label" title="Disable the 25-second timer in Archive packs (unranked)">
        <input type="checkbox" id="relaxed-toggle" ${relaxedClock ? 'checked' : ''} />
        <span>Untimed practice</span>
      </label>
    </div>
    <div class="index-list">
      ${packs
        .map((pack, i) => {
          const pb = stats.archiveBest[pack.packIndex];
          return `
            <button class="index-row" data-action="start-archive" data-pack="${pack.packIndex}">
              <div class="index-left">
                <span class="index-num">${String(i + 1).padStart(2, '0')}</span>
                <div>
                  <div class="index-title">${escapeHtml(pack.title)}</div>
                  <div class="index-sub">${escapeHtml(pack.subtitle)}</div>
                </div>
              </div>
              <div class="index-right">
                ${
                  pb
                    ? `<span class="row-badge cleared">Cleared · ${pb.bestDepth.toLocaleString()}m</span>`
                    : ''
                }
                <span class="index-arrow">${ICON_ARROW}</span>
              </div>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderModalDom(): void {
  if (!activeModal) {
    modalRoot.innerHTML = '';
    return;
  }

  let inner = '';
  let ariaLabel = 'Dialog';
  let modalClass = 'modal';

  if (activeModal === 'archive') {
    ariaLabel = 'Matchday Archive';
    modalClass = 'modal modal-wide';
    inner = renderArchiveModalContent();
  } else if (activeModal === 'career') {
    ariaLabel = 'Career Ledger';
    modalClass = 'modal modal-wide';
    inner = `
      <div class="modal-head">
        <h2>Career Ledger</h2>
        <button class="nav-link" data-action="close-modal" aria-label="Close">${ICON_CLOSE}</button>
      </div>
      ${renderCareerLedger(getLocalDateKey())}
    `;
  } else {
    ariaLabel = 'How Top Bins works';
    inner = `
      <div class="modal-head">
        <h2>How it works</h2>
        <button class="nav-link" data-action="close-modal" aria-label="Close">${ICON_CLOSE}</button>
      </div>
      <p>
        Each matchday gives you seven open-ended football prompts and 25 seconds per prompt. Obvious tap-ins barely move the needle; obscure valid picks unleash better goals and take you toward 7,000 meters.
      </p>
      <p>
        Wrong guesses do not end the round and never deduct time — keep typing until you land a valid pick or the whistle blows. Minor typos auto-correct automatically.
      </p>
      <p>
        Consecutive <strong>Cult Hero+</strong> picks build a <strong>Form Streak (+50m)</strong>, and landing one on attempt #1 earns a <strong>First-Touch (+50m)</strong> bonus. In <strong>Sudden Death</strong>, one Offside or two Too Clever yellow cards sends you off.
      </p>

      <div class="tier-table">
        ${TIER_ORDER.map((id) => {
          const t = TIERS[id];
          return `
            <div class="tier-row" style="--tier-color:${t.color};--tier-ink:${t.inkColor}">
              <span class="tier-row-pill">${escapeHtml(t.label)}</span>
              <span class="tier-row-m">+${t.depthMeters}m</span>
              <span class="tier-row-desc">${escapeHtml(t.verdict)}</span>
            </div>
          `;
        }).join('')}
      </div>

      <div class="modal-foot">
        <button class="btn-primary" data-action="close-modal">Close</button>
      </div>
    `;
  }

  modalRoot.innerHTML = `
    <div class="modal-backdrop" data-action="close-modal-backdrop">
      <div class="${modalClass}" role="dialog" aria-modal="true" aria-label="${ariaLabel}">
        ${inner}
      </div>
    </div>
  `;

  const relaxedEl = document.getElementById('relaxed-toggle') as HTMLInputElement | null;
  if (relaxedEl) {
    relaxedEl.addEventListener('change', () => {
      relaxedClock = relaxedEl.checked;
    });
  }
}

function render(): void {
  let body = '';
  if (state.kind === 'home') {
    body = renderHome();
  } else if (state.kind === 'playing') {
    body = renderPlaying(state);
  } else {
    body = renderSummary(state);
  }

  app.innerHTML = `${renderNav()}${body}`;
  wireDomEvents();
}

function wireDomEvents(): void {
  const form = document.getElementById('answer-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('answer-input') as HTMLInputElement | null;
      handleGuessAttempt(input?.value ?? '');
    });
  }
}

modalRoot.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'close-modal-backdrop' && e.target !== target) return;
  if (action === 'close-modal' || action === 'close-modal-backdrop') {
    closeModal();
  } else if (action === 'start-archive') {
    startArchive(Number(target.dataset.pack ?? 0));
  } else if (action === 'copy-daily-record') {
    const dateKey = target.dataset.date;
    if (!dateKey) return;
    const rec = stats.dailyHistory[dateKey];
    if (!rec) return;
    const streak = getActiveStreak(stats, getLocalDateKey());
    const text = buildDailyRecordShareText(rec, streak);
    const labelEl = target.querySelector<HTMLElement>('[data-copy-label]') ?? target;
    const originalText = labelEl.textContent ?? 'Copy';
    void copyToClipboard(text).then((ok) => {
      labelEl.textContent = ok ? 'Copied' : 'Failed';
      window.setTimeout(() => {
        if (labelEl.isConnected) {
          labelEl.textContent = originalText;
        }
      }, 1800);
    });
  }
});

app.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
  if (!target) return;

  const action = target.dataset.action;

  switch (action) {
    case 'home':
      goHome();
      break;
    case 'toggle-mute':
      toggleMuteInPlace();
      break;
    case 'open-archive':
      openModal('archive');
      break;
    case 'open-career':
      openModal('career');
      break;
    case 'open-help':
      openModal('help');
      break;
    case 'start-daily':
      startDaily();
      break;
    case 'start-sudden-death':
      startSuddenDeath();
      break;
    case 'start-archive':
      startArchive(Number(target.dataset.pack ?? 0));
      break;
    case 'skip-preview':
      enterAnsweringPhase();
      break;
    case 'give-up':
      giveUpRound();
      break;
    case 'replay-shot':
      replayCurrentShot();
      break;
    case 'next-round':
      advanceRound();
      break;
    case 'copy-daily-record': {
      const dateKey = target.dataset.date;
      if (!dateKey) break;
      const rec = stats.dailyHistory[dateKey];
      if (!rec) break;
      const streak = getActiveStreak(stats, getLocalDateKey());
      const text = buildDailyRecordShareText(rec, streak);
      const labelEl = target.querySelector<HTMLElement>('[data-copy-label]') ?? target;
      const originalText = labelEl.textContent ?? 'Copy';
      void copyToClipboard(text).then((ok) => {
        labelEl.textContent = ok ? 'Copied' : 'Failed';
        window.setTimeout(() => {
          if (labelEl.isConnected) {
            labelEl.textContent = originalText;
          }
        }, 1800);
      });
      break;
    }
    case 'copy-share':
      if (state.kind === 'summary') {
        const activeStreak = getActiveStreak(stats, getLocalDateKey());
        const text = buildShareText(state.mode, state.outcomes, {
          streak: state.mode.kind === 'daily' ? activeStreak : undefined,
          isUntimed: state.isUntimed,
          survivedRounds: state.survivedRounds,
        });
        void copyToClipboard(text).then((ok) => {
          if (state.kind !== 'summary') return;
          state.copyState = ok ? 'copied' : 'error';
          render();
          if (ok) {
            window.setTimeout(() => {
              if (state.kind === 'summary' && state.copyState === 'copied') {
                state.copyState = 'idle';
                render();
              }
            }, 2200);
          }
        });
      }
      break;
    case 'save-png':
      if (state.kind === 'summary' && state.pngState !== 'saving') {
        const activeStreak = getActiveStreak(stats, getLocalDateKey());
        state.pngState = 'saving';
        render();
        void downloadMatchdayTicketPng(
          state.mode,
          state.outcomes,
          state.mode.kind === 'daily' ? activeStreak : 0,
        ).then((ok) => {
          if (state.kind !== 'summary') return;
          state.pngState = ok ? 'saved' : 'error';
          render();
          window.setTimeout(() => {
            if (state.kind === 'summary' && (state.pngState === 'saved' || state.pngState === 'error')) {
              state.pngState = 'idle';
              render();
            }
          }, 2200);
        });
      }
      break;
  }
});

window.addEventListener('keydown', (e) => {
  if (activeModal !== null) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    }
    return;
  }

  const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
  const inTextField = activeTag === 'INPUT' || activeTag === 'TEXTAREA';

  if (!inTextField && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'm' || e.key === 'M')) {
    if (!e.repeat) {
      e.preventDefault();
      toggleMuteInPlace();
    }
    return;
  }

  if (state.kind !== 'playing') return;

  if (state.phase === 'preview') {
    if (e.repeat) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      enterAnsweringPhase();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      enterAnsweringPhase(e.key);
    }
  } else if (state.phase === 'answering') {
    if (e.key === 'Escape') {
      if (e.repeat) return;
      e.preventDefault();
      if (e.shiftKey) {
        giveUpRound();
      } else {
        const input = document.getElementById('answer-input') as HTMLInputElement | null;
        if (input && input.value.length > 0) {
          input.value = '';
          input.focus();
        }
      }
    }
  } else if (state.phase === 'reveal') {
    if (e.repeat) return;
    if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      replayCurrentShot();
    } else if (e.key === 'Enter' || e.key === ' ') {
      const focusedAction = (document.activeElement as HTMLElement | null)?.dataset.action;
      if (focusedAction === 'replay-shot') return;
      if (performance.now() - state.revealEnteredAt < REVEAL_ADVANCE_GUARD_MS) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      advanceRound();
    }
  }
});

render();
