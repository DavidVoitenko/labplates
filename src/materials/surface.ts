import { STAGE_HEIGHT, STAGE_WIDTH, type CanvasCtx, type SurfaceKind } from '../types';
import { createLayerCache, createOffscreen } from '../core/cache';
import { TAU, safeRadius } from '../core/math';
import { createRng, rngRange } from '../core/rng';

export type { SurfaceKind } from '../types';

const surfaceCache = createLayerCache<OffscreenCanvas | HTMLCanvasElement>(16);

export function isLightSurface(kind: SurfaceKind): boolean {
  return (
    kind === 'brushed-steel' ||
    kind === 'marble' ||
    kind === 'linen-paper' ||
    kind === 'graph-paper'
  );
}

export function clearSurfaceCache(): void {
  surfaceCache.clear();
}

function drawStudioLight(
  ctx: CanvasCtx,
  w: number,
  h: number,
  lightAlpha: number,
  vignetteAlpha: number,
): void {
  const span = Math.max(w, h);
  const key = ctx.createRadialGradient(w * 0.18, h * 0.12, 10, w * 0.24, h * 0.18, span * 0.88);
  key.addColorStop(0, `rgba(255,248,232,${lightAlpha.toFixed(3)})`);
  key.addColorStop(0.52, `rgba(255,246,228,${(lightAlpha * 0.26).toFixed(3)})`);
  key.addColorStop(1, 'rgba(255,246,228,0)');
  ctx.fillStyle = key;
  ctx.fillRect(0, 0, w, h);

  const vig = ctx.createRadialGradient(
    w * 0.42,
    h * 0.42,
    safeRadius(Math.min(w, h) * 0.28, 10),
    w * 0.5,
    h * 0.5,
    span * 0.84,
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, `rgba(0,0,0,${vignetteAlpha.toFixed(3)})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

function renderWalnut(ctx: CanvasCtx, w: number, h: number, rng: () => number): void {
  const base = ctx.createLinearGradient(0, 0, w * 0.9, h);
  base.addColorStop(0, '#4B2E1B');
  base.addColorStop(0.45, '#351F12');
  base.addColorStop(1, '#1C0F08');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Joined tabletop planks with subtle tone shift and bevelled seams
  const seams = [h * 0.34, h * 0.69];
  for (let i = 0; i < seams.length; i += 1) {
    const sy = seams[i];
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(130,84,48,0.06)';
    ctx.fillRect(0, sy, w, h - sy);
    ctx.fillStyle = 'rgba(10,5,2,0.46)';
    ctx.fillRect(0, sy, w, 2);
    ctx.fillStyle = 'rgba(176,124,78,0.14)';
    ctx.fillRect(0, sy + 2, w, 1.5);
  }

  // Flowing longitudinal walnut fibers
  for (let i = 0; i < 150; i += 1) {
    const y0 = rngRange(rng, -24, h + 24);
    const amp = rngRange(rng, 4, 22);
    const freq = rngRange(rng, 0.0018, 0.0052);
    const phase = rngRange(rng, 0, TAU);
    const dark = i % 3 !== 0;
    ctx.strokeStyle = dark
      ? `rgba(18,9,4,${rngRange(rng, 0.14, 0.34).toFixed(3)})`
      : `rgba(132,86,48,${rngRange(rng, 0.1, 0.24).toFixed(3)})`;
    ctx.lineWidth = rngRange(rng, 1.1, 3.6);
    ctx.beginPath();
    for (let x = 0; x <= w; x += 48) {
      const y =
        y0 + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 2.1 - phase) * amp * 0.3;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Cathedral heartwood loops and fine open wood pores
  for (let k = 0; k < 3; k += 1) {
    const kx = rngRange(rng, w * 0.15, w * 0.85);
    const ky = rngRange(rng, h * 0.15, h * 0.85);
    for (let r = 1; r <= 6; r += 1) {
      ctx.strokeStyle = `rgba(16,8,3,${(0.24 - r * 0.03).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(kx, ky, r * 54, r * 11, rngRange(rng, -0.05, 0.05), 0, TAU);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = 'rgba(12,6,3,0.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 240; i += 1) {
    const px = rngRange(rng, 0, w);
    const py = rngRange(rng, 0, h);
    ctx.moveTo(px, py);
    ctx.lineTo(px + rngRange(rng, 8, 28), py + rngRange(rng, -1, 1));
  }
  ctx.stroke();
  drawStudioLight(ctx, w, h, 0.15, 0.42);
}

function renderGreenBaize(ctx: CanvasCtx, w: number, h: number, rng: () => number): void {
  const base = ctx.createRadialGradient(
    w * 0.28,
    h * 0.22,
    30,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.82,
  );
  base.addColorStop(0, '#276143');
  base.addColorStop(0.55, '#19452E');
  base.addColorStop(1, '#0C2418');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Soft wool nap mottling
  for (let i = 0; i < 16; i += 1) {
    const cx = rngRange(rng, 0, w);
    const cy = rngRange(rng, 0, h);
    const r = rngRange(rng, 140, 380);
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    const light = i % 2 === 0;
    g.addColorStop(0, light ? 'rgba(64,132,94,0.11)' : 'rgba(6,22,13,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  // Faint diagonal woolen twill weave
  ctx.strokeStyle = 'rgba(210,238,220,0.026)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let d = -h; d < w + h; d += 14) {
    ctx.moveTo(d, 0);
    ctx.lineTo(d + h, h);
  }
  ctx.stroke();

  // Short random baize pile fibers
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 820; i += 1) {
    const fx = rngRange(rng, 0, w);
    const fy = rngRange(rng, 0, h);
    const ang = rngRange(rng, 0, TAU);
    const len = rngRange(rng, 3.5, 10.5);
    ctx.strokeStyle =
      i % 2 === 0
        ? `rgba(128,196,154,${rngRange(rng, 0.05, 0.11).toFixed(3)})`
        : `rgba(5,18,11,${rngRange(rng, 0.09, 0.18).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len);
    ctx.stroke();
  }
  drawStudioLight(ctx, w, h, 0.12, 0.38);
}

function renderSlate(ctx: CanvasCtx, w: number, h: number, rng: () => number): void {
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#363D45');
  base.addColorStop(0.5, '#262B31');
  base.addColorStop(1, '#171B20');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Cleaved mineral strata patches
  for (let i = 0; i < 20; i += 1) {
    const cx = rngRange(rng, 0, w);
    const cy = rngRange(rng, 0, h);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(92,104,116,0.08)' : 'rgba(12,15,18,0.16)';
    ctx.beginPath();
    ctx.ellipse(
      cx,
      cy,
      rngRange(rng, 90, 320),
      rngRange(rng, 40, 140),
      rngRange(rng, -0.4, 0.4),
      0,
      TAU,
    );
    ctx.fill();
  }

  // Organic pale quartz hairline veins
  for (let v = 0; v < 7; v += 1) {
    let vx = rngRange(rng, -40, w * 0.45);
    let vy = rngRange(rng, 0, h);
    const steps = 22;
    ctx.beginPath();
    ctx.moveTo(vx, vy);
    for (let s = 0; s < steps; s += 1) {
      vx += rngRange(rng, 30, 82);
      vy += rngRange(rng, -28, 34);
      ctx.lineTo(vx, vy);
    }
    ctx.strokeStyle = 'rgba(206,214,222,0.08)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(222,230,238,0.18)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  // Fine worn lab-bench scratches and mineral grain
  ctx.strokeStyle = 'rgba(220,228,236,0.08)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (let i = 0; i < 36; i += 1) {
    const sx = rngRange(rng, 0, w);
    const sy = rngRange(rng, 0, h);
    const ang = rngRange(rng, -0.5, 0.5);
    const len = rngRange(rng, 24, 140);
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
  }
  ctx.stroke();
  drawStudioLight(ctx, w, h, 0.11, 0.4);
}

function renderBrushedSteel(ctx: CanvasCtx, w: number, h: number, rng: () => number): void {
  const sheen = ctx.createLinearGradient(0, 0, w, h * 0.85);
  sheen.addColorStop(0, '#C2CAD2');
  sheen.addColorStop(0.28, '#D7DEE4');
  sheen.addColorStop(0.55, '#9DA6AF');
  sheen.addColorStop(0.78, '#B8C1C9');
  sheen.addColorStop(1, '#7D868F');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Dense directional satin brush lines
  for (let i = 0; i < 420; i += 1) {
    const x = rngRange(rng, -120, w);
    const y = rngRange(rng, 0, h);
    const len = rngRange(rng, 140, 560);
    ctx.strokeStyle =
      i % 2 === 0
        ? `rgba(255,255,255,${rngRange(rng, 0.06, 0.16).toFixed(3)})`
        : `rgba(38,45,54,${rngRange(rng, 0.06, 0.15).toFixed(3)})`;
    ctx.lineWidth = rngRange(rng, 0.7, 1.5);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + rngRange(rng, -0.6, 0.6));
    ctx.stroke();
  }

  // Subtle workshop micro-scuffs
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  for (let i = 0; i < 24; i += 1) {
    const sx = rngRange(rng, 40, w - 40);
    const sy = rngRange(rng, 40, h - 40);
    const ang = rngRange(rng, -0.8, 0.8);
    const len = rngRange(rng, 18, 72);
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
  }
  ctx.stroke();
  drawStudioLight(ctx, w, h, 0.18, 0.2);
}

function renderMarble(ctx: CanvasCtx, w: number, h: number, rng: () => number): void {
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#F1EEE8');
  base.addColorStop(0.55, '#E4DFD6');
  base.addColorStop(1, '#CFC8BC');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Translucent mineral clouds
  for (let i = 0; i < 16; i += 1) {
    const cx = rngRange(rng, 0, w);
    const cy = rngRange(rng, 0, h);
    const r = rngRange(rng, 120, 360);
    const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, r);
    g.addColorStop(0, i % 3 === 0 ? 'rgba(255,253,248,0.22)' : 'rgba(136,132,124,0.11)');
    g.addColorStop(1, 'rgba(136,132,124,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  // Sweeping Carrara marble veins with soft smoky halos and forks
  for (let v = 0; v < 9; v += 1) {
    let vx = rngRange(rng, -80, w * 0.65);
    let vy = rngRange(rng, -40, h * 0.45);
    const warm = v % 4 === 0;
    const pts: Array<readonly [number, number]> = [[vx, vy]];
    for (let s = 0; s < 24; s += 1) {
      vx += rngRange(rng, 22, 68);
      vy += rngRange(rng, 14, 52);
      pts.push([vx, vy]);
    }
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
      else ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.strokeStyle = warm ? 'rgba(168,144,108,0.13)' : 'rgba(116,112,106,0.14)';
    ctx.lineWidth = rngRange(rng, 6, 13);
    ctx.stroke();
    ctx.strokeStyle = warm ? 'rgba(148,122,86,0.24)' : 'rgba(84,82,78,0.32)';
    ctx.lineWidth = rngRange(rng, 1.0, 2.0);
    ctx.stroke();

    // Branching hairline capillary offshoots
    const branch = pts[Math.floor(pts.length * 0.45)];
    ctx.beginPath();
    ctx.moveTo(branch[0], branch[1]);
    let bx = branch[0];
    let by = branch[1];
    for (let s = 0; s < 7; s += 1) {
      bx += rngRange(rng, 18, 48);
      by += rngRange(rng, -24, 20);
      ctx.lineTo(bx, by);
    }
    ctx.strokeStyle = 'rgba(92,89,84,0.20)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  drawStudioLight(ctx, w, h, 0.14, 0.14);
}

function renderLinenPaper(ctx: CanvasCtx, w: number, h: number, rng: () => number): void {
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#F6EFE1');
  base.addColorStop(0.55, '#ECE1CB');
  base.addColorStop(1, '#DDD0B5');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Subtle cotton linen warp and weft weave
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(120,96,64,0.048)';
  ctx.beginPath();
  for (let x = 0; x < w; x += 8) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = 0; y < h; y += 8) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  // Microscopic rag fibers and archival flecks
  ctx.strokeStyle = 'rgba(112,86,56,0.13)';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 260; i += 1) {
    const fx = rngRange(rng, 0, w);
    const fy = rngRange(rng, 0, h);
    const ang = rngRange(rng, 0, TAU);
    const len = rngRange(rng, 4, 13);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.quadraticCurveTo(
      fx + Math.cos(ang + 0.5) * len * 0.5,
      fy + Math.sin(ang + 0.5) * len * 0.5,
      fx + Math.cos(ang) * len,
      fy + Math.sin(ang) * len,
    );
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(104,78,48,0.11)';
  for (let i = 0; i < 160; i += 1) {
    ctx.fillRect(rngRange(rng, 0, w), rngRange(rng, 0, h), 1.8, 1.8);
  }
  drawStudioLight(ctx, w, h, 0.12, 0.14);
}

function renderGraphPaper(ctx: CanvasCtx, w: number, h: number, rng: () => number): void {
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#F5F0E3');
  base.addColorStop(1, '#E6DEC9');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  const drawGrid = (step: number, alpha: number, width: number): void => {
    ctx.strokeStyle = `rgba(48,104,116,${alpha.toFixed(3)})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let x = 0; x <= w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = 0; y <= h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  };
  drawGrid(24, 0.13, 0.8);
  drawGrid(120, 0.24, 1.2);
  drawGrid(240, 0.36, 1.7);

  // Paper fibers seated over the printed drafting ink
  ctx.fillStyle = 'rgba(98,80,54,0.09)';
  for (let i = 0; i < 200; i += 1) {
    ctx.fillRect(rngRange(rng, 0, w), rngRange(rng, 0, h), 1.8, 1.8);
  }
  drawStudioLight(ctx, w, h, 0.1, 0.15);
}

function renderBlackboard(ctx: CanvasCtx, w: number, h: number, rng: () => number): void {
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#232D29');
  base.addColorStop(0.55, '#19211E');
  base.addColorStop(1, '#101614');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Erased chalk dust clouds across the working zone
  for (let i = 0; i < 18; i += 1) {
    const cx = rngRange(rng, w * 0.08, w * 0.92);
    const cy = rngRange(rng, h * 0.1, h * 0.9);
    const r = rngRange(rng, 110, 320);
    const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, r);
    g.addColorStop(0, `rgba(228,236,230,${rngRange(rng, 0.03, 0.068).toFixed(3)})`);
    g.addColorStop(1, 'rgba(228,236,230,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  // Sweeping felt-eraser wipe streaks and stray chalk particles
  for (let i = 0; i < 64; i += 1) {
    const sx = rngRange(rng, 0, w * 0.85);
    const sy = rngRange(rng, h * 0.08, h * 0.92);
    const len = rngRange(rng, 90, 340);
    const tilt = rngRange(rng, -0.22, 0.22);
    ctx.strokeStyle = `rgba(232,238,232,${rngRange(rng, 0.022, 0.055).toFixed(3)})`;
    ctx.lineWidth = rngRange(rng, 4, 16);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(
      sx + len * 0.5,
      sy + Math.sin(tilt) * len * 0.5 - rngRange(rng, -18, 18),
      sx + len,
      sy + Math.sin(tilt) * len,
    );
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(234,240,236,0.14)';
  for (let i = 0; i < 240; i += 1) {
    ctx.fillRect(rngRange(rng, 0, w), rngRange(rng, 0, h), 1.6, 1.6);
  }
  drawStudioLight(ctx, w, h, 0.1, 0.36);
}

function renderSurface(
  ctx: CanvasCtx,
  kind: SurfaceKind,
  w: number,
  h: number,
  seed: number,
): void {
  const rng = createRng(seed * 7919 + kind.length * 131);
  ctx.save();
  switch (kind) {
    case 'walnut':
      renderWalnut(ctx, w, h, rng);
      break;
    case 'green-baize':
      renderGreenBaize(ctx, w, h, rng);
      break;
    case 'slate':
      renderSlate(ctx, w, h, rng);
      break;
    case 'brushed-steel':
      renderBrushedSteel(ctx, w, h, rng);
      break;
    case 'marble':
      renderMarble(ctx, w, h, rng);
      break;
    case 'linen-paper':
      renderLinenPaper(ctx, w, h, rng);
      break;
    case 'graph-paper':
      renderGraphPaper(ctx, w, h, rng);
      break;
    case 'blackboard':
      renderBlackboard(ctx, w, h, rng);
      break;
  }
  ctx.restore();
}

export function drawSurface(
  ctx: CanvasCtx,
  kind: SurfaceKind,
  width: number,
  height: number,
  seed = 1,
): void {
  const w = Math.max(1, Math.round(Number.isFinite(width) && width > 0 ? width : STAGE_WIDTH));
  const h = Math.max(1, Math.round(Number.isFinite(height) && height > 0 ? height : STAGE_HEIGHT));
  const s = Math.floor(Number.isFinite(seed) ? seed : 1);

  if (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined') {
    const key = `${kind}:${w}x${h}:${s}`;
    const layer = surfaceCache.get(key, () => {
      const created = createOffscreen(w, h, (octx, ow, oh) => renderSurface(octx, kind, ow, oh, s));
      return created as OffscreenCanvas | HTMLCanvasElement;
    });
    if (layer) {
      ctx.drawImage(layer, 0, 0, w, h);
      return;
    }
  }
  renderSurface(ctx, kind, w, h, s);
}
