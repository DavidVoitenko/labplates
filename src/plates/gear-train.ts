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
import { TAU, degToRad, roundedRectPath, safeRadius } from '../core/math';
import { createLayerCache, createOffscreen } from '../core/cache';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export const PRESSURE_ANGLE_DEG = 20;

export interface GearTrainProps {
  driveOmega: number;
  caption: boolean;
}

export interface GearStageSpec {
  z1: number;
  z2: number;
  modulePx: number;
  beta: number;
}

export interface TrainKinematics {
  centers: readonly Point[];
  angles: readonly number[];
  omegas: readonly number[];
  totalRatio: number;
}

export const GEAR_STAGES: readonly GearStageSpec[] = [
  { z1: 48, z2: 16, modulePx: 13.5, beta: -0.24 },
  { z1: 36, z2: 12, modulePx: 11.5, beta: 0.52 },
  { z1: 30, z2: 10, modulePx: 10.5, beta: -0.2 },
] as const;

const gearPathCache = createLayerCache<readonly Point[]>(24);
const movementPlateCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

/** Pitch circle radius r_p = (m * z) / 2. */
export function gearPitchRadius(teeth: number, modulePx: number): number {
  return 0.5 * Math.max(1, modulePx) * Math.max(6, Math.round(teeth));
}

/** Exact driven gear angle θ₂ so a tooth crest on gear 1 enters a valley midpoint on gear 2. */
export function meshingAngle(
  theta1: number,
  z1: number,
  z2: number,
  centerLineAngle: number,
): number {
  return centerLineAngle + Math.PI - Math.PI / z2 - (z1 / z2) * (theta1 - centerLineAngle);
}

/** Cumulative signed angular velocity ratio ω_out / ω_in across a compound train. */
export function compoundTrainRatio(stages: readonly GearStageSpec[] = GEAR_STAGES): number {
  let ratio = 1;
  for (const s of stages) {
    ratio *= -s.z1 / s.z2;
  }
  return ratio;
}

/** Computes exact arbor centers and instantaneous meshing angles for all 4 arbors. */
export function computeGearTrain(
  t: number,
  driveOmega: number,
  stages: readonly GearStageSpec[] = GEAR_STAGES,
): TrainKinematics {
  const time = Number.isFinite(t) ? t : 0;
  const w0 = Number.isFinite(driveOmega) ? driveOmega : TAU / 36;
  const centers: Point[] = [{ x: 526, y: 522 }];
  const angles: number[] = [w0 * time];
  const omegas: number[] = [w0];

  for (let i = 0; i < stages.length; i += 1) {
    const s = stages[i];
    const prev = centers[i];
    const dist = gearPitchRadius(s.z1, s.modulePx) + gearPitchRadius(s.z2, s.modulePx);
    centers.push({
      x: prev.x + Math.cos(s.beta) * dist,
      y: prev.y + Math.sin(s.beta) * dist,
    });
    angles.push(meshingAngle(angles[i], s.z1, s.z2, s.beta));
    omegas.push(-omegas[i] * (s.z1 / s.z2));
  }

  return { centers, angles, omegas, totalRatio: compoundTrainRatio(stages) };
}

