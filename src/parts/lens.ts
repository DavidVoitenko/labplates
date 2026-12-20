import type { CanvasCtx } from '../types';
import { TAU, safeRadius } from '../core/math';
import { brassLinearGradient } from '../materials/brass';
import { drawWatchGlass } from '../materials/glass';

export interface OpticalLensOptions {
  kind?: 'convex' | 'concave';
  tint?: string;
}

export function drawOpticalLens(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  height: number,
  thickness: number,
  opts: OpticalLensOptions = {},
): void {
  const halfH = Math.max(24, height * 0.5);
  const bulge = Math.max(10, thickness * 0.5);
  const kind = opts.kind ?? 'convex';

  ctx.save();
  ctx.beginPath();
  if (kind === 'convex') {
    ctx.moveTo(cx, cy - halfH);
    ctx.quadraticCurveTo(cx + bulge, cy, cx, cy + halfH);
    ctx.quadraticCurveTo(cx - bulge, cy, cx, cy - halfH);
  } else {
    const rim = bulge * 0.72;
    ctx.moveTo(cx - rim, cy - halfH);
    ctx.lineTo(cx + rim, cy - halfH);
    ctx.quadraticCurveTo(cx + rim * 0.25, cy, cx + rim, cy + halfH);
    ctx.lineTo(cx - rim, cy + halfH);
    ctx.quadraticCurveTo(cx - rim * 0.25, cy, cx - rim, cy - halfH);
  }
  ctx.closePath();

  const fill = ctx.createLinearGradient(cx - bulge, cy - halfH, cx + bulge, cy + halfH);
  fill.addColorStop(0, opts.tint ?? 'rgba(210,232,238,0.34)');
  fill.addColorStop(0.5, 'rgba(180,210,222,0.12)');
  fill.addColorStop(1, 'rgba(220,238,244,0.36)');
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(218,236,242,0.78)';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();
}

export function drawLoupe(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  radius: number,
  handleAngle = Math.PI * 0.25,
): void {
  const r = safeRadius(radius, 28);
  ctx.save();
  ctx.translate(cx, cy);

  // Turned wooden handle
  const hx0 = Math.cos(handleAngle) * (r + 4);
  const hy0 = Math.sin(handleAngle) * (r + 4);
  const hx1 = Math.cos(handleAngle) * (r * 2.15);
  const hy1 = Math.sin(handleAngle) * (r * 2.15);
  ctx.strokeStyle = '#5C3A21';
  ctx.lineWidth = Math.max(10, r * 0.22);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hx0, hy0);
  ctx.lineTo(hx1, hy1);
  ctx.stroke();

  // Glass optic + brass ring
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = 'rgba(232,242,246,0.16)';
  ctx.fill();
  drawWatchGlass(ctx, 0, 0, r - 2, 0.24);

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.strokeStyle = brassLinearGradient(ctx, -r, -r, r, r);
  ctx.lineWidth = Math.max(5, r * 0.12);
  ctx.stroke();
  ctx.restore();
}
