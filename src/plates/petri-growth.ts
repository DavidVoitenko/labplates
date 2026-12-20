import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
} from '../types';
import { createLayerCache, createOffscreen } from '../core/cache';
import { mixRgb, rgba, type Rgb } from '../core/color';
import { TAU, clamp, lerp, roundedRectPath, safeRadius } from '../core/math';
import { createRng, rngRange } from '../core/rng';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { drawWatchGlass } from '../materials/glass';
import { drawSurface } from '../materials/surface';

export interface ColonySpec {
  x: number;
  y: number;
  n0: number;
  k: number;
  r: number;
  t0: number;
  phase2: number;
  phase3: number;
  phase5: number;
  wobble: number;
  tint: number;
}

export interface PetriGrowthProps {
  colonyCount: number;
  seed: number;
  hoursTotal: number;
  caption: boolean;
}

const colonyCache = createLayerCache<readonly ColonySpec[]>(12);
const dishCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(8);

const STRAIN_CREAM: Rgb = [244, 232, 200];
const STRAIN_OCHRE: Rgb = [232, 186, 108];
const STRAIN_ROSE: Rgb = [218, 152, 126];

/** Exact closed-form Verhulst logistic solution for dN/dt = r N (1 - N / K). */
export function logisticGrowth(t: number, n0: number, k: number, r: number, t0 = 0): number {
  const cap = Math.max(1e-6, k);
  const init = clamp(n0, 1e-6, cap);
  const rate = Math.max(0, r);
  if (init >= cap) return cap;
  const ratio = cap / init - 1;
  const exponent = clamp(-rate * (t - t0), -60, 60);
  return cap / (1 + ratio * Math.exp(exponent));
}

/** Circular biofilm radius for a colony of planar area A. */
export function colonyRadius(area: number): number {
  return Math.sqrt(Math.max(0, area) / Math.PI);
}

/** Deterministic placement of colonies along natural inoculation streaks with local capacity caps. */
export function buildPetriColonies(
  seed: number,
  count: number,
  agarRadius: number,
): readonly ColonySpec[] {
  const n = Math.max(4, Math.min(80, Math.round(count)));
  const lim = Math.max(60, agarRadius);
  const rng = createRng(seed * 4813 + 73);
  const pts: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < n; i += 1) {
    let bestX = 0;
    let bestY = 0;
    let bestClear = -1;
    for (let tries = 0; tries < 18; tries += 1) {
      let px: number;
      let py: number;
      if (i < n * 0.55) {
        // Gentle S-curve inoculation loop streak across the center of the agar
        const u = (i + rngRange(rng, -0.3, 0.3)) / Math.max(1, n * 0.55);
        const angle = lerp(-2.2, 2.2, clamp(u, 0, 1));
        const rad = lerp(0.18, 0.72, rng()) * lim;
        px = Math.cos(angle) * rad * 0.88 + rngRange(rng, -36, 36);
        py = Math.sin(angle) * rad * 0.72 + rngRange(rng, -36, 36);
      } else {
        const ang = rngRange(rng, 0, TAU);
        const rad = Math.sqrt(rngRange(rng, 0.04, 0.76)) * lim;
        px = Math.cos(ang) * rad;
        py = Math.sin(ang) * rad;
      }
      if (Math.hypot(px, py) > lim * 0.83) continue;
      let minDist = lim - Math.hypot(px, py);
      for (const p of pts) {
        const d = Math.hypot(px - p.x, py - p.y);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestClear) {
        bestClear = minDist;
        bestX = px;
        bestY = py;
      }
    }
    pts.push({ x: bestX, y: bestY });
  }

  return pts.map((p, idx) => {
    let nearest = lim * 0.9 - Math.hypot(p.x, p.y);
    for (let j = 0; j < pts.length; j += 1) {
      if (j === idx) continue;
      const d = Math.hypot(p.x - pts[j].x, p.y - pts[j].y) * 0.58;
      if (d < nearest) nearest = d;
    }
    const maxR = clamp(nearest * rngRange(rng, 0.86, 1.06), 18, 76);
    const k = Math.PI * maxR * maxR;
    const initFrac = rngRange(rng, 0.055, 0.13);
    return {
      x: p.x,
      y: p.y,
      n0: k * initFrac,
      k,
      r: rngRange(rng, 0.25, 0.42),
      t0: rngRange(rng, -1.6, 2.2),
      phase2: rngRange(rng, 0, TAU),
      phase3: rngRange(rng, 0, TAU),
      phase5: rngRange(rng, 0, TAU),
      wobble: rngRange(rng, 0.035, 0.09),
      tint: rng(),
    };
  });
}

