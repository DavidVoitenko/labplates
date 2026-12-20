import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  EARTH_OMEGA,
  SIDEREAL_DAY_SECONDS,
  foucaultAzimuth,
  foucaultPendulum,
  foucaultPeriodHours,
  foucaultPrecessionRate,
} from '../../src/plates/foucault-pendulum';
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

describe('foucault-pendulum physics', () => {
  it('matches Earth sidereal rotation at the poles and stops precessing at the equator', () => {
    expect(foucaultPrecessionRate(0)).toBeCloseTo(0, 12);
    expect(foucaultPeriodHours(0)).toBe(Number.POSITIVE_INFINITY);

    expect(foucaultPrecessionRate(90)).toBeCloseTo(EARTH_OMEGA, 12);
    expect(foucaultPrecessionRate(-90)).toBeCloseTo(-EARTH_OMEGA, 12);
    expect(foucaultPeriodHours(90)).toBeCloseTo(SIDEREAL_DAY_SECONDS / 3600, 6);
  });

  it('computes the Pantheon Paris precession period (~31.79 hours) and sin(lat) scaling', () => {
    const parisPeriod = foucaultPeriodHours(48.846);
    expect(parisPeriod).toBeCloseTo(31.79, 2);

    const fullTurn = foucaultAzimuth(parisPeriod, 48.846);
    expect(fullTurn).toBeCloseTo(Math.PI * 2, 10);

    const thirtyDeg = foucaultPrecessionRate(30);
    expect(thirtyDeg).toBeCloseTo(EARTH_OMEGA * 0.5, 12);
  });
});

describe('foucault-pendulum rendering', () => {
  it('draws deterministically with zero NaN across 30 timestamps and respects font minimums', () => {
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * foucaultPendulum.duration;
      const rec = createRecordingCtx();
      foucaultPendulum.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const first = createRecordingCtx();
    const scratch = createRecordingCtx();
    const second = createRecordingCtx();
    foucaultPendulum.draw({ ctx: first.asCanvasCtx(), width: 1920, height: 1080, t: 13.7 });
    foucaultPendulum.draw({ ctx: scratch.asCanvasCtx(), width: 1920, height: 1080, t: 1.5 });
    foucaultPendulum.draw({ ctx: second.asCanvasCtx(), width: 1920, height: 1080, t: 13.7 });
    expect(second.calls).toEqual(first.calls);
  });
});
