import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
} from '../types';
import { createLayerCache, createOffscreen, type LayerCache } from '../core/cache';
import { TAU, clamp, lerp, roundedRectPath, safeRadius } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient, drawBrassRod } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface DopplerProps {
  sourceFreqHz: number;
  waveSpeedMs: number;
  mach: number;
  cycleSeconds: number;
  caption: boolean;
}

const CASE_X = 152;
const CASE_Y = 74;
const CASE_W = 1616;
const CASE_H = 876;
const TANK_X = 200;
const TANK_Y = 114;
const TANK_W = 1520;
const TANK_H = 456;
const TANK_CX = TANK_X + TANK_W * 0.5;
const TANK_CY = TANK_Y + TANK_H * 0.5;
const MIC_LEFT_X = TANK_X + 38;
const MIC_RIGHT_X = TANK_X + TANK_W - 38;
const SHUTTLE_AMP = 445;

const CHART_X = 242;
const CHART_Y = 602;
const CHART_W = 1436;
const CHART_H = 304;
const PEN_X = CHART_X + CHART_W - 110;

const chassisCache: LayerCache<OffscreenCanvas | HTMLCanvasElement | null> = createLayerCache(4);

/** Classical moving-source Doppler frequency f' = f * c / (c - v_toward). */
export function dopplerFrequency(
  sourceFreq: number,
  waveSpeed: number,
  radialVelocity: number,
): number {
  const f0 = Math.max(1e-3, sourceFreq);
  const c = Math.max(1e-3, waveSpeed);
  const v = clamp(radialVelocity, -c * 0.95, c * 0.95);
  return (f0 * c) / (c - v);
}

/** Observed acoustic wavelength λ' = c / f' along the line of sight. */
export function dopplerWavelength(
  sourceFreq: number,
  waveSpeed: number,
  radialVelocity: number,
): number {
  const c = Math.max(1e-3, waveSpeed);
  return c / dopplerFrequency(sourceFreq, c, radialVelocity);
}

/** Harmonic linear carriage kinematics: peaks in velocity at t = 0 and t = T. */
export function sourcePositionAt(
  t: number,
  centerX: number,
  amplitude: number,
  cycleSeconds: number,
): { x: number; vx: number } {
  const omega = TAU / Math.max(1e-3, cycleSeconds);
  return {
    x: centerX + amplitude * Math.sin(omega * t),
    vx: amplitude * omega * Math.cos(omega * t),
  };
}

/** Solves exact retarded emission time τ <= t where c(t − τ) = |x_obs − x_s(τ)|. */
export function retardedTime(
  t: number,
  observerX: number,
  centerX: number,
  amplitude: number,
  cycleSeconds: number,
  waveSpeedPx: number,
): number {
  const c = Math.max(1e-3, waveSpeedPx);
  const maxDelay = (Math.abs(observerX - centerX) + Math.abs(amplitude)) / c + 0.25;
  let lo = t - maxDelay;
  let hi = t;
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) * 0.5;
    const sx = sourcePositionAt(mid, centerX, amplitude, cycleSeconds).x;
    const arrival = mid + Math.abs(observerX - sx) / c;
    if (arrival < t) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

