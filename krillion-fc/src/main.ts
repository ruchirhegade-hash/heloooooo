import './styles.css';
import { ALL_PROMPTS } from './data/index.ts';
import {
  ANSWER_SECONDS,
  CATEGORIES,
  getDepthMilestone,
  PREVIEW_SECONDS,
  TIER_ORDER,
  TIERS,
} from './engine/constants.ts';
import {
  getArchivePacks,
  getCategoryPrompts,
  getDailyPrompts,
  getLocalDateKey,
  getMatchdayNumber,
  selectBalancedPrompts,
} from './engine/daily.ts';
import { evaluateAnswer, normalizeText } from './engine/matcher.ts';
import { buildShareText } from './engine/share.ts';
import { loadStats, recordGameResult } from './storage.ts';
import { sound } from './audio.ts';
import { PitchScene } from './pitchScene.ts';
import type { CategoryId, FootballPrompt, GameMode, PlayerStats, RoundOutcome, ValidTierId } from './types.ts';

type HomeTab = 'archive' | 'categories' | 'career';

type ScreenState =
  | { kind: 'home'; tab: HomeTab }
  | {
      kind: 'playing';
      mode: GameMode;
      prompts: FootballPrompt[];
      roundIndex: number;
      phase: 'preview' | 'answering' | 'reveal';
      previewRemainingMs: number;
      answerRemainingMs: number;
      outcomes: RoundOutcome[];
      currentOutcome: RoundOutcome | null;
      untimed: boolean;
      wrongGuesses: string[];
      lastFeedback: { kind: 'wrong' | 'near'; message: string } | null;
    }
  | {
      kind: 'summary';
      mode: GameMode;
      outcomes: RoundOutcome[];
      copied: boolean;
    };

const VALID_TIERS: ValidTierId[] = [
  'tap-in',
  'too-clever',
  'squad',
  'cult-hero',
  'deep-cut',
  'krillion',
];

const ICON_CREST = `<svg class="brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2"/><line x1="12" y1="4.5" x2="12" y2="19.5"/><circle cx="12" cy="12" r="3"/></svg>`;
const ICON_ARROW = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8h9"/><path d="M8.75 4.25L12.5 8l-3.75 3.75"/></svg>`;
const ICON_CLOSE = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>`;
const ICON_CHECK = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5"/></svg>`;

let state: ScreenState = { kind: 'home', tab: 'archive' };
let stats: PlayerStats = loadStats();
let showHelpModal = false;
let relaxedClock = false;
let timerHandle: number | null = null;
let lastTickMs = 0;
let lastWholeSec = -1;

const app = document.getElementById('app')!;
const pitchCanvas = document.getElementById('pitch-canvas') as HTMLCanvasElement;
const pitchScene = new PitchScene(pitchCanvas);

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stopTimer(): void {
  if (timerHandle !== null) {
    window.clearInterval(timerHandle);
    timerHandle = null;
  }
}

