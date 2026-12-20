import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
} from '../types';
import { TAU, clamp, lerp, roundedRectPath, safeRadius } from '../core/math';
import { createLayerCache, createOffscreen } from '../core/cache';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient, drawBrassRod } from '../materials/brass';
import { drawWatchGlass } from '../materials/glass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export const GOVERNOR_GRAVITY = 9.80665;
export const GOVERNOR_MIN_ANGLE = 0.24;
export const GOVERNOR_MAX_ANGLE = 1.18;

export interface SteamGovernorProps {
  armLength: number;
  gravity: number;
  meanOmega: number;
  surgeAmp: number;
  caption: boolean;
}

export interface GovernorKinematics {
  omega: number;
  spinAngle: number;
  theta: number;
  sleeveNorm: number;
  valveOpening: number;
}

const staticLayerCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

/** Critical angular speed w_c = sqrt(g / L) below which flyballs rest on the lower stop. */
export function governorCriticalOmega(armLength: number, gravity = GOVERNOR_GRAVITY): number {
  return Math.sqrt(Math.max(0.1, gravity) / Math.max(0.05, armLength));
}

/** Exact conical-pendulum equilibrium angle: cos(theta) = g / (w^2 * L). */
export function governorAngle(
  omega: number,
  armLength: number,
  gravity = GOVERNOR_GRAVITY,
  minAngle = GOVERNOR_MIN_ANGLE,
  maxAngle = GOVERNOR_MAX_ANGLE,
): number {
  const L = Math.max(0.05, armLength);
  const g = Math.max(0.1, gravity);
  const denom = omega * omega * L;
  if (denom <= g) return minAngle;
  return clamp(Math.acos(clamp(g / denom, -1, 1)), minAngle, maxAngle);
}

/** Throttle butterfly opening in [0, 1], linear in sleeve height z = 2 L_s cos(theta). */
export function throttleOpening(
  theta: number,
  minAngle = GOVERNOR_MIN_ANGLE,
  maxAngle = GOVERNOR_MAX_ANGLE,
): number {
  const cMin = Math.cos(minAngle);
  const cMax = Math.cos(maxAngle);
  return clamp((Math.cos(theta) - cMax) / Math.max(1e-6, cMin - cMax), 0, 1);
}

/** Smooth closed-form speed surge and its exact integral spin angle phi(t). */
export function governorKinematics(t: number, cfg: SteamGovernorProps): GovernorKinematics {
  const time = Number.isFinite(t) ? t : 0;
  const w0 = Math.max(1, cfg.meanOmega);
  const a1 = Math.max(0, cfg.surgeAmp);
  const a2 = a1 * 0.36;
  const f1 = TAU / 24;
  const f2 = TAU / 12;
  const p1 = 0.25;
  const p2 = -0.5;

  const omega = Math.max(0.5, w0 + a1 * Math.sin(f1 * time + p1) + a2 * Math.sin(f2 * time + p2));
  const spinAngle =
    w0 * time -
    (a1 / f1) * (Math.cos(f1 * time + p1) - Math.cos(p1)) -
    (a2 / f2) * (Math.cos(f2 * time + p2) - Math.cos(p2));
  const theta = governorAngle(omega, cfg.armLength, cfg.gravity);
  const valveOpening = throttleOpening(theta);
  return { omega, spinAngle, theta, sleeveNorm: 1 - valveOpening, valveOpening };
}

