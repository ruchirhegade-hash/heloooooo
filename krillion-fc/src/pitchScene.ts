import type { TierId } from './types.ts';

export type PitchAnimMode = 'idle' | 'wrong' | TierId;
export type MatchTension = 'idle' | 'preview' | 'answering' | 'urgent';

interface Vec2 {
  x: number;
  y: number;
}

interface Pose {
  x: number; // normalized 0..1 within centered active pitch band
  yOffset: number; // unscaled logical units above ground (positive = airborne)
  torsoLean: number; // radians: + leans forward right, - leans back left
  bodyRoll: number; // radians: whole-body airborne rotation (0 on ground, negative = inverted backward)
  kickThigh: number; // radians from vertical down (+ forward right, - back left)
  kickKnee: number; // radians knee bend (<= 0 bends shin naturally backward)
  plantThigh: number;
  plantKnee: number;
  frontArm: number; // shoulder angle from vertical down
  frontElbow: number; // elbow bend (+ bends forearm forward/up)
  backArm: number;
  backElbow: number;
  handsOnHead?: boolean;
  shrug?: boolean;
  slideBlend?: number; // 0 = normal, 1 = full knee slide
}

interface KeeperPose {
  x: number; // normalized within active pitch band
  yOffset: number; // unscaled logical units
  diveAngle: number; // radians (0 = standing, + = diving right, - = diving left)
  armReach: number; // 0..1.2
  slumped?: boolean; // sitting slumped aside for tap-in
  turfSlam?: number; // 0..1 fist slam into turf for deep-cut
  holdingBall?: boolean; // casual one-hand catch on wrong shot
}

interface RefereePose {
  visible: boolean;
  x: number; // normalized
  stridePhase: number;
  cardLift: number; // 0..1 arm raising yellow card
}

interface LinesmanPose {
  visible: boolean;
  x: number; // normalized
  flagRaise: number; // 0..1 snapping checkered flag up
}

interface WallPose {
  visible: boolean;
  x: number; // normalized
  jumpOffset: number; // unscaled logical units
}

interface ImpactBurst {
  x: number;
  y: number;
  color: string;
  progress: number; // 0..1
  kind: 'strike' | 'bar' | 'krillion';
}

interface CrowdMember {
  nx: number; // 0..1 across full viewport width
  row: number; // 0..2
  phase: number;
  kitColor: string;
  scarfColor: string;
  hasScarf: boolean;
}

interface ConfettiPiece {
  nx: number;
  seedY: number;
  speedY: number;
  driftX: number;
  rotSpeed: number;
  phase: number;
  w: number;
  h: number;
  color: string;
}

