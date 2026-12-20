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
import { TAU, clamp, lerp, roundedRectPath, safeRadius } from '../core/math';
import { createRng } from '../core/rng';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient } from '../materials/brass';
import { drawInkRule } from '../materials/ink';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface DecayGridProps {
  gridSize: number;
  halfLife: number;
  seed: number;
  caption: boolean;
}

const TRAY = { x: 96, y: 88, w: 696, h: 856 } as const;
const WELLS = { x: 140, y: 132, size: 608 } as const;
const PLOT = { x: 912, y: 176, w: 888, h: 688 } as const;
const MAX_HALF_LIVES = 4;

const decayTableCache = createLayerCache<readonly number[]>(12);
const staticLayerCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement>(8);

/** First-order radioactive decay constant λ = ln(2) / t½. */
export function decayConstant(halfLife: number): number {
  return Math.LN2 / Math.max(1e-4, halfLife);
}

/** Expected undecayed parent nuclei N(t) = N₀ · 2^(-t / t½). */
export function expectedRemaining(n0: number, t: number, halfLife: number): number {
  const count = Math.max(0, n0);
  if (t <= 0) return count;
  return count * Math.pow(2, -t / Math.max(1e-4, halfLife));
}

/** Inverse-transform sampled exponential decay times for a nucleus grid. */
export function sampleDecayTimes(count: number, halfLife: number, seed: number): readonly number[] {
  const n = Math.max(1, Math.floor(count));
  const lambda = decayConstant(halfLife);
  const rng = createRng(Math.floor(seed) * 6271 + n * 31);
  const times: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const u = clamp(rng(), 1e-7, 1 - 1e-7);
    times.push(-Math.log(1 - u) / lambda);
  }
  return times;
}

/** Exact count of parent nuclei still undecayed at timestamp t. */
export function remainingCount(times: readonly number[], t: number): number {
  let alive = 0;
  for (let i = 0; i < times.length; i += 1) {
    if (times[i] > t) alive += 1;
  }
  return alive;
}

function drawBrassPaperweight(ctx: CanvasCtx): void {
  const bx = 912;
  const by = 78;
  const bw = 888;
  const bh = 38;
  ctx.save();
  roundedRectPath(ctx, bx + 12, by + 16, bw, bh, 6);
  ctx.fillStyle = 'rgba(42,32,18,0.24)';
  ctx.fill();

  roundedRectPath(ctx, bx, by, bw, bh, 5);
  ctx.fillStyle = brassLinearGradient(ctx, bx, by, bx, by + bh);
  ctx.fill();
  ctx.strokeStyle = 'rgba(66,44,18,0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Calibrated millimeter witness marks along the lower bevel of the brass bar
  ctx.strokeStyle = 'rgba(36,24,10,0.42)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let sx = bx + 24; sx <= bx + bw - 24; sx += 24) {
    const major = (sx - bx) % 120 === 0;
    ctx.moveTo(sx, by + bh);
    ctx.lineTo(sx, by + bh - (major ? 14 : 8));
  }
  ctx.stroke();
  ctx.restore();
}

function drawSpecimenTray(ctx: CanvasCtx): void {
  const { x, y, w, h } = TRAY;
  ctx.save();
  for (const [dx, dy, grow, alpha] of [
    [34, 40, 16, 0.14],
    [20, 24, 8, 0.2],
    [10, 12, 2, 0.28],
  ] as const) {
    roundedRectPath(ctx, x + dx - grow * 0.5, y + dy - grow * 0.5, w + grow, h + grow, 16);
    ctx.fillStyle = `rgba(38,28,16,${alpha})`;
    ctx.fill();
  }

  roundedRectPath(ctx, x, y, w, h, 12);
  ctx.fillStyle = brassLinearGradient(ctx, x, y, x + w, y + h);
  ctx.fill();
  ctx.strokeStyle = 'rgba(58,38,14,0.62)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Recessed dark slate specimen cavity housing the nucleus matrix
  const bed = ctx.createRadialGradient(
    WELLS.x + WELLS.size * 0.35,
    WELLS.y + WELLS.size * 0.3,
    30,
    WELLS.x + WELLS.size * 0.5,
    WELLS.y + WELLS.size * 0.5,
    WELLS.size * 0.72,
  );
  bed.addColorStop(0, '#272E35');
  bed.addColorStop(0.7, '#1B2026');
  bed.addColorStop(1, '#12161B');
  roundedRectPath(ctx, WELLS.x - 10, WELLS.y - 10, WELLS.size + 20, WELLS.size + 20, 8);
  ctx.fillStyle = bed;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.62)';
  ctx.lineWidth = 4;
  ctx.stroke();

  for (const [sx, sy, ang] of [
    [x + 22, y + 22, 0.45],
    [x + w - 22, y + 22, 1.35],
    [x + 22, y + h - 22, 2.25],
    [x + w - 22, y + h - 22, 0.85],
  ] as const) {
    drawScrew(ctx, sx, sy, 8, ang, 'brass');
  }
  ctx.restore();
}

