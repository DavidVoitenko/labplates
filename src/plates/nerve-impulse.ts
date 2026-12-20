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
import { createLayerCache } from '../core/cache';
import { mixRgb, rgba, type Rgb } from '../core/color';
import { TAU, clamp, lerp, roundedRectPath } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient } from '../materials/brass';
import { drawGlassPane } from '../materials/glass';
import { drawSurface } from '../materials/surface';
import { drawPhosphorTrace } from '../parts/scope';

const V_REST = -65;
const C_M = 1.0;
const G_NA_MAX = 120;
const G_K_MAX = 36;
const G_L = 0.3;
const E_NA = 50;
const E_K = -77;
const E_L = -54.387;

export const HH_BASE_TEMP_C = 6.3;
export const HH_Q10 = 3;

const AMBER_RGB: Rgb = [250, 202, 102];
const BRIGHT_RGB: Rgb = [255, 246, 210];
const TEAL_RGB: Rgb = [96, 198, 208];
const REST_RGB: Rgb = [116, 108, 92];

export interface HodgkinHuxleyState {
  v: number;
  m: number;
  h: number;
  n: number;
}

export interface HodgkinHuxleyTrace {
  dtMs: number;
  v: Float64Array;
  m: Float64Array;
  h: Float64Array;
  n: Float64Array;
  gNa: Float64Array;
  gK: Float64Array;
}

export interface NerveImpulseProps {
  cycleMs: number;
  msPerSecond: number;
  stimCurrent: number;
  temperatureC: number;
  velocityMmPerMs: number;
  axonLengthMm: number;
  caption: boolean;
}

const traceCache = createLayerCache<HodgkinHuxleyTrace>(12);

/** Hodgkin-Huxley (1952) Q10 = 3 rate-scaling factor φ(T) = 3^((T − 6.3) / 10). */
export function hodgkinHuxleyTempFactor(temperatureC = HH_BASE_TEMP_C): number {
  const temp = clamp(Number.isFinite(temperatureC) ? temperatureC : HH_BASE_TEMP_C, 0, 38);
  return Math.pow(HH_Q10, (temp - HH_BASE_TEMP_C) / 10);
}

/** Singularity-safe evaluation of x / (exp(x) - 1) for Hodgkin-Huxley rate terms. */
function vtrap(x: number): number {
  if (Math.abs(x) < 1e-6) return 1 - x * 0.5 + (x * x) / 12;
  if (x > 60) return 0;
  if (x < -60) return -x;
  return x / (Math.exp(x) - 1);
}

function hhRates(vMv: number): {
  am: number;
  bm: number;
  ah: number;
  bh: number;
  an: number;
  bn: number;
} {
  const u = vMv - V_REST;
  return {
    an: 0.1 * vtrap((10 - u) / 10),
    bn: 0.125 * Math.exp(-clamp(u / 80, -60, 60)),
    am: vtrap((25 - u) / 10),
    bm: 4 * Math.exp(-clamp(u / 18, -60, 60)),
    ah: 0.07 * Math.exp(-clamp(u / 20, -60, 60)),
    bh: 1 / (Math.exp(clamp((30 - u) / 10, -60, 60)) + 1),
  };
}

function hhDerivatives(
  s: HodgkinHuxleyState,
  iExt: number,
  temperatureC = HH_BASE_TEMP_C,
): HodgkinHuxleyState {
  const r = hhRates(s.v);
  const phi = hodgkinHuxleyTempFactor(temperatureC);
  const gNa = G_NA_MAX * s.m * s.m * s.m * s.h;
  const gK = G_K_MAX * s.n * s.n * s.n * s.n;
  const iIon = gNa * (s.v - E_NA) + gK * (s.v - E_K) + G_L * (s.v - E_L);
  return {
    v: (iExt - iIon) / C_M,
    m: phi * (r.am * (1 - s.m) - r.bm * s.m),
    h: phi * (r.ah * (1 - s.h) - r.bh * s.h),
    n: phi * (r.an * (1 - s.n) - r.bn * s.n),
  };
}

export function hodgkinHuxleyRestState(): HodgkinHuxleyState {
  const r = hhRates(V_REST);
  return {
    v: V_REST,
    m: r.am / (r.am + r.bm),
    h: r.ah / (r.ah + r.bh),
    n: r.an / (r.an + r.bn),
  };
}

