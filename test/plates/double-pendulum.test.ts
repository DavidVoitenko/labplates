import { describe, expect, it } from 'vitest';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import {
  doublePendulum,
  doublePendulumEnergy,
  rk4Step,
  type DoublePendulumParams,
  type DoublePendulumState,
} from '../../src/plates/double-pendulum';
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

describe('double-pendulum physics', () => {
  it('conserves total mechanical energy under RK4 over chaotic motion', () => {
    const params: DoublePendulumParams = { m1: 1, m2: 1, l1: 0.36, l2: 0.36, gravity: 9.80665 };
    let state: DoublePendulumState = { theta1: 2.28, omega1: 0, theta2: 2.74, omega2: 0 };
    const e0 = doublePendulumEnergy(state, params);

    for (let i = 0; i < 4000; i += 1) {
      state = rk4Step(state, params, 0.0025);
    }
    const e1 = doublePendulumEnergy(state, params);
    expect(Math.abs(e1 - e0) / Math.max(1, Math.abs(e0))).toBeLessThan(1e-4);
  });

  it('reproduces the small-angle simple pendulum period T = 2*pi*sqrt(L/g) when m2 << m1', () => {
    const params: DoublePendulumParams = { m1: 1, m2: 1e-9, l1: 1, l2: 1, gravity: 9.80665 };
    const period = 2 * Math.PI * Math.sqrt(params.l1 / params.gravity);
    const steps = 1000;
    const dt = period / steps;
    let state: DoublePendulumState = { theta1: 0.01, omega1: 0, theta2: 0, omega2: 0 };

    for (let i = 0; i < steps / 2; i += 1) state = rk4Step(state, params, dt);
    expect(state.theta1).toBeCloseTo(-0.01, 4);

    for (let i = 0; i < steps / 2; i += 1) state = rk4Step(state, params, dt);
    expect(state.theta1).toBeCloseTo(0.01, 4);
  });

  it('diverges chaotically from a 0.001 degree initial offset', () => {
    const params: DoublePendulumParams = { m1: 1, m2: 1, l1: 0.36, l2: 0.36, gravity: 9.80665 };
    let a: DoublePendulumState = { theta1: 2.28, omega1: 0, theta2: 2.74, omega2: 0 };
    let b: DoublePendulumState = {
      theta1: 2.28 + (0.001 * Math.PI) / 180,
      omega1: 0,
      theta2: 2.74,
      omega2: 0,
    };

    for (let i = 0; i < 400; i += 1) {
      a = rk4Step(a, params, 0.0025);
      b = rk4Step(b, params, 0.0025);
    }
    expect(Math.abs(a.theta2 - b.theta2)).toBeLessThan(0.02);

    let maxDiff = 0;
    for (let i = 0; i < 7600; i += 1) {
      a = rk4Step(a, params, 0.0025);
      b = rk4Step(b, params, 0.0025);
      maxDiff = Math.max(maxDiff, Math.abs(a.theta2 - b.theta2));
    }
    expect(maxDiff).toBeGreaterThan(0.5);
  });
});

describe('double-pendulum rendering', () => {
  it('draws deterministically with zero NaN across 30 timestamps and respects font minimums', () => {
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * doublePendulum.duration;
      const rec = createRecordingCtx();
      doublePendulum.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertAllFinite(rec.calls);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const first = createRecordingCtx();
    const other = createRecordingCtx();
    const second = createRecordingCtx();
    doublePendulum.draw({ ctx: first.asCanvasCtx(), width: 1920, height: 1080, t: 11.4 });
    doublePendulum.draw({ ctx: other.asCanvasCtx(), width: 1920, height: 1080, t: 2.1 });
    doublePendulum.draw({ ctx: second.asCanvasCtx(), width: 1920, height: 1080, t: 11.4 });
    expect(second.calls).toEqual(first.calls);
  });
});
