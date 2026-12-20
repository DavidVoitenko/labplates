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
import { rgba, type Rgb } from '../core/color';
import { TAU, clamp, fract, lerp, roundedRectPath, safeRadius } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient } from '../materials/brass';
import { drawGlassPane, drawWatchGlass } from '../materials/glass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';
import { drawPhosphorTrace } from '../parts/scope';

const ECG_PHOSPHOR: Rgb = [104, 232, 152];

interface GaussianWave {
  mu: number;
  amp: number;
  sigma: number;
}

const ECG_WAVES: readonly GaussianWave[] = [
  { mu: 0.14, amp: 0.16, sigma: 0.024 }, // P: atrial depolarization
  { mu: 0.258, amp: -0.14, sigma: 0.0085 }, // Q: septal depolarization
  { mu: 0.285, amp: 1.28, sigma: 0.0095 }, // R: ventricular peak
  { mu: 0.314, amp: -0.28, sigma: 0.01 }, // S: basal ventricular
  { mu: 0.525, amp: 0.34, sigma: 0.044 }, // T: ventricular repolarization
];

export interface CardiacPhaseState {
  phase: number;
  atrialContraction: number;
  ventricularContraction: number;
  avValvesOpen: boolean;
  semilunarValvesOpen: boolean;
}

export interface HeartbeatProps {
  bpm: number;
  sweepSeconds: number;
  samples: number;
  caption: boolean;
}

/** Cardiac beat period T = 60 / bpm in seconds. */
export function cardiacPeriod(bpm = 72): number {
  return 60 / Math.max(20, bpm);
}

function wrappedDelta(phase: number, center: number): number {
  return ((((phase - center + 0.5) % 1) + 1) % 1) - 0.5;
}

/** Physiological Lead-II P-QRS-T electrocardiogram in millivolts via wrapped Gaussians. */
export function ecgVoltage(tSeconds: number, bpm = 72): number {
  const period = cardiacPeriod(bpm);
  const phase = fract(tSeconds / period);
  let sum = 0;
  for (const w of ECG_WAVES) {
    const d = wrappedDelta(phase, w.mu);
    sum += w.amp * Math.exp(-(d * d) / (2 * w.sigma * w.sigma));
  }
  return sum;
}

/** Mechanical chamber contraction and valve states coupled to electrical P-QRS-T timing. */
export function cardiacPhase(tSeconds: number, bpm = 72): CardiacPhaseState {
  const phase = fract(tSeconds / cardiacPeriod(bpm));
  const dA = wrappedDelta(phase, 0.215);
  const atrialContraction = clamp(Math.exp(-(dA * dA) / (2 * 0.036 * 0.036)), 0, 1);

  const dV = wrappedDelta(phase, 0.39);
  const sigV = dV < 0 ? 0.042 : 0.078;
  const ventricularContraction = clamp(Math.exp(-(dV * dV) / (2 * sigV * sigV)), 0, 1);

  return {
    phase,
    atrialContraction,
    ventricularContraction,
    avValvesOpen: phase < 0.285 || phase > 0.56,
    semilunarValvesOpen: phase >= 0.32 && phase <= 0.5,
  };
}

function drawCardioscopeChassis(ctx: CanvasCtx): void {
  const x = 132;
  const y = 104;
  const w = 1656;
  const h = 844;
  ctx.save();
  // Soft warm-gray shadows cast down-right onto the white Carrara marble
  for (const [dx, dy, grow, alpha] of [
    [42, 50, 22, 0.14],
    [24, 30, 10, 0.2],
    [10, 14, 2, 0.28],
  ] as const) {
    roundedRectPath(ctx, x + dx - grow * 0.5, y + dy - grow * 0.5, w + grow, h + grow, 28);
    ctx.fillStyle = `rgba(38,34,30,${alpha})`;
    ctx.fill();
  }

  // Cast dark olive-slate enameled clinical housing
  const shell = ctx.createLinearGradient(x, y, x + w * 0.85, y + h);
  shell.addColorStop(0, '#363E3C');
  shell.addColorStop(0.45, '#232928');
  shell.addColorStop(1, '#141818');
  roundedRectPath(ctx, x, y, w, h, 24);
  ctx.fillStyle = shell;
  ctx.fill();

  roundedRectPath(ctx, x + 2, y + 2, w - 4, h - 4, 22);
  ctx.strokeStyle = 'rgba(235,240,236,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Inner brass perimeter hairline and corner machine screws
  roundedRectPath(ctx, x + 20, y + 20, w - 40, h - 40, 14);
  ctx.strokeStyle = 'rgba(204,164,98,0.34)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  for (const [sx, sy] of [
    [x + 42, y + 42],
    [x + w - 42, y + 42],
    [x + 42, y + h - 42],
    [x + w - 42, y + h - 42],
  ] as const) {
    drawScrew(ctx, sx, sy, 8, 0.72, 'brass');
  }
  ctx.restore();
}

