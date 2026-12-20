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
import { TAU, degToRad, roundedRectPath, safeRadius } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient, drawBrassRod } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface TideConstituent {
  readonly name: string;
  readonly speedDegPerHr: number;
  readonly amplitude: number;
  readonly phaseDeg: number;
}

export const KELVIN_CONSTITUENTS: readonly TideConstituent[] = [
  { name: 'M2', speedDegPerHr: 28.9841042, amplitude: 1.0, phaseDeg: 0 },
  { name: 'S2', speedDegPerHr: 30.0, amplitude: 0.46, phaseDeg: 28 },
  { name: 'N2', speedDegPerHr: 28.4397295, amplitude: 0.21, phaseDeg: 142 },
  { name: 'K1', speedDegPerHr: 15.0410686, amplitude: 0.34, phaseDeg: 205 },
  { name: 'O1', speedDegPerHr: 13.9430356, amplitude: 0.26, phaseDeg: 78 },
];

export interface TidePredictorProps {
  hoursPerSecond: number;
  startHour: number;
  windowHours: number;
  caption: boolean;
}

/** Single harmonic constituent displacement A * cos(ωt - φ). */
export function constituentDisplacement(c: TideConstituent, hours: number): number {
  return c.amplitude * Math.cos(degToRad(c.speedDegPerHr * hours - c.phaseDeg));
}

/** Composite ocean tide height from linear superposition of harmonic constituents. */
export function tideHeight(
  hours: number,
  constituents: readonly TideConstituent[] = KELVIN_CONSTITUENTS,
): number {
  let sum = 0;
  for (const c of constituents) {
    sum += constituentDisplacement(c, hours);
  }
  return sum;
}

/** Fortnightly spring-neap beat period between M2 and S2 in solar hours. */
export function springNeapPeriodHours(): number {
  return 360 / (KELVIN_CONSTITUENTS[1].speedDegPerHr - KELVIN_CONSTITUENTS[0].speedDegPerHr);
}

const FRAME_LEFT = 148;
const FRAME_RIGHT = 1142;
const TOP_BEAM_Y = 126;
const BOT_BEAM_Y = 858;
const DRUM_X = 1226;
const DRUM_Y = 176;
const DRUM_W = 536;
const DRUM_H = 636;
const DRUM_MID_Y = DRUM_Y + DRUM_H * 0.5;
const PULLEY_R = 23;
const STROKE_PX = 42;
const TIDE_PX_PER_M = 114;

interface CrankSlot {
  readonly x: number;
  readonly baseY: number;
  readonly upper: boolean;
}

const CRANK_SLOTS: readonly CrankSlot[] = [
  { x: 280, baseY: 326, upper: true },
  { x: 432, baseY: 658, upper: false },
  { x: 584, baseY: 326, upper: true },
  { x: 736, baseY: 658, upper: false },
  { x: 888, baseY: 326, upper: true },
];

const frameCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

