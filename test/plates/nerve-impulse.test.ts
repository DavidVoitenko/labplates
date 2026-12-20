import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { SURFACE_KINDS } from '../../src/types';
import {
  hodgkinHuxleyRestState,
  hodgkinHuxleyStep,
  nerveImpulse,
  simulateHodgkinHuxley,
} from '../../src/plates/nerve-impulse';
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

describe('nerve-impulse physics (Hodgkin-Huxley)', () => {
  it('holds resting membrane potential near -65 mV without external stimulus', () => {
    let st = hodgkinHuxleyRestState();
    for (let i = 0; i < 400; i += 1) {
      st = hodgkinHuxleyStep(st, 0, 0.025);
    }
    expect(st.v).toBeGreaterThan(-65.5);
    expect(st.v).toBeLessThan(-64.5);
    expect(st.m).toBeGreaterThan(0);
    expect(st.h).toBeLessThan(1);
    expect(st.n).toBeGreaterThan(0);
  });

  it('exhibits all-or-none spike peak, hyperpolarization undershoot, and delayed K+ conductance', () => {
    const sub = simulateHodgkinHuxley(18, 0.025, 2, 1.5, 1.0);
    const supra = simulateHodgkinHuxley(22, 0.025, 18, 1.5, 1.0);

    let subPeak = -Infinity;
    for (let i = 0; i < sub.v.length; i += 1) subPeak = Math.max(subPeak, sub.v[i]);
    expect(subPeak).toBeLessThan(-45);

    let peakV = -Infinity;
    let minV = Infinity;
    let peakNaIdx = 0;
    let peakKIdx = 0;
    for (let i = 0; i < supra.v.length; i += 1) {
      if (supra.v[i] > peakV) peakV = supra.v[i];
      if (supra.v[i] < minV) minV = supra.v[i];
      if (supra.gNa[i] > supra.gNa[peakNaIdx]) peakNaIdx = i;
      if (supra.gK[i] > supra.gK[peakKIdx]) peakKIdx = i;
      expect(supra.m[i]).toBeGreaterThanOrEqual(0);
      expect(supra.m[i]).toBeLessThanOrEqual(1);
    }
    expect(peakV).toBeGreaterThan(25);
    expect(minV).toBeLessThan(-72);
    expect(peakKIdx).toBeGreaterThan(peakNaIdx);
    expect(supra.v[supra.v.length - 1]).toBeCloseTo(-65, 0);
  });
});

describe('nerve-impulse rendering', () => {
  it('renders deterministically with finite calls and readable text across 30 timestamps', () => {
    expect(SURFACE_KINDS).toContain(nerveImpulse.surface);
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * nerveImpulse.duration;
      const rec = createRecordingCtx();
      nerveImpulse.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertFiniteCalls(rec.calls);
      expect(rec.calls.length).toBeGreaterThan(100);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    nerveImpulse.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 5.4 });
    nerveImpulse.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 5.4 });
    expect(b.calls).toEqual(a.calls);
  });
});
