import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng';
import { MIN_LABEL_FONT_PX } from '../../src/core/text';
import { SURFACE_KINDS } from '../../src/types';
import {
  brownianMicroscope,
  gaussianStep,
  generateBrownianPath,
  meanSquaredDisplacement,
} from '../../src/plates/brownian-microscope';
import { createRecordingCtx } from '../mock-ctx';

function assertFiniteCalls(calls: readonly { op: string; args: readonly unknown[] }[]): void {
  for (const call of calls) {
    for (const arg of call.args) {
      if (typeof arg === 'number') {
        expect(Number.isFinite(arg), `non-finite argument in ${call.op}`).toBe(true);
      }
    }
  }
}

describe('brownian-microscope physics (Einstein diffusion)', () => {
  it('generates deterministic trajectories matching 2D Einstein law <r^2> = 4 D dt', () => {
    const D = 2.6;
    const dt = 0.05;
    const pathA = generateBrownianPath(1908, 4000, D, dt);
    const pathB = generateBrownianPath(1908, 4000, D, dt);
    const pathC = generateBrownianPath(2025, 4000, D, dt);

    expect(pathB).toEqual(pathA);
    expect(pathC).not.toEqual(pathA);
    expect(pathA[0]).toEqual({ x: 0, y: 0 });

    const expectedMsd1 = 4 * D * dt;
    const msd1 = meanSquaredDisplacement(pathA, 1);
    const msd4 = meanSquaredDisplacement(pathA, 4);

    expect(msd1).toBeGreaterThan(expectedMsd1 * 0.85);
    expect(msd1).toBeLessThan(expectedMsd1 * 1.15);
    expect(msd4 / msd1).toBeGreaterThan(3.0);
    expect(msd4 / msd1).toBeLessThan(5.0);
  });

  it('produces finite zero-mean Gaussian steps from an integer RNG', () => {
    const rng = createRng(42);
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < 1000; i += 1) {
      const s = gaussianStep(rng, 1.5);
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
      sx += s.x;
      sy += s.y;
    }
    expect(Math.abs(sx / 1000)).toBeLessThan(0.2);
    expect(Math.abs(sy / 1000)).toBeLessThan(0.2);
  });
});

describe('brownian-microscope rendering', () => {
  it('renders deterministically with finite calls and readable text across 30 timestamps', () => {
    expect(SURFACE_KINDS).toContain(brownianMicroscope.surface);
    for (let i = 0; i < 30; i += 1) {
      const t = (i / 29) * brownianMicroscope.duration;
      const rec = createRecordingCtx();
      brownianMicroscope.draw({ ctx: rec.asCanvasCtx(), width: 1920, height: 1080, t });
      assertFiniteCalls(rec.calls);
      expect(rec.calls.length).toBeGreaterThan(100);
      for (const px of rec.textFontSizes) {
        expect(px).toBeGreaterThanOrEqual(MIN_LABEL_FONT_PX);
      }
    }

    const a = createRecordingCtx();
    const b = createRecordingCtx();
    brownianMicroscope.draw({ ctx: a.asCanvasCtx(), width: 1920, height: 1080, t: 7.2 });
    brownianMicroscope.draw({ ctx: b.asCanvasCtx(), width: 1920, height: 1080, t: 7.2 });
    expect(b.calls).toEqual(a.calls);
  });
});
