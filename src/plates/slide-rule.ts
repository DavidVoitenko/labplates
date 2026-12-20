import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
} from '../types';
import { clamp, lerp, roundedRectPath, smoothstep } from '../core/math';
import { createLayerCache, createOffscreen } from '../core/cache';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface SlideRuleProps {
  factorA: number;
  factorB: number;
  caption: boolean;
}

export interface SlideRuleReading {
  a: number;
  b: number;
  product: number;
  usesRightIndex: boolean;
  dReadout: number;
  slideFrac: number;
  cursorFrac: number;
}

// Sized and offset left so the stock and fully extended sliding tongue both stay cleanly inside 1920x1080
const RULE_CX = 724;
const RULE_CY = 588;
const RULE_LEN = 1100;
const SCALE_LEN = 880;
const SCALE_LEFT = -SCALE_LEN * 0.5 + 18;
const STOCK_H = 348;
const TONGUE_H = 136;
const RAIL_H = (STOCK_H - TONGUE_H) * 0.5;

const ruleLayerCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

/** Exact base-10 logarithmic position fraction in [0, 1] for value in [1, 10^decades]. */
export function logScaleFraction(value: number, decades = 1): number {
  const v = Math.max(1e-6, Number.isFinite(value) ? value : 1);
  return Math.log10(v) / Math.max(1, decades);
}

/** Computes exact C/D scale alignment and cursor hairline position for a * b. */
export function slideRuleReading(factorA: number, factorB: number): SlideRuleReading {
  const a = clamp(Number.isFinite(factorA) ? factorA : 2.4, 1, 10);
  const b = clamp(Number.isFinite(factorB) ? factorB : 3.5, 1, 10);
  const product = a * b;
  const usesRightIndex = product > 10;
  const dReadout = usesRightIndex ? product / 10 : product;
  const slideFrac = usesRightIndex ? Math.log10(a) - 1 : Math.log10(a);
  const cursorFrac = slideFrac + Math.log10(b);
  return { a, b, product, usesRightIndex, dReadout, slideFrac, cursorFrac };
}

/** Smooth choreographed sequence of multiplications across the 24s plate duration. */
export function slideRuleDemoAt(t: number, cfg: SlideRuleProps): SlideRuleReading {
  const time = (((Number.isFinite(t) ? t : 0) % 24) + 24) % 24;
  const a0 = clamp(cfg.factorA, 1.1, 4.5);
  const b0 = clamp(cfg.factorB, 1.1, Math.min(9.6, 9.6 / a0));

  let a = a0;
  let b = b0;
  if (time < 6) {
    const u = smoothstep(time / 5.4);
    b = lerp(clamp(b0 * 0.72, 1.2, 3.2), b0, u);
  } else if (time < 12) {
    b = lerp(b0, 2.5, smoothstep((time - 6) / 3.0));
    a = lerp(a0, Math.PI, smoothstep((time - 8.6) / 3.0));
  } else if (time < 18) {
    a = lerp(Math.PI, 1.8, smoothstep((time - 12) / 3.0));
    b = lerp(2.5, 4.5, smoothstep((time - 14.6) / 3.0));
  } else {
    b = lerp(4.5, 3.2, smoothstep((time - 18) / 3.0));
    a = lerp(1.8, 2.5, smoothstep((time - 20.6) / 3.0));
  }
  return slideRuleReading(a, b);
}