function drawValveLeaflet(
  ctx: CanvasCtx,
  x: number,
  y: number,
  width: number,
  open: boolean,
  dir: 1 | -1,
): void {
  const spread = open ? 0.62 : 0.08;
  const half = width * 0.5;
  ctx.save();
  ctx.strokeStyle = '#EFE4CE';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - half, y);
  ctx.lineTo(x - half * 0.14, y + dir * half * spread);
  ctx.moveTo(x + half, y);
  ctx.lineTo(x + half * 0.14, y + dir * half * spread);
  ctx.stroke();
  ctx.restore();
}

function drawHeartCutaway(ctx: CanvasCtx, state: CardiacPhaseState): void {
  const cx = 520;
  const cy = 526;
  const wellR = 350;
  const aSqueeze = state.atrialContraction;
  const vSqueeze = state.ventricularContraction;

  ctx.save();
  // Turned brass bezel and recessed obsidian anatomical viewing well
  ctx.beginPath();
  ctx.arc(cx, cy, wellR + 18, 0, TAU);
  ctx.fillStyle = brassLinearGradient(ctx, cx - wellR, cy - wellR, cx + wellR, cy + wellR);
  ctx.fill();

  const wellBg = ctx.createRadialGradient(cx - 40, cy - 50, 20, cx, cy, wellR);
  wellBg.addColorStop(0, '#1D2124');
  wellBg.addColorStop(0.75, '#101316');
  wellBg.addColorStop(1, '#080A0C');
  ctx.beginPath();
  ctx.arc(cx, cy, wellR, 0, TAU);
  ctx.fillStyle = wellBg;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, wellR - 4, 0, TAU);
  ctx.clip();

  const vPulse = 1 - vSqueeze * 0.13;
  const aPulse = 1 - aSqueeze * 0.12;
  const vesselExpand = 1 + vSqueeze * 0.08;

  // Superior vena cava & pulmonary artery (deoxygenated venous blue-slate)
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#335982';
  ctx.lineWidth = 42 * vesselExpand;
  ctx.beginPath();
  ctx.moveTo(cx - 108, cy - 120);
  ctx.lineTo(cx - 122, cy - 280);
  ctx.stroke();

  ctx.strokeStyle = '#3D6A96';
  ctx.lineWidth = 38 * vesselExpand;
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy - 60);
  ctx.quadraticCurveTo(cx - 28, cy - 210, cx - 98, cy - 236);
  ctx.stroke();

  // Aortic arch (oxygenated crimson-terracotta)
  ctx.strokeStyle = '#B83439';
  ctx.lineWidth = 46 * vesselExpand;
  ctx.beginPath();
  ctx.moveTo(cx + 30, cy - 64);
  ctx.bezierCurveTo(cx + 24, cy - 268, cx + 168, cy - 270, cx + 154, cy - 140);
  ctx.stroke();

  // Outer muscular myocardium silhouette pulsing with ventricular contraction
  ctx.save();
  ctx.translate(cx, cy + 28);
  ctx.scale(vPulse, 1 - vSqueeze * 0.07);
  const myo = ctx.createRadialGradient(-70, -80, 20, 0, 10, 260);
  myo.addColorStop(0, '#B5383F');
  myo.addColorStop(0.55, '#7A1F26');
  myo.addColorStop(1, '#3D0D12');
  ctx.fillStyle = myo;
  ctx.beginPath();
  ctx.moveTo(0, -172);
  ctx.bezierCurveTo(-170, -196, -242, -52, -184, 88);
  ctx.bezierCurveTo(-136, 196, -34, 248, 22, 262);
  ctx.bezierCurveTo(96, 244, 184, 168, 204, 48);
  ctx.bezierCurveTo(222, -68, 164, -190, 0, -172);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,212,204,0.22)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  // Four inner chambers: RA & RV (venous blue), LA & LV (arterial crimson)
  const drawChamber = (
    x: number,
    y: number,
    rx: number,
    ry: number,
    rot: number,
    c0: string,
    c1: string,
    label: string,
  ): void => {
    const rX = safeRadius(rx, 12);
    const rY = safeRadius(ry, 12);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    const grad = ctx.createRadialGradient(-rX * 0.25, -rY * 0.25, 4, 0, 0, Math.max(rX, rY));
    grad.addColorStop(0, c0);
    grad.addColorStop(1, c1);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, rX, rY, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,238,224,0.26)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#F5EFE2';
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y);
  };

  drawChamber(cx - 94, cy - 68, 56 * aPulse, 62 * aPulse, -0.18, '#4676A6', '#1C3552', 'RA');
  drawChamber(cx + 88, cy - 72, 54 * aPulse, 58 * aPulse, 0.16, '#DC474C', '#7D1920', 'LA');
  drawChamber(cx - 72, cy + 94, 58 * vPulse, 114 * vPulse, -0.22, '#3D6998', '#172C45', 'RV');
  drawChamber(cx + 76, cy + 96, 54 * vPulse, 120 * vPulse, 0.2, '#E04146', '#7B161C', 'LV');

  // Hinged AV valves (tricuspid left, mitral right) and semilunar outflow valves
  drawValveLeaflet(ctx, cx - 84, cy - 2, 54, state.avValvesOpen, 1);
  drawValveLeaflet(ctx, cx + 82, cy - 6, 52, state.avValvesOpen, 1);
  drawValveLeaflet(ctx, cx - 32, cy - 42, 34, state.semilunarValvesOpen, -1);
  drawValveLeaflet(ctx, cx + 32, cy - 44, 34, state.semilunarValvesOpen, -1);

  // Subtle flow direction arrows when valves open
  const flowAlpha = state.avValvesOpen ? 0.45 + aSqueeze * 0.45 : 0.08;
  ctx.fillStyle = `rgba(246,238,220,${flowAlpha.toFixed(3)})`;
  for (const fx of [cx - 84, cx + 82]) {
    ctx.beginPath();
    ctx.moveTo(fx, cy + 28);
    ctx.lineTo(fx - 9, cy + 12);
    ctx.lineTo(fx + 9, cy + 12);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  drawWatchGlass(ctx, cx, cy, wellR - 2, 0.15);
  ctx.restore();
}

