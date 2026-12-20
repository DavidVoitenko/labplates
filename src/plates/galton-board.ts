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
import { createRng, hash1 } from '../core/rng';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient, brassRadialGradient } from '../materials/brass';
import { drawGlassPane } from '../materials/glass';
import { drawScrew } from '../materials/screw';
import { drawSurface } from '../materials/surface';

export interface GaltonBoardProps {
  rows: number;
  beadCount: number;
  bias: number;
  seed: number;
  preload: number;
  caption: boolean;
}

export interface BeadTrajectory {
  readonly turns: readonly (-1 | 1)[];
  readonly bin: number;
  readonly slot: number;
  readonly releaseTime: number;
  readonly jitter: number;
}

const FRAME = { x: 416, y: 40, w: 1088, h: 956, border: 34 } as const;
const INNER = { x: 450, y: 74, w: 1020, h: 888 } as const;
const BOARD_CX = 960;
const THROAT_Y = 212;
const PIN_TOP_Y = 256;
const PIN_BOT_Y = 552;
const CHUTE_TOP_Y = 582;
const CHUTE_BOT_Y = 918;
const BEAD_R = 7.6;
const COLS_PER_BIN = 4;
const STACK_ROW_H = 13.4;
const ENTRY_DUR = 0.16;
const HOP_DUR = 0.145;

const pathCache = createLayerCache<readonly BeadTrajectory[]>(12);
const staticLayerCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement>(8);

/** Exact binomial coefficient C(n, k). */
export function binomialCoeff(n: number, k: number): number {
  const nn = Math.max(0, Math.floor(n));
  const kk = Math.floor(k);
  if (kk < 0 || kk > nn) return 0;
  const m = Math.min(kk, nn - kk);
  let res = 1;
  for (let i = 1; i <= m; i += 1) {
    res = (res * (nn - m + i)) / i;
  }
  return Math.round(res);
}

/** Exact binomial probability P(X = k) for n trials with right-turn probability p. */
export function binomialProbability(n: number, k: number, p = 0.5): number {
  const nn = Math.max(0, Math.floor(n));
  const kk = Math.floor(k);
  if (kk < 0 || kk > nn) return 0;
  const pp = clamp(p, 0, 1);
  return binomialCoeff(nn, kk) * Math.pow(pp, kk) * Math.pow(1 - pp, nn - kk);
}

/** Precomputes deterministic left/right pin choices, bin slots, and release schedule. */
export function galtonPathTable(
  rows: number,
  beadCount: number,
  seed: number,
  bias = 0.5,
  duration = 20,
  preload = 36,
): readonly BeadTrajectory[] {
  const rCount = clamp(Math.round(rows), 4, 14);
  const count = clamp(Math.round(beadCount), 1, 500);
  const p = clamp(bias, 0.05, 0.95);
  const pre = clamp(Math.round(preload), 0, Math.max(0, count - 1));
  const rng = createRng(Math.floor(seed) * 7919 + rCount * 97 + count);
  const binCounts = new Array<number>(rCount + 1).fill(0);
  const table: BeadTrajectory[] = [];
  const activeSpan = Math.max(1.5, duration - 1.85);

  for (let i = 0; i < count; i += 1) {
    const turns: (-1 | 1)[] = [];
    let rightCount = 0;
    for (let r = 0; r < rCount; r += 1) {
      const dir: -1 | 1 = rng() < p ? 1 : -1;
      turns.push(dir);
      if (dir === 1) rightCount += 1;
    }
    const slot = binCounts[rightCount];
    binCounts[rightCount] = slot + 1;
    const releaseTime =
      i < pre
        ? lerp(-2.5, -0.05, pre <= 1 ? 1 : i / (pre - 1))
        : lerp(0.03, activeSpan, count - pre <= 1 ? 0 : (i - pre) / (count - pre - 1));
    table.push({ turns, bin: rightCount, slot, releaseTime, jitter: (rng() - 0.5) * 2 });
  }
  return table;
}

function pinStepX(rows: number): number {
  return Math.min(78, (INNER.w - 112) / (rows + 1));
}

function binRestPos(bin: number, slot: number, rows: number, dx: number): { x: number; y: number } {
  const binCx = BOARD_CX + (bin - rows * 0.5) * dx;
  const stackRow = Math.floor(slot / COLS_PER_BIN);
  const col = slot % COLS_PER_BIN;
  const stagger = (stackRow % 2) * 2.4 - 1.2;
  const usableW = Math.max(24, dx - BEAD_R * 2.3);
  const offset = lerp(-usableW * 0.42, usableW * 0.42, col / (COLS_PER_BIN - 1));
  const y = Math.max(CHUTE_TOP_Y + BEAD_R, CHUTE_BOT_Y - BEAD_R - 2 - stackRow * STACK_ROW_H);
  return { x: binCx + offset + stagger, y };
}

