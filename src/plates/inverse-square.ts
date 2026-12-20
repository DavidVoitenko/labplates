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
import { createLayerCache, createOffscreen } from '../core/cache';
import { TAU, clamp, lerp, roundedRectPath, safeRadius } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient, drawBrassRod } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';
import { drawAnalogGauge } from '../parts/gauge';

export interface InverseSquareProps {
  intensity: number;
  minDistance: number;
  maxDistance: number;
  caption: boolean;
}

/** Point-source irradiance E = I / r^2. */
export function irradiance(distanceM: number, intensity = 1): number {
  const r = Math.max(1e-4, distanceM);
  return Math.max(0, intensity) / (r * r);
}

/** Cross-sectional beam area A = A0 * r^2 for constant solid angle. */
export function beamArea(distanceM: number, unitArea = 1): number {
  const r = Math.max(1e-4, distanceM);
  return Math.max(0, unitArea) * r * r;
}

/** Total radiant flux Φ = E(r) * A(r), conserved across all distances. */
export function conservedFlux(distanceM: number, intensity = 1, unitArea = 1): number {
  return irradiance(distanceM, intensity) * beamArea(distanceM, unitArea);
}

/** Smooth continuous carriage sweep in [minR, maxR] with non-zero velocity at t = 0. */
export function carriageDistance(t: number, duration: number, minR = 1, maxR = 3): number {
  const dur = Math.max(1e-3, duration);
  const lo = Math.max(0.2, Math.min(minR, maxR));
  const hi = Math.max(lo + 0.1, Math.max(minR, maxR));
  const phase = (t / dur) * TAU + 0.58;
  return lerp(lo, hi, 0.5 - 0.5 * Math.cos(phase));
}

const LAMP_X = 286;
const LAMP_Y = 434;
const RAIL_Y = 776;
const PX_PER_R = 362;
const UVEC: Point = { x: 48, y: -20 };
const VVEC: Point = { x: 0, y: 132 };
const GAUGE_X = 1654;
const GAUGE_Y = 456;
const GAUGE_R = 134;

const benchCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

function screenPoint(r: number, u: number, v: number): Point {
  const cx = LAMP_X + r * PX_PER_R;
  return {
    x: cx + u * UVEC.x + v * VVEC.x,
    y: LAMP_Y + u * UVEC.y + v * VVEC.y,
  };
}

function screenCorners(r: number): readonly [Point, Point, Point, Point] {
  const h = r * 0.5;
  return [
    screenPoint(r, -h, -h),
    screenPoint(r, h, -h),
    screenPoint(r, h, h),
    screenPoint(r, -h, h),
  ];
}

