import { FONTS, type CanvasCtx, type FontFamily } from '../types';

export const MIN_LABEL_FONT_PX = 26;

export function fontSpec(family: FontFamily, size: number, weight: number | string = 500): string {
  const px = Number.isFinite(size) ? Math.max(1, Math.round(size)) : MIN_LABEL_FONT_PX;
  return `${weight} ${px}px ${FONTS[family]}`;
}

export function fitText(
  ctx: CanvasCtx,
  text: string,
  maxWidth: number,
  baseSize: number,
  minSize = MIN_LABEL_FONT_PX,
  family: FontFamily = 'sans',
  weight: number | string = 600,
): number {
  const hi = Math.max(minSize, Math.round(baseSize));
  const lo = Math.max(1, Math.round(minSize));
  const limit = Math.max(1, maxWidth);
  for (let size = hi; size >= lo; size -= 1) {
    ctx.font = fontSpec(family, size, weight);
    if (ctx.measureText(text).width <= limit) return size;
  }
  ctx.font = fontSpec(family, lo, weight);
  return lo;
}

export function wrapText(
  ctx: CanvasCtx,
  text: string,
  maxWidth: number,
  maxLines?: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const limit = Math.max(1, maxWidth);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= limit) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (maxLines && lines.length >= maxLines) return lines;
    }
  }
  if (current && (!maxLines || lines.length < maxLines)) {
    lines.push(current);
  }
  return lines;
}

export function measureLabelBox(
  ctx: CanvasCtx,
  text: string,
  fontSize: number,
  padX = 18,
  padY = 10,
  family: FontFamily = 'sans',
  weight: number | string = 600,
): { w: number; h: number } {
  const sz = Math.max(MIN_LABEL_FONT_PX, Math.round(fontSize));
  ctx.font = fontSpec(family, sz, weight);
  const tw = ctx.measureText(text).width;
  return { w: Math.ceil(tw + padX * 2), h: Math.ceil(sz + padY * 2) };
}