interface PitchGeometry {
  w: number;
  h: number;
  horizonY: number;
  groundY: number;
  stageH: number;
  scale: number;
  pitchLeft: number;
  pitchRight: number;
  pitchW: number;
  px: (nx: number) => number;
  goalX: number;
  goalW: number;
  goalH: number;
  goalTopY: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutQuad(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function quadBezier(p0: Vec2, p1: Vec2, p2: Vec2, t: number): Vec2 {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

function mapHitStop(
  rawT: number,
  hitStart: number,
  hitDur: number,
): { simT: number; inHitStop: boolean; hitProgress: number } {
  if (rawT < hitStart) {
    return { simT: rawT, inHitStop: false, hitProgress: 0 };
  }
  if (rawT < hitStart + hitDur) {
    return {
      simT: hitStart,
      inHitStop: true,
      hitProgress: (rawT - hitStart) / Math.max(0.001, hitDur),
    };
  }
  return { simT: rawT - hitDur, inHitStop: false, hitProgress: 1 };
}

/**
 * Post-impact damped gravity drop inside the goal so the ball bounces
 * naturally onto the turf instead of freezing mid-air inside the net.
 */
function evaluateNetDrop(
  hitPt: Vec2,
  restX: number,
  restY: number,
  dropT: number,
): Vec2 {
  const t = clamp(dropT, 0, 1);
  const fallH = Math.max(0, restY - hitPt.y);
  const x = lerp(hitPt.x, restX, easeOutCubic(t));

  if (fallH < 2) {
    return { x, y: restY };
  }

  if (t < 0.46) {
    const u = t / 0.46;
    return { x, y: hitPt.y + fallH * (u * u) };
  }
  if (t < 0.76) {
    const u = (t - 0.46) / 0.3;
    const bounceH = fallH * 0.24;
    return { x, y: restY - Math.sin(u * Math.PI) * bounceH };
  }
  if (t < 0.94) {
    const u = (t - 0.76) / 0.18;
    const bounceH = fallH * 0.07;
    return { x, y: restY - Math.sin(u * Math.PI) * bounceH };
  }
  return { x, y: restY };
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Matte editorial illustrated football pitch stage.
 * Strictly flat shapes, zero glow/blur halos, zero sparkles, zero emojis.
 * Articulated 2-bone striker, goalkeeper, referee, linesman, reactive terraced crowd,
 * localized net pocket physics, hit-stop impact bursts, and stadium fascia scoreboard.
 */
export class PitchScene {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private resizeObserver: ResizeObserver | null = null;
  private width = 0;
  private height = 0;
  private rafId: number | null = null;
  private mode: PitchAnimMode = 'idle';
  private tension: MatchTension = 'idle';
  private lastTier: TierId | null = null;
  private wrongVariant = 0;
  private animStartMs = 0;
  private lastNow = 0;
  private trailPoints: Vec2[] = [];
  private netRipple = 0;
  private netImpactNormY = 0.5;
  private crossbarShake = 0;
  private cameraShake = 0;
  private crowdEnergy = 0;
  private confettiStartSec = -1;
  private reducedMotion = false;
  private impactFired = { strike: false, bar: false, net: false };

  private crowd: CrowdMember[] = [];
  private confetti: ConfettiPiece[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this.initStadiumData();
    this.resize();
    window.addEventListener('resize', this.resize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.resize);
      this.resizeObserver.observe(canvas);
    }

    this.lastNow = performance.now();
    this.animStartMs = this.lastNow;
    this.loop(this.lastNow);
  }

  private initStadiumData(): void {
    const rand = seededRand(20260719);
    const kitPalette = ['#233142', '#2c3d50', '#334155', '#3c4b5c', '#1f2d3a', '#4b5563', '#88292f', '#1d4d3a'];
    const scarfPalette = ['#00e5c3', '#f8fafc', '#ef4444', '#facc15', '#38bdf8'];

    this.crowd = [];
    for (let row = 0; row < 3; row++) {
      const count = 42 + row * 6;
      for (let i = 0; i < count; i++) {
        const nx = (i + 0.25 + rand() * 0.5) / count;
        this.crowd.push({
          nx,
          row,
          phase: rand() * Math.PI * 2,
          kitColor: kitPalette[Math.floor(rand() * kitPalette.length)],
          scarfColor: scarfPalette[Math.floor(rand() * scarfPalette.length)],
          hasScarf: rand() > 0.42,
        });
      }
    }

    const confettiColors = ['#00e5c3', '#f8fafc', '#facc15', '#ef4444', '#38bdf8'];
    this.confetti = [];
    for (let i = 0; i < 34; i++) {
      this.confetti.push({
        nx: 0.08 + rand() * 0.84,
        seedY: rand() * 48,
        speedY: 22 + rand() * 28,
        driftX: (rand() - 0.5) * 18,
        rotSpeed: (rand() - 0.5) * 6,
        phase: rand() * Math.PI * 2,
        w: 4.5 + rand() * 3.5,
        h: 2.2 + rand() * 1.8,
        color: confettiColors[i % confettiColors.length],
      });
    }
  }

  private resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const nextW = Math.max(1, Math.round(rect.width || window.innerWidth));
    const nextH = Math.max(1, Math.round(rect.height || window.innerHeight));
    if (nextW === this.width && nextH === this.height && this.canvas.width > 0) return;

    this.width = nextW;
    this.height = nextH;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  private resetImpacts(): void {
    this.trailPoints = [];
    this.netRipple = 0;
    this.crossbarShake = 0;
    this.cameraShake = 0;
    this.confettiStartSec = -1;
    this.impactFired = { strike: false, bar: false, net: false };
  }

  setMatchTension(tension: MatchTension): void {
    this.tension = tension;
  }

  setIdle(): void {
    this.mode = 'idle';
    this.animStartMs = performance.now();
    this.crowdEnergy = 0;
    this.resetImpacts();
  }

  playWrongShot(): void {
    this.mode = 'wrong';
    this.wrongVariant = (this.wrongVariant + 1) % 2;
    this.animStartMs = performance.now();
    this.crowdEnergy = 0;
    this.resetImpacts();
  }

  playTierShot(tier: TierId): void {
    this.mode = tier;
    this.lastTier = tier;
    this.animStartMs = performance.now();
    this.crowdEnergy = 0;
    this.resetImpacts();
  }

  replayLastShot(): void {
    if (!this.lastTier) return;
    this.playTierShot(this.lastTier);
  }

  private triggerCameraShake(amp: number): void {
    if (this.reducedMotion) return;
    this.cameraShake = Math.max(this.cameraShake, amp);
  }

  private loop = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;

    this.netRipple = Math.max(0, this.netRipple - dt * 1.45);
    this.crossbarShake = Math.max(0, this.crossbarShake - dt * 2.8);
    this.cameraShake *= Math.exp(-dt * 12);
    if (this.cameraShake < 0.08) this.cameraShake = 0;

    const elapsedSec = (now - this.animStartMs) / 1000;
    if (this.mode === 'wrong' && elapsedSec > 1.2) {
      this.mode = 'idle';
      this.resetImpacts();
    }

    const targetCrowd = this.getTargetCrowdEnergy(elapsedSec);
    this.crowdEnergy += (targetCrowd - this.crowdEnergy) * Math.min(1, dt * 6);

    this.renderScene(now / 1000, elapsedSec);
    this.rafId = window.requestAnimationFrame(this.loop);
  };

  private getTargetCrowdEnergy(t: number): number {
    if (this.mode === 'krillion' && t > 1.0) return 1.0;
    if (this.mode === 'deep-cut' && t > 0.85) return 0.78;
    if (this.mode === 'cult-hero' && t > 0.92) return 0.62;
    if (this.mode === 'squad' && t > 0.72) return 0.3;
    if (this.mode === 'miss' && t > 0.45) return -0.25;
    return 0;
  }

  private computeGeometry(): PitchGeometry {
    const w = this.width;
    const h = this.height;

    // Works seamlessly both in full-viewport fixed canvas and inside a shorter dedicated stage container
    const isFullViewport = h >= 420;
    const horizonY = Math.round(isFullViewport ? h * 0.67 : h * 0.34);
    const stageH = Math.max(120, h - horizonY);
    const groundY = Math.round(horizonY + stageH * (isFullViewport ? 0.56 : 0.64));
    const scale = clamp(stageH / 200, 0.9, 1.45);

    // Centered active pitch playfield so wide screens never distort striker-to-goal proportions
    const maxPitchW = Math.min(w - 32, 960);
    const pitchW = Math.max(280, maxPitchW);
    const pitchLeft = Math.round((w - pitchW) * 0.5);
    const pitchRight = pitchLeft + pitchW;
    const px = (nx: number) => pitchLeft + nx * pitchW;

    const goalX = px(0.835);
    const maxGoalW = Math.max(52, w - goalX - 18);
    const goalW = Math.min(maxGoalW, Math.round(clamp(pitchW * 0.115, 58, 94) * clamp(scale * 0.92, 0.9, 1.25)));
    const goalH = Math.round(90 * scale);
    const goalTopY = groundY - goalH;

    return {
      w,
      h,
      horizonY,
      groundY,
      stageH,
      scale,
      pitchLeft,
      pitchRight,
      pitchW,
      px,
      goalX,
      goalW,
      goalH,
      goalTopY,
    };
  }

  private renderScene(clockSec: number, t: number): void {
    const ctx = this.ctx;
    const g = this.computeGeometry();
    const { w, h, horizonY, groundY, scale, pitchLeft, pitchRight, px, goalX, goalW, goalH, goalTopY } = g;

    // Camera micro-shake on big impacts
    const shakeX = this.cameraShake > 0 ? Math.sin(clockSec * 72) * this.cameraShake : 0;
    const shakeY = this.cameraShake > 0 ? Math.cos(clockSec * 94) * this.cameraShake * 0.65 : 0;

    ctx.save();

    // 1. Deep night stadium sky backdrop (overdrawn slightly to hide shake edges)
    ctx.fillStyle = '#0e1318';
    ctx.fillRect(0, 0, w, h);

    ctx.translate(shakeX, shakeY);

    // 2. Flat architectural stadium grandstand, terraced crowd, floodlights & LED fascia ribbon
    this.drawStadium(ctx, g, clockSec, t);

    // 3. Vibrant flat mowed matchday pitch bands
    const pitchH = h - horizonY + 24;
    ctx.fillStyle = '#1b7a43';
    ctx.fillRect(-16, horizonY, w + 32, pitchH);

    const stripeCount = 12;
    const stripeW = w / stripeCount;
    ctx.fillStyle = '#228f4e';
    for (let i = 0; i < stripeCount; i += 2) {
      ctx.fillRect(i * stripeW, horizonY, stripeW, pitchH);
    }

    // Rich darker emerald foreground touchline apron below ground plane
    ctx.fillStyle = '#156135';
    ctx.fillRect(-16, groundY + Math.round(18 * scale), w + 32, h - groundY + 24);

    // 4. Crisp white chalk pitch markings + corner flag
    this.drawPitchMarkings(ctx, g, clockSec);

    // 5. Evaluate choreography state (striker, keeper, referee, linesman, wall, ball, props)
    const sim = this.evaluateAnimation(clockSec, t, g);

    // 6. Flat perimeter linesman (behind pitch action along far touchline)
    if (sim.linesman.visible) {
      this.drawLinesman(ctx, px(sim.linesman.x), horizonY + 4 * scale, scale * 0.72, sim.linesman.flagRaise);
    }

    // 7. Flat dashed red VAR offside line (on Miss / Offside)
    if (sim.varLineProgress > 0.01) {
      this.drawVarOffsideLine(ctx, px(sim.varLineX), horizonY, groundY + 18 * scale, sim.varLineProgress, scale);
    }

    // 8. Back goal net & far stanchion (localized pocket bulge)
    this.drawGoalBack(ctx, goalX, goalTopY, goalW, goalH, scale, clockSec);

    // 9. Dotted chalk trajectory arc + speed streaks
    if (sim.showTrail) {
      this.drawChalkArc(ctx, sim.trailColor, scale, sim.speedStreaks);
    }

    // 10. 2-man jumping defensive wall (Cult Hero)
    if (sim.wall.visible) {
      this.drawDefensiveWall(ctx, px(sim.wall.x), groundY, scale, sim.wall.jumpOffset);
    }

    // 11. Goalkeeper
    this.drawGoalkeeper(ctx, px(sim.keeper.x), groundY, scale, sim.keeper);

    // 12. Referee sprinting in with yellow card (Too Clever)
    if (sim.referee.visible) {
      this.drawReferee(ctx, px(sim.referee.x), groundY, scale, sim.referee);
    }

    // 13. Striker + twin knee-slide turf spray
    if ((sim.striker.slideBlend ?? 0) > 0.25 && sim.slideActive) {
      this.drawTurfSpray(ctx, px(sim.striker.x), groundY, scale, clockSec);
    }
    this.drawStriker(ctx, px(sim.striker.x), groundY, scale, sim.striker);

    // 14. Ball + flat ground shadow
    this.drawBall(ctx, sim.ball.x, sim.ball.y, groundY, scale, sim.ballSpin);

    // 15. Front goal post & crossbar (foreground overlap)
    this.drawGoalFront(ctx, goalX, goalTopY, goalH, scale, clockSec);

    // 16. Flat geometric contact burst wedges (zero blur/glow)
    if (sim.impactBurst) {
      this.drawImpactBurst(ctx, sim.impactBurst, scale);
    }

    // 17. Krillion flat hard-edged confetti strips (opaque matte rectangles, zero sparkles/glow)
    if (this.mode === 'krillion' && this.confettiStartSec >= 0) {
      this.drawFlatConfetti(ctx, g, clockSec - this.confettiStartSec);
    }

    // Unused variable guard for clean lint
    void pitchLeft;
    void pitchRight;

    ctx.restore();
  }

  private evaluateAnimation(
    clockSec: number,
    t: number,
    g: PitchGeometry,
  ): {
    striker: Pose;
    keeper: KeeperPose;
    referee: RefereePose;
    linesman: LinesmanPose;
    wall: WallPose;
    ball: Vec2;
    ballSpin: number;
    showTrail: boolean;
    trailColor: string;
    speedStreaks: boolean;
    varLineProgress: number;
    varLineX: number;
    impactBurst: ImpactBurst | null;
    slideActive: boolean;
  } {
    const { px, groundY, goalX, goalW, goalTopY, goalH, scale } = g;
    const ballR = 6.5 * scale;
    const restBallY = groundY - ballR;

    const striker: Pose = {
      x: 0.34,
      yOffset: 0,
      torsoLean: 0.06,
      bodyRoll: 0,
      kickThigh: 0.14,
      kickKnee: -0.14,
      plantThigh: -0.14,
      plantKnee: -0.1,
      frontArm: -0.25,
      frontElbow: 0.45,
      backArm: 0.28,
      backElbow: 0.35,
      slideBlend: 0,
    };

    const keeper: KeeperPose = {
      x: 0.805,
      yOffset: 0,
      diveAngle: 0,
      armReach: 0.35,
    };

    const referee: RefereePose = {
      visible: false,
      x: 0.1,
      stridePhase: 0,
      cardLift: 0,
    };

    const linesman: LinesmanPose = {
      visible: false,
      x: 0.56,
      flagRaise: 0,
    };

    const wall: WallPose = {
      visible: false,
      x: 0.62,
      jumpOffset: 0,
    };

    // Pixel-anchored ball position relative to striker plant foot (never stretches away on wide screens)
    const anchoredBall = (strikerNx: number, dxFactor = 18): Vec2 => ({
      x: px(strikerNx) + dxFactor * scale,
      y: restBallY,
    });

    let ball: Vec2 = anchoredBall(striker.x, 19);
    let ballSpin = 0;
    let showTrail = false;
    let trailColor = 'rgba(243, 242, 238, 0.45)';
    let speedStreaks = false;
    let varLineProgress = 0;
    let varLineX = 0.52;
    let impactBurst: ImpactBurst | null = null;
    let slideActive = false;

    /* -------------------- IDLE & MATCH TENSION STATES -------------------- */
    if (this.mode === 'idle') {
      if (this.tension === 'preview') {
        const settle = Math.sin(clockSec * 3.2);
        striker.x = 0.335 + settle * 0.004;
        striker.yOffset = Math.max(0, Math.sin(clockSec * 4.4)) * 1.6;
        striker.torsoLean = 0.16;
        striker.kickThigh = 0.22 + settle * 0.05;
        striker.kickKnee = -0.22;
        striker.frontArm = -0.35;
        striker.backArm = 0.35;
        keeper.x = 0.805 + Math.sin(clockSec * 2.4) * 0.008;
        keeper.yOffset = Math.abs(Math.sin(clockSec * 4.8)) * 2.0;
        keeper.armReach = 0.48 + Math.sin(clockSec * 6) * 0.06;
        ball = anchoredBall(0.34, 19);
      } else if (this.tension === 'urgent') {
        const bounce = Math.abs(Math.sin(clockSec * 7.5));
        striker.x = 0.34;
        striker.yOffset = bounce * 2.8;
        striker.torsoLean = 0.28;
        striker.kickThigh = 0.26 + Math.sin(clockSec * 7.5) * 0.1;
        striker.kickKnee = -0.38;
        striker.plantThigh = -0.24;
        striker.plantKnee = -0.34;
        striker.frontArm = -0.55;
        striker.frontElbow = 0.85;
        striker.backArm = 0.55;
        striker.backElbow = 0.85;
        keeper.x = 0.805 + Math.sin(clockSec * 5.2) * 0.012;
        keeper.yOffset = Math.abs(Math.sin(clockSec * 7.5)) * 3.2;
        keeper.armReach = 0.6;
        ball = anchoredBall(0.34, 18);
      } else if (this.tension === 'answering') {
        const pulse = Math.sin(clockSec * 3.8);
        striker.yOffset = Math.max(0, pulse) * 2.0;
        striker.torsoLean = 0.14;
        striker.kickThigh = 0.18 + pulse * 0.09;
        striker.kickKnee = -0.24;
        striker.frontArm = -0.34 + pulse * 0.08;
        striker.backArm = 0.32 - pulse * 0.08;
        keeper.x = 0.805 + Math.sin(clockSec * 2.8) * 0.01;
        keeper.yOffset = Math.abs(Math.sin(clockSec * 5.2)) * 2.2;
        ball = anchoredBall(0.34, 19);
      } else {
        const bob = Math.sin(clockSec * 2.4);
        striker.yOffset = Math.max(0, bob) * 1.4;
        striker.kickThigh = 0.15 + bob * 0.06;
        striker.kickKnee = -0.14;
        striker.frontArm = -0.25 + bob * 0.05;
        keeper.x = 0.805 + Math.sin(clockSec * 1.9) * 0.008;
        keeper.yOffset = Math.abs(Math.sin(clockSec * 3.8)) * 1.5;
        ball = anchoredBall(0.34, 19);
      }

      return {
        striker,
        keeper,
        referee,
        linesman,
        wall,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        speedStreaks,
        varLineProgress,
        varLineX,
        impactBurst,
        slideActive,
      };
    }

    /* -------------------- MID-ROUND WRONG GUESS -------------------- */
    if (this.mode === 'wrong') {
      const strikeNx = 0.36;
      const ballOrigin = anchoredBall(strikeNx, 18);
      const resetT = clamp((t - 0.92) / 0.26, 0, 1);

      if (t < 0.16) {
        const wT = easeOutCubic(t / 0.16);
        striker.x = lerp(0.34, strikeNx, wT);
        striker.torsoLean = lerp(0.06, -0.1, wT);
        striker.kickThigh = lerp(0.14, -0.58, wT);
        striker.kickKnee = lerp(-0.14, -1.15, wT);
        striker.frontArm = lerp(-0.25, -0.7, wT);
        striker.backArm = lerp(0.28, 0.72, wT);
        ball = ballOrigin;
      } else if (t < 0.92) {
        const followT = easeOutCubic(clamp((t - 0.16) / 0.2, 0, 1));
        striker.x = strikeNx;
        striker.torsoLean = lerp(-0.1, 0.24, followT);
        striker.kickThigh = lerp(-0.58, 0.86, followT);
        striker.kickKnee = lerp(-1.15, -0.08, followT);
        striker.frontArm = -0.6;
        striker.backArm = 0.65;
      } else {
        // Smooth glide back to idle stance (no abrupt snap)
        const r = easeInOutQuad(resetT);
        striker.x = lerp(strikeNx, 0.34, r);
        striker.torsoLean = lerp(0.24, 0.06, r);
        striker.kickThigh = lerp(0.86, 0.14, r);
        striker.kickKnee = lerp(-0.08, -0.14, r);
      }

      if (this.wrongVariant === 0) {
        // Variant A: Snappy clank off the woodwork (front post/bar) and rebound out
        const postPt = { x: goalX - 2 * scale, y: goalTopY + 10 * scale };
        if (t >= 0.16 && t < 0.44) {
          const fT = clamp((t - 0.16) / 0.28, 0, 1);
          const mid = { x: lerp(ballOrigin.x, postPt.x, 0.52), y: goalTopY - 12 * scale };
          ball = quadBezier(ballOrigin, mid, postPt, fT);
          ballSpin = fT * 18;
        } else if (t >= 0.44) {
          if (!this.impactFired.bar) {
            this.impactFired.bar = true;
            this.crossbarShake = 0.85;
            this.triggerCameraShake(2.4);
          }
          const rebT = clamp((t - 0.44) / 0.5, 0, 1);
          const reboundEnd = { x: px(0.56), y: restBallY };
          const rebApex = { x: px(0.68), y: goalTopY - 20 * scale };
          if (t < 0.94) {
            ball = quadBezier(postPt, rebApex, reboundEnd, easeOutCubic(rebT));
            ballSpin = 18 - rebT * 14;
          } else {
            ball = { x: lerp(reboundEnd.x, anchoredBall(0.34, 19).x, easeInOutQuad(resetT)), y: restBallY };
          }
          if (t < 0.62) {
            impactBurst = {
              x: postPt.x,
              y: postPt.y,
              color: '#f8fafc',
              progress: clamp((t - 0.44) / 0.18, 0, 1),
              kind: 'bar',
            };
          }
        }
      } else {
        // Variant B: Casual one-handed keeper pluck right into outstretched glove
        const catchPt = { x: px(keeper.x) - 14 * scale, y: groundY - 60 * scale };
        if (t >= 0.16 && t < 0.46) {
          const fT = clamp((t - 0.16) / 0.3, 0, 1);
          const mid = { x: lerp(ballOrigin.x, catchPt.x, 0.5), y: groundY - 72 * scale };
          ball = quadBezier(ballOrigin, mid, catchPt, easeOutCubic(fT));
          ballSpin = fT * 10;
          keeper.armReach = lerp(0.35, 0.92, fT);
        } else if (t >= 0.46 && t < 0.92) {
          keeper.armReach = 0.92;
          keeper.holdingBall = true;
          ball = catchPt;
        } else if (t >= 0.92) {
          keeper.armReach = lerp(0.92, 0.35, resetT);
          ball = {
            x: lerp(catchPt.x, anchoredBall(0.34, 19).x, easeInOutQuad(resetT)),
            y: lerp(catchPt.y, restBallY, easeInOutQuad(resetT)),
          };
        }
      }

      return {
        striker,
        keeper,
        referee,
        linesman,
        wall,
        ball,
        ballSpin,
        showTrail: false,
        trailColor,
        speedStreaks,
        varLineProgress,
        varLineX,
        impactBurst,
        slideActive,
      };
    }

    /* -------------------- OFFSIDE ('miss') -------------------- */
    if (this.mode === 'miss') {
      // Striker sprints past the offside line and lashes it into the net / wide —
      // linesman snaps checkered flag up, dashed red VAR line drops, striker puts hands on head!
      const strikeNx = 0.55;
      const ballOrigin = anchoredBall(strikeNx, 18);
      varLineX = 0.51;
      linesman.visible = true;
      linesman.x = 0.51;

      if (t < 0.26) {
        const wT = easeOutCubic(t / 0.26);
        striker.x = lerp(0.46, strikeNx, wT);
        striker.torsoLean = lerp(0.16, -0.14, wT);
        striker.kickThigh = lerp(0.2, -0.68, wT);
        striker.kickKnee = lerp(-0.2, -1.25, wT);
        striker.frontArm = -0.65;
        striker.backArm = 0.72;
        ball = ballOrigin;
      } else if (t < 0.58) {
        const sT = easeOutCubic(clamp((t - 0.26) / 0.18, 0, 1));
        striker.x = strikeNx;
        striker.torsoLean = lerp(-0.14, 0.22, sT);
        striker.kickThigh = lerp(-0.68, 0.96, sT);
        striker.kickKnee = lerp(-1.25, -0.05, sT);
        striker.frontArm = -0.78;
        striker.backArm = 0.8;
      } else {
        // Despair: hands on head, shoulders sagged
        const dT = easeOutCubic(clamp((t - 0.58) / 0.24, 0, 1));
        striker.x = strikeNx;
        striker.torsoLean = lerp(0.22, 0.12, dT);
        striker.kickThigh = lerp(0.96, 0.12, dT);
        striker.kickKnee = lerp(-0.05, -0.14, dT);
        striker.plantThigh = -0.12;
        striker.handsOnHead = dT > 0.35;
      }

      if (t >= 0.28) {
        const flightT = clamp((t - 0.28) / 0.75, 0, 1);
        const p1 = { x: px(0.72), y: goalTopY - 48 * scale };
        const p2 = { x: goalX + goalW + 76 * scale, y: goalTopY - 72 * scale };
        ball = quadBezier(ballOrigin, p1, p2, easeOutCubic(flightT));
        ballSpin = flightT * 18;
        this.recordTrail(ball, flightT);
        showTrail = true;
        trailColor = 'rgba(239, 68, 68, 0.78)';
      }

      linesman.flagRaise = easeOutCubic(clamp((t - 0.32) / 0.22, 0, 1));
      varLineProgress = easeOutCubic(clamp((t - 0.36) / 0.28, 0, 1));

      return {
        striker,
        keeper,
        referee,
        linesman,
        wall,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        speedStreaks,
        varLineProgress,
        varLineX,
        impactBurst,
        slideActive,
      };
    }

    /* -------------------- TAP-IN (100m) — DEADPAN COMEDY -------------------- */
    if (this.mode === 'tap-in') {
      const ballWaitX = goalX - 10 * scale;
      const strikerStopNx = clamp((ballWaitX - 18 * scale - g.pitchLeft) / g.pitchW, 0.68, 0.82);
      // Keeper already slumped sitting well off to the side (pixel-safe clearance on all widths!)
      keeper.x = clamp(strikerStopNx - (58 * scale) / g.pitchW, 0.48, 0.68);
      keeper.slumped = true;
      keeper.diveAngle = 0;

      if (t < 0.56) {
        // Casual stroll to the 1-yard line
        const walkT = easeInOutQuad(t / 0.56);
        striker.x = lerp(0.56, strikerStopNx, walkT);
        const stride = Math.sin(t * 9.5) * 0.34;
        striker.kickThigh = stride;
        striker.kickKnee = -Math.max(0, -stride) * 0.9 - 0.12;
        striker.plantThigh = -stride;
        striker.plantKnee = -Math.max(0, stride) * 0.9 - 0.12;
        striker.frontArm = -stride * 0.55;
        striker.backArm = stride * 0.55;
        striker.yOffset = Math.abs(Math.sin(t * 9.5)) * 1.8;
        ball = { x: ballWaitX, y: restBallY };
      } else if (t < 1.02) {
        // Comedic deadpan half-second pause right over the ball
        striker.x = strikerStopNx;
        striker.torsoLean = 0.04;
        striker.kickThigh = 0.12;
        striker.kickKnee = -0.1;
        striker.plantThigh = -0.1;
        striker.frontArm = -0.12;
        striker.backArm = 0.12;
        ball = { x: ballWaitX, y: restBallY };
      } else {
        // Lazy minimal toe-poke, glacial trickle barely over the line, then deadpan shrug
        const pokeT = clamp((t - 1.02) / 0.2, 0, 1);
        const rollT = easeOutCubic(clamp((t - 1.08) / 0.92, 0, 1));
        striker.x = strikerStopNx;
        striker.torsoLean = 0.08;
        if (t < 1.32) {
          striker.kickThigh = lerp(0.12, 0.38, pokeT);
          striker.kickKnee = -0.12;
        } else {
          const settle = clamp((t - 1.32) / 0.22, 0, 1);
          striker.kickThigh = lerp(0.38, 0.12, settle);
          striker.kickKnee = -0.12;
          striker.shrug = settle > 0.35;
        }
        ball = {
          x: lerp(ballWaitX, goalX + goalW * 0.32, rollT),
          y: restBallY,
        };
        ballSpin = rollT * 2.4;
      }

      return {
        striker,
        keeper,
        referee,
        linesman,
        wall,
        ball,
        ballSpin,
        showTrail: false,
        trailColor,
        speedStreaks,
        varLineProgress,
        varLineX,
        impactBurst,
        slideActive,
      };
    }

    /* -------------------- TOO CLEVER (150m) — PANENKA + SPRINTING REF YELLOW CARD -------------------- */
    if (this.mode === 'too-clever') {
      const strikeNx = 0.56;
      const ballOrigin = anchoredBall(strikeNx, 18);

      if (t < 0.36) {
        // Cheeky stutter-step approach
        const runT = t / 0.36;
        const stutter = runT > 0.45 && runT < 0.7 ? 0.45 + (runT - 0.45) * 0.25 : runT;
        striker.x = lerp(0.46, strikeNx, easeOutCubic(stutter));
        striker.torsoLean = 0.12;
        striker.kickThigh = lerp(0.18, -0.52, runT);
        striker.kickKnee = lerp(-0.15, -1.05, runT);
        striker.yOffset = runT > 0.45 && runT < 0.7 ? Math.sin(((runT - 0.45) / 0.25) * Math.PI) * 5 : 0;
        ball = ballOrigin;
      } else {
        const chipT = easeOutCubic(clamp((t - 0.36) / 0.22, 0, 1));
        striker.x = strikeNx;
        striker.torsoLean = lerp(0.12, -0.22, chipT);
        striker.kickThigh = lerp(-0.52, 0.72, chipT);
        striker.kickKnee = lerp(-1.05, -0.08, chipT);
        striker.frontArm = -0.55;
        striker.backArm = 0.55;

        if (t > 1.12) {
          // Arms drop sheepishly when ref flashes the yellow card
          const pT = clamp((t - 1.12) / 0.22, 0, 1);
          striker.torsoLean = lerp(-0.22, 0.04, pT);
          striker.kickThigh = lerp(0.72, 0.12, pT);
          striker.shrug = pT > 0.4;
        }
      }

      if (t >= 0.4) {
        const arcT = clamp((t - 0.4) / 0.92, 0, 1);
        const dropPt = { x: goalX + goalW * 0.36, y: restBallY };
        const apex = { x: lerp(ballOrigin.x, dropPt.x, 0.5), y: goalTopY - 46 * scale };
        if (arcT < 1) {
          ball = quadBezier(ballOrigin, apex, dropPt, easeInOutQuad(arcT));
          ballSpin = -arcT * 7;
          this.recordTrail(ball, arcT);
        } else {
          // Cheeky double-bounce inside the goal
          const bT = clamp((t - 1.32) / 0.52, 0, 1);
          const x = lerp(dropPt.x, goalX + goalW * 0.64, easeOutCubic(bT));
          const bounceY =
            bT < 0.55
              ? restBallY - Math.sin((bT / 0.55) * Math.PI) * 18 * scale
              : restBallY - Math.sin(((bT - 0.55) / 0.45) * Math.PI) * 6 * scale;
          ball = { x, y: bounceY };
          ballSpin = -7 - bT * 4;
          if (!this.impactFired.net && bT > 0.2) {
            this.impactFired.net = true;
            this.netImpactNormY = 0.82;
            this.netRipple = 0.32;
          }
        }
        showTrail = true;
        trailColor = 'rgba(250, 204, 21, 0.85)';
      }

      // Keeper dives early the wrong way
      const diveT = easeOutCubic(clamp((t - 0.44) / 0.52, 0, 1));
      keeper.diveAngle = lerp(0, -1.35, diveT);
      keeper.yOffset = Math.sin(diveT * Math.PI) * 14;
      keeper.armReach = 0.85;

      // Illustrated referee sprints in from the left and brandishes yellow card in striker's face!
      if (t >= 0.58) {
        referee.visible = true;
        const refRun = easeOutCubic(clamp((t - 0.58) / 0.46, 0, 1));
        const refStopNx = clamp(strikeNx - (46 * scale) / g.pitchW, 0.18, strikeNx - 0.05);
        referee.x = lerp(0.14, refStopNx, refRun);
        referee.stridePhase = refRun < 0.96 ? t * 18 : 0;
        referee.cardLift = easeOutCubic(clamp((t - 0.96) / 0.24, 0, 1));
      }

      return {
        striker,
        keeper,
        referee,
        linesman,
        wall,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        speedStreaks,
        varLineProgress,
        varLineX,
        impactBurst,
        slideActive,
      };
    }

    /* -------------------- SQUAD PLAYER (300m) — CLINICAL BOTTOM CORNER -------------------- */
    if (this.mode === 'squad') {
      const strikeNx = 0.55;
      const ballOrigin = anchoredBall(strikeNx, 18);

      if (t < 0.3) {
        const runT = easeOutCubic(t / 0.3);
        striker.x = lerp(0.45, strikeNx, runT);
        striker.torsoLean = lerp(0.14, -0.06, runT);
        striker.kickThigh = lerp(0.2, -0.68, runT);
        striker.kickKnee = lerp(-0.16, -1.25, runT);
        striker.frontArm = -0.65;
        striker.backArm = 0.72;
        ball = ballOrigin;
      } else {
        const sT = easeOutCubic(clamp((t - 0.3) / 0.18, 0, 1));
        striker.x = strikeNx;
        striker.torsoLean = lerp(-0.06, 0.28, sT);
        striker.kickThigh = lerp(-0.68, 0.96, sT);
        striker.kickKnee = lerp(-1.25, -0.05, sT);
        striker.frontArm = -0.7;
        striker.backArm = 0.76;
      }

      const netHitPt = { x: goalX + goalW * 0.76, y: restBallY - 8 * scale };
      if (t >= 0.32) {
        const fT = clamp((t - 0.32) / 0.42, 0, 1);
        if (fT < 1) {
          const p1 = { x: lerp(ballOrigin.x, netHitPt.x, 0.52), y: groundY - 18 * scale };
          ball = quadBezier(ballOrigin, p1, netHitPt, easeOutCubic(fT));
          ballSpin = fT * 18;
          this.recordTrail(ball, fT);
        } else {
          if (!this.impactFired.net) {
            this.impactFired.net = true;
            this.netImpactNormY = 0.86;
            this.netRipple = 0.58;
          }
          const dropT = clamp((t - 0.74) / 0.5, 0, 1);
          ball = evaluateNetDrop(netHitPt, goalX + goalW * 0.62, restBallY, dropT);
          ballSpin = 18 + dropT * 4;
        }
        showTrail = true;
        trailColor = 'rgba(34, 197, 94, 0.85)';
      }

      const diveT = easeOutCubic(clamp((t - 0.38) / 0.48, 0, 1));
      keeper.diveAngle = lerp(0, 1.38, diveT);
      keeper.x = lerp(0.805, 0.82, diveT);
      keeper.yOffset = Math.sin(diveT * Math.PI) * 11;
      keeper.armReach = 0.85;

      return {
        striker,
        keeper,
        referee,
        linesman,
        wall,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        speedStreaks,
        varLineProgress,
        varLineX,
        impactBurst,
        slideActive,
      };
    }

    /* -------------------- CULT HERO (600m) — CURLER OVER 2-MAN DEFENSIVE WALL -------------------- */
    if (this.mode === 'cult-hero') {
      const strikeNx = 0.41;
      const ballOrigin = anchoredBall(strikeNx, 18);

      wall.visible = true;
      wall.x = 0.61;
      // Defensive wall jumps slightly too late!
      const wallJumpT = clamp((t - 0.44) / 0.46, 0, 1);
      wall.jumpOffset = Math.sin(wallJumpT * Math.PI) * 18;

      if (t < 0.34) {
        const runT = easeOutCubic(t / 0.34);
        striker.x = lerp(0.3, strikeNx, runT);
        striker.torsoLean = lerp(0.14, -0.14, runT);
        striker.kickThigh = lerp(0.16, -0.78, runT);
        striker.kickKnee = lerp(-0.18, -1.32, runT);
        striker.frontArm = -0.85;
        striker.backArm = 0.85;
        ball = ballOrigin;
      } else {
        const sT = easeOutCubic(clamp((t - 0.34) / 0.2, 0, 1));
        striker.x = t < 1.05 ? strikeNx : lerp(strikeNx, 0.46, easeOutCubic(clamp((t - 1.05) / 0.6, 0, 1)));
        striker.torsoLean = t < 1.05 ? lerp(-0.14, -0.22, sT) : 0.08;
        striker.kickThigh = t < 1.05 ? lerp(-0.78, 1.08, sT) : Math.sin(t * 10) * 0.25;
        striker.kickKnee = t < 1.05 ? lerp(-1.32, -0.04, sT) : -0.25;
        // Fist-pump celebration after goal hits
        striker.frontArm = t > 1.0 ? -2.45 : -0.9;
        striker.frontElbow = t > 1.0 ? 0.65 : 0.3;
        striker.backArm = 0.82;
      }

      const netHitPt = { x: goalX + goalW * 0.78, y: goalTopY + goalH * 0.22 };
      if (t >= 0.34) {
        if (t < 0.5) {
          impactBurst = {
            x: ballOrigin.x,
            y: ballOrigin.y,
            color: '#38bdf8',
            progress: clamp((t - 0.34) / 0.16, 0, 1),
            kind: 'strike',
          };
        }
        const fT = clamp((t - 0.34) / 0.6, 0, 1);
        if (fT < 1) {
          const p1 = { x: px(0.64), y: goalTopY - 46 * scale };
          ball = quadBezier(ballOrigin, p1, netHitPt, easeOutCubic(fT));
          ballSpin = fT * 24;
          this.recordTrail(ball, fT);
        } else {
          if (!this.impactFired.net) {
            this.impactFired.net = true;
            this.netImpactNormY = 0.22;
            this.netRipple = 0.82;
            this.triggerCameraShake(2.2);
          }
          const dropT = clamp((t - 0.94) / 0.68, 0, 1);
          ball = evaluateNetDrop(netHitPt, goalX + goalW * 0.64, restBallY, dropT);
          ballSpin = 24 + dropT * 6;
        }
        showTrail = true;
        trailColor = 'rgba(56, 189, 248, 0.88)';
      }

      const diveT = easeOutCubic(clamp((t - 0.46) / 0.52, 0, 1));
      keeper.diveAngle = lerp(0, 1.24, diveT);
      keeper.yOffset = Math.sin(diveT * Math.PI) * 32;
      keeper.armReach = 1.0;

      return {
        striker,
        keeper,
        referee,
        linesman,
        wall,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        speedStreaks,
        varLineProgress,
        varLineX,
        impactBurst,
        slideActive,
      };
    }

    /* -------------------- DEEP CUT (850m) — 30-YD HALF-VOLLEY OFF UNDERSIDE OF CROSSBAR -------------------- */
    if (this.mode === 'deep-cut') {
      // 45ms crisp hit-stop right at boot contact (t = 0.38s)!
      const hs = mapHitStop(t, 0.38, 0.045);
      const st = hs.simT;
      const strikeNx = 0.28;
      const strikePt = { x: px(strikeNx) + 19 * scale, y: groundY - 22 * scale };
      const barHit = { x: goalX + 6 * scale, y: goalTopY + 6 * scale };
      const turfBouncePt = { x: goalX + goalW * 0.38, y: restBallY };
      const netHitPt = { x: goalX + goalW * 0.78, y: goalTopY + goalH * 0.42 };

      if (st < 0.38) {
        const hopT = easeOutCubic(st / 0.38);
        striker.x = lerp(0.18, strikeNx, hopT);
        striker.yOffset = Math.sin(hopT * Math.PI * 0.8) * 14;
        striker.torsoLean = lerp(0.06, -0.34, hopT);
        striker.kickThigh = lerp(0.15, -0.88, hopT);
        striker.kickKnee = lerp(-0.15, -1.35, hopT);
        striker.frontArm = -0.95;
        striker.backArm = 0.95;
        const pop = Math.sin(hopT * Math.PI * 0.5);
        ball = { x: strikePt.x, y: lerp(restBallY, strikePt.y, pop) };
      } else {
        const sT = easeOutCubic(clamp((st - 0.38) / 0.16, 0, 1));
        striker.x = strikeNx;
        striker.yOffset = lerp(11, 0, clamp((st - 0.38) / 0.2, 0, 1));
        striker.torsoLean = lerp(-0.34, -0.22, sT);
        striker.kickThigh = lerp(-0.88, 1.24, sT);
        striker.kickKnee = lerp(-1.35, -0.04, sT);
        striker.frontArm = -1.1;
        striker.backArm = 1.05;
      }

      if (hs.inHitStop || (t >= 0.38 && t < 0.56)) {
        impactBurst = {
          x: strikePt.x,
          y: strikePt.y,
          color: '#a855f7',
          progress: clamp((t - 0.38) / 0.18, 0, 1),
          kind: 'strike',
        };
      }

      if (st >= 0.38) {
        if (st < 0.8) {
          const leg1 = clamp((st - 0.38) / 0.42, 0, 1);
          const p1 = { x: px(0.58), y: goalTopY - 12 * scale };
          ball = quadBezier(strikePt, p1, barHit, leg1);
          ballSpin = leg1 * 28;
          this.recordTrail(ball, leg1 * 0.7);
          speedStreaks = true;
        } else if (st < 0.96) {
          // Smash down off underside of crossbar to turf!
          if (!this.impactFired.bar) {
            this.impactFired.bar = true;
            this.crossbarShake = 1.0;
            this.triggerCameraShake(4.2);
          }
          const leg2 = clamp((st - 0.8) / 0.16, 0, 1);
          ball = {
            x: lerp(barHit.x, turfBouncePt.x, leg2),
            y: lerp(barHit.y, turfBouncePt.y, leg2),
          };
          ballSpin = 28 + leg2 * 8;
          this.recordTrail(ball, 0.7 + leg2 * 0.15);
          impactBurst = {
            x: barHit.x,
            y: barHit.y,
            color: '#f8fafc',
            progress: clamp((st - 0.8) / 0.18, 0, 1),
            kind: 'bar',
          };
        } else if (st < 1.14) {
          // Bounce up into the back net!
          const leg3 = clamp((st - 0.96) / 0.18, 0, 1);
          ball = {
            x: lerp(turfBouncePt.x, netHitPt.x, easeOutCubic(leg3)),
            y: lerp(turfBouncePt.y, netHitPt.y, easeOutCubic(leg3)),
          };
          ballSpin = 36 + leg3 * 6;
          this.recordTrail(ball, 0.85 + leg3 * 0.15);
        } else {
          if (!this.impactFired.net) {
            this.impactFired.net = true;
            this.netImpactNormY = 0.42;
            this.netRipple = 0.92;
          }
          const dropT = clamp((st - 1.14) / 0.62, 0, 1);
          ball = evaluateNetDrop(netHitPt, goalX + goalW * 0.66, restBallY, dropT);
          ballSpin = 42 + dropT * 4;
        }
        showTrail = true;
        trailColor = 'rgba(168, 85, 247, 0.92)';
      }

      const diveT = easeOutCubic(clamp((st - 0.44) / 0.48, 0, 1));
      keeper.diveAngle = lerp(0, 1.18, diveT);
      keeper.yOffset = Math.sin(diveT * Math.PI) * 40;
      keeper.armReach = 1.05;
      if (st > 1.02) {
        keeper.turfSlam = clamp((st - 1.02) / 0.35, 0, 1);
      }

      return {
        striker,
        keeper,
        referee,
        linesman,
        wall,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        speedStreaks,
        varLineProgress,
        varLineX,
        impactBurst,
        slideActive,
      };
    }

    /* -------------------- ONE IN A KRILLION (1000m) — OVERHEAD SCISSOR BICYCLE KICK + KNEE SLIDE -------------------- */
    // 65ms hit-stop freeze frame right at overhead boot-to-ball contact (t = 0.48s)!
    const hs = mapHitStop(t, 0.48, 0.065);
    const st = hs.simT;
    const strikeNx = 0.35;
    // Verified overhead foot world contact position:
    // hipY = groundY - (29 + 38) * scale = groundY - 67 * scale
    // with bodyRoll = -2.05, kickThigh = +0.55, kickKnee = -0.08 -> boot is at (+16*scale, -24*scale) from hip!
    const kickOrigin = { x: px(strikeNx) + 18 * scale, y: groundY - 91 * scale };
    const netHitPt = { x: goalX + goalW * 0.84, y: goalTopY + goalH * 0.15 };

    if (st < 0.48) {
      const leapT = clamp(st / 0.48, 0, 1);
      const easeLeap = easeInOutQuad(leapT);
      striker.x = lerp(0.29, strikeNx, leapT);
      striker.yOffset = Math.sin(leapT * Math.PI * 0.56) * 38;
      striker.bodyRoll = lerp(0, -2.05, easeLeap);
      striker.torsoLean = 0;
      // Scissor whip: kicking leg snaps forward-overhead right onto ball while off-leg scissors down-right
      striker.kickThigh = lerp(-0.55, 0.55, easeOutCubic(leapT));
      striker.kickKnee = lerp(-1.1, -0.08, easeOutCubic(leapT));
      striker.plantThigh = lerp(0.35, -0.65, easeOutCubic(leapT));
      striker.plantKnee = lerp(-0.2, -0.45, leapT);
      striker.frontArm = -1.0;
      striker.backArm = 1.05;

      const lobStart = { x: px(0.11), y: groundY - 22 * scale };
      const lobApex = { x: px(0.23), y: groundY - 122 * scale };
      ball = quadBezier(lobStart, lobApex, kickOrigin, leapT);
      ballSpin = leapT * 9;
    } else {
      // Smooth landing -> driving stride -> silky knee slide with turf spray!
      if (st < 0.86) {
        const landT = clamp((st - 0.48) / 0.38, 0, 1);
        striker.x = lerp(strikeNx, 0.4, easeOutCubic(landT));
        striker.yOffset = lerp(37, 0, easeInOutQuad(landT));
        striker.bodyRoll = lerp(-2.05, 0, easeOutCubic(landT));
        striker.torsoLean = lerp(0, 0.18, landT);
        striker.kickThigh = lerp(0.55, 0.25, landT);
        striker.kickKnee = lerp(-0.08, -0.25, landT);
        striker.plantThigh = lerp(-0.65, -0.22, landT);
        striker.plantKnee = lerp(-0.45, -0.22, landT);
        striker.frontArm = lerp(-1.0, -0.5, landT);
        striker.backArm = lerp(1.05, 0.5, landT);
      } else {
        const slideT = easeOutCubic(clamp((st - 0.86) / 0.9, 0, 1));
        const blend = easeOutCubic(clamp((st - 0.86) / 0.16, 0, 1));
        striker.x = lerp(0.4, 0.57, slideT);
        striker.yOffset = 0;
        striker.bodyRoll = 0;
        striker.torsoLean = lerp(0.18, -0.22, blend);
        striker.slideBlend = blend;
        striker.frontArm = lerp(-0.5, -1.55, blend);
        striker.frontElbow = 0.2;
        striker.backArm = lerp(0.5, 1.55, blend);
        striker.backElbow = 0.2;
        slideActive = st < 1.72;
      }

      const fT = clamp((st - 0.48) / 0.52, 0, 1);
      if (fT < 1) {
        const p1 = { x: px(0.62), y: goalTopY - 52 * scale };
        ball = quadBezier(kickOrigin, p1, netHitPt, easeOutCubic(fT));
        ballSpin = 9 + fT * 34;
        this.recordTrail(ball, fT);
        speedStreaks = true;
      } else {
        if (!this.impactFired.net) {
          this.impactFired.net = true;
          this.netImpactNormY = 0.15;
          this.netRipple = 1.0;
          this.triggerCameraShake(6.0);
          this.confettiStartSec = clockSec;
        }
        const dropT = clamp((st - 1.0) / 0.72, 0, 1);
        ball = evaluateNetDrop(netHitPt, goalX + goalW * 0.68, restBallY, dropT);
        ballSpin = 43 + dropT * 6;
      }
      showTrail = true;
      trailColor = 'rgba(0, 229, 195, 0.95)';
    }

    if (hs.inHitStop || (t >= 0.48 && t < 0.74)) {
      impactBurst = {
        x: kickOrigin.x,
        y: kickOrigin.y,
        color: '#00e5c3',
        progress: clamp((t - 0.48) / 0.26, 0, 1),
        kind: 'krillion',
      };
    }

    const diveT = easeOutCubic(clamp((st - 0.54) / 0.5, 0, 1));
    keeper.diveAngle = lerp(0, 1.32, diveT);
    keeper.yOffset = Math.sin(diveT * Math.PI) * 46;
    keeper.armReach = 1.12;

    return {
      striker,
      keeper,
      referee,
      linesman,
      wall,
      ball,
      ballSpin,
      showTrail,
      trailColor,
      speedStreaks,
      varLineProgress,
      varLineX,
      impactBurst,
      slideActive,
    };
  }

  private recordTrail(pt: Vec2, progress: number): void {
    if (progress <= 0.02) {
      this.trailPoints = [{ x: pt.x, y: pt.y }];
      return;
    }
    const last = this.trailPoints[this.trailPoints.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 6) {
      this.trailPoints.push({ x: pt.x, y: pt.y });
      if (this.trailPoints.length > 56) {
        this.trailPoints.shift();
      }
    }
  }

  private drawPitchMarkings(ctx: CanvasRenderingContext2D, g: PitchGeometry, clockSec: number): void {
    const { w, horizonY, groundY, scale, pitchLeft, pitchRight, px, goalX } = g;

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = Math.max(1.5, 2 * scale * 0.85);

    // Far touchline along horizon
    ctx.beginPath();
    ctx.moveTo(-16, horizonY);
    ctx.lineTo(w + 16, horizonY);
    ctx.stroke();

    // Subtle foreground chalk baseline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.beginPath();
    ctx.moveTo(pitchLeft - 24, groundY + 1);
    ctx.lineTo(pitchRight + 24, groundY + 1);
    ctx.stroke();

    // Penalty box perspective chalk lines
    const boxLeft = px(0.52);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.beginPath();
    ctx.moveTo(boxLeft, horizonY + 14 * scale);
    ctx.lineTo(goalX + 8 * scale, horizonY + 14 * scale);
    ctx.moveTo(boxLeft, horizonY + 14 * scale);
    ctx.lineTo(boxLeft - 26 * scale, groundY + 14 * scale);
    ctx.stroke();

    // Penalty spot
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.ellipse(px(0.64), groundY + 2.5 * scale, 4.5 * scale, 2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp flat corner flag fluttering gently near right touchline corner
    const cfX = goalX + 10 * scale;
    const cfY = horizonY + 2;
    const flutter = Math.sin(clockSec * 5.2) * 2.5 * scale;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cfX, cfY);
    ctx.lineTo(cfX, cfY - 18 * scale);
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(cfX, cfY - 18 * scale);
    ctx.lineTo(cfX + 11 * scale, cfY - 14.5 * scale + flutter * 0.4);
    ctx.lineTo(cfX, cfY - 11 * scale);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  private drawStadium(ctx: CanvasRenderingContext2D, g: PitchGeometry, clockSec: number, t: number): void {
    const { w, horizonY, scale, pitchLeft, pitchW } = g;
    const standH = Math.round(58 * clamp(scale, 0.9, 1.25));
    const fasciaH = Math.round(15 * clamp(scale, 0.9, 1.2));
    const roofY = horizonY - standH;

    ctx.save();

    // Back grandstand silhouette
    ctx.fillStyle = '#141c25';
    ctx.beginPath();
    ctx.moveTo(-16, horizonY);
    ctx.lineTo(-16, horizonY - standH * 0.68);
    ctx.lineTo(w * 0.1, roofY);
    ctx.lineTo(w * 0.9, roofY);
    ctx.lineTo(w + 16, horizonY - standH * 0.68);
    ctx.lineTo(w + 16, horizonY);
    ctx.closePath();
    ctx.fill();

    // Upper roof canopy trim
    ctx.fillStyle = '#1d2936';
    ctx.fillRect(w * 0.1, roofY, w * 0.8, 5);

    // Subtle terraced tier bands
    ctx.fillStyle = '#111820';
    ctx.fillRect(0, horizonY - standH * 0.56, w, 2);
    ctx.fillRect(0, horizonY - standH * 0.34, w, 2);

    // Reactive flat terraced crowd
    const energy = this.crowdEnergy;
    const crowdTop = roofY + fasciaH + 6;
    const crowdBottom = horizonY - 9;
    const rowSpan = Math.max(8, crowdBottom - crowdTop);

    for (const member of this.crowd) {
      const mx = member.nx * w;
      if (mx < 8 || mx > w - 8) continue;
      const baseY = crowdTop + (member.row / 2.2) * rowSpan + 5;
      let jump = 0;
      if (energy > 0.05) {
        const wave = Math.sin(clockSec * (7 + energy * 5) + member.phase + member.nx * 9);
        jump = Math.max(0, wave) * energy * 7.5 * scale;
      } else if (energy < -0.05) {
        jump = energy * 2.5;
      }

      const py = baseY - jump;
      const bodyW = 4.2 * clamp(scale, 0.85, 1.15);
      const bodyH = 5.5 * clamp(scale, 0.85, 1.15);

      // Torso block
      ctx.fillStyle = member.kitColor;
      ctx.fillRect(mx - bodyW * 0.5, py, bodyW, bodyH);

      // Head dot
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(mx - 1.3, py - 2.6, 2.6, 2.2);

      // Raised flat scarves on Cult Hero / Deep Cut / Krillion!
      if (member.hasScarf && energy > 0.45) {
        const scarfLift = (energy - 0.45) * 7 * scale;
        ctx.fillStyle = member.scarfColor;
        ctx.fillRect(mx - 4.5, py - 4.2 - scarfLift * 0.5, 9, 2.1);
      }
    }

    // Perimeter flat advertising / pitchside hoarding strip along horizon
    ctx.fillStyle = '#0f1720';
    ctx.fillRect(-16, horizonY - 7, w + 32, 7);
    ctx.fillStyle = '#1f2c3b';
    for (let x = 0; x < w; x += 48) {
      ctx.fillRect(x, horizonY - 7, 1, 7);
    }

    // Stadium Fascia LED Ribbon (centered above active pitch band)
    const ribbonW = Math.min(w - 40, Math.max(240, pitchW * 0.62));
    const ribbonX = pitchLeft + (pitchW - ribbonW) * 0.5;
    const ribbonY = roofY + 5;
    const fascia = this.getFasciaDisplay(clockSec, t);

    ctx.fillStyle = '#0b1016';
    ctx.fillRect(ribbonX, ribbonY, ribbonW, fasciaH);
    ctx.strokeStyle = fascia.borderColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(ribbonX + 0.5, ribbonY + 0.5, ribbonW - 1, fasciaH - 1);

    ctx.fillStyle = fascia.textColor;
    ctx.font = `600 ${Math.round(9.5 * clamp(scale, 0.9, 1.15))}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fascia.text, ribbonX + ribbonW * 0.5, ribbonY + fasciaH * 0.54);

    // Architectural floodlight pylons (crisp flat lamps, zero glow/blur)
    const pylonH = Math.round(74 * clamp(scale, 0.85, 1.15));
    for (const fx of [w * 0.11, w * 0.89]) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx, roofY + 8);
      ctx.lineTo(fx, roofY - pylonH);
      ctx.stroke();

      ctx.fillStyle = '#25313f';
      ctx.fillRect(fx - 14, roofY - pylonH - 9, 28, 12);
      ctx.fillStyle = this.mode === 'krillion' && t > 1.0 && Math.floor(clockSec * 10) % 2 === 0 ? '#00e5c3' : '#f8fafc';
      for (let r = 0; r < 3; r++) {
        ctx.fillRect(fx - 10 + r * 8, roofY - pylonH - 6, 4.5, 5.5);
      }
    }

    ctx.restore();
  }

  private getFasciaDisplay(
    clockSec: number,
    t: number,
  ): { text: string; textColor: string; borderColor: string } {
    if (this.mode === 'krillion') {
      const flash = t > 1.0 && Math.floor(clockSec * 7) % 2 === 0;
      return {
        text: 'ONE IN A KRILLION  ·  +1000M',
        textColor: flash ? '#f8fafc' : '#00e5c3',
        borderColor: '#00e5c3',
      };
    }
    if (this.mode === 'deep-cut') {
      return { text: 'DEEP CUT  ·  OFF THE BAR  ·  +850M', textColor: '#c084fc', borderColor: '#a855f7' };
    }
    if (this.mode === 'cult-hero') {
      return { text: 'CULT HERO  ·  TOP CORNER  ·  +600M', textColor: '#38bdf8', borderColor: '#38bdf8' };
    }
    if (this.mode === 'squad') {
      return { text: 'SQUAD PLAYER  ·  CLINICAL  ·  +300M', textColor: '#22c55e', borderColor: '#22c55e' };
    }
    if (this.mode === 'too-clever') {
      return { text: 'YELLOW CARD  ·  TOO CLEVER  ·  +150M', textColor: '#facc15', borderColor: '#facc15' };
    }
    if (this.mode === 'tap-in') {
      return { text: 'TAP-IN  ·  +100M', textColor: '#9ca3af', borderColor: 'rgba(255,255,255,0.16)' };
    }
    if (this.mode === 'miss') {
      return { text: 'OFFSIDE  ·  FLAG UP  ·  0M', textColor: '#ef4444', borderColor: '#ef4444' };
    }
    if (this.mode === 'wrong') {
      return { text: 'OFF TARGET  ·  KEEP GOING', textColor: '#f87171', borderColor: 'rgba(239,68,68,0.45)' };
    }
    if (this.tension === 'urgent') {
      const blink = Math.floor(clockSec * 6) % 2 === 0;
      return {
        text: 'FINAL SECONDS  ·  SHOOT NOW',
        textColor: blink ? '#ef4444' : '#fca5a5',
        borderColor: '#ef4444',
      };
    }
    if (this.tension === 'preview') {
      return { text: 'MATCHDAY LIVE  ·  GET READY', textColor: '#cbd5e1', borderColor: 'rgba(255,255,255,0.2)' };
    }
    if (this.tension === 'answering') {
      return { text: 'IN PLAY  ·  DIG DEEP', textColor: '#94a3b8', borderColor: 'rgba(255,255,255,0.15)' };
    }
    return { text: 'KRILLION FC  ·  FLOODLIT MATCHDAY', textColor: '#7c8ea3', borderColor: 'rgba(255,255,255,0.12)' };
  }

  private drawChalkArc(
    ctx: CanvasRenderingContext2D,
    color: string,
    scale: number,
    speedStreaks: boolean,
  ): void {
    if (this.trailPoints.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4 * clamp(scale, 0.9, 1.25);
    ctx.setLineDash([5, 5]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(this.trailPoints[0].x, this.trailPoints[0].y);
    for (let i = 1; i < this.trailPoints.length; i++) {
      ctx.lineTo(this.trailPoints[i].x, this.trailPoints[i].y);
    }
    ctx.stroke();

    // Crisp flat parallel speed streaks behind high-tier rockets (Deep Cut & Krillion)
    if (speedStreaks && this.trailPoints.length >= 6) {
      ctx.setLineDash([]);
      ctx.lineWidth = 1.6;
      const tail = this.trailPoints.slice(-6);
      const pA = tail[0];
      const pB = tail[tail.length - 1];
      const angle = Math.atan2(pB.y - pA.y, pB.x - pA.x);
      const nx = -Math.sin(angle);
      const ny = Math.cos(angle);

      ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
      for (const offset of [-7 * scale, 7 * scale]) {
        ctx.beginPath();
        ctx.moveTo(pA.x + nx * offset, pA.y + ny * offset);
        ctx.lineTo(lerp(pA.x, pB.x, 0.72) + nx * offset, lerp(pA.y, pB.y, 0.72) + ny * offset);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawGoalBack(
    ctx: CanvasRenderingContext2D,
    goalX: number,
    goalTopY: number,
    goalW: number,
    goalH: number,
    scale: number,
    clockSec: number,
  ): void {
    const shakeY = this.crossbarShake > 0 ? Math.sin(clockSec * 58) * this.crossbarShake * 3.0 * scale : 0;
    const botY = goalTopY + goalH;
    const topBackBaseX = goalX + goalW * 0.72;
    const botBackBaseX = goalX + goalW;
    const topBackY = goalTopY + 12 * scale + shakeY;

    // Sample displaced right profile of the net with localized pocket bulge around netImpactNormY
    const rows = 8;
    const rightProfile: Vec2[] = [];
    for (let r = 0; r <= rows; r++) {
      const f = r / rows;
      const baseX = lerp(topBackBaseX, botBackBaseX, f);
      const baseY = lerp(topBackY, botY, f);
      const locality = Math.exp(-Math.pow((f - this.netImpactNormY) / 0.28, 2));
      const wave = Math.sin(clockSec * 24 - f * 2.5) * this.netRipple * 8.5 * scale;
      const pocketPush = locality * this.netRipple * 14 * scale;
      const edgePin = r === rows ? 0.15 : 1;
      rightProfile.push({
        x: baseX + (pocketPush + wave * (0.35 + locality)) * edgePin,
        y: baseY,
      });
    }

    ctx.save();

    // Shaded net interior
    ctx.fillStyle = 'rgba(10, 32, 20, 0.36)';
    ctx.beginPath();
    ctx.moveTo(goalX, goalTopY + shakeY);
    for (const pt of rightProfile) {
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.lineTo(goalX, botY);
    ctx.closePath();
    ctx.fill();

    // Crisp geometric net mesh
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.lineWidth = 1;

    // Horizontal strands
    for (let r = 1; r < rows; r++) {
      const f = r / rows;
      const leftY = lerp(goalTopY + shakeY, botY, f);
      const rightPt = rightProfile[r];
      ctx.beginPath();
      ctx.moveTo(goalX, leftY);
      ctx.lineTo(rightPt.x, rightPt.y);
      ctx.stroke();
    }

    // Vertical strands following the localized bulge smoothly
    const cols = 6;
    for (let c = 1; c <= cols; c++) {
      const cf = c / cols;
      ctx.beginPath();
      for (let r = 0; r <= rows; r++) {
        const rf = r / rows;
        const leftY = lerp(goalTopY + shakeY, botY, rf);
        const pt = rightProfile[r];
        const vx = lerp(goalX, pt.x, cf);
        const vy = lerp(leftY, pt.y, cf);
        if (r === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.stroke();
    }

    // Crisp outer stanchion frame
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(goalX, goalTopY + shakeY);
    for (const pt of rightProfile) {
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.lineTo(goalX, botY);
    ctx.stroke();

    ctx.restore();
  }

  private drawGoalFront(
    ctx: CanvasRenderingContext2D,
    goalX: number,
    goalTopY: number,
    goalH: number,
    scale: number,
    clockSec: number,
  ): void {
    const shakeY = this.crossbarShake > 0 ? Math.sin(clockSec * 58) * this.crossbarShake * 3.0 * scale : 0;
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(4, 4.5 * scale * 0.9);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(goalX, goalTopY + goalH);
    ctx.lineTo(goalX, goalTopY + shakeY);
    ctx.lineTo(goalX + 9 * scale, goalTopY + shakeY);
    ctx.stroke();
    ctx.restore();
  }

  private drawLimbBoot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
    scale: number,
    bootColor: string,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    // Flat wedge football boot facing forward (+X)
    ctx.fillStyle = bootColor;
    ctx.beginPath();
    ctx.roundRect(-2.5 * scale, -2.5 * scale, 9.2 * scale, 4.6 * scale, 2 * scale);
    ctx.fill();
    // Crisp white sole strip
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-2 * scale, 1.4 * scale, 8 * scale, 1.2 * scale);
    ctx.restore();
  }

  private drawStriker(
    ctx: CanvasRenderingContext2D,
    x: number,
    groundY: number,
    scale: number,
    pose: Pose,
  ): void {
    const s = scale;
    const slide = pose.slideBlend ?? 0;

    ctx.save();

    // Flat ground shadow
    const shadowScale = Math.max(0.42, 1 - pose.yOffset / 105);
    ctx.fillStyle = 'rgba(7, 35, 18, 0.45)';
    ctx.beginPath();
    ctx.ellipse(
      x - slide * 6 * s,
      groundY + 2 * s,
      (16 + slide * 8) * s * shadowScale,
      4 * s * shadowScale,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // Hip anchor (29 * s above ground when standing upright)
    const hipY = groundY - lerp(29, 13, slide) * s - pose.yOffset * s;
    ctx.translate(x, hipY);
    ctx.rotate(pose.bodyRoll);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const L1 = 14.5 * s;
    const L2 = 14.5 * s;

    // 1. Legs (articulated 2-bone: shorts cuff -> skin thigh -> tall white sock + red trim -> angled boot)
    if (slide > 0.5) {
      // Silky knee-slide legs with visible tall socks & red wedge boots!
      // Back sliding leg
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 4.6 * s;
      ctx.beginPath();
      ctx.moveTo(-1 * s, 0);
      ctx.lineTo(-9 * s, 9.5 * s);
      ctx.lineTo(-22 * s, 10.5 * s);
      ctx.stroke();
      this.drawLimbBoot(ctx, -23 * s, 10.5 * s, 0.15, s * 0.92, '#dc2626');

      // Front sliding leg
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 5.0 * s;
      ctx.beginPath();
      ctx.moveTo(2 * s, 1 * s);
      ctx.lineTo(-4 * s, 10.5 * s);
      ctx.lineTo(-17 * s, 11.5 * s);
      ctx.stroke();
      this.drawLimbBoot(ctx, -18 * s, 11.5 * s, 0.15, s * 0.95, '#ef4444');
    } else {
      const drawLeg = (thighA: number, kneeBend: number, isFront: boolean) => {
        const kneeX = Math.sin(thighA) * L1;
        const kneeY = Math.cos(thighA) * L1;
        const shinA = thighA + kneeBend;
        const footX = kneeX + Math.sin(shinA) * L2;
        const footY = kneeY + Math.cos(shinA) * L2;

        // Upper thigh (warm skin below shorts)
        ctx.strokeStyle = isFront ? '#f5cfa0' : '#d8b082';
        ctx.lineWidth = (isFront ? 4.8 : 4.4) * s;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(kneeX, kneeY);
        ctx.stroke();

        // Lower leg (tall crisp white sock)
        ctx.strokeStyle = isFront ? '#ffffff' : '#cbd5e1';
        ctx.lineWidth = (isFront ? 4.8 : 4.4) * s;
        ctx.beginPath();
        ctx.moveTo(kneeX, kneeY);
        ctx.lineTo(footX, footY);
        ctx.stroke();

        // Red sock turnover stripe just under knee
        const sockBandX = kneeX + Math.sin(shinA) * (3.2 * s);
        const sockBandY = kneeY + Math.cos(shinA) * (3.2 * s);
        ctx.strokeStyle = isFront ? '#ef4444' : '#b91c1c';
        ctx.lineWidth = 4.9 * s;
        ctx.beginPath();
        ctx.moveTo(kneeX, kneeY);
        ctx.lineTo(sockBandX, sockBandY);
        ctx.stroke();

        // Wedge football boot
        const bootAngle = clamp(-shinA * 0.45, -0.55, 0.65);
        this.drawLimbBoot(ctx, footX, footY, bootAngle, s, isFront ? '#ef4444' : '#b91c1c');
      };

      drawLeg(pose.plantThigh, pose.plantKnee, false);
      drawLeg(pose.kickThigh, pose.kickKnee, true);
    }

    // 2. Upper body (rotates independently by torsoLean so plant foot stays grounded)
    ctx.save();
    ctx.rotate(pose.torsoLean);

    // Back arm
    const shoulderY = -19 * s;
    const armL1 = 9.5 * s;
    const armL2 = 8.5 * s;

    const drawArm = (shA: number, elBend: number, isFront: boolean) => {
      const elX = Math.sin(shA) * armL1;
      const elY = shoulderY + Math.cos(shA) * armL1;
      const handA = shA + elBend;
      const haX = elX + Math.sin(handA) * armL2;
      const haY = elY + Math.cos(handA) * armL2;

      // Short sleeve
      ctx.strokeStyle = isFront ? '#ffffff' : '#cbd5e1';
      ctx.lineWidth = 4.2 * s;
      ctx.beginPath();
      ctx.moveTo(0, shoulderY);
      ctx.lineTo(elX * 0.65, shoulderY + (elY - shoulderY) * 0.65);
      ctx.stroke();

      // Forearm (skin)
      ctx.strokeStyle = isFront ? '#f5cfa0' : '#d8b082';
      ctx.lineWidth = 3.5 * s;
      ctx.beginPath();
      ctx.moveTo(elX * 0.65, shoulderY + (elY - shoulderY) * 0.65);
      ctx.lineTo(elX, elY);
      ctx.lineTo(haX, haY);
      ctx.stroke();
    };

    if (!pose.handsOnHead && !pose.shrug) {
      drawArm(pose.backArm, pose.backElbow, false);
    }

    // Navy shorts block
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-7 * s, -4.5 * s, 14 * s, 9 * s, 3 * s);
    ctx.fill();

    // Crisp bright white Krillion FC jersey + bold crimson chest band + collar trim
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(-7.2 * s, -23 * s, 14.4 * s, 21 * s, 5 * s);
    ctx.fill();

    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-7.2 * s, -15.5 * s, 14.4 * s, 4.5 * s);

    // Collar detail
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-3 * s, -23.2 * s, 6 * s, 2 * s);

    // Crisp flat squad number "9" on jersey
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.round(6.5 * s)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('9', -1.5 * s, -7.8 * s);

    // Head with facing-right hair cap & profile silhouette
    ctx.fillStyle = '#f5cfa0';
    ctx.beginPath();
    ctx.arc(0.8 * s, -30 * s, 6.4 * s, 0, Math.PI * 2);
    ctx.fill();

    // Dark hair cap swept slightly back to clearly cue facing right
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(0.2 * s, -31.2 * s, 6.4 * s, Math.PI * 0.92, Math.PI * 2.02);
    ctx.lineTo(-4.8 * s, -28.5 * s);
    ctx.closePath();
    ctx.fill();

    // Front arm / expressive poses
    if (pose.handsOnHead) {
      // Both arms raised with hands gripping head in Offside disbelief
      ctx.strokeStyle = '#f5cfa0';
      ctx.lineWidth = 3.5 * s;
      ctx.beginPath();
      ctx.moveTo(-4 * s, shoulderY);
      ctx.lineTo(-10 * s, -28 * s);
      ctx.lineTo(-3.5 * s, -34 * s);
      ctx.moveTo(4 * s, shoulderY);
      ctx.lineTo(10.5 * s, -28 * s);
      ctx.lineTo(4.5 * s, -34 * s);
      ctx.stroke();
    } else if (pose.shrug) {
      // Deadpan shrug (palms out to sides)
      ctx.strokeStyle = '#f5cfa0';
      ctx.lineWidth = 3.5 * s;
      ctx.beginPath();
      ctx.moveTo(-4 * s, shoulderY);
      ctx.lineTo(-11 * s, -13 * s);
      ctx.lineTo(-15 * s, -17 * s);
      ctx.moveTo(4 * s, shoulderY);
      ctx.lineTo(11 * s, -13 * s);
      ctx.lineTo(15 * s, -17 * s);
      ctx.stroke();
    } else {
      drawArm(pose.frontArm, pose.frontElbow, true);
    }

    ctx.restore();
    ctx.restore();
  }

  private drawGoalkeeper(
    ctx: CanvasRenderingContext2D,
    x: number,
    groundY: number,
    scale: number,
    keeper: KeeperPose,
  ): void {
    const s = scale;
    ctx.save();

    if (keeper.slumped) {
      // Sitting slumped off to the side on Tap-In — hilarious contrast!
      ctx.fillStyle = 'rgba(7, 35, 18, 0.42)';
      ctx.beginPath();
      ctx.ellipse(x, groundY + 2 * s, 18 * s, 3.8 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(x, groundY - 6 * s);
      ctx.lineCap = 'round';

      // Outstretched sitting legs
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4.6 * s;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-15 * s, 4 * s);
      ctx.moveTo(2 * s, 1 * s);
      ctx.lineTo(-12 * s, 5 * s);
      ctx.stroke();

      // Slumped torso leaning slightly back
      ctx.rotate(0.28);
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.roundRect(-6.5 * s, -21 * s, 13 * s, 21 * s, 5 * s);
      ctx.fill();

      // Drooped arm resting on knee
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 3.8 * s;
      ctx.beginPath();
      ctx.moveTo(-2 * s, -16 * s);
      ctx.lineTo(-9 * s, -4 * s);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-9 * s, -4 * s, 3.2 * s, 0, Math.PI * 2);
      ctx.fill();

      // Drooped head looking away
      ctx.fillStyle = '#f5cfa0';
      ctx.beginPath();
      ctx.arc(-1 * s, -27 * s, 6 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(-0.2 * s, -28.4 * s, 6 * s, Math.PI * 0.95, Math.PI * 2.05);
      ctx.fill();

      ctx.restore();
      return;
    }

    // Flat ground shadow
    const shScale = Math.max(0.45, 1 - keeper.yOffset / 100);
    ctx.fillStyle = 'rgba(7, 35, 18, 0.42)';
    ctx.beginPath();
    ctx.ellipse(x, groundY + 2 * s, 15 * s * shScale, 3.6 * s * shScale, 0, 0, Math.PI * 2);
    ctx.fill();

    const hipY = groundY - 27 * s - keeper.yOffset * s;
    ctx.translate(x, hipY);
    ctx.rotate(keeper.diveAngle);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Dark keeper legs & boots
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4.6 * s;
    ctx.beginPath();
    ctx.moveTo(-2.5 * s, 0);
    ctx.lineTo(-6.5 * s, 25 * s);
    ctx.moveTo(2.5 * s, 0);
    ctx.lineTo(6.5 * s, 25 * s);
    ctx.stroke();

    // Vivid flat tangerine keeper kit + dark shoulder band
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.roundRect(-7 * s, -22 * s, 14 * s, 22 * s, 5 * s);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-7 * s, -19 * s, 14 * s, 3.5 * s);

    // Reaching arms (or turf-slam fist beat on Deep Cut)
    const slamBeat = keeper.turfSlam ? Math.sin(keeper.turfSlam * Math.PI * 2) * 8 * s : 0;
    const reachY = (-19 - keeper.armReach * 16) * s + slamBeat;
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 4.0 * s;
    ctx.beginPath();
    ctx.moveTo(-4 * s, -18 * s);
    ctx.lineTo(-14 * s, reachY);
    ctx.moveTo(4 * s, -18 * s);
    ctx.lineTo(13 * s, reachY + 4 * s);
    ctx.stroke();

    // Bright white padded keeper gloves
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-14 * s, reachY, 3.6 * s, 0, Math.PI * 2);
    ctx.arc(13 * s, reachY + 4 * s, 3.6 * s, 0, Math.PI * 2);
    ctx.fill();

    // Head + dark hair
    ctx.fillStyle = '#f5cfa0';
    ctx.beginPath();
    ctx.arc(0, -29 * s, 6 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(0.4 * s, -30.2 * s, 6 * s, Math.PI * 0.98, Math.PI * 2.08);
    ctx.fill();

    ctx.restore();
  }

  private drawReferee(
    ctx: CanvasRenderingContext2D,
    x: number,
    groundY: number,
    scale: number,
    ref: RefereePose,
  ): void {
    const s = scale * 0.94;
    ctx.save();

    ctx.fillStyle = 'rgba(7, 35, 18, 0.42)';
    ctx.beginPath();
    ctx.ellipse(x, groundY + 2 * s, 13 * s, 3.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    const hipY = groundY - 27 * s - Math.abs(Math.sin(ref.stridePhase)) * 2.4 * s;
    ctx.translate(x, hipY);
    ctx.lineCap = 'round';

    // Sprinting legs
    const stride = Math.sin(ref.stridePhase) * 0.55;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4.4 * s;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(stride) * 24 * s, Math.cos(stride) * 24 * s);
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(-stride) * 24 * s, Math.cos(-stride) * 24 * s);
    ctx.stroke();

    // Crisp dark referee jersey + white collar & stripes
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(-6.5 * s, -22 * s, 13 * s, 21 * s, 4.5 * s);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-3.2 * s, -22 * s, 1.5 * s, 17 * s);
    ctx.fillRect(1.8 * s, -22 * s, 1.5 * s, 17 * s);

    // Head
    ctx.fillStyle = '#f5cfa0';
    ctx.beginPath();
    ctx.arc(0.5 * s, -28.5 * s, 5.8 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(0, -29.8 * s, 5.8 * s, Math.PI * 0.95, Math.PI * 2.02);
    ctx.fill();

    // Raised right arm thrusting crisp flat yellow card in striker's face!
    const armX = lerp(8, 12, ref.cardLift) * s;
    const armY = lerp(-12, -39, ref.cardLift) * s;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3.8 * s;
    ctx.beginPath();
    ctx.moveTo(3 * s, -18 * s);
    ctx.lineTo(armX, armY);
    ctx.stroke();

    if (ref.cardLift > 0.08) {
      ctx.save();
      ctx.translate(armX + 2 * s, armY - 7 * s);
      ctx.rotate(0.12);
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#091016';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-7 * s, -9.5 * s, 14 * s, 19 * s, 2.2 * s);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawLinesman(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number,
    flagRaise: number,
  ): void {
    const s = scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = 'round';

    // Legs
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4 * s;
    ctx.beginPath();
    ctx.moveTo(-2 * s, -18 * s);
    ctx.lineTo(-4 * s, 0);
    ctx.moveTo(2 * s, -18 * s);
    ctx.lineTo(4 * s, 0);
    ctx.stroke();

    // High-vis flat slate/cyan assistant kit
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(-6 * s, -36 * s, 12 * s, 19 * s, 4 * s);
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-6 * s, -30 * s, 12 * s, 3.5 * s);

    // Head
    ctx.fillStyle = '#f5cfa0';
    ctx.beginPath();
    ctx.arc(0, -42 * s, 5.2 * s, 0, Math.PI * 2);
    ctx.fill();

    // Arm & checkered offside flag snapping sharply straight up!
    ctx.save();
    ctx.translate(4 * s, -33 * s);
    ctx.rotate(lerp(1.25, -0.32, flagRaise));

    ctx.strokeStyle = '#f5cfa0';
    ctx.lineWidth = 3.2 * s;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -14 * s);
    ctx.stroke();

    // Flag stick
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.2 * s;
    ctx.beginPath();
    ctx.moveTo(0, -13 * s);
    ctx.lineTo(0, -44 * s);
    ctx.stroke();

    // Crisp 4-quadrant checkered red/yellow offside flag
    const fw = 22 * s;
    const fh = 15 * s;
    const fy = -44 * s;
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, fy, fw * 0.5, fh * 0.5);
    ctx.fillRect(fw * 0.5, fy + fh * 0.5, fw * 0.5, fh * 0.5);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(fw * 0.5, fy, fw * 0.5, fh * 0.5);
    ctx.fillRect(0, fy + fh * 0.5, fw * 0.5, fh * 0.5);

    ctx.restore();
    ctx.restore();
  }

  private drawVarOffsideLine(
    ctx: CanvasRenderingContext2D,
    x: number,
    topY: number,
    bottomY: number,
    progress: number,
    scale: number,
  ): void {
    const curBottom = lerp(topY, bottomY, progress);
    ctx.save();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x, curBottom);
    ctx.stroke();

    if (progress > 0.65) {
      ctx.setLineDash([]);
      const tagW = 62 * clamp(scale, 0.9, 1.15);
      const tagH = 17 * clamp(scale, 0.9, 1.15);
      const tagX = x - tagW * 0.5;
      const tagY = topY + 6 * scale;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.roundRect(tagX, tagY, tagW, tagH, 4);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(9 * clamp(scale, 0.9, 1.15))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('OFFSIDE', x, tagY + tagH * 0.54);
    }
    ctx.restore();
  }

  private drawDefensiveWall(
    ctx: CanvasRenderingContext2D,
    x: number,
    groundY: number,
    scale: number,
    jumpOffset: number,
  ): void {
    const s = scale * 0.92;
    ctx.save();
    for (const dx of [-10 * s, 9 * s]) {
      const mx = x + dx;
      const shScale = Math.max(0.55, 1 - jumpOffset / 60);
      ctx.fillStyle = 'rgba(7, 35, 18, 0.36)';
      ctx.beginPath();
      ctx.ellipse(mx, groundY + 2 * s, 10 * s * shScale, 3 * s * shScale, 0, 0, Math.PI * 2);
      ctx.fill();

      const hipY = groundY - 26 * s - jumpOffset * s;
      ctx.save();
      ctx.translate(mx, hipY);
      ctx.lineCap = 'round';

      // Legs
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 4.2 * s;
      ctx.beginPath();
      ctx.moveTo(-2.5 * s, 0);
      ctx.lineTo(-3.5 * s, 24 * s);
      ctx.moveTo(2.5 * s, 0);
      ctx.lineTo(3.5 * s, 24 * s);
      ctx.stroke();

      // Away navy/slate defender kit
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(-6.5 * s, -21 * s, 13 * s, 21 * s, 4.5 * s);
      ctx.fill();
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-6.5 * s, -15 * s, 13 * s, 3.5 * s);

      // Head
      ctx.fillStyle = '#f5cfa0';
      ctx.beginPath();
      ctx.arc(0, -27.5 * s, 5.5 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, -28.8 * s, 5.5 * s, Math.PI, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
    ctx.restore();
  }

  private drawTurfSpray(
    ctx: CanvasRenderingContext2D,
    x: number,
    groundY: number,
    scale: number,
    clockSec: number,
  ): void {
    const s = scale;
    ctx.save();
    for (let i = 0; i < 6; i++) {
      const phase = ((clockSec * 6 + i * 0.33) % 1);
      const px = x - (16 + phase * 36 + i * 3) * s;
      const py = groundY - Math.sin(phase * Math.PI) * (9 + (i % 3) * 4) * s;
      ctx.fillStyle = i % 2 === 0 ? '#f8fafc' : '#4ade80';
      ctx.fillRect(px, py, (5 - phase * 3) * s, 2.2 * s);
    }
    ctx.restore();
  }

  private drawImpactBurst(ctx: CanvasRenderingContext2D, burst: ImpactBurst, scale: number): void {
    const p = clamp(burst.progress, 0, 1);
    const alpha = 1 - p;
    if (alpha <= 0.02) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(burst.x, burst.y);

    // Hard-edged flat radial geometric wedges (zero blur, zero glow)
    const count = burst.kind === 'krillion' ? 8 : 6;
    const innerR = (8 + p * 14) * scale;
    const outerR = (18 + p * (burst.kind === 'krillion' ? 36 : 24)) * scale;

    ctx.strokeStyle = burst.color;
    ctx.lineWidth = (burst.kind === 'krillion' ? 3 : 2.2) * (1 - p * 0.5);
    ctx.lineCap = 'square';

    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + 0.25;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
      ctx.lineTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
      ctx.stroke();
    }

    if (burst.kind === 'krillion') {
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2 * (1 - p * 0.6);
      ctx.beginPath();
      ctx.arc(0, 0, (10 + p * 28) * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawFlatConfetti(ctx: CanvasRenderingContext2D, g: PitchGeometry, ageSec: number): void {
    if (ageSec < 0 || ageSec > 4.5) return;
    const fade = ageSec > 3.2 ? clamp(1 - (ageSec - 3.2) / 1.3, 0, 1) : 1;
    const { w, horizonY, groundY, scale } = g;

    ctx.save();
    ctx.globalAlpha = fade;
    for (const c of this.confetti) {
      const cx = c.nx * w + Math.sin(ageSec * 2.4 + c.phase) * c.driftX;
      const cy = horizonY - 52 * scale + c.seedY + ageSec * c.speedY * scale;
      if (cy > groundY + 12 * scale) continue;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(c.phase + ageSec * c.rotSpeed);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawBall(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    groundY: number,
    scale: number,
    spin: number,
  ): void {
    const r = 6.5 * scale;
    const heightAbove = Math.max(0, groundY - r - y);
    const shScale = Math.max(0.28, 1 - heightAbove / (170 * scale));

    ctx.save();
    ctx.fillStyle = 'rgba(7, 35, 18, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x, groundY + 2 * scale, 7.6 * scale * shScale, 2.4 * scale * shScale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(x, y);
    ctx.rotate(spin);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, 2.2 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(1, 1.1 * scale);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.restore();
  }

  destroy(): void {
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.resize);
    this.resizeObserver?.disconnect();
  }
}
