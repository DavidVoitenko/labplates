import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { SURFACE_KINDS } from '../../src/types';
import {
  BALMER_LINES,
  HC_EV_NM,
  airRefractiveIndex,
  balmerPhotonEnergyEv,
  balmerVacuumWavelengthNm,
  balmerWavelengthNm,
  hydrogenEnergyEv,
  hydrogenLines,
} from '../../src/plates/hydrogen-lines';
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

describe('hydrogen-lines Balmer physics and rendering', () => {
  it('matches NIST Balmer vacuum and Edlen standard-air wavelengths and conserves ΔE = hc / λ_vac', () => {
    // NIST vacuum wavelengths (nm)
    expect(balmerVacuumWavelengthNm(3)).toBeCloseTo(656.47, 1);
    expect(balmerVacuumWavelengthNm(4)).toBeCloseTo(486.27, 1);
    expect(balmerVacuumWavelengthNm(5)).toBeCloseTo(434.17, 1);
    expect(balmerVacuumWavelengthNm(6)).toBeCloseTo(410.29, 1);

    // Edlen (1966) standard dry air (15 °C, 101325 Pa) refractive index dispersion
    expect(airRefractiveIndex(656.47)).toBeCloseTo(1.0002762, 6);
    expect(airRefractiveIndex(410.29)).toBeCloseTo(1.0002821, 6);
    expect(airRefractiveIndex(410.29)).toBeGreaterThan(airRefractiveIndex(656.47));

    // NIST standard-air wavelengths (nm)
    expect(balmerWavelengthNm(3)).toBeCloseTo(656.28, 1);
    expect(balmerWavelengthNm(4)).toBeCloseTo(486.13, 1);
    expect(balmerWavelengthNm(5)).toBeCloseTo(434.05, 1);
    expect(balmerWavelengthNm(6)).toBeCloseTo(410.17, 1);
    expect(balmerWavelengthNm(7)).toBeCloseTo(397.01, 1);

    expect(hydrogenEnergyEv(1)).toBeCloseTo(-13.598, 2);
    expect(hydrogenEnergyEv(2)).toBeCloseTo(-3.4, 2);

    for (const line of BALMER_LINES) {
      const lamVac = balmerVacuumWavelengthNm(line.nUpper);
      expect(line.wavelengthNm).toBeCloseTo(lamVac / airRefractiveIndex(lamVac), 10);
      expect(balmerPhotonEnergyEv(line.nUpper)).toBeCloseTo(HC_EV_NM / lamVac, 6);
    }
  });

  it('draws deterministically with zero NaN across 30 timestamps and respects min font size', () => {
    expect(hydrogenLines.name).toBe('hydrogen-lines');
    expect(SURFACE_KINDS).toContain(hydrogenLines.surface);
    expect(hydrogenLines.title.trim().split(/\s+/).length).toBeLessThanOrEqual(5);

    const a = createRecordingCtx();
    const mid = createRecordingCtx();
    const b = createRecordingCtx();
    hydrogenLines.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 5.5 });
    hydrogenLines.draw({ ctx: mid.asCanvasCtx(), width: 1920, height: 1080, t: 20.1 });
    hydrogenLines.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 5.5 });
    expect(b.calls).toEqual(a.calls);

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * hydrogenLines.duration;
      const rec = createRecordingCtx();
      hydrogenLines.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }
  });
});
