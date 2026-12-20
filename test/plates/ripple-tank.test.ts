import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { SURFACE_KINDS } from '../../src/types';
import {
  fringeAngleRad,
  pathDifference,
  rippleField,
  ripplePeriod,
  rippleTank,
} from '../../src/plates/ripple-tank';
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

describe('ripple-tank physics and rendering', () => {
  it('computes exact wave period, constructive central axis, and far-field nodal cancellation', () => {
    const lam = 18;
    const v = 36;
    const d = 72;
    const T = ripplePeriod(lam, v);
    expect(T).toBeCloseTo(0.5, 10);

    // Exact temporal periodicity
    const h0 = rippleField(120, 28, 1.37, d, lam, v);
    const hT = rippleField(120, 28, 1.37 + T, d, lam, v);
    expect(hT).toBeCloseTo(h0, 10);

    // Central antinode y = 0 has zero path difference and double single-slit amplitude
    expect(pathDifference(140, 0, d)).toBeCloseTo(0, 10);
    const r = Math.hypot(140, d * 0.5);
    const single = 1 / Math.sqrt(1 + r / (1.8 * lam));
    expect(rippleField(140, 0, 0, d, lam, v)).toBeCloseTo(
      2 * single * Math.cos((2 * Math.PI * r) / lam),
      10,
    );

    // Known first-order fringe angle sin(theta) = lambda / d = 0.25
    expect(fringeAngleRad(1, d, lam)).toBeCloseTo(Math.asin(0.25), 10);

    // Far-field first nodal ray (m = 0.5) cancels near zero
    const nodeAng = fringeAngleRad(0.5, d, lam);
    const farX = 600 * Math.cos(nodeAng);
    const farY = 600 * Math.sin(nodeAng);
    expect(Math.abs(rippleField(farX, farY, 0.12, d, lam, v))).toBeLessThan(0.03);
  });

  it('draws deterministically with zero NaN across 30 timestamps and respects min font size', () => {
    expect(rippleTank.name).toBe('ripple-tank');
    expect(SURFACE_KINDS).toContain(rippleTank.surface);
    expect(rippleTank.title.trim().split(/\s+/).length).toBeLessThanOrEqual(5);

    const a = createRecordingCtx();
    const mid = createRecordingCtx();
    const b = createRecordingCtx();
    rippleTank.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 6.4 });
    rippleTank.draw({ ctx: mid.asCanvasCtx(), width: 1920, height: 1080, t: 19.2 });
    rippleTank.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 6.4 });
    expect(b.calls).toEqual(a.calls);

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * rippleTank.duration;
      const rec = createRecordingCtx();
      rippleTank.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }
  });
});
