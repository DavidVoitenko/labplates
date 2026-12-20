import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
  type Point,
} from '../types';
import { TAU, clamp, degToRad, lerp, roundedRectPath, safeRadius } from '../core/math';
import { rgba, type Rgb } from '../core/color';
import { createLayerCache, createOffscreen } from '../core/cache';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface DoublePendulumState {
  theta1: number;
  omega1: number;
  theta2: number;
  omega2: number;
}

export interface DoublePendulumParams {
  m1: number;
  m2: number;
  l1: number;
  l2: number;
  gravity: number;
}

export interface DoublePendulumProps extends DoublePendulumParams {
  theta1: number;
  theta2: number;
  deltaDeg: number;
  trailSeconds: number;
  caption: boolean;
}

interface TrajectoryBundle {
  stepDt: number;
  a: DoublePendulumState[];
  b: DoublePendulumState[];
}

const DURATION = 24;
const PRE_ROLL = 2.15;
const SIM_DT = 0.0025;
const SAMPLE_STRIDE = 2;
// Pivot offset left with 418px total arm reach (836px diameter = 77% of 1080px height)
const PIVOT_X = 760;
const PIVOT_Y = 516;
const ARM_PX = 209;
const GOLD_TRACE: Rgb = [236, 184, 98];
const STEEL_TRACE: Rgb = [148, 206, 214];

const trajectoryCache = createLayerCache<TrajectoryBundle>(8);
const mountCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

/** Exact total mechanical energy T + V of a planar double pendulum. */
export function doublePendulumEnergy(s: DoublePendulumState, p: DoublePendulumParams): number {
  const m1 = Math.max(1e-6, p.m1);
  const m2 = Math.max(1e-9, p.m2);
  const l1 = Math.max(1e-4, p.l1);
  const l2 = Math.max(1e-4, p.l2);
  const g = Math.max(1e-4, p.gravity);
  const kinetic =
    0.5 * (m1 + m2) * l1 * l1 * s.omega1 * s.omega1 +
    0.5 * m2 * l2 * l2 * s.omega2 * s.omega2 +
    m2 * l1 * l2 * s.omega1 * s.omega2 * Math.cos(s.theta1 - s.theta2);
  const potential = -(m1 + m2) * g * l1 * Math.cos(s.theta1) - m2 * g * l2 * Math.cos(s.theta2);
  return kinetic + potential;
}

/** Exact Euler-Lagrange angular accelerations for a frictionless double pendulum. */
export function doublePendulumDerivatives(
  s: DoublePendulumState,
  p: DoublePendulumParams,
): DoublePendulumState {
  const m1 = Math.max(1e-6, p.m1);
  const m2 = Math.max(1e-9, p.m2);
  const l1 = Math.max(1e-4, p.l1);
  const l2 = Math.max(1e-4, p.l2);
  const g = Math.max(1e-4, p.gravity);
  const d = s.theta1 - s.theta2;
  const sd = Math.sin(d);
  const cd = Math.cos(d);
  const denom = 2 * m1 + m2 - m2 * Math.cos(2 * d);

  const num1 =
    -g * (2 * m1 + m2) * Math.sin(s.theta1) -
    m2 * g * Math.sin(s.theta1 - 2 * s.theta2) -
    2 * sd * m2 * (s.omega2 * s.omega2 * l2 + s.omega1 * s.omega1 * l1 * cd);
  const num2 =
    2 *
    sd *
    (s.omega1 * s.omega1 * l1 * (m1 + m2) +
      g * (m1 + m2) * Math.cos(s.theta1) +
      s.omega2 * s.omega2 * l2 * m2 * cd);

  return {
    theta1: s.omega1,
    omega1: num1 / (l1 * denom),
    theta2: s.omega2,
    omega2: num2 / (l2 * denom),
  };
}

function addScaled(
  a: DoublePendulumState,
  k: DoublePendulumState,
  scale: number,
): DoublePendulumState {
  return {
    theta1: a.theta1 + k.theta1 * scale,
    omega1: a.omega1 + k.omega1 * scale,
    theta2: a.theta2 + k.theta2 * scale,
    omega2: a.omega2 + k.omega2 * scale,
  };
}

/** Single 4th-order Runge-Kutta integration step. */
export function rk4Step(
  state: DoublePendulumState,
  params: DoublePendulumParams,
  dt: number,
): DoublePendulumState {
  const k1 = doublePendulumDerivatives(state, params);
  const k2 = doublePendulumDerivatives(addScaled(state, k1, dt * 0.5), params);
  const k3 = doublePendulumDerivatives(addScaled(state, k2, dt * 0.5), params);
  const k4 = doublePendulumDerivatives(addScaled(state, k3, dt), params);
  const c = dt / 6;
  return {
    theta1: state.theta1 + c * (k1.theta1 + 2 * k2.theta1 + 2 * k3.theta1 + k4.theta1),
    omega1: state.omega1 + c * (k1.omega1 + 2 * k2.omega1 + 2 * k3.omega1 + k4.omega1),
    theta2: state.theta2 + c * (k1.theta2 + 2 * k2.theta2 + 2 * k3.theta2 + k4.theta2),
    omega2: state.omega2 + c * (k1.omega2 + 2 * k2.omega2 + 2 * k3.omega2 + k4.omega2),
  };
}