function getCurrentDepth(): number {
  if (state.kind === 'playing') {
    return state.outcomes.reduce((acc, o) => acc + o.result.depthMeters, 0);
  }
  if (state.kind === 'summary') {
    return state.outcomes.reduce((acc, o) => acc + o.result.depthMeters, 0);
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
  const untimed = mode.kind !== 'daily' && relaxedClock;
  state = {
    kind: 'playing',
    mode,
    prompts,
    roundIndex: 0,
    phase: 'preview',
    previewRemainingMs: PREVIEW_SECONDS * 1000,
    answerRemainingMs: ANSWER_SECONDS * 1000,
    outcomes: [],
    currentOutcome: null,
    untimed,
    wrongGuesses: [],
    lastFeedback: null,
  };
  pitchScene.setIdle();
  render();
  beginPreviewTimer();
}

function startDaily(): void {
  const dateKey = getLocalDateKey();
  const matchdayNumber = getMatchdayNumber(dateKey);
  const prompts = getDailyPrompts(ALL_PROMPTS, dateKey);
  startMatch({ kind: 'daily', dateKey, matchdayNumber }, prompts);
}

function startUnlimited(): void {
  const seed = Math.floor(Math.random() * 1_000_000_000) ^ Date.now();
  const prompts = selectBalancedPrompts(ALL_PROMPTS, seed);
  startMatch({ kind: 'unlimited', seed }, prompts);
}

function startArchive(packIndex: number): void {
  const packs = getArchivePacks(ALL_PROMPTS);
  const pack = packs[packIndex];
  if (!pack) return;
  startMatch({ kind: 'archive', packIndex, label: pack.title }, pack.prompts);
}

function startCategory(category: CategoryId): void {
  const seed = Math.floor(Math.random() * 1_000_000_000) ^ Date.now();
  const prompts = getCategoryPrompts(ALL_PROMPTS, category, seed);
  startMatch({ kind: 'category', category, label: CATEGORIES[category].label }, prompts);
}

function beginPreviewTimer(): void {
  stopTimer();
  if (state.kind !== 'playing' || state.phase !== 'preview') return;

  lastTickMs = performance.now();
  lastWholeSec = Math.ceil(state.previewRemainingMs / 1000);
  sound.playCountdownBeep(false);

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

function enterAnsweringPhase(): void {
  stopTimer();
  if (state.kind !== 'playing') return;
  state.phase = 'answering';
  state.answerRemainingMs = ANSWER_SECONDS * 1000;
  state.wrongGuesses = [];
  state.lastFeedback = null;
  pitchScene.setIdle();
  sound.playCountdownBeep(true);
  render();

  const input = document.getElementById('answer-input') as HTMLInputElement | null;
  input?.focus();

  if (state.untimed) return;

  lastTickMs = performance.now();
  lastWholeSec = ANSWER_SECONDS;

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

    updateClockDom(secs);

    if (state.answerRemainingMs <= 0) {
      const liveText = (document.getElementById('answer-input') as HTMLInputElement | null)?.value ?? '';
      finishRoundOnBuzzer(liveText);
    }
  }, 45);
}

function updateClockDom(secs: number): void {
  const clockEl = document.getElementById('telemetry-clock');
  const barEl = document.getElementById('clock-bar-fill');
  if (clockEl) {
    clockEl.textContent = `${secs.toFixed(1)}s`;
    clockEl.classList.toggle('urgent', secs <= 5);
    clockEl.classList.toggle('warn', secs > 5 && secs <= 10);
  }
  if (barEl) {
    const pct = Math.max(0, Math.min(100, (secs / ANSWER_SECONDS) * 100));
    barEl.style.width = `${pct.toFixed(2)}%`;
    barEl.classList.toggle('urgent', secs <= 5);
    barEl.classList.toggle('warn', secs > 5 && secs <= 10);
  }
}

function handleGuessAttempt(rawInput: string): void {
  if (state.kind !== 'playing' || state.phase !== 'answering') return;

  const trimmed = rawInput.trim();
  const inputEl = document.getElementById('answer-input') as HTMLInputElement | null;
  const rowEl = document.getElementById('input-row');

  if (!trimmed) {
    triggerInputNudge(rowEl, inputEl);
    return;
  }

  const prompt = state.prompts[state.roundIndex];
  const result = evaluateAnswer(prompt, trimmed);

  if (result.matched) {
    lockRoundOutcome(result, false);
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
    : result.nearMiss
      ? { kind: 'near', message: `Close on "${trimmed}" — check your spelling.` }
      : { kind: 'wrong', message: `Offside — "${trimmed}" isn't on the list. Keep typing.` };

  updateRetryUiInPlace(rowEl, inputEl, !result.nearMiss);
}

function triggerInputNudge(rowEl: HTMLElement | null, inputEl: HTMLInputElement | null): void {
  if (rowEl) {
    rowEl.classList.remove('shake');
    void rowEl.offsetWidth;
    rowEl.classList.add('shake');
  }
  inputEl?.focus();
}

function updateRetryUiInPlace(
  rowEl: HTMLElement | null,
  inputEl: HTMLInputElement | null,
  clearBox: boolean,
): void {
  if (state.kind !== 'playing') return;

  if (inputEl) {
    if (clearBox) {
      inputEl.value = '';
    } else {
      inputEl.select();
    }
  }
  triggerInputNudge(rowEl, inputEl);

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
    lockRoundOutcome(result, false);
  } else {
    lockRoundOutcome(result, true);
  }
}