function drawStaticBedAndHousing(ctx: CanvasCtx): void {
  const gx = 700;
  const vx = 1410;
  const vy = 620;

  ctx.save();
  for (const [dx, dy, alpha] of [
    [28, 30, 0.16],
    [14, 16, 0.24],
  ] as const) {
    ctx.fillStyle = `rgba(18,22,28,${alpha})`;
    roundedRectPath(ctx, 310 + dx, 868 + dy, 1320, 92, 16);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(gx + dx * 1.1, 865 + dy * 0.8, 175, 42, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(vx + dx, vy + dy, 148, 0, TAU);
    ctx.fill();
  }

  const bed = ctx.createLinearGradient(310, 868, 310, 960);
  bed.addColorStop(0, '#444C56');
  bed.addColorStop(0.25, '#2C323A');
  bed.addColorStop(0.82, '#1A1E24');
  bed.addColorStop(1, '#111418');
  roundedRectPath(ctx, 310, 868, 1320, 92, 14);
  ctx.fillStyle = bed;
  ctx.fill();
  ctx.strokeStyle = 'rgba(230,238,244,0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = 'rgba(230,238,246,0.16)';
  ctx.fillRect(326, 871, 1288, 5);
  for (const bx of [356, 560, 1110, 1584]) drawScrew(ctx, bx, 914, 12, 0.5, 'steel');

  ctx.beginPath();
  ctx.moveTo(gx - 132, 870);
  ctx.lineTo(gx - 84, 725);
  ctx.lineTo(gx + 84, 725);
  ctx.lineTo(gx + 132, 870);
  ctx.closePath();
  const ped = ctx.createLinearGradient(gx - 132, 725, gx + 132, 870);
  ped.addColorStop(0, '#505964');
  ped.addColorStop(0.35, '#2F363F');
  ped.addColorStop(1, '#171B20');
  ctx.fillStyle = ped;
  ctx.fill();
  ctx.strokeStyle = 'rgba(218,228,236,0.22)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  roundedRectPath(ctx, 386, 754, 58, 118, 8);
  ctx.fillStyle = ped;
  ctx.fill();
  ctx.fillStyle = brassLinearGradient(ctx, 434, 770, 456, 830);
  ctx.fillRect(434, 774, 18, 58);

  ctx.beginPath();
  ctx.moveTo(1018, 870);
  ctx.lineTo(1042, 482);
  ctx.lineTo(1078, 482);
  ctx.lineTo(1102, 870);
  ctx.closePath();
  const stan = ctx.createLinearGradient(1018, 482, 1102, 870);
  stan.addColorStop(0, '#525B66');
  stan.addColorStop(0.5, '#2F353E');
  stan.addColorStop(1, '#191D23');
  ctx.fillStyle = stan;
  ctx.fill();
  ctx.strokeStyle = 'rgba(220,230,238,0.22)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const pipeG = ctx.createLinearGradient(0, vy - 78, 0, vy + 78);
  pipeG.addColorStop(0, '#E8C58E');
  pipeG.addColorStop(0.24, '#B98746');
  pipeG.addColorStop(0.68, '#6B471C');
  pipeG.addColorStop(1, '#3D270E');
  ctx.fillStyle = pipeG;
  ctx.fillRect(1188, vy - 68, 446, 136);
  for (const fx of [1180, 1622]) {
    roundedRectPath(ctx, fx, vy - 102, 34, 204, 6);
    ctx.fillStyle = brassLinearGradient(ctx, fx, vy - 102, fx + 34, vy + 102);
    ctx.fill();
    for (const fy of [vy - 76, vy, vy + 76]) drawScrew(ctx, fx + 17, fy, 7.5, 0.3, 'brass');
  }

  ctx.fillStyle = ped;
  ctx.fillRect(vx - 68, vy + 122, 136, 148);

  ctx.beginPath();
  ctx.arc(vx, vy, 142, 0, TAU);
  ctx.fillStyle = brassLinearGradient(ctx, vx - 142, vy - 142, vx + 142, vy + 142, true);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,238,200,0.34)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * TAU + Math.PI / 8;
    drawScrew(ctx, vx + Math.cos(a) * 124, vy + Math.sin(a) * 124, 6.5, a, 'brass');
  }

  // Neutral engraved brass serial plate on plinth
  roundedRectPath(ctx, 592, 886, 216, 56, 5);
  ctx.fillStyle = brassLinearGradient(ctx, 592, 886, 808, 942);
  ctx.fill();
  ctx.strokeStyle = 'rgba(54,34,12,0.72)';
  ctx.lineWidth = 2;
  ctx.stroke();
  drawScrew(ctx, 612, 914, 5.5, 0.2, 'blued');
  drawScrew(ctx, 788, 914, 5.5, 1.1, 'blued');
  ctx.fillStyle = '#201508';
  ctx.font = fontSpec('serif', 28, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('No. 14', 700, 915);
  ctx.restore();
}

function drawStaticLayer(ctx: CanvasCtx): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = staticLayerCache.get('gov_static_v2', () =>
      createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => drawStaticBedAndHousing(octx)),
    );
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  drawStaticBedAndHousing(ctx);
}