function drawStaticChassis(ctx: CanvasCtx): void {
  for (const [dx, dy, grow, alpha] of [
    [40, 48, 22, 0.14],
    [22, 28, 10, 0.22],
    [10, 14, 4, 0.3],
  ] as const) {
    roundedRectPath(
      ctx,
      CASE_X + dx - grow * 0.5,
      CASE_Y + dy - grow * 0.5,
      CASE_W + grow,
      CASE_H + grow,
      20,
    );
    ctx.fillStyle = `rgba(12,16,20,${alpha})`;
    ctx.fill();
  }

  // Machined gunmetal-anodized laboratory instrument housing
  const shell = ctx.createLinearGradient(CASE_X, CASE_Y, CASE_X + CASE_W, CASE_Y + CASE_H);
  shell.addColorStop(0, '#313942');
  shell.addColorStop(0.45, '#21272E');
  shell.addColorStop(1, '#14181D');
  roundedRectPath(ctx, CASE_X, CASE_Y, CASE_W, CASE_H, 18);
  ctx.fillStyle = shell;
  ctx.fill();

  roundedRectPath(ctx, CASE_X + 2, CASE_Y + 2, CASE_W - 4, CASE_H - 4, 17);
  ctx.strokeStyle = 'rgba(232,240,246,0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Recessed acoustic basin backing
  const bg = ctx.createRadialGradient(TANK_CX, TANK_CY, 40, TANK_CX, TANK_CY, TANK_W * 0.62);
  bg.addColorStop(0, '#121C24');
  bg.addColorStop(0.75, '#0B1117');
  bg.addColorStop(1, '#06090D');
  roundedRectPath(ctx, TANK_X, TANK_Y, TANK_W, TANK_H, 10);
  ctx.fillStyle = bg;
  ctx.fill();

  // Twin ground-steel linear guide rails across the acoustic chamber
  for (const ry of [TANK_CY - 22, TANK_CY + 22]) {
    const rail = ctx.createLinearGradient(0, ry - 4, 0, ry + 4);
    rail.addColorStop(0, '#444E57');
    rail.addColorStop(0.35, '#CBD4DC');
    rail.addColorStop(0.7, '#707B86');
    rail.addColorStop(1, '#262C33');
    ctx.fillStyle = rail;
    ctx.fillRect(TANK_X + 58, ry - 3.5, TANK_W - 116, 7);
  }

  // Turned brass paper feed rollers flanking the strip-chart platen
  for (const rx of [CHART_X - 36, CHART_X + CHART_W + 6]) {
    roundedRectPath(ctx, rx, CHART_Y - 6, 30, CHART_H + 12, 6);
    ctx.fillStyle = brassLinearGradient(ctx, rx, CHART_Y, rx + 30, CHART_Y);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,244,212,0.34)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  for (const [sx, sy, ang] of [
    [CASE_X + 26, CASE_Y + 24, 0.5],
    [CASE_X + CASE_W - 26, CASE_Y + 24, 1.3],
    [CASE_X + 26, CASE_Y + CASE_H - 24, 2.1],
    [CASE_X + CASE_W - 26, CASE_Y + CASE_H - 24, 0.9],
    [CASE_X + 26, 588, 1.8],
    [CASE_X + CASE_W - 26, 588, 0.3],
  ] as const) {
    drawScrew(ctx, sx, sy, 8, ang, 'steel');
  }
}