function beadPosition(
  bead: BeadTrajectory,
  t: number,
  rows: number,
  dx: number,
): { x: number; y: number; active: boolean } {
  const dt = t - bead.releaseTime;
  if (dt < 0) return { x: BOARD_CX, y: THROAT_Y - 12, active: false };
  const dy = (PIN_BOT_Y - PIN_TOP_Y) / Math.max(1, rows - 1);

  if (dt < ENTRY_DUR) {
    const u = dt / ENTRY_DUR;
    return {
      x: BOARD_CX + bead.jitter * 1.4,
      y: lerp(THROAT_Y, PIN_TOP_Y - 7, u * u),
      active: true,
    };
  }

  const hopElapsed = dt - ENTRY_DUR;
  const totalHopDur = rows * HOP_DUR;
  if (hopElapsed < totalHopDur) {
    const r = Math.min(rows - 1, Math.floor(hopElapsed / HOP_DUR));
    const u = (hopElapsed - r * HOP_DUR) / HOP_DUR;
    let offset = 0;
    for (let i = 0; i < r; i += 1) offset += bead.turns[i] * 0.5;
    const dir = bead.turns[r];
    const x0 = BOARD_CX + offset * dx;
    const x1 = x0 + dir * 0.5 * dx;
    const y0 = PIN_TOP_Y + r * dy - 7;
    const y1 = r === rows - 1 ? CHUTE_TOP_Y : PIN_TOP_Y + (r + 1) * dy - 7;
    const arcBounce = Math.sin(Math.PI * u) * 9.5;
    const lateralKick = dir * Math.sin(Math.PI * u) * 4.2;
    return { x: lerp(x0, x1, u) + lateralKick, y: lerp(y0, y1, u * u) - arcBounce, active: true };
  }

  const rest = binRestPos(bead.bin, bead.slot, rows, dx);
  const binCx = BOARD_CX + (bead.bin - rows * 0.5) * dx;
  const dropDist = Math.max(12, rest.y - CHUTE_TOP_Y);
  const dropDur = Math.sqrt((2 * dropDist) / 2600);
  const dropElapsed = hopElapsed - totalHopDur;

  if (dropElapsed < dropDur) {
    const u = dropElapsed / Math.max(1e-3, dropDur);
    return { x: lerp(binCx, rest.x, u), y: lerp(CHUTE_TOP_Y, rest.y, u * u), active: true };
  }

  const settle = dropElapsed - dropDur;
  const bounce =
    settle < 0.11 ? Math.sin((settle / 0.11) * Math.PI) * 5.2 * (1 - settle / 0.11) : 0;
  return { x: rest.x, y: rest.y - bounce, active: true };
}

function drawCabinetShell(ctx: CanvasCtx): void {
  const { x, y, w, h, border } = FRAME;
  ctx.save();
  for (const [dx, dy, grow, alpha] of [
    [42, 48, 20, 0.17],
    [26, 30, 10, 0.25],
    [12, 16, 2, 0.36],
  ] as const) {
    roundedRectPath(ctx, x + dx - grow * 0.5, y + dy - grow * 0.5, w + grow, h + grow, 18);
    ctx.fillStyle = `rgba(6,3,1,${alpha})`;
    ctx.fill();
  }

  const wood = ctx.createLinearGradient(x, y, x + w, y + h);
  wood.addColorStop(0, '#6E4527');
  wood.addColorStop(0.32, '#513019');
  wood.addColorStop(0.76, '#351D0E');
  wood.addColorStop(1, '#241309');
  roundedRectPath(ctx, x, y, w, h, 14);
  ctx.fillStyle = wood;
  ctx.fill();

  roundedRectPath(ctx, x + 2, y + 2, w - 4, h - 4, 13);
  ctx.strokeStyle = 'rgba(232,190,142,0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Inner brass rabbet surround and dark slate pinboard backing
  roundedRectPath(ctx, INNER.x - 5, INNER.y - 5, INNER.w + 10, INNER.h + 10, 8);
  ctx.fillStyle = brassLinearGradient(
    ctx,
    INNER.x,
    INNER.y,
    INNER.x + INNER.w,
    INNER.y + INNER.h,
    true,
  );
  ctx.fill();

  const back = ctx.createRadialGradient(BOARD_CX - 140, 340, 40, BOARD_CX, 520, 700);
  back.addColorStop(0, '#222A2E');
  back.addColorStop(0.65, '#151B1E');
  back.addColorStop(1, '#0D1114');
  roundedRectPath(ctx, INNER.x, INNER.y, INNER.w, INNER.h, 5);
  ctx.fillStyle = back;
  ctx.fill();

  // Miter brass corner screws on the hardwood frame
  const inset = border * 0.5;
  for (const [sx, sy, ang] of [
    [x + inset, y + inset, 0.4],
    [x + w - inset, y + inset, 1.2],
    [x + inset, y + h - inset, 2.1],
    [x + w - inset, y + h - inset, 0.8],
  ] as const) {
    drawScrew(ctx, sx, sy, 8.5, ang, 'brass');
  }
  ctx.restore();
}

