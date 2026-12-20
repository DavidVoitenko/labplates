import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  DAYS_PER_YEAR,
  INNER_PLANETS,
  SOLAR_MU_AU,
  keplerPeriodYears,
  orbitalState,
  orrery,
  solveKepler,
} from '../../src/plates/orrery';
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

describe('orrery physics and rendering', () => {
  it('obeys Kepler third law and matches real inner planet sidereal periods', () => {
    const mercuryDays = keplerPeriodYears(INNER_PLANETS[0].semiMajorAU) * DAYS_PER_YEAR;
    const venusDays = keplerPeriodYears(INNER_PLANETS[1].semiMajorAU) * DAYS_PER_YEAR;
    const earthDays = keplerPeriodYears(INNER_PLANETS[2].semiMajorAU) * DAYS_PER_YEAR;
    const marsDays = keplerPeriodYears(INNER_PLANETS[3].semiMajorAU) * DAYS_PER_YEAR;

    expect(mercuryDays).toBeCloseTo(87.97, 1);
    expect(venusDays).toBeCloseTo(224.7, 1);
    expect(earthDays).toBeCloseTo(365.26, 1);
    expect(marsDays).toBeCloseTo(686.98, 1);

    for (const p of INNER_PLANETS) {
      const T = keplerPeriodYears(p.semiMajorAU);
      expect(T * T).toBeCloseTo(p.semiMajorAU ** 3, 10);
    }
  });

  it('solves Kepler equation accurately and conserves specific orbital energy', () => {
    const mercury = INNER_PLANETS[0];
    const expectedEnergy = -SOLAR_MU_AU / (2 * mercury.semiMajorAU);

    for (let i = 0; i < 12; i += 1) {
      const tYr = (i / 12) * keplerPeriodYears(mercury.semiMajorAU);
      const M = (i / 12) * Math.PI * 2;
      const E = solveKepler(M, mercury.eccentricity);
      expect(E - mercury.eccentricity * Math.sin(E)).toBeCloseTo(M, 11);

      const st = orbitalState(mercury.semiMajorAU, mercury.eccentricity, 0.5, tYr, 0);
      const energy = 0.5 * st.speedAU * st.speedAU - SOLAR_MU_AU / st.r;
      expect(energy).toBeCloseTo(expectedEnergy, 8);
    }

    const peri = orbitalState(mercury.semiMajorAU, mercury.eccentricity, 0, 0, 0);
    const aph = orbitalState(
      mercury.semiMajorAU,
      mercury.eccentricity,
      0,
      keplerPeriodYears(mercury.semiMajorAU) * 0.5,
      0,
    );
    expect(peri.r).toBeCloseTo(mercury.semiMajorAU * (1 - mercury.eccentricity), 10);
    expect(aph.r).toBeCloseTo(mercury.semiMajorAU * (1 + mercury.eccentricity), 10);
  });

  it('draws deterministically with zero NaN across 30 timestamps and respects min font size', () => {
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * orrery.duration;
      const rec = createRecordingCtx();
      orrery.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      expect(rec.calls.length).toBeGreaterThan(80);
      assertFiniteCalls(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    orrery.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 11.4 });
    orrery.draw({ ctx: createRecordingCtx().asCanvasCtx(), width: 1920, height: 1080, t: 23.1 });
    orrery.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 11.4 });
    expect(b.calls).toEqual(a.calls);
  });
});
