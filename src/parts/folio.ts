import type { CanvasCtx, Rect } from '../types';
import { roundedRectPath } from '../core/math';
import { MIN_LABEL_FONT_PX, fitText, fontSpec } from '../core/text';
import { drawPaperSheet } from '../materials/paper';
import { drawInkRule, drawInkStamp } from '../materials/ink';

export interface ArchivalFolioOptions {
  tag?: string;
  title?: string;
  lines?: readonly string[];
  highlightIndex?: number;
  ruled?: boolean;
  doublePage?: boolean;
  stampText?: string;
}

export function drawArchivalFolio(
  ctx: CanvasCtx,
  rect: Rect,
  opts: ArchivalFolioOptions = {},
): void {
  drawPaperSheet(ctx, rect, { doublePage: opts.doublePage });

  ctx.save();
  const padX = 48;
  if (opts.ruled !== false) {
    for (let ry = rect.y + 88; ry < rect.y + rect.h - 36; ry += 46) {
      drawInkRule(ctx, rect.x + 32, ry, rect.x + rect.w - 32, ry, {
        color: 'rgba(54,74,98,0.12)',
        width: 1,
      });
    }
  }

  let curY = rect.y + 42;
  if (opts.tag) {
    ctx.fillStyle = '#8B3A24';
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(opts.tag.toUpperCase(), rect.x + padX, curY);
    curY += 40;
  }

  if (opts.title) {
    const sz = fitText(ctx, opts.title, rect.w - padX * 2, 38, MIN_LABEL_FONT_PX, 'serif', 700);
    ctx.font = fontSpec('serif', sz, 700);
    ctx.fillStyle = '#1C2229';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(opts.title, rect.x + padX, curY);
    curY += sz + 24;
  }

  const lines = opts.lines ?? [];
  const maxW = rect.w - padX * 2;
  for (let i = 0; i < lines.length; i += 1) {
    if (curY > rect.y + rect.h - 72) break;
    const text = lines[i];
    const sz = fitText(ctx, text, maxW, 28, MIN_LABEL_FONT_PX, 'serif', 500);
    ctx.font = fontSpec('serif', sz, 500);
    if (i === opts.highlightIndex) {
      const tw = Math.min(maxW, ctx.measureText(text).width + 16);
      ctx.fillStyle = 'rgba(201,155,83,0.28)';
      roundedRectPath(ctx, rect.x + padX - 8, curY - 4, tw, sz + 10, 4);
      ctx.fill();
    }
    ctx.fillStyle = '#1C2229';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(text, rect.x + padX, curY);
    curY += sz + 20;
  }

  if (opts.stampText) {
    drawInkStamp(ctx, rect.x + rect.w - 170, rect.y + rect.h - 78, opts.stampText);
  }
  ctx.restore();
}
