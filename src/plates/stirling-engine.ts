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
import { TAU, clamp, invLerp, lerp, roundedRectPath, safeRadius } from '../core/math';
import { createLayerCache, createOffscreen } from '../core/cache';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface StirlingEngineProps {
  hotTemp: number;
  coldTemp: number;
  sweptVolume: number;
  deadVolume: number;
  clearanceVolume: number;
  gasScale: number;
  phaseRad: number;
  omega: number;
  caption: boolean;
}

export interface StirlingState {
  crankAngle: number;
  vHot: number;
  vCold: number;
  vTotal: number;
  pressure: number;
  hotStroke01: number;
  coldStroke01: number;
}

interface PvCurveData {
  points: readonly Point[];
  minV: number;
  maxV: number;
  minP: number;
  maxP: number;
}

const pvCache = createLayerCache<PvCurveData>(16);
const engineStaticCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

/** Schmidt ideal isothermal Stirling cycle state at crank angle θ (rad). */
export function stirlingState(crankAngle: number, cfg: StirlingEngineProps): StirlingState {
  const th = Math.max(100, cfg.hotTemp);
  const tc = Math.max(100, cfg.coldTemp);
  const vs = Math.max(1, cfg.sweptVolume);
  const vd = Math.max(1, cfg.deadVolume);
  const vc0 = Math.max(1, cfg.clearanceVolume);
  const tr = Math.abs(th - tc) < 1e-6 ? th : (th - tc) / Math.log(th / tc);

  const hotStroke01 = 0.5 * (1 - Math.cos(crankAngle));
  const coldStroke01 = 0.5 * (1 - Math.cos(crankAngle - cfg.phaseRad));
  const vHot = vc0 + vs * hotStroke01;
  const vCold = vc0 + vs * coldStroke01;
  const vTotal = vHot + vCold + vd;
  const denom = vHot / th + vd / tr + vCold / tc;
  const pressure = Math.max(1, cfg.gasScale) / Math.max(1e-9, denom);

  return { crankAngle, vHot, vCold, vTotal, pressure, hotStroke01, coldStroke01 };
}

/** Net work per cycle W = ∮ P dV via trapezoidal quadrature over one revolution. */
export function stirlingCycleWork(cfg: StirlingEngineProps, steps = 240): number {
  const n = Math.max(24, Math.round(steps));
  let prev = stirlingState(0, cfg);
  let work = 0;
  for (let i = 1; i <= n; i += 1) {
    const cur = stirlingState((i / n) * TAU, cfg);
    work += 0.5 * (prev.pressure + cur.pressure) * (cur.vTotal - prev.vTotal);
    prev = cur;
  }
  return work;
}

/** Exact slider-crank wrist-pin distance along cylinder axis from crank center. */
export function sliderCrankDistance(angleRad: number, crankR: number, rodLen: number): number {
  const s = crankR * Math.sin(angleRad);
  const under = Math.max(0, rodLen * rodLen - s * s);
  return crankR * Math.cos(angleRad) + Math.sqrt(under);
}

function getPvCurve(cfg: StirlingEngineProps): PvCurveData {
  const key = `${cfg.hotTemp}:${cfg.coldTemp}:${cfg.sweptVolume}:${cfg.deadVolume}:${cfg.gasScale}:${cfg.phaseRad.toFixed(4)}`;
  return pvCache.get(key, () => {
    const n = 160;
    const points: Point[] = [];
    let minV = Infinity;
    let maxV = -Infinity;
    let minP = Infinity;
    let maxP = -Infinity;
    for (let i = 0; i <= n; i += 1) {
      const st = stirlingState((i / n) * TAU, cfg);
      points.push({ x: st.vTotal, y: st.pressure });
      minV = Math.min(minV, st.vTotal);
      maxV = Math.max(maxV, st.vTotal);
      minP = Math.min(minP, st.pressure);
      maxP = Math.max(maxP, st.pressure);
    }
    return { points, minV, maxV, minP, maxP };
  });
}