function renderStaticMachine(ctx: CanvasCtx): void {
  ctx.save();
  // Soft shadows cast down-right across the Carrara marble table
  for (const [dx, dy, a] of [
    [28, 34, 0.14],
    [16, 20, 0.22],
  ] as const) {
    ctx.fillStyle = `rgba(26,24,20,${a})`;
    roundedRectPath(ctx, FRAME_LEFT - 18 + dx, BOT_BEAM_Y + 8 + dy, 1662, 62, 10);
    ctx.fill();
    roundedRectPath(ctx, DRUM_X + dx, DRUM_Y + dy, DRUM_W, DRUM_H, 10);
    ctx.fill();
  }

  // Heavy blued-iron base plinth spanning both the pulley rack and chart drum
  const baseGrad = ctx.createLinearGradient(0, BOT_BEAM_Y, 0, BOT_BEAM_Y + 72);
  baseGrad.addColorStop(0, '#363E47');
  baseGrad.addColorStop(0.35, '#21272E');
  baseGrad.addColorStop(1, '#12161B');
  roundedRectPath(ctx, FRAME_LEFT - 18, BOT_BEAM_Y, 1656, 68, 8);
  ctx.fillStyle = baseGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(218,224,230,0.22)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Brass levelling feet beneath the base plinth
  for (const fx of [FRAME_LEFT + 34, 960, DRUM_X + DRUM_W - 60]) {
    ctx.fillStyle = brassLinearGradient(ctx, fx - 26, BOT_BEAM_Y + 68, fx + 26, BOT_BEAM_Y + 86);
    roundedRectPath(ctx, fx - 26, BOT_BEAM_Y + 66, 52, 20, 5);
    ctx.fill();
  }

  // Upper and lower horizontal turned-brass bridge beams and vertical columns
  drawBrassRod(ctx, FRAME_LEFT, TOP_BEAM_Y, FRAME_RIGHT, TOP_BEAM_Y, 22);
  drawBrassRod(ctx, FRAME_LEFT, BOT_BEAM_Y - 10, FRAME_RIGHT, BOT_BEAM_Y - 10, 18);
  for (const px of [FRAME_LEFT + 14, FRAME_RIGHT - 18]) {
    drawBrassRod(ctx, px, TOP_BEAM_Y - 14, px, BOT_BEAM_Y, 26);
    ctx.fillStyle = brassRadialGradient(ctx, px, TOP_BEAM_Y - 22, 18);
    ctx.beginPath();
    ctx.arc(px, TOP_BEAM_Y - 22, 18, 0, TAU);
    ctx.fill();
  }

  // Twin vertical polished steel guide rails for the pen carriage
  for (const rx of [1096, 1130]) {
    const steel = ctx.createLinearGradient(rx - 4, 0, rx + 4, 0);
    steel.addColorStop(0, '#5A626B');
    steel.addColorStop(0.4, '#ECEFF2');
    steel.addColorStop(1, '#3B424A');
    ctx.fillStyle = steel;
    ctx.fillRect(rx - 3.5, TOP_BEAM_Y + 10, 7, BOT_BEAM_Y - TOP_BEAM_Y - 20);
  }

  // Five recessed bronze bearing plates and engraved constituent badges
  ctx.font = fontSpec('serif', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < CRANK_SLOTS.length; i += 1) {
    const slot = CRANK_SLOTS[i];
    const c = KELVIN_CONSTITUENTS[i];
    // Vertical steel slide rail behind each Scotch yoke
    ctx.fillStyle = '#4B535C';
    ctx.fillRect(slot.x - 4, slot.baseY - 118, 8, 236);

    // Bearing pedestal ring
    ctx.fillStyle = brassLinearGradient(
      ctx,
      slot.x - 66,
      slot.baseY - 66,
      slot.x + 66,
      slot.baseY + 66,
      true,
    );
    ctx.beginPath();
    ctx.arc(slot.x, slot.baseY, 66, 0, TAU);
    ctx.fill();

    // Engraved brass constituent nameplate mounted on top or bottom beam
    const ny = slot.upper ? TOP_BEAM_Y + 34 : BOT_BEAM_Y - 56;
    roundedRectPath(ctx, slot.x - 36, ny - 18, 72, 36, 4);
    ctx.fillStyle = '#1E2329';
    ctx.fill();
    ctx.strokeStyle = '#C99B53';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#F2E5C6';
    ctx.fillText(c.name, slot.x, ny + 1);
  }

  // Fixed brass anchor lug on left column + top-right idler sheave
  drawScrew(ctx, FRAME_LEFT + 14, 520, 9, 0.4, 'brass');
  drawBrassRod(ctx, 1010, TOP_BEAM_Y + 12, 1010, 224, 10);

  // Cylindrical archival chart drum with turned brass end caps
  const capH = 26;
  for (const cy of [DRUM_Y - capH, DRUM_Y + DRUM_H]) {
    ctx.fillStyle = brassLinearGradient(ctx, DRUM_X, cy, DRUM_X + DRUM_W, cy + capH);
    roundedRectPath(ctx, DRUM_X - 10, cy, DRUM_W + 20, capH, 6);
    ctx.fill();
  }
  drawBrassRod(ctx, DRUM_X + DRUM_W * 0.5, TOP_BEAM_Y, DRUM_X + DRUM_W * 0.5, DRUM_Y - capH, 16);
  drawBrassRod(
    ctx,
    DRUM_X + DRUM_W * 0.5,
    DRUM_Y + DRUM_H + capH,
    DRUM_X + DRUM_W * 0.5,
    BOT_BEAM_Y,
    16,
  );

  // Parchment paper sheet wrapped around the drum with cylindrical shading
  const paper = ctx.createLinearGradient(DRUM_X, DRUM_Y, DRUM_X, DRUM_Y + DRUM_H);
  paper.addColorStop(0, '#D4C7AD');
  paper.addColorStop(0.14, '#F5EFE0');
  paper.addColorStop(0.5, '#FAF5E8');
  paper.addColorStop(0.86, '#EFE4CD');
  paper.addColorStop(1, '#CBBBA0');
  ctx.fillStyle = paper;
  ctx.fillRect(DRUM_X, DRUM_Y, DRUM_W, DRUM_H);

  // Horizontal tidal height grid lines and mean sea level datum
  for (let m = -2; m <= 2; m += 1) {
    const gy = DRUM_MID_Y - m * TIDE_PX_PER_M;
    ctx.strokeStyle = m === 0 ? 'rgba(34,62,84,0.52)' : 'rgba(56,88,108,0.22)';
    ctx.lineWidth = m === 0 ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo(DRUM_X, gy);
    ctx.lineTo(DRUM_X + DRUM_W, gy);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(72,58,40,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(DRUM_X, DRUM_Y, DRUM_W, DRUM_H);
  ctx.restore();
}

function drawStaticMachine(ctx: CanvasCtx): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = frameCache.get('tide-machine-v1', () =>
      createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => renderStaticMachine(octx)),
    );
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  renderStaticMachine(ctx);
}

