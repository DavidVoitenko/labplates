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

export interface RippleTankProps {
  wavelengthMm: number;
  slitSeparationMm: number;
  slitSweepMm: number;
  waveSpeedMmS: number;
  caption: boolean;
}

const TANK_X = 184;
const TANK_Y = 78;
const TANK_W = 1552;
const TANK_H = 870;
const BASIN_X = 236;
const BASIN_Y = 130;
const BASIN_W = 1448;
const BASIN_H = 766;
const BARRIER_X = 508;
const MM_PER_PX = 0.25;

interface WaterBuffer {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  ctx: CanvasCtx;
  img: ImageData;
  w: number;
  h: number;
}

const frameCache: LayerCache<OffscreenCanvas | HTMLCanvasElement | null> = createLayerCache(4);
const waterBufCache: LayerCache<WaterBuffer | null> = createLayerCache(2);

/** Temporal period T = λ / v of a traveling surface wave. */
export function ripplePeriod(wavelength: number, speed: number): number {
  return Math.max(1e-4, wavelength) / Math.max(1e-4, speed);
}

/** Path-length difference |r1 − r2| from two slits centered at (0, ±d/2). */
export function pathDifference(x: number, y: number, slitSeparation: number): number {
  const half = Math.max(1e-4, slitSeparation) * 0.5;
  return Math.abs(Math.hypot(x, y + half) - Math.hypot(x, y - half));
}

/** Far-field constructive interference angle θ_m = arcsin(m λ / d). */
export function fringeAngleRad(order: number, slitSeparation: number, wavelength: number): number {
  const ratio = (order * Math.max(1e-4, wavelength)) / Math.max(1e-4, slitSeparation);
  return Math.asin(clamp(ratio, -1, 1));
}

/** Coherent superposition of two 2D cylindrical surface waves from (0, ±d/2). */
export function rippleField(
  x: number,
  y: number,
  t: number,
  slitSeparation: number,
  wavelength: number,
  speed: number,
  phaseOffset = 0,
): number {
  const d = Math.max(1e-3, slitSeparation);
  const lam = Math.max(1e-3, wavelength);
  const v = Math.max(1e-3, speed);
  const k = TAU / lam;
  const omega = k * v;
  const half = d * 0.5;
  const r1 = Math.hypot(x, y + half);
  const r2 = Math.hypot(x, y - half);
  const decay = 1.8 * lam;
  const a1 = 1 / Math.sqrt(1 + r1 / decay);
  const a2 = 1 / Math.sqrt(1 + r2 / decay);
  return a1 * Math.cos(k * r1 - omega * t) + a2 * Math.cos(k * r2 - omega * t + phaseOffset);
}

function sampleTankHeight(
  px: number,
  py: number,
  t: number,
  slitSepMm: number,
  lamMm: number,
  speedMmS: number,
): number {
  const cy = BASIN_Y + BASIN_H * 0.5;
  const dxMm = (px - BARRIER_X) * MM_PER_PX;
  const dyMm = (py - cy) * MM_PER_PX;
  if (dxMm <= 0) {
    const k = TAU / lamMm;
    const xFromDipper = (px - (BASIN_X + 36)) * MM_PER_PX;
    return 0.78 * Math.cos(k * xFromDipper - k * speedMmS * t);
  }
  return rippleField(dxMm, dyMm, t, slitSepMm, lamMm, speedMmS);
}

function waterShadeRgb(h: number, gx: number, gy: number): readonly [number, number, number] {
  const slope = (-gx * 0.68 - gy * 0.73) * 0.85;
  const lit = clamp(0.46 + slope + h * 0.2, 0, 1);
  const spec = Math.pow(clamp(lit, 0, 1), 4.6);
  const r = Math.round(clamp(7 + lit * 44 + spec * 176, 0, 255));
  const g = Math.round(clamp(23 + lit * 98 + spec * 136, 0, 255));
  const b = Math.round(clamp(32 + lit * 110 + spec * 114, 0, 255));
  return [r, g, b];
}

function getWaterBuffer(w: number, h: number): WaterBuffer | null {
  if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') return null;
  return waterBufCache.get(`${w}x${h}`, () => {
    const canvas = createOffscreen(w, h, () => {});
    if (!canvas) return null;
    const ctx = canvas.getContext('2d') as CanvasCtx | null;
    if (!ctx || typeof ctx.createImageData !== 'function') return null;
    return { canvas, ctx, img: ctx.createImageData(w, h), w, h };
  });
}