function drawPinsAndChutes(ctx: CanvasCtx, rows: number, beadCount: number, bias: number): void {
  const dx = pinStepX(rows);
  const dy = (PIN_BOT_Y - PIN_TOP_Y) / Math.max(1, rows - 1);
  const leftWall = BOARD_CX - (rows + 1) * 0.5 * dx;
  const rightWall = BOARD_CX + (rows + 1) * 0.5 * dx;

  ctx.save();
  // Brass funnel hopper walls leading to the central release throat
  for (const side of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(BOARD_CX + side * 320, INNER.y + 8);
    ctx.lineTo(BOARD_CX + side * 16, THROAT_Y);
    ctx.lineTo(BOARD_CX + side * 16, THROAT_Y + 14);
    ctx.lineTo(BOARD_CX + side * 320, INNER.y + 26);
    ctx.closePath();
    ctx.fillStyle = brassLinearGradient(ctx, BOARD_CX - 320, INNER.y, BOARD_CX + 320, THROAT_Y);
    ctx.fill();
  }

  // Turned brass quincunx pins with down-right cast shadows
  for (let r = 0; r < rows; r += 1) {
    const py = PIN_TOP_Y + r * dy;
    for (let j = 0; j <= r; j += 1) {
      const px = BOARD_CX + (j - r * 0.5) * dx;
      ctx.fillStyle = 'rgba(0,0,0,0.52)';
      ctx.beginPath();
      ctx.arc(px + 4.5, py + 5.5, 6.2, 0, TAU);
      ctx.fill();

      ctx.fillStyle = brassRadialGradient(ctx, px, py, 6.2);
      ctx.beginPath();
      ctx.arc(px, py, 6.2, 0, TAU);
      ctx.fill();
    }
  }

  // Vertical brass chute partitions + lower engraved rail
  for (let d = 0; d <= rows + 1; d += 1) {
    const wx = leftWall + d * dx;
    const thick = d === 0 || d === rows + 1 ? 6 : 3.6;
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(wx + 3, CHUTE_TOP_Y + 4, thick, CHUTE_BOT_Y - CHUTE_TOP_Y);
    ctx.fillStyle = brassLinearGradient(ctx, wx - 2, CHUTE_TOP_Y, wx + thick + 2, CHUTE_BOT_Y);
    ctx.fillRect(wx - thick * 0.5, CHUTE_TOP_Y, thick, CHUTE_BOT_Y - CHUTE_TOP_Y);
  }

  ctx.fillStyle = brassLinearGradient(
    ctx,
    INNER.x,
    CHUTE_BOT_Y,
    INNER.x + INNER.w,
    INNER.y + INNER.h,
    true,
  );
  ctx.fillRect(INNER.x, CHUTE_BOT_Y, INNER.w, INNER.y + INNER.h - CHUTE_BOT_Y);

  // Engraved bin index ticks on the lower brass rail
  ctx.fillStyle = '#1E1409';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const marks = [0, Math.round(rows * 0.5), rows];
  for (const k of marks) {
    const bx = BOARD_CX + (k - rows * 0.5) * dx;
    ctx.fillText(String(k), bx, CHUTE_BOT_Y + 23);
  }

  // Etched golden theoretical binomial bell curve spanning the chute bay
  ctx.strokeStyle = 'rgba(244,214,154,0.68)';
  ctx.lineWidth = 2.6;
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  for (let s = 0; s <= 64; s += 1) {
    const kf = (s / 64) * rows;
    const k0 = Math.floor(kf);
    const k1 = Math.min(rows, k0 + 1);
    const pInterp = lerp(
      binomialProbability(rows, k0, bias),
      binomialProbability(rows, k1, bias),
      kf - k0,
    );
    const expectedH = ((beadCount * pInterp) / COLS_PER_BIN) * STACK_ROW_H;
    const gx = lerp(leftWall + dx * 0.5, rightWall - dx * 0.5, s / 64);
    const gy = Math.max(CHUTE_TOP_Y + 8, CHUTE_BOT_Y - BEAD_R - expectedH);
    if (s === 0) ctx.moveTo(gx, gy);
    else ctx.lineTo(gx, gy);
  }
  ctx.stroke();
  ctx.restore();
}

