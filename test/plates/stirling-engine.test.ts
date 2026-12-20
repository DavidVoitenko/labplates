import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { TAU } from '../../src/core/math';
import {
  sliderCrankDistance,
  stirlingCycleWork,
  stirlingEngine,
  stirlingState,
} from '../../src/plates/stirling-engine';
import { createRecordingCtx } from '../mock-ctx';

function assertAllFinite(calls: readonly { op: string; args: readonly unknown[] }[]): void {
  for (const call of calls) {
    for (const arg of call.args) {
      if (typeof arg === 'number') {
        expect(Number.isFinite(arg), `non-finite arg in ${call.op}`).toBe(true);
      }
    }
  }
}

describe('stirling-engine plate', () => {
  it('models 90-degree phase lag, positive net cycle work, and zero work when Th = Tc', () => {
    const cfg = stirlingEngine.defaults;
    const s0 = stirlingState(0, cfg);
    const sQuarter = stirlingState(Math.PI * 0.5, cfg);
    const sFull = stirlingState(TAU, cfg);

    expect(s0.hotStroke01).toBeCloseTo(0, 10);
    expect(s0.coldStroke01).toBeCloseTo(0.5, 10);
    expect(sQuarter.coldStroke01).toBeCloseTo(0, 10);
    expect(sFull.pressure).toBeCloseTo(s0.pressure, 10);
    expect(sFull.vTotal).toBeCloseTo(s0.vTotal, 10);

    const work = stirlingCycleWork(cfg, 360);
    expect(work).toBeGreaterThan(50);

    const isothermalWork = stirlingCycleWork({ ...cfg, hotTemp: 300, coldTemp: 300 }, 360);
    expect(Math.abs(isothermalWork)).toBeLessThan(1e-6);

    expect(sliderCrankDistance(0, 68, 250)).toBeCloseTo(318, 10);
    expect(sliderCrankDistance(Math.PI, 68, 250)).toBeCloseTo(182, 10);
  });

  it('draws deterministically with zero NaN across 30 timestamps and text >= 26px', () => {
    expect(stirlingEngine.name).toBe('stirling-engine');
    expect(stirlingEngine.surface).toBe('slate');

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * stirlingEngine.duration;
      const rec = createRecordingCtx();
      stirlingEngine.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      expect(rec.calls.length).toBeGreaterThan(50);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    stirlingEngine.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 6.1 });
    stirlingEngine.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 6.1 });
    expect(b.calls).toEqual(a.calls);
  });
});
