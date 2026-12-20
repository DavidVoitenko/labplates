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
import { TAU, clamp, lerp, safeRadius } from '../core/math';
import { rgba, type Rgb } from '../core/color';
import { createLayerCache, createOffscreen } from '../core/cache';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassRadialGradient, drawBrassRod } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface HarmonographProps {
  f1: number;
  f2: number;
  f3: number;
  f4: number;
  p1: number;
  p2: number;
  p3: number;
  p4: number;
  damping: number;
  leadSeconds: number;
  drawRate: number;
  caption: boolean;
}

type HarmonicParams = Pick<
  HarmonographProps,
  'f1' | 'f2' | 'f3' | 'f4' | 'p1' | 'p2' | 'p3' | 'p4' | 'damping'
>;

interface CurveCacheEntry {
  sampleRate: number;
  xs: Float64Array;
  ys: Float64Array;
}

const DURATION = 30;
const CX = 960;
const CY = 528;
const DRAW_R = 420;
const LEFT_PIVOT: Point = { x: 256, y: 122 };
const RIGHT_PIVOT: Point = { x: 1664, y: 122 };
const SAMPLE_RATE = 44;
const INK_RGB: Rgb = [26, 44, 68];

const curveCache = createLayerCache<CurveCacheEntry>(8);
const towerCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

/** Exponential amplitude decay envelope e^(-d * s). */
export function harmonographEnvelope(s: number, damping: number): number {
  return Math.exp(-Math.max(0, damping) * Math.max(0, s));
}

/** Exact 4-oscillator damped harmonograph coordinates normalized to [-1, 1]. */
export function harmonographPoint(s: number, cfg: HarmonicParams): Point {
  const env = harmonographEnvelope(s, cfg.damping);
  return {
    x: 0.5 * env * (Math.sin(TAU * cfg.f1 * s + cfg.p1) + Math.sin(TAU * cfg.f2 * s + cfg.p2)),
    y: 0.5 * env * (Math.sin(TAU * cfg.f3 * s + cfg.p3) + Math.sin(TAU * cfg.f4 * s + cfg.p4)),
  };
}

function getCurve(cfg: HarmonographProps): CurveCacheEntry {
  const sMax = Math.max(1, cfg.leadSeconds + DURATION * cfg.drawRate);
  const key = [
    cfg.f1,
    cfg.f2,
    cfg.f3,
    cfg.f4,
    cfg.p1,
    cfg.p2,
    cfg.p3,
    cfg.p4,
    cfg.damping,
    sMax.toFixed(1),
  ].join(':');
  return curveCache.get(key, () => {
    const count = Math.ceil(sMax * SAMPLE_RATE) + 2;
    const xs = new Float64Array(count);
    const ys = new Float64Array(count);
    for (let i = 0; i < count; i += 1) {
      const pt = harmonographPoint(i / SAMPLE_RATE, cfg);
      xs[i] = CX + pt.x * DRAW_R;
      ys[i] = CY + pt.y * DRAW_R;
    }
    return { sampleRate: SAMPLE_RATE, xs, ys };
  });
}

