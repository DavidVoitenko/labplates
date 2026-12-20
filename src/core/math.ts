import type { CanvasCtx } from '../types';

export const TAU = Math.PI * 2;

export function clamp(x: number, min: number, max: number): number {
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

export function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

export function invLerp(a: number, b: number, x: number): number {
  const span = b - a;
  if (Math.abs(span) < 1e-9) return 0;
  return clamp((x - a) / span, 0, 1);
}

export function smoothstep(u: number): number {
  const c = clamp(u, 0, 1);
  return c * c * (3 - 2 * c);
}

export function progress(t: number, start: number, end: number): number {
  return clamp((t - start) / Math.max(1e-4, end - start), 0, 1);
}

export function fract(x: number): number {
  return x - Math.floor(x);
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function spring(u: number, stiffness = 11.5, damping = 4.8): number {
  const x = clamp(u, 0, 1);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const val =
    1 -
    Math.exp(-damping * x) *
      (Math.cos(stiffness * x) + (damping / stiffness) * Math.sin(stiffness * x));
  return clamp(val, -0.08, 1.18);
}

export function safeRadius(r: number, min = 0.5): number {
  return Number.isFinite(r) ? Math.max(min, r) : min;
}

export function roundedRectPath(
  ctx: CanvasCtx,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = 0,
): void {
  const rw = Math.max(0, w);
  const rh = Math.max(0, h);
  const r = Math.max(0, Math.min(radius, Math.min(rw, rh) * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + rw, y, x + rw, y + rh, r);
  ctx.arcTo(x + rw, y + rh, x, y + rh, r);
  ctx.arcTo(x, y + rh, x, y, r);
  ctx.arcTo(x, y, x + rw, y, r);
  ctx.closePath();
}
