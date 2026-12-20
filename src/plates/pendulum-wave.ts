import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
} from '../types';
import { TAU, clamp, lerp, safeRadius } from '../core/math';
import { drawPlateCaption } from '../materials/bench';
import { drawSurface } from '../materials/surface';

export const STANDARD_GRAVITY = 9.80665;

export interface PendulumWaveProps {
  count: number;
  cycleSeconds: number;
  baseCycles: number;
  maxAngle: number;
  gravity: number;
  caption: boolean;
}

/** Small-angle period T = 2π * sqrt(L / g). */
export function pendulumPeriod(lengthMeters: number, gravity = STANDARD_GRAVITY): number {
  const L = Math.max(1e-4, lengthMeters);
  const g = Math.max(1e-4, gravity);
  return TAU * Math.sqrt(L / g);
}

/** Pendulum length L = g * (T / 2π)^2 for a target period T. */
export function pendulumLength(periodSeconds: number, gravity = STANDARD_GRAVITY): number {
  const T = Math.max(1e-4, periodSeconds);
  const g = Math.max(1e-4, gravity);
  const invOmega = T / TAU;
  return g * invOmega * invOmega;
}

/** Instantaneous angle θ(t) = θ0 * cos(2π t / T). */
export function pendulumAngle(
  t: number,
  lengthMeters: number,
  maxAngle: number,
  gravity = STANDARD_GRAVITY,
): number {
  const period = pendulumPeriod(lengthMeters, gravity);
  return maxAngle * Math.cos((TAU * t) / period);
}

interface PendulumBob {
  px: number;
  pivotY: number;
  bx: number;
  by: number;
  sx: number;
  sy: number;
  bobR: number;
  z3: number;
  depthNorm: number;
  elev: number;
}

function computeBobs(cfg: PendulumWaveProps, t: number): PendulumBob[] {
  const count = Math.max(3, Math.round(cfg.count));
  const cycleS = Math.max(1, cfg.cycleSeconds);
  const maxAng = clamp(Math.abs(cfg.maxAngle), 0.08, 1.15);
  const rackLeft = 224;
  const rackRight = 1704;
  const pivotY = -110;
  const longestT = cycleS / Math.max(1, cfg.baseCycles);
  const longestL = pendulumLength(longestT, cfg.gravity);
  const pxPerMeter = 928 / longestL;
  const maxZ = Math.sin(maxAng) * 928;
  const clothZ = -maxZ - 34;

  const bobs: PendulumBob[] = [];
  for (let i = 0; i < count; i += 1) {
    const periodS = cycleS / (cfg.baseCycles + i);
    const lengthM = pendulumLength(periodS, cfg.gravity);
    const theta = pendulumAngle(t, lengthM, maxAng, cfg.gravity);
    const px = lerp(rackLeft, rackRight, i / Math.max(1, count - 1));
    const lenPx = lengthM * pxPerMeter;
    const z3 = Math.sin(theta) * lenPx;
    const y3 = Math.cos(theta) * lenPx;

    // Oblique museum view: forward swing looms closer and sweeps lower-right
    const bx = px + z3 * 0.21;
    const by = pivotY + y3 + z3 * 0.36;
    const depthNorm = clamp(z3 / Math.max(1, maxZ), -1, 1);
    const distCloth = Math.max(22, z3 - clothZ);
    const elev = clamp(distCloth / (2 * maxZ + 34), 0.04, 1);
    const bobR = 39 * (1 + 0.16 * depthNorm);

    // Top-left key light projects shadows down-right onto the green baize cloth
    const sx = bx + distCloth * 0.24;
    const sy = by + distCloth * 0.18;
    bobs.push({ px, pivotY, bx, by, sx, sy, bobR, z3, depthNorm, elev });
  }
  return bobs;
}

