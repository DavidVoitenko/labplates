import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  SEA_LEVEL_PRESSURE_HPA,
  altitudeFromPressure,
  ascentAltitude,
  barometer,
  pressureAtAltitude,
} from '../../src/plates/barometer';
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

describe('barometer physics and rendering', () => {
  it('matches International Standard Atmosphere values and inverts altitude exactly', () => {
    expect(pressureAtAltitude(0)).toBeCloseTo(SEA_LEVEL_PRESSURE_HPA, 6);
    expect(pressureAtAltitude(1000)).toBeCloseTo(898.75, 1);
    expect(pressureAtAltitude(4000)).toBeCloseTo(616.4, 1);

    for (const alt of [0, 500, 1800, 3200, 4500]) {
      const p = pressureAtAltitude(alt);
      expect(altitudeFromPressure(p)).toBeCloseTo(alt, 4);
    }
  });

  it('produces a strictly increasing mountain ascent and decreasing pressure', () => {
    expect(ascentAltitude(0, 20, 4000)).toBeCloseTo(0, 10);
    expect(ascentAltitude(20, 20, 4000)).toBeCloseTo(4000, 10);
    let prevAlt = -1;
    let prevP = Infinity;
    for (let i = 0; i <= 20; i += 1) {
      const alt = ascentAltitude(i, 20, 4000);
      const p = pressureAtAltitude(alt);
      expect(alt).toBeGreaterThan(prevAlt);
      expect(p).toBeLessThan(prevP);
      prevAlt = alt;
      prevP = p;
    }
  });

  it('renders deterministically across 30 timestamps with finite numbers and >= 26px text', () => {
    const a = createRecordingCtx();
    const b = createRecordingCtx();
    const c = createRecordingCtx();
    barometer.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 9.5 });
    barometer.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 18.0 });
    barometer.draw({ ctx: c.asCanvasCtx(), width: 1920, height: 1080, t: 9.5 });
    expect(c.calls).toEqual(a.calls);

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * barometer.duration;
      const rec = createRecordingCtx();
      barometer.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertFiniteCalls(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const noCap = createRecordingCtx();
    barometer.draw(
      { ctx: noCap.asCanvasCtx(), width: 1920, height: 1080, t: 6 },
      { caption: false },
    );
    const texts = noCap.calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
    expect(texts).not.toContain(barometer.title);
  });
});
