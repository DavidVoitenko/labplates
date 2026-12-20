import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  logScaleFraction,
  slideRule,
  slideRuleDemoAt,
  slideRuleReading,
} from '../../src/plates/slide-rule';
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

describe('slide-rule plate', () => {
  it('never jumps between indexes during the default demo', () => {
    let previous = slideRuleDemoAt(0, slideRule.defaults).slideFrac;
    for (let frame = 1; frame < 24 * 30; frame += 1) {
      const reading = slideRuleDemoAt(frame / 30, slideRule.defaults);
      expect(reading.usesRightIndex).toBe(false);
      expect(Math.abs(reading.slideFrac - previous)).toBeLessThan(0.01);
      previous = reading.slideFrac;
    }
  });

  it('computes exact base-10 logarithmic positions for left-index and right-index products', () => {
    expect(logScaleFraction(1, 1)).toBeCloseTo(0, 10);
    expect(logScaleFraction(10, 1)).toBeCloseTo(1, 10);
    expect(logScaleFraction(10, 2)).toBeCloseTo(0.5, 10);

    const r1 = slideRuleReading(2.4, 3.5);
    expect(r1.usesRightIndex).toBe(false);
    expect(r1.product).toBeCloseTo(8.4, 10);
    expect(r1.cursorFrac).toBeCloseTo(Math.log10(8.4), 10);
    expect(r1.slideFrac + logScaleFraction(3.5, 1)).toBeCloseTo(r1.cursorFrac, 10);

    const r2 = slideRuleReading(4.0, 3.5);
    expect(r2.usesRightIndex).toBe(true);
    expect(r2.product).toBeCloseTo(14.0, 10);
    expect(r2.dReadout).toBeCloseTo(1.4, 10);
    expect(r2.cursorFrac).toBeCloseTo(Math.log10(1.4), 10);

    const demoEnd = slideRuleDemoAt(23.99, slideRule.defaults);
    expect(demoEnd.product).toBeCloseTo(8.0, 1);
  });

  it('draws deterministically with enlarged result typography and text >= 26px', () => {
    expect(slideRule.name).toBe('slide-rule');
    expect(slideRule.theme).toBe('paper');
    expect(slideRule.surface).toBe('linen-paper');

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * slideRule.duration;
      const rec = createRecordingCtx();
      slideRule.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      expect(rec.calls.length).toBeGreaterThan(50);
      expect(Math.max(...rec.textFontSizes)).toBeGreaterThanOrEqual(48);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    slideRule.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 10.5 });
    slideRule.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 10.5 });
    expect(b.calls).toEqual(a.calls);
  });
});
