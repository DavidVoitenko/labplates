import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
} from '../types';
import { createLayerCache, createOffscreen } from '../core/cache';
import { TAU, clamp, degToRad, lerp, roundedRectPath, safeRadius, smoothstep } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient, drawBrassRod } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export const SEA_LEVEL_PRESSURE_HPA = 1013.25;
export const STANDARD_TEMP_K = 288.15;
export const LAPSE_RATE = 0.0065;
export const BAROMETRIC_EXPONENT = 5.255877;

export interface BarometerProps {
  maxAltitudeM: number;
  seaLevelHpa: number;
  caption: boolean;
}

const CX = 960;
const CY = 532;
const OUTER_R = 430;
const DIAL_OUT_R = 390;
const DIAL_IN_R = 246;
const MIN_HPA = 600;
const MAX_HPA = 1050;
const ARC_START = degToRad(135);
const ARC_END = degToRad(405);

const staticLayerCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement>(4);

/** International Standard Atmosphere pressure P(h) in hPa within the troposphere. */
export function pressureAtAltitude(
  altitudeMeters: number,
  seaLevelHpa = SEA_LEVEL_PRESSURE_HPA,
): number {
  const h = clamp(altitudeMeters, -500, 11000);
  const p0 = Math.max(100, seaLevelHpa);
  const base = Math.max(1e-4, 1 - (LAPSE_RATE * h) / STANDARD_TEMP_K);
  return p0 * Math.pow(base, BAROMETRIC_EXPONENT);
}

/** Exact barometric inverse returning altitude in meters from pressure in hPa. */
export function altitudeFromPressure(
  pressureHpa: number,
  seaLevelHpa = SEA_LEVEL_PRESSURE_HPA,
): number {
  const p0 = Math.max(100, seaLevelHpa);
  const ratio = clamp(pressureHpa / p0, 0.05, 1.5);
  return (STANDARD_TEMP_K / LAPSE_RATE) * (1 - Math.pow(ratio, 1 / BAROMETRIC_EXPONENT));
}

/** Smooth strictly monotonic mountain climb profile from 0 m to maxAltitudeM. */
export function ascentAltitude(t: number, duration: number, maxAltitudeM: number): number {
  const u = clamp(t / Math.max(1e-4, duration), 0, 1);
  return Math.max(0, maxAltitudeM) * (0.45 * u + 0.55 * smoothstep(u));
}

function pressureAngle(hpa: number): number {
  const u = clamp((hpa - MIN_HPA) / (MAX_HPA - MIN_HPA), 0, 1);
  return lerp(ARC_START, ARC_END, u);
}

