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
import { TAU, clamp, lerp, roundedRectPath, safeRadius } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient, drawBrassRod } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export const DEFAULT_VP_KM_S = 6.0;
export const DEFAULT_VS_KM_S = 3.5;

export interface SeismographProps {
  distanceKm: number;
  vpKmS: number;
  vsKmS: number;
  originLead: number;
  windowSeconds: number;
  caption: boolean;
}

export interface WaveArrivals {
  pArrival: number;
  sArrival: number;
  lag: number;
}

const BASE = { x: 132, y: 112, w: 1656, h: 800 } as const;
const DRUM = { x: 356, y: 96, w: 1096, h: 832 } as const;
const NIB_X = 1324;
const ACTIVE_Y = 516;
const PIVOT = { x: 1676, y: 516 } as const;
const WAVE_AMP = 134;

const staticLayerCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement>(4);

/** Crustal P- and S-wave arrival times (seconds) and Wadati S-P lag. */
export function waveArrivalTimes(
  distanceKm: number,
  vpKmS = DEFAULT_VP_KM_S,
  vsKmS = DEFAULT_VS_KM_S,
): WaveArrivals {
  const d = Math.max(0, distanceKm);
  const vp = Math.max(0.2, vpKmS);
  const vs = Math.max(0.1, Math.min(vsKmS, vp - 0.05));
  const pArrival = d / vp;
  const sArrival = d / vs;
  return { pArrival, sArrival, lag: sArrival - pArrival };
}

/** Causal synthetic ground-velocity waveform with microseisms, P-wave, S-wave, and coda. */
export function seismogramSignal(t: number, pArrival: number, sArrival: number): number {
  let y =
    0.021 * Math.sin(t * 2.9 + 0.3) +
    0.013 * Math.sin(t * 6.8 + 1.2) +
    0.008 * Math.cos(t * 11.4 + 0.5);

  if (t > pArrival) {
    const u = t - pArrival;
    const env = Math.min(1, u / 0.24) * Math.exp(-u / 2.2);
    y += env * 0.36 * (Math.sin(u * 29.4) + 0.42 * Math.sin(u * 46.8 + 0.8));
  }

  if (t > sArrival) {
    const u = t - sArrival;
    const env = Math.min(1, u / 0.32) * Math.exp(-u / 3.9);
    y +=
      env *
      0.92 *
      (Math.sin(u * 13.6) + 0.48 * Math.sin(u * 21.8 + 0.6) + 0.22 * Math.sin(u * 7.4 - 0.5));
  }

  if (t > sArrival + 1.2) {
    const u = t - (sArrival + 1.2);
    const env = Math.min(1, u / 0.9) * Math.exp(-u / 5.2);
    y += env * 0.24 * Math.sin(u * 9.2 + 0.4) * Math.cos(u * 2.0);
  }
  return y;
}

function drawInstrumentFrame(ctx: CanvasCtx): void {
  ctx.save();
  // Cast shadows on the woven linen desk
  for (const [dx, dy, grow, alpha] of [
    [40, 46, 20, 0.13],
    [24, 28, 10, 0.19],
    [12, 14, 2, 0.27],
  ] as const) {
    roundedRectPath(
      ctx,
      BASE.x + dx - grow * 0.5,
      BASE.y + dy - grow * 0.5,
      BASE.w + grow,
      BASE.h + grow,
      20,
    );
    ctx.fillStyle = `rgba(36,26,14,${alpha})`;
    ctx.fill();
  }

  // Heavy blackened cast-iron observatory bedplate
  const iron = ctx.createLinearGradient(BASE.x, BASE.y, BASE.x + BASE.w, BASE.y + BASE.h);
  iron.addColorStop(0, '#363C42');
  iron.addColorStop(0.45, '#22272C');
  iron.addColorStop(1, '#14171B');
  roundedRectPath(ctx, BASE.x, BASE.y, BASE.w, BASE.h, 16);
  ctx.fillStyle = iron;
  ctx.fill();
  ctx.strokeStyle = 'rgba(218,224,230,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Left clockwork drive housing and brass nameplate
  roundedRectPath(ctx, 158, 166, 174, 692, 10);
  ctx.fillStyle = '#191D21';
  ctx.fill();
  ctx.strokeStyle = 'rgba(201,155,83,0.42)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  roundedRectPath(ctx, 174, 214, 142, 54, 4);
  ctx.fillStyle = brassLinearGradient(ctx, 174, 214, 316, 268, true);
  ctx.fill();
  ctx.fillStyle = '#1B1308';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TYPE IV', 245, 242);

  // Horizontal steel axle connecting clockwork gear to the paper drum
  drawBrassRod(ctx, 246, ACTIVE_Y, DRUM.x + 8, ACTIVE_Y, 18);

  // Corner brass leveling bolts
  for (const [sx, sy, ang] of [
    [BASE.x + 26, BASE.y + 26, 0.3],
    [BASE.x + BASE.w - 26, BASE.y + 26, 1.4],
    [BASE.x + 26, BASE.y + BASE.h - 26, 2.1],
    [BASE.x + BASE.w - 26, BASE.y + BASE.h - 26, 0.9],
  ] as const) {
    drawScrew(ctx, sx, sy, 9, ang, 'brass');
  }
  ctx.restore();
}

