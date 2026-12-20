import { describe, expect, it, vi } from 'vitest';
import {
  MIN_LABEL_FONT_PX,
  STANDARD_GRAVITY,
  SURFACE_KINDS,
  clearSurfaceCache,
  drawSurface,
  getPlate,
  lissajousPoint,
  oscilloscope,
  pendulumAngle,
  pendulumLength,
  pendulumPeriod,
  pendulumWave,
  placeLabels,
  plates,
  rectsOverlap,
  type Obstacle,
  type Rect,
} from '../src/index';
import { createRecordingCtx } from './mock-ctx';

function assertAllFinite(calls: readonly { op: string; args: readonly unknown[] }[]): void {
  for (const call of calls) {
    for (const arg of call.args) {
      if (typeof arg === 'number') {
        expect(Number.isFinite(arg), `non-finite argument in ${call.op}`).toBe(true);
      }
    }
  }
}

function drawnTexts(calls: readonly { op: string; args: readonly unknown[] }[]): string[] {
  return calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0] ?? ''));
}

describe('plates catalog and determinism', () => {
  it('lists every plate once, with a concise title and a valid surface', () => {
    expect(plates).toHaveLength(26);
    expect(new Set(plates.map((p) => p.name)).size).toBe(26);
    expect(getPlate('pendulum-wave')).toBe(pendulumWave);
    expect(getPlate('oscilloscope')).toBe(oscilloscope);
    expect(pendulumWave.surface).toBe('green-baize');
    expect(oscilloscope.surface).toBe('walnut');
    for (const plate of plates) {
      expect(plate.title.trim().split(/\s+/).length).toBeLessThanOrEqual(5);
      expect(plate.duration).toBeGreaterThan(0);
      expect(SURFACE_KINDS).toContain(plate.surface);
    }
  });

  it('produces identical draw command order for the same timestamp regardless of call history', () => {
    for (const plate of plates) {
      const first = createRecordingCtx();
      const scratch = createRecordingCtx();
      const second = createRecordingCtx();
      const t = plate.duration * 0.37;

      plate.draw({ ctx: first.asCanvasCtx(), width: 1920, height: 1080, t });
      plate.draw({
        ctx: scratch.asCanvasCtx(),
        width: 1920,
        height: 1080,
        t: plate.duration * 0.81,
      });
      plate.draw({ ctx: second.asCanvasCtx(), width: 1920, height: 1080, t });

      expect(first.calls.length).toBeGreaterThan(50);
      expect(second.calls).toEqual(first.calls);
    }
  });

  it.each(plates.map((plate) => [plate.name, plate] as const))(
    '%s draws finite coordinates and readable text at 40 moments',
    (_name, plate) => {
      for (let i = 0; i < 40; i += 1) {
        const t = (i / 39) * plate.duration;
        const rec = createRecordingCtx();
        plate.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
        assertAllFinite(rec.calls);
        for (const px of rec.textFontSizes) {
          expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
        }
      }
    },
    60_000,
  );

  it('omits plate code labels and toggles bottom caption via the caption prop', () => {
    for (const plate of plates) {
      const withCaption = createRecordingCtx();
      const noCaption = createRecordingCtx();
      plate.draw({ ctx: withCaption.asCanvasCtx(), width: 1920, height: 1080, t: 3 });
      plate.draw({ ctx: noCaption.asCanvasCtx(), width: 1920, height: 1080, t: 3 }, {
        caption: false,
      } as Partial<object>);

      const textsOn = drawnTexts(withCaption.calls);
      const textsOff = drawnTexts(noCaption.calls);
      expect(textsOn).toContain(plate.title);
      expect(textsOff).not.toContain(plate.title);
      for (const forbidden of ['PLATE 01', 'PLATE 02', 'PHASE PROJECTION']) {
        expect(textsOn).not.toContain(forbidden);
      }
    }
  });
});