function renderEngineFrameAndCard(ctx: CanvasCtx): void {
  const cx = 590;
  const cy = 668;

  ctx.save();
  // Cast shadows on dark slate bench
  for (const [dx, dy, alpha] of [
    [32, 36, 0.24],
    [16, 18, 0.34],
  ] as const) {
    ctx.fillStyle = `rgba(6,8,10,${alpha})`;
    roundedRectPath(ctx, 180 + dx, 868 + dy, 830, 82, 14);
    ctx.fill();
    roundedRectPath(ctx, 1148 + dx, 186 + dy, 636, 694, 10);
    ctx.fill();
  }

  // Heavy cast-iron bedplate + twin A-frame bearing standards
  const iron = ctx.createLinearGradient(180, 868, 180, 950);
  iron.addColorStop(0, '#444B53');
  iron.addColorStop(0.3, '#2A2F36');
  iron.addColorStop(1, '#14171B');
  roundedRectPath(ctx, 180, 868, 830, 82, 12);
  ctx.fillStyle = iron;
  ctx.fill();
  ctx.strokeStyle = 'rgba(218,228,236,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  for (const bx of [224, 966]) {
    drawScrew(ctx, bx, 909, 12, 0.4, 'brass');
  }

  // Brass spirit burner resting under the left (hot) copper cylinder head
  const bx = 214;
  const by = 602;
  roundedRectPath(ctx, bx - 54, by, 108, 148, 14);
  ctx.fillStyle = brassLinearGradient(ctx, bx - 54, by, bx + 54, by + 148);
  ctx.fill();
  ctx.fillStyle = brassLinearGradient(ctx, bx - 22, by - 36, bx + 22, by);
  ctx.fillRect(bx - 18, by - 34, 36, 36);
  ctx.fillStyle = iron;
  ctx.fillRect(bx - 60, by + 146, 120, 124);

  // Curved brass regenerator transfer arch bridging hot and cold cylinder crowns
  ctx.strokeStyle = brassLinearGradient(ctx, 300, 120, 880, 260);
  ctx.lineWidth = 34;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(318, 392);
  ctx.bezierCurveTo(380, 130, 800, 130, 862, 392);
  ctx.stroke();

  // Finned regenerator mesh sleeve at apex of transfer arch
  roundedRectPath(ctx, 510, 178, 160, 56, 12);
  ctx.fillStyle = brassLinearGradient(ctx, 510, 178, 670, 234, true);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,232,190,0.42)';
  ctx.lineWidth = 2;
  ctx.stroke();
  for (let rx = 532; rx <= 648; rx += 14) {
    ctx.strokeStyle = 'rgba(42,24,8,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx, 184);
    ctx.lineTo(rx, 228);
    ctx.stroke();
  }

  // Slender copper capillary pressure tube running from cold manifold to P-V indicator card
  ctx.strokeStyle = '#C98A54';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(862, 412);
  ctx.bezierCurveTo(980, 392, 1020, 520, 1148, 520);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,226,188,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Brass-framed Crosby indicator card mounted on the right side of the slate bench
  const cardX = 1148;
  const cardY = 186;
  const cardW = 636;
  const cardH = 694;
  roundedRectPath(ctx, cardX, cardY, cardW, cardH, 10);
  ctx.fillStyle = brassLinearGradient(ctx, cardX, cardY, cardX + cardW, cardY + cardH, true);
  ctx.fill();

  // Archival indicator paper sheet clamped inside brass bezel
  const px = cardX + 22;
  const py = cardY + 22;
  const pw = cardW - 44;
  const ph = cardH - 44;
  const paper = ctx.createLinearGradient(px, py, px + pw, py + ph);
  paper.addColorStop(0, '#F5EEDC');
  paper.addColorStop(1, '#E2D4B8');
  roundedRectPath(ctx, px, py, pw, ph, 4);
  ctx.fillStyle = paper;
  ctx.fill();

  // Engraved indicator graticule grid
  const gx0 = px + 88;
  const gx1 = px + pw - 34;
  const gy0 = py + 82;
  const gy1 = py + ph - 88;
  ctx.strokeStyle = 'rgba(56,74,82,0.18)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i <= 5; i += 1) {
    const x = lerp(gx0, gx1, i / 5);
    ctx.moveTo(x, gy0);
    ctx.lineTo(x, gy1);
    const y = lerp(gy0, gy1, i / 5);
    ctx.moveTo(gx0, y);
    ctx.lineTo(gx1, y);
  }
  ctx.stroke();

  ctx.strokeStyle = '#242A30';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(gx0, gy0);
  ctx.lineTo(gx0, gy1);
  ctx.lineTo(gx1, gy1);
  ctx.stroke();

  // Card header & axis labels (all >= 26px)
  ctx.fillStyle = '#242A30';
  ctx.font = fontSpec('serif', 28, 700);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('INDICATOR CARD', gx0, py + 42);

  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.fillText('V (cm³)', (gx0 + gx1) * 0.5, gy1 + 48);

  ctx.save();
  ctx.translate(px + 34, (gy0 + gy1) * 0.5);
  ctx.rotate(-Math.PI * 0.5);
  ctx.fillText('P (bar)', 0, 0);
  ctx.restore();

  for (const [sx, sy] of [
    [cardX + 14, cardY + 14],
    [cardX + cardW - 14, cardY + 14],
    [cardX + 14, cardY + cardH - 14],
    [cardX + cardW - 14, cardY + cardH - 14],
  ] as const) {
    drawScrew(ctx, sx, sy, 7, 0.5, 'brass');
  }

  // Subtle crank center reference ring behind flywheel
  ctx.beginPath();
  ctx.arc(cx, cy, 40, 0, TAU);
  ctx.fillStyle = '#181C22';
  ctx.fill();
  ctx.restore();
}

