import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { SURFACE_KINDS } from '../../src/types';
import {
  buildPetriColonies,
  colonyRadius,
  logisticGrowth,
  petriGrowth,
} from '../../src/plates/petri-growth';
import { createRecordingCtx } from '../mock-ctx';

function assertFiniteCalls(calls: readonly { op: string; args: readonly unknown[] }[]): void {
  for (const call of calls) {
    for (const arg of call.args) {
      if (typeof arg === 'number') {
        expect(Number.isFinite(arg), `non-finite argument in ${call.op}`).toBe(true);
      }
    }
  }
}

describe('petri-growth physics (Verhulst logistic growth)', () => {
  it('hits exact initial condition, inflection point N = K/2, and carrying capacity limit', () => {
    const n0 = 120;
    const k = 2400;
    const r = 0.35;
    const t0 = 1.2;
    const tInflect = t0 + Math.log(k / n0 - 1) / r;

    expect(logisticGrowth(t0, n0, k, r, t0)).toBeCloseTo(n0, 8);
    expect(logisticGrowth(tInflect, n0, k, r, t0)).toBeCloseTo(k * 0.5, 8);

    // Numerical derivative at inflection point equals maximum logistic rate r K / 4
    const eps = 1e-4;
    const slope =
      (logisticGrowth(tInflect + eps, n0, k, r, t0) -
        logisticGrowth(tInflect - eps, n0, k, r, t0)) /
      (2 * eps);
    expect(slope).toBeCloseTo((r * k) / 4, 2);

    let prev = logisticGrowth(0, n0, k, r, t0);
    for (let t = 1; t <= 40; t += 1) {
      const cur = logisticGrowth(t, n0, k, r, t0);
      expect(cur).toBeGreaterThanOrEqual(prev);
      expect(cur).toBeLessThanOrEqual(k);
      prev = cur;
    }
    expect(logisticGrowth(80, n0, k, r, t0)).toBeCloseTo(k, 4);
    expect(colonyRadius(Math.PI * 25)).toBeCloseTo(5, 10);
  });

  it('places deterministic colonies strictly inside the agar dish', () => {
    const a = buildPetriColonies(19, 32, 404);
    const b = buildPetriColonies(19, 32, 404);
    expect(b).toEqual(a);
    expect(a).toHaveLength(32);
    for (const c of a) {
      expect(Math.hypot(c.x, c.y)).toBeLessThan(404);
      expect(c.n0).toBeLessThan(c.k);
    }
  });
});

describe('petri-growth rendering', () => {
  it('renders deterministically with finite calls and readable text across 30 timestamps', () => {
    expect(SURFACE_KINDS).toContain(petriGrowth.surface);
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * petriGrowth.duration;
      const rec = createRecordingCtx();
      petriGrowth.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertFiniteCalls(rec.calls);
      expect(rec.calls.length).toBeGreaterThan(100);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    petriGrowth.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 9.5 });
    petriGrowth.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 9.5 });
    expect(b.calls).toEqual(a.calls);
  });
});