function drawDrumCylinder(ctx: CanvasCtx): void {
  const { x, y, w, h } = DRUM;
  ctx.save();
  // Drum drop shadow onto bedplate
  roundedRectPath(ctx, x + 12, y + 18, w, h, 14);
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fill();

  // Turned brass end-flanges clamping the recording paper
  const flangeW = 28;
  for (const fx of [x - flangeW, x + w]) {
    const fg = ctx.createLinearGradient(0, y, 0, y + h);
    fg.addColorStop(0, '#6B481B');
    fg.addColorStop(0.24, '#F5DEB0');
    fg.addColorStop(0.54, '#B98A42');
    fg.addColorStop(0.84, '#593A14');
    fg.addColorStop(1, '#32200A');
    roundedRectPath(ctx, fx, y - 6, flangeW, h + 12, 6);
    ctx.fillStyle = fg;
    ctx.fill();
  }

  // Curved cream-parchment recording cylinder with 3D studio shading
  const paper = ctx.createLinearGradient(0, y, 0, y + h);
  paper.addColorStop(0, '#C7B89B');
  paper.addColorStop(0.12, '#EFE5CF');
  paper.addColorStop(0.3, '#FAF4E6');
  paper.addColorStop(0.62, '#EFE4CD');
  paper.addColorStop(0.88, '#C8B799');
  paper.addColorStop(1, '#8F7D61');
  roundedRectPath(ctx, x, y, w, h, 4);
  ctx.fillStyle = paper;
  ctx.fill();

  // Cylindrical printed chart rules (foreshortened near top and bottom)
  ctx.strokeStyle = 'rgba(84,116,120,0.22)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = -5; i <= 5; i += 1) {
    const phi = (i / 6) * (Math.PI * 0.44);
    const ry = y + h * 0.5 + Math.sin(phi) * (h * 0.48);
    ctx.moveTo(x, ry);
    ctx.lineTo(x + w, ry);
  }
  ctx.stroke();

  // Right-hand stylus mounting pedestal and magnetic damping yoke
  roundedRectPath(ctx, 1524, 186, 224, 652, 10);
  ctx.fillStyle = '#191D21';
  ctx.fill();
  ctx.strokeStyle = 'rgba(201,155,83,0.38)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Blued-steel horseshoe damping magnet around the pivot tower
  ctx.strokeStyle = '#3B4E64';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(PIVOT.x, PIVOT.y, 76, -Math.PI * 0.72, Math.PI * 0.72);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(216,232,248,0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(PIVOT.x - 2, PIVOT.y - 2, 76, -Math.PI * 0.68, -Math.PI * 0.1);
  ctx.stroke();
  ctx.restore();
}