function drawAcousticField(
  ctx: CanvasCtx,
  t: number,
  cycleSeconds: number,
  waveSpeedPx: number,
  emitRate: number,
): void {
  ctx.save();
  roundedRectPath(ctx, TANK_X, TANK_Y, TANK_W, TANK_H, 10);
  ctx.clip();

  // Exact retarded-time Huygens wavefront rings emitted at discrete pulses k / emitRate
  const maxAge = 8.4;
  const kEnd = Math.floor(t * emitRate);
  const kStart = Math.floor((t - maxAge) * emitRate);
  for (let k = kStart; k <= kEnd; k += 1) {
    const tEmit = k / emitRate;
    const age = t - tEmit;
    if (age <= 0.005 || age > maxAge) continue;
    const r = waveSpeedPx * age;
    const ex = sourcePositionAt(tEmit, TANK_CX, SHUTTLE_AMP, cycleSeconds).x;
    const fade = clamp(1 - age / maxAge, 0, 1);
    const alpha = 0.08 + 0.78 * fade * fade;

    ctx.strokeStyle = `rgba(224,186,118,${(alpha * 0.22).toFixed(3)})`;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.arc(ex, TANK_CY, safeRadius(r, 1), 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = `rgba(246,232,198,${alpha.toFixed(3)})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(ex, TANK_CY, safeRadius(r, 1), 0, TAU);
    ctx.stroke();
  }

  // Stationary brass condenser microphones mounted at left (A) and right (B) ends
  for (const [mx, dir] of [
    [MIC_LEFT_X, 1],
    [MIC_RIGHT_X, -1],
  ] as const) {
    const x0 = dir > 0 ? mx - 30 : mx;
    ctx.fillStyle = brassLinearGradient(ctx, x0, TANK_CY - 24, x0, TANK_CY + 24);
    roundedRectPath(ctx, x0, TANK_CY - 24, 30, 48, 5);
    ctx.fill();
    ctx.fillStyle = '#3B2810';
    ctx.fillRect(mx - (dir > 0 ? 4 : 2), TANK_CY - 18, 6, 36);
  }

  // Moving turned-brass acoustic emitter carriage
  const cur = sourcePositionAt(t, TANK_CX, SHUTTLE_AMP, cycleSeconds);
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  roundedRectPath(ctx, cur.x - 28, TANK_CY - 30, 66, 72, 10);
  ctx.fill();

  const car = brassLinearGradient(ctx, cur.x - 32, TANK_CY - 34, cur.x + 32, TANK_CY + 34);
  roundedRectPath(ctx, cur.x - 32, TANK_CY - 34, 64, 68, 10);
  ctx.fillStyle = car;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,244,212,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Pulsing brass diaphragm jewel synchronized with wave emission phase
  const pulse = 0.5 + 0.5 * Math.cos(TAU * emitRate * t);
  const jewel = ctx.createRadialGradient(cur.x - 4, TANK_CY - 4, 2, cur.x, TANK_CY, 18);
  jewel.addColorStop(0, '#FFF6DA');
  jewel.addColorStop(0.5, `rgba(224,140,62,${(0.65 + 0.35 * pulse).toFixed(3)})`);
  jewel.addColorStop(1, '#582B0C');
  ctx.fillStyle = jewel;
  ctx.beginPath();
  ctx.arc(cur.x, TANK_CY, 16, 0, TAU);
  ctx.fill();

  // Subtle recessed glass inner bevel shadow
  roundedRectPath(ctx, TANK_X + 1, TANK_Y + 1, TANK_W - 2, TANK_H - 2, 9);
  ctx.strokeStyle = 'rgba(0,0,0,0.62)';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();
}

function drawStripRecorder(
  ctx: CanvasCtx,
  t: number,
  cfg: DopplerProps,
  waveSpeedPx: number,
  emitRate: number,
): void {
  const winSec = 8.4;
  const traceW = PEN_X - (CHART_X + 24);
  const paper = ctx.createLinearGradient(CHART_X, CHART_Y, CHART_X, CHART_Y + CHART_H);
  paper.addColorStop(0, '#E8DDC4');
  paper.addColorStop(0.08, '#F6EFE0');
  paper.addColorStop(0.92, '#F2E8D4');
  paper.addColorStop(1, '#DDD0B4');
  ctx.fillStyle = paper;
  ctx.fillRect(CHART_X, CHART_Y, CHART_W, CHART_H);

  // Scrolling archival chart ruling lines locked to paper feed speed
  ctx.save();
  ctx.beginPath();
  ctx.rect(CHART_X, CHART_Y, CHART_W, CHART_H);
  ctx.clip();

  const pxPerSec = traceW / winSec;
  const stepX = pxPerSec * 0.5;
  const scrollOffset = (((t * pxPerSec) % stepX) + stepX) % stepX;
  ctx.strokeStyle = 'rgba(56,104,118,0.20)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = PEN_X - scrollOffset; x >= CHART_X; x -= stepX) {
    ctx.moveTo(x, CHART_Y);
    ctx.lineTo(x, CHART_Y + CHART_H);
  }
  for (let y = CHART_Y + 24; y < CHART_Y + CHART_H; y += 24) {
    ctx.moveTo(CHART_X, y);
    ctx.lineTo(CHART_X + CHART_W, y);
  }
  ctx.stroke();

  // Horizontal brass divider between MIC A (top) and MIC B (bottom) tracks
  const midY = CHART_Y + CHART_H * 0.5;
  ctx.strokeStyle = 'rgba(42,64,74,0.44)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(CHART_X, midY);
  ctx.lineTo(CHART_X + CHART_W, midY);
  ctx.stroke();

  const tracks = [
    { obsX: MIC_LEFT_X, baseY: CHART_Y + 76, color: '#B23326', label: 'MIC A' },
    { obsX: MIC_RIGHT_X, baseY: CHART_Y + 228, color: '#1B5585', label: 'MIC B' },
  ] as const;

  const samples = 240;
  const ampY = 48;
  const cur = sourcePositionAt(t, TANK_CX, SHUTTLE_AMP, cfg.cycleSeconds);
  const vMaxPx = SHUTTLE_AMP * (TAU / cfg.cycleSeconds);
  const vxMs = (cur.vx / Math.max(1e-3, vMaxPx)) * cfg.mach * cfg.waveSpeedMs;

  for (const tr of tracks) {
    let tipY = tr.baseY;
    ctx.strokeStyle = tr.color;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= samples; i += 1) {
      const u = i / samples;
      const ts = t - (1 - u) * winSec;
      const tau = retardedTime(ts, tr.obsX, TANK_CX, SHUTTLE_AMP, cfg.cycleSeconds, waveSpeedPx);
      const val = Math.sin(TAU * emitRate * tau);
      const x = lerp(CHART_X + 24, PEN_X, u);
      const y = tr.baseY - val * ampY;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      if (i === samples) tipY = y;
    }
    ctx.stroke();

    // Pivoted brass-and-steel galvanometer stylus arm touching live ink tip
    const pivX = CHART_X + CHART_W - 22;
    drawBrassRod(ctx, pivX, tr.baseY, PEN_X, tipY, 5);
    ctx.fillStyle = brassRadialGradient(ctx, pivX, tr.baseY, 13);
    ctx.beginPath();
    ctx.arc(pivX, tr.baseY, 13, 0, TAU);
    ctx.fill();
    ctx.fillStyle = tr.color;
    ctx.beginPath();
    ctx.arc(PEN_X, tipY, 4.5, 0, TAU);
    ctx.fill();

    // Direct silkscreened channel tag & live acoustic Hz readout on chart margin
    const radialV = tr.obsX < TANK_CX ? -vxMs : vxMs;
    const obsHz = dopplerFrequency(cfg.sourceFreqHz, cfg.waveSpeedMs, radialV);
    roundedRectPath(ctx, CHART_X + 18, tr.baseY - 62, 246, 38, 4);
    ctx.fillStyle = 'rgba(246,239,224,0.92)';
    ctx.fill();
    ctx.strokeStyle = tr.color;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = tr.color;
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${tr.label}  ${Math.round(obsHz)} Hz`, CHART_X + 30, tr.baseY - 42);
  }
  ctx.restore();
}