function drawPulleyWheel(ctx: CanvasCtx, x: number, y: number, r: number, spin: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.arc(4, 6, r + 2, 0, TAU);
  ctx.fill();

  ctx.fillStyle = brassRadialGradient(ctx, 0, 0, r);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = '#4A3112';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, r - 3, 0, TAU);
  ctx.stroke();

  ctx.rotate(spin);
  ctx.strokeStyle = '#3D260C';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r * 0.62, 0);
  ctx.lineTo(r * 0.62, 0);
  ctx.moveTo(0, -r * 0.62);
  ctx.lineTo(0, r * 0.62);
  ctx.stroke();

  ctx.fillStyle = '#E8EEF2';
  ctx.beginPath();
  ctx.arc(0, 0, 4.5, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawHarmonicCrank(
  ctx: CanvasCtx,
  slot: CrankSlot,
  c: TideConstituent,
  hours: number,
): { px: number; py: number } {
  const theta = degToRad(c.speedDegPerHr * hours - c.phaseDeg);
  const sign = slot.upper ? 1 : -1;
  const cr = c.amplitude * STROKE_PX;
  const pinX = slot.x + Math.sin(theta) * cr;
  const pinY = slot.baseY - sign * Math.cos(theta) * cr;

  ctx.save();
  // Rotating brass harmonic wheel with index pointer
  ctx.translate(slot.x, slot.baseY);
  ctx.fillStyle = brassRadialGradient(ctx, 0, 0, 56);
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#533816';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(72,46,16,0.45)';
  ctx.lineWidth = 2;
  for (let s = 0; s < 4; s += 1) {
    const a = theta + s * Math.PI * 0.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 12, Math.sin(a) * 12);
    ctx.lineTo(Math.cos(a) * 50, Math.sin(a) * 50);
    ctx.stroke();
  }
  ctx.restore();

  // Horizontal steel Scotch-yoke frame riding on the crank pin
  const yokeW = Math.max(58, cr * 2 + 26);
  ctx.save();
  roundedRectPath(ctx, slot.x - yokeW * 0.5, pinY - 10, yokeW, 20, 6);
  ctx.fillStyle = '#313840';
  ctx.fill();
  ctx.strokeStyle = '#C8D0D8';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  roundedRectPath(ctx, slot.x - yokeW * 0.5 + 8, pinY - 4, yokeW - 16, 8, 3);
  ctx.fillStyle = '#12161B';
  ctx.fill();

  // Turned brass eccentric crank pin inside the slot
  ctx.fillStyle = brassRadialGradient(ctx, pinX, pinY, 7);
  ctx.beginPath();
  ctx.arc(pinX, pinY, 7, 0, TAU);
  ctx.fill();

  // Vertical slide rod connecting yoke to the summing pulley
  const pulleyY = slot.upper ? pinY + 76 : pinY - 76;
  drawBrassRod(ctx, slot.x, pinY, slot.x, pulleyY, 7);
  drawPulleyWheel(ctx, slot.x, pulleyY, PULLEY_R, theta * 0.6);
  ctx.restore();

  return { px: slot.x, py: pulleyY };
}