function drawStaticSeismograph(ctx: CanvasCtx): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = staticLayerCache.get('seismo:v1', () => {
      const created = createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => {
        drawInstrumentFrame(octx);
        drawDrumCylinder(octx);
      });
      return created as OffscreenCanvas | HTMLCanvasElement;
    });
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  drawInstrumentFrame(ctx);
  drawDrumCylinder(ctx);
}

function drawDriveGear(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
): void {
  const teeth = 18;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  ctx.fillStyle = brassRadialGradient(ctx, 0, 0, radius + 12);
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i += 1) {
    const a = (i / (teeth * 2)) * TAU;
    const r = i % 2 === 0 ? radius + 10 : radius - 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();

  // Four weight-relief cutouts in the brass gear wheel
  ctx.fillStyle = '#191D21';
  for (let s = 0; s < 4; s += 1) {
    const a0 = (s / 4) * TAU + 0.2;
    const a1 = ((s + 1) / 4) * TAU - 0.2;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.72, a0, a1);
    ctx.arc(0, 0, radius * 0.32, a1, a0, true);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = brassRadialGradient(ctx, 0, 0, 14);
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawDrumTraces(
  ctx: CanvasCtx,
  quakeNow: number,
  windowS: number,
  arrivals: WaveArrivals,
): number {
  const leftX = DRUM.x + 14;
  const traceW = NIB_X - leftX;
  const pxPerSec = traceW / Math.max(2, windowS);

  ctx.save();
  roundedRectPath(ctx, DRUM.x + 2, DRUM.y + 2, DRUM.w - 4, DRUM.h - 4, 3);
  ctx.clip();

  // Scrolling 1-second vertical time-tick rules moving leftward across the drum
  const startSec = Math.floor(quakeNow - windowS);
  const endSec = Math.ceil(quakeNow + 3);
  ctx.strokeStyle = 'rgba(84,116,120,0.22)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let sec = startSec; sec <= endSec; sec += 1) {
    const gx = NIB_X - (quakeNow - sec) * pxPerSec;
    if (gx < DRUM.x || gx > DRUM.x + DRUM.w) continue;
    ctx.moveTo(gx, DRUM.y);
    ctx.lineTo(gx, DRUM.y + DRUM.h);
  }
  ctx.stroke();

  // Prior quiet rotation trace along upper cylinder band with a small calibration pulse
  const upperY = 236;
  ctx.strokeStyle = 'rgba(72,56,42,0.48)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= 180; i += 1) {
    const x = lerp(DRUM.x + 10, DRUM.x + DRUM.w - 10, i / 180);
    const sT = quakeNow - (NIB_X - x) / pxPerSec - 28;
    const pulse = Math.abs((((sT % 18) + 18) % 18) - 6) < 0.25 ? 18 : 0;
    const y = upperY - (0.018 * Math.sin(sT * 3.1) * WAVE_AMP + pulse);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Active live crimson-ink seismogram trace up to the stylus nib
  const samples = 320;
  ctx.strokeStyle = '#9E3424';
  ctx.lineWidth = 2.8;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  let currentY = ACTIVE_Y;
  for (let i = 0; i <= samples; i += 1) {
    const u = i / samples;
    const sampleT = quakeNow - (1 - u) * windowS;
    const x = leftX + u * traceW;
    const sig = seismogramSignal(sampleT, arrivals.pArrival, arrivals.sArrival);
    const y = ACTIVE_Y - sig * WAVE_AMP;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
    if (i === samples) currentY = y;
  }
  ctx.stroke();

  // On-paper inked arrival markers scrolling natively with the drum paper
  const pX = NIB_X - (quakeNow - arrivals.pArrival) * pxPerSec;
  const sX = NIB_X - (quakeNow - arrivals.sArrival) * pxPerSec;
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textBaseline = 'bottom';

  if (quakeNow >= arrivals.pArrival && pX >= DRUM.x + 24 && pX <= NIB_X) {
    ctx.strokeStyle = 'rgba(28,34,41,0.62)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(pX, 342);
    ctx.lineTo(pX, 686);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#1C2229';
    ctx.textAlign = 'center';
    ctx.fillText('P', pX, 336);
  }

  if (quakeNow >= arrivals.sArrival && sX >= DRUM.x + 24 && sX <= NIB_X) {
    ctx.strokeStyle = 'rgba(158,52,36,0.74)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(sX, 342);
    ctx.lineTo(sX, 686);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#9E3424';
    ctx.textAlign = 'center';
    ctx.fillText('S', sX, 336);

    if (pX >= DRUM.x + 24) {
      const midX = (pX + sX) * 0.5;
      ctx.strokeStyle = '#1C2229';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pX, 712);
      ctx.lineTo(sX, 712);
      ctx.stroke();
      ctx.fillStyle = '#1C2229';
      ctx.textBaseline = 'top';
      ctx.fillText(`Δt = ${arrivals.lag.toFixed(1)} s`, midX, 722);
    }
  }
  ctx.restore();
  return currentY;
}

