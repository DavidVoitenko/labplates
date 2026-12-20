import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
} from '../types';
import { TAU, clamp, degToRad, lerp, safeRadius, smoothstep } from '../core/math';
import { createLayerCache, createOffscreen } from '../core/cache';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawSurface } from '../materials/surface';

export const SIDEREAL_DAY_SECONDS = 86164.0905;
export const EARTH_OMEGA = TAU / SIDEREAL_DAY_SECONDS;

export interface FoucaultPendulumProps {
  latitudeDeg: number;
  pegCount: number;
  swingPeriod: number;
  hoursPerSecond: number;
  caption: boolean;
}

const DURATION = 28;
const CX = 960;
const CY = 514;
const RING_R = 428;
const PEG_R = 362;
const SWING_AMP = 364;

const dialCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(6);

/** Precession angular velocity Ωp = Ω_Earth * sin(φ) in rad/s. */
export function foucaultPrecessionRate(latitudeDeg: number): number {
  return EARTH_OMEGA * Math.sin(degToRad(clamp(latitudeDeg, -90, 90)));
}

/** Full 360° precession period in hours, Infinity at the equator. */
export function foucaultPeriodHours(latitudeDeg: number): number {
  const sinLat = Math.abs(Math.sin(degToRad(clamp(latitudeDeg, -90, 90))));
  if (sinLat < 1e-9) return Number.POSITIVE_INFINITY;
  return SIDEREAL_DAY_SECONDS / 3600 / sinLat;
}

/** Cumulative precession azimuth in radians after elapsedHours at latitudeDeg. */
export function foucaultAzimuth(elapsedHours: number, latitudeDeg: number): number {
  return foucaultPrecessionRate(latitudeDeg) * elapsedHours * 3600;
}

