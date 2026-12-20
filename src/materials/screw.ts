import type { CanvasCtx } from '../types';
import { TAU, safeRadius } from '../core/math';

export type ScrewFinish = 'steel' | 'brass' | 'blued';

const FINISH_MID: Record<ScrewFinish, readonly [string, string, string]> = {
  steel: ['#ECEFF3', '#8B949E', '#252B33'],
  brass: ['#F8E5BE', '#B88943', '#3D280E'],
  blued: ['#C5D3E3', '#495B73', '#161D26'],
};

export function drawScrew(
  ctx: CanvasCtx,
  x: number,
  y: number,
  radius = 6.5,
  angle = 0.65,
  finish: ScrewFinish = 'steel',
): void {
  const r = safeRadius(radius, 3);
  const [hi, mid, lo] = FINISH_MID[finish];

  ctx.save();
  ctx.translate(x, y);

  // Recessed counterbore shadow
  ctx.beginPath();
  ctx.arc(0, 1.5, r + 1.6, 0, TAU);
  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  ctx.fill();

  // Domed metallic screw head
  const head = ctx.createRadialGradient(-r * 0.32, -r * 0.32, 0.5, 0, 0, r);
  head.addColorStop(0, hi);
  head.addColorStop(0.52, mid);
  head.addColorStop(1, lo);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = head;
  ctx.fill();

  // Machined screwdriver slot + edge catchlight
  ctx.rotate(angle);
  ctx.strokeStyle = 'rgba(6,8,10,0.88)';
  ctx.lineWidth = Math.max(1.2, r * 0.28);
  ctx.beginPath();
  ctx.moveTo(-r * 0.68, 0);
  ctx.lineTo(r * 0.68, 0);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-r * 0.62, r * 0.19);
  ctx.lineTo(r * 0.62, r * 0.19);
  ctx.stroke();
  ctx.restore();
}
