import type { CanvasCtx } from '../types';
import { TAU, lerp, safeRadius } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { brassRadialGradient } from '../materials/brass';

export interface RotaryKnobOptions {
  label?: string;
  readout?: string;
  ticks?: number;
  startAngle?: number;
  endAngle?: number;
  finish?: 'aluminum' | 'brass';
  accent?: string;
}

export function drawRotaryKnob(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  opts: RotaryKnobOptions = {},
): void {
  const r = safeRadius(radius, 24);
  const ticks = Math.max(5, Math.round(opts.ticks ?? 11));
  const a0 = opts.startAngle ?? -Math.PI * 0.78;
  const a1 = opts.endAngle ?? Math.PI * 0.78;
  const accent = opts.accent ?? '#D4A15E';

  ctx.save();
  ctx.translate(cx, cy);

  // Calibrated tick ring engraved on panel around knob
  for (let i = 0; i < ticks; i += 1) {
    const f = i / Math.max(1, ticks - 1);
    const a = lerp(a0, a1, f);
    const major = i === 0 || i === ticks - 1 || i === Math.floor(ticks / 2);
    ctx.strokeStyle = major ? 'rgba(239,234,224,0.72)' : 'rgba(200,196,188,0.34)';
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r + 8), Math.sin(a) * (r + 8));
    ctx.lineTo(Math.cos(a) * (r + (major ? 18 : 14)), Math.sin(a) * (r + (major ? 18 : 14)));
    ctx.stroke();
  }

  // Drop shadow
  ctx.beginPath();
  ctx.arc(0, 5, r + 2, 0, TAU);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fill();

  // Knurled outer skirt
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = '#14171C';
  ctx.fill();

  const flutes = 24;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < flutes; i += 1) {
    const a = angle + (i / flutes) * TAU;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r * 0.78), Math.sin(a) * (r * 0.78));
    ctx.lineTo(Math.cos(a) * (r - 1), Math.sin(a) * (r - 1));
    ctx.stroke();
  }

  // Machined inner cap
  const capR = safeRadius(r * 0.74, 12);
  ctx.beginPath();
  ctx.arc(0, 0, capR, 0, TAU);
  if (opts.finish === 'brass') {
    ctx.fillStyle = brassRadialGradient(ctx, 0, 0, capR);
  } else {
    const cap = ctx.createRadialGradient(-capR * 0.3, -capR * 0.3, 1, 0, 0, capR);
    cap.addColorStop(0, '#D4DAE2');
    cap.addColorStop(0.55, '#68717C');
    cap.addColorStop(1, '#262B32');
    ctx.fillStyle = cap;
  }
  ctx.fill();

  // Engraved pointer notch
  ctx.save();
  ctx.rotate(angle);
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(2.6, r * 0.08);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(capR * 0.2, 0);
  ctx.lineTo(capR * 0.92, 0);
  ctx.stroke();
  ctx.restore();

  if (opts.label) {
    ctx.fillStyle = '#CFC8BC';
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(opts.label, 0, r + 24);
  }
  if (opts.readout) {
    ctx.fillStyle = accent;
    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(opts.readout, 0, -r - 22);
  }
  ctx.restore();
}