function drawCachedStatic(ctx: CanvasCtx): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = engineStaticCache.get('stirling_static_v1', () =>
      createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => renderEngineFrameAndCard(octx)),
    );
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  renderEngineFrameAndCard(ctx);
}

function drawSpiritFlame(ctx: CanvasCtx, x: number, y: number, t: number): void {
  const sway = Math.sin(t * 7.3) * 5 + Math.sin(t * 13.1) * 2.5;
  const stretch = 1 + 0.08 * Math.sin(t * 9.7);

  ctx.save();
  const glow = ctx.createRadialGradient(x, y - 48, 8, x, y - 54, 128);
  glow.addColorStop(0, 'rgba(255,156,58,0.44)');
  glow.addColorStop(0.55, 'rgba(218,86,28,0.16)');
  glow.addColorStop(1, 'rgba(218,86,28,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y - 54, 128, 0, TAU);
  ctx.fill();

  // Outer amber flame teardrop
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - 32, y - 24, x - 24, y - 82 * stretch, x + sway, y - 118 * stretch);
  ctx.bezierCurveTo(x + 28, y - 80 * stretch, x + 30, y - 24, x, y);
  const fg = ctx.createLinearGradient(x, y, x, y - 118 * stretch);
  fg.addColorStop(0, '#5A84D8');
  fg.addColorStop(0.28, '#E87324');
  fg.addColorStop(0.75, '#F6C24E');
  fg.addColorStop(1, '#FFF6CE');
  ctx.fillStyle = fg;
  ctx.fill();

  // Inner white-gold core
  ctx.beginPath();
  ctx.moveTo(x, y - 8);
  ctx.bezierCurveTo(x - 14, y - 24, x - 10, y - 54 * stretch, x + sway * 0.5, y - 74 * stretch);
  ctx.bezierCurveTo(x + 12, y - 54 * stretch, x + 14, y - 24, x, y - 8);
  ctx.fillStyle = 'rgba(255,248,214,0.88)';
  ctx.fill();
  ctx.restore();
}

function drawSpokedFlywheel(ctx: CanvasCtx, cx: number, cy: number, angle: number): void {
  const outerR = 236;
  const innerR = 192;

  ctx.save();
  ctx.translate(cx, cy);
  // Shadow behind flywheel
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.arc(14, 18, outerR + 4, 0, TAU);
  ctx.fill();

  ctx.rotate(angle);
  // Six curved brass spokes
  ctx.strokeStyle = brassLinearGradient(ctx, -outerR, -outerR, outerR, outerR);
  ctx.lineWidth = 22;
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * TAU;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * (innerR + 8), Math.sin(a) * (innerR + 8));
    ctx.stroke();
  }

  // Heavy turned brass rim
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, TAU);
  ctx.arc(0, 0, innerR, 0, TAU, true);
  ctx.fillStyle = brassLinearGradient(ctx, -outerR, -outerR, outerR, outerR);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,242,208,0.42)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, outerR - 3, 0, TAU);
  ctx.stroke();

  // Machined counterweight crescent on crank web
  ctx.beginPath();
  ctx.arc(0, 0, 108, Math.PI * 0.65, Math.PI * 1.35);
  ctx.arc(0, 0, 36, Math.PI * 1.35, Math.PI * 0.65, true);
  ctx.closePath();
  ctx.fillStyle = '#38404A';
  ctx.fill();
  ctx.restore();
}

