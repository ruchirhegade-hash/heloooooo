import type { TierId } from './types.ts';

export type PitchAnimMode = 'idle' | 'wrong' | TierId;

interface Vec2 {
  x: number;
  y: number;
}

interface Pose {
  x: number; // normalized 0..1 across pitch width
  yOffset: number; // px above ground line (positive = airborne)
  lean: number; // radians, 0 = upright, positive = leaning forward, negative = leaning back/inverted
  kickLeg: number; // radians
  plantLeg: number; // radians
  frontArm: number; // radians
  backArm: number; // radians
  kneeSlide?: boolean;
}

interface KeeperPose {
  x: number; // normalized near goal line
  yOffset: number;
  diveAngle: number; // radians (0 = standing, +/- PI/2 = diving)
  armReach: number;
  sprawled?: boolean;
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

/**
 * Matte editorial illustrated football pitch background.
 * Zero glow, zero sparkles — flat architectural turf, crisp chalk lines,
 * and an articulated striker + goalkeeper playing a unique goal animation per rarity tier.
 */
export class PitchScene {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private rafId: number | null = null;
  private mode: PitchAnimMode = 'idle';
  private animStartMs = 0;
  private lastNow = 0;
  private trailPoints: Vec2[] = [];
  private netRipple = 0;
  private crossbarShake = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.resize();
    window.addEventListener('resize', this.resize);
    this.lastNow = performance.now();
    this.animStartMs = this.lastNow;
    this.loop(this.lastNow);
  }

  private resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  setIdle(): void {
    this.mode = 'idle';
    this.animStartMs = performance.now();
    this.trailPoints = [];
    this.netRipple = 0;
    this.crossbarShake = 0;
  }

  playWrongShot(): void {
    this.mode = 'wrong';
    this.animStartMs = performance.now();
    this.trailPoints = [];
    this.netRipple = 0;
    this.crossbarShake = 0;
  }

  playTierShot(tier: TierId): void {
    this.mode = tier;
    this.animStartMs = performance.now();
    this.trailPoints = [];
    this.netRipple = 0;
    this.crossbarShake = 0;
  }

