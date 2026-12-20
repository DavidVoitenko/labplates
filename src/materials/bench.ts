import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  type CanvasCtx,
  type PlateTheme,
  type SurfaceKind,
} from '../types';
import { PALETTES, hexAlpha, type PlatePalette } from '../core/color';
import { MIN_LABEL_FONT_PX, fitText, fontSpec } from '../core/text';
import { drawInkRule } from './ink';
import { isLightSurface } from './surface';

export interface BenchSurfaceOptions {
  theme: PlateTheme;
  gridStep?: number;
  accentHex?: string;
}

export function drawBenchSurface(ctx: CanvasCtx, opts: BenchSurfaceOptions): PlatePalette {
  const pal = PALETTES[opts.theme];
  const accent = opts.accentHex ?? pal.accent;

  ctx.save();
  const bg = ctx.createRadialGradient(
    STAGE_WIDTH * 0.24,
    STAGE_HEIGHT * 0.18,
    60,
    STAGE_WIDTH * 0.5,
    STAGE_HEIGHT * 0.5,
    STAGE_WIDTH * 0.78,
  );
  bg.addColorStop(0, pal.bgAlt);
  bg.addColorStop(1, pal.bg);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

  if (opts.theme === 'bench') {
    const lamp = ctx.createRadialGradient(
      STAGE_WIDTH * 0.3,
      STAGE_HEIGHT * 0.25,
      40,
      STAGE_WIDTH * 0.4,
      STAGE_HEIGHT * 0.35,
      780,
    );
    lamp.addColorStop(0, hexAlpha(accent, 0.05));
    lamp.addColorStop(1, hexAlpha(accent, 0));
    ctx.fillStyle = lamp;
    ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
  }
  ctx.restore();
  return pal;
}

export interface PlateHeaderOptions {
  theme: PlateTheme;
  plateCode?: string;
  rightTag?: string;
  accentHex?: string;
}

export function drawPlateHeader(ctx: CanvasCtx, title: string, opts: PlateHeaderOptions): void {
  const pal = PALETTES[opts.theme];
  const x = 72;
  const rightX = STAGE_WIDTH - 72;
  const baseline = 94;

  ctx.save();
  const titleSize = fitText(ctx, title, 1080, 42, 30, 'serif', 600);
  ctx.font = fontSpec('serif', titleSize, 600);
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, x, baseline);

  if (opts.rightTag) {
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
    ctx.fillStyle = pal.muted;
    ctx.textAlign = 'right';
    ctx.fillText(opts.rightTag, rightX, baseline - 2);
  }

  drawInkRule(ctx, x, 118, rightX, 118, {
    color: opts.theme === 'bench' ? 'rgba(212,161,94,0.30)' : 'rgba(92,70,46,0.34)',
    width: 1.4,
  });
  ctx.restore();
}

export interface PlateCaptionOptions {
  surface: SurfaceKind;
  formula?: string;
}

export function drawPlateCaption(ctx: CanvasCtx, title: string, opts: PlateCaptionOptions): void {
  const light = isLightSurface(opts.surface);
  const titleColor = light ? 'rgba(26,30,34,0.80)' : 'rgba(240,234,222,0.82)';
  const formulaColor = light ? 'rgba(62,58,50,0.74)' : 'rgba(220,208,184,0.74)';
  const leftX = 56;
  const rightX = STAGE_WIDTH - 56;
  const baseline = STAGE_HEIGHT - 34;

  ctx.save();
  const titleSize = fitText(ctx, title, 920, 30, MIN_LABEL_FONT_PX, 'serif', 500);
  ctx.font = fontSpec('serif', titleSize, 500);
  ctx.fillStyle = titleColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, leftX, baseline);

  if (opts.formula) {
    const formulaSize = fitText(
      ctx,
      opts.formula,
      780,
      MIN_LABEL_FONT_PX,
      MIN_LABEL_FONT_PX,
      'mono',
      500,
    );
    ctx.font = fontSpec('mono', formulaSize, 500);
    ctx.fillStyle = formulaColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(opts.formula, rightX, baseline);
  }
  ctx.restore();
}