function drawStaticBoard(ctx: CanvasCtx, rows: number, beadCount: number, bias: number): void {
  const key = `${rows}:${beadCount}:${bias.toFixed(3)}`;
  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const layer = staticLayerCache.get(key, () => {
      const created = createOffscreen(STAGE_WIDTH, STAGE_HEIGHT, (octx) => {
        drawCabinetShell(octx);
        drawPinsAndChutes(octx, rows, beadCount, bias);
      });
      return created as OffscreenCanvas | HTMLCanvasElement;
    });
    if (layer) {
      ctx.drawImage(layer, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      return;
    }
  }
  drawCabinetShell(ctx);
  drawPinsAndChutes(ctx, rows, beadCount, bias);
}

function drawSteelBead(ctx: CanvasCtx, x: number, y: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.44)';
  ctx.beginPath();
  ctx.arc(x + 2.4, y + 3.2, BEAD_R, 0, TAU);
  ctx.fill();

  const grad = ctx.createRadialGradient(
    x - BEAD_R * 0.36,
    y - BEAD_R * 0.38,
    0.8,
    x,
    y,
    safeRadius(BEAD_R, 2),
  );
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.28, '#D7DEE6');
  grad.addColorStop(0.7, '#75808C');
  grad.addColorStop(1, '#2B3138');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, BEAD_R, 0, TAU);
  ctx.fill();
}

function drawHopperReserve(ctx: CanvasCtx, remainingFrac: number): void {
  const fillTopY = lerp(THROAT_Y - 18, INNER.y + 32, clamp(remainingFrac, 0.14, 1));
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(BOARD_CX - 304, INNER.y + 20);
  ctx.lineTo(BOARD_CX + 304, INNER.y + 20);
  ctx.lineTo(BOARD_CX + 14, THROAT_Y - 2);
  ctx.lineTo(BOARD_CX - 14, THROAT_Y - 2);
  ctx.closePath();
  ctx.clip();

  for (let row = 0; row < 10; row += 1) {
    const py = THROAT_Y - 10 - row * 12.8;
    if (py < fillTopY) break;
    const halfSpan = lerp(16, 265, clamp((THROAT_Y - py) / (THROAT_Y - INNER.y), 0, 1));
    for (let px = BOARD_CX - halfSpan; px <= BOARD_CX + halfSpan; px += 14.5) {
      const shift = (hash1(row * 73 + Math.round(px)) - 0.5) * 3.2;
      drawSteelBead(ctx, px + shift, py);
    }
  }
  ctx.restore();
}

const DEFAULTS: GaltonBoardProps = {
  rows: 10,
  beadCount: 260,
  bias: 0.5,
  seed: 42,
  preload: 36,
  caption: true,
};

export const galtonBoard: Plate<GaltonBoardProps> = definePlate<GaltonBoardProps>({
  name: 'galton-board',
  title: 'Galton Board',
  about: 'Steel beads bounce through ten brass pin rows and accumulate into a binomial bell curve.',
  duration: 20,
  theme: 'bench',
  surface: 'walnut',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<GaltonBoardProps>): void {
    const cfg: GaltonBoardProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const rows = clamp(Math.round(cfg.rows), 4, 14);
    const beadCount = clamp(Math.round(cfg.beadCount), 1, 500);
    const dx = pinStepX(rows);
    const tableKey = `${rows}:${beadCount}:${cfg.seed}:${cfg.bias.toFixed(4)}:${cfg.preload}`;
    const table = pathCache.get(tableKey, () =>
      galtonPathTable(rows, beadCount, cfg.seed, cfg.bias, 20, cfg.preload),
    );

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'walnut', STAGE_WIDTH, STAGE_HEIGHT, 19);
      drawStaticBoard(ctx, rows, beadCount, cfg.bias);

      let released = 0;
      for (const bead of table) {
        const pos = beadPosition(bead, t, rows, dx);
        if (pos.active) {
          released += 1;
          drawSteelBead(ctx, pos.x, pos.y);
        }
      }
      drawHopperReserve(ctx, 1 - released / Math.max(1, beadCount));
      drawGlassPane(ctx, INNER, 5, [238, 236, 224]);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Galton Board', {
          surface: 'walnut',
          formula: 'P(k) = C(n,k) / 2ⁿ',
        });
      }
    });
  },
});