function drawLogTicks(
  ctx: CanvasCtx,
  x0: number,
  yEdge: number,
  len: number,
  dir: 1 | -1,
  decades: 1 | 2,
  scaleLetter: string,
): void {
  ctx.save();
  ctx.fillStyle = '#1E242B';
  ctx.font = fontSpec('serif', 28, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(scaleLetter, x0 - 44, yEdge + dir * 32);

  const decadeW = len / decades;
  for (let d = 0; d < decades; d += 1) {
    const dx0 = x0 + d * decadeW;
    const ranges: readonly [number, number, number][] =
      decades === 1
        ? [
            [1, 2, 0.02],
            [2, 4, 0.05],
            [4, 10, 0.1],
          ]
        : [
            [1, 2, 0.05],
            [2, 5, 0.1],
            [5, 10, 0.2],
          ];

    for (const [start, end, step] of ranges) {
      const steps = Math.round((end - start) / step);
      for (let i = 0; i <= steps; i += 1) {
        const val = start + i * step;
        const x = dx0 + Math.log10(val) * decadeW;
        const isInt = Math.abs(val - Math.round(val)) < 1e-4;
        const isHalf = !isInt && Math.abs(val * 2 - Math.round(val * 2)) < 1e-4;
        const isTenth = !isInt && Math.abs(val * 10 - Math.round(val * 10)) < 1e-4;
        const tickH = isInt ? 24 : isHalf || (val < 2 && isTenth) ? 17 : 10;
        ctx.strokeStyle = isInt ? '#181D23' : 'rgba(28,34,41,0.72)';
        ctx.lineWidth = isInt ? 2.2 : isHalf ? 1.4 : 0.95;
        ctx.beginPath();
        ctx.moveTo(x, yEdge);
        ctx.lineTo(x, yEdge + dir * tickH);
        ctx.stroke();
      }
    }

    const labelStart = d === 0 ? 1 : 2;
    ctx.fillStyle = '#181D23';
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let n = labelStart; n <= 10; n += 1) {
      if (decades === 2 && (n === 7 || n === 9)) continue;
      const x = dx0 + Math.log10(n) * decadeW;
      const label = n === 10 ? (d === 0 && decades === 2 ? '10' : '1') : String(n);
      ctx.fillText(label, x, yEdge + dir * 42);
    }

    if (decades === 1) {
      const xPi = dx0 + Math.log10(Math.PI) * decadeW;
      ctx.strokeStyle = '#9E3424';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(xPi, yEdge);
      ctx.lineTo(xPi, yEdge + dir * 24);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function renderFixedStock(ctx: CanvasCtx, w: number, h: number): void {
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);

  const wood = ctx.createLinearGradient(0, -STOCK_H * 0.5, 0, STOCK_H * 0.5);
  wood.addColorStop(0, '#7E4D2A');
  wood.addColorStop(0.14, '#563118');
  wood.addColorStop(0.86, '#482813');
  wood.addColorStop(1, '#2D170A');
  roundedRectPath(ctx, -RULE_LEN * 0.5, -STOCK_H * 0.5, RULE_LEN, STOCK_H, 10);
  ctx.fillStyle = wood;
  ctx.fill();

  const well = ctx.createLinearGradient(0, -TONGUE_H * 0.5, 0, TONGUE_H * 0.5);
  well.addColorStop(0, '#2B180B');
  well.addColorStop(0.5, '#3E2412');
  well.addColorStop(1, '#241308');
  ctx.fillStyle = well;
  ctx.fillRect(-RULE_LEN * 0.5 + 4, -TONGUE_H * 0.5 - 2, RULE_LEN - 8, TONGUE_H + 4);

  for (const ry of [-STOCK_H * 0.5 + 12, TONGUE_H * 0.5 + 2] as const) {
    const rh = RAIL_H - 14;
    const ivory = ctx.createLinearGradient(0, ry, 0, ry + rh);
    ivory.addColorStop(0, '#FBF7EC');
    ivory.addColorStop(0.55, '#F2EAD7');
    ivory.addColorStop(1, '#DFD2B8');
    roundedRectPath(ctx, -RULE_LEN * 0.5 + 30, ry, RULE_LEN - 60, rh, 3);
    ctx.fillStyle = ivory;
    ctx.fill();
    ctx.strokeStyle = 'rgba(72,46,24,0.38)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  for (const ex of [-RULE_LEN * 0.5 + 8, RULE_LEN * 0.5 - 30] as const) {
    roundedRectPath(ctx, ex, -STOCK_H * 0.5 + 10, 22, STOCK_H - 20, 4);
    ctx.fillStyle = brassLinearGradient(ctx, ex, -STOCK_H * 0.5, ex + 22, STOCK_H * 0.5);
    ctx.fill();
    drawScrew(ctx, ex + 11, -STOCK_H * 0.5 + 36, 6, 0.3, 'brass');
    drawScrew(ctx, ex + 11, STOCK_H * 0.5 - 36, 6, 1.1, 'brass');
  }

  drawLogTicks(ctx, SCALE_LEFT, -TONGUE_H * 0.5 - 2, SCALE_LEN, -1, 2, 'A');
  drawLogTicks(ctx, SCALE_LEFT, TONGUE_H * 0.5 + 2, SCALE_LEN, 1, 1, 'D');
  ctx.restore();
}

function renderSlidingTongue(ctx: CanvasCtx, w: number, h: number): void {
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);

  const ivory = ctx.createLinearGradient(0, -TONGUE_H * 0.5, 0, TONGUE_H * 0.5);
  ivory.addColorStop(0, '#FCF8EE');
  ivory.addColorStop(0.5, '#F4ECDA');
  ivory.addColorStop(1, '#E2D6BE');
  roundedRectPath(ctx, -RULE_LEN * 0.5 + 28, -TONGUE_H * 0.5, RULE_LEN - 56, TONGUE_H, 4);
  ctx.fillStyle = ivory;
  ctx.fill();
  ctx.strokeStyle = 'rgba(56,36,18,0.52)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = 'rgba(34,20,10,0.14)';
  ctx.fillRect(-RULE_LEN * 0.5 + 30, -TONGUE_H * 0.5, RULE_LEN - 60, 4);
  ctx.fillRect(-RULE_LEN * 0.5 + 30, TONGUE_H * 0.5 - 4, RULE_LEN - 60, 4);

  drawLogTicks(ctx, SCALE_LEFT, -TONGUE_H * 0.5, SCALE_LEN, 1, 2, 'B');
  drawLogTicks(ctx, SCALE_LEFT, TONGUE_H * 0.5, SCALE_LEN, -1, 1, 'C');
  ctx.restore();
}

function drawCachedRulePart(
  ctx: CanvasCtx,
  key: string,
  w: number,
  h: number,
  render: (octx: CanvasCtx, ow: number, oh: number) => void,
): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = ruleLayerCache.get(key, () => createOffscreen(w, h, render));
    if (layer) {
      ctx.drawImage(layer, -w * 0.5, -h * 0.5, w, h);
      return;
    }
  }
  ctx.save();
  ctx.translate(-w * 0.5, -h * 0.5);
  render(ctx, w, h);
  ctx.restore();
}

