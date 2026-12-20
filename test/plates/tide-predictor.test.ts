import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  KELVIN_CONSTITUENTS,
  constituentDisplacement,
  springNeapPeriodHours,
  tideHeight,
  tidePredictor,
} from '../../src/plates/tide-predictor';
import { createRecordingCtx } from '../mock-ctx';

function assertFiniteCalls(calls: readonly { op: string; args: readonly unknown[] }[]): void {
  for (const call of calls) {
    for (const arg of call.args) {
      if (typeof arg === 'number') {
        expect(Number.isFinite(arg), `non-finite arg in ${call.op}`).toBe(true);
      }
    }
  }
}

describe('tide-predictor physics and rendering', () => {
  it('uses real astronomical constituent periods and computes exact spring-neap beat', () => {
    const m2Period = 360 / KELVIN_CONSTITUENTS[0].speedDegPerHr;
    const s2Period = 360 / KELVIN_CONSTITUENTS[1].speedDegPerHr;
    const k1Period = 360 / KELVIN_CONSTITUENTS[3].speedDegPerHr;
    const o1Period = 360 / KELVIN_CONSTITUENTS[4].speedDegPerHr;

    expect(m2Period).toBeCloseTo(12.4206, 3);
    expect(s2Period).toBeCloseTo(12.0, 6);
    expect(k1Period).toBeCloseTo(23.9345, 3);
    expect(o1Period).toBeCloseTo(25.8193, 3);
    expect(springNeapPeriodHours() / 24).toBeCloseTo(14.765, 2);

    // Superposition bound and exact in-phase sum
    const maxAmp = KELVIN_CONSTITUENTS.reduce((acc, c) => acc + c.amplitude, 0);
    const zeroPhase = KELVIN_CONSTITUENTS.map((c) => ({ ...c, phaseDeg: 0 }));
    expect(tideHeight(0, zeroPhase)).toBeCloseTo(maxAmp, 10);

    for (let h = 0; h < 200; h += 7) {
      const sum = KELVIN_CONSTITUENTS.reduce((acc, c) => acc + constituentDisplacement(c, h), 0);
      expect(tideHeight(h)).toBeCloseTo(sum, 10);
      expect(Math.abs(tideHeight(h))).toBeLessThanOrEqual(maxAmp + 1e-9);
    }
  });

  it('draws deterministically with zero NaN across 30 timestamps and respects min font size', () => {
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * tidePredictor.duration;
      const rec = createRecordingCtx();
      tidePredictor.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      expect(rec.calls.length).toBeGreaterThan(80);
      assertFiniteCalls(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    tidePredictor.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 14.2 });
    tidePredictor.draw({
      ctx: createRecordingCtx().asCanvasCtx(),
      width: 1920,
      height: 1080,
      t: 26.8,
    });
    tidePredictor.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 14.2 });
    expect(b.calls).toEqual(a.calls);
  });
});