function drawBevelDrive(ctx: CanvasCtx, gx: number, spin: number): void {
  ctx.save();
  const shaftG = ctx.createLinearGradient(0, 788, 0, 818);
  shaftG.addColorStop(0, '#5A626C');
  shaftG.addColorStop(0.28, '#E6ECF2');
  shaftG.addColorStop(0.68, '#7A838E');
  shaftG.addColorStop(1, '#2D333B');
  ctx.fillStyle = shaftG;
  ctx.fillRect(344, 789, 286, 28);

  const phase = (((spin * 6) % TAU) + TAU) % TAU;
  ctx.fillStyle = '#2B323A';
  ctx.beginPath();
  ctx.moveTo(608, 756);
  ctx.lineTo(646, 772);
  ctx.lineTo(646, 834);
  ctx.lineTo(608, 850);
  ctx.closePath();
  ctx.fill();
  for (let i = -3; i <= 3; i += 1) {
    const f = clamp((i + (phase / TAU - 0.5)) / 3.4, -1, 1);
    const ty = 803 + f * 38;
    const h = Math.max(2, 9 * Math.cos(f * 1.15));
    ctx.fillStyle = i % 2 === 0 ? '#D4DCE4' : '#7C8692';
    ctx.fillRect(612, ty - h * 0.5, 32, h);
  }

  ctx.fillStyle = '#363E48';
  ctx.beginPath();
  ctx.moveTo(gx - 56, 744);
  ctx.lineTo(gx + 56, 744);
  ctx.lineTo(gx + 42, 776);
  ctx.lineTo(gx - 42, 776);
  ctx.closePath();
  ctx.fill();
  for (let i = -4; i <= 4; i += 1) {
    const f = clamp((i + (phase / TAU - 0.5)) / 4.2, -1, 1);
    const tx = gx + f * 48;
    const w = Math.max(2, 9 * Math.cos(f * 1.2));
    ctx.fillStyle = f < 0 ? '#DCE3EA' : '#6A737E';
    ctx.fillRect(tx - w * 0.5, 748, w, 25);
  }
  ctx.restore();
}

function drawThrottleValve(
  ctx: CanvasCtx,
  vx: number,
  vy: number,
  opening: number,
  t: number,
): void {
  const boreR = 100;
  const discAng = lerp(Math.PI * 0.48, 0.04, opening);

  ctx.save();
  const bore = ctx.createRadialGradient(vx - 16, vy - 18, 12, vx, vy, boreR);
  bore.addColorStop(0, '#2B3238');
  bore.addColorStop(0.75, '#13171B');
  bore.addColorStop(1, '#080A0C');
  ctx.beginPath();
  ctx.arc(vx, vy, boreR, 0, TAU);
  ctx.fillStyle = bore;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(vx, vy, boreR - 3, 0, TAU);
  ctx.clip();
  ctx.strokeStyle = `rgba(232,240,244,${(0.08 + opening * 0.24).toFixed(3)})`;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  const flowSpeed = 48 + opening * 150;
  for (let i = -3; i <= 3; i += 1) {
    const lane = i * 24;
    const offset = ((t * flowSpeed + i * 37) % 110) - 55;
    ctx.beginPath();
    ctx.moveTo(vx - boreR, vy + lane);
    ctx.quadraticCurveTo(
      vx + offset * 0.2,
      vy + lane * lerp(0.18, 1, opening),
      vx + boreR,
      vy + lane,
    );
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(vx, vy);
  ctx.rotate(discAng);
  roundedRectPath(ctx, -86, -9, 172, 18, 6);
  ctx.fillStyle = brassLinearGradient(ctx, -84, -10, 84, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(42,26,8,0.75)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, TAU);
  ctx.fillStyle = brassRadialGradient(ctx, 0, 0, 17);
  ctx.fill();
  ctx.restore();
  ctx.restore();

  drawWatchGlass(ctx, vx, vy, boreR - 2, 0.2);

  roundedRectPath(ctx, vx - 108, vy - 208, 216, 48, 6);
  ctx.fillStyle = '#1E2329';
  ctx.fill();
  ctx.strokeStyle = brassLinearGradient(ctx, vx - 108, vy - 208, vx + 108, vy - 160);
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.fillStyle = '#EFE6D2';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`VALVE ${String(Math.round(opening * 100)).padStart(3, ' ')}%`, vx, vy - 183);
  ctx.restore();
}