function drawWaterSurface(
  ctx: CanvasCtx,
  t: number,
  slitSepMm: number,
  lamMm: number,
  speedMmS: number,
): void {
  const buf = getWaterBuffer(290, 154);
  if (buf) {
    const { w, h, img } = buf;
    const data = img.data;
    const field = new Float32Array(w * h);
    for (let j = 0; j < h; j += 1) {
      const py = BASIN_Y + ((j + 0.5) / h) * BASIN_H;
      for (let i = 0; i < w; i += 1) {
        const px = BASIN_X + ((i + 0.5) / w) * BASIN_W;
        field[j * w + i] = sampleTankHeight(px, py, t, slitSepMm, lamMm, speedMmS);
      }
    }
    for (let j = 0; j < h; j += 1) {
      const j0 = Math.max(0, j - 1);
      const j1 = Math.min(h - 1, j + 1);
      for (let i = 0; i < w; i += 1) {
        const i0 = Math.max(0, i - 1);
        const i1 = Math.min(w - 1, i + 1);
        const idx = j * w + i;
        const gx = (field[j * w + i1] - field[j * w + i0]) * 1.15;
        const gy = (field[j1 * w + i] - field[j0 * w + i]) * 1.15;
        const [r, g, b] = waterShadeRgb(field[idx], gx, gy);
        const off = idx * 4;
        data[off] = r;
        data[off + 1] = g;
        data[off + 2] = b;
        data[off + 3] = 255;
      }
    }
    buf.ctx.putImageData(img, 0, 0);
    ctx.drawImage(buf.canvas, BASIN_X, BASIN_Y, BASIN_W, BASIN_H);
    return;
  }

  const cols = 52;
  const rows = 30;
  const cw = BASIN_W / cols;
  const ch = BASIN_H / rows;
  const eps = 4;
  for (let j = 0; j < rows; j += 1) {
    const py = BASIN_Y + (j + 0.5) * ch;
    for (let i = 0; i < cols; i += 1) {
      const px = BASIN_X + (i + 0.5) * cw;
      const hVal = sampleTankHeight(px, py, t, slitSepMm, lamMm, speedMmS);
      const gx = sampleTankHeight(px + eps, py, t, slitSepMm, lamMm, speedMmS) - hVal;
      const gy = sampleTankHeight(px, py + eps, t, slitSepMm, lamMm, speedMmS) - hVal;
      const [r, g, b] = waterShadeRgb(hVal, gx * 1.3, gy * 1.3);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(BASIN_X + i * cw, BASIN_Y + j * ch, cw + 0.8, ch + 0.8);
    }
  }
}

function drawStaticChassis(ctx: CanvasCtx): void {
  // Multi-pass cast shadow down-right onto the cleaved slate bench
  for (const [dx, dy, grow, alpha] of [
    [42, 50, 20, 0.16],
    [24, 30, 10, 0.25],
    [12, 16, 4, 0.36],
  ] as const) {
    roundedRectPath(
      ctx,
      TANK_X + dx - grow * 0.5,
      TANK_Y + dy - grow * 0.5,
      TANK_W + grow,
      TANK_H + grow,
      20,
    );
    ctx.fillStyle = `rgba(4,6,8,${alpha})`;
    ctx.fill();
  }

  // Heavy anodized cast-iron tank frame
  const body = ctx.createLinearGradient(TANK_X, TANK_Y, TANK_X + TANK_W, TANK_Y + TANK_H);
  body.addColorStop(0, '#323840');
  body.addColorStop(0.45, '#1F242A');
  body.addColorStop(1, '#111418');
  roundedRectPath(ctx, TANK_X, TANK_Y, TANK_W, TANK_H, 18);
  ctx.fillStyle = body;
  ctx.fill();

  roundedRectPath(ctx, TANK_X + 1.5, TANK_Y + 1.5, TANK_W - 3, TANK_H - 3, 17);
  ctx.strokeStyle = 'rgba(220,232,240,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Chamfered solid brass inner tank bezel surrounding the water basin
  const rim = brassLinearGradient(
    ctx,
    BASIN_X - 18,
    BASIN_Y - 18,
    BASIN_X + BASIN_W + 18,
    BASIN_Y + BASIN_H + 18,
  );
  roundedRectPath(ctx, BASIN_X - 16, BASIN_Y - 16, BASIN_W + 32, BASIN_H + 32, 10);
  ctx.fillStyle = rim;
  ctx.fill();

  // Recessed miter screws along outer frame corners and mid-rails
  const screws: ReadonlyArray<readonly [number, number, number]> = [
    [TANK_X + 26, TANK_Y + 26, 0.4],
    [TANK_X + TANK_W - 26, TANK_Y + 26, 1.1],
    [TANK_X + 26, TANK_Y + TANK_H - 26, 2.0],
    [TANK_X + TANK_W - 26, TANK_Y + TANK_H - 26, 0.8],
    [TANK_X + TANK_W * 0.5, TANK_Y + 24, 1.5],
    [TANK_X + TANK_W * 0.5, TANK_Y + TANK_H - 24, 0.2],
  ];
  for (const [sx, sy, ang] of screws) {
    drawScrew(ctx, sx, sy, 8.5, ang, 'brass');
  }
}

