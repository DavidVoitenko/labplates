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
import { TAU, clamp, lerp, roundedRectPath, safeRadius } from '../core/math';
import { createRng, hash1, rngRange } from '../core/rng';
import { createLayerCache, createOffscreen } from '../core/cache';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface ChladniMode {
  m: number;
  n: number;
  sign: 1 | -1;
}

export interface ChladniPlateProps {
  baseFreqHz: number;
  grainCount: number;
  seed: number;
  caption: boolean;
}

/** Ascending free-edge square plate modes that all have a node at the center clamp (0.5, 0.5). */
export const CHLADNI_MODES: readonly ChladniMode[] = [
  { m: 1, n: 2, sign: -1 },
  { m: 1, n: 3, sign: 1 },
  { m: 2, n: 3, sign: -1 },
  { m: 2, n: 5, sign: 1 },
  { m: 3, n: 5, sign: -1 },
];

interface GrainStage {
  uFrames: Float32Array[];
  vFrames: Float32Array[];
}

interface GrainTimeline {
  stages: GrainStage[];
  radii: Float32Array;
  tones: Uint8Array;
}

const DURATION = 28;
const PLATE_SIZE = 900;
const PLATE_X = 460;
const PLATE_Y = 54;
const PLATE_CX = PLATE_X + PLATE_SIZE * 0.5;
const PLATE_CY = PLATE_Y + PLATE_SIZE * 0.5;
const SNAPSHOTS_PER_STAGE = 22;
const BOW_ANCHORS = [0.5, 0.34, 0.84, 0.4, 0.6] as const;
const SAND_COLORS = ['#FFFDF6', '#F8EED8', '#ECDFC0', '#E0CEA8'] as const;

const timelineCache = createLayerCache<GrainTimeline>(6);
const brassPlateCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement | null>(4);

/** Kirchhoff square-plate eigenfrequency scaling f(m, n) = f0 * (m² + n²). */
export function chladniFrequency(m: number, n: number, baseFreqHz = 34): number {
  return Math.max(1, baseFreqHz) * (m * m + n * n);
}

/** Standing-wave amplitude W(u, v) on the unit square [0, 1]² with free edges. */
export function chladniAmplitude(u: number, v: number, mode: ChladniMode): number {
  const mp = mode.m * Math.PI;
  const np = mode.n * Math.PI;
  return Math.cos(mp * u) * Math.cos(np * v) + mode.sign * Math.cos(np * u) * Math.cos(mp * v);
}

/** Analytical spatial gradient (∂W/∂u, ∂W/∂v) on [0, 1]². */
export function chladniGradient(u: number, v: number, mode: ChladniMode): Point {
  const mp = mode.m * Math.PI;
  const np = mode.n * Math.PI;
  return {
    x:
      -mp * Math.sin(mp * u) * Math.cos(np * v) -
      mode.sign * np * Math.sin(np * u) * Math.cos(mp * v),
    y:
      -np * Math.cos(mp * u) * Math.sin(np * v) -
      mode.sign * mp * Math.cos(np * u) * Math.sin(mp * v),
  };
}

function clampToPlate(u: number, v: number): [number, number] {
  let nu = clamp(u, 0.022, 0.978);
  let nv = clamp(v, 0.022, 0.978);
  const dx = nu - 0.5;
  const dy = nv - 0.5;
  const dist = Math.hypot(dx, dy);
  const minR = 0.056;
  if (dist < minR) {
    const inv = dist > 1e-5 ? minR / dist : minR;
    nu = 0.5 + (dist > 1e-5 ? dx * inv : minR);
    nv = 0.5 + (dist > 1e-5 ? dy * inv : 0);
  }
  return [nu, nv];
}