function renderDishBase(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  outerR: number,
  agarR: number,
): void {
  ctx.save();
  // Soft shadow cast down-right onto the slate lab bench
  for (const [dx, dy, grow, alpha] of [
    [42, 48, 22, 0.24],
    [24, 28, 10, 0.34],
    [10, 12, 2, 0.48],
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, outerR + grow, 0, TAU);
    ctx.fillStyle = `rgba(4,6,8,${alpha})`;
    ctx.fill();
  }

  // Subtle translucent amber caustic transmission glow on lower-right shadow rim
  const caustic = ctx.createRadialGradient(
    cx + outerR * 0.46,
    cy + outerR * 0.48,
    outerR * 0.25,
    cx + outerR * 0.42,
    cy + outerR * 0.44,
    outerR * 0.82,
  );
  caustic.addColorStop(0, 'rgba(222,160,68,0.20)');
  caustic.addColorStop(0.55, 'rgba(210,144,54,0.08)');
  caustic.addColorStop(1, 'rgba(210,144,54,0)');
  ctx.fillStyle = caustic;
  ctx.beginPath();
  ctx.arc(cx + 34, cy + 38, outerR + 34, 0, TAU);
  ctx.fill();

  // Outer borosilicate dish wall base
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, TAU);
  ctx.fillStyle = 'rgba(24,34,36,0.72)';
  ctx.fill();

  // Warm translucent golden-amber nutrient agar gel
  const agar = ctx.createRadialGradient(cx - agarR * 0.28, cy - agarR * 0.28, 24, cx, cy, agarR);
  agar.addColorStop(0, '#D49E50');
  agar.addColorStop(0.58, '#A9722E');
  agar.addColorStop(0.88, '#7A4C19');
  agar.addColorStop(1, '#4E2E0E');
  ctx.beginPath();
  ctx.arc(cx, cy, agarR, 0, TAU);
  ctx.fillStyle = agar;
  ctx.fill();

  // Subtle meniscus rim and delicate etched 10 mm counting reticle under the agar
  ctx.strokeStyle = 'rgba(255,228,176,0.16)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, agarR - 4, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(54,32,12,0.18)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - agarR + 18, cy);
  ctx.lineTo(cx + agarR - 18, cy);
  ctx.moveTo(cx, cy - agarR + 18);
  ctx.lineTo(cx, cy + agarR - 18);
  for (let r = 80; r < agarR - 20; r += 80) {
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, TAU);
  }
  ctx.stroke();

  // Faint micro-bubbles trapped near the agar meniscus
  const rng = createRng(907);
  for (let i = 0; i < 26; i += 1) {
    const ang = rngRange(rng, 0, TAU);
    const rad = rngRange(rng, agarR * 0.72, agarR * 0.96);
    const br = rngRange(rng, 1.5, 4.2);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, br, 0, TAU);
    ctx.fillStyle = 'rgba(255,244,214,0.22)';
    ctx.fill();
  }
  ctx.restore();
}