function renderStaticBench(ctx: CanvasCtx): void {
  ctx.save();
  // Soft shadows cast down-right across the dark slate bench
  for (const [dx, dy, a] of [
    [28, 36, 0.24],
    [14, 18, 0.36],
  ] as const) {
    ctx.fillStyle = `rgba(4,6,8,${a})`;
    roundedRectPath(ctx, 168 + dx, RAIL_Y + 4 + dy, 1612, 62, 10);
    ctx.fill();
    roundedRectPath(ctx, 118 + dx, 310 + dy, 168, 250, 14);
    ctx.fill();
  }

  // Sculpted cast-iron optical bench pedestals at left and right
  for (const px of [236, 1654]) {
    ctx.fillStyle = '#181D23';
    ctx.beginPath();
    ctx.moveTo(px - 62, 926);
    ctx.lineTo(px - 36, RAIL_Y + 32);
    ctx.lineTo(px + 36, RAIL_Y + 32);
    ctx.lineTo(px + 62, 926);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(206,214,222,0.22)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = brassLinearGradient(ctx, px - 72, 916, px + 72, 938);
    roundedRectPath(ctx, px - 72, 916, 144, 22, 5);
    ctx.fill();
  }

  // Heavy machined brass and gunmetal optical rail
  const rail = ctx.createLinearGradient(0, RAIL_Y - 12, 0, RAIL_Y + 58);
  rail.addColorStop(0, '#E8C784');
  rail.addColorStop(0.28, '#B88940');
  rail.addColorStop(0.54, '#563B18');
  rail.addColorStop(0.62, '#2B3138');
  rail.addColorStop(1, '#14181D');
  roundedRectPath(ctx, 166, RAIL_Y - 10, 1608, 66, 6);
  ctx.fillStyle = rail;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,242,208,0.26)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Engraved ruler ticks and 1r / 2r / 3r index labels along the optical rail
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let step = 0; step <= 30; step += 1) {
    const r = 0.5 + step * 0.1;
    const tx = LAMP_X + r * PX_PER_R;
    if (tx > 1470) break;
    const major = Math.abs(r - Math.round(r)) < 1e-4;
    ctx.strokeStyle = major ? '#1B1206' : 'rgba(27,18,6,0.52)';
    ctx.lineWidth = major ? 2.4 : 1.1;
    ctx.beginPath();
    ctx.moveTo(tx, RAIL_Y - 10);
    ctx.lineTo(tx, RAIL_Y + (major ? 14 : 5));
    ctx.stroke();
  }
  for (const r of [1, 2, 3] as const) {
    const rx = LAMP_X + r * PX_PER_R;
    ctx.fillStyle = '#EFE6D2';
    ctx.fillText(`${r}r`, rx, RAIL_Y + 34);
  }

  // Brass lamp pillar and blackened cast-iron tungsten lamphouse
  drawBrassRod(ctx, 212, 540, 212, RAIL_Y - 8, 22);
  const house = ctx.createLinearGradient(116, 308, 278, 560);
  house.addColorStop(0, '#363C44');
  house.addColorStop(0.5, '#1D2228');
  house.addColorStop(1, '#0F1216');
  roundedRectPath(ctx, 118, 308, 152, 250, 14);
  ctx.fillStyle = house;
  ctx.fill();
  ctx.strokeStyle = 'rgba(216,224,232,0.28)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Cooling chimney hood and horizontal ventilation louvres
  roundedRectPath(ctx, 154, 246, 80, 68, 8);
  ctx.fillStyle = brassLinearGradient(ctx, 154, 246, 234, 314, true);
  ctx.fill();
  ctx.fillStyle = '#0C0F12';
  for (let i = 0; i < 6; i += 1) {
    roundedRectPath(ctx, 140, 342 + i * 28, 92, 10, 4);
    ctx.fill();
  }
  drawScrew(ctx, 134, 326, 5.5, 0.3, 'brass');
  drawScrew(ctx, 134, 540, 5.5, 1.1, 'brass');

  // Turned brass condenser snout holding the tungsten point aperture
  ctx.fillStyle = brassLinearGradient(ctx, 258, 386, 294, 482);
  roundedRectPath(ctx, 254, 388, 38, 92, 5);
  ctx.fill();

  // Heavy turned-brass column supporting the right-hand analog photometer
  drawBrassRod(ctx, GAUGE_X, GAUGE_Y + GAUGE_R, GAUGE_X, RAIL_Y - 8, 24);
  ctx.restore();
}

function drawStaticBench(ctx: CanvasCtx): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = benchCache.get('inverse-square-bench-v1', () =>
      createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => renderStaticBench(octx)),
    );
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  renderStaticBench(ctx);
}

