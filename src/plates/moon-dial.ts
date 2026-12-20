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
import { TAU, degToRad, safeRadius } from '../core/math';
import { createRng, rngRange } from '../core/rng';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawWatchGlass } from '../materials/glass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export const SYNODIC_MONTH_DAYS = 29.530588853;

export interface MoonDialProps {
  startDay: number;
  cyclesPerDuration: number;
  caption: boolean;
}

/** Phase angle in [0, 2π): 0 new, π/2 first quarter, π full, 3π/2 last quarter. */
export function lunarPhaseAngle(dayInCycle: number, synodicDays = SYNODIC_MONTH_DAYS): number {
  const period = Math.max(1e-4, synodicDays);
  const frac = (((dayInCycle / period) % 1) + 1) % 1;
  return frac * TAU;
}

/** Illuminated fraction of the lunar disk k = (1 - cos φ) / 2 in [0, 1]. */
export function illuminatedFraction(phaseRad: number): number {
  return 0.5 * (1 - Math.cos(phaseRad));
}

/** Signed orthographic semi-minor axis of the terminator ellipse. */
export function terminatorHalfWidth(phaseRad: number, radius: number): number {
  return -Math.cos(phaseRad) * Math.max(0, radius);
}

/** Standard eight-fold phase label for a given phase angle. */
export function lunarPhaseName(phaseRad: number): string {
  const norm = (((phaseRad / TAU) % 1) + 1) % 1;
  const idx = Math.floor(((norm + 1 / 16) % 1) * 8);
  const names = [
    'NEW MOON',
    'WAXING CRESCENT',
    'FIRST QUARTER',
    'WAXING GIBBOUS',
    'FULL MOON',
    'WANING GIBBOUS',
    'LAST QUARTER',
    'WANING CRESCENT',
  ] as const;
  return names[idx];
}

const CX = 960;
const CY = 508;
const OUTER_R = 446;
const RING_IN_R = 336;
const MOON_R = 236;
const DIAL_PAD = 76;
const DIAL_SIZE = (OUTER_R + DIAL_PAD) * 2;
const MOON_TEX_SIZE = (MOON_R + 12) * 2;

const dialCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);
const moonCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

interface LunarMaria {
  readonly x: number;
  readonly y: number;
  readonly rx: number;
  readonly ry: number;
  readonly rot: number;
  readonly alpha: number;
}

const MARIA: readonly LunarMaria[] = [
  { x: -0.34, y: -0.32, rx: 0.34, ry: 0.28, rot: -0.2, alpha: 0.28 },
  { x: 0.08, y: -0.36, rx: 0.24, ry: 0.22, rot: 0.15, alpha: 0.26 },
  { x: 0.34, y: -0.08, rx: 0.24, ry: 0.22, rot: -0.1, alpha: 0.29 },
  { x: 0.52, y: -0.26, rx: 0.13, ry: 0.16, rot: 0.1, alpha: 0.32 },
  { x: -0.44, y: 0.1, rx: 0.32, ry: 0.36, rot: 0.25, alpha: 0.24 },
  { x: 0.24, y: 0.24, rx: 0.2, ry: 0.16, rot: -0.3, alpha: 0.22 },
  { x: -0.16, y: 0.34, rx: 0.22, ry: 0.15, rot: 0.2, alpha: 0.18 },
];

