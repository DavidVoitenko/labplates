import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  decayConstant,
  decayGrid,
  expectedRemaining,
  remainingCount,
  sampleDecayTimes,
} from '../../src/plates/decay-grid';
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

describe('decay-grid physics and rendering', () => {
  it('obeys exact half-life decay law and decay constant identity', () => {
    const tHalf = 5;
    expect(decayConstant(tHalf) * tHalf).toBeCloseTo(Math.LN2, 12);
    expect(expectedRemaining(256, 0, tHalf)).toBeCloseTo(256, 10);
    expect(expectedRemaining(256, tHalf, tHalf)).toBeCloseTo(128, 10);
    expect(expectedRemaining(256, 2 * tHalf, tHalf)).toBeCloseTo(64, 10);
    expect(expectedRemaining(256, 3 * tHalf, tHalf)).toBeCloseTo(32, 10);
  });

  it('samples exponential decay times matching theoretical half-life and mean lifetime', () => {
    const tHalf = 5;
    const sample = sampleDecayTimes(2000, tHalf, 109);
    expect(sample).toEqual(sampleDecayTimes(2000, tHalf, 109));
    expect(remainingCount(sample, 0)).toBe(2000);
    expect(remainingCount(sample, tHalf) / 2000).toBeCloseTo(0.5, 1);

    const mean = sample.reduce((acc, v) => acc + v, 0) / sample.length;
    const expectedMean = tHalf / Math.LN2;
    expect(Math.abs(mean - expectedMean) / expectedMean).toBeLessThan(0.05);
  });

  it('renders deterministically across 30 timestamps with finite numbers and >= 26px text', () => {
    const a = createRecordingCtx();
    const b = createRecordingCtx();
    const c = createRecordingCtx();
    decayGrid.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 7.5 });
    decayGrid.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 16.0 });
    decayGrid.draw({ ctx: c.asCanvasCtx(), width: 1920, height: 1080, t: 7.5 });
    expect(c.calls).toEqual(a.calls);

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * decayGrid.duration;
      const rec = createRecordingCtx();
      decayGrid.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertFiniteCalls(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const noCap = createRecordingCtx();
    decayGrid.draw(
      { ctx: noCap.asCanvasCtx(), width: 1920, height: 1080, t: 4 },
      { caption: false },
    );
    const texts = noCap.calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
    expect(texts).not.toContain(decayGrid.title);
  });
});
