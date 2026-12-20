import type { CanvasCtx } from '../types';
import { safeRadius } from '../core/math';

export function brassLinearGradient(
  ctx: CanvasCtx,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  burnished = false,
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  if (burnished) {
    g.addColorStop(0, '#E3C088');
    g.addColorStop(0.32, '#9A7036');
    g.addColorStop(0.68, '#533A19');
    g.addColorStop(1, '#B88B4A');
  } else {
    g.addColorStop(0, '#F5DEB3');
    g.addColorStop(0.26, '#CA9A51');
    g.addColorStop(0.62, '#734E1E');
    g.addColorStop(0.86, '#B88943');
    g.addColorStop(1, '#E6C386');
  }
  return g;
}

export function brassRadialGradient(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  radius: number,
  offsetFactor = -0.32,
): CanvasGradient {
  const r = safeRadius(radius, 1);
  const g = ctx.createRadialGradient(
    cx + r * offsetFactor,
    cy + r * offsetFactor,
    safeRadius(r * 0.08, 0.5),
    cx,
    cy,
    r,
  );
  g.addColorStop(0, '#FFF4D6');
  g.addColorStop(0.24, '#DFB46B');
  g.addColorStop(0.64, '#94682B');
  g.addColorStop(0.92, '#4A3112');
  g.addColorStop(1, '#7B5726');
  return g;
}

export function drawBrassRod(
  ctx: CanvasCtx,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  const ang = Math.atan2(dy, dx);
  const h = Math.max(2, thickness);

  ctx.save();
  ctx.translate(x0, y0);
  ctx.rotate(ang);
  const g = ctx.createLinearGradient(0, -h * 0.5, 0, h * 0.5);
  g.addColorStop(0, '#6B491D');
  g.addColorStop(0.24, '#F5DEB0');
  g.addColorStop(0.54, '#BA8B44');
  g.addColorStop(0.88, '#462E11');
  g.addColorStop(1, '#855E2A');
  ctx.fillStyle = g;
  ctx.fillRect(0, -h * 0.5, len, h);
  ctx.restore();
}