function relaxOneStep(
  uArr: Float32Array,
  vArr: Float32Array,
  thresh: Float32Array,
  mode: ChladniMode,
  rng: () => number,
  jitterScale: number,
): void {
  const gain = 0.34;
  for (let i = 0; i < uArr.length; i += 1) {
    const u = uArr[i];
    const v = vArr[i];
    const w = chladniAmplitude(u, v, mode);
    const absW = Math.abs(w);
    // Grains settle once local acceleration drops below their friction threshold, forming wide ridges
    if (absW <= thresh[i]) continue;
    const excess = (absW - thresh[i]) / Math.max(0.15, absW);
    const g = chladniGradient(u, v, mode);
    const g2 = g.x * g.x + g.y * g.y + 0.65;
    const stepU = (-(w * g.x) / g2) * gain * excess + (rng() - 0.5) * jitterScale * absW;
    const stepV = (-(w * g.y) / g2) * gain * excess + (rng() - 0.5) * jitterScale * absW;
    const [nu, nv] = clampToPlate(u + stepU, v + stepV);
    uArr[i] = nu;
    vArr[i] = nv;
  }
}

function getTimeline(grainCount: number, seed: number): GrainTimeline {
  const count = clamp(Math.round(grainCount), 200, 6500);
  const key = `${count}:${seed}`;
  return timelineCache.get(key, () => {
    const rng = createRng(seed * 4099 + count * 17);
    const uCur = new Float32Array(count);
    const vCur = new Float32Array(count);
    const radii = new Float32Array(count);
    const tones = new Uint8Array(count);
    const thresh = new Float32Array(count);

    for (let i = 0; i < count; i += 1) {
      const [nu, nv] = clampToPlate(rngRange(rng, 0.025, 0.975), rngRange(rng, 0.025, 0.975));
      uCur[i] = nu;
      vCur[i] = nv;
      radii[i] = rngRange(rng, 3.0, 5.2);
      tones[i] = i % SAND_COLORS.length;
      thresh[i] = rngRange(rng, 0.05, 0.28);
    }

    const stages: GrainStage[] = [];
    for (let s = 0; s < CHLADNI_MODES.length; s += 1) {
      const mode = CHLADNI_MODES[s];
      if (s > 0) {
        // Sudden frequency jump kicks sand resting on the new antinodes into the air
        for (let i = 0; i < count; i += 1) {
          const absW = Math.abs(chladniAmplitude(uCur[i], vCur[i], mode));
          const kick = 0.145 * absW;
          const [nu, nv] = clampToPlate(
            uCur[i] + (rng() - 0.5) * kick,
            vCur[i] + (rng() - 0.5) * kick,
          );
          uCur[i] = nu;
          vCur[i] = nv;
        }
      }

      const uFrames: Float32Array[] = [];
      const vFrames: Float32Array[] = [];
      for (let step = 0; step < SNAPSHOTS_PER_STAGE; step += 1) {
        uFrames.push(new Float32Array(uCur));
        vFrames.push(new Float32Array(vCur));
        const jitter = lerp(0.044, 0.004, step / (SNAPSHOTS_PER_STAGE - 1));
        relaxOneStep(uCur, vCur, thresh, mode, rng, jitter);
      }
      stages.push({ uFrames, vFrames });
    }
    return { stages, radii, tones };
  });
}

