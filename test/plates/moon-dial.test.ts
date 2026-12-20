import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  SYNODIC_MONTH_DAYS,
  illuminatedFraction,
  lunarPhaseAngle,
  lunarPhaseName,
  moonDial,
  terminatorHalfWidth,
} from '../../src/plates/moon-dial';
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

describe('moon-dial physics and rendering', () => {
  it('computes exact synodic phase angles, illuminated fractions, and terminator geometry', () => {
    expect(SYNODIC_MONTH_DAYS).toBeCloseTo(29.53059, 4);

    const newPhi = lunarPhaseAngle(0);
    const q1Phi = lunarPhaseAngle(SYNODIC_MONTH_DAYS * 0.25);
    const fullPhi = lunarPhaseAngle(SYNODIC_MONTH_DAYS * 0.5);
    const q3Phi = lunarPhaseAngle(SYNODIC_MONTH_DAYS * 0.75);

    expect(illuminatedFraction(newPhi)).toBeCloseTo(0, 10);
    expect(illuminatedFraction(q1Phi)).toBeCloseTo(0.5, 10);
    expect(illuminatedFraction(fullPhi)).toBeCloseTo(1, 10);
    expect(illuminatedFraction(q3Phi)).toBeCloseTo(0.5, 10);

    expect(terminatorHalfWidth(q1Phi, 200)).toBeCloseTo(0, 9);
    expect(terminatorHalfWidth(fullPhi, 200)).toBeCloseTo(200, 9);
    expect(terminatorHalfWidth(newPhi, 200)).toBeCloseTo(-200, 9);
    expect(lunarPhaseName(fullPhi)).toBe('FULL MOON');
    expect(lunarPhaseName(q1Phi)).toBe('FIRST QUARTER');
    expect(lunarPhaseAngle(SYNODIC_MONTH_DAYS + 3.2)).toBeCloseTo(lunarPhaseAngle(3.2), 10);
  });

  it('draws deterministically with zero NaN across 30 timestamps and respects min font size', () => {
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * moonDial.duration;
      const rec = createRecordingCtx();
      moonDial.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      expect(rec.calls.length).toBeGreaterThan(80);
      assertFiniteCalls(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    moonDial.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 9.7 });
    moonDial.draw({ ctx: createRecordingCtx().asCanvasCtx(), width: 1920, height: 1080, t: 21.3 });
    moonDial.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 9.7 });
    expect(b.calls).toEqual(a.calls);
  });
});