function drawEcgMonitor(ctx: CanvasCtx, t: number, cfg: HeartbeatProps, rFlash: number): void {
  const sx = 928;
  const sy = 224;
  const sw = 796;
  const sh = 594;
  const sweepSec = Math.max(1.2, cfg.sweepSeconds);
  const n = Math.max(120, Math.round(cfg.samples));
  const tDisp = t + 1.45;
  const headFrac = fract(tDisp / sweepSec);
  const gapFrac = 0.055;

  ctx.save();
  // Engraved clinical header above CRT
  ctx.fillStyle = '#E8E3D6';
  ctx.font = fontSpec('mono', 34, 700);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(cfg.bpm)} BPM`, sx + 6, 168);

  // Pulsing ruby R-wave sync jewel
  const lx = sx + 216;
  const ly = 168;
  const jewel = ctx.createRadialGradient(lx - 3, ly - 3, 2, lx, ly, 16);
  jewel.addColorStop(0, rFlash > 0.25 ? '#FFE6D4' : '#B55B54');
  jewel.addColorStop(0.45, rFlash > 0.25 ? '#EE3A2C' : '#6E1E1B');
  jewel.addColorStop(1, '#320B0A');
  ctx.fillStyle = jewel;
  ctx.beginPath();
  ctx.arc(lx, ly, 15, 0, TAU);
  ctx.fill();

  ctx.fillStyle = '#B8B3A6';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.textAlign = 'right';
  ctx.fillText('LEAD II', sx + sw - 6, 168);

  // Recessed phosphor monitor screen
  roundedRectPath(ctx, sx - 10, sy - 10, sw + 20, sh + 20, 22);
  ctx.fillStyle = '#0B0E0D';
  ctx.fill();

  const crtBg = ctx.createRadialGradient(
    sx + sw * 0.5,
    sy + sh * 0.5,
    24,
    sx + sw * 0.5,
    sy + sh * 0.5,
    sw * 0.65,
  );
  crtBg.addColorStop(0, '#0C1E16');
  crtBg.addColorStop(1, '#040B08');
  roundedRectPath(ctx, sx, sy, sw, sh, 14);
  ctx.fillStyle = crtBg;
  ctx.fill();

  // Calibrated graticule: ten divisions span one sweep, three divisions make a millivolt
  const padX = 24;
  const plotW = sw - padX * 2;
  ctx.strokeStyle = rgba(ECG_PHOSPHOR, 0.14);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 1; c < 10; c += 1) {
    const gx = sx + padX + (plotW * c) / 10;
    ctx.moveTo(gx, sy + 14);
    ctx.lineTo(gx, sy + sh - 14);
  }
  for (let r = 1; r < 8; r += 1) {
    const gy = sy + (sh * r) / 8;
    ctx.moveTo(sx + 14, gy);
    ctx.lineTo(sx + sw - 14, gy);
  }
  ctx.stroke();

  const baseY = sy + sh * 0.625;
  const mvPx = (sh / 8) * 3;
  const cycleStart = Math.floor(tDisp / sweepSec) * sweepSec;

  // Older residual sweep to the right of the erasure gap
  const oldPts: Point[] = [];
  const oldStart = headFrac + gapFrac;
  if (oldStart < 0.995) {
    const steps = Math.max(8, Math.round((1 - oldStart) * n));
    for (let i = 0; i <= steps; i += 1) {
      const f = lerp(oldStart, 1, i / steps);
      const tSample = cycleStart - sweepSec + f * sweepSec;
      oldPts.push({ x: sx + padX + f * plotW, y: baseY - ecgVoltage(tSample, cfg.bpm) * mvPx });
    }
    ctx.strokeStyle = rgba(ECG_PHOSPHOR, 0.28);
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(oldPts[0].x, oldPts[0].y);
    for (let i = 1; i < oldPts.length; i += 1) ctx.lineTo(oldPts[i].x, oldPts[i].y);
    ctx.stroke();
  }

  // Fresh active sweep from left edge up to luminous beam head
  const freshSteps = Math.max(6, Math.round(headFrac * n));
  const freshPts: Point[] = [];
  for (let i = 0; i <= freshSteps; i += 1) {
    const f = (i / freshSteps) * headFrac;
    const tSample = cycleStart + f * sweepSec;
    freshPts.push({ x: sx + padX + f * plotW, y: baseY - ecgVoltage(tSample, cfg.bpm) * mvPx });
  }
  drawPhosphorTrace(ctx, freshPts, {
    phosphorRgb: ECG_PHOSPHOR,
    lineWidth: 3.6,
    bands: 14,
    headRadius: 11,
  });

  drawGlassPane(ctx, { x: sx, y: sy, w: sw, h: sh }, 14, ECG_PHOSPHOR);

  // Calibrated scale legend engraved beneath the CRT
  ctx.fillStyle = '#B8B3A6';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('1 mV = 3 DIV', sx + 6, 868);
  ctx.textAlign = 'right';
  ctx.fillText(`${(sweepSec / 10).toFixed(2)} s / DIV`, sx + sw - 6, 868);
  ctx.restore();
}

const DEFAULTS: HeartbeatProps = {
  bpm: 72,
  sweepSeconds: 2.5,
  samples: 260,
  caption: true,
};

export const heartbeat: Plate<HeartbeatProps> = definePlate<HeartbeatProps>({
  name: 'heartbeat',
  title: 'Cardiac Cycle',
  about:
    'Four cardiac chambers contract in sequence with a Gaussian P-QRS-T electrocardiogram on a persistence monitor.',
  duration: 15,
  theme: 'paper',
  surface: 'marble',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<HeartbeatProps>): void {
    const cfg: HeartbeatProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const tSync = t + 1.45;
    const state = cardiacPhase(tSync, cfg.bpm);
    const vNow = ecgVoltage(tSync, cfg.bpm);
    const rFlash = clamp((vNow - 0.5) / 0.75, 0, 1);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'marble', STAGE_WIDTH, STAGE_HEIGHT, 41);
      drawCardioscopeChassis(ctx);
      drawHeartCutaway(ctx, state);
      drawEcgMonitor(ctx, t, cfg, rFlash);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Cardiac Cycle', {
          surface: 'marble',
          formula: `${Math.round(cfg.bpm)} BPM · P–QRS–T`,
        });
      }
    });
  },
});
