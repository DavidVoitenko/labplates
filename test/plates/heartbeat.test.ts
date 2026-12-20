import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { SURFACE_KINDS } from '../../src/types';
import { cardiacPeriod, cardiacPhase, ecgVoltage, heartbeat } from '../../src/plates/heartbeat';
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

describe('heartbeat physics (P-QRS-T and cardiac mechanics)', () => {
  it('repeats with exact beat period 60 / bpm and reproduces canonical P-QRS-T extrema', () => {
    const bpm = 72;
    const period = cardiacPeriod(bpm);
    expect(period).toBeCloseTo(60 / 72, 10);
    expect(ecgVoltage(0.23 + period, bpm)).toBeCloseTo(ecgVoltage(0.23, bpm), 10);

    const pWave = ecgVoltage(0.14 * period, bpm);
    const qWave = ecgVoltage(0.258 * period, bpm);
    const rWave = ecgVoltage(0.285 * period, bpm);
    const sWave = ecgVoltage(0.314 * period, bpm);
    const tWave = ecgVoltage(0.525 * period, bpm);
    const base = ecgVoltage(0.85 * period, bpm);

    expect(pWave).toBeGreaterThan(0.12);
    expect(qWave).toBeLessThan(-0.08);
    expect(rWave).toBeGreaterThan(1.1);
    expect(sWave).toBeLessThan(-0.2);
    expect(tWave).toBeGreaterThan(pWave);
    expect(Math.abs(base)).toBeLessThan(0.02);
  });

  it('couples atrial and ventricular contraction to electrical timing and valve states', () => {
    const period = cardiacPeriod(72);
    const atrialPeak = cardiacPhase(0.215 * period, 72);
    const systole = cardiacPhase(0.39 * period, 72);
    const diastole = cardiacPhase(0.82 * period, 72);

    expect(atrialPeak.atrialContraction).toBeGreaterThan(0.95);
    expect(atrialPeak.avValvesOpen).toBe(true);
    expect(systole.ventricularContraction).toBeGreaterThan(0.95);
    expect(systole.avValvesOpen).toBe(false);
    expect(systole.semilunarValvesOpen).toBe(true);
    expect(diastole.ventricularContraction).toBeLessThan(0.02);
    expect(diastole.avValvesOpen).toBe(true);
    expect(diastole.semilunarValvesOpen).toBe(false);
  });
});

describe('heartbeat rendering', () => {
  it('renders deterministically with finite calls and readable text across 30 timestamps', () => {
    expect(SURFACE_KINDS).toContain(heartbeat.surface);
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * heartbeat.duration;
      const rec = createRecordingCtx();
      heartbeat.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertFiniteCalls(rec.calls);
      expect(rec.calls.length).toBeGreaterThan(80);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    heartbeat.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 4.1 });
    heartbeat.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 4.1 });
    expect(b.calls).toEqual(a.calls);
  });
});
