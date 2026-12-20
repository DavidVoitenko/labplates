import type { CanvasCtx } from '../types';
import { roundedRectPath } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';

export interface DrumCounterOptions {
  cellW?: number;
  cellH?: number;
  gap?: number;
  accent?: string;
  suffix?: string;
}

export function drawDrumCounter(
  ctx: CanvasCtx,
  x: number,
  y: number,
  text: string,
  opts: DrumCounterOptions = {},
): { w: number; h: number } {
  const chars = [...text];
  const cellW = Math.max(36, opts.cellW ?? 44);
  const cellH = Math.max(48, opts.cellH ?? 58);
  const gap = opts.gap ?? 6;
  const pad = 12;
  const suffixW = opts.suffix ? 36 : 0;
  const totalW = chars.length * cellW + Math.max(0, chars.length - 1) * gap + pad * 2 + suffixW;
  const totalH = cellH + pad * 2;

  ctx.save();
  roundedRectPath(ctx, x, y, totalW, totalH, 8);
  ctx.fillStyle = '#0D0F12';
  ctx.fill();
  ctx.strokeStyle = 'rgba(201,155,83,0.44)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  const fontSize = Math.max(MIN_LABEL_FONT_PX, Math.round(cellH * 0.56));
  ctx.font = fontSpec('mono', fontSize, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < chars.length; i += 1) {
    const cx = x + pad + i * (cellW + gap);
    const cy = y + pad;
    const drum = ctx.createLinearGradient(0, cy, 0, cy + cellH);
    drum.addColorStop(0, '#050608');
    drum.addColorStop(0.24, '#1B1F26');
    drum.addColorStop(0.5, '#242933');
    drum.addColorStop(0.76, '#171B21');
    drum.addColorStop(1, '#050608');

    roundedRectPath(ctx, cx, cy, cellW, cellH, 4);
    ctx.fillStyle = drum;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = opts.accent ?? '#EFEAE0';
    ctx.fillText(chars[i], cx + cellW * 0.5, cy + cellH * 0.52);
  }

  if (opts.suffix) {
    ctx.fillStyle = '#A39D91';
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
    ctx.textAlign = 'left';
    ctx.fillText(opts.suffix, x + totalW - suffixW + 4, y + totalH * 0.52);
  }
  ctx.restore();

  return { w: totalW, h: totalH };
}
