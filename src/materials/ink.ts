import type { CanvasCtx } from '../types';
import { roundedRectPath } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';

export interface InkRuleOptions {
  color?: string;
  width?: number;
  dash?: number[];
}

export function drawInkRule(
  ctx: CanvasCtx,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: InkRuleOptions = {},
): void {
  ctx.save();
  ctx.strokeStyle = opts.color ?? 'rgba(28,34,41,0.38)';
  ctx.lineWidth = opts.width ?? 1.4;
  ctx.lineCap = 'round';
  if (opts.dash && opts.dash.length > 0) {
    ctx.setLineDash([...opts.dash]);
  }
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.restore();
}

export interface InkStampOptions {
  rotation?: number;
  color?: string;
  fontSize?: number;
}

export function drawInkStamp(
  ctx: CanvasCtx,
  x: number,
  y: number,
  text: string,
  opts: InkStampOptions = {},
): void {
  const fontSize = Math.max(MIN_LABEL_FONT_PX, Math.round(opts.fontSize ?? 26));
  const color = opts.color ?? 'rgba(158,52,36,0.82)';

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(opts.rotation ?? -0.12);
  ctx.font = fontSpec('mono', fontSize, 700);
  const w = Math.max(180, Math.ceil(ctx.measureText(text).width + 44));
  const h = fontSize + 30;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  roundedRectPath(ctx, -w * 0.5, -h * 0.5, w, h, 4);
  ctx.stroke();
  ctx.lineWidth = 1.2;
  roundedRectPath(ctx, -w * 0.5 + 5, -h * 0.5 + 5, w - 10, h - 10, 2);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 1);
  ctx.restore();
}
