import {
  STAGE_HEIGHT,
  STAGE_WIDTH,
  definePlate,
  withStage,
  type CanvasCtx,
  type Plate,
  type PlateFrame,
} from '../types';
import { createLayerCache, createOffscreen, type LayerCache } from '../core/cache';
import { rgba, type Rgb } from '../core/color';
import { TAU, clamp, lerp, roundedRectPath, safeRadius, smoothstep } from '../core/math';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawGlassPane, drawWatchGlass } from '../materials/glass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export const RYDBERG_HYDROGEN_M = 1.09677583e7;
export const AIR_REFRACTIVE_INDEX = 1.000278;
export const HC_EV_NM = 1239.841984;
export const HYDROGEN_IONIZATION_EV = HC_EV_NM * RYDBERG_HYDROGEN_M * 1e-9;

export interface BalmerLine {
  readonly name: string;
  readonly nUpper: number;
  readonly wavelengthNm: number;
  readonly energyEv: number;
  readonly intensity: number;
  readonly rgb: Rgb;
}

export interface HydrogenLinesProps {
  cycleSeconds: number;
  caption: boolean;
}

/** Exact Bohr energy level E_n = −E_H / n² in electron-volts for atomic hydrogen. */
export function hydrogenEnergyEv(n: number): number {
  const level = Math.max(1, Math.round(n));
  return -HYDROGEN_IONIZATION_EV / (level * level);
}

/** Exact Balmer series wavelength in standard air (nm) for transition n -> 2. */
export function balmerWavelengthNm(nUpper: number): number {
  const n = Math.max(3, Math.round(nUpper));
  const invLamM = RYDBERG_HYDROGEN_M * (0.25 - 1 / (n * n)) * AIR_REFRACTIVE_INDEX;
  return 1e9 / invLamM;
}

/** Exact emitted photon energy ΔE = E_n − E_2 (eV) for a Balmer transition. */
export function balmerPhotonEnergyEv(nUpper: number): number {
  const n = Math.max(3, Math.round(nUpper));
  return hydrogenEnergyEv(n) - hydrogenEnergyEv(2);
}

export const BALMER_LINES: readonly BalmerLine[] = [
  {
    name: 'Hα',
    nUpper: 3,
    wavelengthNm: balmerWavelengthNm(3),
    energyEv: balmerPhotonEnergyEv(3),
    intensity: 1.0,
    rgb: [242, 68, 58],
  },
  {
    name: 'Hβ',
    nUpper: 4,
    wavelengthNm: balmerWavelengthNm(4),
    energyEv: balmerPhotonEnergyEv(4),
    intensity: 0.88,
    rgb: [54, 214, 232],
  },
  {
    name: 'Hγ',
    nUpper: 5,
    wavelengthNm: balmerWavelengthNm(5),
    energyEv: balmerPhotonEnergyEv(5),
    intensity: 0.72,
    rgb: [78, 122, 246],
  },
  {
    name: 'Hδ',
    nUpper: 6,
    wavelengthNm: balmerWavelengthNm(6),
    energyEv: balmerPhotonEnergyEv(6),
    intensity: 0.58,
    rgb: [132, 92, 236],
  },
  {
    name: 'Hε',
    nUpper: 7,
    wavelengthNm: balmerWavelengthNm(7),
    energyEv: balmerPhotonEnergyEv(7),
    intensity: 0.4,
    rgb: [150, 82, 214],
  },
];

const BODY_X = 148;
const BODY_Y = 78;
const BODY_W = 1624;
const BODY_H = 870;
const SPEC_X = 414;
const SPEC_Y = 128;
const SPEC_W = 1308;
const SPEC_H = 192;
const LAM_MIN = 375;
const LAM_MAX = 685;
const ATOM_CX = 548;
const ATOM_CY = 674;
const ATOM_R = 214;
const LEVEL_X = 836;
const LEVEL_Y = 456;
const LEVEL_W = 886;
const LEVEL_H = 440;

const housingCache: LayerCache<OffscreenCanvas | HTMLCanvasElement | null> = createLayerCache(4);

function wavelengthToX(nm: number): number {
  const u = clamp((nm - LAM_MIN) / (LAM_MAX - LAM_MIN), 0, 1);
  return lerp(SPEC_X + 26, SPEC_X + SPEC_W - 26, u);
}

function energyToY(ev: number): number {
  const eFloor = hydrogenEnergyEv(2);
  const u = clamp((ev - eFloor) / (0 - eFloor), 0, 1);
  return lerp(LEVEL_Y + LEVEL_H - 46, LEVEL_Y + 46, u);
}