function drawCutawayCylinder(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  axisAngle: number,
  wristDist: number,
  pinX: number,
  pinY: number,
  isHot: boolean,
  pressureNorm: number,
): void {
  const boreW = 104;
  const cylStart = 188;
  const cylEnd = 438;
  const pistonH = 66;
  const ux = Math.sin(axisAngle);
  const uy = -Math.cos(axisAngle);
  const wx = cx + ux * wristDist;
  const wy = cy + uy * wristDist;

  ctx.save();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(axisAngle);

  // Cylinder exterior: copper heat jacket (hot) or finned aluminum barrel (cold)
  if (isHot) {
    const cop = ctx.createLinearGradient(-boreW * 0.8, -cylEnd, boreW * 0.8, -cylStart);
    cop.addColorStop(0, '#E89B6A');
    cop.addColorStop(0.42, '#B65B32');
    cop.addColorStop(0.85, '#682D14');
    cop.addColorStop(1, '#9E4B26');
    roundedRectPath(ctx, -boreW * 0.72, -cylEnd, boreW * 1.44, cylEnd - cylStart, 18);
    ctx.fillStyle = cop;
    ctx.fill();
  } else {
    roundedRectPath(ctx, -boreW * 0.68, -cylEnd, boreW * 1.36, cylEnd - cylStart, 10);
    ctx.fillStyle = '#525C68';
    ctx.fill();
    for (let fy = -cylEnd + 16; fy <= -cylStart - 16; fy += 20) {
      const fin = ctx.createLinearGradient(-boreW * 0.94, fy, boreW * 0.94, fy);
      fin.addColorStop(0, '#8A96A4');
      fin.addColorStop(0.35, '#E4ECF4');
      fin.addColorStop(0.75, '#66717E');
      fin.addColorStop(1, '#343C44');
      ctx.fillStyle = fin;
      ctx.fillRect(-boreW * 0.94, fy, boreW * 1.88, 7);
    }
  }

  // Cutaway interior cylinder bore
  roundedRectPath(ctx, -boreW * 0.5, -cylEnd + 16, boreW, cylEnd - cylStart - 10, 6);
  ctx.fillStyle = '#12161B';
  ctx.fill();

  // Working gas chamber above the piston crown (glows with temperature & pressure)
  const crownY = -(wristDist + pistonH * 0.5);
  const gasH = Math.max(8, crownY - (-cylEnd + 18));
  const gasAlpha = 0.24 + pressureNorm * 0.52;
  ctx.fillStyle = isHot
    ? `rgba(238,118,52,${gasAlpha.toFixed(3)})`
    : `rgba(96,164,218,${gasAlpha.toFixed(3)})`;
  ctx.fillRect(-boreW * 0.48, -cylEnd + 18, boreW * 0.96, gasH);

  // Machined steel piston with twin brass sealing rings
  const pg = ctx.createLinearGradient(-boreW * 0.48, 0, boreW * 0.48, 0);
  pg.addColorStop(0, '#58626E');
  pg.addColorStop(0.3, '#E8EEF4');
  pg.addColorStop(0.7, '#808B98');
  pg.addColorStop(1, '#30363E');
  roundedRectPath(ctx, -boreW * 0.48, crownY, boreW * 0.96, pistonH, 4);
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.fillStyle = '#D4A15E';
  ctx.fillRect(-boreW * 0.48, crownY + 10, boreW * 0.96, 5);
  ctx.fillRect(-boreW * 0.48, crownY + 21, boreW * 0.96, 5);

  // Engraved cylinder label badge on cylinder outer collar
  ctx.restore();

  // Forged steel connecting rod from crankpin to piston wrist pin
  const dx = wx - pinX;
  const dy = wy - pinY;
  const len = Math.hypot(dx, dy);
  ctx.save();
  ctx.translate(pinX, pinY);
  ctx.rotate(Math.atan2(dy, dx));
  const rg = ctx.createLinearGradient(0, -10, 0, 10);
  rg.addColorStop(0, '#3C434C');
  rg.addColorStop(0.3, '#E4ECF2');
  rg.addColorStop(0.7, '#79838E');
  rg.addColorStop(1, '#262C34');
  roundedRectPath(ctx, -8, -9, len + 16, 18, 8);
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.restore();

  // Wrist pin rivet
  ctx.beginPath();
  ctx.arc(wx, wy, 10, 0, TAU);
  ctx.fillStyle = brassRadialGradient(ctx, wx, wy, 10);
  ctx.fill();

  // Cylinder role stamp (26px) near outer head
  ctx.fillStyle = isHot ? '#F4C68E' : '#C8DCEB';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isHot ? 'HOT' : 'COLD', isHot ? 268 : 910, 304);
  ctx.restore();
}

