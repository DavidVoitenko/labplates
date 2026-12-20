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
import { TAU, clamp, degToRad, safeRadius } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient, drawBrassRod } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export const SOLAR_MU_AU = TAU * TAU;
export const DAYS_PER_YEAR = 365.25636;
export const MOON_ORBITS_PER_YEAR = 13.36875;

export interface PlanetSpec {
  readonly name: string;
  readonly semiMajorAU: number;
  readonly eccentricity: number;
  readonly argPerihelionDeg: number;
  readonly meanAnomaly0Deg: number;
  readonly radiusPx: number;
  readonly lightColor: string;
  readonly midColor: string;
  readonly darkColor: string;
  readonly gearTeeth: number;
}

export const INNER_PLANETS: readonly PlanetSpec[] = [
  {
    name: 'Mercury',
    semiMajorAU: 0.387098,
    eccentricity: 0.20563,
    argPerihelionDeg: 29,
    meanAnomaly0Deg: 42,
    radiusPx: 21,
    lightColor: '#E5DCCB',
    midColor: '#9E9382',
    darkColor: '#3A342D',
    gearTeeth: 16,
  },
  {
    name: 'Venus',
    semiMajorAU: 0.723332,
    eccentricity: 0.00677,
    argPerihelionDeg: 55,
    meanAnomaly0Deg: 148,
    radiusPx: 28,
    lightColor: '#FFF4D4',
    midColor: '#D9B16E',
    darkColor: '#5B401B',
    gearTeeth: 24,
  },
  {
    name: 'Earth',
    semiMajorAU: 1.0,
    eccentricity: 0.01671,
    argPerihelionDeg: 103,
    meanAnomaly0Deg: 242,
    radiusPx: 32,
    lightColor: '#9CD2EE',
    midColor: '#256791',
    darkColor: '#0A2234',
    gearTeeth: 32,
  },
  {
    name: 'Mars',
    semiMajorAU: 1.523679,
    eccentricity: 0.0934,
    argPerihelionDeg: 286,
    meanAnomaly0Deg: 332,
    radiusPx: 26,
    lightColor: '#F6AE7E',
    midColor: '#BD512C',
    darkColor: '#48180C',
    gearTeeth: 42,
  },
];

export interface OrbitalState {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly trueAnomaly: number;
  readonly eccentricAnomaly: number;
  readonly speedAU: number;
}

export interface OrreryProps {
  yearsPerSecond: number;
  startYear: number;
  caption: boolean;
}

const ZODIAC_HOUSES = [
  'ARI',
  'TAU',
  'GEM',
  'CAN',
  'LEO',
  'VIR',
  'LIB',
  'SCO',
  'SAG',
  'CAP',
  'AQU',
  'PIS',
] as const;

/** Kepler's third law T = a^(3/2) in sidereal years for semi-major axis in AU. */
export function keplerPeriodYears(semiMajorAU: number): number {
  return Math.pow(Math.max(1e-6, semiMajorAU), 1.5);
}

/** Solves Kepler's equation M = E - e sin(E) via Newton-Raphson iteration. */
export function solveKepler(meanAnomaly: number, eccentricity: number): number {
  const e = clamp(eccentricity, 0, 0.95);
  const turns = Math.floor((meanAnomaly + Math.PI) / TAU);
  const m = meanAnomaly - turns * TAU;
  let E = m + e * Math.sin(m);
  for (let i = 0; i < 8; i += 1) {
    E -= (E - e * Math.sin(E) - m) / Math.max(1e-8, 1 - e * Math.cos(E));
  }
  return turns * TAU + E;
}

