import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  beamArea,
  carriageDistance,
  conservedFlux,
  inverseSquare,
  irradiance,
} from '../../src/plates/inverse-square';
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

describe('inverse-square physics and rendering', () => {
  it('obeys 1/r^2 irradiance, r^2 beam area growth, and radiant flux conservation', () => {
    const I0 = 120;
    const A0 = 1.5;

    expect(irradiance(2, I0)).toBeCloseTo(irradiance(1, I0) / 4, 10);
    expect(irradiance(3, I0)).toBeCloseTo(irradiance(1, I0) / 9, 10);
    expect(beamArea(2, A0)).toBeCloseTo(beamArea(1, A0) * 4, 10);
    expect(beamArea(3, A0)).toBeCloseTo(beamArea(1, A0) * 9, 10);

    for (const r of [0.5, 1, 1.37, 2, 2.65, 3, 4.2]) {
      expect(conservedFlux(r, I0, A0)).toBeCloseTo(I0 * A0, 10);
    }

    const r0 = carriageDistance(0, 24, 1, 3);
    const rEnd = carriageDistance(24, 24, 1, 3);
    expect(r0).toBeCloseTo(rEnd, 10);
    expect(r0).toBeGreaterThanOrEqual(1);
    expect(r0).toBeLessThanOrEqual(3);
  });

  it('draws deterministically with zero NaN across 30 timestamps and respects min font size', () => {
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * inverseSquare.duration;
      const rec = createRecordingCtx();
      inverseSquare.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      expect(rec.calls.length).toBeGreaterThan(80);
      assertFiniteCalls(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    inverseSquare.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 6.5 });
    inverseSquare.draw({
      ctx: createRecordingCtx().asCanvasCtx(),
      width: 1920,
      height: 1080,
      t: 18.2,
    });
    inverseSquare.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 6.5 });
    expect(b.calls).toEqual(a.calls);
  });
});