/** Single 4th-order Runge-Kutta step of the 1952 Hodgkin-Huxley equations at temperatureC. */
export function hodgkinHuxleyStep(
  state: HodgkinHuxleyState,
  iExt: number,
  dtMs: number,
  temperatureC = HH_BASE_TEMP_C,
): HodgkinHuxleyState {
  const dt = clamp(dtMs, 1e-4, 0.1);
  const k1 = hhDerivatives(state, iExt, temperatureC);
  const step = (k: HodgkinHuxleyState, f: number): HodgkinHuxleyState => ({
    v: state.v + k.v * f,
    m: clamp(state.m + k.m * f, 0, 1),
    h: clamp(state.h + k.h * f, 0, 1),
    n: clamp(state.n + k.n * f, 0, 1),
  });
  const k2 = hhDerivatives(step(k1, dt * 0.5), iExt, temperatureC);
  const k3 = hhDerivatives(step(k2, dt * 0.5), iExt, temperatureC);
  const k4 = hhDerivatives(step(k3, dt), iExt, temperatureC);
  const c = dt / 6;
  return {
    v: state.v + c * (k1.v + 2 * k2.v + 2 * k3.v + k4.v),
    m: clamp(state.m + c * (k1.m + 2 * k2.m + 2 * k3.m + k4.m), 0, 1),
    h: clamp(state.h + c * (k1.h + 2 * k2.h + 2 * k3.h + k4.h), 0, 1),
    n: clamp(state.n + c * (k1.n + 2 * k2.n + 2 * k3.n + k4.n), 0, 1),
  };
}

export function simulateHodgkinHuxley(
  durationMs: number,
  dtMs = 0.025,
  stimCurrent = 18,
  stimStartMs = 1.5,
  stimWidthMs = 1.0,
  temperatureC = HH_BASE_TEMP_C,
): HodgkinHuxleyTrace {
  const dt = clamp(dtMs, 0.005, 0.05);
  const count = Math.max(2, Math.ceil(Math.max(dt, durationMs) / dt) + 1);
  const v = new Float64Array(count);
  const m = new Float64Array(count);
  const h = new Float64Array(count);
  const n = new Float64Array(count);
  const gNa = new Float64Array(count);
  const gK = new Float64Array(count);

  let st = hodgkinHuxleyRestState();
  for (let i = 0; i < count; i += 1) {
    const tMs = i * dt;
    v[i] = st.v;
    m[i] = st.m;
    h[i] = st.h;
    n[i] = st.n;
    gNa[i] = G_NA_MAX * st.m * st.m * st.m * st.h;
    gK[i] = G_K_MAX * st.n * st.n * st.n * st.n;
    const active = tMs >= stimStartMs && tMs < stimStartMs + stimWidthMs;
    st = hodgkinHuxleyStep(st, active ? stimCurrent : 0, dt, temperatureC);
  }
  return { dtMs: dt, v, m, h, n, gNa, gK };
}

function sampleTrace(
  trace: HodgkinHuxleyTrace,
  timeMs: number,
): { v: number; gNa: number; gK: number } {
  const len = trace.v.length;
  const maxMs = (len - 1) * trace.dtMs;
  const wrapped = ((timeMs % maxMs) + maxMs) % maxMs;
  const f = wrapped / trace.dtMs;
  const i0 = Math.min(len - 2, Math.floor(f));
  const frac = f - i0;
  return {
    v: lerp(trace.v[i0], trace.v[i0 + 1], frac),
    gNa: lerp(trace.gNa[i0], trace.gNa[i0 + 1], frac),
    gK: lerp(trace.gK[i0], trace.gK[i0 + 1], frac),
  };
}

