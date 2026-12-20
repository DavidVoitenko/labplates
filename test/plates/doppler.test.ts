import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { SURFACE_KINDS } from '../../src/types';
import {
  doppler,
  dopplerFrequency,
  dopplerWavelength,
  observedFrequencyAt,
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
  it('matches classical Doppler shifts, preserves wave speed, and evaluates frequency at retarded time', () => {
    const f0 = 440;
    const c = 343;
    const vHalf = c * 0.5;

    expect(dopplerFrequency(f0, c, vHalf)).toBeCloseTo(880, 9);
    expect(dopplerFrequency(f0, c, -vHalf)).toBeCloseTo(f0 / 1.5, 9);
    expect(dopplerFrequency(f0, c, 0)).toBeCloseTo(f0, 10);

    const fObs = dopplerFrequency(f0, c, 120);
    const lamObs = dopplerWavelength(f0, c, 120);
    expect(fObs * lamObs).toBeCloseTo(c, 10);

    // Exact retarded emission time satisfies c * (t - tau) === |x_obs - x_s(tau)|
    const t = 5.25;
    const obsX = 1682;
    const centerX = 960;
    const amp = 445;
    const cycleS = 24;
    const mach = 0.5;
    const vMaxPx = amp * ((2 * Math.PI) / cycleS);
    const cPx = vMaxPx / mach;
    const tau = retardedTime(t, obsX, centerX, amp, cycleS, cPx);
    expect(tau).toBeLessThanOrEqual(t);
    const sx = sourcePositionAt(tau, centerX, amp, cycleS).x;
    expect(cPx * (t - tau)).toBeCloseTo(Math.abs(obsX - sx), 6);

    // Exact Doppler identity at retarded time: f_obs(t) = f0 * d(tau)/dt = f0 * c / (c - v_toward(tau))
    const eps = 1e-4;
    const dTauDt =
      (retardedTime(t + eps, obsX, centerX, amp, cycleS, cPx) -
        retardedTime(t - eps, obsX, centerX, amp, cycleS, cPx)) /
      (2 * eps);
    const fRetarded = observedFrequencyAt(t, obsX, centerX, amp, cycleS, cPx, f0, c, mach);
    expect(fRetarded).toBeCloseTo(f0 * dTauDt, 3);

    // Instantaneous source velocity at observer time t gives a significantly different (wrong) frequency
    const vxNowMs = (sourcePositionAt(t, centerX, amp, cycleS).vx / vMaxPx) * mach * c;
    const fInstant = dopplerFrequency(f0, c, vxNowMs);
    expect(Math.abs(fRetarded - fInstant)).toBeGreaterThan(50);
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
