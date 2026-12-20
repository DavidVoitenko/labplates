import type { CanvasCtx, Rect } from '../types';
import { roundedRectPath } from '../core/math';
import { hash1 } from '../core/rng';

export interface PaperSheetOptions {
  radius?: number;
  doublePage?: boolean;
  flecks?: number;
  seed?: number;
}

export function drawPaperSheet(ctx: CanvasCtx, rect: Rect, opts: PaperSheetOptions = {}): void {
  const rad = opts.radius ?? 4;
  const seed = opts.seed ?? 17;

  ctx.save();
  // Table drop shadow
  ctx.fillStyle = 'rgba(28,20,12,0.34)';
  roundedRectPath(ctx, rect.x + 8, rect.y + 12, rect.w, rect.h, rad);
  ctx.fill();

  // Warm archival cotton rag gradient
  const pg = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h);
  pg.addColorStop(0, '#F8F2E4');
  pg.addColorStop(0.55, '#F2E8D5');
  pg.addColorStop(1, '#E5D6BC');
  roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, rad);
  ctx.fillStyle = pg;
  ctx.fill();

  // Subtle laid-paper hatch and rag pulp flecks
  ctx.save();
  roundedRectPath(ctx, rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, Math.max(0, rad - 1));
  ctx.clip();
  ctx.strokeStyle = 'rgba(116,92,62,0.045)';
  ctx.lineWidth = 1;
  for (let d = -rect.h; d < rect.w + rect.h; d += 22) {
    ctx.beginPath();
    ctx.moveTo(rect.x + d, rect.y);
    ctx.lineTo(rect.x + d + rect.h * 0.35, rect.y + rect.h);
    ctx.stroke();
  }

  const flecks = opts.flecks ?? 90;
  ctx.fillStyle = 'rgba(92,70,46,0.085)';
  for (let i = 0; i < flecks; i += 1) {
    const k = seed * 313 + i * 2;
    const fx = rect.x + 16 + hash1(k + 1) * Math.max(1, rect.w - 32);
    const fy = rect.y + 16 + hash1(k + 2) * Math.max(1, rect.h - 32);
    ctx.fillRect(fx, fy, 2, 2);
  }

  if (opts.doublePage) {
    const mid = rect.x + rect.w * 0.5;
    const crease = ctx.createLinearGradient(mid - 28, 0, mid + 28, 0);
    crease.addColorStop(0, 'rgba(60,42,22,0)');
    crease.addColorStop(0.5, 'rgba(60,42,22,0.20)');
    crease.addColorStop(1, 'rgba(60,42,22,0)');
    ctx.fillStyle = crease;
    ctx.fillRect(mid - 28, rect.y, 56, rect.h);
  }
  ctx.restore();

  roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, rad);
  ctx.strokeStyle = 'rgba(96,74,48,0.42)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();
}