/** Generates true 20° pressure-angle involute tooth profile vertices in local gear coordinates. */
export function involuteGearPoints(teeth: number, modulePx: number): readonly Point[] {
  const z = Math.max(6, Math.round(teeth));
  const m = Math.max(1, modulePx);
  const key = `${z}:${m.toFixed(2)}`;
  return gearPathCache.get(key, () => {
    const alpha = degToRad(PRESSURE_ANGLE_DEG);
    const rp = 0.5 * m * z;
    const rb = rp * Math.cos(alpha);
    const ra = rp + 0.92 * m;
    const rf = Math.max(m * 1.4, rp - 1.15 * m);
    const invAlpha = Math.tan(alpha) - alpha;
    const halfBase = (Math.PI * 0.485) / z + invAlpha;
    const uMax = Math.sqrt(Math.max(0, (ra / rb) * (ra / rb) - 1));
    const uMin = rf > rb ? Math.sqrt((rf / rb) * (rf / rb) - 1) : 0;
    const flankSteps = 4;
    const pts: Point[] = [];

    for (let k = 0; k < z; k += 1) {
      const centerA = (k * TAU) / z;
      if (rf < rb) {
        const rootA = centerA - halfBase;
        pts.push({ x: Math.cos(rootA) * rf, y: Math.sin(rootA) * rf });
      }
      // Left ascending involute flank
      for (let s = 0; s <= flankSteps; s += 1) {
        const u = uMin + ((uMax - uMin) * s) / flankSteps;
        const r = rb * Math.sqrt(1 + u * u);
        const a = centerA - halfBase + (u - Math.atan(u));
        pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
      }
      // Right descending involute flank
      for (let s = flankSteps; s >= 0; s -= 1) {
        const u = uMin + ((uMax - uMin) * s) / flankSteps;
        const r = rb * Math.sqrt(1 + u * u);
        const a = centerA + halfBase - (u - Math.atan(u));
        pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
      }
      if (rf < rb) {
        const rootB = centerA + halfBase;
        pts.push({ x: Math.cos(rootB) * rf, y: Math.sin(rootB) * rf });
      }
    }
    return pts;
  });
}

function tracePolygon(ctx: CanvasCtx, pts: readonly Point[]): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

function drawMainplatePath(ctx: CanvasCtx): void {
  // Sculpted watchmaker's movement mainplate contouring all four arbors
  ctx.beginPath();
  ctx.arc(526, 522, 396, Math.PI * 0.42, Math.PI * 1.62);
  ctx.quadraticCurveTo(950, 128, 1396, 250);
  ctx.arc(1396, 517, 267, -Math.PI * 0.5, Math.PI * 0.52);
  ctx.quadraticCurveTo(
    1060,
    875,
    526 + Math.cos(Math.PI * 0.42) * 396,
    522 + Math.sin(Math.PI * 0.42) * 396,
  );
  ctx.closePath();
}

function renderMainplate(ctx: CanvasCtx): void {
  ctx.save();
  // Soft multi-pass shadow on walnut tabletop
  for (const [dx, dy, alpha] of [
    [34, 42, 0.24],
    [18, 22, 0.34],
    [8, 10, 0.42],
  ] as const) {
    ctx.save();
    ctx.translate(dx, dy);
    drawMainplatePath(ctx);
    ctx.fillStyle = `rgba(6,3,1,${alpha})`;
    ctx.fill();
    ctx.restore();
  }

  // Rhodium-plated German-silver watch movement mainplate
  drawMainplatePath(ctx);
  const plateG = ctx.createLinearGradient(140, 120, 1660, 920);
  plateG.addColorStop(0, '#CFD5DC');
  plateG.addColorStop(0.35, '#A6AEB8');
  plateG.addColorStop(0.75, '#77808B');
  plateG.addColorStop(1, '#4C535C');
  ctx.fillStyle = plateG;
  ctx.fill();

  // Côtes de Genève vertical striping clipped inside the mainplate
  ctx.save();
  drawMainplatePath(ctx);
  ctx.clip();
  for (let sx = 120; sx < 1720; sx += 56) {
    const band = ctx.createLinearGradient(sx, 0, sx + 56, 0);
    band.addColorStop(0, 'rgba(255,255,255,0.10)');
    band.addColorStop(0.5, 'rgba(24,28,34,0.08)');
    band.addColorStop(1, 'rgba(255,255,255,0.04)');
    ctx.fillStyle = band;
    ctx.fillRect(sx, 100, 56, 860);
  }

  // Recessed engine-turned brass wheel wells under each big wheel
  for (const [cx, cy, r] of [
    [526, 522, 344],
    [950, 422, 226],
    [1189, 559, 178],
    [1395, 517, 176],
  ] as const) {
    const well = ctx.createRadialGradient(cx + 10, cy + 12, r * 0.1, cx, cy, r);
    well.addColorStop(0, '#2C3036');
    well.addColorStop(0.84, '#21252B');
    well.addColorStop(1, '#14171B');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = well;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();

  // Chamfered anglage perimeter rim
  drawMainplatePath(ctx);
  ctx.strokeStyle = 'rgba(245,248,252,0.52)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Perimeter blued-steel movement case screws
  for (const [sx, sy, ang] of [
    [255, 290, 0.4],
    [255, 755, 1.1],
    [760, 198, -0.5],
    [1130, 232, 0.8],
    [1595, 390, 0.2],
    [1595, 645, 1.3],
    [820, 848, -0.3],
  ] as const) {
    drawScrew(ctx, sx, sy, 13, ang, 'blued');
  }

  // Engraved seconds chapter ring around output arbor (c4)
  const ox = 1395;
  const oy = 517;
  const or = 152;
  ctx.strokeStyle = 'rgba(232,196,128,0.68)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(ox, oy, or, 0, TAU);
  ctx.stroke();
  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * TAU - Math.PI * 0.5;
    const major = i % 5 === 0;
    ctx.strokeStyle = major ? '#F2D89F' : 'rgba(232,216,184,0.42)';
    ctx.lineWidth = major ? 2.4 : 1.1;
    ctx.beginPath();
    ctx.moveTo(
      ox + Math.cos(a) * (or - (major ? 16 : 9)),
      oy + Math.sin(a) * (or - (major ? 16 : 9)),
    );
    ctx.lineTo(ox + Math.cos(a) * or, oy + Math.sin(a) * or);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCachedMainplate(ctx: CanvasCtx): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = movementPlateCache.get('gear_plate_v1', () =>
      createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => renderMainplate(octx)),
    );
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  renderMainplate(ctx);
}