function drawGlassCursor(ctx: CanvasCtx, cx: number, reading: SlideRuleReading): void {
  const winW = 168;
  const winH = STOCK_H + 18;
  const frameH = 42;

  ctx.save();
  ctx.translate(cx, 0);

  ctx.fillStyle = 'rgba(36,26,16,0.22)';
  roundedRectPath(ctx, -winW * 0.5 + 10, -winH * 0.5 + 12, winW, winH, 8);
  ctx.fill();

  const glass = ctx.createLinearGradient(-winW * 0.5, -winH * 0.5, winW * 0.5, winH * 0.5);
  glass.addColorStop(0, 'rgba(255,255,255,0.34)');
  glass.addColorStop(0.35, 'rgba(226,238,236,0.08)');
  glass.addColorStop(0.68, 'rgba(255,255,255,0.18)');
  glass.addColorStop(1, 'rgba(180,196,194,0.12)');
  roundedRectPath(ctx, -winW * 0.5, -winH * 0.5, winW, winH, 6);
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(158,34,26,0.94)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, -winH * 0.5 + 8);
  ctx.lineTo(0, winH * 0.5 - 8);
  ctx.stroke();

  for (const by of [-winH * 0.5 - frameH + 8, winH * 0.5 - 8] as const) {
    roundedRectPath(ctx, -winW * 0.5 - 12, by, winW + 24, frameH, 6);
    ctx.fillStyle = brassLinearGradient(ctx, -winW * 0.5 - 12, by, winW * 0.5 + 12, by + frameH);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56,36,12,0.62)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    drawScrew(ctx, -winW * 0.5 + 6, by + frameH * 0.5, 6, 0.4, 'brass');
    drawScrew(ctx, winW * 0.5 - 6, by + frameH * 0.5, 6, 1.2, 'brass');
  }

  // Prominent brass cursor readout tag directly above the hairline
  const topY = -winH * 0.5 - frameH + 8;
  roundedRectPath(ctx, -108, topY - 58, 216, 52, 6);
  ctx.fillStyle = brassLinearGradient(ctx, -108, topY - 58, 108, topY - 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(58,36,12,0.72)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = '#1E1409';
  ctx.font = fontSpec('mono', 34, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`D = ${reading.dReadout.toFixed(2)}`, 0, topY - 31);
  ctx.restore();
}

