import type { CanvasCtx, Obstacle, PlateTheme, Rect } from '../types';
import { PALETTES } from '../core/color';
import { placeLabels, type LabelInput, type PlacedLabel } from '../core/layout';
import { TAU, roundedRectPath } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec, measureLabelBox } from '../core/text';

export interface CalloutSpec {
  id?: string;
  text: string;
  x: number;
  y: number;
  ax?: number;
  ay?: number;
  accent?: string;
}

export interface CalloutOptions {
  theme: PlateTheme;
  fontSize?: number;
  accent?: string;
  gap?: number;
}

export function drawCalloutLabels(
  ctx: CanvasCtx,
  specs: readonly CalloutSpec[],
  bounds: Rect,
  obstacles: readonly Obstacle[] = [],
  opts: CalloutOptions,
): PlacedLabel[] {
  const pal = PALETTES[opts.theme];
  const fontSize = Math.max(MIN_LABEL_FONT_PX, Math.round(opts.fontSize ?? MIN_LABEL_FONT_PX));
  const defaultAccent = opts.accent ?? pal.accent;

  const inputs: LabelInput[] = specs.map((spec, idx) => {
    const size = measureLabelBox(ctx, spec.text, fontSize, 16, 8, 'mono', 600);
    return {
      id: spec.id ?? `callout_${idx}`,
      text: spec.text,
      x: spec.x,
      y: spec.y,
      ax: spec.ax,
      ay: spec.ay,
      w: size.w,
      h: size.h,
      align: 'center',
      accent: spec.accent ?? defaultAccent,
    };
  });

  const placed = placeLabels(inputs, bounds, obstacles, opts.gap ?? 12);

  ctx.save();
  for (const pl of placed) {
    const acc = pl.accent ?? defaultAccent;
    const dist = Math.hypot(pl.ax - pl.x, pl.ay - pl.y);
    if (dist > 6) {
      ctx.strokeStyle = acc;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(pl.ax, pl.ay);
      ctx.lineTo(pl.x, pl.y);
      ctx.stroke();

      ctx.fillStyle = acc;
      ctx.beginPath();
      ctx.arc(pl.ax, pl.ay, 4.5, 0, TAU);
      ctx.fill();
    }

    roundedRectPath(ctx, pl.box.x, pl.box.y, pl.box.w, pl.box.h, 5);
    ctx.fillStyle = opts.theme === 'bench' ? '#15191E' : '#F6EFE0';
    ctx.fill();
    ctx.strokeStyle = acc;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = pal.ink;
    ctx.font = fontSpec('mono', fontSize, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pl.text, pl.x, pl.y + 1);
  }
  ctx.restore();

  return placed;
}