function drawPlotBackdrop(ctx: CanvasCtx, n0: number): void {
  const { x, y, w, h } = PLOT;
  const xEnd = x + w;
  const yBot = y + h;

  ctx.save();
  // Horizontal half-life fraction guides drawn in drafting ink directly on the graph paper
  for (const [frac, label] of [
    [1, String(n0)],
    [0.5, String(Math.round(n0 * 0.5))],
    [0.25, String(Math.round(n0 * 0.25))],
    [0.125, String(Math.round(n0 * 0.125))],
  ] as const) {
    const gy = yBot - frac * h;
    drawInkRule(ctx, x, gy, xEnd, gy, { color: 'rgba(28,34,41,0.22)', width: 1.2, dash: [6, 6] });
    ctx.fillStyle = '#2B3136';
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x - 16, gy);
  }

  // Vertical half-life milestone lines and labels
  for (let k = 1; k <= MAX_HALF_LIVES; k += 1) {
    const gx = x + (k / MAX_HALF_LIVES) * w;
    drawInkRule(ctx, gx, y, gx, yBot, { color: 'rgba(28,34,41,0.20)', width: 1.2, dash: [6, 6] });
    ctx.fillStyle = '#2B3136';
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${k}t½`, gx, yBot + 16);
  }

  // Bold iron-gall axes
  drawInkRule(ctx, x, y - 14, x, yBot, { color: '#1C2229', width: 2.8 });
  drawInkRule(ctx, x, yBot, xEnd + 16, yBot, { color: '#1C2229', width: 2.8 });

  ctx.fillStyle = '#1C2229';
  ctx.font = fontSpec('serif', 28, 600);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('N(t)', x + 12, y - 12);

  // Dashed theoretical exponential curve N0 * 2^(-t / t½)
  ctx.strokeStyle = 'rgba(28,34,41,0.58)';
  ctx.lineWidth = 2.4;
  ctx.setLineDash([9, 7]);
  ctx.beginPath();
  for (let i = 0; i <= 96; i += 1) {
    const hl = (i / 96) * MAX_HALF_LIVES;
    const px = x + (hl / MAX_HALF_LIVES) * w;
    const py = yBot - Math.pow(2, -hl) * h;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Ink circles at exact half-life milestones (k t½, N0 / 2^k)
  for (let k = 1; k <= 3; k += 1) {
    const mx = x + (k / MAX_HALF_LIVES) * w;
    const my = yBot - Math.pow(2, -k) * h;
    ctx.fillStyle = '#F5F0E3';
    ctx.strokeStyle = '#1C2229';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(mx, my, 6.5, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawStaticSheet(ctx: CanvasCtx, n0: number): void {
  const key = `decay:${n0}`;
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = staticLayerCache.get(key, () => {
      const created = createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => {
        drawBrassPaperweight(octx);
        drawSpecimenTray(octx);
        drawPlotBackdrop(octx, n0);
      });
      return created as OffscreenCanvas | HTMLCanvasElement;
    });
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  drawBrassPaperweight(ctx);
  drawSpecimenTray(ctx);
  drawPlotBackdrop(ctx, n0);
}

function drawNucleiMatrix(
  ctx: CanvasCtx,
  gridSize: number,
  times: readonly number[],
  t: number,
): void {
  const pitch = WELLS.size / gridSize;
  const r = safeRadius(pitch * 0.36, 4);
  ctx.save();
  for (let i = 0; i < times.length; i += 1) {
    const col = i % gridSize;
    const row = Math.floor(i / gridSize);
    const cx = WELLS.x + (col + 0.5) * pitch;
    const cy = WELLS.y + (row + 0.5) * pitch;
    const dt = t - times[i];

    // Machined circular well recess
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    ctx.beginPath();
    ctx.arc(cx + 1.4, cy + 1.8, r + 1.4, 0, TAU);
    ctx.fill();

    if (dt < 0) {
      // Undecayed parent nucleus: warm vermilion-copper mineral pellet
      const grad = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, 1, cx, cy, r);
      grad.addColorStop(0, '#FFE0B8');
      grad.addColorStop(0.26, '#DF6442');
      grad.addColorStop(0.75, '#9E301D');
      grad.addColorStop(1, '#58160C');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fill();
    } else {
      // Decayed daughter nucleus: matte oxidized lead-slate pellet
      const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 1, cx, cy, r);
      grad.addColorStop(0, '#889199');
      grad.addColorStop(0.58, '#535B63');
      grad.addColorStop(1, '#2D3238');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.9, 0, TAU);
      ctx.fill();

      // Fresh scintillation recoil ring right after decay
      if (dt < 0.45) {
        const u = dt / 0.45;
        const alpha = (1 - u) * (1 - u);
        ctx.strokeStyle = `rgba(232,126,72,${(alpha * 0.92).toFixed(3)})`;
        ctx.lineWidth = 2.4 * (1 - u * 0.5);
        ctx.beginPath();
        ctx.arc(cx, cy, safeRadius(r * (0.9 + u * 1.15), 2), 0, TAU);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawTrayReadout(
  ctx: CanvasCtx,
  alive: number,
  n0: number,
  elapsedHalfLives: number,
): void {
  const rx = TRAY.x + 44;
  const ry = TRAY.y + 680;
  const rw = TRAY.w - 88;
  const rh = 128;

  ctx.save();
  roundedRectPath(ctx, rx, ry, rw, rh, 6);
  ctx.fillStyle = '#181C21';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,210,152,0.45)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = '#EFE7D6';
  ctx.font = fontSpec('mono', 28, 700);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`N = ${String(alive).padStart(3, ' ')} / ${n0}`, rx + 26, ry + 42);

  ctx.fillStyle = '#D98660';
  ctx.textAlign = 'right';
  ctx.fillText(`${elapsedHalfLives.toFixed(2)} t½`, rx + rw - 26, ry + 42);

  // Embedded parent-fraction bar
  const barX = rx + 26;
  const barY = ry + 84;
  const barW = rw - 52;
  const barH = 18;
  roundedRectPath(ctx, barX, barY, barW, barH, 4);
  ctx.fillStyle = '#333A42';
  ctx.fill();

  const fillW = Math.max(0, barW * (alive / Math.max(1, n0)));
  if (fillW > 2) {
    roundedRectPath(ctx, barX, barY, fillW, barH, 4);
    ctx.fillStyle = '#C4482D';
    ctx.fill();
  }
  ctx.restore();
}

function drawEmpiricalCurve(
  ctx: CanvasCtx,
  times: readonly number[],
  t: number,
  halfLife: number,
): void {
  const n0 = Math.max(1, times.length);
  const maxT = halfLife * MAX_HALF_LIVES;
  const clampedT = clamp(t, 0, maxT);
  const sorted = [...times].sort((a, b) => a - b);
  const steps = 110;
  const { x, y, w, h } = PLOT;
  const yBot = y + h;

  let idx = 0;
  const pts: Array<readonly [number, number]> = [];
  for (let s = 0; s <= steps; s += 1) {
    const sampleT = (s / steps) * clampedT;
    while (idx < sorted.length && sorted[idx] <= sampleT) idx += 1;
    const frac = (n0 - idx) / n0;
    pts.push([x + (sampleT / maxT) * w, yBot - frac * h]);
  }

  ctx.save();
  if (pts.length > 1) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], yBot);
    for (const [px, py] of pts) ctx.lineTo(px, py);
    ctx.lineTo(pts[pts.length - 1][0], yBot);
    ctx.closePath();
    ctx.fillStyle = 'rgba(158,52,36,0.08)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.strokeStyle = '#9E3424';
    ctx.lineWidth = 3.6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Live vermilion ink head and brass drafting nib
  const [hx, hy] = pts[pts.length - 1];
  ctx.fillStyle = '#9E3424';
  ctx.beginPath();
  ctx.arc(hx, hy, 6.5, 0, TAU);
  ctx.fill();

  ctx.translate(hx, hy);
  ctx.rotate(-0.62);
  ctx.fillStyle = 'rgba(38,28,16,0.22)';
  ctx.beginPath();
  ctx.moveTo(10, 14);
  ctx.lineTo(44, 2);
  ctx.lineTo(138, -8);
  ctx.lineTo(138, 16);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = brassLinearGradient(ctx, 0, -14, 130, 14);
  ctx.beginPath();
  ctx.moveTo(2, 0);
  ctx.lineTo(36, -10);
  ctx.lineTo(132, -13);
  ctx.lineTo(132, 13);
  ctx.lineTo(36, 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

const DEFAULTS: DecayGridProps = {
  gridSize: 16,
  halfLife: 5,
  seed: 109,
  caption: true,
};

export const decayGrid: Plate<DecayGridProps> = definePlate<DecayGridProps>({
  name: 'decay-grid',
  title: 'Radioactive Decay',
  about:
    'Unstable nuclei decay independently at random moments while their total follows an exact half-life curve.',
  duration: 20,
  theme: 'paper',
  surface: 'graph-paper',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<DecayGridProps>): void {
    const cfg: DecayGridProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? Math.max(0, frame.t) : 0;
    const gridSize = clamp(Math.round(cfg.gridSize), 4, 24);
    const halfLife = Math.max(0.5, cfg.halfLife);
    const n0 = gridSize * gridSize;
    const key = `${n0}:${halfLife.toFixed(4)}:${cfg.seed}`;
    const times = decayTableCache.get(key, () => sampleDecayTimes(n0, halfLife, cfg.seed));
    const alive = remainingCount(times, t);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'graph-paper', STAGE_WIDTH, STAGE_HEIGHT, 31);
      drawStaticSheet(ctx, n0);
      drawNucleiMatrix(ctx, gridSize, times, t);
      drawTrayReadout(ctx, alive, n0, t / halfLife);
      drawEmpiricalCurve(ctx, times, t, halfLife);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Radioactive Decay', {
          surface: 'graph-paper',
          formula: 'N(t) = N₀ · 2^(−t/t½)',
        });
      }
    });
  },
});