function drawIonChannel(
  ctx: CanvasCtx,
  cx: number,
  wallY: number,
  dir: 1 | -1,
  openFrac: number,
  rgb: Rgb,
  inward: boolean,
  phase: number,
): void {
  const gap = lerp(1.8, 12.5, openFrac);
  const subW = 10;
  const subH = 34;
  const tilt = openFrac * 0.24;

  ctx.save();
  ctx.translate(cx, wallY);

  if (openFrac > 0.08) {
    const poreGlow = ctx.createRadialGradient(0, 0, 2, 0, 0, 26 + openFrac * 22);
    poreGlow.addColorStop(0, rgba(rgb, openFrac * 0.62));
    poreGlow.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = poreGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 26 + openFrac * 22, 0, TAU);
    ctx.fill();
  }

  for (const side of [-1, 1] as const) {
    ctx.save();
    ctx.translate(side * (gap * 0.5 + subW * 0.5), 0);
    ctx.rotate(side * dir * tilt);
    roundedRectPath(ctx, -subW * 0.5, -subH * 0.5, subW, subH, 5);
    ctx.fillStyle = rgba(mixRgb(rgb, [255, 250, 236], openFrac * 0.45), 0.55 + openFrac * 0.45);
    ctx.fill();
    ctx.strokeStyle = 'rgba(12,18,20,0.72)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  if (openFrac > 0.1) {
    for (let k = 0; k < 3; k += 1) {
      const flow = (((phase * 2.2 + k / 3) % 1) + 1) % 1;
      const dist = inward ? lerp(58, -56, flow) : lerp(-52, 62, flow);
      const iy = dir * dist;
      const alpha = Math.sin(flow * Math.PI) * clamp(openFrac * 1.4, 0, 1);
      ctx.fillStyle = rgba(mixRgb(rgb, [255, 255, 248], 0.4), alpha);
      ctx.beginPath();
      ctx.arc(Math.sin(flow * 6 + k) * 3, iy, 4.2 + openFrac * 2.2, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawGiantAxonStage(
  ctx: CanvasCtx,
  trace: HodgkinHuxleyTrace,
  bioTimeMs: number,
  cfg: NerveImpulseProps,
  probeU: number,
  t: number,
): void {
  const bx = 84;
  const by = 64;
  const bw = 1752;
  const bh = 556;
  const axonY = by + bh * 0.52;
  const axonR = 132;
  const wallH = 22;
  const axonX0 = bx + 72;
  const axonX1 = bx + bw - 72;
  const axonSpan = axonX1 - axonX0;
  const travelMs = cfg.axonLengthMm / Math.max(2, cfg.velocityMmPerMs);

  ctx.save();
  const bath = ctx.createLinearGradient(bx, by, bx, by + bh);
  bath.addColorStop(0, '#0B1518');
  bath.addColorStop(0.5, '#112227');
  bath.addColorStop(1, '#081013');
  roundedRectPath(ctx, bx, by, bw, bh, 16);
  ctx.fillStyle = bath;
  ctx.fill();

  for (const cx of [bx + 18, bx + bw - 72]) {
    roundedRectPath(ctx, cx, axonY - axonR - 24, 54, (axonR + 24) * 2, 7);
    ctx.fillStyle = brassLinearGradient(ctx, cx, axonY - axonR, cx + 54, axonY + axonR);
    ctx.fill();
  }

  const segs = 110;
  const segW = axonSpan / segs;
  for (let i = 0; i < segs; i += 1) {
    const u = (i + 0.5) / segs;
    const sample = sampleTrace(trace, bioTimeMs - u * travelMs);
    const depol = clamp((sample.v - V_REST) / 92, 0, 1);
    const hyper = clamp((V_REST - sample.v) / 13, 0, 1);
    const midRgb = mixRgb(mixRgb(REST_RGB, AMBER_RGB, depol), BRIGHT_RGB, depol * depol * 0.72);
    const coreRgb = mixRgb(midRgb, TEAL_RGB, hyper * 0.76);
    const sx = axonX0 + i * segW;

    if (depol > 0.08) {
      const aura = ctx.createRadialGradient(
        sx + segW * 0.5,
        axonY,
        axonR * 0.25,
        sx + segW * 0.5,
        axonY,
        axonR * 1.9,
      );
      aura.addColorStop(0, rgba(BRIGHT_RGB, depol * 0.44));
      aura.addColorStop(0.55, rgba(AMBER_RGB, depol * 0.2));
      aura.addColorStop(1, rgba(AMBER_RGB, 0));
      ctx.fillStyle = aura;
      ctx.fillRect(sx - 34, axonY - axonR * 1.85, segW + 68, axonR * 3.7);
    }

    const cyl = ctx.createLinearGradient(0, axonY - axonR, 0, axonY + axonR);
    cyl.addColorStop(0, rgba(mixRgb(coreRgb, [255, 252, 240], 0.52), 0.96));
    cyl.addColorStop(0.32, rgba(coreRgb, 0.94));
    cyl.addColorStop(0.76, rgba(mixRgb(coreRgb, [20, 18, 16], 0.52), 0.96));
    cyl.addColorStop(1, rgba(mixRgb(coreRgb, [8, 12, 14], 0.76), 0.98));
    ctx.fillStyle = cyl;
    ctx.fillRect(sx - 0.6, axonY - axonR, segW + 1.4, axonR * 2);
  }

  for (const dir of [-1, 1] as const) {
    const wy = axonY + dir * (axonR - wallH * 0.5);
    ctx.fillStyle = 'rgba(218,202,168,0.22)';
    ctx.fillRect(axonX0, wy - wallH * 0.5, axonSpan, wallH);
    ctx.strokeStyle = 'rgba(244,234,206,0.44)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(axonX0, wy - wallH * 0.5);
    ctx.lineTo(axonX1, wy - wallH * 0.5);
    ctx.moveTo(axonX0, wy + wallH * 0.5);
    ctx.lineTo(axonX1, wy + wallH * 0.5);
    ctx.stroke();
  }

  const channelCount = 14;
  for (let c = 0; c < channelCount; c += 1) {
    const u = (c + 0.6) / (channelCount + 0.2);
    const cx = axonX0 + u * axonSpan;
    const s = sampleTrace(trace, bioTimeMs - u * travelMs);
    const isNa = c % 2 === 0;
    const open = isNa ? clamp(s.gNa / 34, 0, 1) : clamp(s.gK / 14, 0, 1);
    const rgb = isNa ? AMBER_RGB : TEAL_RGB;
    drawIonChannel(ctx, cx, axonY - axonR + wallH * 0.5, -1, open, rgb, isNa, t + c * 0.17);
    drawIonChannel(ctx, cx, axonY + axonR - wallH * 0.5, 1, open, rgb, isNa, t + c * 0.17 + 0.5);

    if (c % 2 === 0) {
      const positive = s.v > -15;
      ctx.fillStyle = positive ? '#1E1406' : 'rgba(220,230,226,0.48)';
      ctx.font = fontSpec('mono', 30, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(positive ? '+' : '−', cx, axonY);
    }
  }

  const stimX = axonX0 + 36;
  const stimSample = sampleTrace(trace, bioTimeMs);
  const firing = clamp((stimSample.v - V_REST) / 70, 0, 1);
  for (const dx of [-12, 12]) {
    ctx.strokeStyle = brassLinearGradient(ctx, stimX + dx - 4, by, stimX + dx + 4, axonY - axonR);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(stimX + dx, by + 6);
    ctx.lineTo(stimX + dx, axonY - axonR + 4);
    ctx.stroke();
  }
  if (firing > 0.15) {
    const spark = ctx.createRadialGradient(stimX, axonY - axonR, 2, stimX, axonY - axonR, 42);
    spark.addColorStop(0, rgba(BRIGHT_RGB, firing * 0.85));
    spark.addColorStop(1, rgba(AMBER_RGB, 0));
    ctx.fillStyle = spark;
    ctx.beginPath();
    ctx.arc(stimX, axonY - axonR, 42, 0, TAU);
    ctx.fill();
  }

  const probeX = axonX0 + probeU * axonSpan;
  ctx.strokeStyle = 'rgba(238,248,246,0.90)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(probeX + 54, by + 8);
  ctx.lineTo(probeX, axonY - 14);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(probeX, axonY - 14, 7, 0, TAU);
  ctx.fillStyle = '#FFF6D8';
  ctx.fill();

  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = rgba(AMBER_RGB, 0.94);
  ctx.fillText('Na⁺ IN', bx + 164, by + 20);
  ctx.fillStyle = rgba(TEAL_RGB, 0.94);
  ctx.fillText('K⁺ OUT', bx + 330, by + 20);

  drawGlassPane(ctx, { x: bx, y: by, w: bw, h: bh }, 16, [205, 232, 230]);
  ctx.restore();
}

function drawCompactMonitor(
  ctx: CanvasCtx,
  trace: HodgkinHuxleyTrace,
  probeBioMs: number,
  cycleMs: number,
): void {
  const sx = 84;
  const sy = 656;
  const sw = 1388;
  const sh = 332;
  const vMin = -90;
  const vMax = 55;
  const windowMs = cycleMs * 2.4;

  ctx.save();
  const bg = ctx.createRadialGradient(
    sx + sw * 0.5,
    sy + sh * 0.5,
    24,
    sx + sw * 0.5,
    sy + sh * 0.5,
    sw * 0.6,
  );
  bg.addColorStop(0, '#141C18');
  bg.addColorStop(1, '#080C0A');
  roundedRectPath(ctx, sx, sy, sw, sh, 14);
  ctx.fillStyle = bg;
  ctx.fill();

  const mapY = (v: number): number =>
    lerp(sy + sh - 30, sy + 30, clamp((v - vMin) / (vMax - vMin), 0, 1));

  ctx.strokeStyle = rgba(AMBER_RGB, 0.13);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 1; c < 12; c += 1) {
    const gx = sx + (sw * c) / 12;
    ctx.moveTo(gx, sy + 14);
    ctx.lineTo(gx, sy + sh - 14);
  }
  for (const mv of [-80, -65, 0, 40]) {
    const gy = mapY(mv);
    ctx.moveTo(sx + 16, gy);
    ctx.lineTo(sx + sw - 16, gy);
  }
  ctx.stroke();

  const samples = 260;
  const pts: Point[] = [];
  ctx.beginPath();
  for (let i = 0; i <= samples; i += 1) {
    const u = i / samples;
    const s = sampleTrace(trace, probeBioMs - (1 - u) * windowMs);
    const px = lerp(sx + 22, sx + sw - 26, u);
    const pyK = lerp(sy + sh - 30, sy + 96, clamp(s.gK / 22, 0, 1));
    if (i === 0) ctx.moveTo(px, pyK);
    else ctx.lineTo(px, pyK);
    pts.push({ x: px, y: mapY(s.v) });
  }
  ctx.strokeStyle = rgba(TEAL_RGB, 0.34);
  ctx.lineWidth = 2.4;
  ctx.stroke();

  drawPhosphorTrace(ctx, pts, {
    phosphorRgb: AMBER_RGB,
    lineWidth: 3.6,
    bands: 18,
    headRadius: 10,
  });
  drawGlassPane(ctx, { x: sx, y: sy, w: sw, h: sh }, 14, AMBER_RGB);

  const cur = sampleTrace(trace, probeBioMs);
  const rx = 1504;
  const rw = 332;
  roundedRectPath(ctx, rx, sy, rw, sh, 14);
  ctx.fillStyle = '#0D1214';
  ctx.fill();
  ctx.strokeStyle = 'rgba(201,155,83,0.44)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = '#C8BEAA';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('Vm (mV)', rx + rw * 0.5, sy + 20);
  ctx.fillStyle = '#FCE09B';
  ctx.font = fontSpec('mono', 46, 700);
  ctx.fillText(`${cur.v >= 0 ? '+' : ''}${Math.round(cur.v)} mV`, rx + rw * 0.5, sy + 58);

  for (const [lbl, val, maxVal, rgb, by] of [
    ['gNa', cur.gNa, 38, AMBER_RGB, sy + 148],
    ['gK', cur.gK, 16, TEAL_RGB, sy + 240],
  ] as const) {
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#D8D1C2';
    ctx.fillText(lbl, rx + 22, by);
    ctx.textAlign = 'right';
    ctx.fillStyle = rgba(rgb, 0.95);
    ctx.fillText(val.toFixed(1), rx + rw - 22, by);
    roundedRectPath(ctx, rx + 22, by + 38, rw - 44, 24, 6);
    ctx.fillStyle = '#070A0C';
    ctx.fill();
    roundedRectPath(
      ctx,
      rx + 24,
      by + 40,
      Math.max(8, (rw - 48) * clamp(val / maxVal, 0, 1)),
      20,
      4,
    );
    ctx.fillStyle = rgba(rgb, 0.9);
    ctx.fill();
  }
  ctx.restore();
}

const DEFAULTS: NerveImpulseProps = {
  cycleMs: 16,
  msPerSecond: 6,
  stimCurrent: 18,
  temperatureC: HH_BASE_TEMP_C,
  // Hodgkin-Huxley (1952) squid giant axon conduction velocity at 6.3 °C (~12.3 m/s; 18.8 m/s is at 18.5 °C)
  velocityMmPerMs: 12.3,
  axonLengthMm: 110,
  caption: true,
};

export const nerveImpulse: Plate<NerveImpulseProps> = definePlate<NerveImpulseProps>({
  name: 'nerve-impulse',
  title: 'Nerve Impulse',
  about:
    'Space-clamped Hodgkin-Huxley action potentials at 6.3 °C travel along a giant axon as voltage-gated channels open.',
  duration: 16,
  theme: 'bench',
  surface: 'blackboard',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<NerveImpulseProps>): void {
    const cfg: NerveImpulseProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const cycleMs = Math.max(12, cfg.cycleMs);
    const key = `${cycleMs.toFixed(2)}:${cfg.stimCurrent.toFixed(2)}:${cfg.temperatureC.toFixed(2)}`;
    const trace = traceCache.get(key, () =>
      simulateHodgkinHuxley(cycleMs, 0.025, cfg.stimCurrent, 1.0, 1.0, cfg.temperatureC),
    );
    const probeU = 0.62;
    const travelMs = cfg.axonLengthMm / Math.max(2, cfg.velocityMmPerMs);
    const bioTimeMs = t * cfg.msPerSecond + 5.6;
    const probeBioMs = bioTimeMs - probeU * travelMs;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'blackboard', STAGE_WIDTH, STAGE_HEIGHT, 31);
      drawGiantAxonStage(ctx, trace, bioTimeMs, cfg, probeU, t);
      drawCompactMonitor(ctx, trace, probeBioMs, cycleMs);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Nerve Impulse', {
          surface: 'blackboard',
          formula: 'C dV/dt = I − I_Na − I_K − I_L',
        });
      }
    });
  },
});
