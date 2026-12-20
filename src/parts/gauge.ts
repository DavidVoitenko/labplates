import type { CanvasCtx, CircleObstacle } from '../types';
import { TAU, clamp, lerp, safeRadius } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawWatchGlass } from '../materials/glass';

export interface AnalogGaugeOptions {
  value01: number;
  startAngle?: number;
  endAngle?: number;
  ticks?: number;
  majorEvery?: number;
  darkFace?: boolean;
  accent?: string;
  dangerFrom?: number;
  label?: string;
  valueText?: string;
}

export function drawAnalogGauge(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  radius: number,
  opts: AnalogGaugeOptions,
): CircleObstacle {
  const r = safeRadius(radius, 48);
  const v = clamp(opts.value01, 0, 1);
  const a0 = opts.startAngle ?? -Math.PI * 0.78;
  const a1 = opts.endAngle ?? Math.PI * 0.78;
  const ticks = Math.max(8, Math.round(opts.ticks ?? 36));
  const majorEvery = Math.max(2, Math.round(opts.majorEvery ?? 6));
  const darkFace = opts.darkFace !== false;
  const accent = opts.accent ?? '#D4A15E';
  const dangerFrom = opts.dangerFrom ?? 1;

  ctx.save();
  ctx.translate(cx, cy);

  // Drop shadow + turned brass bezel
  ctx.beginPath();
  ctx.arc(0, 6, r + 14, 0, TAU);
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, r + 11, 0, TAU);
  ctx.fillStyle = brassLinearGradient(ctx, -r, -r, r, r);
  ctx.fill();

  // Recessed dial face
  const face = ctx.createRadialGradient(-r * 0.18, -r * 0.22, r * 0.08, 0, 0, r);
  if (darkFace) {
    face.addColorStop(0, '#1D2229');
    face.addColorStop(0.8, '#111419');
    face.addColorStop(1, '#090B0E');
  } else {
    face.addColorStop(0, '#FBF6EA');
    face.addColorStop(0.82, '#EDE1CB');
    face.addColorStop(1, '#D5C3A3');
  }
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = face;
  ctx.fill();
  ctx.strokeStyle = darkFace ? 'rgba(255,255,255,0.16)' : 'rgba(28,34,41,0.32)';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (dangerFrom < 1) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.82, lerp(a0, a1, clamp(dangerFrom, 0, 1)), a1);
    ctx.strokeStyle = 'rgba(186,62,48,0.68)';
    ctx.lineWidth = Math.max(4, r * 0.075);
    ctx.stroke();
  }

  for (let i = 0; i <= ticks; i += 1) {
    const f = i / ticks;
    const ang = lerp(a0, a1, f);
    const major = i % majorEvery === 0;
    const rIn = r * (major ? 0.72 : 0.81);
    const rOut = r * 0.9;
    ctx.strokeStyle =
      f >= dangerFrom
        ? '#D9604E'
        : darkFace
          ? major
            ? '#EFEAE0'
            : 'rgba(205,200,190,0.42)'
          : major
            ? '#1C2229'
            : 'rgba(28,34,41,0.42)';
    ctx.lineWidth = major ? 2.4 : 1.1;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * rIn, Math.sin(ang) * rIn);
    ctx.lineTo(Math.cos(ang) * rOut, Math.sin(ang) * rOut);
    ctx.stroke();
  }

  if (opts.label) {
    ctx.fillStyle = darkFace ? '#A8A296' : '#584E41';
    ctx.font = fontSpec('mono', Math.max(MIN_LABEL_FONT_PX, Math.round(r * 0.22)), 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.label, 0, -r * 0.3);
  }
  if (opts.valueText) {
    ctx.fillStyle = darkFace ? '#EFEAE0' : '#1C2229';
    ctx.font = fontSpec('mono', Math.max(MIN_LABEL_FONT_PX, Math.round(r * 0.24)), 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.valueText, 0, r * 0.44);
  }

  // Counterbalanced needle with cast shadow
  const needleAng = lerp(a0, a1, v);
  ctx.save();
  ctx.rotate(needleAng);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.moveTo(-r * 0.22, 4);
  ctx.lineTo(r * 0.8, 3);
  ctx.lineTo(r * 0.8, 1);
  ctx.lineTo(-r * 0.22, -2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(-r * 0.24, -4.5);
  ctx.lineTo(r * 0.82, -1.2);
  ctx.lineTo(r * 0.82, 1.2);
  ctx.lineTo(-r * 0.24, 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Turned brass center cap + curved watch glass
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(7, r * 0.12), 0, TAU);
  ctx.fillStyle = brassRadialGradient(ctx, 0, 0, Math.max(7, r * 0.12));
  ctx.fill();

  drawWatchGlass(ctx, 0, 0, r - 2, 0.14);
  ctx.restore();

  return { cx, cy, r: r + 18 };
}
