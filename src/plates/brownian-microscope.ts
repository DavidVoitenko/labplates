import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
  type Point,
  type Rect,
} from '../types';
import { createLayerCache } from '../core/cache';
import { TAU, clamp, lerp, roundedRectPath, safeRadius } from '../core/math';
import { createRng, rngRange } from '../core/rng';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient } from '../materials/brass';
import { drawWatchGlass } from '../materials/glass';
import { drawPaperSheet } from '../materials/paper';
import { drawSurface } from '../materials/surface';

export interface BrownianMicroscopeProps {
  seed: number;
  particleCount: number;
  diffusion: number;
  stepInterval: number;
  caption: boolean;
}

interface AmbientParticle {
  path: readonly Point[];
  radius: number;
  depth: number;
}

interface BrownianSceneData {
  dtSub: number;
  preSeconds: number;
  tracked: readonly Point[];
  ambient: readonly AmbientParticle[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

const sceneCache = createLayerCache<BrownianSceneData>(8);

/** Deterministic 2D Gaussian displacement via Box-Muller transform from an integer RNG. */
export function gaussianStep(rng: () => number, sigma: number): Point {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  const mag = Math.max(0, sigma) * Math.sqrt(-2 * Math.log(u1));
  const ang = TAU * u2;
  return { x: mag * Math.cos(ang), y: mag * Math.sin(ang) };
}

/** Deterministic 2D Brownian path with Einstein diffusion variance <dx^2 + dy^2> = 4 D dt. */
export function generateBrownianPath(
  seed: number,
  steps: number,
  diffusion: number,
  dt: number,
): readonly Point[] {
  const count = Math.max(1, Math.round(steps));
  const sigma = Math.sqrt(Math.max(0, 2 * diffusion * dt));
  const rng = createRng(seed);
  const pts: Point[] = [{ x: 0, y: 0 }];
  let x = 0;
  let y = 0;
  for (let i = 0; i < count; i += 1) {
    const step = gaussianStep(rng, sigma);
    x += step.x;
    y += step.y;
    pts.push({ x, y });
  }
  return pts;
}

/** Empirical 2D mean-squared displacement <|r(k + lag) - r(k)|^2> over a path. */
export function meanSquaredDisplacement(path: readonly Point[], lag = 1): number {
  const k = Math.max(1, Math.round(lag));
  if (path.length <= k) return 0;
  let sum = 0;
  const n = path.length - k;
  for (let i = 0; i < n; i += 1) {
    const dx = path[i + k].x - path[i].x;
    const dy = path[i + k].y - path[i].y;
    sum += dx * dx + dy * dy;
  }
  return sum / n;
}

function buildSceneData(cfg: BrownianMicroscopeProps): BrownianSceneData {
  const dtSub = 0.05;
  const preSeconds = 3.6;
  const totalSec = preSeconds + 21;
  const steps = Math.ceil(totalSec / dtSub);
  const tracked = generateBrownianPath(cfg.seed * 137 + 11, steps, cfg.diffusion, dtSub);

  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  for (const p of tracked) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const rng = createRng(cfg.seed * 911 + 29);
  const count = Math.max(8, Math.min(60, Math.round(cfg.particleCount)));
  const fieldLim = 310;
  const sigmaAmb = Math.sqrt(Math.max(0, 2 * cfg.diffusion * dtSub)) * 3.4;
  const ambient: AmbientParticle[] = [];

  for (let p = 0; p < count; p += 1) {
    const ang = rngRange(rng, 0, TAU);
    const rad = Math.sqrt(rngRange(rng, 0.05, 0.86)) * fieldLim;
    let x = Math.cos(ang) * rad;
    let y = Math.sin(ang) * rad;
    const path: Point[] = [{ x, y }];
    for (let i = 0; i < steps; i += 1) {
      const d = gaussianStep(rng, sigmaAmb);
      x += d.x;
      y += d.y;
      const dist = Math.hypot(x, y);
      if (dist > fieldLim) {
        const s = (2 * fieldLim - dist) / dist;
        x *= s;
        y *= s;
      }
      path.push({ x, y });
    }
    ambient.push({
      path,
      radius: rngRange(rng, 5.5, 11.5),
      depth: rngRange(rng, 0.25, 1),
    });
  }
  return { dtSub, preSeconds, tracked, ambient, bounds: { minX, maxX, minY, maxY } };
}

function samplePath(path: readonly Point[], timeSec: number, dtSub: number): Point {
  const maxIdx = path.length - 1;
  const f = clamp(timeSec / dtSub, 0, maxIdx);
  const i0 = Math.min(maxIdx - 1, Math.floor(f));
  const u = f - i0;
  return {
    x: lerp(path[i0].x, path[i0 + 1].x, u),
    y: lerp(path[i0].y, path[i0 + 1].y, u),
  };
}

function drawMicroscopeOcular(
  ctx: CanvasCtx,
  data: BrownianSceneData,
  simTime: number,
  trackedNow: Point,
): void {
  const cx = 552;
  const cy = 514;
  const outerR = 434;
  const brassR = 394;
  const fieldR = 336;

  ctx.save();
  // Cast shadow down-right across the walnut tabletop
  for (const [dx, dy, grow, alpha] of [
    [46, 54, 24, 0.22],
    [26, 32, 10, 0.34],
    [12, 14, 2, 0.48],
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, outerR + grow, 0, TAU);
    ctx.fillStyle = `rgba(8,4,2,${alpha})`;
    ctx.fill();
  }

  // Knurled matte-black enamel ocular outer barrel
  const barrel = ctx.createRadialGradient(cx - 120, cy - 120, 40, cx, cy, outerR);
  barrel.addColorStop(0, '#3C4146');
  barrel.addColorStop(0.65, '#1D2024');
  barrel.addColorStop(1, '#0B0D0F');
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, TAU);
  ctx.fillStyle = barrel;
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * TAU;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (outerR - 22), cy + Math.sin(a) * (outerR - 22));
    ctx.lineTo(cx + Math.cos(a) * (outerR - 3), cy + Math.sin(a) * (outerR - 3));
    ctx.stroke();
  }

  // Turned satin-brass stepped ocular collar
  ctx.beginPath();
  ctx.arc(cx, cy, brassR, 0, TAU);
  ctx.fillStyle = brassLinearGradient(ctx, cx - brassR, cy - brassR, cx + brassR, cy + brassR);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, fieldR + 18, 0, TAU);
  ctx.fillStyle = '#121417';
  ctx.fill();

  // Warm Kohler-illuminated circular microscope field of view
  const field = ctx.createRadialGradient(cx - 28, cy - 32, 18, cx, cy, fieldR);
  field.addColorStop(0, '#FAF3DF');
  field.addColorStop(0.68, '#EAE0C4');
  field.addColorStop(0.92, '#C8B994');
  field.addColorStop(1, '#786D54');
  ctx.beginPath();
  ctx.arc(cx, cy, fieldR, 0, TAU);
  ctx.fillStyle = field;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, fieldR - 2, 0, TAU);
  ctx.clip();

  // Engraved glass ocular micrometer crosshairs
  ctx.strokeStyle = 'rgba(32,36,40,0.34)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(cx - fieldR, cy);
  ctx.lineTo(cx + fieldR, cy);
  ctx.moveTo(cx, cy - fieldR);
  ctx.lineTo(cx, cy + fieldR);
  for (let d = -280; d <= 280; d += 40) {
    const tick = d % 120 === 0 ? 12 : 6;
    ctx.moveTo(cx + d, cy - tick);
    ctx.lineTo(cx + d, cy + tick);
    ctx.moveTo(cx - tick, cy + d);
    ctx.lineTo(cx + tick, cy + d);
  }
  ctx.stroke();

  // Suspended gamboge resin spheres at varying focal depths
  for (const p of data.ambient) {
    const pos = samplePath(p.path, simTime, data.dtSub);
    const px = cx + pos.x;
    const py = cy + pos.y;
    const r = safeRadius(p.radius, 3);
    const sharp = p.depth > 0.48;
    const g = ctx.createRadialGradient(px - r * 0.25, py - r * 0.25, 0.5, px, py, r * 1.15);
    g.addColorStop(0, sharp ? 'rgba(255,248,214,0.95)' : 'rgba(235,212,162,0.5)');
    g.addColorStop(0.55, sharp ? 'rgba(196,136,42,0.88)' : 'rgba(168,128,68,0.36)');
    g.addColorStop(1, sharp ? 'rgba(72,44,12,0.86)' : 'rgba(98,74,38,0.08)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, TAU);
    ctx.fill();
  }

  // Featured tracked Perrin resin granule mapped cleanly inside the central reticle
  const midX = (data.bounds.minX + data.bounds.maxX) * 0.5;
  const midY = (data.bounds.minY + data.bounds.maxY) * 0.5;
  const span = Math.max(
    8,
    data.bounds.maxX - data.bounds.minX,
    data.bounds.maxY - data.bounds.minY,
  );
  const scale = (fieldR * 1.18) / span;
  const tx = cx + (trackedNow.x - midX) * scale;
  const ty = cy + (trackedNow.y - midY) * scale;

  // Delicate red trailing path inside the eyepiece
  ctx.strokeStyle = 'rgba(166,52,36,0.44)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  const tailSteps = 44;
  for (let i = 0; i <= tailSteps; i += 1) {
    const pt = samplePath(data.tracked, Math.max(0, simTime - (tailSteps - i) * 0.08), data.dtSub);
    const sx = cx + (pt.x - midX) * scale;
    const sy = cy + (pt.y - midY) * scale;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();

  const hr = 11;
  const heroG = ctx.createRadialGradient(tx - 3, ty - 3, 1, tx, ty, hr);
  heroG.addColorStop(0, '#FFF6DA');
  heroG.addColorStop(0.5, '#D47B24');
  heroG.addColorStop(1, '#5A260C');
  ctx.fillStyle = heroG;
  ctx.beginPath();
  ctx.arc(tx, ty, hr, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = 'rgba(166,52,36,0.88)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(tx, ty, 22, 0, TAU);
  ctx.stroke();
  ctx.restore();

  drawWatchGlass(ctx, cx, cy, fieldR - 2, 0.16);

  // Engraved magnification collar text directly on the brass eyepiece flange
  ctx.fillStyle = '#24180A';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('1000× OIL', cx, cy + fieldR + 38);
  ctx.restore();
}

function drawPerrinSheet(
  ctx: CanvasCtx,
  data: BrownianSceneData,
  simTime: number,
  stepInterval: number,
): void {
  const sheet: Rect = { x: 1054, y: 128, w: 780, h: 780 };
  drawPaperSheet(ctx, sheet, { radius: 4, flecks: 80, seed: 29 });

  const pad = 66;
  const gx = sheet.x + pad;
  const gy = sheet.y + 92;
  const gw = sheet.w - pad * 2;
  const gh = sheet.h - 196;
  const cols = 12;
  const rows = 10;

  ctx.save();
  // Engraved teal-slate camera-lucida millimeter grid
  ctx.strokeStyle = 'rgba(54,104,114,0.24)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let c = 0; c <= cols; c += 1) {
    const x = gx + (gw * c) / cols;
    ctx.moveTo(x, gy);
    ctx.lineTo(x, gy + gh);
  }
  for (let r = 0; r <= rows; r += 1) {
    const y = gy + (gh * r) / rows;
    ctx.moveTo(gx, y);
    ctx.lineTo(gx + gw, y);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(42,84,94,0.44)';
  ctx.lineWidth = 1.8;
  ctx.strokeRect(gx, gy, gw, gh);

  // Header notes directly inked on the observation sheet
  ctx.fillStyle = '#1D2329';
  ctx.font = fontSpec('serif', 30, 700);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Perrin Track', gx, sheet.y + 48);

  ctx.fillStyle = '#564C3F';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.textAlign = 'right';
  ctx.fillText('Δt = 30 s', gx + gw, sheet.y + 48);

  // Map full precomputed Brownian track into fixed grid coordinates (zero jitter)
  const midX = (data.bounds.minX + data.bounds.maxX) * 0.5;
  const midY = (data.bounds.minY + data.bounds.maxY) * 0.5;
  const span = Math.max(
    8,
    data.bounds.maxX - data.bounds.minX,
    data.bounds.maxY - data.bounds.minY,
  );
  const pxPerUnit = (Math.min(gw, gh) * 0.84) / span;
  const toSheet = (p: Point): Point => ({
    x: gx + gw * 0.5 + (p.x - midX) * pxPerUnit,
    y: gy + gh * 0.5 + (p.y - midY) * pxPerUnit,
  });

  const interval = Math.max(0.15, stepInterval);
  const fullSteps = Math.max(1, Math.floor(simTime / interval));
  const vertices: Point[] = [];
  for (let s = 0; s <= fullSteps; s += 1) {
    vertices.push(toSheet(samplePath(data.tracked, s * interval, data.dtSub)));
  }
  const livePt = toSheet(samplePath(data.tracked, simTime, data.dtSub));

  // Crisp sepia-black polygonal ink segments connecting equal-interval observations
  ctx.strokeStyle = '#1D2024';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(vertices[0].x, vertices[0].y);
  for (let i = 1; i < vertices.length; i += 1) {
    ctx.lineTo(vertices[i].x, vertices[i].y);
  }
  ctx.stroke();

  // Active in-progress segment in vermilion drafting ink
  const lastV = vertices[vertices.length - 1];
  ctx.strokeStyle = 'rgba(166,52,36,0.85)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(lastV.x, lastV.y);
  ctx.lineTo(livePt.x, livePt.y);
  ctx.stroke();

  // Ink vertex dots at each observation instant
  ctx.fillStyle = '#1D2024';
  for (const v of vertices) {
    ctx.beginPath();
    ctx.arc(v.x, v.y, 4, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = '#A63424';
  ctx.beginPath();
  ctx.arc(livePt.x, livePt.y, 6, 0, TAU);
  ctx.fill();

  // Bottom calibrated ink scale bar and step count
  const barY = gy + gh + 48;
  const barW = (gw / cols) * 3;
  ctx.strokeStyle = '#1D2329';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(gx, barY - 8);
  ctx.lineTo(gx, barY + 8);
  ctx.moveTo(gx, barY);
  ctx.lineTo(gx + barW, barY);
  ctx.moveTo(gx + barW, barY - 8);
  ctx.lineTo(gx + barW, barY + 8);
  ctx.stroke();

  ctx.fillStyle = '#1D2329';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('10 µm', gx + barW + 16, barY + 1);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#A63424';
  ctx.fillText(`n = ${fullSteps}`, gx + gw, barY + 1);

  // Brass corner clip pinning the top-left corner of the sheet to the walnut desk
  roundedRectPath(ctx, sheet.x - 10, sheet.y + 18, 44, 18, 4);
  ctx.fillStyle = brassLinearGradient(ctx, sheet.x - 10, sheet.y + 18, sheet.x + 34, sheet.y + 36);
  ctx.fill();
  ctx.restore();
}

const DEFAULTS: BrownianMicroscopeProps = {
  seed: 1908,
  particleCount: 30,
  diffusion: 2.6,
  stepInterval: 0.45,
  caption: true,
};

export const brownianMicroscope: Plate<BrownianMicroscopeProps> =
  definePlate<BrownianMicroscopeProps>({
    name: 'brownian-microscope',
    title: 'Brownian Motion',
    about:
      'Suspended resin spheres execute deterministic random walks under an eyepiece while a camera-lucida sheet plots Perrin steps.',
    duration: 20,
    theme: 'bench',
    surface: 'walnut',
    defaults: DEFAULTS,
    draw(frame: PlateFrame, props?: Partial<BrownianMicroscopeProps>): void {
      const cfg: BrownianMicroscopeProps = { ...DEFAULTS, ...props };
      const t = Math.max(0, Number.isFinite(frame.t) ? frame.t : 0);
      const key = `${cfg.seed}:${cfg.particleCount}:${cfg.diffusion.toFixed(3)}`;
      const data = sceneCache.get(key, () => buildSceneData(cfg));
      const simTime = data.preSeconds + t;
      const trackedNow = samplePath(data.tracked, simTime, data.dtSub);

      withStage(frame, (ctx) => {
        drawSurface(ctx, 'walnut', STAGE_WIDTH, STAGE_HEIGHT, 67);
        drawMicroscopeOcular(ctx, data, simTime, trackedNow);
        drawPerrinSheet(ctx, data, simTime, cfg.stepInterval);

        if (cfg.caption) {
          drawPlateCaption(ctx, 'Brownian Motion', {
            surface: 'walnut',
            formula: '⟨r²⟩ = 4 D t',
          });
        }
      });
    },
  });