function renderLunarDisk(ctx: CanvasCtx, cx: number, cy: number, r: number, sunlit: boolean): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.clip();

  const base = ctx.createRadialGradient(
    cx - r * 0.22,
    cy - r * 0.22,
    safeRadius(r * 0.06, 1),
    cx,
    cy,
    r * 1.06,
  );
  if (sunlit) {
    base.addColorStop(0, '#FBF5E4');
    base.addColorStop(0.55, '#DDD1B8');
    base.addColorStop(0.88, '#B4A589');
    base.addColorStop(1, '#857760');
  } else {
    base.addColorStop(0, '#2A3342');
    base.addColorStop(0.7, '#181F2A');
    base.addColorStop(1, '#0E131B');
  }
  ctx.fillStyle = base;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Basalt maria plains
  for (const m of MARIA) {
    ctx.save();
    ctx.translate(cx + m.x * r, cy + m.y * r);
    ctx.rotate(m.rot);
    const tone = sunlit ? `rgba(116,104,88,${m.alpha})` : `rgba(8,12,18,${m.alpha * 1.15})`;
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.ellipse(0, 0, m.rx * r, m.ry * r, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Deterministic highland craters and Tycho bright ray system
  const rng = createRng(4099);
  for (let i = 0; i < 68; i += 1) {
    const ang = rngRange(rng, 0, TAU);
    const dist = Math.sqrt(rngRange(rng, 0.02, 0.92)) * r;
    const x = cx + Math.cos(ang) * dist;
    const y = cy + Math.sin(ang) * dist;
    const cr = rngRange(rng, 3.5, 22);
    ctx.fillStyle = sunlit ? 'rgba(94,84,70,0.22)' : 'rgba(6,10,16,0.34)';
    ctx.beginPath();
    ctx.arc(x + cr * 0.14, y + cr * 0.14, cr, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = sunlit ? 'rgba(255,250,236,0.42)' : 'rgba(92,108,134,0.16)';
    ctx.lineWidth = Math.max(0.9, cr * 0.11);
    ctx.beginPath();
    ctx.arc(x, y, cr, -Math.PI * 0.85, Math.PI * 0.15);
    ctx.stroke();
  }

  // Tycho southern highland ejecta rays on the sunlit side
  if (sunlit) {
    const tx = cx - r * 0.12;
    const ty = cy + r * 0.58;
    ctx.strokeStyle = 'rgba(255,252,240,0.18)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 11; k += 1) {
      const a = -Math.PI * 0.92 + (k / 10) * Math.PI * 0.98;
      const len = r * (0.45 + (k % 3) * 0.22);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + Math.cos(a) * len, ty + Math.sin(a) * len);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCachedMoonDisk(ctx: CanvasCtx, sunlit: boolean): void {
  const key = sunlit ? 'moon-sunlit-v1' : 'moon-shadow-v1';
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = moonCache.get(key, () =>
      createOffscreen(MOON_TEX_SIZE, MOON_TEX_SIZE, (octx) =>
        renderLunarDisk(octx, MOON_TEX_SIZE * 0.5, MOON_TEX_SIZE * 0.5, MOON_R, sunlit),
      ),
    );
    if (layer) {
      ctx.drawImage(
        layer,
        CX - MOON_TEX_SIZE * 0.5,
        CY - MOON_TEX_SIZE * 0.5,
        MOON_TEX_SIZE,
        MOON_TEX_SIZE,
      );
      return;
    }
  }
  renderLunarDisk(ctx, CX, CY, MOON_R, sunlit);
}

function renderDialHousing(ctx: CanvasCtx, cx: number, cy: number): void {
  ctx.save();
  // Soft layered shadow cast down-right onto the walnut table
  for (const [dx, dy, dr, a] of [
    [34, 42, 24, 0.18],
    [22, 26, 12, 0.26],
    [10, 14, 3, 0.4],
  ] as const) {
    ctx.fillStyle = `rgba(10,5,2,${a})`;
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, OUTER_R + dr, 0, TAU);
    ctx.fill();
  }

  // Turned brass bezel and silvered synodic month chapter ring
  ctx.fillStyle = brassLinearGradient(ctx, cx - OUTER_R, cy - OUTER_R, cx + OUTER_R, cy + OUTER_R);
  ctx.beginPath();
  ctx.arc(cx, cy, OUTER_R, 0, TAU);
  ctx.fill();

  const silver = ctx.createRadialGradient(cx - 130, cy - 130, 50, cx, cy, OUTER_R - 22);
  silver.addColorStop(0, '#F1ECE0');
  silver.addColorStop(0.68, '#CFC8B8');
  silver.addColorStop(1, '#9E9686');
  ctx.fillStyle = silver;
  ctx.beginPath();
  ctx.arc(cx, cy, OUTER_R - 22, 0, TAU);
  ctx.fill();

  // Synodic day ticks (0..29.53 days around the full circle, day 0 at top)
  for (let half = 0; half < 59; half += 1) {
    const day = half * 0.5;
    const ang = (day / SYNODIC_MONTH_DAYS) * TAU - Math.PI * 0.5;
    const whole = half % 2 === 0;
    const major = whole && (day % 5 === 0 || day === 0);
    const r0 = RING_IN_R + 6;
    const r1 = r0 + (major ? 28 : whole ? 19 : 11);
    ctx.strokeStyle = major ? '#1B2028' : 'rgba(27,32,40,0.58)';
    ctx.lineWidth = major ? 2.6 : whole ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
    ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
    ctx.stroke();
  }

  // Engraved cardinal day markings on the silvered chapter ring
  ctx.fillStyle = '#1B2028';
  ctx.font = fontSpec('serif', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [day, text] of [
    [0, '0'],
    [7.38, '7'],
    [14.77, '15'],
    [22.15, '22'],
  ] as const) {
    const ang = (day / SYNODIC_MONTH_DAYS) * TAU - Math.PI * 0.5;
    const lr = RING_IN_R + 52;
    ctx.fillText(text, cx + Math.cos(ang) * lr, cy + Math.sin(ang) * lr);
  }

  for (let i = 0; i < 4; i += 1) {
    const a = degToRad(i * 90 + 45);
    drawScrew(
      ctx,
      cx + Math.cos(a) * (OUTER_R - 11),
      cy + Math.sin(a) * (OUTER_R - 11),
      6,
      a + 0.5,
      'blued',
    );
  }

  // Deep midnight blued-steel celestial recessed plate
  const sky = ctx.createRadialGradient(cx - 80, cy - 80, 40, cx, cy, RING_IN_R);
  sky.addColorStop(0, '#1D2D44');
  sky.addColorStop(0.68, '#101A2A');
  sky.addColorStop(1, '#080E18');
  ctx.fillStyle = sky;
  ctx.beginPath();
  ctx.arc(cx, cy, RING_IN_R, 0, TAU);
  ctx.fill();

  // Deterministic gold-leaf stars inlaid on the blued-steel plate
  const rng = createRng(9187);
  for (let i = 0; i < 64; i += 1) {
    const a = rngRange(rng, 0, TAU);
    const d = rngRange(rng, MOON_R + 18, RING_IN_R - 16);
    const sx = cx + Math.cos(a) * d;
    const sy = cy + Math.sin(a) * d;
    const sr = rngRange(rng, 1.1, 2.8);
    ctx.fillStyle = `rgba(246,222,164,${rngRange(rng, 0.35, 0.9).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, TAU);
    ctx.fill();
  }

  // Turned brass aperture ring framing the central Moon
  ctx.strokeStyle = brassLinearGradient(ctx, cx - MOON_R, cy - MOON_R, cx + MOON_R, cy + MOON_R);
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, MOON_R + 5, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = '#B88940';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(cx, cy, RING_IN_R, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawDialHousing(ctx: CanvasCtx): void {
  const ox = CX - OUTER_R - DIAL_PAD;
  const oy = CY - OUTER_R - DIAL_PAD;
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = dialCache.get('moon-dial-housing-v1', () =>
      createOffscreen(DIAL_SIZE, DIAL_SIZE, (octx) =>
        renderDialHousing(octx, DIAL_SIZE * 0.5, DIAL_SIZE * 0.5),
      ),
    );
    if (layer) {
      ctx.drawImage(layer, ox, oy, DIAL_SIZE, DIAL_SIZE);
      return;
    }
  }
  renderDialHousing(ctx, CX, CY);
}

function traceIlluminatedPath(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  r: number,
  phaseRad: number,
): void {
  const cosP = Math.cos(phaseRad);
  const waxing = phaseRad <= Math.PI;
  const limbSign = waxing ? 1 : -1;
  const steps = 64;

  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const th = -Math.PI * 0.5 + (i / steps) * Math.PI;
    const x = cx + limbSign * r * Math.cos(th);
    const y = cy + r * Math.sin(th);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = steps; i >= 0; i -= 1) {
    const th = -Math.PI * 0.5 + (i / steps) * Math.PI;
    const x = cx + limbSign * cosP * r * Math.cos(th);
    const y = cy + r * Math.sin(th);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawMoonPhaseAndHand(ctx: CanvasCtx, dayInCycle: number, phaseRad: number): void {
  // Dark earthshine hemisphere
  drawCachedMoonDisk(ctx, false);

  // Geometrically exact sunlit hemisphere clipped to the orthographic terminator
  const lit = illuminatedFraction(phaseRad);
  if (lit > 0.002) {
    ctx.save();
    traceIlluminatedPath(ctx, CX, CY, MOON_R, phaseRad);
    ctx.clip();
    drawCachedMoonDisk(ctx, true);

    // Soft twilight grazing shadow along the terminator edge
    const waxing = phaseRad <= Math.PI;
    const tx = CX + (waxing ? 1 : -1) * Math.cos(phaseRad) * MOON_R;
    const bandW = MOON_R * 0.28;
    const g = waxing
      ? ctx.createLinearGradient(tx - bandW * 0.2, CY, tx + bandW, CY)
      : ctx.createLinearGradient(tx + bandW * 0.2, CY, tx - bandW, CY);
    g.addColorStop(0, 'rgba(10,14,22,0.58)');
    g.addColorStop(0.55, 'rgba(10,14,22,0.14)');
    g.addColorStop(1, 'rgba(10,14,22,0)');
    ctx.fillStyle = g;
    ctx.fillRect(CX - MOON_R, CY - MOON_R, MOON_R * 2, MOON_R * 2);
    ctx.restore();
  }

  // Subtle rim vignette inside the lunar aperture
  ctx.save();
  ctx.strokeStyle = 'rgba(0,0,0,0.48)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(CX, CY, MOON_R, 0, TAU);
  ctx.stroke();

  // Perimeter brass pointer riding around the synodic day ring
  const ang = phaseRad - Math.PI * 0.5;
  ctx.translate(CX, CY);
  ctx.rotate(ang);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath();
  ctx.moveTo(RING_IN_R + 48, 5);
  ctx.lineTo(RING_IN_R - 8, -11);
  ctx.lineTo(RING_IN_R - 8, 17);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = brassRadialGradient(ctx, RING_IN_R + 12, 0, 38);
  ctx.beginPath();
  ctx.moveTo(RING_IN_R + 46, 0);
  ctx.lineTo(RING_IN_R - 10, -13);
  ctx.lineTo(RING_IN_R - 2, 0);
  ctx.lineTo(RING_IN_R - 10, 13);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#3B260C';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  // Recessed engraved brass cartouches on the blued-steel celestial ring
  const pct = Math.round(lit * 100);
  const badges: readonly [number, string][] = [
    [CY - 288, `DAY ${dayInCycle.toFixed(1)}`],
    [CY + 288, `${pct}% LIT`],
  ];
  ctx.save();
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [by, text] of badges) {
    ctx.fillStyle = 'rgba(10,16,26,0.88)';
    ctx.fillRect(CX - 78, by - 20, 156, 40);
    ctx.strokeStyle = '#C99B53';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(CX - 78, by - 20, 156, 40);
    ctx.fillStyle = '#F2E7CF';
    ctx.fillText(text, CX, by + 1);
  }
  ctx.restore();

  drawWatchGlass(ctx, CX, CY, OUTER_R - 24, 0.16);
}

const DEFAULTS: MoonDialProps = {
  startDay: 4.4,
  cyclesPerDuration: 1,
  caption: true,
};

export const moonDial: Plate<MoonDialProps> = definePlate<MoonDialProps>({
  name: 'moon-dial',
  title: 'Lunar Phase Dial',
  about:
    'An engraved astronomical dial tracks the Moon across its 29.53-day synodic cycle with a geometrically true terminator.',
  duration: 28,
  theme: 'bench',
  surface: 'walnut',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<MoonDialProps>): void {
    const cfg: MoonDialProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const rawDay = cfg.startDay + (t / 28) * cfg.cyclesPerDuration * SYNODIC_MONTH_DAYS;
    const day = ((rawDay % SYNODIC_MONTH_DAYS) + SYNODIC_MONTH_DAYS) % SYNODIC_MONTH_DAYS;
    const phase = lunarPhaseAngle(day);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'walnut', STAGE_WIDTH, STAGE_HEIGHT, 41);
      drawDialHousing(ctx);
      drawMoonPhaseAndHand(ctx, day, phase);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Lunar Phase Dial', {
          surface: 'walnut',
          formula: 'k = (1 − cos φ) / 2  ·  T = 29.53 d',
        });
      }
    });
  },
});