function drawLightConeAndGates(ctx: CanvasCtx, activeR: number): void {
  const far = screenCorners(3.15);
  ctx.save();
  // Soft volumetric amber light cone from the lamp snout across all 3 distances
  const coneGrad = ctx.createLinearGradient(LAMP_X, LAMP_Y, LAMP_X + 3.15 * PX_PER_R, LAMP_Y);
  coneGrad.addColorStop(0, 'rgba(255,228,156,0.44)');
  coneGrad.addColorStop(0.32, 'rgba(255,208,112,0.20)');
  coneGrad.addColorStop(0.68, 'rgba(244,186,86,0.09)');
  coneGrad.addColorStop(1, 'rgba(244,186,86,0.02)');

  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(LAMP_X, LAMP_Y);
  ctx.lineTo(far[1].x, far[1].y);
  ctx.lineTo(far[2].x, far[2].y);
  ctx.lineTo(far[3].x, far[3].y);
  ctx.closePath();
  ctx.fill();

  // Four crisp geometric edge rays passing through every corner of 1r, 2r, 3r
  ctx.strokeStyle = 'rgba(255,226,148,0.46)';
  ctx.lineWidth = 1.6;
  for (const pt of far) {
    ctx.beginPath();
    ctx.moveTo(LAMP_X, LAMP_Y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  }

  // Incandescent tungsten point-source aperture glow
  const bulb = ctx.createRadialGradient(LAMP_X, LAMP_Y, 2, LAMP_X, LAMP_Y, 46);
  bulb.addColorStop(0, '#FFFFFF');
  bulb.addColorStop(0.24, '#FFE8A0');
  bulb.addColorStop(0.6, 'rgba(248,184,72,0.34)');
  bulb.addColorStop(1, 'rgba(248,184,72,0)');
  ctx.fillStyle = bulb;
  ctx.beginPath();
  ctx.arc(LAMP_X, LAMP_Y, 46, 0, TAU);
  ctx.fill();

  // Slender brass reference wireframe gates at 1r, 2r, and 3r
  for (const r of [1, 2, 3] as const) {
    const c = screenCorners(r);
    const e = irradiance(r);
    const nearActive = Math.abs(activeR - r) < 0.08;
    const fillA = clamp(0.06 + e * 0.28, 0.06, 0.34);

    ctx.fillStyle = `rgba(255,222,138,${fillA.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(c[0].x, c[0].y);
    ctx.lineTo(c[1].x, c[1].y);
    ctx.lineTo(c[2].x, c[2].y);
    ctx.lineTo(c[3].x, c[3].y);
    ctx.closePath();
    ctx.fill();

    // Unit-area subdivision lines (1x1, 2x2, 3x3 squares)
    ctx.strokeStyle = nearActive ? 'rgba(255,244,204,0.82)' : 'rgba(222,188,120,0.42)';
    ctx.lineWidth = nearActive ? 2 : 1.2;
    for (let k = 1; k < r; k += 1) {
      const f = -r * 0.5 + k;
      const a = screenPoint(r, f, -r * 0.5);
      const b = screenPoint(r, f, r * 0.5);
      const d = screenPoint(r, -r * 0.5, f);
      const p = screenPoint(r, r * 0.5, f);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(218,176,102,0.72)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(c[0].x, c[0].y);
    ctx.lineTo(c[1].x, c[1].y);
    ctx.lineTo(c[2].x, c[2].y);
    ctx.lineTo(c[3].x, c[3].y);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

function drawSlidingCarriage(ctx: CanvasCtx, r: number, intensity: number): void {
  const cx = LAMP_X + r * PX_PER_R;
  const e = irradiance(r, intensity);
  const eNorm = clamp(e / Math.max(1e-4, intensity), 0, 1);
  const c = screenCorners(r);
  const botMidX = (c[2].x + c[3].x) * 0.5;
  const botMidY = (c[2].y + c[3].y) * 0.5;

  ctx.save();
  // Flexible draped braided-copper cable linking sliding photocell to the photometer
  const cableStartX = cx + 38;
  const cableStartY = RAIL_Y - 14;
  const cableEndX = GAUGE_X - 18;
  const cableEndY = RAIL_Y - 22;
  const sag = 86 + (1 - (r - 1) / 2) * 56;
  ctx.strokeStyle = '#181410';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cableStartX, cableStartY);
  ctx.quadraticCurveTo((cableStartX + cableEndX) * 0.5, RAIL_Y + sag, cableEndX, cableEndY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(204,148,88,0.48)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Vertical brass stem from the sliding carriage up to the frosted screen frame
  drawBrassRod(ctx, botMidX, botMidY, cx, RAIL_Y - 16, 13);

  // Machined brass optical rail rider saddle with knurled clamp thumbscrew
  roundedRectPath(ctx, cx - 54, RAIL_Y - 34, 108, 42, 6);
  ctx.fillStyle = brassLinearGradient(ctx, cx - 54, RAIL_Y - 34, cx + 54, RAIL_Y + 8);
  ctx.fill();
  ctx.strokeStyle = '#3E2A10';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = brassRadialGradient(ctx, cx, RAIL_Y - 13, 12);
  ctx.beginPath();
  ctx.arc(cx, RAIL_Y - 13, 12, 0, TAU);
  ctx.fill();

  // Frosted ground-glass photometer screen illuminated at exact 1/r^2 brightness
  ctx.beginPath();
  ctx.moveTo(c[0].x, c[0].y);
  ctx.lineTo(c[1].x, c[1].y);
  ctx.lineTo(c[2].x, c[2].y);
  ctx.lineTo(c[3].x, c[3].y);
  ctx.closePath();

  const screenAlpha = clamp(0.18 + Math.pow(eNorm, 0.72) * 0.78, 0.16, 0.96);
  const patch = ctx.createRadialGradient(cx, LAMP_Y, 6, cx, LAMP_Y, safeRadius(r * 92, 16));
  patch.addColorStop(0, `rgba(255,248,218,${screenAlpha.toFixed(3)})`);
  patch.addColorStop(0.65, `rgba(248,204,116,${(screenAlpha * 0.85).toFixed(3)})`);
  patch.addColorStop(1, `rgba(206,148,68,${(screenAlpha * 0.58).toFixed(3)})`);
  ctx.fillStyle = patch;
  ctx.fill();

  // Unit-area grid etched across the moving ground-glass screen
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = `rgba(54,36,14,${(0.32 + eNorm * 0.36).toFixed(3)})`;
  ctx.lineWidth = 1.6;
  const maxIdx = Math.ceil(r);
  for (let k = -maxIdx; k <= maxIdx; k += 1) {
    const pos = k - (r % 2) * 0.5;
    if (Math.abs(pos) < r * 0.5 - 0.02) {
      const a = screenPoint(r, pos, -r * 0.5);
      const b = screenPoint(r, pos, r * 0.5);
      const d = screenPoint(r, -r * 0.5, pos);
      const p = screenPoint(r, r * 0.5, pos);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Heavy turned brass bezel framing the sliding ground-glass screen
  ctx.strokeStyle = brassLinearGradient(ctx, c[0].x, c[0].y, c[2].x, c[2].y);
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(c[0].x, c[0].y);
  ctx.lineTo(c[1].x, c[1].y);
  ctx.lineTo(c[2].x, c[2].y);
  ctx.lineTo(c[3].x, c[3].y);
  ctx.closePath();
  ctx.stroke();

  // Engraved brass area badge mounted above the sliding screen
  const area = beamArea(r);
  const tagX = (c[0].x + c[1].x) * 0.5;
  const tagY = Math.min(c[0].y, c[1].y) - 34;
  roundedRectPath(ctx, tagX - 66, tagY - 20, 132, 40, 5);
  ctx.fillStyle = '#171C22';
  ctx.fill();
  ctx.strokeStyle = '#C99B53';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = '#F7EBD0';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${area.toFixed(1)}× A`, tagX, tagY + 1);
  ctx.restore();
}

const DEFAULTS: InverseSquareProps = {
  intensity: 1,
  minDistance: 1,
  maxDistance: 3,
  caption: true,
};

export const inverseSquare: Plate<InverseSquareProps> = definePlate<InverseSquareProps>({
  name: 'inverse-square',
  title: 'Inverse-Square Optical Bench',
  about:
    'A sliding photometer and gridded screens on a brass optical rail reveal light spreading over four times the area at twice the distance.',
  duration: 24,
  theme: 'bench',
  surface: 'slate',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<InverseSquareProps>): void {
    const cfg: InverseSquareProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const r = carriageDistance(t, 24, cfg.minDistance, cfg.maxDistance);
    const e = irradiance(r, cfg.intensity);
    const eRatio = clamp(e / Math.max(1e-4, cfg.intensity), 0, 1);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'slate', STAGE_WIDTH, STAGE_HEIGHT, 67);
      drawStaticBench(ctx);
      drawLightConeAndGates(ctx, r);
      drawSlidingCarriage(ctx, r, cfg.intensity);

      drawAnalogGauge(ctx, GAUGE_X, GAUGE_Y, GAUGE_R, {
        value01: eRatio,
        darkFace: false,
        accent: '#A83824',
        label: 'E / E₀',
        valueText: `${Math.round(eRatio * 100)}%`,
        ticks: 40,
        majorEvery: 8,
      });

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Inverse-Square Optical Bench', {
          surface: 'slate',
          formula: 'E = I / r²  ·  A ∝ r²',
        });
      }
    });
  },
});
