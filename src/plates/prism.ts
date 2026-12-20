import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
  type Point,
} from '../types';
import { createLayerCache, createOffscreen, type LayerCache } from '../core/cache';
import { rgba, type Rgb } from '../core/color';
import { TAU, clamp, degToRad, lerp, roundedRectPath, safeRadius } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface PrismProps {
  apexDeg: number;
  baseIncidenceDeg: number;
  sweepDeg: number;
  rayCount: number;
  caption: boolean;
}

export interface PrismRayResult {
  r1: number;
  r2: number;
  i2: number;
  deviationRad: number;
  tir: boolean;
}

const CX = 910;
const CY = 512;
const RING_OUTER_R = 418;
const STAGE_R = 352;
const PRISM_R = 178;
const BEAM_ANGLE = degToRad(-24);

const goniometerCache: LayerCache<OffscreenCanvas | HTMLCanvasElement | null> = createLayerCache(4);

/** Cauchy dispersion curve calibrated to Schott SF10 dense flint glass. */
export function flintRefractiveIndex(wavelengthNm: number): number {
  const lamUm = clamp(wavelengthNm, 340, 900) * 1e-3;
  const inv2 = 1 / (lamUm * lamUm);
  return 1.6788 + 0.0156 * inv2 + 0.00046 * inv2 * inv2;
}

/** Exact Snell's law: returns refracted angle in radians, or null on total internal reflection. */
export function snellRefract(incidentRad: number, n1: number, n2: number): number | null {
  const sinT = (Math.max(1e-4, n1) / Math.max(1e-4, n2)) * Math.sin(incidentRad);
  if (Math.abs(sinT) >= 1) return null;
  return Math.asin(sinT);
}

/** Analytical minimum deviation δ_min = 2 arcsin(n sin(α/2)) − α. */
export function minimumDeviationRad(apexRad: number, refractiveIndex: number): number {
  const arg = clamp(refractiveIndex * Math.sin(apexRad * 0.5), -1, 1);
  return 2 * Math.asin(arg) - apexRad;
}

/** Exact ray angles through a triangular prism of apex angle α. */
export function tracePrismRay(
  incidenceRad: number,
  apexRad: number,
  refractiveIndex: number,
): PrismRayResult {
  const r1 = snellRefract(incidenceRad, 1, refractiveIndex);
  if (r1 === null) {
    return { r1: 0, r2: apexRad, i2: Math.PI * 0.5, deviationRad: Math.PI, tir: true };
  }
  const r2 = apexRad - r1;
  const i2 = snellRefract(r2, refractiveIndex, 1);
  if (i2 === null) {
    return { r1, r2, i2: Math.PI * 0.5, deviationRad: Math.PI - 2 * r2, tir: true };
  }
  return { r1, r2, i2, deviationRad: incidenceRad + i2 - apexRad, tir: false };
}

/** Physically ordered spectral RGB for visible wavelengths 380–700 nm. */
export function wavelengthToRgb(wavelengthNm: number): Rgb {
  const w = clamp(wavelengthNm, 380, 700);
  let r = 0;
  let g = 0;
  let b = 0;
  if (w < 440) {
    r = (440 - w) / 60;
    b = 1;
  } else if (w < 490) {
    g = (w - 440) / 50;
    b = 1;
  } else if (w < 510) {
    g = 1;
    b = (510 - w) / 20;
  } else if (w < 580) {
    r = (w - 510) / 70;
    g = 1;
  } else if (w < 645) {
    r = 1;
    g = (645 - w) / 65;
  } else {
    r = 1;
  }
  const edge =
    w < 420 ? 0.35 + 0.65 * ((w - 380) / 40) : w > 660 ? 0.35 + 0.65 * ((700 - w) / 40) : 1;
  return [
    Math.round(255 * Math.pow(clamp(r * edge, 0, 1), 0.85)),
    Math.round(255 * Math.pow(clamp(g * edge, 0, 1), 0.85)),
    Math.round(255 * Math.pow(clamp(b * edge, 0, 1), 0.85)),
  ];
}

