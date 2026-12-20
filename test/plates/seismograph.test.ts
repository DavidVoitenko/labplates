import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  DEFAULT_VP_KM_S,
  DEFAULT_VS_KM_S,
  seismogramSignal,
  seismograph,
  waveArrivalTimes,
} from '../../src/plates/seismograph';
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

function peakAbs(start: number, end: number, pTime: number, sTime: number): number {
  let best = 0;
  for (let i = 0; i <= 200; i += 1) {
    const t = start + (i / 200) * (end - start);
    best = Math.max(best, Math.abs(seismogramSignal(t, pTime, sTime)));
  }
  return best;
}

describe('seismograph physics and rendering', () => {
  it('computes P and S arrivals and recovers epicentral distance from S-P lag', () => {
    const dist = 42;
    const arrivals = waveArrivalTimes(dist, DEFAULT_VP_KM_S, DEFAULT_VS_KM_S);
    expect(arrivals.pArrival).toBeCloseTo(7.0, 10);
    expect(arrivals.sArrival).toBeCloseTo(12.0, 10);
    expect(arrivals.lag).toBeCloseTo(5.0, 10);

    const recovered = arrivals.lag / (1 / DEFAULT_VS_KM_S - 1 / DEFAULT_VP_KM_S);
    expect(recovered).toBeCloseTo(dist, 10);
  });

  it('orders background, P-wave, and S-wave amplitudes realistically and decays afterward', () => {
    const bgPeak = peakAbs(0, 6.9, 7.0, 12.0);
    const pPeak = peakAbs(7.0, 11.9, 7.0, 12.0);
    const sPeak = peakAbs(12.0, 17.0, 7.0, 12.0);
    const latePeak = peakAbs(45.0, 50.0, 7.0, 12.0);

    expect(bgPeak).toBeLessThan(0.06);
    expect(pPeak).toBeGreaterThan(bgPeak * 5);
    expect(sPeak).toBeGreaterThan(pPeak * 2);
    expect(latePeak).toBeLessThan(0.08);
  });

  it('renders deterministically across 30 timestamps with finite numbers and >= 26px text', () => {
    const a = createRecordingCtx();
    const b = createRecordingCtx();
    const c = createRecordingCtx();
    seismograph.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 8.2 });
    seismograph.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 2.1 });
    seismograph.draw({ ctx: c.asCanvasCtx(), width: 1920, height: 1080, t: 8.2 });
    expect(c.calls).toEqual(a.calls);

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * seismograph.duration;
      const rec = createRecordingCtx();
      seismograph.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertFiniteCalls(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const noCap = createRecordingCtx();
    seismograph.draw(
      { ctx: noCap.asCanvasCtx(), width: 1920, height: 1080, t: 9 },
      { caption: false },
    );
    const texts = noCap.calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
    expect(texts).not.toContain(seismograph.title);
  });
});