function drawPvDiagramOverlay(ctx: CanvasCtx, cfg: StirlingEngineProps, st: StirlingState): void {
  const curve = getPvCurve(cfg);
  const gx0 = 1258;
  const gx1 = 1728;
  const gy0 = 290;
  const gy1 = 770;
  const vPad = (curve.maxV - curve.minV) * 0.14;
  const pPad = (curve.maxP - curve.minP) * 0.16;
  const vLo = curve.minV - vPad;
  const vHi = curve.maxV + vPad;
  const pLo = Math.max(0, curve.minP - pPad);
  const pHi = curve.maxP + pPad;

  const mapX = (v: number): number => lerp(gx0, gx1, invLerp(vLo, vHi, v));
  const mapY = (p: number): number => lerp(gy1, gy0, invLerp(pLo, pHi, p));

  ctx.save();
  // Translucent shaded work area ∮ P dV enclosed by the Stirling cycle loop
  ctx.beginPath();
  for (let i = 0; i < curve.points.length; i += 1) {
    const px = mapX(curve.points[i].x);
    const py = mapY(curve.points[i].y);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(182,92,42,0.18)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(36,42,48,0.68)';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Active trailing arc leading up to instantaneous state (V, P)
  const trailSteps = 44;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i <= trailSteps; i += 1) {
    const ang = st.crankAngle - ((trailSteps - i) / trailSteps) * 1.45;
    const s = stirlingState(ang, cfg);
    const px = mapX(s.vTotal);
    const py = mapY(s.pressure);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = '#B84426';
  ctx.lineWidth = 4.6;
  ctx.stroke();

  // Instantaneous brass indicator stylus nib & crosshair projections
  const curX = mapX(st.vTotal);
  const curY = mapY(st.pressure);
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = 'rgba(158,52,36,0.45)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(gx0, curY);
  ctx.lineTo(curX, curY);
  ctx.lineTo(curX, gy1);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(curX, curY, 10, 0, TAU);
  ctx.fillStyle = '#9E3424';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(curX, curY, 4.5, 0, TAU);
  ctx.fillStyle = '#FFF4D8';
  ctx.fill();

  // Live numeric readout on indicator card corner
  ctx.fillStyle = '#242A30';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${st.pressure.toFixed(2)} bar`, gx1, 250);
  ctx.restore();
}

const DEFAULTS: StirlingEngineProps = {
  hotTemp: 620,
  coldTemp: 300,
  sweptVolume: 100,
  deadVolume: 35,
  clearanceVolume: 12,
  gasScale: 0.72,
  phaseRad: Math.PI * 0.5,
  omega: TAU / 4,
  caption: true,
};

export const stirlingEngine: Plate<StirlingEngineProps> = definePlate<StirlingEngineProps>({
  name: 'stirling-engine',
  title: 'Stirling Engine & P-V Loop',
  about:
    'Two pistons ninety degrees out of phase cycle gas between hot and cold chambers to trace net work.',
  duration: 24,
  theme: 'bench',
  surface: 'slate',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<StirlingEngineProps>): void {
    const cfg: StirlingEngineProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const theta = t * cfg.omega;
    const st = stirlingState(theta, cfg);
    const curve = getPvCurve(cfg);
    const pNorm = invLerp(curve.minP, curve.maxP, st.pressure);

    const cx = 590;
    const cy = 668;
    const crankR = 68;
    const rodLen = 250;
    const alpha = theta + Math.PI * 1.25;
    const pinX = cx + Math.cos(alpha) * crankR;
    const pinY = cy + Math.sin(alpha) * crankR;

    const hotDist = sliderCrankDistance(theta, crankR, rodLen);
    const coldDist = sliderCrankDistance(theta - cfg.phaseRad, crankR, rodLen);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'slate', STAGE_WIDTH, STAGE_HEIGHT, 57);
      drawCachedStatic(ctx);
      drawSpiritFlame(ctx, 214, 568, t);
      drawSpokedFlywheel(ctx, cx, cy, alpha);

      // Front A-frame pedestal yoke + twin 90° V cylinders
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - 82, 870);
      ctx.lineTo(cx - 30, cy - 22);
      ctx.lineTo(cx + 30, cy - 22);
      ctx.lineTo(cx + 82, 870);
      ctx.closePath();
      ctx.fillStyle = '#2B3138';
      ctx.fill();
      ctx.restore();

      drawCutawayCylinder(ctx, cx, cy, -Math.PI * 0.25, hotDist, pinX, pinY, true, pNorm);
      drawCutawayCylinder(ctx, cx, cy, Math.PI * 0.25, coldDist, pinX, pinY, false, pNorm);

      // Polished central crank boss and orbiting crankpin
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, TAU);
      ctx.fillStyle = brassRadialGradient(ctx, cx, cy, 22);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pinX, pinY, 13, 0, TAU);
      ctx.fillStyle = brassRadialGradient(ctx, pinX, pinY, 13);
      ctx.fill();

      drawPvDiagramOverlay(ctx, cfg, st);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Stirling Engine & P-V Loop', {
          surface: 'slate',
          formula: 'W = ∮ P dV  (Δφ = 90°)',
        });
      }
    });
  },
});