function refractVec(dir: Point, normal: Point, n1: number, n2: number): Point | null {
  const eta = n1 / n2;
  const cosI = -(dir.x * normal.x + dir.y * normal.y);
  const sin2T = eta * eta * Math.max(0, 1 - cosI * cosI);
  if (sin2T >= 1) return null;
  const cosT = Math.sqrt(1 - sin2T);
  return {
    x: eta * dir.x + (eta * cosI - cosT) * normal.x,
    y: eta * dir.y + (eta * cosI - cosT) * normal.y,
  };
}

function intersectRaySeg(o: Point, d: Point, a: Point, b: Point): Point | null {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const denom = d.x * ey - d.y * ex;
  if (Math.abs(denom) < 1e-9) return null;
  const rx = a.x - o.x;
  const ry = a.y - o.y;
  const u = (rx * ey - ry * ex) / denom;
  const s = (rx * d.y - ry * d.x) / denom;
  if (u < 0 || s < -0.02 || s > 1.02) return null;
  return { x: o.x + d.x * u, y: o.y + d.y * u };
}

function intersectRayCircle(o: Point, d: Point, cx: number, cy: number, r: number): Point {
  const ox = o.x - cx;
  const oy = o.y - cy;
  const b = ox * d.x + oy * d.y;
  const c = ox * ox + oy * oy - r * r;
  const disc = Math.max(0, b * b - c);
  const u = Math.max(0, -b + Math.sqrt(disc));
  return { x: o.x + d.x * u, y: o.y + d.y * u };
}