  private loop = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastNow) / 1000);
    this.lastNow = now;
    this.netRipple = Math.max(0, this.netRipple - dt * 1.9);
    this.crossbarShake = Math.max(0, this.crossbarShake - dt * 3.2);

    const elapsedSec = (now - this.animStartMs) / 1000;
    if (this.mode === 'wrong' && elapsedSec > 1.25) {
      this.mode = 'idle';
      this.trailPoints = [];
    }

    this.renderScene(now / 1000, elapsedSec);
    this.rafId = window.requestAnimationFrame(this.loop);
  };

  private renderScene(clockSec: number, t: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    // Layout geometry: calm dark upper sky for UI legibility, illustrated pitch along bottom ~36%
    const horizonY = Math.round(h * 0.67);
    const groundY = Math.round(h * 0.855);
    const pitchLeft = Math.max(24, w * 0.08);
    const pitchRight = Math.min(w - 24, w * 0.92);
    const pitchW = Math.max(300, pitchRight - pitchLeft);
    const px = (nx: number) => pitchLeft + nx * pitchW;

    const goalX = px(0.86);
    const goalW = Math.min(92, Math.max(54, pitchW * 0.095));
    const goalH = Math.min(118, Math.max(78, h * 0.145));
    const goalTopY = groundY - goalH;

    // 1. Deep night stadium sky backdrop
    ctx.fillStyle = '#0e1318';
    ctx.fillRect(0, 0, w, h);

    // 2. Minimalist flat stadium grandstand silhouette along horizon
    this.drawStadiumSilhouette(ctx, w, horizonY);

    // 3. Vibrant flat mowed matchday pitch bands
    const pitchH = h - horizonY;
    ctx.fillStyle = '#1b7a43';
    ctx.fillRect(0, horizonY, w, pitchH);

    const stripeCount = 12;
    const stripeW = w / stripeCount;
    ctx.fillStyle = '#228f4e';
    for (let i = 0; i < stripeCount; i += 2) {
      ctx.fillRect(i * stripeW, horizonY, stripeW, pitchH);
    }

    // Rich darker emerald foreground touchline strip below ground plane
    ctx.fillStyle = '#156135';
    ctx.fillRect(0, groundY + 18, w, h - (groundY + 18));

    // 4. Crisp bright white chalk pitch markings
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.lineWidth = 2;

    // Far touchline / horizon edge
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(w, horizonY);
    ctx.stroke();

    // Main playline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.beginPath();
    ctx.moveTo(pitchLeft - 20, groundY + 1);
    ctx.lineTo(pitchRight + 20, groundY + 1);
    ctx.stroke();

    // Penalty box perspective lines on the grass
    const boxLeft = px(0.54);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.beginPath();
    ctx.moveTo(boxLeft, horizonY + 18);
    ctx.lineTo(goalX + 8, horizonY + 18);
    ctx.moveTo(boxLeft, horizonY + 18);
    ctx.lineTo(boxLeft - 28, groundY + 14);
    ctx.stroke();

    // Penalty spot
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.ellipse(px(0.67), groundY + 3, 4.5, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 5. Compute animated striker, goalkeeper, ball, and special editorial props
    const sim = this.evaluateAnimation(clockSec, t, {
      px,
      groundY,
      goalX,
      goalW,
      goalTopY,
      goalH,
    });

    // 6. Draw back goal net & far post (behind ball/keeper)
    this.drawGoalBack(ctx, goalX, goalTopY, goalW, goalH);

    // 7. Draw dotted chalk trajectory arc if shot is active
    if (sim.showTrail) {
      this.drawChalkArc(ctx, sim.trailColor);
    }

    // 8. Draw goalkeeper
    this.drawGoalkeeper(ctx, px(sim.keeper.x), groundY, sim.keeper);

    // 9. Draw striker
    this.drawStriker(ctx, px(sim.striker.x), groundY, sim.striker);

    // 10. Draw ball + flat ground shadow
    this.drawBall(ctx, sim.ball.x, sim.ball.y, groundY, sim.ballSpin);

    // 11. Draw front goal post & crossbar (foreground overlap)
    this.drawGoalFront(ctx, goalX, goalTopY, goalH);

    // 12. Editorial props (yellow card for Too Clever, offside flag for Miss)
    if (sim.yellowCardAlpha > 0.01) {
      this.drawYellowCard(ctx, px(sim.striker.x) + 18, groundY - 82 - sim.yellowCardLift, sim.yellowCardAlpha);
    }
    if (sim.offsideFlagProgress > 0.01) {
      this.drawOffsideFlag(ctx, px(0.14), horizonY + 4, sim.offsideFlagProgress);
    }
  }

  private evaluateAnimation(
    clockSec: number,
    t: number,
    g: {
      px: (nx: number) => number;
      groundY: number;
      goalX: number;
      goalW: number;
      goalTopY: number;
      goalH: number;
    },
  ): {
    striker: Pose;
    keeper: KeeperPose;
    ball: Vec2;
    ballSpin: number;
    showTrail: boolean;
    trailColor: string;
    yellowCardAlpha: number;
    yellowCardLift: number;
    offsideFlagProgress: number;
  } {
    const { px, groundY, goalX, goalW, goalTopY, goalH } = g;
    const ballR = 6;
    const restBallY = groundY - ballR;

    const striker: Pose = {
      x: 0.34,
      yOffset: 0,
      lean: 0.05,
      kickLeg: 0.14,
      plantLeg: -0.14,
      frontArm: -0.25,
      backArm: 0.25,
    };

    const keeper: KeeperPose = {
      x: 0.835,
      yOffset: 0,
      diveAngle: 0,
      armReach: 0.35,
    };

    let ball: Vec2 = { x: px(0.375), y: restBallY };
    let ballSpin = 0;
    let showTrail = false;
    let trailColor = 'rgba(243, 242, 238, 0.35)';
    let yellowCardAlpha = 0;
    let yellowCardLift = 0;
    let offsideFlagProgress = 0;

    if (this.mode === 'idle') {
      const bob = Math.sin(clockSec * 2.4) * 1.6;
      striker.yOffset = Math.max(0, bob);
      striker.kickLeg = 0.16 + Math.sin(clockSec * 2.4) * 0.07;
      striker.frontArm = -0.25 + Math.sin(clockSec * 2.4) * 0.06;
      keeper.x = 0.835 + Math.sin(clockSec * 1.9) * 0.008;
      keeper.yOffset = Math.abs(Math.sin(clockSec * 3.8)) * 1.5;
      return {
        striker,
        keeper,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        yellowCardAlpha,
        yellowCardLift,
        offsideFlagProgress,
      };
    }

    if (this.mode === 'wrong') {
      // Quick scuffed shot over/wide, resets cleanly
      const kickT = clamp(t / 0.22, 0, 1);
      const flightT = clamp((t - 0.16) / 0.72, 0, 1);
      striker.x = lerp(0.34, 0.365, kickT);
      striker.lean = lerp(0.05, 0.28, kickT);
      striker.kickLeg = t < 0.16 ? lerp(0.14, -0.7, t / 0.16) : lerp(-0.7, 0.75, clamp((t - 0.16) / 0.2, 0, 1));
      if (t >= 0.16) {
        const p0 = { x: px(0.375), y: restBallY };
        const p1 = { x: px(0.66), y: goalTopY - 46 };
        const p2 = { x: goalX + goalW + 50, y: goalTopY - 68 };
        ball = quadBezier(p0, p1, p2, easeOutCubic(flightT));
        ballSpin = flightT * 14;
      }
      return {
        striker,
        keeper,
        ball,
        ballSpin,
        showTrail: false,
        trailColor,
        yellowCardAlpha,
        yellowCardLift,
        offsideFlagProgress,
      };
    }

    if (this.mode === 'miss') {
      // Blasted way over the bar + offside flag pops up
      const windT = clamp(t / 0.25, 0, 1);
      const strikeT = clamp((t - 0.25) / 0.2, 0, 1);
      const flightT = clamp((t - 0.28) / 0.85, 0, 1);
      striker.x = lerp(0.34, 0.37, windT);
      striker.lean = t < 0.25 ? lerp(0.05, -0.25, windT) : lerp(-0.25, 0.28, strikeT);
      striker.kickLeg = t < 0.25 ? lerp(0.14, -0.9, windT) : lerp(-0.9, 1.05, strikeT);
      striker.frontArm = -0.7;
      striker.backArm = 0.8;

      if (t >= 0.28) {
        const p0 = { x: px(0.375), y: restBallY };
        const p1 = { x: px(0.68), y: goalTopY - 95 };
        const p2 = { x: goalX + goalW + 90, y: goalTopY - 120 };
        ball = quadBezier(p0, p1, p2, easeOutCubic(flightT));
        ballSpin = flightT * 18;
        this.recordTrail(ball, flightT);
        showTrail = true;
        trailColor = 'rgba(239, 68, 68, 0.72)';
      }
      offsideFlagProgress = easeOutCubic(clamp((t - 0.35) / 0.35, 0, 1));
      return {
        striker,
        keeper,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        yellowCardAlpha,
        yellowCardLift,
        offsideFlagProgress,
      };
    }

    if (this.mode === 'tap-in') {
      // Guy casually walks right to the 1-yard line (keeper already sprawled flat) and gently taps it in
      keeper.x = 0.815;
      keeper.sprawled = true;
      keeper.diveAngle = 1.45;

      const jogT = easeInOutQuad(clamp(t / 0.72, 0, 1));
      const tapT = clamp((t - 0.72) / 0.25, 0, 1);
      const rollT = easeOutCubic(clamp((t - 0.82) / 0.95, 0, 1));

      striker.x = lerp(0.56, 0.815, jogT);
      if (t < 0.72) {
        const stride = Math.sin(t * 11) * 0.38;
        striker.kickLeg = stride;
        striker.plantLeg = -stride;
        striker.frontArm = -stride * 0.7;
        striker.backArm = stride * 0.7;
        striker.yOffset = Math.abs(Math.sin(t * 11)) * 2.5;
        ball = { x: px(0.842), y: restBallY };
      } else {
        // Lazy tiny nudge
        striker.lean = lerp(0.06, 0.14, tapT);
        striker.kickLeg = lerp(-0.15, 0.32, tapT);
        striker.plantLeg = -0.1;
        striker.frontArm = -0.15;
        striker.backArm = 0.15;
        ball = {
          x: lerp(px(0.842), goalX + goalW * 0.42, rollT),
          y: restBallY,
        };
        ballSpin = rollT * 3.5;
        if (rollT > 0.45 && rollT < 0.65) {
          this.netRipple = Math.max(this.netRipple, 0.22);
        }
      }
      return {
        striker,
        keeper,
        ball,
        ballSpin,
        showTrail: false,
        trailColor,
        yellowCardAlpha,
        yellowCardLift,
        offsideFlagProgress,
      };
    }

    if (this.mode === 'too-clever') {
      // Cheeky Panenka chip down the middle + matte yellow card rising over striker
      const runT = easeOutCubic(clamp(t / 0.35, 0, 1));
      const chipT = clamp((t - 0.35) / 0.22, 0, 1);
      const arcT = clamp((t - 0.42) / 1.15, 0, 1);

      striker.x = lerp(0.52, 0.61, runT);
      striker.lean = t < 0.35 ? 0.12 : lerp(0.12, -0.22, chipT);
      striker.kickLeg = t < 0.35 ? lerp(0.15, -0.5, runT) : lerp(-0.5, 0.7, chipT);
      striker.frontArm = -0.55;
      striker.backArm = 0.55;

      const ballStart = { x: px(0.64), y: restBallY };
      if (t < 0.42) {
        ball = ballStart;
      } else {
        const p1 = { x: px(0.76), y: goalTopY - 26 };
        const p2 = { x: goalX + goalW * 0.45, y: restBallY };
        ball = quadBezier(ballStart, p1, p2, easeInOutQuad(arcT));
        ballSpin = -arcT * 6;
        this.recordTrail(ball, arcT);
        showTrail = true;
        trailColor = 'rgba(250, 204, 21, 0.78)';
        if (arcT > 0.88 && arcT < 0.96) {
          this.netRipple = Math.max(this.netRipple, 0.3);
        }
      }

      // Keeper dives early the wrong way
      const diveT = easeOutCubic(clamp((t - 0.45) / 0.55, 0, 1));
      keeper.diveAngle = lerp(0, -1.25, diveT);
      keeper.yOffset = Math.sin(diveT * Math.PI) * 14;

      const cardT = easeOutCubic(clamp((t - 0.68) / 0.4, 0, 1));
      yellowCardAlpha = cardT;
      yellowCardLift = cardT * 18;

      return {
        striker,
        keeper,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        yellowCardAlpha,
        yellowCardLift,
        offsideFlagProgress,
      };
    }

    if (this.mode === 'squad') {
      // Clean composed bottom-corner low driven finish from the penalty spot
      const runT = easeOutCubic(clamp(t / 0.3, 0, 1));
      const strikeT = clamp((t - 0.28) / 0.18, 0, 1);
      const flightT = easeOutCubic(clamp((t - 0.32) / 0.52, 0, 1));

      striker.x = lerp(0.5, 0.61, runT);
      striker.lean = t < 0.28 ? 0.14 : lerp(0.14, 0.32, strikeT);
      striker.kickLeg = t < 0.28 ? lerp(0.2, -0.85, runT) : lerp(-0.85, 0.92, strikeT);
      striker.frontArm = -0.65;
      striker.backArm = 0.7;

      const p0 = { x: px(0.64), y: restBallY };
      if (t < 0.32) {
        ball = p0;
      } else {
        const p1 = { x: px(0.76), y: groundY - 14 };
        const p2 = { x: goalX + goalW * 0.72, y: restBallY - 4 };
        ball = quadBezier(p0, p1, p2, flightT);
        ballSpin = flightT * 16;
        this.recordTrail(ball, flightT);
        showTrail = true;
        trailColor = 'rgba(34, 197, 94, 0.8)';
        if (flightT > 0.8 && flightT < 0.95) {
          this.netRipple = Math.max(this.netRipple, 0.55);
        }
      }

      const diveT = easeOutCubic(clamp((t - 0.36) / 0.5, 0, 1));
      keeper.diveAngle = lerp(0, 1.35, diveT);
      keeper.x = lerp(0.835, 0.845, diveT);
      keeper.yOffset = Math.sin(diveT * Math.PI) * 10;

      return {
        striker,
        keeper,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        yellowCardAlpha,
        yellowCardLift,
        offsideFlagProgress,
      };
    }

    if (this.mode === 'cult-hero') {
      // Curling finesse whip from outside the box into the far upper corner
      const runT = easeOutCubic(clamp(t / 0.32, 0, 1));
      const strikeT = clamp((t - 0.3) / 0.2, 0, 1);
      const flightT = clamp((t - 0.34) / 0.72, 0, 1);

      striker.x = lerp(0.32, 0.44, runT);
      striker.lean = t < 0.3 ? 0.12 : lerp(0.12, -0.18, strikeT);
      striker.kickLeg = t < 0.3 ? lerp(0.15, -0.95, runT) : lerp(-0.95, 1.08, strikeT);
      striker.frontArm = -0.85;
      striker.backArm = 0.85;

      const p0 = { x: px(0.47), y: restBallY };
      if (t < 0.34) {
        ball = p0;
      } else {
        const p1 = { x: px(0.7), y: goalTopY - 42 };
        const p2 = { x: goalX + goalW * 0.75, y: goalTopY + goalH * 0.24 };
        const et = easeOutCubic(flightT);
        ball = quadBezier(p0, p1, p2, et);
        ballSpin = et * 22;
        this.recordTrail(ball, flightT);
        showTrail = true;
        trailColor = 'rgba(56, 189, 248, 0.85)';
        if (flightT > 0.82 && flightT < 0.96) {
          this.netRipple = Math.max(this.netRipple, 0.78);
        }
      }

      const diveT = easeOutCubic(clamp((t - 0.44) / 0.56, 0, 1));
      keeper.diveAngle = lerp(0, 1.18, diveT);
      keeper.yOffset = Math.sin(diveT * Math.PI) * 34;
      keeper.armReach = 0.9;

      return {
        striker,
        keeper,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        yellowCardAlpha,
        yellowCardLift,
        offsideFlagProgress,
      };
    }

    if (this.mode === 'deep-cut') {
      // 30-yard rising volley smashing off the underside of the crossbar and down into the net!
      const hopT = clamp(t / 0.35, 0, 1);
      const strikeT = clamp((t - 0.35) / 0.16, 0, 1);
      const leg1T = clamp((t - 0.38) / 0.46, 0, 1);
      const leg2T = clamp((t - 0.84) / 0.26, 0, 1);

      striker.x = lerp(0.2, 0.3, hopT);
      striker.yOffset = t < 0.55 ? Math.sin(clamp(t / 0.55, 0, 1) * Math.PI) * 16 : 0;
      striker.lean = t < 0.35 ? lerp(0.05, -0.45, hopT) : lerp(-0.45, -0.32, strikeT);
      striker.kickLeg = t < 0.35 ? lerp(0.15, -1.1, hopT) : lerp(-1.1, 1.32, strikeT);
      striker.frontArm = -1.0;
      striker.backArm = 0.95;

      const strikePt = { x: px(0.335), y: groundY - 26 };
      const barHit = { x: goalX + 6, y: goalTopY + 7 };
      const netEnd = { x: goalX + goalW * 0.66, y: groundY - 12 };

      if (t < 0.38) {
        // Ball pops up gently onto striker's laces
        const bounce = Math.sin(hopT * Math.PI * 0.5);
        ball = { x: strikePt.x, y: lerp(restBallY, strikePt.y, bounce) };
      } else if (t < 0.84) {
        const p1 = { x: px(0.62), y: goalTopY - 10 };
        ball = quadBezier(strikePt, p1, barHit, easeOutCubic(leg1T));
        ballSpin = leg1T * 26;
        this.recordTrail(ball, leg1T * 0.75);
        showTrail = true;
        trailColor = 'rgba(168, 85, 247, 0.88)';
      } else {
        if (leg2T < 0.18) {
          this.crossbarShake = 1;
          this.netRipple = Math.max(this.netRipple, 0.9);
        }
        ball = {
          x: lerp(barHit.x, netEnd.x, easeOutCubic(leg2T)),
          y: lerp(barHit.y, netEnd.y, easeOutCubic(leg2T)),
        };
        ballSpin = 26 + leg2T * 10;
        this.recordTrail(ball, 0.75 + leg2T * 0.25);
        showTrail = true;
        trailColor = 'rgba(168, 85, 247, 0.88)';
      }

      const diveT = easeOutCubic(clamp((t - 0.45) / 0.5, 0, 1));
      keeper.diveAngle = lerp(0, 1.05, diveT);
      keeper.yOffset = Math.sin(diveT * Math.PI) * 44;
      keeper.armReach = 1.0;

      return {
        striker,
        keeper,
        ball,
        ballSpin,
        showTrail,
        trailColor,
        yellowCardAlpha,
        yellowCardLift,
        offsideFlagProgress,
      };
    }

    // 'krillion': FULL OVERHEAD BICYCLE KICK INTO TOP BINS + KNEE SLIDE CELEBRATION!
    const leapT = clamp(t / 0.48, 0, 1);
    const flightT = clamp((t - 0.46) / 0.68, 0, 1);
    const slideT = easeOutCubic(clamp((t - 0.95) / 0.85, 0, 1));

    const kickOrigin = { x: px(0.36), y: groundY - 56 };
    if (t < 0.48) {
      // Ball lofts in from midfield while striker launches inverted!
      striker.x = lerp(0.3, 0.36, leapT);
      striker.yOffset = Math.sin(leapT * Math.PI * 0.62) * 46;
      striker.lean = lerp(0.05, -2.55, easeInOutQuad(leapT)); // inverted overhead!
      striker.kickLeg = lerp(0.1, 1.35, easeOutCubic(leapT));
      striker.plantLeg = lerp(-0.1, -0.65, leapT);
      striker.frontArm = -1.1;
      striker.backArm = 1.0;

      const lobStart = { x: px(0.16), y: groundY - 20 };
      const lobApex = { x: px(0.26), y: groundY - 105 };
      ball = quadBezier(lobStart, lobApex, kickOrigin, leapT);
      ballSpin = leapT * 8;
    } else {
      // Striker lands and hits a clean celebratory knee slide across the turf
      const landT = clamp((t - 0.48) / 0.36, 0, 1);
      if (t < 0.95) {
        striker.x = lerp(0.36, 0.4, landT);
        striker.yOffset = lerp(42, 0, easeInOutQuad(landT));
        striker.lean = lerp(-2.55, 0.1, easeOutCubic(landT));
        striker.kickLeg = lerp(1.35, 0.15, landT);
        striker.plantLeg = lerp(-0.65, -0.15, landT);
      } else {
        striker.x = lerp(0.4, 0.56, slideT);
        striker.yOffset = 0;
        striker.lean = -0.22;
        striker.kneeSlide = true;
        striker.frontArm = -1.25;
        striker.backArm = 1.25;
      }

      const p1 = { x: px(0.64), y: goalTopY - 56 };
      const p2 = { x: goalX + goalW * 0.82, y: goalTopY + goalH * 0.16 };
      const et = easeOutCubic(flightT);
      ball = quadBezier(kickOrigin, p1, p2, et);
      ballSpin = 8 + et * 30;
      this.recordTrail(ball, flightT);
      showTrail = true;
      trailColor = 'rgba(0, 229, 195, 0.92)';

      if (flightT > 0.8 && flightT < 0.98) {
        this.netRipple = Math.max(this.netRipple, 1.0);
      }
    }

    const diveT = easeOutCubic(clamp((t - 0.56) / 0.54, 0, 1));
    keeper.diveAngle = lerp(0, 1.28, diveT);
    keeper.yOffset = Math.sin(diveT * Math.PI) * 48;
    keeper.armReach = 1.05;

    return {
      striker,
      keeper,
      ball,
      ballSpin,
      showTrail,
      trailColor,
      yellowCardAlpha,
      yellowCardLift,
      offsideFlagProgress,
    };
  }

  private recordTrail(pt: Vec2, progress: number): void {
    if (progress <= 0.02) {
      this.trailPoints = [pt];
      return;
    }
    const last = this.trailPoints[this.trailPoints.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 6) {
      this.trailPoints.push({ x: pt.x, y: pt.y });
      if (this.trailPoints.length > 48) {
        this.trailPoints.shift();
      }
    }
  }

  private drawChalkArc(ctx: CanvasRenderingContext2D, color: string): void {
    if (this.trailPoints.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([5, 5]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(this.trailPoints[0].x, this.trailPoints[0].y);
    for (let i = 1; i < this.trailPoints.length; i++) {
      ctx.lineTo(this.trailPoints[i].x, this.trailPoints[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawStadiumSilhouette(ctx: CanvasRenderingContext2D, w: number, horizonY: number): void {
    ctx.save();
    // Crisp dark slate grandstand silhouette
    ctx.fillStyle = '#151d26';
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(0, horizonY - 38);
    ctx.lineTo(w * 0.14, horizonY - 56);
    ctx.lineTo(w * 0.86, horizonY - 56);
    ctx.lineTo(w, horizonY - 38);
    ctx.lineTo(w, horizonY);
    ctx.closePath();
    ctx.fill();

    // Crisp stadium fascia bar
    ctx.fillStyle = '#1d2936';
    ctx.fillRect(w * 0.14, horizonY - 56, w * 0.72, 6);

    // Architectural floodlight pylons
    for (const fx of [w * 0.12, w * 0.88]) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx, horizonY - 46);
      ctx.lineTo(fx, horizonY - 122);
      ctx.stroke();

      ctx.fillStyle = '#25313f';
      ctx.fillRect(fx - 13, horizonY - 131, 26, 11);
      ctx.fillStyle = '#f8fafc';
      for (let r = 0; r < 3; r++) {
        ctx.fillRect(fx - 9 + r * 7, horizonY - 128, 4, 5);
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
  ): void {
    const shakeY = this.crossbarShake > 0 ? Math.sin(this.lastNow * 0.06) * this.crossbarShake * 2.5 : 0;
    const ripple = this.netRipple > 0 ? Math.sin(this.lastNow * 0.032) * this.netRipple * 9 : 0;

    const topBackX = goalX + goalW * 0.72 + ripple * 0.6;
    const botBackX = goalX + goalW + ripple;
    const botY = goalTopY + goalH;

    ctx.save();
    // Subtle shaded interior inside net
    ctx.fillStyle = 'rgba(10, 32, 20, 0.34)';
    ctx.beginPath();
    ctx.moveTo(goalX, goalTopY + shakeY);
    ctx.lineTo(topBackX, goalTopY + 12 + shakeY);
    ctx.lineTo(botBackX, botY);
    ctx.lineTo(goalX, botY);
    ctx.closePath();
    ctx.fill();

    // Crisp bright white geometric net mesh
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 1;
    const cols = 6;
    for (let c = 1; c <= cols; c++) {
      const f = c / cols;
      ctx.beginPath();
      ctx.moveTo(lerp(goalX, topBackX, f), lerp(goalTopY + shakeY, goalTopY + 12 + shakeY, f));
      ctx.lineTo(lerp(goalX, botBackX, f), botY);
      ctx.stroke();
    }
    const rows = 7;
    for (let r = 1; r < rows; r++) {
      const f = r / rows;
      const rightX = lerp(topBackX, botBackX, f) + Math.sin(f * Math.PI) * ripple * 0.8;
      ctx.beginPath();
      ctx.moveTo(goalX, lerp(goalTopY + shakeY, botY, f));
      ctx.lineTo(rightX, lerp(goalTopY + 12 + shakeY, botY, f));
      ctx.stroke();
    }

    // Back stanchion support
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(goalX, goalTopY + shakeY);
    ctx.lineTo(topBackX, goalTopY + 12 + shakeY);
    ctx.lineTo(botBackX, botY);
    ctx.lineTo(goalX, botY);
    ctx.stroke();
    ctx.restore();
  }

  private drawGoalFront(
    ctx: CanvasRenderingContext2D,
    goalX: number,
    goalTopY: number,
    goalH: number,
  ): void {
    const shakeY = this.crossbarShake > 0 ? Math.sin(this.lastNow * 0.06) * this.crossbarShake * 2.5 : 0;
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(goalX, goalTopY + goalH);
    ctx.lineTo(goalX, goalTopY + shakeY);
    ctx.lineTo(goalX + 8, goalTopY + shakeY);
    ctx.stroke();
    ctx.restore();
  }

  private drawStriker(ctx: CanvasRenderingContext2D, x: number, groundY: number, pose: Pose): void {
    ctx.save();
    // Flat ground shadow
    const shadowScale = Math.max(0.45, 1 - pose.yOffset / 110);
    ctx.fillStyle = 'rgba(7, 35, 18, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x, groundY + 2, 16 * shadowScale, 4 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Anchor hip position
    const hipY = pose.kneeSlide ? groundY - 12 : groundY - 26 - pose.yOffset;
    ctx.translate(x, hipY);
    ctx.rotate(pose.lean);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pose.kneeSlide) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-10, 10);
      ctx.lineTo(-22, 11);
      ctx.moveTo(3, 1);
      ctx.lineTo(-4, 10);
      ctx.lineTo(-16, 12);
      ctx.stroke();
    } else {
      // Plant leg (back)
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4.8;
      const pKneeX = Math.sin(pose.plantLeg) * 13;
      const pKneeY = Math.cos(pose.plantLeg) * 13;
      const pFootX = pKneeX + Math.sin(pose.plantLeg - 0.15) * 13;
      const pFootY = pKneeY + Math.cos(pose.plantLeg - 0.15) * 13;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(pKneeX, pKneeY);
      ctx.lineTo(pFootX, pFootY);
      ctx.stroke();

      // Kicking leg (front)
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      const kKneeX = Math.sin(pose.kickLeg) * 13;
      const kKneeY = Math.cos(pose.kickLeg) * 13;
      const kFootX = kKneeX + Math.sin(pose.kickLeg + 0.18) * 13;
      const kFootY = kKneeY + Math.cos(pose.kickLeg + 0.18) * 13;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(kKneeX, kKneeY);
      ctx.lineTo(kFootX, kFootY);
      ctx.stroke();

      // Vivid red boots
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(pFootX + 2, pFootY, 3.4, 0, Math.PI * 2);
      ctx.arc(kFootX + 2, kFootY, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Back arm
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(Math.sin(pose.backArm) * 17, -18 + Math.cos(pose.backArm) * 15);
    ctx.stroke();

    // Crisp bright white striker jersey with red chest band
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(-6.5, -22, 13, 21, 5);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-6.5, -14, 13, 4);

    // Deep navy shorts
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-6.5, -4, 13, 8, 3);
    ctx.fill();

    // Front arm
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(Math.sin(pose.frontArm) * 18, -18 + Math.cos(pose.frontArm) * 15);
    ctx.stroke();

    // Head
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(0.5, -29, 6.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawGoalkeeper(
    ctx: CanvasRenderingContext2D,
    x: number,
    groundY: number,
    keeper: KeeperPose,
  ): void {
    ctx.save();
    ctx.fillStyle = 'rgba(7, 35, 18, 0.42)';
    ctx.beginPath();
    ctx.ellipse(x, groundY + 2, keeper.sprawled ? 22 : 14, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const hipY = keeper.sprawled ? groundY - 7 : groundY - 25 - keeper.yOffset;
    ctx.translate(x, hipY);
    ctx.rotate(keeper.diveAngle);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Dark legs
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(-2, 0);
    ctx.lineTo(-6, 23);
    ctx.moveTo(2, 0);
    ctx.lineTo(6, 23);
    ctx.stroke();

    // Vivid keeper kit (amber/orange pops clearly against green turf!)
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.roundRect(-6.5, -22, 13, 22, 5);
    ctx.fill();

    // Reaching arms
    const reachY = -19 - keeper.armReach * 16;
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-4, -18);
    ctx.lineTo(-14, reachY);
    ctx.moveTo(4, -18);
    ctx.lineTo(12, reachY + 4);
    ctx.stroke();

    // Bright white keeper gloves
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-14, reachY, 3.4, 0, Math.PI * 2);
    ctx.arc(12, reachY + 4, 3.4, 0, Math.PI * 2);
    ctx.fill();

    // Head
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(0, -29, 5.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawBall(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    groundY: number,
    spin: number,
  ): void {
    const r = 6.5;
    const heightAbove = Math.max(0, groundY - r - y);
    const shScale = Math.max(0.3, 1 - heightAbove / 170);

    ctx.save();
    ctx.fillStyle = 'rgba(7, 35, 18, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x, groundY + 2, 7.5 * shScale, 2.4 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(x, y);
    ctx.rotate(spin);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawYellowCard(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    alpha: number,
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(0.12);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.roundRect(-9, -12, 18, 24, 3);
    ctx.fill();
    ctx.restore();
  }

  private drawOffsideFlag(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    progress: number,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(lerp(0.85, -0.35, progress));
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -36);
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, -36, 20, 13);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(10, -36, 10, 6.5);
    ctx.restore();
  }

  destroy(): void {
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.resize);
  }
}