function renderStaticBrassPlate(ctx: CanvasCtx): void {
  const x = PLATE_X;
  const y = PLATE_Y;
  const s = PLATE_SIZE;

  ctx.save();
  for (const [dx, dy, grow, alpha] of [
    [36, 44, 20, 0.24],
    [22, 28, 10, 0.36],
    [10, 14, 2, 0.48],
  ] as const) {
    roundedRectPath(ctx, x + dx - grow * 0.5, y + dy - grow * 0.5, s + grow, s + grow, 12);
    ctx.fillStyle = `rgba(4,6,8,${alpha})`;
    ctx.fill();
  }

  roundedRectPath(ctx, x + 8, y + 10, s, s, 9);
  ctx.fillStyle = '#332008';
  ctx.fill();

  // Deep burnished antique brass gives high luminance contrast for silica grains
  const face = ctx.createLinearGradient(x, y, x + s, y + s);
  face.addColorStop(0, '#9E7332');
  face.addColorStop(0.35, '#7A551F');
  face.addColorStop(0.72, '#573B12');
  face.addColorStop(1, '#3D280B');
  roundedRectPath(ctx, x, y, s, s, 8);
  ctx.fillStyle = face;
  ctx.fill();

  ctx.save();
  roundedRectPath(ctx, x + 2, y + 2, s - 4, s - 4, 7);
  ctx.clip();
  ctx.lineWidth = 1;
  for (let i = 0; i < 200; i += 1) {
    const gy = y + hash1(i * 3 + 11) * s;
    const gx = x + hash1(i * 3 + 12) * (s * 0.65);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,236,190,0.06)' : 'rgba(24,14,4,0.12)';
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + 180 + hash1(i * 3 + 13) * 320, gy);
    ctx.stroke();
  }
  ctx.restore();

  roundedRectPath(ctx, x + 1.5, y + 1.5, s - 3, s - 3, 7);
  ctx.strokeStyle = 'rgba(255,240,198,0.45)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  roundedRectPath(ctx, x + 18, y + 18, s - 36, s - 36, 4);
  ctx.strokeStyle = 'rgba(38,22,6,0.38)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Central machined clamping collar and hexagonal locknut
  ctx.fillStyle = 'rgba(16,8,2,0.52)';
  ctx.beginPath();
  ctx.arc(PLATE_CX + 7, PLATE_CY + 9, 40, 0, TAU);
  ctx.fill();
  ctx.fillStyle = brassRadialGradient(ctx, PLATE_CX, PLATE_CY, 36);
  ctx.beginPath();
  ctx.arc(PLATE_CX, PLATE_CY, 36, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,244,214,0.48)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * TAU) / 6 + Math.PI / 6;
    const hx = PLATE_CX + Math.cos(a) * 20;
    const hy = PLATE_CY + Math.sin(a) * 20;
    if (i === 0) ctx.moveTo(hx, hy);
    else ctx.lineTo(hx, hy);
  }
  ctx.closePath();
  ctx.fillStyle = brassLinearGradient(
    ctx,
    PLATE_CX - 18,
    PLATE_CY - 18,
    PLATE_CX + 18,
    PLATE_CY + 18,
  );
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,24,8,0.68)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

function drawStaticBrassPlate(ctx: CanvasCtx): void {
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = brassPlateCache.get('chladni-brass-v2', () =>
      createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => renderStaticBrassPlate(octx)),
    );
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  renderStaticBrassPlate(ctx);
}