function renderStaticHardware(ctx: CanvasCtx): void {
  ctx.save();
  // Subtle graphite registration ticks on the linen paper around the drawing field
  ctx.strokeStyle = 'rgba(84,66,44,0.28)';
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 4; i += 1) {
    const a = (i * TAU) / 4;
    ctx.beginPath();
    ctx.moveTo(CX + Math.cos(a) * (DRAW_R + 12), CY + Math.sin(a) * (DRAW_R + 12));
    ctx.lineTo(CX + Math.cos(a) * (DRAW_R + 30), CY + Math.sin(a) * (DRAW_R + 30));
    ctx.stroke();
  }

  // Twin turned-brass gimbal towers anchored directly on the upper linen paper
  for (const [pivot, label] of [
    [LEFT_PIVOT, '2 : 3'],
    [RIGHT_PIVOT, '3 : 2'],
  ] as const) {
    ctx.fillStyle = 'rgba(42,30,16,0.26)';
    ctx.beginPath();
    ctx.arc(pivot.x + 12, pivot.y + 16, 62, 0, TAU);
    ctx.fill();

    ctx.fillStyle = brassRadialGradient(ctx, pivot.x, pivot.y, 58);
    ctx.beginPath();
    ctx.arc(pivot.x, pivot.y, 58, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,244,214,0.52)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#2B2115';
    ctx.beginPath();
    ctx.arc(pivot.x, pivot.y, 38, 0, TAU);
    ctx.fill();

    ctx.fillStyle = brassRadialGradient(ctx, pivot.x, pivot.y, 26);
    ctx.beginPath();
    ctx.arc(pivot.x, pivot.y, 26, 0, TAU);
    ctx.fill();

    for (let k = 0; k < 4; k += 1) {
      const a = Math.PI * 0.25 + (k * TAU) / 4;
      drawScrew(ctx, pivot.x + Math.cos(a) * 47, pivot.y + Math.sin(a) * 47, 5.2, a, 'brass');
    }

    ctx.fillStyle = 'rgba(58,44,28,0.78)';
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, pivot.x, pivot.y + 72);
  }
  ctx.restore();
}

function drawStaticHardware(ctx: CanvasCtx): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = towerCache.get('harmonograph-towers', () =>
      createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => renderStaticHardware(octx)),
    );
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  renderStaticHardware(ctx);
}

function drawInkCurve(ctx: CanvasCtx, curve: CurveCacheEntry, headFloat: number): Point {
  const maxIdx = curve.xs.length - 1;
  const clamped = clamp(headFloat, 1, maxIdx);
  const lastIdx = Math.floor(clamped);
  const frac = clamped - lastIdx;
  const nextIdx = Math.min(maxIdx, lastIdx + 1);
  const pen: Point = {
    x: lerp(curve.xs[lastIdx], curve.xs[nextIdx], frac),
    y: lerp(curve.ys[lastIdx], curve.ys[nextIdx], frac),
  };

  // Render in graduated bands so freshly laid ink reads darker than dried outer passes
  const bands = 6;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let b = 0; b < bands; b += 1) {
    const i0 = Math.floor((b / bands) * lastIdx);
    const i1 = b === bands - 1 ? lastIdx : Math.floor(((b + 1) / bands) * lastIdx);
    if (i1 <= i0) continue;
    const freshness = (b + 1) / bands;
    ctx.beginPath();
    ctx.moveTo(curve.xs[i0], curve.ys[i0]);
    for (let i = i0 + 1; i <= i1; i += 1) {
      ctx.lineTo(curve.xs[i], curve.ys[i]);
    }
    if (b === bands - 1) ctx.lineTo(pen.x, pen.y);
    ctx.strokeStyle = rgba(INK_RGB, lerp(0.36, 0.84, freshness));
    ctx.lineWidth = lerp(1.35, 2.05, freshness);
    ctx.stroke();
  }

  // Fresh wet ink meniscus right under the nib tip
  ctx.fillStyle = rgba(INK_RGB, 0.92);
  ctx.beginPath();
  ctx.arc(pen.x, pen.y, 3.2, 0, TAU);
  ctx.fill();
  ctx.restore();
  return pen;
}

