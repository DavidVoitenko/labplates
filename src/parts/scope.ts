import type { CanvasCtx, Point, Rect } from '../types';
import { TAU, clamp, roundedRectPath } from '../core/math';
import { rgba, type Rgb } from '../core/color';
import { drawGlassPane } from '../materials/glass';

export interface ScopeScreenOptions {
  cols?: number;
  rows?: number;
  phosphorRgb?: Rgb;
  radius?: number;
}

export function drawOscilloscopeScreen(
  ctx: CanvasCtx,
  rect: Rect,
  opts: ScopeScreenOptions = {},
): Rect {
  const rad = opts.radius ?? 22;
  const rgb = opts.phosphorRgb ?? ([107, 227, 155] as const);
  const cols = Math.max(4, opts.cols ?? 10);
  const rows = Math.max(4, opts.rows ?? 8);

  ctx.save();
  // Recessed matte bezel surround
  roundedRectPath(ctx, rect.x - 10, rect.y - 10, rect.w + 20, rect.h + 20, rad + 8);
  ctx.fillStyle = '#0D1013';
  ctx.fill();
  ctx.strokeStyle = 'rgba(210,218,224,0.20)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Dark CRT phosphor glass interior
  const bg = ctx.createRadialGradient(
    rect.x + rect.w * 0.5,
    rect.y + rect.h * 0.5,
    20,
    rect.x + rect.w * 0.5,
    rect.y + rect.h * 0.5,
    Math.max(rect.w, rect.h) * 0.68,
  );
  bg.addColorStop(0, '#0D1B16');
  bg.addColorStop(0.7, '#07110E');
  bg.addColorStop(1, '#040907');
  roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, rad);
  ctx.fillStyle = bg;
  ctx.fill();

  // Clipped engraved graticule + center axis subdivisions
  ctx.save();
  roundedRectPath(ctx, rect.x + 2, rect.y + 2, rect.w - 4, rect.h - 4, Math.max(2, rad - 2));
  ctx.clip();

  ctx.strokeStyle = rgba(rgb, 0.14);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 1; c < cols; c += 1) {
    const gx = rect.x + (rect.w * c) / cols;
    ctx.moveTo(gx, rect.y);
    ctx.lineTo(gx, rect.y + rect.h);
  }
  for (let r = 1; r < rows; r += 1) {
    const gy = rect.y + (rect.h * r) / rows;
    ctx.moveTo(rect.x, gy);
    ctx.lineTo(rect.x + rect.w, gy);
  }
  ctx.stroke();

  // Central crosshairs with 0.2-division tick marks
  const midX = rect.x + rect.w * 0.5;
  const midY = rect.y + rect.h * 0.5;
  ctx.strokeStyle = rgba(rgb, 0.28);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(rect.x, midY);
  ctx.lineTo(rect.x + rect.w, midY);
  ctx.moveTo(midX, rect.y);
  ctx.lineTo(midX, rect.y + rect.h);

  const subX = rect.w / (cols * 5);
  for (let sx = rect.x + subX; sx < rect.x + rect.w; sx += subX) {
    ctx.moveTo(sx, midY - 5);
    ctx.lineTo(sx, midY + 5);
  }
  const subY = rect.h / (rows * 5);
  for (let sy = rect.y + subY; sy < rect.y + rect.h; sy += subY) {
    ctx.moveTo(midX - 5, sy);
    ctx.lineTo(midX + 5, sy);
  }
  ctx.stroke();
  ctx.restore();

  drawGlassPane(ctx, rect, rad, rgb);
  ctx.restore();

  return { x: rect.x + 18, y: rect.y + 18, w: rect.w - 36, h: rect.h - 36 };
}

export interface PhosphorTraceOptions {
  phosphorRgb?: Rgb;
  lineWidth?: number;
  bands?: number;
  headRadius?: number;
}

/** Draws a time-ordered point trail from oldest (index 0) to freshest beam head (last). */
export function drawPhosphorTrace(
  ctx: CanvasCtx,
  points: readonly Point[],
  opts: PhosphorTraceOptions = {},
): void {
  if (points.length < 2) return;
  const rgb = opts.phosphorRgb ?? ([107, 227, 155] as const);
  const width = opts.lineWidth ?? 3.2;
  const bands = Math.max(4, Math.min(24, opts.bands ?? 12));
  const segCount = points.length - 1;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let b = 0; b < bands; b += 1) {
    const i0 = Math.floor((b / bands) * segCount);
    const i1 = Math.max(i0 + 1, Math.floor(((b + 1) / bands) * segCount));
    const age = (b + 1) / bands; // 0 = oldest, 1 = beam head
    const alpha = clamp(0.06 + 0.92 * age * age, 0, 1);

    ctx.beginPath();
    ctx.moveTo(points[i0].x, points[i0].y);
    for (let i = i0 + 1; i <= i1; i += 1) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.strokeStyle = rgba(rgb, alpha * 0.24);
    ctx.lineWidth = width * (1.8 + age * 1.4);
    ctx.stroke();

    ctx.strokeStyle = rgba(rgb, alpha);
    ctx.lineWidth = width * (0.65 + age * 0.45);
    ctx.stroke();
  }

  // Luminous electron beam spot at the newest sample
  const tip = points[points.length - 1];
  const hr = Math.max(3, opts.headRadius ?? 9);
  const spot = ctx.createRadialGradient(tip.x, tip.y, 0.5, tip.x, tip.y, hr * 2.2);
  spot.addColorStop(0, '#F5FFF9');
  spot.addColorStop(0.35, rgba(rgb, 0.85));
  spot.addColorStop(1, rgba(rgb, 0));
  ctx.fillStyle = spot;
  ctx.beginPath();
  ctx.arc(tip.x, tip.y, hr * 2.2, 0, TAU);
  ctx.fill();
  ctx.restore();
}