function giveUpRound(): void {
  if (state.kind !== 'playing' || state.phase !== 'answering') return;
  const prompt = state.prompts[state.roundIndex];
  lockRoundOutcome(evaluateAnswer(prompt, ''), false);
}

function lockRoundOutcome(result: ReturnType<typeof evaluateAnswer>, timedOut: boolean): void {
  if (state.kind !== 'playing') return;
  stopTimer();

  const prompt = state.prompts[state.roundIndex];
  const attempts = state.wrongGuesses.length + (result.matched ? 1 : 0);
  const outcome: RoundOutcome = {
    prompt,
    result,
    timeRemainingSec: state.untimed ? ANSWER_SECONDS : Number((state.answerRemainingMs / 1000).toFixed(1)),
    timedOut: timedOut && !result.matched,
    attempts,
    wrongGuesses: [...state.wrongGuesses],
  };

  state.outcomes.push(outcome);
  state.currentOutcome = outcome;
  state.phase = 'reveal';

  pitchScene.playTierShot(result.tier);
  sound.playTierReveal(result.tier);
  render();
}

function advanceRound(): void {
  if (state.kind !== 'playing' || state.phase !== 'reveal') return;

  if (state.roundIndex + 1 >= state.prompts.length) {
    const outcomes = state.outcomes;
    const mode = state.mode;
    const totalPoints = outcomes.reduce((acc, o) => acc + o.result.points, 0);
    const totalDepth = outcomes.reduce((acc, o) => acc + o.result.depthMeters, 0);
    const tiers = outcomes.map((o) => o.result.tier);

    stats = recordGameResult(stats, {
      daily: mode.kind === 'daily' ? { dateKey: mode.dateKey, matchdayNumber: mode.matchdayNumber } : undefined,
      totalPoints,
      totalDepth,
      tiers,
    });

    state = { kind: 'summary', mode, outcomes, copied: false };
    pitchScene.setIdle();
    render();
    return;
  }

  state.roundIndex += 1;
  state.phase = 'preview';
  state.previewRemainingMs = PREVIEW_SECONDS * 1000;
  state.answerRemainingMs = ANSWER_SECONDS * 1000;
  state.currentOutcome = null;
  state.wrongGuesses = [];
  state.lastFeedback = null;
  pitchScene.setIdle();
  render();
  beginPreviewTimer();
}

function goHome(): void {
  stopTimer();
  state = { kind: 'home', tab: 'archive' };
  pitchScene.setIdle();
  render();
}

/* ---------- Renderers ---------- */

function renderNav(): string {
  const muted = sound.isMuted();
  return `
    <header class="nav">
      <button class="brand" data-action="home" aria-label="Krillion FC Home">
        ${ICON_CREST}
        <span class="brand-name">Krillion FC</span>
      </button>
      <nav class="nav-links" aria-label="Primary">
        ${state.kind !== 'home' ? `<button class="nav-link" data-action="home">Home</button>` : ''}
        <button class="nav-link" data-action="open-help">How it works</button>
        <button class="nav-link" data-action="toggle-mute">Sound: ${muted ? 'Off' : 'On'}</button>
      </nav>
    </header>
  `;
}