function drawHardwareOverlay(
  ctx: CanvasCtx,
  t: number,
  slitSepMm: number,
  lamMm: number,
  speedMmS: number,
): void {
  const cy = BASIN_Y + BASIN_H * 0.5;
  const slitSepPx = slitSepMm / MM_PER_PX;
  const slitHalfW = 14;
  const s1Y = cy - slitSepPx * 0.5;
  const s2Y = cy + slitSepPx * 0.5;

  // Inner wall shadow cast onto water from upper and left brass rims
  ctx.save();
  ctx.beginPath();
  ctx.rect(BASIN_X, BASIN_Y, BASIN_W, BASIN_H);
  ctx.clip();

  const topSh = ctx.createLinearGradient(0, BASIN_Y, 0, BASIN_Y + 34);
  topSh.addColorStop(0, 'rgba(2,8,12,0.68)');
  topSh.addColorStop(1, 'rgba(2,8,12,0)');
  ctx.fillStyle = topSh;
  ctx.fillRect(BASIN_X, BASIN_Y, BASIN_W, 34);

  const leftSh = ctx.createLinearGradient(BASIN_X, 0, BASIN_X + 34, 0);
  leftSh.addColorStop(0, 'rgba(2,8,12,0.64)');
  leftSh.addColorStop(1, 'rgba(2,8,12,0)');
  ctx.fillStyle = leftSh;
  ctx.fillRect(BASIN_X, BASIN_Y, 34, BASIN_H);

  // Far-field interference intensity fringe projection strip along right glass wall
  const stripX = BASIN_X + BASIN_W - 26;
  const dxMm = (stripX - BARRIER_X) * MM_PER_PX;
  ctx.fillStyle = 'rgba(4,12,18,0.82)';
  ctx.fillRect(stripX, BASIN_Y, 26, BASIN_H);
  const segs = 96;
  const segH = BASIN_H / segs;
  for (let i = 0; i < segs; i += 1) {
    const py = BASIN_Y + (i + 0.5) * segH;
    const dyMm = (py - cy) * MM_PER_PX;
    const diff = pathDifference(dxMm, dyMm, slitSepMm);
    const amp = Math.cos((Math.PI * diff) / lamMm);
    const inten = amp * amp * Math.exp(-(dyMm * dyMm) / (155 * 155));
    ctx.fillStyle = `rgba(218,244,236,${(0.08 + 0.86 * inten).toFixed(3)})`;
    ctx.fillRect(stripX + 4, BASIN_Y + i * segH, 18, segH + 0.6);
  }

  // Oscillating brass plane-wave dipper bar at left of basin
  const phase = (TAU * speedMmS * t) / lamMm;
  const dipX = BASIN_X + 36 + Math.sin(phase) * 4.5;
  ctx.fillStyle = 'rgba(2,8,12,0.48)';
  ctx.fillRect(dipX + 6, BASIN_Y + 26, 12, BASIN_H - 52);
  drawBrassRod(ctx, dipX, BASIN_Y + 22, dipX, BASIN_Y + BASIN_H - 22, 13);

  // Machined brass double-slit barrier blades with cast water shadow
  const barX = BARRIER_X - 9;
  const barW = 18;
  const blocks: ReadonlyArray<readonly [number, number]> = [
    [BASIN_Y, Math.max(BASIN_Y + 20, s1Y - slitHalfW)],
    [s1Y + slitHalfW, Math.max(s1Y + slitHalfW + 12, s2Y - slitHalfW)],
    [s2Y + slitHalfW, BASIN_Y + BASIN_H],
  ];
  for (const [y0, y1] of blocks) {
    ctx.fillStyle = 'rgba(2,8,12,0.52)';
    ctx.fillRect(barX + 12, y0 + 6, barW, Math.max(0, y1 - y0));
    ctx.fillStyle = brassLinearGradient(ctx, barX, y0, barX + barW, y0);
    ctx.fillRect(barX, y0, barW, Math.max(0, y1 - y0));
    ctx.strokeStyle = 'rgba(255,244,214,0.36)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(barX + 0.6, y0, barW - 1.2, Math.max(0, y1 - y0));
  }
  ctx.restore();

  // Rotating brass micrometer adjustment knob seated above the slit barrier
  const knobY = TANK_Y + 26;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.arc(BARRIER_X + 4, knobY + 5, 22, 0, TAU);
  ctx.fill();
  ctx.fillStyle = brassRadialGradient(ctx, BARRIER_X, knobY, 21);
  ctx.beginPath();
  ctx.arc(BARRIER_X, knobY, 21, 0, TAU);
  ctx.fill();
  const knobAng = (slitSepMm - 72) * 0.16;
  ctx.strokeStyle = '#2B1B08';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(BARRIER_X, knobY);
  ctx.lineTo(BARRIER_X + Math.cos(knobAng) * 16, knobY + Math.sin(knobAng) * 16);
  ctx.stroke();

  // Engraved brass data plaques bolted onto the top frame rail
  const plaques: ReadonlyArray<readonly [number, number, string]> = [
    [600, 260, `d = ${slitSepMm.toFixed(1)} mm`],
    [1060, 240, `λ = ${lamMm.toFixed(0)} mm`],
    [1340, 280, `d/λ = ${(slitSepMm / lamMm).toFixed(2)}`],
  ];
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [px, pw, text] of plaques) {
    roundedRectPath(ctx, px, TANK_Y + 8, pw, 36, 4);
    ctx.fillStyle = '#14181D';
    ctx.fill();
    ctx.strokeStyle = 'rgba(204,162,92,0.58)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#EFE6D2';
    ctx.fillText(text, px + pw * 0.5, TANK_Y + 27);
  }
}