function drawBrassCaseAndDial(ctx: CanvasCtx): void {
  ctx.save();
  // Soft multi-pass shadow cast down-right onto Carrara marble
  for (const [dx, dy, r, alpha] of [
    [42, 50, OUTER_R + 24, 0.12],
    [26, 32, OUTER_R + 12, 0.18],
    [12, 16, OUTER_R + 4, 0.25],
  ] as const) {
    ctx.fillStyle = `rgba(34,30,26,${alpha})`;
    ctx.beginPath();
    ctx.arc(CX + dx, CY + dy, r, 0, TAU);
    ctx.fill();
  }

  // Top brass suspension pendant stem and hinged hanging ring
  ctx.strokeStyle = 'rgba(34,30,26,0.22)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(CX + 14, CY - OUTER_R - 30, 44, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = brassLinearGradient(ctx, CX - 48, 20, CX + 48, 120);
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.arc(CX, CY - OUTER_R - 36, 42, 0, TAU);
  ctx.stroke();

  roundedRectPath(ctx, CX - 26, CY - OUTER_R - 22, 52, 34, 8);
  ctx.fillStyle = brassLinearGradient(ctx, CX - 26, CY - OUTER_R - 22, CX + 26, CY - OUTER_R + 12);
  ctx.fill();

  // Heavy turned brass outer case with exposed glass-seat rabbet (glass removed!)
  ctx.fillStyle = brassLinearGradient(ctx, CX - OUTER_R, CY - OUTER_R, CX + OUTER_R, CY + OUTER_R);
  ctx.beginPath();
  ctx.arc(CX, CY, OUTER_R, 0, TAU);
  ctx.fill();

  // Exposed dark brass thread lip where the watch glass bezel unscrewed
  ctx.strokeStyle = '#4B3212';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(CX, CY, DIAL_OUT_R + 18, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,244,214,0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(CX, CY, DIAL_OUT_R + 11, 0, TAU);
  ctx.stroke();

  // Three machined brass bayonet lugs around the open rim
  for (let i = 0; i < 3; i += 1) {
    const a = degToRad(i * 120 - 30);
    const lx = CX + Math.cos(a) * (DIAL_OUT_R + 20);
    const ly = CY + Math.sin(a) * (DIAL_OUT_R + 20);
    ctx.fillStyle = brassRadialGradient(ctx, lx, ly, 12);
    ctx.beginPath();
    ctx.arc(lx, ly, 11, 0, TAU);
    ctx.fill();
  }

  // Silvered annular outer dial ring with inner chamfered cutaway
  const dialGrad = ctx.createRadialGradient(CX - 90, CY - 100, 40, CX, CY, DIAL_OUT_R);
  dialGrad.addColorStop(0, '#FBF8F0');
  dialGrad.addColorStop(0.75, '#EAE2D2');
  dialGrad.addColorStop(1, '#CFC4AE');
  ctx.fillStyle = dialGrad;
  ctx.beginPath();
  ctx.arc(CX, CY, DIAL_OUT_R, 0, TAU);
  ctx.fill();

  // Recessed open mechanical movement chamber in the center
  const wellGrad = ctx.createRadialGradient(CX - 40, CY - 40, 20, CX, CY, DIAL_IN_R);
  wellGrad.addColorStop(0, '#302A22');
  wellGrad.addColorStop(0.75, '#1B1712');
  wellGrad.addColorStop(1, '#0F0D0A');
  ctx.fillStyle = wellGrad;
  ctx.beginPath();
  ctx.arc(CX, CY, DIAL_IN_R, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = brassLinearGradient(
    ctx,
    CX - DIAL_IN_R,
    CY - DIAL_IN_R,
    CX + DIAL_IN_R,
    CY + DIAL_IN_R,
    true,
  );
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(CX, CY, DIAL_IN_R + 2, 0, TAU);
  ctx.stroke();

  // Engraved pressure graduations (600 to 1050 hPa)
  for (let p = MIN_HPA; p <= MAX_HPA; p += 5) {
    const a = pressureAngle(p);
    const major = p % 50 === 0;
    const med = p % 10 === 0;
    const rOut = DIAL_OUT_R - 12;
    const rIn = major ? rOut - 34 : med ? rOut - 22 : rOut - 13;
    ctx.strokeStyle = major ? '#181C20' : med ? 'rgba(24,28,32,0.72)' : 'rgba(24,28,32,0.38)';
    ctx.lineWidth = major ? 2.8 : med ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(CX + Math.cos(a) * rIn, CY + Math.sin(a) * rIn);
    ctx.lineTo(CX + Math.cos(a) * rOut, CY + Math.sin(a) * rOut);
    ctx.stroke();
  }

  // Engraved serif numerals on the silvered ring (every 100 hPa for crisp >= 28px legibility)
  ctx.fillStyle = '#1A1F24';
  ctx.font = fontSpec('serif', 30, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const val of [600, 700, 800, 900, 1000]) {
    const a = pressureAngle(val);
    ctx.fillText(String(val), CX + Math.cos(a) * 314, CY + Math.sin(a) * 314);
  }

  // Movement chamber mounting screws
  for (const a of [degToRad(-140), degToRad(-38), degToRad(62), degToRad(142)]) {
    drawScrew(ctx, CX + Math.cos(a) * 212, CY + Math.sin(a) * 212, 7.5, a + 0.5, 'blued');
  }
  ctx.restore();
}

function drawStaticBarometer(ctx: CanvasCtx): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = staticLayerCache.get('baro:v1', () => {
      const created = createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => {
        drawBrassCaseAndDial(octx);
      });
      return created as OffscreenCanvas | HTMLCanvasElement;
    });
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  drawBrassCaseAndDial(ctx);
}