function drawResultPlaque(ctx: CanvasCtx, reading: SlideRuleReading): void {
  const pw = 860;
  const ph = 112;
  const px = (STAGE_WIDTH - pw) * 0.5;
  const py = 94;

  ctx.save();
  ctx.fillStyle = 'rgba(42,28,14,0.22)';
  roundedRectPath(ctx, px + 8, py + 12, pw, ph, 10);
  ctx.fill();

  roundedRectPath(ctx, px, py, pw, ph, 10);
  ctx.fillStyle = '#FAF5E8';
  ctx.fill();
  ctx.strokeStyle = brassLinearGradient(ctx, px, py, px + pw, py + ph);
  ctx.lineWidth = 4;
  ctx.stroke();

  drawScrew(ctx, px + 22, py + ph * 0.5, 6.5, 0.5, 'brass');
  drawScrew(ctx, px + pw - 22, py + ph * 0.5, 6.5, 1.4, 'brass');

  ctx.font = fontSpec('mono', 50, 700);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const lhs = `${reading.a.toFixed(2)} × ${reading.b.toFixed(2)} = `;
  const rhs = reading.product.toFixed(2);
  const lhsW = ctx.measureText(lhs).width;
  const rhsW = ctx.measureText(rhs).width;
  const startX = STAGE_WIDTH * 0.5 - (lhsW + rhsW) * 0.5;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1E242B';
  ctx.fillText(lhs, startX, py + ph * 0.5 + 2);
  ctx.fillStyle = '#9E3424';
  ctx.fillText(rhs, startX + lhsW, py + ph * 0.5 + 2);
  ctx.restore();
}

const DEFAULTS: SlideRuleProps = {
  factorA: 2.4,
  factorB: 3.5,
  caption: true,
};

export const slideRule: Plate<SlideRuleProps> = definePlate<SlideRuleProps>({
  name: 'slide-rule',
  title: 'Mannheim Slide Rule',
  about: 'Sliding logarithmic C and D scales add logarithms mechanically to multiply two numbers.',
  duration: 24,
  theme: 'paper',
  surface: 'linen-paper',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<SlideRuleProps>): void {
    const cfg: SlideRuleProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const reading = slideRuleDemoAt(t, cfg);
    const slideDx = reading.slideFrac * SCALE_LEN;
    const cursorX = SCALE_LEFT + reading.cursorFrac * SCALE_LEN;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'linen-paper', STAGE_WIDTH, STAGE_HEIGHT, 71);
      drawResultPlaque(ctx, reading);

      ctx.save();
      ctx.translate(RULE_CX, RULE_CY);

      for (const [dx, dy, alpha] of [
        [22, 32, 0.14],
        [12, 18, 0.22],
      ] as const) {
        ctx.fillStyle = `rgba(38,26,14,${alpha})`;
        roundedRectPath(ctx, -RULE_LEN * 0.5 + dx, -STOCK_H * 0.5 + dy, RULE_LEN, STOCK_H, 12);
        ctx.fill();
        roundedRectPath(
          ctx,
          -RULE_LEN * 0.5 + 28 + slideDx + dx,
          -TONGUE_H * 0.5 + dy,
          RULE_LEN - 56,
          TONGUE_H,
          6,
        );
        ctx.fill();
      }

      drawCachedRulePart(ctx, 'slide_stock_v2', RULE_LEN + 20, STOCK_H + 20, renderFixedStock);
      ctx.save();
      ctx.translate(slideDx, 0);
      drawCachedRulePart(ctx, 'slide_tongue_v2', RULE_LEN + 20, TONGUE_H + 20, renderSlidingTongue);
      ctx.restore();

      drawGlassCursor(ctx, cursorX, reading);

      // Large alignment callout labels directly below C1 index and hairline on D scale
      const c1X = SCALE_LEFT + slideDx;
      ctx.font = fontSpec('mono', 30, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#3B2C1B';
      ctx.fillText(`C1 → ${reading.a.toFixed(2)}`, c1X, STOCK_H * 0.5 + 56);
      ctx.fillStyle = '#9E3424';
      ctx.fillText(`RESULT ${reading.product.toFixed(2)}`, cursorX, STOCK_H * 0.5 + 98);
      ctx.restore();

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Mannheim Slide Rule', {
          surface: 'linen-paper',
          formula: 'log(a · b) = log a + log b',
        });
      }
    });
  },
});
