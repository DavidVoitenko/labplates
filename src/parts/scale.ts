import type { CanvasCtx, Rect } from '../types';
import { TAU, clamp, lerp } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { brassLinearGradient, drawBrassRod } from '../materials/brass';

export interface LinearScaleOptions {
  divisions?: number;
  majorEvery?: number;
  marker01?: number;
  leftLabel?: string;
  rightLabel?: string;
  accent?: string;
  dark?: boolean;
}

export function drawLinearScale(ctx: CanvasCtx, rect: Rect, opts: LinearScaleOptions = {}): void {
  const divisions = Math.max(4, Math.round(opts.divisions ?? 20));
  const majorEvery = Math.max(2, Math.round(opts.majorEvery ?? 5));
  const dark = opts.dark !== false;
  const accent = opts.accent ?? '#D4A15E';

  ctx.save();
  ctx.strokeStyle = dark ? 'rgba(220,214,202,0.45)' : 'rgba(28,34,41,0.45)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(rect.x, rect.y);
  ctx.lineTo(rect.x + rect.w, rect.y);
  ctx.stroke();

  for (let i = 0; i <= divisions; i += 1) {
    const x = lerp(rect.x, rect.x + rect.w, i / divisions);
    const major = i % majorEvery === 0;
    const tickH = major ? Math.min(20, rect.h * 0.52) : Math.min(11, rect.h * 0.3);
    ctx.strokeStyle = dark
      ? major
        ? '#EFEAE0'
        : 'rgba(200,194,184,0.42)'
      : major
        ? '#1C2229'
        : 'rgba(28,34,41,0.38)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, rect.y);
    ctx.lineTo(x, rect.y + tickH);
    ctx.stroke();
  }

  if (opts.marker01 !== undefined) {
    const mx = lerp(rect.x, rect.x + rect.w, clamp(opts.marker01, 0, 1));
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(mx, rect.y - 2);
    ctx.lineTo(mx - 8, rect.y - 14);
    ctx.lineTo(mx + 8, rect.y - 14);
    ctx.closePath();
    ctx.fill();
  }

  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.fillStyle = dark ? '#CFC8BC' : '#4A4236';
  ctx.textBaseline = 'top';
  if (opts.leftLabel) {
    ctx.textAlign = 'left';
    ctx.fillText(opts.leftLabel, rect.x, rect.y + 24);
  }
  if (opts.rightLabel) {
    ctx.textAlign = 'right';
    ctx.fillText(opts.rightLabel, rect.x + rect.w, rect.y + 24);
  }
  ctx.restore();
}

export function drawBalanceScale(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  width: number,
  tiltRad: number,
): void {
  const half = Math.max(80, width * 0.5);
  const tilt = clamp(tiltRad, -0.35, 0.35);
  const lx = cx - Math.cos(tilt) * half;
  const ly = cy - Math.sin(tilt) * half;
  const rx = cx + Math.cos(tilt) * half;
  const ry = cy + Math.sin(tilt) * half;

  ctx.save();
  drawBrassRod(ctx, cx, cy, cx, cy + 150, 9);
  ctx.fillStyle = brassLinearGradient(ctx, cx - 70, cy + 148, cx + 70, cy + 168, true);
  ctx.fillRect(cx - 70, cy + 148, 140, 18);
  drawBrassRod(ctx, lx, ly, rx, ry, 7);

  for (const [px, py] of [
    [lx, ly],
    [rx, ry],
  ] as const) {
    const drop = 88;
    ctx.strokeStyle = 'rgba(235,206,154,0.72)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - 42, py + drop);
    ctx.moveTo(px, py);
    ctx.lineTo(px + 42, py + drop);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, py + drop, 44, 0, Math.PI);
    ctx.fillStyle = brassLinearGradient(ctx, px - 44, py + drop, px + 44, py + drop + 44);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, TAU);
  ctx.fillStyle = '#F5DEB0';
  ctx.fill();
  ctx.restore();
}