function drawStylusArm(ctx: CanvasCtx, nibY: number): void {
  const dx = NIB_X - PIVOT.x;
  const dy = nibY - PIVOT.y;
  const ang = Math.atan2(dy, dx);
  const armLen = Math.hypot(dx, dy);

  ctx.save();
  // Moving cast shadow of the brass arm onto the curved paper
  ctx.strokeStyle = 'rgba(42,30,16,0.28)';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(PIVOT.x + 12, PIVOT.y + 18);
  ctx.lineTo(NIB_X + 10, nibY + 14);
  ctx.stroke();

  // Tapered brass stylus beam pivoting around the jeweled gimbal
  ctx.translate(PIVOT.x, PIVOT.y);
  ctx.rotate(ang);
  ctx.fillStyle = brassLinearGradient(ctx, -64, -10, armLen, 10);
  ctx.beginPath();
  ctx.moveTo(-66, -11);
  ctx.lineTo(armLen, -2.2);
  ctx.lineTo(armLen, 2.2);
  ctx.lineTo(-66, 11);
  ctx.closePath();
  ctx.fill();

  // Turned brass rear counterweight
  ctx.fillStyle = brassRadialGradient(ctx, -56, 0, 22);
  ctx.beginPath();
  ctx.arc(-56, 0, 22, 0, TAU);
  ctx.fill();

  // Jeweled pivot hub cap
  ctx.fillStyle = brassRadialGradient(ctx, 0, 0, 28);
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#9E3424';
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Wet crimson ink capillary tip touching the drum paper
  ctx.fillStyle = '#9E3424';
  ctx.beginPath();
  ctx.arc(NIB_X, nibY, safeRadius(5.5, 2), 0, TAU);
  ctx.fill();
}

const DEFAULTS: SeismographProps = {
  distanceKm: 42,
  vpKmS: DEFAULT_VP_KM_S,
  vsKmS: DEFAULT_VS_KM_S,
  originLead: 5.5,
  windowSeconds: 15,
  caption: true,
};

export const seismograph: Plate<SeismographProps> = definePlate<SeismographProps>({
  name: 'seismograph',
  title: 'Drum Seismograph',
  about:
    'Fast compressional P-waves arrive ahead of larger shear S-waves on a rotating paper drum.',
  duration: 16,
  theme: 'paper',
  surface: 'linen-paper',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<SeismographProps>): void {
    const cfg: SeismographProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? Math.max(0, frame.t) : 0;
    const arrivals = waveArrivalTimes(cfg.distanceKm, cfg.vpKmS, cfg.vsKmS);
    const quakeNow = t + cfg.originLead;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'linen-paper', STAGE_WIDTH, STAGE_HEIGHT, 41);
      drawStaticSeismograph(ctx);
      drawDriveGear(ctx, 245, ACTIVE_Y, 58, t * 0.48);
      drawDriveGear(ctx, 245, ACTIVE_Y + 114, 40, -t * 0.69 + 0.2);
      const nibY = drawDrumTraces(ctx, quakeNow, cfg.windowSeconds, arrivals);
      drawStylusArm(ctx, nibY);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Drum Seismograph', {
          surface: 'linen-paper',
          formula: 'Δt = d · (1/vₛ − 1/vₚ)',
        });
      }
    });
  },
});