function drawSpokedBrassWheel(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  angle: number,
  teeth: number,
  modulePx: number,
  spokes: number,
): void {
  const pts = involuteGearPoints(teeth, modulePx);
  const rp = gearPitchRadius(teeth, modulePx);
  const rimInner = rp - modulePx * 2.55;
  const hubR = Math.max(24, rp * 0.21);

  ctx.save();
  ctx.translate(cx, cy);

  // Cast wheel shadow onto dark recessed mainplate well
  ctx.save();
  ctx.translate(10, 14);
  ctx.rotate(angle);
  tracePolygon(ctx, pts);
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fill();
  ctx.restore();

  ctx.rotate(angle);

  // Cutout spoked interior built by drawing outer involute body then punching sectors
  tracePolygon(ctx, pts);
  ctx.fillStyle = brassLinearGradient(ctx, -rp, -rp, rp, rp);
  ctx.fill();
  ctx.strokeStyle = 'rgba(64,40,12,0.72)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Dark recessed wheel well visible between crossings
  if (rimInner > hubR + 18) {
    const step = TAU / spokes;
    const spokeHalf = Math.min(0.14, 14 / Math.max(30, rimInner));
    for (let i = 0; i < spokes; i += 1) {
      const a0 = i * step + spokeHalf;
      const a1 = (i + 1) * step - spokeHalf;
      const innerHalf = Math.min(0.24, 11 / Math.max(20, hubR + 14));
      ctx.beginPath();
      ctx.arc(0, 0, rimInner, a0, a1);
      ctx.arc(0, 0, hubR + 12, a1 - innerHalf, a0 + innerHalf, true);
      ctx.closePath();
      ctx.fillStyle = '#1C2026';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,232,180,0.34)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  // Turned circular satin grain rings on wheel rim & hub
  ctx.strokeStyle = 'rgba(255,244,210,0.32)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, safeRadius(rp - modulePx * 1.6, 8), 0, TAU);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, hubR, 0, TAU);
  ctx.fillStyle = brassRadialGradient(ctx, 0, 0, hubR);
  ctx.fill();
  ctx.restore();
}

function drawBluedPinion(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  angle: number,
  teeth: number,
  modulePx: number,
): void {
  const pts = involuteGearPoints(teeth, modulePx);
  const rp = gearPitchRadius(teeth, modulePx);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.save();
  ctx.translate(6, 9);
  ctx.rotate(angle);
  tracePolygon(ctx, pts);
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  ctx.fill();
  ctx.restore();

  ctx.rotate(angle);
  tracePolygon(ctx, pts);
  const steel = ctx.createLinearGradient(-rp, -rp, rp, rp);
  steel.addColorStop(0, '#B8CBE0');
  steel.addColorStop(0.32, '#4A627E');
  steel.addColorStop(0.7, '#223042');
  steel.addColorStop(1, '#5D748E');
  ctx.fillStyle = steel;
  ctx.fill();
  ctx.strokeStyle = 'rgba(218,234,248,0.36)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Polished steel arbor shoulder
  const rHub = safeRadius(rp * 0.42, 10);
  ctx.beginPath();
  ctx.arc(0, 0, rHub, 0, TAU);
  const cap = ctx.createRadialGradient(-rHub * 0.3, -rHub * 0.3, 1, 0, 0, rHub);
  cap.addColorStop(0, '#F0F4F8');
  cap.addColorStop(0.55, '#7C8794');
  cap.addColorStop(1, '#262C34');
  ctx.fillStyle = cap;
  ctx.fill();
  ctx.restore();
}

function drawRubyJewel(ctx: CanvasCtx, cx: number, cy: number, r: number): void {
  ctx.save();
  // Turned gold/brass chaton setting
  ctx.beginPath();
  ctx.arc(cx, cy, r + 7, 0, TAU);
  ctx.fillStyle = brassRadialGradient(ctx, cx, cy, r + 7);
  ctx.fill();

  // Deep crimson synthetic corundum watch jewel
  const ruby = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.32, 1, cx, cy, r);
  ruby.addColorStop(0, '#FF9AB8');
  ruby.addColorStop(0.28, '#D81F54');
  ruby.addColorStop(0.75, '#7A0B2B');
  ruby.addColorStop(1, '#3B0414');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fillStyle = ruby;
  ctx.fill();

  // Steel pivot tip centered inside jewel hole
  ctx.beginPath();
  ctx.arc(cx, cy, safeRadius(r * 0.32, 3), 0, TAU);
  ctx.fillStyle = '#E8EEF4';
  ctx.fill();
  ctx.restore();
}

