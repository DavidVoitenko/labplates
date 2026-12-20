import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  harmonograph,
  harmonographEnvelope,
  harmonographPoint,
} from '../../src/plates/harmonograph';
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

describe('harmonograph physics', () => {
  it('traces an exact unit circle when undamped oscillators are in quadrature', () => {
    const cfg = {
      f1: 1,
      f2: 1,
      f3: 1,
      f4: 1,
      p1: 0,
      p2: 0,
      p3: Math.PI * 0.5,
      p4: Math.PI * 0.5,
      damping: 0,
    };
    for (const s of [0, 0.13, 0.37, 0.82]) {
      const pt = harmonographPoint(s, cfg);
      expect(pt.x * pt.x + pt.y * pt.y).toBeCloseTo(1, 10);
    }
  });

  it('decays exponentially with exact half-life ln(2) / damping', () => {
    const d = 0.025;
    const halfLife = Math.LN2 / d;
    expect(harmonographEnvelope(0, d)).toBeCloseTo(1, 12);
    expect(harmonographEnvelope(halfLife, d)).toBeCloseTo(0.5, 10);
    expect(harmonographEnvelope(halfLife * 2, d)).toBeCloseTo(0.25, 10);

    const cfg = { ...harmonograph.defaults, damping: d };
    const pEarly = harmonographPoint(1, cfg);
    const pLate = harmonographPoint(1 + halfLife * 4, cfg);
    expect(Math.hypot(pLate.x, pLate.y)).toBeLessThan(Math.hypot(pEarly.x, pEarly.y) + 0.1);
  });
});

describe('harmonograph rendering', () => {
  it('uses paper theme on linen-paper and draws deterministically with zero NaN across 30 frames', () => {
    expect(harmonograph.theme).toBe('paper');
    expect(harmonograph.surface).toBe('linen-paper');

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * harmonograph.duration;
      const rec = createRecordingCtx();
      harmonograph.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const first = createRecordingCtx();
    const scratch = createRecordingCtx();
    const second = createRecordingCtx();
    harmonograph.draw({ ctx: first.asCanvasCtx(), width: 1920, height: 1080, t: 16.2 });
    harmonograph.draw({ ctx: scratch.asCanvasCtx(), width: 1920, height: 1080, t: 4.5 });
    harmonograph.draw({ ctx: second.asCanvasCtx(), width: 1920, height: 1080, t: 16.2 });
    expect(second.calls).toEqual(first.calls);
  });
});