function getTrajectory(cfg: DoublePendulumProps): TrajectoryBundle {
  const key = [
    cfg.m1,
    cfg.m2,
    cfg.l1,
    cfg.l2,
    cfg.gravity,
    cfg.theta1,
    cfg.theta2,
    cfg.deltaDeg,
  ].join(':');
  return trajectoryCache.get(key, () => {
    const totalSteps = Math.ceil((DURATION + PRE_ROLL + 0.5) / SIM_DT);
    let sa: DoublePendulumState = { theta1: cfg.theta1, omega1: 0, theta2: cfg.theta2, omega2: 0 };
    let sb: DoublePendulumState = {
      theta1: cfg.theta1 + degToRad(cfg.deltaDeg),
      omega1: 0,
      theta2: cfg.theta2,
      omega2: 0,
    };
    const a: DoublePendulumState[] = [sa];
    const b: DoublePendulumState[] = [sb];
    for (let i = 1; i <= totalSteps; i += 1) {
      sa = rk4Step(sa, cfg, SIM_DT);
      sb = rk4Step(sb, cfg, SIM_DT);
      if (i % SAMPLE_STRIDE === 0) {
        a.push(sa);
        b.push(sb);
      }
    }
    return { stepDt: SIM_DT * SAMPLE_STRIDE, a, b };
  });
}

function sampleState(
  series: readonly DoublePendulumState[],
  idxFloat: number,
): DoublePendulumState {
  const maxIdx = series.length - 1;
  const clamped = clamp(idxFloat, 0, maxIdx);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(maxIdx, i0 + 1);
  const u = clamped - i0;
  const s0 = series[i0];
  const s1 = series[i1];
  return {
    theta1: lerp(s0.theta1, s1.theta1, u),
    omega1: lerp(s0.omega1, s1.omega1, u),
    theta2: lerp(s0.theta2, s1.theta2, u),
    omega2: lerp(s0.omega2, s1.omega2, u),
  };
}

function jointPositions(
  s: DoublePendulumState,
  l1Px: number,
  l2Px: number,
): { p1: Point; p2: Point } {
  const p1 = { x: PIVOT_X + Math.sin(s.theta1) * l1Px, y: PIVOT_Y + Math.cos(s.theta1) * l1Px };
  const p2 = { x: p1.x + Math.sin(s.theta2) * l2Px, y: p1.y + Math.cos(s.theta2) * l2Px };
  return { p1, p2 };
}

function renderStaticMount(ctx: CanvasCtx, r1: number, rTotal: number): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(218,176,104,0.24)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(PIVOT_X, PIVOT_Y, rTotal, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(218,176,104,0.16)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(PIVOT_X, PIVOT_Y, r1, 0, TAU);
  ctx.stroke();

  for (let i = 0; i < 36; i += 1) {
    const a = (i / 36) * TAU;
    const major = i % 3 === 0;
    const inner = rTotal - (major ? 16 : 8);
    ctx.strokeStyle = major ? 'rgba(226,188,118,0.44)' : 'rgba(226,188,118,0.20)';
    ctx.lineWidth = major ? 2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(PIVOT_X + Math.cos(a) * inner, PIVOT_Y + Math.sin(a) * inner);
    ctx.lineTo(PIVOT_X + Math.cos(a) * rTotal, PIVOT_Y + Math.sin(a) * rTotal);
    ctx.stroke();
  }

  const housingR = 54;
  ctx.fillStyle = 'rgba(8,4,2,0.52)';
  ctx.beginPath();
  ctx.arc(PIVOT_X + 10, PIVOT_Y + 14, housingR + 6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = brassRadialGradient(ctx, PIVOT_X, PIVOT_Y, housingR);
  ctx.beginPath();
  ctx.arc(PIVOT_X, PIVOT_Y, housingR, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,244,214,0.34)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI * 0.25 + (i * TAU) / 4;
    drawScrew(ctx, PIVOT_X + Math.cos(a) * 38, PIVOT_Y + Math.sin(a) * 38, 6.2, a + 0.5, 'brass');
  }
  ctx.restore();
}

