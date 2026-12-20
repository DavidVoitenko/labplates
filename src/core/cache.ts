import type { CanvasCtx } from '../types';

export interface LayerCache<T> {
  get(key: string, build: () => T): T;
  clear(): void;
  readonly size: number;
}

export function createLayerCache<T>(maxEntries = 16): LayerCache<T> {
  const limit = Math.max(1, Math.floor(maxEntries));
  const store = new Map<string, T>();
  return {
    get(key: string, build: () => T): T {
      const existing = store.get(key);
      if (existing !== undefined) return existing;
      const value = build();
      if (store.size >= limit) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
      store.set(key, value);
      return value;
    },
    clear(): void {
      store.clear();
    },
    get size(): number {
      return store.size;
    },
  };
}

export function createOffscreen(
  width: number,
  height: number,
  draw: (ctx: CanvasCtx, w: number, h: number) => void,
): OffscreenCanvas | HTMLCanvasElement | null {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx) draw(ctx, w, h);
    return canvas;
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) draw(ctx, w, h);
    return canvas;
  }
  return null;
}
