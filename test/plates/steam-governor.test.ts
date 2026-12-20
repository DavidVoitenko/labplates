import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  GOVERNOR_GRAVITY,
  GOVERNOR_MAX_ANGLE,
  GOVERNOR_MIN_ANGLE,
  governorAngle,
  governorCriticalOmega,
  governorKinematics,
  steamGovernor,
  throttleOpening,
} from '../../src/plates/steam-governor';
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

describe('steam-governor plate', () => {
  it('obeys cos(theta) = g / (omega^2 * L) and closes throttle as speed rises', () => {
    const L = 0.3;
    const wc = governorCriticalOmega(L, GOVERNOR_GRAVITY);
    expect(wc).toBeCloseTo(Math.sqrt(GOVERNOR_GRAVITY / L), 10);
    expect(governorAngle(wc * 0.8, L)).toBe(GOVERNOR_MIN_ANGLE);

    const wMid = 8.0;
    const theta = governorAngle(wMid, L, GOVERNOR_GRAVITY);
    expect(Math.cos(theta)).toBeCloseTo(GOVERNOR_GRAVITY / (wMid * wMid * L), 10);

    const thetaLow = governorAngle(6.4, L);
    const thetaHigh = governorAngle(9.4, L);
    expect(thetaHigh).toBeGreaterThan(thetaLow);
    expect(throttleOpening(GOVERNOR_MIN_ANGLE)).toBeCloseTo(1, 10);
    expect(throttleOpening(GOVERNOR_MAX_ANGLE)).toBeCloseTo(0, 10);
    expect(throttleOpening(thetaHigh)).toBeLessThan(throttleOpening(thetaLow));

    const dt = 1e-4;
    const k0 = governorKinematics(4.2, steamGovernor.defaults);
    const k1 = governorKinematics(4.2 + dt, steamGovernor.defaults);
    expect((k1.spinAngle - k0.spinAngle) / dt).toBeCloseTo(k0.omega, 3);
  });

  it('uses a neutral serial plaque and draws deterministically with text >= 26px', () => {
    expect(steamGovernor.name).toBe('steam-governor');
    expect(steamGovernor.surface).toBe('brushed-steel');

    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * steamGovernor.duration;
      const rec = createRecordingCtx();
      steamGovernor.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      expect(rec.calls.length).toBeGreaterThan(40);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    const mid = createRecordingCtx();
    steamGovernor.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 7.5 });
    steamGovernor.draw({ ctx: mid.asCanvasCtx(), width: 1920, height: 1080, t: 19.2 });
    steamGovernor.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 7.5 });
    expect(b.calls).toEqual(a.calls);

    const texts = a.calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0] ?? ''));
    expect(texts).toContain('No. 14');
    expect(texts).not.toContain('BOULTON & WATT');
  });
});
