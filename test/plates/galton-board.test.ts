import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  binomialCoeff,
  binomialProbability,
  galtonBoard,
  galtonPathTable,
} from '../../src/plates/galton-board';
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

describe('galton-board physics and rendering', () => {
  it('computes exact binomial coefficients and normalized distribution moments', () => {
    expect(binomialCoeff(10, 0)).toBe(1);
    expect(binomialCoeff(10, 5)).toBe(252);
    expect(binomialCoeff(10, 3)).toBe(binomialCoeff(10, 7));

    const n = 10;
    const p = 0.5;
    let sum = 0;
    let mean = 0;
    let secondMoment = 0;
    for (let k = 0; k <= n; k += 1) {
      const pk = binomialProbability(n, k, p);
      sum += pk;
      mean += k * pk;
      secondMoment += k * k * pk;
    }
    expect(sum).toBeCloseTo(1, 12);
    expect(mean).toBeCloseTo(n * p, 12);
    expect(secondMoment - mean * mean).toBeCloseTo(n * p * (1 - p), 12);
  });

  it('builds a deterministic path table where each bin equals right-turn count', () => {
    const a = galtonPathTable(10, 200, 42, 0.5);
    const b = galtonPathTable(10, 200, 42, 0.5);
    expect(a).toEqual(b);
    expect(a).toHaveLength(200);
    for (const bead of a) {
      const rightTurns = bead.turns.filter((d) => d === 1).length;
      expect(bead.bin).toBe(rightTurns);
    }
  });

  it('renders deterministically across 30 timestamps with finite numbers and >= 26px text', () => {
    const first = createRecordingCtx();
    const mid = createRecordingCtx();
    const repeat = createRecordingCtx();
    galtonBoard.draw({ ctx: first.asCanvasCtx(), width: 1920, height: 1080, t: 6.4 });
    galtonBoard.draw({ ctx: mid.asCanvasCtx(), width: 1920, height: 1080, t: 15.2 });
    galtonBoard.draw({ ctx: repeat.asCanvasCtx(), width: 1920, height: 1080, t: 6.4 });
    expect(repeat.calls).toEqual(first.calls);

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * galtonBoard.duration;
      const rec = createRecordingCtx();
      galtonBoard.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertFiniteCalls(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const noCap = createRecordingCtx();
    galtonBoard.draw(
      { ctx: noCap.asCanvasCtx(), width: 1920, height: 1080, t: 5 },
      { caption: false },
    );
    const texts = noCap.calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
    expect(texts).not.toContain(galtonBoard.title);
  });
});