function drawFlyballSide(
  ctx: CanvasCtx,
  gx: number,
  pivotY: number,
  sleeveY: number,
  theta: number,
  phi: number,
): void {
  const armPx = 376;
  const cosP = Math.cos(phi);
  const depth = Math.sin(phi);
  const bx = gx + armPx * Math.sin(theta) * cosP;
  const by = pivotY + armPx * Math.cos(theta) + depth * 32;
  const jx = lerp(gx, bx, 0.56);
  const jy = lerp(pivotY, by, 0.56);
  const ballR = safeRadius(66 * (1 + 0.14 * depth), 24);

  ctx.save();
  const sx = bx + 90 + (1 - depth) * 28;
  const sy = 900 + depth * 18;
  const sh = ctx.createRadialGradient(sx, sy, 6, sx, sy, ballR * 1.15);
  sh.addColorStop(0, 'rgba(18,22,28,0.22)');
  sh.addColorStop(1, 'rgba(18,22,28,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(sx, sy, ballR * 1.15, ballR * 0.34, 0, 0, TAU);
  ctx.fill();

  const drawSteelLink = (x0: number, y0: number, x1: number, y1: number, thick: number): void => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1) return;
    ctx.save();
    ctx.translate(x0, y0);
    ctx.rotate(Math.atan2(y1 - y0, x1 - x0));
    const lg = ctx.createLinearGradient(0, -thick * 0.5, 0, thick * 0.5);
    lg.addColorStop(0, '#363E48');
    lg.addColorStop(0.28, '#DCE4EC');
    lg.addColorStop(0.62, '#79838E');
    lg.addColorStop(1, '#242A30');
    roundedRectPath(ctx, -4, -thick * 0.5, len + 8, thick, thick * 0.45);
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.restore();
  };

  drawSteelLink(jx, jy, gx + cosP * 28, sleeveY, 13);
  drawSteelLink(gx, pivotY, bx, by, 16);

  ctx.beginPath();
  ctx.arc(jx, jy, 11, 0, TAU);
  ctx.fillStyle = brassRadialGradient(ctx, jx, jy, 11);
  ctx.fill();

  const ballG = ctx.createRadialGradient(
    bx - ballR * 0.36,
    by - ballR * 0.38,
    safeRadius(ballR * 0.06, 1),
    bx,
    by,
    ballR,
  );
  ballG.addColorStop(0, '#FFF8E2');
  ballG.addColorStop(0.22, '#E9C378');
  ballG.addColorStop(0.56, '#A87730');
  ballG.addColorStop(0.86, '#503411');
  ballG.addColorStop(1, '#78572A');
  ctx.beginPath();
  ctx.arc(bx, by, ballR, 0, TAU);
  ctx.fillStyle = ballG;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(bx, by, ballR, 0, TAU);
  ctx.clip();
  const bounce = ctx.createRadialGradient(
    bx + ballR * 0.46,
    by + ballR * 0.5,
    4,
    bx + ballR * 0.36,
    by + ballR * 0.42,
    ballR * 0.85,
  );
  bounce.addColorStop(0, 'rgba(196,208,220,0.34)');
  bounce.addColorStop(1, 'rgba(196,208,220,0)');
  ctx.fillStyle = bounce;
  ctx.fillRect(bx - ballR, by - ballR, ballR * 2, ballR * 2);
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,244,212,0.24)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(bx, by, ballR, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawSpindleAndLinkage(
  ctx: CanvasCtx,
  gx: number,
  pivotY: number,
  sleeveY: number,
  kin: GovernorKinematics,
): void {
  const fulcrumX = 1060;
  const fulcrumY = 500;
  const vx = 1410;
  const vy = 620;

  ctx.save();
  const spinG = ctx.createLinearGradient(gx - 15, 0, gx + 15, 0);
  spinG.addColorStop(0, '#3C434C');
  spinG.addColorStop(0.32, '#EEF2F6');
  spinG.addColorStop(0.65, '#8A939E');
  spinG.addColorStop(1, '#2B3038');
  ctx.fillStyle = spinG;
  ctx.fillRect(gx - 14, pivotY - 46, 28, 560);

  if (Math.sin(kin.spinAngle) > -0.25) {
    ctx.fillStyle = 'rgba(26,32,38,0.48)';
    ctx.fillRect(gx + Math.cos(kin.spinAngle) * 10 - 2, pivotY + 18, 4, 490);
  }

  ctx.beginPath();
  ctx.arc(gx, pivotY - 58, 22, 0, TAU);
  ctx.fillStyle = brassRadialGradient(ctx, gx, pivotY - 58, 22);
  ctx.fill();
  roundedRectPath(ctx, gx - 34, pivotY - 18, 68, 36, 10);
  ctx.fillStyle = brassLinearGradient(ctx, gx - 34, pivotY - 18, gx + 34, pivotY + 18);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(gx, pivotY, 10, 0, TAU);
  ctx.fillStyle = '#2B3138';
  ctx.fill();

  roundedRectPath(ctx, gx - 38, sleeveY - 30, 76, 60, 8);
  ctx.fillStyle = brassLinearGradient(ctx, gx - 38, sleeveY - 30, gx + 38, sleeveY + 30);
  ctx.fill();
  ctx.fillStyle = '#533815';
  ctx.fillRect(gx - 38, sleeveY - 10, 76, 20);
  ctx.fillStyle = brassLinearGradient(ctx, gx - 30, sleeveY - 8, gx + 30, sleeveY + 8);
  ctx.fillRect(gx - 30, sleeveY - 7, 60, 14);

  const leverAng = Math.atan2(sleeveY - fulcrumY, gx - fulcrumX);
  const bellRightX = fulcrumX + Math.cos(leverAng + Math.PI) * 190;
  const bellRightY = fulcrumY + Math.sin(leverAng + Math.PI) * 190;
  const crankAng = lerp(Math.PI * 0.48, 0.04, kin.valveOpening) - Math.PI * 0.5;
  const valvePinX = vx + Math.cos(crankAng) * 76;
  const valvePinY = vy + Math.sin(crankAng) * 76;

  drawBrassRod(ctx, gx + 12, sleeveY, bellRightX, bellRightY, 16);
  drawBrassRod(ctx, bellRightX, bellRightY, valvePinX, valvePinY, 12);
  drawBrassRod(ctx, vx, vy, valvePinX, valvePinY, 14);

  for (const [px, py, r] of [
    [fulcrumX, fulcrumY, 16],
    [bellRightX, bellRightY, 11],
    [valvePinX, valvePinY, 10],
  ] as const) {
    ctx.beginPath();
    ctx.arc(px, py, r, 0, TAU);
    ctx.fillStyle = brassRadialGradient(ctx, px, py, r);
    ctx.fill();
  }

  const rpm = Math.round((kin.omega * 60) / TAU);
  roundedRectPath(ctx, fulcrumX - 96, 650, 192, 48, 6);
  ctx.fillStyle = '#1E2329';
  ctx.fill();
  ctx.strokeStyle = brassLinearGradient(ctx, fulcrumX - 96, 650, fulcrumX + 96, 698);
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.fillStyle = '#F2C97D';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${String(rpm).padStart(3, ' ')} RPM`, fulcrumX, 675);
  ctx.restore();
}

const DEFAULTS: SteamGovernorProps = {
  armLength: 0.3,
  gravity: GOVERNOR_GRAVITY,
  meanOmega: 7.7,
  surgeAmp: 1.9,
  caption: true,
};

export const steamGovernor: Plate<SteamGovernorProps> = definePlate<SteamGovernorProps>({
  name: 'steam-governor',
  title: 'Watt Centrifugal Governor',
  about: 'Spinning brass flyballs rise with angular speed and close a linked steam throttle valve.',
  duration: 24,
  theme: 'bench',
  surface: 'brushed-steel',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<SteamGovernorProps>): void {
    const cfg: SteamGovernorProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const kin = governorKinematics(t, cfg);
    const gx = 700;
    const pivotY = 178;
    const sleeveY = pivotY + 2 * 210 * Math.cos(kin.theta);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'brushed-steel', STAGE_WIDTH, STAGE_HEIGHT, 31);
      drawStaticLayer(ctx);
      drawBevelDrive(ctx, gx, kin.spinAngle);

      const sides = [kin.spinAngle, kin.spinAngle + Math.PI].sort(
        (a, b) => Math.sin(a) - Math.sin(b),
      );
      drawFlyballSide(ctx, gx, pivotY, sleeveY, kin.theta, sides[0]);
      drawSpindleAndLinkage(ctx, gx, pivotY, sleeveY, kin);
      drawThrottleValve(ctx, 1410, 620, kin.valveOpening, t);
      drawFlyballSide(ctx, gx, pivotY, sleeveY, kin.theta, sides[1]);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Watt Centrifugal Governor', {
          surface: 'brushed-steel',
          formula: 'cos θ = g / (ω² L)',
        });
      }
    });
  },
});