function drawStaticHousing(ctx: CanvasCtx): void {
  for (const [dx, dy, grow, alpha] of [
    [40, 48, 22, 0.16],
    [24, 30, 10, 0.25],
    [10, 14, 4, 0.36],
  ] as const) {
    roundedRectPath(
      ctx,
      BODY_X + dx - grow * 0.5,
      BODY_Y + dy - grow * 0.5,
      BODY_W + grow,
      BODY_H + grow,
      20,
    );
    ctx.fillStyle = `rgba(3,6,5,${alpha})`;
    ctx.fill();
  }

  // Oxidized ebony-iron spectroscope chassis with mitered brass trim
  const chassis = ctx.createLinearGradient(BODY_X, BODY_Y, BODY_X + BODY_W, BODY_Y + BODY_H);
  chassis.addColorStop(0, '#262B2F');
  chassis.addColorStop(0.5, '#1A1E22');
  chassis.addColorStop(1, '#101316');
  roundedRectPath(ctx, BODY_X, BODY_Y, BODY_W, BODY_H, 18);
  ctx.fillStyle = chassis;
  ctx.fill();

  roundedRectPath(ctx, BODY_X + 2, BODY_Y + 2, BODY_W - 4, BODY_H - 4, 17);
  ctx.strokeStyle = brassLinearGradient(ctx, BODY_X, BODY_Y, BODY_X + BODY_W, BODY_Y + BODY_H);
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // Engraved satin-brass nanometer scale plate directly beneath the slit window
  const scaleY = SPEC_Y + SPEC_H;
  roundedRectPath(ctx, SPEC_X, scaleY, SPEC_W, 74, 4);
  ctx.fillStyle = brassLinearGradient(ctx, SPEC_X, scaleY, SPEC_X + SPEC_W, scaleY + 74);
  ctx.fill();

  ctx.fillStyle = '#241606';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let nm = 380; nm <= 680; nm += 10) {
    const x = wavelengthToX(nm);
    const major = nm % 50 === 0;
    ctx.strokeStyle = major ? '#1E1205' : 'rgba(30,18,5,0.52)';
    ctx.lineWidth = major ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x, scaleY);
    ctx.lineTo(x, scaleY + (major ? 22 : 12));
    ctx.stroke();
    if (major) ctx.fillText(`${nm}`, x, scaleY + 28);
  }

  // Right recessed energy-level plate with exact proportional Bohr energy bars
  roundedRectPath(ctx, LEVEL_X, LEVEL_Y, LEVEL_W, LEVEL_H, 10);
  ctx.fillStyle = '#12161A';
  ctx.fill();
  ctx.strokeStyle = 'rgba(204,162,92,0.48)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const barL = LEVEL_X + 108;
  const barR = LEVEL_X + 580;
  const yInf = energyToY(0);
  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = 'rgba(218,206,184,0.36)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(barL, yInf);
  ctx.lineTo(barR, yInf);
  ctx.stroke();
  ctx.restore();

  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#B8AE9A';
  ctx.fillText('n=∞', barL - 16, yInf);

  for (const n of [2, 3, 4, 5, 6] as const) {
    const y = energyToY(hydrogenEnergyEv(n));
    ctx.strokeStyle = n === 2 ? '#DFB46B' : 'rgba(218,204,178,0.58)';
    ctx.lineWidth = n === 2 ? 4 : 2.2;
    ctx.beginPath();
    ctx.moveTo(barL, y);
    ctx.lineTo(barR, y);
    ctx.stroke();
    if (n <= 4 || n === 6) {
      ctx.fillStyle = n === 2 ? '#F2D59B' : '#CFC6B6';
      ctx.fillText(`n=${n}`, barL - 16, n === 6 ? y + 2 : y);
    }
  }

  for (const [sx, sy, ang] of [
    [BODY_X + 26, BODY_Y + 26, 0.4],
    [BODY_X + BODY_W - 26, BODY_Y + 26, 1.3],
    [BODY_X + 26, BODY_Y + BODY_H - 26, 2.0],
    [BODY_X + BODY_W - 26, BODY_Y + BODY_H - 26, 0.7],
  ] as const) {
    drawScrew(ctx, sx, sy, 8.5, ang, 'brass');
  }
}

