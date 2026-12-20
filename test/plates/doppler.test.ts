import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { SURFACE_KINDS } from '../../src/types';
import {
  doppler,
  dopplerFrequency,
  dopplerWavelength,
  retardedTime,
  sourcePositionAt,
} from '../../src/plates/doppler';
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

describe('doppler physics and rendering', () => {
  it('matches classical Doppler shifts, preserves wave speed, and solves exact retarded time', () => {
    const f0 = 440;
    const c = 343;
    const vHalf = c * 0.5;

    // Exact classical approaching, receding, and stationary ratios
    expect(dopplerFrequency(f0, c, vHalf)).toBeCloseTo(880, 9);
    expect(dopplerFrequency(f0, c, -vHalf)).toBeCloseTo(f0 / 1.5, 9);
    expect(dopplerFrequency(f0, c, 0)).toBeCloseTo(f0, 10);

    // Medium wave speed invariance: lambda' * f' === c
    const fObs = dopplerFrequency(f0, c, 120);
    const lamObs = dopplerWavelength(f0, c, 120);
    expect(fObs * lamObs).toBeCloseTo(c, 10);

    // Retarded emission time satisfies c * (t - tau) === |x_obs - x_s(tau)|
    const t = 5.25;
    const obsX = 1682;
    const cPx = 233;
    const tau = retardedTime(t, obsX, 960, 445, 24, cPx);
    expect(tau).toBeLessThanOrEqual(t);
    const sx = sourcePositionAt(tau, 960, 445, 24).x;
    expect(cPx * (t - tau)).toBeCloseTo(Math.abs(obsX - sx), 4);
  });

  it('draws deterministically with zero NaN across 30 timestamps and respects min font size', () => {
    expect(doppler.name).toBe('doppler');
    expect(SURFACE_KINDS).toContain(doppler.surface);
    expect(doppler.title.trim().split(/\s+/).length).toBeLessThanOrEqual(5);

    const a = createRecordingCtx();
    const mid = createRecordingCtx();
    const b = createRecordingCtx();
    doppler.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 4.1 });
    doppler.draw({ ctx: mid.asCanvasCtx(), width: 1920, height: 1080, t: 18.7 });
    doppler.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 4.1 });
    expect(b.calls).toEqual(a.calls);

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * doppler.duration;
      const rec = createRecordingCtx();
      doppler.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }
  });
});
