import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  CHLADNI_MODES,
  chladniAmplitude,
  chladniFrequency,
  chladniGradient,
  chladniPlate,
} from '../../src/plates/chladni-plate';
import { createRecordingCtx } from '../mock-ctx';

function assertAllFinite(calls: readonly { op: string; args: readonly unknown[] }[]): void {
  for (const call of calls) {
    for (const arg of call.args) {
      if (typeof arg === 'number') {
        expect(Number.isFinite(arg), `non-finite argument in ${call.op}`).toBe(true);
      }
    }
  }
}

describe('chladni-plate physics', () => {
  it('steps through ascending cosine-product modal frequencies f0 * (m^2 + n^2) and states the approximation', () => {
    const freqs = CHLADNI_MODES.map((mode) => chladniFrequency(mode.m, mode.n, 34));
    expect(freqs[0]).toBe(170);
    expect(freqs[4]).toBe(1156);
    for (let i = 1; i < freqs.length; i += 1) {
      expect(freqs[i]).toBeGreaterThan(freqs[i - 1]);
    }
    expect(chladniPlate.about.toLowerCase()).toContain('approximation');
  });

  it('satisfies center clamp nodal condition, symmetry, and zero normal edge slope', () => {
    for (const mode of CHLADNI_MODES) {
      expect(chladniAmplitude(0.5, 0.5, mode)).toBeCloseTo(0, 12);
      expect(chladniGradient(0, 0.37, mode).x).toBeCloseTo(0, 12);
      expect(chladniGradient(1, 0.37, mode).x).toBeCloseTo(0, 12);
      expect(chladniGradient(0.41, 0, mode).y).toBeCloseTo(0, 12);
      if (mode.sign === -1) {
        expect(chladniAmplitude(0.28, 0.28, mode)).toBeCloseTo(0, 12);
      } else {
        expect(chladniAmplitude(0.23, 0.71, mode)).toBeCloseTo(
          chladniAmplitude(0.71, 0.23, mode),
          12,
        );
      }
    }
  });
});

describe('chladni-plate rendering', () => {
  it('draws deterministically with zero NaN across 30 timestamps and respects font minimums', () => {
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * chladniPlate.duration;
      const rec = createRecordingCtx();
      chladniPlate.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const first = createRecordingCtx();
    const scratch = createRecordingCtx();
    const second = createRecordingCtx();
    chladniPlate.draw({ ctx: first.asCanvasCtx(), width: 1920, height: 1080, t: 19.4 });
    chladniPlate.draw({ ctx: scratch.asCanvasCtx(), width: 1920, height: 1080, t: 3.1 });
    chladniPlate.draw({ ctx: second.asCanvasCtx(), width: 1920, height: 1080, t: 19.4 });
    expect(second.calls).toEqual(first.calls);
  });
});