function drawStaticGoniometer(ctx: CanvasCtx): void {
  // Soft studio shadow cast down-right onto green baize
  for (const [dx, dy, grow, alpha] of [
    [42, 48, 22, 0.16],
    [24, 30, 10, 0.25],
    [12, 14, 4, 0.36],
  ] as const) {
    ctx.fillStyle = `rgba(2,10,6,${alpha})`;
    ctx.beginPath();
    ctx.arc(CX + dx, CY + dy, RING_OUTER_R + grow, 0, TAU);
    ctx.fill();
  }

  // Stepped turned-brass 360-degree spectrometer ring
  ctx.beginPath();
  ctx.arc(CX, CY, RING_OUTER_R, 0, TAU);
  ctx.fillStyle = brassLinearGradient(
    ctx,
    CX - RING_OUTER_R,
    CY - RING_OUTER_R,
    CX + RING_OUTER_R,
    CY + RING_OUTER_R,
  );
  ctx.fill();

  ctx.beginPath();
  ctx.arc(CX, CY, RING_OUTER_R - 8, 0, TAU);
  ctx.strokeStyle = 'rgba(255,246,218,0.34)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Recessed matte-black velvet optical stage
  const stage = ctx.createRadialGradient(CX - 60, CY - 60, 20, CX, CY, STAGE_R);
  stage.addColorStop(0, '#171B20');
  stage.addColorStop(0.7, '#0D1014');
  stage.addColorStop(1, '#06080A');
  ctx.beginPath();
  ctx.arc(CX, CY, STAGE_R, 0, TAU);
  ctx.fillStyle = stage;
  ctx.fill();

  // Engraved degree graduations around the brass vernier perimeter
  for (let deg = 0; deg < 360; deg += 5) {
    const a = degToRad(deg);
    const major = deg % 30 === 0;
    const mid = deg % 15 === 0;
    const r0 = STAGE_R + 4;
    const r1 = STAGE_R + (major ? 22 : mid ? 15 : 10);
    ctx.strokeStyle = major ? '#2A1B08' : 'rgba(42,27,8,0.58)';
    ctx.lineWidth = major ? 2.2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(CX + Math.cos(a) * r0, CY + Math.sin(a) * r0);
    ctx.lineTo(CX + Math.cos(a) * r1, CY + Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = '#261706';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [deg, label] of [
    [-90, '0°'],
    [0, '90°'],
    [90, '180°'],
    [180, '270°'],
  ] as const) {
    const a = degToRad(deg);
    ctx.fillText(label, CX + Math.cos(a) * (STAGE_R + 44), CY + Math.sin(a) * (STAGE_R + 44));
  }

  // Left brass collimator telescope barrel aimed at BEAM_ANGLE (-24 deg)
  ctx.save();
  ctx.translate(CX, CY);
  ctx.rotate(BEAM_ANGLE);
  ctx.fillStyle = 'rgba(2,10,6,0.42)';
  roundedRectPath(ctx, -740, -24, 396, 70, 10);
  ctx.fill();

  const tube = ctx.createLinearGradient(0, -34, 0, 34);
  tube.addColorStop(0, '#5A3B14');
  tube.addColorStop(0.24, '#F5DEB0');
  tube.addColorStop(0.55, '#B6863E');
  tube.addColorStop(0.88, '#462C0D');
  tube.addColorStop(1, '#7D5724');
  roundedRectPath(ctx, -748, -32, 326, 64, 8);
  ctx.fillStyle = tube;
  ctx.fill();

  // Knurled dark brass focus collar and objective sleeve
  roundedRectPath(ctx, -560, -39, 54, 78, 5);
  ctx.fillStyle = '#1D2126';
  ctx.fill();
  roundedRectPath(ctx, -422, -24, 74, 48, 4);
  ctx.fillStyle = tube;
  ctx.fill();

  // Warm tungsten slit aperture glow at rear lamp housing
  const lamp = ctx.createRadialGradient(-748, 0, 2, -748, 0, 28);
  lamp.addColorStop(0, '#FFFDF2');
  lamp.addColorStop(0.5, '#F6C870');
  lamp.addColorStop(1, 'rgba(246,200,112,0)');
  ctx.fillStyle = lamp;
  ctx.beginPath();
  ctx.arc(-748, 0, 28, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawOpticalScene(
  ctx: CanvasCtx,
  rotRad: number,
  incidenceDeg: number,
  rayCount: number,
): void {
  const dirIn: Point = { x: Math.cos(BEAM_ANGLE), y: Math.sin(BEAM_ANGLE) };
  const beamOrigin: Point = {
    x: CX - dirIn.x * 348,
    y: CY - dirIn.y * 348,
  };

  // Rotating central brass leveling platform with 3 thumbscrews
  ctx.save();
  ctx.beginPath();
  ctx.arc(CX + 8, CY + 10, PRISM_R + 18, 0, TAU);
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(CX, CY, PRISM_R + 16, 0, TAU);
  ctx.fillStyle = brassLinearGradient(
    ctx,
    CX - PRISM_R,
    CY - PRISM_R,
    CX + PRISM_R,
    CY + PRISM_R,
    true,
  );
  ctx.fill();

  ctx.beginPath();
  ctx.arc(CX, CY, PRISM_R + 6, 0, TAU);
  ctx.fillStyle = '#14181E';
  ctx.fill();

  for (let k = 0; k < 3; k += 1) {
    const a = -Math.PI * 0.5 + rotRad + (k * TAU) / 3 + Math.PI / 3;
    drawScrew(
      ctx,
      CX + Math.cos(a) * (PRISM_R - 8),
      CY + Math.sin(a) * (PRISM_R - 8),
      10,
      a,
      'brass',
    );
  }
  ctx.restore();

  // Equilateral 60-degree flint glass prism vertices
  const verts: readonly [Point, Point, Point] = [
    {
      x: CX + PRISM_R * Math.cos(-Math.PI * 0.5 + rotRad),
      y: CY + PRISM_R * Math.sin(-Math.PI * 0.5 + rotRad),
    },
    {
      x: CX + PRISM_R * Math.cos(Math.PI / 6 + rotRad),
      y: CY + PRISM_R * Math.sin(Math.PI / 6 + rotRad),
    },
    {
      x: CX + PRISM_R * Math.cos((5 * Math.PI) / 6 + rotRad),
      y: CY + PRISM_R * Math.sin((5 * Math.PI) / 6 + rotRad),
    },
  ];
  const [vTop, vBr, vBl] = verts;

  // Outward unit normals of left face (vTop -> vBl) and right face (vTop -> vBr)
  const n1Ang = (-5 * Math.PI) / 6 + rotRad;
  const n1: Point = { x: Math.cos(n1Ang), y: Math.sin(n1Ang) };
  const n2Ang = -Math.PI / 6 + rotRad;
  const n2: Point = { x: Math.cos(n2Ang), y: Math.sin(n2Ang) };

  const hit1 = intersectRaySeg(beamOrigin, dirIn, vTop, vBl) ?? { x: CX - 75, y: CY };

  // Curved brass-framed matte ivory projection screen mounted along the right arc
  ctx.save();
  ctx.beginPath();
  ctx.arc(CX, CY, STAGE_R - 4, degToRad(14), degToRad(66));
  ctx.strokeStyle = '#EFE6D2';
  ctx.lineWidth = 18;
  ctx.lineCap = 'butt';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(CX, CY, STAGE_R + 5, degToRad(12), degToRad(68));
  ctx.strokeStyle = '#B88943';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();

  // Collimated incoming white beam + faint Fresnel partial reflection
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,250,236,0.22)';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(beamOrigin.x, beamOrigin.y);
  ctx.lineTo(hit1.x, hit1.y);
  ctx.stroke();

  ctx.strokeStyle = '#FFFDF5';
  ctx.lineWidth = 7.5;
  ctx.stroke();

  const dot1 = dirIn.x * n1.x + dirIn.y * n1.y;
  const refl: Point = { x: dirIn.x - 2 * dot1 * n1.x, y: dirIn.y - 2 * dot1 * n1.y };
  const reflEnd = intersectRayCircle(hit1, refl, CX, CY, STAGE_R - 6);
  ctx.strokeStyle = 'rgba(255,250,236,0.20)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(hit1.x, hit1.y);
  ctx.lineTo(reflEnd.x, reflEnd.y);
  ctx.stroke();

  // Trace real Snell dispersion rays across 400..680 nm through the flint prism
  const nRays = Math.max(12, Math.round(rayCount));
  let dLineDevDeg = 60;
  for (let i = 0; i < nRays; i += 1) {
    const u = i / (nRays - 1);
    const lamNm = lerp(400, 680, u);
    const nGlass = flintRefractiveIndex(lamNm);
    const rgb = wavelengthToRgb(lamNm);
    const dirInside = refractVec(dirIn, n1, 1, nGlass);
    if (!dirInside) continue;
    const hit2 = intersectRaySeg(hit1, dirInside, vTop, vBr);
    if (!hit2) continue;
    const dirOut = refractVec(dirInside, { x: -n2.x, y: -n2.y }, nGlass, 1);
    if (!dirOut) continue;
    const screenPt = intersectRayCircle(hit2, dirOut, CX, CY, STAGE_R - 6);

    if (Math.abs(lamNm - 588) < 12) {
      const res = tracePrismRay(degToRad(incidenceDeg), Math.PI / 3, nGlass);
      dLineDevDeg = (res.deviationRad * 180) / Math.PI;
    }

    // Internal dispersing beam inside the optical glass
    ctx.strokeStyle = rgba(rgb, 0.24);
    ctx.lineWidth = 4.8;
    ctx.beginPath();
    ctx.moveTo(hit1.x, hit1.y);
    ctx.lineTo(hit2.x, hit2.y);
    ctx.stroke();

    // Emerging spectral ray to the curved ivory screen
    ctx.strokeStyle = rgba(rgb, 0.42);
    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(hit2.x, hit2.y);
    ctx.lineTo(screenPt.x, screenPt.y);
    ctx.stroke();

    ctx.strokeStyle = rgba(rgb, 0.88);
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Illuminated spectral spot on the matte ivory collector strip
    ctx.fillStyle = rgba(rgb, 0.86);
    ctx.beginPath();
    ctx.arc(screenPt.x, screenPt.y, 7.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Crystal optical flint-glass prism body layered over internal rays
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(vTop.x, vTop.y);
  ctx.lineTo(vBr.x, vBr.y);
  ctx.lineTo(vBl.x, vBl.y);
  ctx.closePath();

  const glass = ctx.createLinearGradient(vBl.x, vTop.y, vBr.x, vBl.y);
  glass.addColorStop(0, 'rgba(228,244,248,0.28)');
  glass.addColorStop(0.45, 'rgba(182,216,228,0.10)');
  glass.addColorStop(0.85, 'rgba(210,236,244,0.20)');
  glass.addColorStop(1, 'rgba(244,252,255,0.34)');
  ctx.fillStyle = glass;
  ctx.fill();

  ctx.strokeStyle = 'rgba(232,248,255,0.82)';
  ctx.lineWidth = 2.8;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Specular top-left bevel catchlight along entrance face
  ctx.strokeStyle = 'rgba(255,255,255,0.58)';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(lerp(vTop.x, vBl.x, 0.08), lerp(vTop.y, vBl.y, 0.08));
  ctx.lineTo(lerp(vTop.x, vBl.x, 0.42), lerp(vTop.y, vBl.y, 0.42));
  ctx.stroke();
  ctx.restore();

  // Brass vernier readout plaque attached to the lower-left base rim
  const px = 160;
  const py = 746;
  roundedRectPath(ctx, px, py, 336, 118, 8);
  ctx.fillStyle = '#14191D';
  ctx.fill();
  ctx.strokeStyle = brassLinearGradient(ctx, px, py, px + 336, py + 118);
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#EFE6D2';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`SF10   i = ${incidenceDeg.toFixed(1)}°`, px + 24, py + 38);
  ctx.fillStyle = '#E5BE74';
  ctx.fillText(`δ(588) = ${dLineDevDeg.toFixed(1)}°`, px + 24, py + 82);
}

const DEFAULTS: PrismProps = {
  apexDeg: 60,
  baseIncidenceDeg: 61,
  sweepDeg: 6.2,
  rayCount: 34,
  caption: true,
};

export const prism: Plate<PrismProps> = definePlate<PrismProps>({
  name: 'prism',
  title: 'Dispersive Flint Prism',
  about:
    'A collimated white beam enters a 60-degree flint glass prism and splits by Snell dispersion.',
  duration: 24,
  theme: 'bench',
  surface: 'green-baize',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<PrismProps>): void {
    const cfg: PrismProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const incidenceDeg = clamp(
      cfg.baseIncidenceDeg - cfg.sweepDeg * Math.sin((TAU * t) / 24),
      54.5,
      72,
    );
    // Incoming beam is at -24 deg and unrotated left face normal is at -150 deg, so i1 = 54 + rotDeg
    const rotRad = degToRad(incidenceDeg - 54);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'green-baize', STAGE_WIDTH, STAGE_HEIGHT, 73);

      if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
        const layer = goniometerCache.get('goniometer', () =>
          createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => drawStaticGoniometer(octx)),
        );
        if (layer) ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        else drawStaticGoniometer(ctx);
      } else {
        drawStaticGoniometer(ctx);
      }

      drawOpticalScene(ctx, rotRad, incidenceDeg, cfg.rayCount);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Dispersive Flint Prism', {
          surface: 'green-baize',
          formula: 'n₁ sin θ₁ = n₂ sin θ₂',
        });
      }
    });
  },
});
