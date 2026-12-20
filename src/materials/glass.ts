import type { CanvasCtx, Rect } from '../types';
import { TAU, roundedRectPath, safeRadius } from '../core/math';
import { rgba, type Rgb } from '../core/color';

export function drawWatchGlass(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  radius: number,
  glareOpacity = 0.16,
): void {
  const r = safeRadius(radius, 4);
  ctx.save();
  ctx.translate(cx, cy);

  // Subtle curved specular sweep across upper-left quadrant
  const sweep = ctx.createLinearGradient(-r * 0.72, -r * 0.82, r * 0.42, r * 0.42);
  sweep.addColorStop(0, `rgba(255,255,255,${glareOpacity.toFixed(3)})`);
  sweep.addColorStop(0.42, `rgba(255,255,255,${(glareOpacity * 0.18).toFixed(3)})`);
  sweep.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = sweep;
  ctx.fill();

  // Thin crescent rim highlight
  ctx.beginPath();
  ctx.arc(0, 0, safeRadius(r - 3, 1), -Math.PI * 0.82, -Math.PI * 0.24);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = Math.max(1.2, r * 0.022);
  ctx.stroke();
  ctx.restore();
}

export function drawGlassPane(
  ctx: CanvasCtx,
  rect: Rect,
  radius = 12,
  tintRgb: Rgb = [220, 238, 228],
): void {
  ctx.save();
  roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, radius);
  const sheen = ctx.createLinearGradient(
    rect.x,
    rect.y,
    rect.x + rect.w * 0.65,
    rect.y + rect.h * 0.75,
  );
  sheen.addColorStop(0, rgba(tintRgb, 0.09));
  sheen.addColorStop(0.38, rgba(tintRgb, 0.02));
  sheen.addColorStop(1, rgba(tintRgb, 0));
  ctx.fillStyle = sheen;
  ctx.fill();

  // Inner bezel shadow
  roundedRectPath(ctx, rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, Math.max(0, radius - 1));
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();
}