function drawBaizeShadow(ctx: CanvasCtx, b: PendulumBob): void {
  const rx = safeRadius(b.bobR * (1.06 + b.elev * 0.62), 6);
  const ry = safeRadius(b.bobR * (0.94 + b.elev * 0.5), 6);
  const alpha = lerp(0.56, 0.21, b.elev);

  ctx.save();
  // Soft projected shadow of the suspension wire on the baize cloth
  const wireAlpha = lerp(0.24, 0.08, b.elev);
  ctx.strokeStyle = `rgba(3,12,7,${wireAlpha.toFixed(3)})`;
  ctx.lineWidth = lerp(2.2, 5.2, b.elev);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(b.px + 24 + b.elev * 42, 0);
  ctx.lineTo(b.sx, b.sy);
  ctx.stroke();

  // Umbra and penumbra of the brass sphere on the cloth
  ctx.translate(b.sx, b.sy);
  ctx.scale(rx / ry, 1);
  const grad = ctx.createRadialGradient(0, 0, safeRadius(ry * 0.12, 1), 0, 0, ry);
  grad.addColorStop(0, `rgba(2,10,6,${alpha.toFixed(3)})`);
  grad.addColorStop(0.55, `rgba(2,10,6,${(alpha * 0.48).toFixed(3)})`);
  grad.addColorStop(1, 'rgba(2,10,6,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, ry, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawBrassBob(ctx: CanvasCtx, b: PendulumBob): void {
  const r = safeRadius(b.bobR, 8);
  const collarY = b.by - r * 0.96;

  ctx.save();
  // Steel suspension cord running off the top of the frame
  ctx.strokeStyle = 'rgba(182,190,186,0.52)';
  ctx.lineWidth = 1.9 + b.depthNorm * 0.35;
  ctx.beginPath();
  ctx.moveTo(b.px, b.pivotY);
  ctx.lineTo(b.bx, collarY - 6);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(248,244,234,0.38)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(b.px - 0.8, b.pivotY);
  ctx.lineTo(b.bx - 0.8, collarY - 6);
  ctx.stroke();

  // Turned brass suspension neck and eyelet
  ctx.fillStyle = '#B88940';
  ctx.fillRect(b.bx - 5, collarY - 6, 10, 9);
  ctx.strokeStyle = '#F3DCAC';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(b.bx, collarY - 8, 4.2, 0, TAU);
  ctx.stroke();

  // Sculpted brass sphere lit from upper-left
  const body = ctx.createRadialGradient(
    b.bx - r * 0.36,
    b.by - r * 0.38,
    safeRadius(r * 0.06, 0.5),
    b.bx,
    b.by,
    r,
  );
  body.addColorStop(0, '#FFF8E2');
  body.addColorStop(0.18, '#EBC478');
  body.addColorStop(0.52, '#AD7B33');
  body.addColorStop(0.84, '#563813');
  body.addColorStop(1, '#301E08');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(b.bx, b.by, r, 0, TAU);
  ctx.fill();

  // Green baize bounce reflection along lower-right underside, stronger near cloth
  ctx.save();
  ctx.beginPath();
  ctx.arc(b.bx, b.by, r, 0, TAU);
  ctx.clip();
  const bounceAlpha = lerp(0.36, 0.14, b.elev);
  const bounce = ctx.createRadialGradient(
    b.bx + r * 0.48,
    b.by + r * 0.52,
    safeRadius(r * 0.08, 1),
    b.bx + r * 0.35,
    b.by + r * 0.4,
    r * 0.9,
  );
  bounce.addColorStop(0, `rgba(54,146,94,${bounceAlpha.toFixed(3)})`);
  bounce.addColorStop(1, 'rgba(54,146,94,0)');
  ctx.fillStyle = bounce;
  ctx.fillRect(b.bx - r, b.by - r, r * 2, r * 2);

  // Soft overhead studio specular catchlight, brighter as bob swings forward
  const specAlpha = lerp(0.54, 0.86, (b.depthNorm + 1) * 0.5);
  ctx.translate(b.bx - r * 0.34, b.by - r * 0.36);
  ctx.rotate(-0.62);
  ctx.fillStyle = `rgba(255,252,240,${specAlpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.24, r * 0.14, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,240,204,0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(b.bx, b.by, r, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

const DEFAULTS: PendulumWaveProps = {
  count: 15,
  cycleSeconds: 30,
  baseCycles: 20,
  maxAngle: 0.56,
  gravity: STANDARD_GRAVITY,
  caption: true,
};

export const pendulumWave: Plate<PendulumWaveProps> = definePlate<PendulumWaveProps>({
  name: 'pendulum-wave',
  title: 'Pendulum Wave',
  about:
    'Fifteen brass pendulums with tuned lengths drift through traveling waves and return in unison.',
  duration: 30,
  theme: 'bench',
  surface: 'green-baize',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<PendulumWaveProps>): void {
    const cfg: PendulumWaveProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'green-baize', STAGE_WIDTH, STAGE_HEIGHT, 11);
      const bobs = computeBobs(cfg, t);

      for (const b of bobs) {
        drawBaizeShadow(ctx, b);
      }

      const sorted = [...bobs].sort((a, b) => a.z3 - b.z3);
      for (const b of sorted) {
        drawBrassBob(ctx, b);
      }

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Pendulum Wave', {
          surface: 'green-baize',
          formula: 'T = 2π√(L/g)',
        });
      }
    });
  },
});