function colonyContourPath(ctx: CanvasCtx, x: number, y: number, r: number, c: ColonySpec): void {
  const steps = 40;
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * TAU;
    const mod =
      1 +
      c.wobble * 0.55 * Math.cos(2 * a + c.phase2) +
      c.wobble * 0.35 * Math.cos(3 * a + c.phase3) +
      c.wobble * 0.2 * Math.cos(5 * a + c.phase5);
    const px = x + Math.cos(a) * r * mod;
    const py = y + Math.sin(a) * r * mod;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawColony(ctx: CanvasCtx, cx: number, cy: number, c: ColonySpec, area: number): void {
  const r = safeRadius(colonyRadius(area), 2.5);
  const px = cx + c.x;
  const py = cy + c.y;
  const fillFrac = clamp(area / c.k, 0, 1);
  const baseRgb =
    c.tint < 0.62
      ? mixRgb(STRAIN_CREAM, STRAIN_OCHRE, c.tint / 0.62)
      : mixRgb(STRAIN_OCHRE, STRAIN_ROSE, (c.tint - 0.62) / 0.38);

  ctx.save();
  // Soft agar shadow cast down-right beneath the moist colony dome
  colonyContourPath(ctx, px + 3.5, py + 4.5, r * 1.03, c);
  ctx.fillStyle = 'rgba(42,22,6,0.34)';
  ctx.fill();

  // Translucent outer nutrient halo as colony matures
  if (r > 18) {
    const halo = ctx.createRadialGradient(px, py, r * 0.75, px, py, r * 1.32);
    halo.addColorStop(0, rgba(baseRgb, 0.14 * fillFrac));
    halo.addColorStop(1, rgba(baseRgb, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(px, py, r * 1.32, 0, TAU);
    ctx.fill();
  }

  // Glossy 3D mucoid biofilm dome lit from upper-left
  colonyContourPath(ctx, px, py, r, c);
  const dome = ctx.createRadialGradient(
    px - r * 0.32,
    py - r * 0.34,
    safeRadius(r * 0.08, 0.5),
    px,
    py,
    r * 1.08,
  );
  dome.addColorStop(0, rgba(mixRgb(baseRgb, [255, 253, 246], 0.68), 0.96));
  dome.addColorStop(0.5, rgba(baseRgb, 0.92));
  dome.addColorStop(0.86, rgba(mixRgb(baseRgb, [118, 76, 36], 0.42), 0.88));
  dome.addColorStop(1, rgba(mixRgb(baseRgb, [84, 48, 20], 0.6), 0.72));
  ctx.fillStyle = dome;
  ctx.fill();

  // Concentric bacterial growth rings inside larger colonies
  if (r > 20) {
    for (const ring of [0.48, 0.74]) {
      colonyContourPath(ctx, px, py, r * ring, c);
      ctx.strokeStyle = rgba(mixRgb(baseRgb, [110, 70, 32], 0.45), 0.24 * fillFrac);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  // Wet specular catchlight bead on upper-left crown
  ctx.fillStyle = 'rgba(255,253,246,0.52)';
  ctx.beginPath();
  ctx.ellipse(
    px - r * 0.28,
    py - r * 0.3,
    safeRadius(r * 0.22, 1),
    safeRadius(r * 0.13, 0.8),
    -0.6,
    0,
    TAU,
  );
  ctx.fill();
  ctx.restore();
}

function drawGlassLidAndTag(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  outerR: number,
  hours: number,
  fillPct: number,
): void {
  ctx.save();
  // Thick borosilicate lid rim with cool green-cyan refractive edge and bright catchlight
  ctx.beginPath();
  ctx.arc(cx, cy, outerR - 6, 0, TAU);
  ctx.strokeStyle = 'rgba(196,226,224,0.34)';
  ctx.lineWidth = 14;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, outerR - 14, 0, TAU);
  ctx.strokeStyle = 'rgba(16,26,28,0.48)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, outerR - 3, -Math.PI * 0.88, -Math.PI * 0.16);
  ctx.strokeStyle = 'rgba(255,255,255,0.62)';
  ctx.lineWidth = 4.2;
  ctx.stroke();

  drawWatchGlass(ctx, cx, cy, outerR - 10, 0.17);

  // Matte-ivory laboratory tape label affixed directly to upper-right rim of the glass lid
  ctx.save();
  ctx.translate(cx + outerR * 0.72, cy - outerR * 0.62);
  ctx.rotate(0.46);
  roundedRectPath(ctx, -118, -44, 236, 88, 5);
  ctx.fillStyle = 'rgba(10,14,16,0.32)';
  ctx.fill();
  roundedRectPath(ctx, -122, -48, 236, 88, 5);
  ctx.fillStyle = '#EFE6D2';
  ctx.fill();
  ctx.strokeStyle = 'rgba(96,82,62,0.42)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = '#20262B';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`37 °C · ${hours.toFixed(1)} h`, -4, -18);
  ctx.fillStyle = '#7A3A1E';
  ctx.fillText(`N / K = ${fillPct}%`, -4, 18);
  ctx.restore();
  ctx.restore();
}

const DEFAULTS: PetriGrowthProps = {
  colonyCount: 32,
  seed: 19,
  hoursTotal: 18,
  caption: true,
};

export const petriGrowth: Plate<PetriGrowthProps> = definePlate<PetriGrowthProps>({
  name: 'petri-growth',
  title: 'Logistic Colony Growth',
  about:
    'Microbial colonies expand logistically toward carrying capacity across translucent agar beneath borosilicate glass.',
  duration: 20,
  theme: 'bench',
  surface: 'slate',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<PetriGrowthProps>): void {
    const cfg: PetriGrowthProps = { ...DEFAULTS, ...props };
    const t = Math.max(0, Number.isFinite(frame.t) ? frame.t : 0);
    const cx = 960;
    const cy = 514;
    const outerR = 440;
    const agarR = 404;

    const colKey = `${cfg.seed}:${cfg.colonyCount}:${agarR}`;
    const colonies = colonyCache.get(colKey, () =>
      buildPetriColonies(cfg.seed, cfg.colonyCount, agarR),
    );

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'slate', STAGE_WIDTH, STAGE_HEIGHT, 53);

      // Static dish shadow, borosilicate base, and translucent agar cached offscreen when available
      if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
        const layer = dishCache.get(`${cx}:${cy}:${outerR}`, () =>
          createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) =>
            renderDishBase(octx, cx, cy, outerR, agarR),
          ),
        );
        if (layer) ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        else renderDishBase(ctx, cx, cy, outerR, agarR);
      } else {
        renderDishBase(ctx, cx, cy, outerR, agarR);
      }

      let sumN = 0;
      let sumK = 0;
      for (const c of colonies) {
        const area = logisticGrowth(t, c.n0, c.k, c.r, c.t0);
        sumN += area;
        sumK += c.k;
        drawColony(ctx, cx, cy, c, area);
      }

      const hours = clamp(t / 20, 0, 1) * cfg.hoursTotal;
      const fillPct = Math.round(clamp(sumN / Math.max(1, sumK), 0, 1) * 100);
      drawGlassLidAndTag(ctx, cx, cy, outerR, hours, fillPct);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Logistic Colony Growth', {
          surface: 'slate',
          formula: 'dN/dt = rN(1 − N/K)',
        });
      }
    });
  },
});