/** Heliocentric orbital position (AU) and vis-viva speed (AU/yr) at timeYears. */
export function orbitalState(
  semiMajorAU: number,
  eccentricity: number,
  argPerihelionRad: number,
  timeYears: number,
  meanAnomaly0 = 0,
): OrbitalState {
  const a = Math.max(1e-5, semiMajorAU);
  const e = clamp(eccentricity, 0, 0.95);
  const M = meanAnomaly0 + (TAU * timeYears) / keplerPeriodYears(a);
  const E = solveKepler(M, e);
  const r = a * (1 - e * Math.cos(E));
  const halfE = E * 0.5;
  const trueAnomaly =
    2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(halfE), Math.sqrt(1 - e) * Math.cos(halfE));
  const lon = trueAnomaly + argPerihelionRad;
  const speedAU = Math.sqrt(Math.max(0, SOLAR_MU_AU * (2 / Math.max(1e-6, r) - 1 / a)));
  return {
    x: r * Math.cos(lon),
    y: r * Math.sin(lon),
    r,
    trueAnomaly,
    eccentricAnomaly: E,
    speedAU,
  };
}

const CX = 960;
const CY = 508;
const OUTER_R = 478;
const DECK_R = 398;
const PX_PER_AU = 212;
const BASE_PAD = 76;
const BASE_SIZE = (OUTER_R + BASE_PAD) * 2;
const baseCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