const DEFAULTS: RippleTankProps = {
  wavelengthMm: 18,
  slitSeparationMm: 72,
  slitSweepMm: 18,
  waveSpeedMmS: 36,
  caption: true,
};

export const rippleTank: Plate<RippleTankProps> = definePlate<RippleTankProps>({
  name: 'ripple-tank',
  title: 'Double-Slit Ripple Tank',
  about:
    'Two coherent circular wave trains emerge through brass slits and weave nodal rays across backlit water.',
  duration: 24,
  theme: 'bench',
  surface: 'slate',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<RippleTankProps>): void {
    const cfg: RippleTankProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const lamMm = Math.max(6, cfg.wavelengthMm);
    const speedMmS = Math.max(4, cfg.waveSpeedMmS);
    const slitSepMm = clamp(
      cfg.slitSeparationMm + cfg.slitSweepMm * Math.sin((TAU * t) / 24),
      lamMm * 1.5,
      130,
    );

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'slate', STAGE_WIDTH, STAGE_HEIGHT, 31);

      if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
        const layer = frameCache.get('chassis', () =>
          createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => drawStaticChassis(octx)),
        );
        if (layer) ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        else drawStaticChassis(ctx);
      } else {
        drawStaticChassis(ctx);
      }

      drawWaterSurface(ctx, t, slitSepMm, lamMm, speedMmS);
      drawHardwareOverlay(ctx, t, slitSepMm, lamMm, speedMmS);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Double-Slit Ripple Tank', {
          surface: 'slate',
          formula: 'd sin θ = m λ',
        });
      }
    });
  },
});