function drawDischargeAndSpectrum(
  ctx: CanvasCtx,
  t: number,
  focusX: number,
  activeIdx: number,
): void {
  // Left glass Plucker hydrogen discharge tube clamped in brass HV electrodes
  const tubeCx = 278;
  const tubeTop = 152;
  const tubeBot = 374;
  const shimmer = 0.88 + 0.12 * Math.sin(t * 9.2);

  for (const ey of [tubeTop - 16, tubeBot - 8]) {
    roundedRectPath(ctx, tubeCx - 44, ey, 88, 24, 5);
    ctx.fillStyle = brassLinearGradient(ctx, tubeCx - 44, ey, tubeCx + 44, ey);
    ctx.fill();
  }

  const glow = ctx.createRadialGradient(
    tubeCx,
    (tubeTop + tubeBot) * 0.5,
    6,
    tubeCx,
    (tubeTop + tubeBot) * 0.5,
    86,
  );
  glow.addColorStop(0, `rgba(234,116,162,${(0.42 * shimmer).toFixed(3)})`);
  glow.addColorStop(1, 'rgba(234,116,162,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(tubeCx - 86, tubeTop - 10, 172, tubeBot - tubeTop + 20);

  roundedRectPath(ctx, tubeCx - 20, tubeTop + 8, 40, tubeBot - tubeTop - 16, 14);
  ctx.fillStyle = 'rgba(28,16,24,0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(230,242,248,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Luminous rosy-violet Balmer plasma column inside capillary
  const col = ctx.createLinearGradient(tubeCx - 11, 0, tubeCx + 11, 0);
  col.addColorStop(0, 'rgba(218,74,132,0.15)');
  col.addColorStop(0.5, `rgba(255,222,238,${(0.95 * shimmer).toFixed(3)})`);
  col.addColorStop(1, 'rgba(218,74,132,0.15)');
  ctx.fillStyle = col;
  ctx.fillRect(tubeCx - 11, tubeTop + 14, 22, tubeBot - tubeTop - 28);

  // Brass collimator coupling sleeve between discharge tube and darkroom cavity
  roundedRectPath(ctx, 356, 206, 58, 36, 4);
  ctx.fillStyle = brassLinearGradient(ctx, 356, 206, 356, 242);
  ctx.fill();

  // Dark optical slit-spectrum cavity
  roundedRectPath(ctx, SPEC_X, SPEC_Y, SPEC_W, SPEC_H, 6);
  ctx.fillStyle = '#050709';
  ctx.fill();

  // Render exact Balmer emission lines + higher convergence ticks toward 364.6 nm
  ctx.save();
  roundedRectPath(ctx, SPEC_X + 2, SPEC_Y + 2, SPEC_W - 4, SPEC_H - 4, 5);
  ctx.clip();

  for (let n = 8; n <= 11; n += 1) {
    const x = wavelengthToX(balmerWavelengthNm(n));
    ctx.strokeStyle = `rgba(148,88,214,${(0.22 - (n - 8) * 0.04).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, SPEC_Y + 14);
    ctx.lineTo(x, SPEC_Y + SPEC_H - 14);
    ctx.stroke();
  }

  for (let i = 0; i < BALMER_LINES.length; i += 1) {
    const line = BALMER_LINES[i];
    const x = wavelengthToX(line.wavelengthNm);
    const boost = i === activeIdx ? 1.18 : 0.88;
    const haloW = i === activeIdx ? 28 : 16;

    const halo = ctx.createLinearGradient(x - haloW, 0, x + haloW, 0);
    halo.addColorStop(0, rgba(line.rgb, 0));
    halo.addColorStop(0.5, rgba(line.rgb, clamp(0.45 * line.intensity * boost, 0, 0.72)));
    halo.addColorStop(1, rgba(line.rgb, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(x - haloW, SPEC_Y + 6, haloW * 2, SPEC_H - 12);

    ctx.fillStyle = rgba(line.rgb, clamp(0.95 * line.intensity, 0.4, 1));
    ctx.fillRect(x - 2.6, SPEC_Y + 8, 5.2, SPEC_H - 16);

    ctx.fillStyle = `rgba(255,252,248,${clamp(0.86 * line.intensity, 0.3, 0.95).toFixed(3)})`;
    ctx.fillRect(x - 1, SPEC_Y + 10, 2, SPEC_H - 20);
  }

  // Sliding brass micrometer reticle hairline tracking active spectral line
  ctx.strokeStyle = 'rgba(246,214,148,0.88)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(focusX, SPEC_Y);
  ctx.lineTo(focusX, SPEC_Y + SPEC_H);
  ctx.stroke();
  ctx.restore();

  drawGlassPane(ctx, { x: SPEC_X, y: SPEC_Y, w: SPEC_W, h: SPEC_H }, 6, [215, 226, 232]);

  // Brass vernier pointer triangle riding on the scale below the window
  const sy = SPEC_Y + SPEC_H;
  ctx.fillStyle = '#241506';
  ctx.beginPath();
  ctx.moveTo(focusX, sy + 2);
  ctx.lineTo(focusX - 10, sy + 18);
  ctx.lineTo(focusX + 10, sy + 18);
  ctx.closePath();
  ctx.fill();
}

function drawBohrAndLevels(ctx: CanvasCtx, t: number, activeIdx: number, localPhase: number): void {
  const active = BALMER_LINES[activeIdx];
  // Electron dwells on upper shell, then performs a crisp quantum drop to n = 2
  const dropU = smoothstep(clamp((localPhase - 0.34) / 0.14, 0, 1));
  const resetU = smoothstep(clamp((localPhase - 0.84) / 0.14, 0, 1));
  const shellPos = lerp(lerp(active.nUpper, 2, dropU), active.nUpper, resetU);
  const photonAge = clamp((localPhase - 0.44) / 0.44, 0, 1);

  // Left circular turned-brass Bohr atom dial
  ctx.save();
  ctx.beginPath();
  ctx.arc(ATOM_CX + 6, ATOM_CY + 8, ATOM_R + 14, 0, TAU);
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(ATOM_CX, ATOM_CY, ATOM_R + 11, 0, TAU);
  ctx.fillStyle = brassLinearGradient(
    ctx,
    ATOM_CX - ATOM_R,
    ATOM_CY - ATOM_R,
    ATOM_CX + ATOM_R,
    ATOM_CY + ATOM_R,
  );
  ctx.fill();

  const dialBg = ctx.createRadialGradient(ATOM_CX - 30, ATOM_CY - 30, 12, ATOM_CX, ATOM_CY, ATOM_R);
  dialBg.addColorStop(0, '#181E24');
  dialBg.addColorStop(0.8, '#0D1116');
  dialBg.addColorStop(1, '#07090C');
  ctx.beginPath();
  ctx.arc(ATOM_CX, ATOM_CY, ATOM_R, 0, TAU);
  ctx.fillStyle = dialBg;
  ctx.fill();

  const orbitR = (n: number): number => 28 + (n - 1) * 33;
  for (let n = 1; n <= 6; n += 1) {
    const r = orbitR(n);
    const isTarget = n === 2 || n === active.nUpper;
    ctx.strokeStyle =
      n === active.nUpper
        ? rgba(active.rgb, 0.85)
        : n === 2
          ? 'rgba(228,186,108,0.82)'
          : 'rgba(196,192,182,0.22)';
    ctx.lineWidth = isTarget ? 2.4 : 1.1;
    ctx.beginPath();
    ctx.arc(ATOM_CX, ATOM_CY, safeRadius(r, 4), 0, TAU);
    ctx.stroke();
  }

  // Turned brass proton nucleus
  ctx.fillStyle = brassRadialGradient(ctx, ATOM_CX, ATOM_CY, 13);
  ctx.beginPath();
  ctx.arc(ATOM_CX, ATOM_CY, 13, 0, TAU);
  ctx.fill();

  // Orbiting electron executing the n -> 2 jump
  const eR = orbitR(shellPos);
  const eAng = t * 2.2 - 0.8;
  const ex = ATOM_CX + Math.cos(eAng) * eR;
  const ey = ATOM_CY + Math.sin(eAng) * eR;
  const eGlow = ctx.createRadialGradient(ex, ey, 1, ex, ey, 18);
  eGlow.addColorStop(0, '#FFFFFF');
  eGlow.addColorStop(0.45, rgba(active.rgb, 0.85));
  eGlow.addColorStop(1, rgba(active.rgb, 0));
  ctx.fillStyle = eGlow;
  ctx.beginPath();
  ctx.arc(ex, ey, 18, 0, TAU);
  ctx.fill();

  // Rippling photon wave packet emitted rightward on drop
  if (photonAge > 0.01 && photonAge < 0.99) {
    const px = lerp(ATOM_CX + 66, ATOM_CX + ATOM_R - 18, photonAge);
    const alpha = Math.sin(photonAge * Math.PI);
    ctx.strokeStyle = rgba(active.rgb, alpha * 0.95);
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = -24; i <= 24; i += 2) {
      const env = Math.cos((i / 24) * Math.PI * 0.5);
      const wy = ATOM_CY + Math.sin((i + photonAge * 50) * 0.55) * 11 * env;
      if (i === -24) ctx.moveTo(px + i, wy);
      else ctx.lineTo(px + i, wy);
    }
    ctx.stroke();
  }

  drawWatchGlass(ctx, ATOM_CX, ATOM_CY, ATOM_R - 2, 0.14);
  ctx.restore();

  // Four visible Balmer transition arrows on the right energy-level staircase
  const y2 = energyToY(hydrogenEnergyEv(2));
  for (let i = 0; i < 4; i += 1) {
    const line = BALMER_LINES[i];
    const ax = LEVEL_X + 184 + i * 108;
    const yTop = energyToY(hydrogenEnergyEv(line.nUpper));
    const isSel = i === activeIdx;

    ctx.strokeStyle = rgba(line.rgb, isSel ? 0.96 : 0.36);
    ctx.lineWidth = isSel ? 4.4 : 2.4;
    ctx.beginPath();
    ctx.moveTo(ax, yTop + 4);
    ctx.lineTo(ax, y2 - 12);
    ctx.stroke();

    ctx.fillStyle = rgba(line.rgb, isSel ? 0.98 : 0.42);
    ctx.beginPath();
    ctx.moveTo(ax, y2 - 3);
    ctx.lineTo(ax - 8, y2 - 17);
    ctx.lineTo(ax + 8, y2 - 17);
    ctx.closePath();
    ctx.fill();

    ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = isSel ? '#F6EFE0' : 'rgba(206,198,184,0.62)';
    ctx.fillText(line.name, ax, y2 + 10);

    if (isSel && dropU > 0.02 && dropU < 0.98) {
      const py = lerp(yTop + 6, y2 - 10, dropU);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ax, py, 6, 0, TAU);
      ctx.fill();
    }
  }

  // Engraved live readout column on the right side of the energy plate
  const rx = LEVEL_X + 616;
  const ry = LEVEL_Y + 62;
  roundedRectPath(ctx, rx, ry, 240, 290, 8);
  ctx.fillStyle = '#0A0D10';
  ctx.fill();
  ctx.strokeStyle = rgba(active.rgb, 0.72);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = fontSpec('mono', 34, 700);
  ctx.fillStyle = rgba(active.rgb, 1);
  ctx.fillText(active.name, rx + 24, ry + 50);

  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.fillStyle = '#EFE8D8';
  ctx.fillText(`n = ${active.nUpper} → 2`, rx + 24, ry + 118);
  ctx.fillText(`${active.wavelengthNm.toFixed(1)} nm`, rx + 24, ry + 178);
  ctx.fillStyle = '#DFB46B';
  ctx.fillText(`ΔE ${active.energyEv.toFixed(2)} eV`, rx + 24, ry + 238);
}

const DEFAULTS: HydrogenLinesProps = {
  cycleSeconds: 24,
  caption: true,
};

export const hydrogenLines: Plate<HydrogenLinesProps> = definePlate<HydrogenLinesProps>({
  name: 'hydrogen-lines',
  title: 'Hydrogen Balmer Spectroscope',
  about:
    'Excited hydrogen gas emits four visible Balmer lines matching quantum drops to the second shell.',
  duration: 24,
  theme: 'bench',
  surface: 'blackboard',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<HydrogenLinesProps>): void {
    const cfg: HydrogenLinesProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const cycle = Math.max(4, cfg.cycleSeconds);
    const wrapped = ((t % cycle) + cycle) % cycle;
    const segLen = cycle / 4;
    const rawIdx = Math.floor(wrapped / segLen) % 4;
    const localPhase = (wrapped % segLen) / segLen;
    const nextIdx = (rawIdx + 1) % 4;
    const glide = smoothstep(clamp((localPhase - 0.84) / 0.16, 0, 1));
    const focusX = lerp(
      wavelengthToX(BALMER_LINES[rawIdx].wavelengthNm),
      wavelengthToX(BALMER_LINES[nextIdx].wavelengthNm),
      glide,
    );

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'blackboard', STAGE_WIDTH, STAGE_HEIGHT, 91);

      if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
        const layer = housingCache.get('housing', () =>
          createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => drawStaticHousing(octx)),
        );
        if (layer) ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        else drawStaticHousing(ctx);
      } else {
        drawStaticHousing(ctx);
      }

      drawDischargeAndSpectrum(ctx, t, focusX, rawIdx);
      drawBohrAndLevels(ctx, t, rawIdx, localPhase);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Hydrogen Balmer Spectroscope', {
          surface: 'blackboard',
          formula: '1/λ = R_H (1/2² − 1/n²)',
        });
      }
    });
  },
});