function drawFrequencyPlaque(ctx: CanvasCtx, freqHz: number, mode: ChladniMode): void {
  const px = 126;
  const py = PLATE_CY - 66;
  const pw = 252;
  const ph = 132;
  ctx.save();
  ctx.fillStyle = 'rgba(4,6,8,0.46)';
  roundedRectPath(ctx, px + 10, py + 14, pw, ph, 8);
  ctx.fill();

  roundedRectPath(ctx, px, py, pw, ph, 8);
  ctx.fillStyle = brassLinearGradient(ctx, px, py, px + pw, py + ph, true);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,204,0.36)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  for (const [sx, sy] of [
    [px + 18, py + 18],
    [px + pw - 18, py + 18],
    [px + 18, py + ph - 18],
    [px + pw - 18, py + ph - 18],
  ] as const) {
    drawScrew(ctx, sx, sy, 5, 0.6, 'brass');
  }

  ctx.fillStyle = '#181006';
  ctx.font = fontSpec('mono', 34, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(freqHz)} Hz`, px + pw * 0.5, py + 44);
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 600);
  ctx.fillStyle = '#2B1D0B';
  ctx.fillText(`Mode (${mode.m}, ${mode.n})`, px + pw * 0.5, py + 92);
  ctx.restore();
}

function drawViolinBow(ctx: CanvasCtx, stageIdx: number, localU: number, t: number): void {
  const edgeX = PLATE_X + PLATE_SIZE + 2;
  const targetY = PLATE_Y + PLATE_SIZE * BOW_ANCHORS[stageIdx];
  const prevY = PLATE_Y + PLATE_SIZE * BOW_ANCHORS[Math.max(0, stageIdx - 1)];
  const anchorY = stageIdx === 0 ? targetY : lerp(prevY, targetY, clamp(localU * 5, 0, 1));
  const strokeY = Math.sin(t * 3.6) * 110;
  const bowLen = 680;
  const half = bowLen * 0.5;
  const topY = clamp(anchorY + strokeY - half, 26, STAGE_HEIGHT - bowLen - 120);
  const botY = topY + bowLen;
  const hairX = edgeX + 4;

  ctx.save();
  // Cast shadow on dark slate bench
  ctx.strokeStyle = 'rgba(2,4,6,0.46)';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hairX + 42, topY + 26);
  ctx.quadraticCurveTo(hairX + 26, topY + half + 18, hairX + 54, botY + 26);
  ctx.stroke();

  // Subtle rosin dust sheen right where the hair strokes the brass rim
  const contactY = clamp(anchorY, topY + 46, botY - 90);
  const rosin = ctx.createRadialGradient(edgeX, contactY, 2, edgeX, contactY, 34);
  rosin.addColorStop(0, 'rgba(255,248,226,0.34)');
  rosin.addColorStop(1, 'rgba(255,248,226,0)');
  ctx.fillStyle = rosin;
  ctx.beginPath();
  ctx.arc(edgeX, contactY, 34, 0, TAU);
  ctx.fill();

  // Taut white horsehair ribbon pressed flush along the plate edge
  ctx.fillStyle = '#F3ECDC';
  ctx.fillRect(hairX - 4, topY + 20, 9, bowLen - 76);
  ctx.strokeStyle = 'rgba(120,104,82,0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(hairX, topY + 20);
  ctx.lineTo(hairX, botY - 56);
  ctx.stroke();

  // Cambered Pernambuco wood stick bowing subtly inward toward the hair
  const stick = ctx.createLinearGradient(hairX + 18, topY, hairX + 52, botY);
  stick.addColorStop(0, '#8A3B22');
  stick.addColorStop(0.5, '#642413');
  stick.addColorStop(1, '#3D1308');
  ctx.strokeStyle = stick;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hairX + 34, topY + 12);
  ctx.quadraticCurveTo(hairX + 20, topY + half, hairX + 42, botY - 12);
  ctx.stroke();

  // Ivory bow tip (head) at top
  ctx.fillStyle = '#EFE6D0';
  ctx.beginPath();
  ctx.moveTo(hairX - 4, topY + 22);
  ctx.lineTo(hairX + 36, topY + 8);
  ctx.lineTo(hairX + 38, topY + 26);
  ctx.lineTo(hairX + 5, topY + 34);
  ctx.closePath();
  ctx.fill();

  // Ebony frog, silver ferrule, mother-of-pearl eye, and brass screw button at heel
  roundedRectPath(ctx, hairX - 4, botY - 114, 44, 62, 5);
  ctx.fillStyle = '#14171A';
  ctx.fill();
  ctx.fillStyle = '#C8D0D8';
  ctx.fillRect(hairX - 4, botY - 114, 16, 10);
  ctx.fillStyle = '#E8F0EC';
  ctx.beginPath();
  ctx.arc(hairX + 20, botY - 82, 5.5, 0, TAU);
  ctx.fill();

  // Wire lapping and turned brass adjusting screw at bottom end
  ctx.fillStyle = brassLinearGradient(ctx, hairX + 34, botY - 156, hairX + 48, botY - 116);
  ctx.fillRect(hairX + 33, botY - 156, 13, 38);
  roundedRectPath(ctx, hairX + 34, botY - 14, 15, 28, 4);
  ctx.fillStyle = brassLinearGradient(ctx, hairX + 34, botY - 14, hairX + 49, botY + 14);
  ctx.fill();
  ctx.restore();
}

function drawSandGrains(
  ctx: CanvasCtx,
  timeline: GrainTimeline,
  stageIdx: number,
  localU: number,
  t: number,
): void {
  const stage = timeline.stages[stageIdx];
  const mode = CHLADNI_MODES[stageIdx];
  const eased = 1 - Math.pow(1 - clamp(localU, 0, 1), 2.15);
  const fIdx = eased * (SNAPSHOTS_PER_STAGE - 1);
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(SNAPSHOTS_PER_STAGE - 1, i0 + 1);
  const frac = fIdx - i0;
  const u0 = stage.uFrames[i0];
  const v0 = stage.vFrames[i0];
  const u1 = stage.uFrames[i1];
  const v1 = stage.vFrames[i1];
  const inner = PLATE_SIZE - 44;
  const originX = PLATE_X + 22;
  const originY = PLATE_Y + 22;
  const jumpEnv = Math.exp(-localU * 4.2);
  const count = u0.length;

  ctx.save();
  // Pass 1: individual grain cast shadows offset by acoustic leap height
  ctx.fillStyle = 'rgba(20,10,2,0.52)';
  for (let i = 0; i < count; i += 1) {
    const u = lerp(u0[i], u1[i], frac);
    const v = lerp(v0[i], v1[i], frac);
    const absW = Math.abs(chladniAmplitude(u, v, mode));
    const hop =
      clamp(absW * (0.24 + 1.15 * jumpEnv), 0, 1.6) * Math.abs(Math.sin(t * 36 + i * 1.9));
    const jx = absW > 0.1 ? Math.sin(t * 48 + i * 1.7) * absW * (2.2 + 7.5 * jumpEnv) : 0;
    const jy = absW > 0.1 ? Math.cos(t * 54 + i * 2.3) * absW * (2.2 + 7.5 * jumpEnv) : 0;
    const px = originX + u * inner + jx;
    const py = originY + v * inner + jy;
    const r = safeRadius(timeline.radii[i], 2.2);
    ctx.fillRect(px - r * 0.4 + 2.4 + hop * 9, py - r * 0.4 + 2.8 + hop * 11, r, r * 0.92);
  }

  // Pass 2: luminous quartz silica grains grouped by mineral shade
  for (let c = 0; c < SAND_COLORS.length; c += 1) {
    ctx.fillStyle = SAND_COLORS[c];
    for (let i = c; i < count; i += SAND_COLORS.length) {
      const u = lerp(u0[i], u1[i], frac);
      const v = lerp(v0[i], v1[i], frac);
      const absW = Math.abs(chladniAmplitude(u, v, mode));
      const hop =
        clamp(absW * (0.24 + 1.15 * jumpEnv), 0, 1.6) * Math.abs(Math.sin(t * 36 + i * 1.9));
      const jx = absW > 0.1 ? Math.sin(t * 48 + i * 1.7) * absW * (2.2 + 7.5 * jumpEnv) : 0;
      const jy = absW > 0.1 ? Math.cos(t * 54 + i * 2.3) * absW * (2.2 + 7.5 * jumpEnv) : 0;
      const px = originX + u * inner + jx - hop * 3.5;
      const py = originY + v * inner + jy - hop * 5.2;
      const r = safeRadius(timeline.radii[i] * (1 + hop * 0.14), 2.2);
      ctx.fillRect(px - r * 0.5, py - r * 0.5, r, r);
    }
  }
  ctx.restore();
}

const DEFAULTS: ChladniPlateProps = {
  baseFreqHz: 34,
  grainCount: 4000,
  seed: 41,
  caption: true,
};

export const chladniPlate: Plate<ChladniPlateProps> = definePlate<ChladniPlateProps>({
  name: 'chladni-plate',
  title: 'Chladni Plate',
  about:
    'Silica sand leaps off vibrating antinodes and settles into geometric nodal curves as frequency climbs.',
  duration: DURATION,
  theme: 'bench',
  surface: 'slate',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<ChladniPlateProps>): void {
    const cfg: ChladniPlateProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? clamp(frame.t, 0, DURATION) : 0;
    const timeline = getTimeline(cfg.grainCount, cfg.seed);
    const stageCount = CHLADNI_MODES.length;
    const stageDur = DURATION / stageCount;
    const stageIdx = Math.min(stageCount - 1, Math.floor(t / stageDur));
    const localU = clamp((t - stageIdx * stageDur) / stageDur, 0, 1);
    const mode = CHLADNI_MODES[stageIdx];
    const freqHz = chladniFrequency(mode.m, mode.n, cfg.baseFreqHz);

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'slate', STAGE_WIDTH, STAGE_HEIGHT, 61);
      drawStaticBrassPlate(ctx);
      drawFrequencyPlaque(ctx, freqHz, mode);
      drawViolinBow(ctx, stageIdx, localU, t);
      drawSandGrains(ctx, timeline, stageIdx, localU, t);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Chladni Plate', {
          surface: 'slate',
          formula: `cos(${mode.m}πx)cos(${mode.n}πy) ${mode.sign > 0 ? '+' : '−'} cos(${mode.n}πx)cos(${mode.m}πy) = 0`,
        });
      }
    });
  },
});