function renderHome(s: Extract<ScreenState, { kind: 'home' }>): string {
  const dateKey = getLocalDateKey();
  const matchdayNum = getMatchdayNumber(dateKey);
  const dailyDone = stats.dailyHistory[dateKey];
  const packs = getArchivePacks(ALL_PROMPTS);

  let tabBody = '';
  if (s.tab === 'archive') {
    tabBody = `
      <div class="index-list">
        ${packs
          .map(
            (pack, i) => `
              <button class="index-row" data-action="start-archive" data-pack="${pack.packIndex}">
                <div class="index-left">
                  <span class="index-num">${String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <div class="index-title">${escapeHtml(pack.title)}</div>
                    <div class="index-sub">${escapeHtml(pack.subtitle)}</div>
                  </div>
                </div>
                <span class="index-arrow">${ICON_ARROW}</span>
              </button>
            `,
          )
          .join('')}
      </div>
    `;
  } else if (s.tab === 'categories') {
    tabBody = `
      <div class="index-list">
        ${(Object.keys(CATEGORIES) as CategoryId[])
          .map((catId, i) => {
            const cat = CATEGORIES[catId];
            return `
              <button class="index-row" data-action="start-category" data-category="${catId}">
                <div class="index-left">
                  <span class="index-num">${String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <div class="index-title">${escapeHtml(cat.label)}</div>
                    <div class="index-sub">Seven prompts focused solely on ${escapeHtml(cat.shortLabel.toLowerCase())}</div>
                  </div>
                </div>
                <span class="index-arrow">${ICON_ARROW}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    `;
  } else {
    tabBody = `
      <div class="metrics-grid">
        <div class="metric-cell">
          <div class="metric-val">${stats.gamesPlayed}</div>
          <div class="metric-label">Matches played</div>
        </div>
        <div class="metric-cell">
          <div class="metric-val">${stats.dailyStreak}</div>
          <div class="metric-label">Daily streak</div>
        </div>
        <div class="metric-cell">
          <div class="metric-val">${stats.bestDepth.toLocaleString()}m</div>
          <div class="metric-label">Best depth</div>
        </div>
        <div class="metric-cell">
          <div class="metric-val">${stats.krillionHits}</div>
          <div class="metric-label">Krillions hit</div>
        </div>
      </div>
    `;
  }

  return `
    <main class="home">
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
          <button class="btn-secondary" data-action="start-unlimited">Unlimited Dive</button>
        </div>
        ${
          dailyDone
            ? `
              <div class="daily-status">
                <span>Today</span>
                <strong>${dailyDone.totalDepth.toLocaleString()}m</strong>
                <span>${escapeHtml(getDepthMilestone(dailyDone.totalDepth).rank)}</span>
              </div>
            `
            : ''
        }
      </section>

      <section class="home-panel">
        <div class="tabs-bar">
          <div class="pill-tabs" role="tablist">
            <button class="pill-tab ${s.tab === 'archive' ? 'active' : ''}" data-action="set-tab" data-tab="archive">Archive</button>
            <button class="pill-tab ${s.tab === 'categories' ? 'active' : ''}" data-action="set-tab" data-tab="categories">Categories</button>
            <button class="pill-tab ${s.tab === 'career' ? 'active' : ''}" data-action="set-tab" data-tab="career">Career</button>
          </div>
          ${
            s.tab !== 'career'
              ? `
                <label class="toggle-label" title="Disable the 25-second timer in archive and category modes">
                  <input type="checkbox" id="relaxed-toggle" ${relaxedClock ? 'checked' : ''} />
                  <span>Untimed practice</span>
                </label>
              `
              : ''
          }
        </div>
        ${tabBody}
      </section>
    </main>
  `;
}

function renderPlaying(s: Extract<ScreenState, { kind: 'playing' }>): string {
  const prompt = s.prompts[s.roundIndex];
  const cat = CATEGORIES[prompt.category];
  const depthMeters = getCurrentDepth();
  const milestone = getDepthMilestone(depthMeters);
  const secs = s.answerRemainingMs / 1000;

  const stepper = s.prompts
    .map((_, idx) => {
      const done = s.outcomes[idx];
      const isActive = idx === s.roundIndex;
      const num = String(idx + 1).padStart(2, '0');
      const style = done ? `style="color:${TIERS[done.result.tier].color}"` : '';
      return `
        <span class="step-num ${isActive ? 'active' : ''}" ${style}>${num}</span>
        ${isActive && idx < s.prompts.length - 1 ? '<span class="step-line"></span>' : ''}
      `;
    })
    .join('');

  let phaseHtml = '';
  if (s.phase === 'preview') {
    const pSecs = Math.max(1, Math.ceil(s.previewRemainingMs / 1000));
    phaseHtml = `
      <div class="preview-panel">
        <div class="preview-left">
          <span class="preview-label">Clock starts in</span>
          <span class="preview-sec" id="preview-num">${pSecs}</span>
        </div>
        <button class="btn-secondary" data-action="skip-preview">Start now</button>
      </div>
    `;
  } else if (s.phase === 'answering') {
    const pct = s.untimed ? 100 : Math.max(0, Math.min(100, (secs / ANSWER_SECONDS) * 100));
    phaseHtml = `
      <div class="clock-bar-track">
        <div
          id="clock-bar-fill"
          class="clock-bar-fill ${!s.untimed && secs <= 5 ? 'urgent' : !s.untimed && secs <= 10 ? 'warn' : ''}"
          style="width:${pct.toFixed(2)}%"
        ></div>
      </div>

      <form id="answer-form" autocomplete="off">
        <div class="input-row" id="input-row">
          <input
            id="answer-input"
            class="guess-input"
            type="text"
            placeholder="Type the rarest valid answer you know..."
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
          />
          <button type="submit" class="btn-primary">Submit</button>
        </div>
      </form>

      <div class="input-footer">
        <span class="feedback-msg" id="feedback-msg">Wrong guesses keep the clock running. Typos auto-correct.</span>
        <button type="button" class="btn-text" data-action="give-up">Skip round</button>
      </div>
      <div class="tried-list" id="tried-list"></div>
    `;
  } else if (s.phase === 'reveal' && s.currentOutcome) {
    const out = s.currentOutcome;
    const meta = TIERS[out.result.tier];
    const isLast = s.roundIndex + 1 >= s.prompts.length;

    phaseHtml = `
      <div class="reveal-card" style="--tier-color:${meta.color}">
        <div class="reveal-top">
          <span class="tier-label">${escapeHtml(meta.label)}</span>
          <span class="reveal-delta">${out.result.depthMeters > 0 ? `+${out.result.depthMeters.toLocaleString()} m` : '0 m'}</span>
        </div>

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

        <div class="tier-scale" aria-label="Rarity scale">
          ${VALID_TIERS.map((tid) => {
            const tm = TIERS[tid];
            const active = out.result.tier === tid;
            return `
              <div class="scale-step ${active ? 'active' : ''}" style="--step-color:${tm.color}">
                <div>${escapeHtml(tm.shortLabel)}</div>
                <div class="scale-step-m">+${tm.depthMeters}m</div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="reveal-footer">
          <span class="attempt-meta">
            ${
              out.result.matched
                ? `${out.attempts === 1 ? 'First guess' : `Guess ${out.attempts}`}${!s.untimed ? ` · ${(ANSWER_SECONDS - out.timeRemainingSec).toFixed(1)}s` : ''}`
                : out.wrongGuesses.length > 0
                  ? `${out.wrongGuesses.length} missed ${out.wrongGuesses.length === 1 ? 'guess' : 'guesses'}`
                  : 'No answer locked in'
            }
          </span>
          <button class="btn-primary" data-action="next-round">
            <span>${isLast ? 'View match report' : 'Next prompt'}</span>
            ${ICON_ARROW}
          </button>
        </div>
      </div>
    `;
  }

  return `
    <main class="game">
      <div class="game-meta">
        <div class="stepper" aria-label="Round progress">${stepper}</div>
        <div class="telemetry">
          <span>Depth <strong>${depthMeters.toLocaleString()}m</strong></span>
          ${
            s.phase === 'answering'
              ? `<span id="telemetry-clock" class="telemetry-clock ${!s.untimed && secs <= 5 ? 'urgent' : !s.untimed && secs <= 10 ? 'warn' : ''}">${s.untimed ? 'Untimed' : `${secs.toFixed(1)}s`}</span>`
              : `<span>${escapeHtml(milestone.rank)}</span>`
          }
        </div>
      </div>

      <div class="prompt-kicker">${escapeHtml(cat.label)}</div>

      <h1 class="prompt-title">${escapeHtml(prompt.prompt)}</h1>

      ${phaseHtml}
    </main>
  `;
}

function renderSummary(s: Extract<ScreenState, { kind: 'summary' }>): string {
  const totalDepth = s.outcomes.reduce((acc, o) => acc + o.result.depthMeters, 0);
  const milestone = getDepthMilestone(totalDepth);
  const krillions = s.outcomes.filter((o) => o.result.tier === 'krillion').length;
  const totalShots = s.outcomes.reduce((acc, o) => acc + Math.max(1, o.attempts), 0);
  const hits = s.outcomes.filter((o) => o.result.matched).length;

  const modeTitle =
    s.mode.kind === 'daily'
      ? `Matchday ${s.mode.matchdayNumber} · ${formatDateReadable(s.mode.dateKey)}`
      : s.mode.kind === 'archive'
        ? s.mode.label
        : s.mode.kind === 'category'
          ? s.mode.label
          : 'Unlimited Dive';

  return `
    <main class="summary">
      <div class="summary-sheet">
        <section class="summary-head">
          <div class="summary-kicker">Full Time · ${escapeHtml(modeTitle)}</div>
          <h1 class="summary-depth">${totalDepth.toLocaleString()} m</h1>
          <div class="summary-rank">${escapeHtml(milestone.rank)}</div>
          <p class="summary-sub">${escapeHtml(milestone.subtitle)}</p>

          <div class="summary-actions">
            <button class="btn-primary" data-action="copy-share">
              ${s.copied ? `${ICON_CHECK}<span>Copied to clipboard</span>` : `<span>Copy matchday card</span>`}
            </button>
            <button class="btn-secondary" data-action="start-unlimited">Play unlimited</button>
            <button class="btn-secondary" data-action="home">Home</button>
          </div>
        </section>

        <section class="summary-metrics">
          <div class="metric-cell">
            <div class="metric-val">${hits} / ${s.outcomes.length}</div>
            <div class="metric-label">Valid answers</div>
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
              return `
                <article class="report-row">
                  <div class="report-top">
                    <div class="report-q">${String(idx + 1).padStart(2, '0')} · ${escapeHtml(o.prompt.prompt)}</div>
                    <span class="report-tier" style="--tier-color:${meta.color}">
                      ${escapeHtml(meta.label)} · ${o.result.depthMeters > 0 ? `+${o.result.depthMeters}m` : '0m'}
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
                    ${o.result.autocorrected ? ' (autocorrected)' : ''}
                    ${o.result.entry?.fact ? ` — ${escapeHtml(o.result.entry.fact)}` : ''}
                  </div>
                </article>
              `;
            })
            .join('')}
        </section>
      </div>
    </main>
  `;
}

function renderHelpModal(): string {
  if (!showHelpModal) return '';
  return `
    <div class="modal-backdrop" data-action="close-help-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-label="How Krillion FC works">
        <div class="modal-head">
          <h2>How it works</h2>
          <button class="nav-link" data-action="close-help" aria-label="Close">${ICON_CLOSE}</button>
        </div>
        <p>
          Each matchday gives you seven open-ended football prompts and 25 seconds per prompt. Obvious tap-ins barely move the needle; obscure valid picks unleash better goals and take you toward 7,000 meters.
        </p>
        <p>
          Wrong guesses do not end the round — keep typing until you land a valid pick or the clock runs out. Minor typos and missing accents auto-correct automatically.
        </p>
        <p>
          Watch out for <strong>Too Clever</strong> traps: popular hipster picks only score 150 meters.
        </p>

        <div class="tier-table">
          ${TIER_ORDER.map((id) => {
            const t = TIERS[id];
            return `
              <div class="tier-row" style="--tier-color:${t.color}">
                <span class="tier-row-name">${escapeHtml(t.label)}</span>
                <span class="tier-row-m">+${t.depthMeters}m</span>
                <span class="tier-row-desc">${escapeHtml(t.verdict)}</span>
              </div>
            `;
          }).join('')}
        </div>

        <div style="display:flex;justify-content:flex-end">
          <button class="btn-primary" data-action="close-help">Close</button>
        </div>
      </div>
    </div>
  `;
}

function render(): void {
  let body = '';
  if (state.kind === 'home') {
    body = renderHome(state);
  } else if (state.kind === 'playing') {
    body = renderPlaying(state);
  } else {
    body = renderSummary(state);
  }

  app.innerHTML = `${renderNav()}${body}${renderHelpModal()}`;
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

  const relaxedEl = document.getElementById('relaxed-toggle') as HTMLInputElement | null;
  if (relaxedEl) {
    relaxedEl.addEventListener('change', () => {
      relaxedClock = relaxedEl.checked;
    });
  }
}

app.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
  if (!target) return;

  const action = target.dataset.action;
  if (action === 'close-help-backdrop' && e.target !== target) return;

  switch (action) {
    case 'home':
      goHome();
      break;
    case 'toggle-mute':
      sound.toggleMute();
      render();
      break;
    case 'open-help':
      showHelpModal = true;
      render();
      break;
    case 'close-help':
    case 'close-help-backdrop':
      showHelpModal = false;
      render();
      break;
    case 'set-tab': {
      const tab = target.dataset.tab as HomeTab | undefined;
      if (state.kind === 'home' && tab) {
        state.tab = tab;
        render();
      }
      break;
    }
    case 'start-daily':
      startDaily();
      break;
    case 'start-unlimited':
      startUnlimited();
      break;
    case 'start-archive':
      startArchive(Number(target.dataset.pack ?? 0));
      break;
    case 'start-category': {
      const cat = target.dataset.category as CategoryId | undefined;
      if (cat) startCategory(cat);
      break;
    }
    case 'skip-preview':
      enterAnsweringPhase();
      break;
    case 'give-up':
      giveUpRound();
      break;
    case 'next-round':
      advanceRound();
      break;
    case 'copy-share':
      if (state.kind === 'summary') {
        const text = buildShareText(state.mode, state.outcomes);
        void navigator.clipboard?.writeText(text).catch(() => {});
        state.copied = true;
        render();
        window.setTimeout(() => {
          if (state.kind === 'summary' && state.copied) {
            state.copied = false;
            render();
          }
        }, 2200);
      }
      break;
  }
});

window.addEventListener('keydown', (e) => {
  if (showHelpModal) {
    if (e.key === 'Escape') {
      showHelpModal = false;
      render();
    }
    return;
  }

  if (state.kind !== 'playing') return;

  if (state.phase === 'preview' && (e.key === ' ' || e.key === 'Enter')) {
    e.preventDefault();
    enterAnsweringPhase();
  } else if (state.phase === 'answering' && e.key === 'Escape') {
    e.preventDefault();
    giveUpRound();
  } else if (state.phase === 'reveal' && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    advanceRound();
  }
});

render();