function drawAneroidMechanism(ctx: CanvasCtx, expand01: number, needleAngle: number): void {
  const capX = CX - 10;
  const capY = CY - 20;
  const capR = 132 + expand01 * 13;

  ctx.save();
  // Cast shadow under the corrugated Vidie vacuum bellows
  ctx.fillStyle = 'rgba(0,0,0,0.58)';
  ctx.beginPath();
  ctx.arc(capX + 10, capY + 12, capR + 4, 0, TAU);
  ctx.fill();

  // Corrugated German-silver Vidie vacuum capsule expanding as ambient pressure drops
  const baseGrad = ctx.createRadialGradient(
    capX - capR * 0.3,
    capY - capR * 0.3,
    6,
    capX,
    capY,
    capR,
  );
  baseGrad.addColorStop(0, '#F3EFE6');
  baseGrad.addColorStop(0.55, '#B7B0A2');
  baseGrad.addColorStop(1, '#585247');
  ctx.fillStyle = baseGrad;
  ctx.beginPath();
  ctx.arc(capX, capY, capR, 0, TAU);
  ctx.fill();

  for (let ring = 1; ring <= 6; ring += 1) {
    const rr = safeRadius(capR * (ring / 6.3), 8);
    ctx.strokeStyle = 'rgba(34,28,20,0.68)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(capX, capY, rr, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,252,244,0.65)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(capX - 1.5, capY - 1.5, safeRadius(rr - 2, 4), -Math.PI * 0.9, -Math.PI * 0.1);
    ctx.stroke();
  }

  // Tensioned blued-steel C-spring bridge flexing upward with capsule expansion
  const bridgeLift = expand01 * 14;
  ctx.strokeStyle = '#334C6B';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(CX - 148, CY - 58);
  ctx.quadraticCurveTo(capX, capY - 42 - bridgeLift, CX + 132, CY - 78);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(204,224,248,0.45)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Articulated brass bell-crank lever and fusee chain linked to the center arbor
  const leverPivotX = CX + 132;
  const leverPivotY = CY - 78;
  const leverAng = lerp(2.1, 2.52, expand01);
  const tipX = leverPivotX + Math.cos(leverAng) * 150;
  const tipY = leverPivotY + Math.sin(leverAng) * 150;

  drawBrassRod(ctx, capX, capY - bridgeLift * 0.5, leverPivotX, leverPivotY, 7);
  drawBrassRod(ctx, leverPivotX, leverPivotY, tipX, tipY, 8);

  // Fine golden fusee watch-chain from lever tip wrapping onto the central drum
  ctx.strokeStyle = '#E8C580';
  ctx.lineWidth = 3;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(CX + 26, CY + 12);
  ctx.stroke();
  ctx.setLineDash([]);

  // Coiled blued-steel hairspring around the center arbor
  ctx.strokeStyle = 'rgba(130,172,216,0.78)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= 90; i += 1) {
    const u = i / 90;
    const a = u * TAU * 3.2 + needleAngle * 0.3;
    const sr = 12 + u * 34;
    const sx = CX + Math.cos(a) * sr;
    const sy = CY + Math.sin(a) * sr;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();

  ctx.fillStyle = brassRadialGradient(ctx, leverPivotX, leverPivotY, 13);
  ctx.beginPath();
  ctx.arc(leverPivotX, leverPivotY, 13, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawHandsAndCartouche(
  ctx: CanvasCtx,
  pressureHpa: number,
  altitudeM: number,
  seaLevelHpa: number,
): void {
  const refAng = pressureAngle(seaLevelHpa);
  const mainAng = pressureAngle(pressureHpa);

  ctx.save();
  // Engraved lower cartouche plate displaying live pressure and mountain altitude
  roundedRectPath(ctx, CX - 138, CY + 262, 276, 94, 8);
  ctx.fillStyle = '#1E2328';
  ctx.fill();
  ctx.strokeStyle = 'rgba(201,155,83,0.65)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#F5EFE2';
  ctx.font = fontSpec('mono', 30, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(pressureHpa)} hPa`, CX, CY + 292);

  ctx.fillStyle = '#D99E5B';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.fillText(`ALT ${Math.round(altitudeM)} m`, CX, CY + 332);

  // Brass sea-level reference set-hand
  ctx.save();
  ctx.translate(CX, CY);
  ctx.rotate(refAng);
  ctx.strokeStyle = 'rgba(201,155,83,0.85)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(46, 0);
  ctx.lineTo(DIAL_OUT_R - 22, 0);
  ctx.stroke();
  ctx.restore();

  // Main blued-steel Breguet pointer needle with soft cast shadow
  ctx.save();
  ctx.translate(CX + 9, CY + 12);
  ctx.rotate(mainAng);
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  ctx.moveTo(-112, -8);
  ctx.lineTo(DIAL_OUT_R - 18, -2);
  ctx.lineTo(DIAL_OUT_R - 18, 2);
  ctx.lineTo(-112, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(CX, CY);
  ctx.rotate(mainAng);
  const steel = ctx.createLinearGradient(0, -10, 0, 10);
  steel.addColorStop(0, '#7AA2CE');
  steel.addColorStop(0.45, '#253D5B');
  steel.addColorStop(1, '#101C2B');
  ctx.fillStyle = steel;
  ctx.beginPath();
  ctx.moveTo(-108, -9);
  ctx.lineTo(DIAL_OUT_R - 16, -2);
  ctx.lineTo(DIAL_OUT_R - 16, 2);
  ctx.lineTo(-108, 9);
  ctx.closePath();
  ctx.fill();

  // Pierced Breguet counterweight ring
  ctx.strokeStyle = '#253D5B';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(-82, 0, 18, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Turned brass center arbor cap
  ctx.fillStyle = brassRadialGradient(ctx, CX, CY, 22);
  ctx.beginPath();
  ctx.arc(CX, CY, 22, 0, TAU);
  ctx.fill();
  ctx.restore();
}

const DEFAULTS: BarometerProps = {
  maxAltitudeM: 4000,
  seaLevelHpa: SEA_LEVEL_PRESSURE_HPA,
  caption: true,
};

export const barometer: Plate<BarometerProps> = definePlate<BarometerProps>({
  name: 'barometer',
  title: 'Aneroid Barometer',
  about:
    'An open-face vacuum bellows expands as air pressure falls along a 4,000-meter mountain ascent.',
  duration: 20,
  theme: 'paper',
  surface: 'marble',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<BarometerProps>): void {
    const cfg: BarometerProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? Math.max(0, frame.t) : 0;
    const alt = ascentAltitude(t, 20, cfg.maxAltitudeM);
    const pHpa = pressureAtAltitude(alt, cfg.seaLevelHpa);
    const expand01 = clamp((cfg.seaLevelHpa - pHpa) / Math.max(1, cfg.seaLevelHpa - MIN_HPA), 0, 1);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'marble', STAGE_WIDTH, STAGE_HEIGHT, 53);
      drawStaticBarometer(ctx);
      drawAneroidMechanism(ctx, expand01, pressureAngle(pHpa));
      drawHandsAndCartouche(ctx, pHpa, alt, cfg.seaLevelHpa);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Aneroid Barometer', {
          surface: 'marble',
          formula: 'P(h) = P₀ · (1 − Lh/T₀)^5.256',
        });
      }
    });
  },
});