function drawLinkageArm(ctx: CanvasCtx, pivot: Point, pen: Point): void {
  const dx = pen.x - pivot.x;
  const dy = pen.y - pivot.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / dist;
  const uy = dy / dist;
  const tail: Point = { x: pivot.x - ux * 92, y: pivot.y - uy * 92 };
  const tip: Point = { x: pen.x + ux * 116, y: pen.y + uy * 116 };

  ctx.save();
  // Projected arm shadow on the linen paper, tighter at the nib and deeper at the tower
  ctx.strokeStyle = 'rgba(42,30,16,0.20)';
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(tail.x + 14, tail.y + 20);
  ctx.lineTo(pen.x + 8, pen.y + 12);
  ctx.lineTo(tip.x + 10, tip.y + 15);
  ctx.stroke();

  drawBrassRod(ctx, tail.x, tail.y, tip.x, tip.y, 9.5);

  // Turned brass counterweight finial and end-cap collars
  ctx.fillStyle = brassRadialGradient(ctx, tail.x, tail.y, 13);
  ctx.beginPath();
  ctx.arc(tail.x, tail.y, 13, 0, TAU);
  ctx.fill();

  ctx.fillStyle = brassRadialGradient(ctx, tip.x, tip.y, 7.5);
  ctx.beginPath();
  ctx.arc(tip.x, tip.y, 7.5, 0, TAU);
  ctx.fill();

  // Gimbal pivot pin cap
  ctx.fillStyle = brassRadialGradient(ctx, pivot.x, pivot.y, 12);
  ctx.beginPath();
  ctx.arc(pivot.x, pivot.y, 12, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawPenCarriage(ctx: CanvasCtx, pen: Point): void {
  const r = safeRadius(24, 12);
  ctx.save();
  // Soft shadow beneath the brass chuck and angled ebonite ruling pen
  ctx.fillStyle = 'rgba(38,26,14,0.32)';
  ctx.beginPath();
  ctx.arc(pen.x + 8, pen.y + 10, r + 2, 0, TAU);
  ctx.fill();

  ctx.fillStyle = brassRadialGradient(ctx, pen.x, pen.y, r);
  ctx.beginPath();
  ctx.arc(pen.x, pen.y, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,244,214,0.55)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Angled dark-ebonite and gold fountain pen barrel extending up-left from the chuck
  const barrelEndX = pen.x - 54;
  const barrelEndY = pen.y - 84;
  ctx.strokeStyle = 'rgba(36,24,14,0.22)';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pen.x + 6, pen.y + 8);
  ctx.lineTo(barrelEndX + 26, barrelEndY + 34);
  ctx.stroke();

  const barrel = ctx.createLinearGradient(pen.x - 8, pen.y, barrelEndX + 8, barrelEndY);
  barrel.addColorStop(0, '#181A1F');
  barrel.addColorStop(0.5, '#3C3A36');
  barrel.addColorStop(1, '#121317');
  ctx.strokeStyle = barrel;
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(pen.x - 4, pen.y - 6);
  ctx.lineTo(barrelEndX, barrelEndY);
  ctx.stroke();

  // Gold barrel band and finial
  ctx.strokeStyle = '#E5BE72';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(pen.x - 18, pen.y - 28);
  ctx.lineTo(pen.x - 23, pen.y - 36);
  ctx.stroke();

  ctx.fillStyle = brassRadialGradient(ctx, pen.x, pen.y, 8);
  ctx.beginPath();
  ctx.arc(pen.x, pen.y, 8, 0, TAU);
  ctx.fill();
  ctx.restore();
}

const DEFAULTS: HarmonographProps = {
  f1: 1.004,
  f2: 1.5,
  f3: 1.503,
  f4: 1.0,
  p1: 0,
  p2: 0.85,
  p3: Math.PI * 0.5,
  p4: 0.35,
  damping: 0.0085,
  leadSeconds: 14,
  drawRate: 3.6,
  caption: true,
};

export const harmonograph: Plate<HarmonographProps> = definePlate<HarmonographProps>({
  name: 'harmonograph',
  title: 'Harmonograph',
  about:
    'Coupled damped pendulums guide an inked brass nib across linen paper into a decaying harmonic web.',
  duration: DURATION,
  theme: 'paper',
  surface: 'linen-paper',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<HarmonographProps>): void {
    const cfg: HarmonographProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? clamp(frame.t, 0, DURATION) : 0;
    const curve = getCurve(cfg);
    const sNow = cfg.leadSeconds + t * cfg.drawRate;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'linen-paper', STAGE_WIDTH, STAGE_HEIGHT, 53);
      drawStaticHardware(ctx);
      const pen = drawInkCurve(ctx, curve, sNow * curve.sampleRate);
      drawLinkageArm(ctx, LEFT_PIVOT, pen);
      drawLinkageArm(ctx, RIGHT_PIVOT, pen);
      drawPenCarriage(ctx, pen);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Harmonograph', {
          surface: 'linen-paper',
          formula: `x(t) = e⁻ᵈᵗ Σ sin(ωt + φ) · d = ${cfg.damping}`,
        });
      }
    });
  },
});