describe('surface materials and caching', () => {
  it('renders all 8 surface materials deterministically with distinct signatures', () => {
    const signatures = new Set<string>();
    for (const kind of SURFACE_KINDS) {
      const a = createRecordingCtx();
      const b = createRecordingCtx();
      drawSurface(a.asCanvasCtx(), kind, 640, 360, 5);
      drawSurface(b.asCanvasCtx(), kind, 640, 360, 5);
      assertAllFinite(a.calls);
      expect(a.calls.length).toBeGreaterThan(20);
      expect(b.calls).toEqual(a.calls);
      signatures.add(JSON.stringify(a.calls.slice(0, 12)));
    }
    expect(signatures.size).toBe(SURFACE_KINDS.length);
  });

  it('builds each offscreen surface once and reuses the cached canvas on subsequent draws', () => {
    let builds = 0;
    class FakeOffscreen {
      readonly width: number;
      readonly height: number;
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
        builds += 1;
      }
      getContext(): CanvasRenderingContext2D {
        return createRecordingCtx().asCanvasCtx();
      }
    }

    clearSurfaceCache();
    vi.stubGlobal('OffscreenCanvas', FakeOffscreen);
    try {
      const first = createRecordingCtx();
      const second = createRecordingCtx();
      drawSurface(first.asCanvasCtx(), 'walnut', 640, 360, 7);
      drawSurface(second.asCanvasCtx(), 'walnut', 640, 360, 7);
      expect(builds).toBe(1);
      expect(first.calls.filter((c) => c.op === 'drawImage')).toHaveLength(1);
      expect(second.calls.filter((c) => c.op === 'drawImage')).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      clearSurfaceCache();
    }
  });
});

describe('placeLabels collision solver', () => {
  it('separates overlapping labels and keeps them clear of obstacles and within bounds', () => {
    const bounds: Rect = { x: 80, y: 160, w: 1760, h: 820 };
    const obstacles: Obstacle[] = [
      { cx: 700, cy: 480, r: 95 },
      { x: 960, y: 420, w: 180, h: 120 },
    ];
    const items = Array.from({ length: 6 }, (_, i) => ({
      id: `item_${i}`,
      text: `Sensor ${i + 1}`,
      x: 700 + (i % 2) * 8,
      y: 480 + (i % 3) * 4,
      w: 180,
      h: 44,
    }));

    const placed = placeLabels(items, bounds, obstacles, 10);
    expect(placed).toHaveLength(6);

    for (let i = 0; i < placed.length; i += 1) {
      const a = placed[i].box;
      expect(a.x).toBeGreaterThanOrEqual(bounds.x);
      expect(a.y).toBeGreaterThanOrEqual(bounds.y);
      expect(a.x + a.w).toBeLessThanOrEqual(bounds.x + bounds.w);
      expect(a.y + a.h).toBeLessThanOrEqual(bounds.y + bounds.h);

      for (let j = i + 1; j < placed.length; j += 1) {
        expect(rectsOverlap(a, placed[j].box, 0)).toBe(false);
      }
      expect(rectsOverlap(a, obstacles[1] as Rect, 0)).toBe(false);
    }
  });
});

describe('instrument physics', () => {
  it('computes pendulum period from T = 2*pi*sqrt(L/g) and repeats accurately every period', () => {
    const L = 0.56;
    const expectedT = 2 * Math.PI * Math.sqrt(L / STANDARD_GRAVITY);
    const T = pendulumPeriod(L);

    expect(T).toBeCloseTo(expectedT, 10);
    expect(pendulumLength(T)).toBeCloseTo(L, 10);
    expect(pendulumAngle(0.4 + T, L, 0.42)).toBeCloseTo(pendulumAngle(0.4, L, 0.42), 10);
    expect(pendulumAngle(0.4 + T * 0.5, L, 0.42)).toBeCloseTo(-pendulumAngle(0.4, L, 0.42), 10);
  });

  it('evaluates exact Lissajous coordinates for canonical harmonic phases', () => {
    const diag = lissajousPoint(0.7, 1, 1, 0);
    expect(diag.x).toBeCloseTo(diag.y, 10);

    const circle = lissajousPoint(0.9, 1, 1, Math.PI * 0.5);
    expect(circle.x * circle.x + circle.y * circle.y).toBeCloseTo(1, 10);
  });
});
