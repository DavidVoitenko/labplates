import type { CanvasCtx, Rect } from '../types';
import { TAU, roundedRectPath } from '../core/math';
import { hash1 } from '../core/rng';

export interface AnodizedPanelOptions {
  radius?: number;
  topColor?: string;
  bottomColor?: string;
  borderColor?: string;
  grainLines?: number;
  tappedHoles?: boolean;
  seed?: number;
}

export function drawAnodizedPanel(
  ctx: CanvasCtx,
  rect: Rect,
  opts: AnodizedPanelOptions = {},
): void {
  const rad = opts.radius ?? 10;
  const seed = opts.seed ?? 1;

  ctx.save();
  // Cast panel shadow onto workbench
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  roundedRectPath(ctx, rect.x + 6, rect.y + 10, rect.w, rect.h, rad);
  ctx.fill();

  // Machined anodized body
  const grad = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
  grad.addColorStop(0, opts.topColor ?? '#232830');
  grad.addColorStop(0.5, '#1A1E25');
  grad.addColorStop(1, opts.bottomColor ?? '#12151A');
  roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, rad);
  ctx.fillStyle = grad;
  ctx.fill();

  // Brushed directional grain inside clipped face
  ctx.save();
  roundedRectPath(ctx, rect.x + 2, rect.y + 2, rect.w - 4, rect.h - 4, Math.max(0, rad - 1));
  ctx.clip();
  const count = opts.grainLines ?? Math.min(180, Math.round((rect.w * rect.h) / 5200));
  ctx.lineWidth = 1;
  for (let i = 0; i < count; i += 1) {
    const k = seed * 997 + i * 3;
    const gx = rect.x + hash1(k + 1) * rect.w;
    const gy = rect.y + hash1(k + 2) * rect.h;
    const len = 48 + hash1(k + 3) * 160;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.12)';
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + len, gy);
    ctx.stroke();
  }

  if (opts.tappedHoles) {
    for (let hx = rect.x + 56; hx <= rect.x + rect.w - 56; hx += 72) {
      for (const hy of [rect.y + 20, rect.y + rect.h - 20]) {
        ctx.beginPath();
        ctx.arc(hx, hy, 2.2, 0, TAU);
        ctx.fillStyle = 'rgba(4,6,9,0.8)';
        ctx.fill();
      }
    }
  }
  ctx.restore();

  // Top edge bevel catchlight + outer perimeter chamfer
  roundedRectPath(ctx, rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, Math.max(0, rad - 1));
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, rad);
  ctx.strokeStyle = opts.borderColor ?? 'rgba(180,190,202,0.28)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();
}