function renderStaticBase(ctx: CanvasCtx, cx: number, cy: number): void {
  ctx.save();
  for (const [dx, dy, dr, a] of [
    [32, 38, 20, 0.17],
    [18, 22, 10, 0.26],
    [8, 10, 3, 0.38],
  ] as const) {
    ctx.fillStyle = `rgba(3,12,7,${a})`;
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, OUTER_R + dr, 0, TAU);
    ctx.fill();
  }

  // Heavy turned brass outer casing
  ctx.fillStyle = brassLinearGradient(ctx, cx - OUTER_R, cy - OUTER_R, cx + OUTER_R, cy + OUTER_R);
  ctx.beginPath();
  ctx.arc(cx, cy, OUTER_R, 0, TAU);
  ctx.fill();

  // Wide silvered-brass zodiacal graduation ring so house divisions never fade out
  const ringGrad = ctx.createRadialGradient(cx - 120, cy - 120, 80, cx, cy, OUTER_R - 12);
  ringGrad.addColorStop(0, '#F0DFB6');
  ringGrad.addColorStop(0.68, '#D2B170');
  ringGrad.addColorStop(1, '#946E34');
  ctx.fillStyle = ringGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, OUTER_R - 12, 0, TAU);
  ctx.fill();

  // Concentric engraved ring rules separating degree track and zodiac house band
  for (const rr of [DECK_R + 24, OUTER_R - 18]) {
    ctx.strokeStyle = 'rgba(34,22,8,0.68)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, TAU);
    ctx.stroke();
  }

  // 360-degree graduation ticks and bold 30-degree zodiac house dividers
  for (let deg = 0; deg < 360; deg += 2) {
    const rad = degToRad(deg - 90);
    const house = deg % 30 === 0;
    const ten = deg % 10 === 0;
    const r0 = DECK_R + 3;
    const r1 = house ? OUTER_R - 14 : ten ? DECK_R + 24 : DECK_R + 13;
    ctx.strokeStyle = house ? '#1D1306' : ten ? 'rgba(30,19,7,0.78)' : 'rgba(36,24,9,0.44)';
    ctx.lineWidth = house ? 2.6 : ten ? 1.6 : 0.9;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
    ctx.stroke();
  }

  // Engraved 12 zodiac house names centered in each 30-degree sector
  ctx.fillStyle = '#1E1407';
  ctx.font = fontSpec('serif', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labelR = DECK_R + 46;
  for (let i = 0; i < ZODIAC_HOUSES.length; i += 1) {
    const rad = degToRad(i * 30 + 15 - 90);
    ctx.save();
    ctx.translate(cx + Math.cos(rad) * labelR, cy + Math.sin(rad) * labelR);
    ctx.rotate(rad + Math.PI * 0.5);
    ctx.fillText(ZODIAC_HOUSES[i], 0, 0);
    ctx.restore();
  }

  for (let i = 0; i < 6; i += 1) {
    const a = degToRad(i * 60 + 30);
    drawScrew(
      ctx,
      cx + Math.cos(a) * (OUTER_R - 6),
      cy + Math.sin(a) * (OUTER_R - 6),
      5.2,
      a + 0.4,
      'brass',
    );
  }

  // Recessed ebony clockwork deck
  const deck = ctx.createRadialGradient(cx - 110, cy - 110, 40, cx, cy, DECK_R);
  deck.addColorStop(0, '#22262B');
  deck.addColorStop(0.65, '#13161A');
  deck.addColorStop(1, '#0A0C0F');
  ctx.fillStyle = deck;
  ctx.beginPath();
  ctx.arc(cx, cy, DECK_R, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx + 3, cy + 3, DECK_R - 3, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = '#C49449';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, DECK_R, 0, TAU);
  ctx.stroke();

  // Central sunken horological gear pit
  const pitR = 128;
  const pit = ctx.createRadialGradient(cx, cy, 18, cx, cy, pitR);
  pit.addColorStop(0, '#08090B');
  pit.addColorStop(0.85, '#101216');
  pit.addColorStop(1, '#060709');
  ctx.fillStyle = pit;
  ctx.beginPath();
  ctx.arc(cx, cy, pitR, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(201,155,83,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Inlaid eccentric Keplerian brass tracks
  for (const p of INNER_PLANETS) {
    const omega = degToRad(p.argPerihelionDeg);
    ctx.strokeStyle = 'rgba(222,182,110,0.30)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let s = 0; s <= 96; s += 1) {
      const nu = (s / 96) * TAU;
      const rAU =
        (p.semiMajorAU * (1 - p.eccentricity * p.eccentricity)) /
        (1 + p.eccentricity * Math.cos(nu));
      const px = cx + Math.cos(nu + omega) * rAU * PX_PER_AU;
      const py = cy - Math.sin(nu + omega) * rAU * PX_PER_AU;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

function drawStaticBase(ctx: CanvasCtx): void {
  const ox = CX - OUTER_R - BASE_PAD;
  const oy = CY - OUTER_R - BASE_PAD;
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = baseCache.get('orrery-base-v2', () =>
      createOffscreen(BASE_SIZE, BASE_SIZE, (octx) =>
        renderStaticBase(octx, BASE_SIZE * 0.5, BASE_SIZE * 0.5),
      ),
    );
    if (layer) {
      ctx.drawImage(layer, ox, oy, BASE_SIZE, BASE_SIZE);
      return;
    }
  }
  renderStaticBase(ctx, CX, CY);
}

function drawSpurGear(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  radius: number,
  teeth: number,
  angle: number,
  burnished: boolean,
): void {
  const r = safeRadius(radius, 12);
  const n = Math.max(8, Math.round(teeth));
  const toothH = clamp(r * 0.12, 4, 9);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const a0 = (i / n) * TAU;
    const step = TAU / n;
    const rIn = r - toothH * 0.45;
    const rOut = r + toothH * 0.55;
    const pts: readonly [number, number][] = [
      [a0, rIn],
      [a0 + step * 0.18, rOut],
      [a0 + step * 0.48, rOut],
      [a0 + step * 0.66, rIn],
    ];
    for (let k = 0; k < pts.length; k += 1) {
      const x = Math.cos(pts[k][0]) * pts[k][1];
      const y = Math.sin(pts[k][0]) * pts[k][1];
      if (i === 0 && k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }
  ctx.closePath();
  ctx.fillStyle = brassLinearGradient(ctx, -r, -r, r, r, burnished);
  ctx.fill();
  ctx.strokeStyle = 'rgba(46,28,8,0.68)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#0C0E11';
  for (let s = 0; s < 5; s += 1) {
    const a0 = (s / 5) * TAU + 0.14;
    const a1 = ((s + 1) / 5) * TAU - 0.14;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, a0, a1);
    ctx.arc(0, 0, r * 0.28, a1, a0, true);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawPlanetSurfaceDetails(
  ctx: CanvasCtx,
  name: string,
  px: number,
  py: number,
  pr: number,
  spin: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, TAU);
  ctx.clip();
  ctx.translate(px, py);

  if (name === 'Mercury') {
    for (const [ox, oy, cr] of [
      [-0.32, -0.22, 0.22],
      [0.24, -0.1, 0.26],
      [-0.1, 0.34, 0.18],
      [0.34, 0.36, 0.15],
      [-0.46, 0.16, 0.14],
    ] as const) {
      const cx = ox * pr;
      const cy = oy * pr;
      ctx.fillStyle = 'rgba(54,46,38,0.48)';
      ctx.beginPath();
      ctx.arc(cx, cy, cr * pr, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,232,216,0.34)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx - 1, cy - 1, cr * pr, -2.4, -0.3);
      ctx.stroke();
    }
  } else if (name === 'Venus') {
    ctx.rotate(-0.35);
    for (let b = -3; b <= 3; b += 1) {
      const by = b * pr * 0.26;
      ctx.strokeStyle = b % 2 === 0 ? 'rgba(255,244,210,0.34)' : 'rgba(146,102,42,0.32)';
      ctx.lineWidth = pr * 0.2;
      ctx.beginPath();
      ctx.moveTo(-pr * 1.1, by);
      ctx.quadraticCurveTo(0, by + Math.sin(spin + b) * pr * 0.18, pr * 1.1, by - pr * 0.08);
      ctx.stroke();
    }
  } else if (name === 'Earth') {
    const drift = ((spin * 0.45) % 2) - 1;
    ctx.fillStyle = '#4B824E';
    for (const [cx, cy, rx, ry, rot] of [
      [-0.36 + drift * 0.22, -0.18, 0.38, 0.26, -0.3],
      [0.28 + drift * 0.22, 0.06, 0.32, 0.42, 0.25],
      [-0.12 + drift * 0.22, 0.42, 0.34, 0.18, -0.15],
    ] as const) {
      ctx.beginPath();
      ctx.ellipse(cx * pr, cy * pr, rx * pr, ry * pr, rot, 0, TAU);
      ctx.fill();
    }
    // Polar ice cap and delicate cloud wisps
    ctx.fillStyle = 'rgba(244,250,255,0.72)';
    ctx.beginPath();
    ctx.ellipse(0, -pr * 0.84, pr * 0.56, pr * 0.22, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.44)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(-pr * 0.1, pr * 0.1, pr * 0.65, -2.5, -1.1);
    ctx.moveTo(-pr * 0.55, pr * 0.28);
    ctx.quadraticCurveTo(0, pr * 0.14, pr * 0.55, pr * 0.34);
    ctx.stroke();
  } else if (name === 'Mars') {
    ctx.fillStyle = 'rgba(98,32,16,0.52)';
    ctx.beginPath();
    ctx.ellipse(-pr * 0.12, pr * 0.1, pr * 0.54, pr * 0.22, -0.25, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(pr * 0.28, -pr * 0.2, pr * 0.24, pr * 0.32, 0.3, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(248,242,236,0.82)';
    ctx.beginPath();
    ctx.ellipse(0, -pr * 0.84, pr * 0.48, pr * 0.2, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawPlanetArmAndGlobe(
  ctx: CanvasCtx,
  spec: PlanetSpec,
  timeYears: number,
  idx: number,
): { x: number; y: number } {
  const omega = degToRad(spec.argPerihelionDeg);
  const m0 = degToRad(spec.meanAnomaly0Deg);
  const state = orbitalState(spec.semiMajorAU, spec.eccentricity, omega, timeYears, m0);
  const px = CX + state.x * PX_PER_AU;
  const py = CY - state.y * PX_PER_AU;
  const pr = safeRadius(spec.radiusPx, 8);

  const period = keplerPeriodYears(spec.semiMajorAU);
  const arcDt = period * 0.15;
  ctx.save();
  ctx.lineCap = 'round';
  for (let s = 0; s < 12; s += 1) {
    const u0 = s / 12;
    const u1 = (s + 1) / 12;
    const st0 = orbitalState(
      spec.semiMajorAU,
      spec.eccentricity,
      omega,
      timeYears - (1 - u0) * arcDt,
      m0,
    );
    const st1 = orbitalState(
      spec.semiMajorAU,
      spec.eccentricity,
      omega,
      timeYears - (1 - u1) * arcDt,
      m0,
    );
    ctx.strokeStyle = `rgba(232,188,108,${(0.05 + 0.38 * u1 * u1).toFixed(3)})`;
    ctx.lineWidth = 1.6 + u1 * 2.2;
    ctx.beginPath();
    ctx.moveTo(CX + st0.x * PX_PER_AU, CY - st0.y * PX_PER_AU);
    ctx.lineTo(CX + st1.x * PX_PER_AU, CY - st1.y * PX_PER_AU);
    ctx.stroke();
  }

  // Deep cast shadow of cantilever arm and planet globe on the ebony deck
  const shDx = 15 + idx * 3;
  const shDy = 19 + idx * 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.48)';
  ctx.lineWidth = 9.5;
  ctx.beginPath();
  ctx.moveTo(CX + shDx, CY + shDy);
  ctx.lineTo(px + shDx, py + shDy);
  ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.56)';
  ctx.beginPath();
  ctx.arc(px + shDx, py + shDy, pr * 1.12, 0, TAU);
  ctx.fill();

  // Substantial brass arm + turned cradle cup beneath globe
  drawBrassRod(ctx, CX, CY, px, py, 8.2 - idx * 0.5);
  ctx.fillStyle = brassRadialGradient(ctx, px, py, pr * 0.62);
  ctx.beginPath();
  ctx.arc(px, py, pr * 0.62, 0, TAU);
  ctx.fill();

  // Base planetary sphere lit from the central Sun
  const dx = CX - px;
  const dy = CY - py;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / dist;
  const uy = dy / dist;
  const globe = ctx.createRadialGradient(
    px + ux * pr * 0.44,
    py + uy * pr * 0.44,
    safeRadius(pr * 0.08, 0.5),
    px,
    py,
    pr,
  );
  globe.addColorStop(0, spec.lightColor);
  globe.addColorStop(0.5, spec.midColor);
  globe.addColorStop(1, spec.darkColor);
  ctx.fillStyle = globe;
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, TAU);
  ctx.fill();

  drawPlanetSurfaceDetails(ctx, spec.name, px, py, pr, timeYears * 3.2 + idx);

  // Night-side terminator shadow so day/night lighting from the Sun stays coherent
  const term = ctx.createRadialGradient(
    px + ux * pr * 0.52,
    py + uy * pr * 0.52,
    pr * 0.25,
    px - ux * pr * 0.2,
    py - uy * pr * 0.2,
    pr * 1.12,
  );
  term.addColorStop(0, 'rgba(255,248,224,0.16)');
  term.addColorStop(0.62, 'rgba(0,0,0,0)');
  term.addColorStop(1, 'rgba(4,6,10,0.68)');
  ctx.fillStyle = term;
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,244,218,0.30)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
  return { x: px, y: py };
}

function drawEarthMoon(ctx: CanvasCtx, earth: { x: number; y: number }, years: number): void {
  const ang = years * MOON_ORBITS_PER_YEAR * TAU + 0.8;
  const mx = earth.x + Math.cos(ang) * 50;
  const my = earth.y - Math.sin(ang) * 50;
  const mr = 9.5;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath();
  ctx.arc(mx + 14, my + 18, mr * 1.05, 0, TAU);
  ctx.fill();
  drawBrassRod(ctx, earth.x, earth.y, mx, my, 3.2);
  const mg = ctx.createRadialGradient(mx - 3, my - 3, 1, mx, my, mr);
  mg.addColorStop(0, '#FFFFFF');
  mg.addColorStop(0.55, '#C4C9CE');
  mg.addColorStop(1, '#464C54');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(72,78,86,0.42)';
  ctx.beginPath();
  ctx.arc(mx - 2.5, my + 1.5, 3.2, 0, TAU);
  ctx.arc(mx + 2.8, my - 2.2, 2.2, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawSunAndCounter(ctx: CanvasCtx, timeYears: number): void {
  const sunR = 34;
  ctx.save();
  const glow = ctx.createRadialGradient(CX, CY, sunR * 0.4, CX, CY, sunR * 3.6);
  glow.addColorStop(0, 'rgba(255,222,138,0.46)');
  glow.addColorStop(0.45, 'rgba(232,168,68,0.14)');
  glow.addColorStop(1, 'rgba(232,168,68,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(CX, CY, sunR * 3.6, 0, TAU);
  ctx.fill();

  ctx.fillStyle = brassRadialGradient(ctx, CX, CY, sunR + 6);
  ctx.beginPath();
  ctx.arc(CX, CY, sunR + 6, 0, TAU);
  ctx.fill();

  const sun = ctx.createRadialGradient(CX - 10, CY - 10, 4, CX, CY, sunR);
  sun.addColorStop(0, '#FFFDF0');
  sun.addColorStop(0.32, '#FFE08E');
  sun.addColorStop(0.76, '#D98E2B');
  sun.addColorStop(1, '#7A420D');
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(CX, CY, sunR, 0, TAU);
  ctx.fill();

  // Year readout cartouche mounted outside the brass ring on the right bench
  const wx = 1528;
  const wy = 478;
  ctx.fillStyle = 'rgba(3,10,6,0.46)';
  ctx.fillRect(wx + 8, wy + 10, 224, 60);
  ctx.fillStyle = '#121619';
  ctx.fillRect(wx, wy, 224, 60);
  ctx.strokeStyle = '#C99B53';
  ctx.lineWidth = 2.4;
  ctx.strokeRect(wx, wy, 224, 60);
  ctx.fillStyle = '#F2E5C6';
  ctx.font = fontSpec('mono', 28, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`YR ${timeYears.toFixed(2)}`, wx + 112, wy + 31);
  ctx.restore();
}

const DEFAULTS: OrreryProps = {
  yearsPerSecond: 1 / 12,
  startYear: 0,
  caption: true,
};

export const orrery: Plate<OrreryProps> = definePlate<OrreryProps>({
  name: 'orrery',
  title: 'Brass Orrery',
  about:
    'Four inner planets orbit a brass sun at real Keplerian speeds driven by meshed clockwork gears.',
  duration: 30,
  theme: 'bench',
  surface: 'green-baize',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<OrreryProps>): void {
    const cfg: OrreryProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const years = cfg.startYear + t * cfg.yearsPerSecond;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'green-baize', STAGE_WIDTH, STAGE_HEIGHT, 31);
      drawStaticBase(ctx);

      const baseAngle = years * TAU;
      drawSpurGear(ctx, CX + 62, CY - 50, 44, 18, -baseAngle * (32 / 18), true);
      drawSpurGear(ctx, CX - 64, CY + 46, 40, 16, -baseAngle * (32 / 16) + 0.3, true);
      drawSpurGear(ctx, CX, CY, 90, 34, baseAngle * 0.55, false);
      drawSpurGear(ctx, CX, CY, 58, 24, baseAngle * 1.15, true);

      let earthPos = { x: CX + PX_PER_AU, y: CY };
      for (let i = INNER_PLANETS.length - 1; i >= 0; i -= 1) {
        const pos = drawPlanetArmAndGlobe(ctx, INNER_PLANETS[i], years, i);
        if (INNER_PLANETS[i].name === 'Earth') earthPos = pos;
      }

      drawEarthMoon(ctx, earthPos, years);
      drawSunAndCounter(ctx, years);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Brass Orrery', {
          surface: 'green-baize',
          formula: 'T² = a³',
        });
      }
    });
  },
});