const DEFAULTS: DopplerProps = {
  sourceFreqHz: 440,
  waveSpeedMs: 343,
  mach: 0.5,
  cycleSeconds: 24,
  caption: true,
};

export const doppler: Plate<DopplerProps> = definePlate<DopplerProps>({
  name: 'doppler',
  title: 'Acoustic Doppler Tank',
  about:
    'A moving brass transducer compresses wavefronts ahead while dual chart pens trace the shifted frequencies.',
  duration: 24,
  theme: 'paper',
  surface: 'brushed-steel',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<DopplerProps>): void {
    const cfg: DopplerProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const mach = clamp(cfg.mach, 0.05, 0.85);
    const cycleS = Math.max(4, cfg.cycleSeconds);
    const vMaxPx = SHUTTLE_AMP * (TAU / cycleS);
    const waveSpeedPx = vMaxPx / mach;
    const emitRate = 1.65;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'brushed-steel', STAGE_WIDTH, STAGE_HEIGHT, 47);

      if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
        const layer = chassisCache.get('chassis', () =>
          createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => drawStaticChassis(octx)),
        );
        if (layer) ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        else drawStaticChassis(ctx);
      } else {
        drawStaticChassis(ctx);
      }

      drawAcousticField(ctx, t, cycleS, waveSpeedPx, emitRate);
      drawStripRecorder(ctx, t, { ...cfg, mach, cycleSeconds: cycleS }, waveSpeedPx, emitRate);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Acoustic Doppler Tank', {
          surface: 'brushed-steel',
          formula: 'f′ = f · c / (c − v cos θ)',
        });
      }
    });
  },
});
