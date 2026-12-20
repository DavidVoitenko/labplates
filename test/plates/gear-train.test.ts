import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  GEAR_STAGES,
  compoundTrainRatio,
  computeGearTrain,
  gearPitchRadius,
  gearTrain,
  involuteGearPoints,
  meshingAngle,
} from '../../src/plates/gear-train';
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

describe('gear-train plate', () => {
  it('enforces exact pitch-circle tangency, 1:27 speed ratio, and involute tooth meshing', () => {
    expect(compoundTrainRatio(GEAR_STAGES)).toBeCloseTo(-27, 10);

    const kin = computeGearTrain(3.2, 0.25, GEAR_STAGES);
    expect(kin.omegas[3] / kin.omegas[0]).toBeCloseTo(-27, 10);

    for (let i = 0; i < GEAR_STAGES.length; i += 1) {
      const s = GEAR_STAGES[i];
      const cA = kin.centers[i];
      const cB = kin.centers[i + 1];
      const dist = Math.hypot(cB.x - cA.x, cB.y - cA.y);
      const expected = gearPitchRadius(s.z1, s.modulePx) + gearPitchRadius(s.z2, s.modulePx);
      expect(dist).toBeCloseTo(expected, 10);
    }

    // Tooth 0 of gear 1 at pitch point (beta = 0, theta1 = 0) meets valley midpoint of gear 2 at pi
    const theta2 = meshingAngle(0, 36, 12, 0);
    expect(theta2).toBeCloseTo(Math.PI - Math.PI / 12, 10);

    // Involute profile spans between root and tip radii
    const pts = involuteGearPoints(24, 10);
    expect(pts.length).toBeGreaterThan(24 * 8);
    const radii = pts.map((p) => Math.hypot(p.x, p.y));
    expect(Math.max(...radii)).toBeCloseTo(120 + 9.2, 4);
    expect(Math.min(...radii)).toBeCloseTo(120 - 11.5, 4);
  });

  it('draws deterministically with zero NaN across 30 timestamps and text >= 26px', () => {
    expect(gearTrain.name).toBe('gear-train');
    expect(gearTrain.surface).toBe('walnut');

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * gearTrain.duration;
      const rec = createRecordingCtx();
      gearTrain.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      expect(rec.calls.length).toBeGreaterThan(50);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    gearTrain.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 9.4 });
    gearTrain.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 9.4 });
    expect(b.calls).toEqual(a.calls);
  });
});