function drawTrainBridgeAndHand(ctx: CanvasCtx, kin: TrainKinematics): void {
  const [c1, c2, c3, c4] = kin.centers;

  ctx.save();
  // Skeletonized brass upper train bridge spanning arbors c1 -> c2 -> c3
  const bridgeShadow = (dx: number, dy: number, fill: string | CanvasGradient): void => {
    ctx.save();
    ctx.translate(dx, dy);
    ctx.beginPath();
    ctx.moveTo(c1.x - 18, c1.y - 34);
    ctx.quadraticCurveTo(738, 412, c2.x, c2.y - 34);
    ctx.quadraticCurveTo(1090, 434, c3.x + 28, c3.y - 26);
    ctx.arc(c3.x, c3.y, 38, -0.6, Math.PI * 0.78);
    ctx.quadraticCurveTo(1040, 540, c2.x - 8, c2.y + 34);
    ctx.quadraticCurveTo(740, 496, c1.x + 18, c1.y + 34);
    ctx.arc(c1.x, c1.y, 40, Math.PI * 0.38, Math.PI * 1.48);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  };

  bridgeShadow(12, 16, 'rgba(0,0,0,0.44)');
  bridgeShadow(0, 0, brassLinearGradient(ctx, c1.x, c2.y - 40, c3.x, c3.y + 40));

  // Blued-steel counterbalanced output pointer hand on arbor c4
  ctx.save();
  ctx.translate(c4.x, c4.y);
  ctx.rotate(kin.angles[3]);
  ctx.fillStyle = 'rgba(0,0,0,0.44)';
  ctx.beginPath();
  ctx.moveTo(-48, 8);
  ctx.lineTo(138, 5);
  ctx.lineTo(138, 1);
  ctx.lineTo(-48, -2);
  ctx.closePath();
  ctx.fill();

  const handG = ctx.createLinearGradient(-48, -8, 140, 8);
  handG.addColorStop(0, '#5E7FA6');
  handG.addColorStop(0.5, '#254266');
  handG.addColorStop(1, '#7CA2CC');
  ctx.fillStyle = handG;
  ctx.beginPath();
  ctx.moveTo(-48, -6);
  ctx.lineTo(142, -2);
  ctx.lineTo(142, 2);
  ctx.lineTo(-48, 6);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-34, 0, 12, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Ruby jewel bearings on all four arbors
  drawRubyJewel(ctx, c1.x, c1.y, 16);
  drawRubyJewel(ctx, c2.x, c2.y, 14);
  drawRubyJewel(ctx, c3.x, c3.y, 13);
  drawRubyJewel(ctx, c4.x, c4.y, 11);

  // Engraved horological bridge plate markings directly on the movement
  roundedRectPath(ctx, 1260, 728, 272, 48, 5);
  ctx.fillStyle = brassLinearGradient(ctx, 1260, 728, 1532, 776);
  ctx.fill();
  ctx.strokeStyle = 'rgba(46,28,10,0.72)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = '#211508';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`RATIO 1:${Math.round(Math.abs(kin.totalRatio))}`, 1396, 753);

  ctx.fillStyle = '#261808';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.fillText('48T', 666, 482);
  ctx.fillText('36T', 1056, 492);
  ctx.restore();
}

