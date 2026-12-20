import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { SURFACE_KINDS } from '../../src/types';
import {
  flintRefractiveIndex,
  minimumDeviationRad,
  prism,
  snellRefract,
  tracePrismRay,
} from '../../src/plates/prism';
import { createRecordingCtx } from '../mock-ctx';

function assertAllFinite(calls: readonly { op: string; args: readonly unknown[] }[]): void {
  for (const call of calls) {
    for (const arg of call.args) {
      if (typeof arg === 'number') {
        expect(Number.isFinite(arg), `non-finite number in ${call.op}`).toBe(true);
      }
    }
  }
}

describe('prism optics physics and rendering', () => {
  it('enforces Snell law, monotonic Cauchy dispersion, and minimum deviation optimality', () => {
    // Exact Snell refraction and total internal reflection beyond critical angle
    const r = snellRefract(Math.PI / 6, 1, 1.5);
    expect(r).not.toBeNull();
    expect(r as number).toBeCloseTo(Math.asin(1 / 3), 10);
    expect(snellRefract(Math.PI / 3, 1.5, 1)).toBeNull();

    // Monotonic normal dispersion across visible spectrum (SF10 flint glass)
    const n400 = flintRefractiveIndex(400);
    const n486 = flintRefractiveIndex(486.1);
    const n588 = flintRefractiveIndex(587.6);
    const n656 = flintRefractiveIndex(656.3);
    expect(n400).toBeGreaterThan(n486);
    expect(n486).toBeGreaterThan(n588);
    expect(n588).toBeGreaterThan(n656);
    expect(n588).toBeCloseTo(1.728, 2);

    // Minimum deviation occurs at symmetric traversal i1 = arcsin(n sin(alpha/2))
    const apex = Math.PI / 3;
    const iMin = Math.asin(n588 * Math.sin(apex * 0.5));
    const atMin = tracePrismRay(iMin, apex, n588);
    expect(atMin.tir).toBe(false);
    expect(atMin.r1).toBeCloseTo(apex * 0.5, 10);
    expect(atMin.i2).toBeCloseTo(iMin, 10);
    expect(atMin.deviationRad).toBeCloseTo(minimumDeviationRad(apex, n588), 10);

    // Perturbing incidence in either direction strictly increases total deviation
    expect(tracePrismRay(iMin + 0.12, apex, n588).deviationRad).toBeGreaterThan(atMin.deviationRad);
    expect(tracePrismRay(iMin - 0.1, apex, n588).deviationRad).toBeGreaterThan(atMin.deviationRad);
  });

  it('draws deterministically with zero NaN across 30 timestamps and respects min font size', () => {
    expect(prism.name).toBe('prism');
    expect(SURFACE_KINDS).toContain(prism.surface);
    expect(prism.title.trim().split(/\s+/).length).toBeLessThanOrEqual(5);

    const a = createRecordingCtx();
    const mid = createRecordingCtx();
    const b = createRecordingCtx();
    prism.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 3.8 });
    prism.draw({ ctx: mid.asCanvasCtx(), width: 1920, height: 1080, t: 16.5 });
    prism.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 3.8 });
    expect(b.calls).toEqual(a.calls);

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * prism.duration;
      const rec = createRecordingCtx();
      prism.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }
  });
});