function drawStaticMount(ctx: CanvasCtx, r1: number, rTotal: number): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const key = `mount_v2:${Math.round(r1)}:${Math.round(rTotal)}`;
    const layer = mountCache.get(key, () =>
      createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => renderStaticMount(octx, r1, rTotal)),
    );
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  renderStaticMount(ctx, r1, rTotal);
}

function drawTrail(
  ctx: CanvasCtx,
  series: readonly DoublePendulumState[],
  headIdx: number,
  tailIdx: number,
  l1Px: number,
  l2Px: number,
  rgb: Rgb,
): void {
  const count = headIdx - tailIdx;
  if (count < 2) return;
  const bands = 14;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let b = 0; b < bands; b += 1) {
    const i0 = tailIdx + Math.floor((b / bands) * count);
    const i1 = tailIdx + Math.max(i0 - tailIdx + 1, Math.floor(((b + 1) / bands) * count));
    const age = (b + 1) / bands;
    const alpha = clamp(0.06 + 0.86 * age * age, 0, 0.92);
    ctx.beginPath();
    for (let i = i0; i <= i1; i += 1) {
      const pt = jointPositions(series[i], l1Px, l2Px).p2;
      if (i === i0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.strokeStyle = rgba(rgb, alpha * 0.28);
    ctx.lineWidth = 7.5 * (0.4 + 0.6 * age);
    ctx.stroke();
    ctx.strokeStyle = rgba(rgb, alpha);
    ctx.lineWidth = 2.8 * (0.55 + 0.45 * age);
    ctx.stroke();
  }
  ctx.restore();
}

function drawLink(
  ctx: CanvasCtx,
  a: Point,
  b: Point,
  width: number,
  brass: boolean,
  shadowDx: number,
  shadowDy: number,
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ang = Math.atan2(dy, dx);

  ctx.save();
  ctx.translate(a.x + shadowDx, a.y + shadowDy);
  ctx.rotate(ang);
  ctx.fillStyle = 'rgba(6,3,1,0.34)';
  roundedRectPath(ctx, -width * 0.5, -width * 0.5, len + width, width, width * 0.5);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(ang);
  const grad = ctx.createLinearGradient(0, -width * 0.5, 0, width * 0.5);
  if (brass) {
    grad.addColorStop(0, '#74501D');
    grad.addColorStop(0.26, '#F7E2B6');
    grad.addColorStop(0.56, '#BC8D43');
    grad.addColorStop(1, '#4E3311');
  } else {
    grad.addColorStop(0, '#44535E');
    grad.addColorStop(0.26, '#E4EDF4');
    grad.addColorStop(0.56, '#8FA1AE');
    grad.addColorStop(1, '#2B353D');
  }
  ctx.fillStyle = grad;
  roundedRectPath(ctx, -width * 0.5, -width * 0.5, len + width, width, width * 0.5);
  ctx.fill();
  if (len > 90) {
    ctx.fillStyle = 'rgba(14,10,6,0.52)';
    roundedRectPath(ctx, width * 1.1, -width * 0.19, len - width * 2.2, width * 0.38, width * 0.18);
    ctx.fill();
  }
  ctx.restore();
}

function drawBob(
  ctx: CanvasCtx,
  p: Point,
  radius: number,
  brass: boolean,
  shadowDx: number,
  shadowDy: number,
): void {
  const r = safeRadius(radius, 8);
  ctx.save();
  const sh = ctx.createRadialGradient(
    p.x + shadowDx,
    p.y + shadowDy,
    r * 0.15,
    p.x + shadowDx,
    p.y + shadowDy,
    r * 1.55,
  );
  sh.addColorStop(0, 'rgba(6,3,1,0.54)');
  sh.addColorStop(1, 'rgba(6,3,1,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(p.x + shadowDx, p.y + shadowDy, r * 1.55, 0, TAU);
  ctx.fill();

  if (brass) {
    ctx.fillStyle = brassRadialGradient(ctx, p.x, p.y, r);
  } else {
    const g = ctx.createRadialGradient(p.x - r * 0.34, p.y - r * 0.36, 1, p.x, p.y, r);
    g.addColorStop(0, '#F5FAFD');
    g.addColorStop(0.28, '#B8CCD9');
    g.addColorStop(0.68, '#586B78');
    g.addColorStop(1, '#222C34');
    ctx.fillStyle = g;
  }
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = brass ? 'rgba(255,244,212,0.42)' : 'rgba(230,244,252,0.42)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = brass ? '#4C3312' : '#1E272E';
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.24, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawBrassPlaque(ctx: CanvasCtx, deltaDeg: number, sepDeg: number): void {
  // Mounted on the right bench completely clear of the 418px pendulum sweep circle (max x = 1208)
  const pw = 368;
  const ph = 164;
  const px = 1424;
  const py = 434;

  ctx.save();
  ctx.fillStyle = 'rgba(6,3,1,0.5)';
  roundedRectPath(ctx, px + 10, py + 14, pw, ph, 8);
  ctx.fill();

  roundedRectPath(ctx, px, py, pw, ph, 8);
  ctx.fillStyle = brassLinearGradient(ctx, px, py, px + pw, py + ph, true);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,204,0.38)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  for (const [sx, sy] of [
    [px + 20, py + 22],
    [px + pw - 20, py + 22],
    [px + 20, py + ph - 22],
    [px + pw - 20, py + ph - 22],
  ] as const) {
    drawScrew(ctx, sx, sy, 5, 0.7, 'brass');
  }

  ctx.fillStyle = '#1A1106';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`OFFSET Δθ₀ ${deltaDeg.toFixed(3)}°`, px + pw * 0.5, py + 54);
  ctx.font = fontSpec('mono', 34, 700);
  ctx.fillText(`Δθ ${sepDeg.toFixed(1).padStart(5, ' ')}°`, px + pw * 0.5, py + 112);
  ctx.restore();
}

function angularSeparationDeg(a: DoublePendulumState, b: DoublePendulumState): number {
  const wrap = (rad: number): number => Math.abs(((((rad + Math.PI) % TAU) + TAU) % TAU) - Math.PI);
  return ((wrap(a.theta1 - b.theta1) + wrap(a.theta2 - b.theta2)) * 180) / Math.PI;
}

const DEFAULTS: DoublePendulumProps = {
  m1: 1,
  m2: 1,
  l1: 0.36,
  l2: 0.36,
  gravity: 9.80665,
  theta1: 2.28,
  theta2: 2.74,
  deltaDeg: 0.001,
  trailSeconds: 11,
  caption: true,
};

export const doublePendulum: Plate<DoublePendulumProps> = definePlate<DoublePendulumProps>({
  name: 'double-pendulum',
  title: 'Double Pendulum',
  about:
    'Two identical double pendulums released 0.001° apart trace twin paths before chaos tears them loose.',
  duration: DURATION,
  theme: 'bench',
  surface: 'walnut',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<DoublePendulumProps>): void {
    const cfg: DoublePendulumProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? clamp(frame.t, 0, DURATION) : 0;
    const traj = getTrajectory(cfg);
    const totalLen = Math.max(1e-3, cfg.l1 + cfg.l2);
    const l1Px = (cfg.l1 / totalLen) * (ARM_PX * 2);
    const l2Px = (cfg.l2 / totalLen) * (ARM_PX * 2);

    // Pre-roll 2.15s so frame t = 0 opens mid-swing with sweeping trails already in motion
    const idxFloat = (t + PRE_ROLL) / traj.stepDt;
    const headIdx = clamp(Math.floor(idxFloat), 0, traj.a.length - 1);
    const tailIdx = Math.max(0, headIdx - Math.round(cfg.trailSeconds / traj.stepDt));
    const stateA = sampleState(traj.a, idxFloat);
    const stateB = sampleState(traj.b, idxFloat);
    const posA = jointPositions(stateA, l1Px, l2Px);
    const posB = jointPositions(stateB, l1Px, l2Px);
    const sepDeg = angularSeparationDeg(stateA, stateB);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'walnut', STAGE_WIDTH, STAGE_HEIGHT, 19);
      drawStaticMount(ctx, l1Px, l1Px + l2Px);
      drawBrassPlaque(ctx, cfg.deltaDeg, sepDeg);

      drawTrail(ctx, traj.b, headIdx, tailIdx, l1Px, l2Px, STEEL_TRACE);
      drawTrail(ctx, traj.a, headIdx, tailIdx, l1Px, l2Px, GOLD_TRACE);

      const pivot: Point = { x: PIVOT_X, y: PIVOT_Y };
      drawLink(ctx, pivot, posB.p1, 18, false, 16, 20);
      drawLink(ctx, posB.p1, posB.p2, 15, false, 20, 25);
      drawBob(ctx, posB.p1, 20, false, 18, 22);
      drawBob(ctx, posB.p2, 26, false, 22, 28);

      drawLink(ctx, pivot, posA.p1, 20, true, 24, 30);
      drawLink(ctx, posA.p1, posA.p2, 16, true, 28, 36);
      drawBob(ctx, posA.p1, 22, true, 26, 32);
      drawBob(ctx, posA.p2, 29, true, 30, 38);

      ctx.fillStyle = brassRadialGradient(ctx, PIVOT_X, PIVOT_Y, 17);
      ctx.beginPath();
      ctx.arc(PIVOT_X, PIVOT_Y, 17, 0, TAU);
      ctx.fill();

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Double Pendulum', {
          surface: 'walnut',
          formula: `RK4 · Δθ₀ = ${cfg.deltaDeg}°`,
        });
      }
    });
  },
});