function renderCompassFloor(ctx: CanvasCtx, latDeg: number): void {
  ctx.save();
  // Soft recessed floor ring shadow on the Carrara marble
  ctx.strokeStyle = 'rgba(42,36,28,0.18)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(CX + 5, CY + 7, RING_R, 0, TAU);
  ctx.stroke();

  // Honed dark-slate inlaid azimuth band framed by turned-brass curbs
  ctx.fillStyle = '#25282C';
  ctx.beginPath();
  ctx.arc(CX, CY, RING_R, 0, TAU);
  ctx.fill();

  const innerFloor = ctx.createRadialGradient(CX - 90, CY - 90, 20, CX, CY, RING_R - 48);
  innerFloor.addColorStop(0, '#F5F1E9');
  innerFloor.addColorStop(0.72, '#E5DFD3');
  innerFloor.addColorStop(1, '#CFC6B6');
  ctx.fillStyle = innerFloor;
  ctx.beginPath();
  ctx.arc(CX, CY, RING_R - 48, 0, TAU);
  ctx.fill();

  // Concentric inlaid brass meridian rings and central 8-point mariner star
  for (const [r, lw] of [
    [RING_R, 7],
    [RING_R - 48, 4.5],
    [PEG_R, 1.6],
    [220, 1.2],
    [58, 2.2],
  ] as const) {
    ctx.strokeStyle = brassLinearGradient(ctx, CX - r, CY - r, CX + r, CY + r);
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(CX, CY, r, 0, TAU);
    ctx.stroke();
  }

  // 8-point inlaid bronze compass rose at the center of the rotunda floor
  for (let i = 0; i < 8; i += 1) {
    const a = -Math.PI * 0.5 + (i * TAU) / 8;
    const len = i % 2 === 0 ? 116 : 74;
    ctx.beginPath();
    ctx.moveTo(CX, CY);
    ctx.lineTo(CX + Math.cos(a - 0.14) * 26, CY + Math.sin(a - 0.14) * 26);
    ctx.lineTo(CX + Math.cos(a) * len, CY + Math.sin(a) * len);
    ctx.lineTo(CX + Math.cos(a + 0.14) * 26, CY + Math.sin(a + 0.14) * 26);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? 'rgba(154,116,58,0.34)' : 'rgba(116,88,48,0.22)';
    ctx.fill();
  }

  // 72 engraved brass degree ticks on the dark azimuth band
  for (let i = 0; i < 72; i += 1) {
    const a = -Math.PI * 0.5 + (i * TAU) / 72;
    const cardinal = i % 18 === 0;
    const major = i % 6 === 0;
    const r0 = RING_R - (cardinal ? 46 : major ? 42 : 34);
    const r1 = RING_R - 6;
    ctx.strokeStyle = cardinal ? '#F6E2B8' : major ? '#D5AA60' : 'rgba(213,170,96,0.48)';
    ctx.lineWidth = cardinal ? 3.2 : major ? 2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(CX + Math.cos(a) * r0, CY + Math.sin(a) * r0);
    ctx.lineTo(CX + Math.cos(a) * r1, CY + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Inlaid brass cardinal letters seated directly on the azimuth ring
  ctx.font = fontSpec('serif', 28, 700);
  ctx.fillStyle = '#F4DFB4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cardinals: readonly [string, number][] = [
    ['N', -Math.PI * 0.5],
    ['E', 0],
    ['S', Math.PI * 0.5],
    ['W', Math.PI],
  ];
  for (const [label, ang] of cardinals) {
    const lr = RING_R - 24;
    ctx.fillStyle = '#25282C';
    ctx.beginPath();
    ctx.arc(CX + Math.cos(ang) * lr, CY + Math.sin(ang) * lr, 19, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#F4DFB4';
    ctx.fillText(label, CX + Math.cos(ang) * lr, CY + Math.sin(ang) * lr + 1);
  }

  // Engraved latitude inscription directly on the marble apron
  const hemi = latDeg >= 0 ? 'N' : 'S';
  const periodH = foucaultPeriodHours(latDeg);
  const periodText = Number.isFinite(periodH) ? `${periodH.toFixed(1)} h` : '∞';
  ctx.fillStyle = 'rgba(72,56,34,0.78)';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.abs(latDeg).toFixed(2)}° ${hemi}`, CX, CY - 252);
  ctx.fillText(`T = ${periodText}`, CX, CY + 258);
  ctx.restore();
}

function drawCompassFloor(ctx: CanvasCtx, latDeg: number): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const key = `foucault-dial:${latDeg.toFixed(2)}`;
    const layer = dialCache.get(key, () =>
      createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => renderCompassFloor(octx, latDeg)),
    );
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  renderCompassFloor(ctx, latDeg);
}

function computePegHitTime(relAngle: number, rateRadPerSec: number, swingPeriod: number): number {
  const absRate = Math.abs(rateRadPerSec);
  if (absRate < 1e-9) return Number.POSITIVE_INFINITY;
  const dir = rateRadPerSec >= 0 ? 1 : -1;
  const norm = (a: number): number => ((a % TAU) + TAU) % TAU;
  const angPos = dir > 0 ? norm(relAngle) : norm(TAU - relAngle);
  const angNeg = dir > 0 ? norm(relAngle + Math.PI) : norm(TAU - (relAngle + Math.PI));

  const tPosCross = angPos / absRate;
  const tNegCross = angNeg / absRate;
  const tHitPos = Math.max(swingPeriod * 0.5, Math.round(tPosCross / swingPeriod) * swingPeriod);
  const tHitNeg = Math.max(
    swingPeriod * 0.25,
    (Math.round(tNegCross / swingPeriod - 0.5) + 0.5) * swingPeriod,
  );
  return Math.min(tHitPos, tHitNeg);
}

function drawSweptSector(ctx: CanvasCtx, azimuth: number): void {
  const psi0 = -Math.PI * 0.5;
  const sweep = clamp(azimuth, -TAU, TAU);
  if (Math.abs(sweep) < 0.005) return;

  ctx.save();
  // Subtle gilded floor trace marking both ends of the precessing swing plane
  for (const base of [psi0, psi0 + Math.PI]) {
    const start = sweep >= 0 ? base : base + sweep;
    const end = sweep >= 0 ? base + sweep : base;
    ctx.fillStyle = 'rgba(184,137,67,0.13)';
    ctx.beginPath();
    ctx.moveTo(CX, CY);
    ctx.arc(CX, CY, SWING_AMP - 8, start, end);
    ctx.closePath();
    ctx.fill();
  }

  // Fine chord marks left in the sand at regular precession intervals
  const chords = Math.min(36, Math.max(1, Math.floor(Math.abs(sweep) / 0.12)));
  ctx.strokeStyle = 'rgba(148,104,43,0.22)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i <= chords; i += 1) {
    const a = psi0 + (sweep * i) / chords;
    ctx.beginPath();
    ctx.moveTo(CX - Math.cos(a) * (SWING_AMP - 12), CY - Math.sin(a) * (SWING_AMP - 12));
    ctx.lineTo(CX + Math.cos(a) * (SWING_AMP - 12), CY + Math.sin(a) * (SWING_AMP - 12));
    ctx.stroke();
  }
  ctx.restore();
}

function drawPeg(ctx: CanvasCtx, angle: number, fall01: number): void {
  const bx = CX + Math.cos(angle) * PEG_R;
  const by = CY + Math.sin(angle) * PEG_R;
  const pegLen = 36;

  ctx.save();
  if (fall01 <= 0.001) {
    // Upright turned ivory-and-brass peg with tall top-left studio shadow
    ctx.strokeStyle = 'rgba(32,26,18,0.28)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + 18, by + 22);
    ctx.stroke();

    ctx.fillStyle = brassRadialGradient(ctx, bx, by, 10);
    ctx.beginPath();
    ctx.arc(bx, by, 10, 0, TAU);
    ctx.fill();

    ctx.fillStyle = '#FBF6EA';
    ctx.beginPath();
    ctx.arc(bx - 1.5, by - 1.5, 6.2, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(92,70,40,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else {
    // Toppled peg lying radially outward on the marble floor
    const f = smoothstep(fall01);
    const tipDist = lerp(8, pegLen, f);
    const tx = bx + Math.cos(angle) * tipDist;
    const ty = by + Math.sin(angle) * tipDist;

    ctx.strokeStyle = 'rgba(28,22,14,0.26)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx + 4, by + 6);
    ctx.lineTo(tx + 5, ty + 7);
    ctx.stroke();

    ctx.strokeStyle = '#EFE6D2';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    ctx.strokeStyle = '#BA8B44';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(angle) * (tipDist * 0.28), by + Math.sin(angle) * (tipDist * 0.28));
    ctx.stroke();

    ctx.fillStyle = '#D5A95F';
    ctx.beginPath();
    ctx.arc(tx, ty, 4.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawBobAndWire(ctx: CanvasCtx, angle: number, dispNorm: number): void {
  const bx = CX + Math.cos(angle) * (dispNorm * SWING_AMP);
  const by = CY + Math.sin(angle) * (dispNorm * SWING_AMP);
  // Bob rises at the ends of its arc, casting a wider, offset shadow
  const elev = dispNorm * dispNorm;
  const bobR = safeRadius(44 * (1 + 0.09 * elev), 18);
  const sx = bx + lerp(16, 44, elev);
  const sy = by + lerp(20, 54, elev);

  ctx.save();
  // Active swing line guide
  ctx.strokeStyle = 'rgba(138,96,36,0.45)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([7, 7]);
  ctx.beginPath();
  ctx.moveTo(CX - Math.cos(angle) * SWING_AMP, CY - Math.sin(angle) * SWING_AMP);
  ctx.lineTo(CX + Math.cos(angle) * SWING_AMP, CY + Math.sin(angle) * SWING_AMP);
  ctx.stroke();
  ctx.setLineDash([]);

  // Soft cast shadow of the heavy brass bob on the marble
  const shR = bobR * lerp(1.12, 1.52, elev);
  const sh = ctx.createRadialGradient(sx, sy, shR * 0.1, sx, sy, shR);
  sh.addColorStop(0, `rgba(24,18,12,${lerp(0.46, 0.22, elev).toFixed(3)})`);
  sh.addColorStop(1, 'rgba(24,18,12,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(sx, sy, shR, 0, TAU);
  ctx.fill();

  // Gilded brass pendulum bob with upper-left skylight specular
  ctx.fillStyle = brassRadialGradient(ctx, bx, by, bobR, -0.35);
  ctx.beginPath();
  ctx.arc(bx, by, bobR, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,244,212,0.52)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,252,240,0.72)';
  ctx.beginPath();
  ctx.ellipse(bx - bobR * 0.34, by - bobR * 0.34, bobR * 0.24, bobR * 0.14, -0.65, 0, TAU);
  ctx.fill();

  // Suspension cable rising toward the high dome zenith directly above center
  const cableGrad = ctx.createLinearGradient(CX, CY, bx, by);
  cableGrad.addColorStop(0, 'rgba(56,62,68,0.18)');
  cableGrad.addColorStop(1, 'rgba(34,38,44,0.82)');
  ctx.strokeStyle = cableGrad;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(CX, CY);
  ctx.lineTo(bx, by);
  ctx.stroke();

  // Turned brass suspension collar at the top crown of the bob
  ctx.fillStyle = brassRadialGradient(ctx, bx, by, 10);
  ctx.beginPath();
  ctx.arc(bx, by, 9.5, 0, TAU);
  ctx.fill();
  ctx.restore();
}

const DEFAULTS: FoucaultPendulumProps = {
  latitudeDeg: 48.85,
  pegCount: 24,
  swingPeriod: 2.2,
  hoursPerSecond: 0.55,
  caption: true,
};

export const foucaultPendulum: Plate<FoucaultPendulumProps> = definePlate<FoucaultPendulumProps>({
  name: 'foucault-pendulum',
  title: 'Foucault Pendulum',
  about:
    'A suspended brass bob swings in a fixed plane while Earth rotates beneath it, toppling pegs around the dial.',
  duration: DURATION,
  theme: 'paper',
  surface: 'marble',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<FoucaultPendulumProps>): void {
    const cfg: FoucaultPendulumProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? clamp(frame.t, 0, DURATION) : 0;
    const pegCount = Math.max(8, Math.round(cfg.pegCount));
    const swingPeriod = Math.max(0.5, cfg.swingPeriod);
    const elapsedHours = t * cfg.hoursPerSecond;
    const azimuth = foucaultAzimuth(elapsedHours, cfg.latitudeDeg);
    const rateRadPerSec = foucaultPrecessionRate(cfg.latitudeDeg) * cfg.hoursPerSecond * 3600;
    const planeAngle = -Math.PI * 0.5 + azimuth;
    const dispNorm = Math.cos((TAU * t) / swingPeriod);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'marble', STAGE_WIDTH, STAGE_HEIGHT, 37);
      drawCompassFloor(ctx, cfg.latitudeDeg);
      drawSweptSector(ctx, azimuth);

      for (let i = 0; i < pegCount; i += 1) {
        const rel = ((i + 0.5) / pegCount) * TAU;
        const hitTime = computePegHitTime(rel, rateRadPerSec, swingPeriod);
        const fall01 = t >= hitTime ? clamp((t - hitTime) / 0.42, 0, 1) : 0;
        drawPeg(ctx, -Math.PI * 0.5 + rel, fall01);
      }

      drawBobAndWire(ctx, planeAngle, dispNorm);

      // Live azimuth angle etched cleanly on a brass vernier index at top-right rim
      const deg = ((azimuth * 180) / Math.PI + 360) % 360;
      ctx.fillStyle = 'rgba(42,32,18,0.82)';
      ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`ψ ${deg.toFixed(1).padStart(5, ' ')}°`, CX + RING_R + 186, CY - 332);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Foucault Pendulum', {
          surface: 'marble',
          formula: 'Ωp = Ω⊕ sin φ',
        });
      }
    });
  },
});