const DEFAULTS: GearTrainProps = {
  driveOmega: TAU / 36,
  caption: true,
};

export const gearTrain: Plate<GearTrainProps> = definePlate<GearTrainProps>({
  name: 'gear-train',
  title: 'Involute Gear Train',
  about: 'Three compound involute gear stages step a slow great wheel up by twenty-seven to one.',
  duration: 24,
  theme: 'bench',
  surface: 'walnut',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<GearTrainProps>): void {
    const cfg: GearTrainProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const kin = computeGearTrain(t, cfg.driveOmega);
    const [c1, c2, c3, c4] = kin.centers;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'walnut', STAGE_WIDTH, STAGE_HEIGHT, 43);
      drawCachedMainplate(ctx);

      // Plane 1: Great wheel (48T) meshing with center pinion (16T)
      drawSpokedBrassWheel(
        ctx,
        c1.x,
        c1.y,
        kin.angles[0],
        GEAR_STAGES[0].z1,
        GEAR_STAGES[0].modulePx,
        6,
      );
      drawBluedPinion(ctx, c2.x, c2.y, kin.angles[1], GEAR_STAGES[0].z2, GEAR_STAGES[0].modulePx);

      // Plane 2: Center wheel (36T) meshing with third pinion (12T)
      drawSpokedBrassWheel(
        ctx,
        c2.x,
        c2.y,
        kin.angles[1],
        GEAR_STAGES[1].z1,
        GEAR_STAGES[1].modulePx,
        5,
      );
      drawBluedPinion(ctx, c3.x, c3.y, kin.angles[2], GEAR_STAGES[1].z2, GEAR_STAGES[1].modulePx);

      // Plane 3: Third wheel (30T) meshing with fourth pinion (10T)
      drawSpokedBrassWheel(
        ctx,
        c3.x,
        c3.y,
        kin.angles[2],
        GEAR_STAGES[2].z1,
        GEAR_STAGES[2].modulePx,
        5,
      );
      drawBluedPinion(ctx, c4.x, c4.y, kin.angles[3], GEAR_STAGES[2].z2, GEAR_STAGES[2].modulePx);

      drawTrainBridgeAndHand(ctx, kin);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Involute Gear Train', {
          surface: 'walnut',
          formula: 'ω₂ / ω₁ = −z₁ / z₂  (1 : 27)',
        });
      }
    });
  },
});