function drawCordAndChart(
  ctx: CanvasCtx,
  pulleys: readonly { px: number; py: number }[],
  hours: number,
  windowHours: number,
): void {
  const heightM = tideHeight(hours);
  const penY = DRUM_MID_Y - heightM * TIDE_PX_PER_M;

  // Fixed upper-right guide sheave
  const guideX = 1010;
  const guideY = 224;
  drawPulleyWheel(ctx, guideX, guideY, 20, hours * 0.25);

  // Single continuous taut brass summing wire threading all five pulleys
  ctx.save();
  ctx.strokeStyle = '#2A1E10';
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(FRAME_LEFT + 14, 520);
  for (let i = 0; i < pulleys.length; i += 1) {
    const p = pulleys[i];
    const upper = CRANK_SLOTS[i].upper;
    ctx.lineTo(p.px - PULLEY_R * 0.72, p.py + (upper ? -PULLEY_R * 0.68 : PULLEY_R * 0.68));
    ctx.lineTo(p.px + PULLEY_R * 0.72, p.py + (upper ? -PULLEY_R * 0.68 : PULLEY_R * 0.68));
  }
  ctx.lineTo(guideX, guideY - 20);
  ctx.lineTo(1113, guideY - 20);
  ctx.lineTo(1113, penY);
  ctx.stroke();

  // Specular glint on the taut wire
  ctx.strokeStyle = 'rgba(255,236,192,0.52)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Weighted brass pen carriage sliding on the twin vertical steel rails
  roundedRectPath(ctx, 1084, penY - 22, 58, 44, 6);
  ctx.fillStyle = brassLinearGradient(ctx, 1084, penY - 22, 1142, penY + 22);
  ctx.fill();
  ctx.strokeStyle = '#4A3112';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Crimson-ink stylus arm reaching onto the rotating chart paper
  const penTipX = DRUM_X + 34;
  drawBrassRod(ctx, 1142, penY, penTipX, penY, 5.5);

  // Scrolling vertical 12-hour grid lines on the chart paper
  ctx.save();
  ctx.beginPath();
  ctx.rect(DRUM_X + 1, DRUM_Y + 1, DRUM_W - 2, DRUM_H - 2);
  ctx.clip();

  const pxPerHr = (DRUM_W - 34) / Math.max(12, windowHours);
  const firstTick = Math.ceil((hours - windowHours) / 12) * 12;
  ctx.strokeStyle = 'rgba(56,88,108,0.20)';
  ctx.lineWidth = 1;
  for (let h = firstTick; h <= hours; h += 12) {
    const gx = penTipX + (hours - h) * pxPerHr;
    ctx.beginPath();
    ctx.moveTo(gx, DRUM_Y);
    ctx.lineTo(gx, DRUM_Y + DRUM_H);
    ctx.stroke();
  }

  // Continuous crimson ink tide trace across the rolling parchment drum
  const samples = 220;
  ctx.strokeStyle = '#9E261B';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i <= samples; i += 1) {
    const u = i / samples;
    const h = hours - u * windowHours;
    const x = penTipX + u * (DRUM_W - 34);
    const y = DRUM_MID_Y - tideHeight(h) * TIDE_PX_PER_M;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Wet crimson ink nib dot at the stylus tip
  ctx.fillStyle = '#B8261B';
  ctx.beginPath();
  ctx.arc(penTipX, penY, 5.2, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Live tide height badge engraved on the lower plinth
  const signStr = heightM >= 0 ? '+' : '−';
  ctx.fillStyle = '#F2E7CF';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `${signStr}${Math.abs(heightM).toFixed(2)} m`,
    DRUM_X + DRUM_W * 0.5,
    BOT_BEAM_Y + 35,
  );
  ctx.restore();
}

const DEFAULTS: TidePredictorProps = {
  hoursPerSecond: 7.5,
  startHour: 12,
  windowHours: 96,
  caption: true,
};

export const tidePredictor: Plate<TidePredictorProps> = definePlate<TidePredictorProps>({
  name: 'tide-predictor',
  title: 'Kelvin Tide Predictor',
  about:
    'Five harmonic pulley cranks sum real astronomical tide constituents along a single cord to trace ocean height.',
  duration: 30,
  theme: 'paper',
  surface: 'marble',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<TidePredictorProps>): void {
    const cfg: TidePredictorProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const hours = cfg.startHour + t * cfg.hoursPerSecond;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'marble', STAGE_WIDTH, STAGE_HEIGHT, 53);
      drawStaticMachine(ctx);

      const pulleys: { px: number; py: number }[] = [];
      for (let i = 0; i < KELVIN_CONSTITUENTS.length; i += 1) {
        pulleys.push(drawHarmonicCrank(ctx, CRANK_SLOTS[i], KELVIN_CONSTITUENTS[i], hours));
      }
      drawCordAndChart(ctx, pulleys, hours, cfg.windowHours);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Kelvin Tide Predictor', {
          surface: 'marble',
          formula: 'h(t) = Σ Aᵢ cos(ωᵢt − φᵢ)',
        });
      }
    });
  },
});
