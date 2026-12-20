import type { CircleObstacle, Obstacle, Rect } from '../types';
import { TAU, clamp } from './math';

export type LabelAlign = 'left' | 'center' | 'right';

export interface LabelInput {
  id?: string;
  text: string;
  x: number;
  y: number;
  ax?: number;
  ay?: number;
  w: number;
  h: number;
  align?: LabelAlign;
  accent?: string;
  color?: string;
}

export interface PlacedLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  ax: number;
  ay: number;
  w: number;
  h: number;
  align: LabelAlign;
  box: Rect;
  accent?: string;
  color?: string;
}

interface WorkingLabel {
  id: string;
  text: string;
  cx: number;
  cy: number;
  ax: number;
  ay: number;
  w: number;
  h: number;
  align: LabelAlign;
  accent?: string;
  color?: string;
}

function isCircle(obs: Obstacle): obs is CircleObstacle {
  return 'cx' in obs;
}

export function rectsOverlap(a: Rect, b: Rect, gap = 0): boolean {
  return (
    a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y
  );
}

export function insetRect(rect: Rect, pad: number): Rect {
  const p = Math.max(0, pad);
  return {
    x: rect.x + p,
    y: rect.y + p,
    w: Math.max(0, rect.w - p * 2),
    h: Math.max(0, rect.h - p * 2),
  };
}

export function plateZones(preset: 'hero' | 'split' | 'folio'): Record<string, Rect> {
  const header: Rect = { x: 72, y: 40, w: 1776, h: 92 };
  if (preset === 'split') {
    return {
      header,
      left: { x: 72, y: 156, w: 1080, h: 852 },
      right: { x: 1184, y: 156, w: 664, h: 852 },
    };
  }
  if (preset === 'folio') {
    return {
      header,
      sheet: { x: 120, y: 156, w: 1680, h: 852 },
    };
  }
  return {
    header,
    stage: { x: 72, y: 156, w: 1776, h: 852 },
  };
}

function clampWorking(item: WorkingLabel, bounds: Rect, pad: number): void {
  const minX = bounds.x + pad + item.w * 0.5;
  const maxX = bounds.x + bounds.w - pad - item.w * 0.5;
  const minY = bounds.y + pad + item.h * 0.5;
  const maxY = bounds.y + bounds.h - pad - item.h * 0.5;
  item.cx = clamp(item.cx, Math.min(minX, maxX), Math.max(minX, maxX));
  item.cy = clamp(item.cy, Math.min(minY, maxY), Math.max(minY, maxY));
}

function pushFromObstacle(item: WorkingLabel, idx: number, obs: Obstacle, gap: number): void {
  if (isCircle(obs)) {
    const minX = item.cx - item.w * 0.5;
    const maxX = item.cx + item.w * 0.5;
    const minY = item.cy - item.h * 0.5;
    const maxY = item.cy + item.h * 0.5;
    const nearX = clamp(obs.cx, minX, maxX);
    const nearY = clamp(obs.cy, minY, maxY);
    const dx = nearX - obs.cx;
    const dy = nearY - obs.cy;
    const dist = Math.hypot(dx, dy);
    const margin = obs.r + gap;
    if (dist >= margin) return;
    if (dist > 1e-3) {
      const push = margin - dist + 1;
      item.cx += (dx / dist) * push;
      item.cy += (dy / dist) * push;
    } else {
      const vdx = item.cx - obs.cx;
      const vdy = item.cy - obs.cy;
      const vd = Math.hypot(vdx, vdy);
      const ang = (idx * 2.39996) % TAU;
      const ux = vd > 1e-3 ? vdx / vd : Math.cos(ang);
      const uy = vd > 1e-3 ? vdy / vd : Math.sin(ang);
      const push = margin + Math.min(item.w, item.h) * 0.5;
      item.cx += ux * push;
      item.cy += uy * push;
    }
    return;
  }

  const ocx = obs.x + obs.w * 0.5;
  const ocy = obs.y + obs.h * 0.5;
  const ox = (item.w + obs.w) * 0.5 + gap - Math.abs(item.cx - ocx);
  const oy = (item.h + obs.h) * 0.5 + gap - Math.abs(item.cy - ocy);
  if (ox <= 0 || oy <= 0) return;
  if (ox < oy) {
    item.cx += (item.cx >= ocx ? 1 : -1) * (ox + 1);
  } else {
    item.cy += (item.cy >= ocy ? 1 : -1) * (oy + 1);
  }
}

export function placeLabels(
  items: readonly LabelInput[],
  bounds: Rect,
  obstacles: readonly Obstacle[] = [],
  gap = 10,
): PlacedLabel[] {
  const work: WorkingLabel[] = items.map((it, idx) => {
    const w = Math.max(40, it.w);
    const h = Math.max(28, it.h);
    const align: LabelAlign = it.align ?? 'center';
    const x = Number.isFinite(it.x) ? it.x : bounds.x + bounds.w * 0.5;
    const y = Number.isFinite(it.y) ? it.y : bounds.y + bounds.h * 0.5;
    const cx = align === 'left' ? x + w * 0.5 : align === 'right' ? x - w * 0.5 : x;
    return {
      id: it.id ?? `label_${idx}`,
      text: it.text,
      cx,
      cy: y,
      ax: Number.isFinite(it.ax) ? (it.ax as number) : x,
      ay: Number.isFinite(it.ay) ? (it.ay as number) : y,
      w,
      h,
      align,
      accent: it.accent,
      color: it.color,
    };
  });

  for (let iter = 0; iter < 48; iter += 1) {
    let moved = false;
    for (let i = 0; i < work.length; i += 1) {
      for (let j = i + 1; j < work.length; j += 1) {
        const a = work[i];
        const b = work[j];
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const ox = (a.w + b.w) * 0.5 + gap - Math.abs(dx);
        const oy = (a.h + b.h) * 0.5 + gap - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          moved = true;
          if (ox < oy * 0.65) {
            const dir = dx === 0 ? 1 : Math.sign(dx);
            const step = ox * 0.5 + 0.5;
            a.cx -= dir * step;
            b.cx += dir * step;
          } else {
            const dir = dy === 0 ? 1 : Math.sign(dy);
            const step = oy * 0.5 + 0.5;
            a.cy -= dir * step;
            b.cy += dir * step;
          }
        }
      }
    }
    for (let i = 0; i < work.length; i += 1) {
      const prevX = work[i].cx;
      const prevY = work[i].cy;
      for (const obs of obstacles) {
        pushFromObstacle(work[i], i, obs, gap);
      }
      clampWorking(work[i], bounds, gap);
      if (Math.abs(work[i].cx - prevX) > 0.1 || Math.abs(work[i].cy - prevY) > 0.1) {
        moved = true;
      }
    }
    if (!moved) break;
  }

  return work.map((it) => {
    const x =
      it.align === 'left' ? it.cx - it.w * 0.5 : it.align === 'right' ? it.cx + it.w * 0.5 : it.cx;
    return {
      id: it.id,
      text: it.text,
      x,
      y: it.cy,
      ax: it.ax,
      ay: it.ay,
      w: it.w,
      h: it.h,
      align: it.align,
      box: { x: it.cx - it.w * 0.5, y: it.cy - it.h * 0.5, w: it.w, h: it.h },
      accent: it.accent,
      color: it.color,
    };
  });
}
