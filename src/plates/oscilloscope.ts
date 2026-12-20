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
import { TAU, lerp, roundedRectPath, safeRadius } from '../core/math';
import { rgba } from '../core/color';
import { hash1 } from '../core/rng';
import { MIN_LABEL_FONT_PX, fontSpec } from '../core/text';
import { drawPlateCaption } from '../materials/bench';
import { brassLinearGradient } from '../materials/brass';
import { drawWatchGlass } from '../materials/glass';
import { drawSurface } from '../materials/surface';
import { drawPhosphorTrace } from '../parts/scope';

const PHOSPHOR_RGB = [108, 236, 156] as const;

export interface OscilloscopeProps {
  freqX: number;
  freqY: number;
  phaseSpeed: number;
  beamSpeed: number;
  persistence: number;
  samples: number;
  caption: boolean;
}

/** Exact parametric Lissajous curve normalized to [-1, 1] on both axes. */
export function lissajousPoint(phase: number, freqX: number, freqY: number, delta: number): Point {
  return {
    x: Math.sin(freqX * phase + delta),
    y: Math.sin(freqY * phase),
  };
}

function drawShadowAndFeet(ctx: CanvasCtx, x: number, y: number, w: number, h: number): void {
  ctx.save();
  // Soft multi-pass shadow cast down-right across the walnut tabletop
  for (const [dx, dy, grow, alpha] of [
    [48, 56, 22, 0.16],
    [32, 38, 12, 0.24],
    [16, 20, 4, 0.34],
  ] as const) {
    roundedRectPath(ctx, x + dx - grow * 0.5, y + dy - grow * 0.5, w + grow, h + grow, 28);
    ctx.fillStyle = `rgba(8,4,2,${alpha})`;
    ctx.fill();
  }

  // Contact shadows and vulcanized rubber bench feet
  for (const fx of [x + 88, x + w - 188]) {
    const fy = y + h - 4;
    ctx.fillStyle = 'rgba(6,3,1,0.68)';
    ctx.beginPath();
    ctx.ellipse(fx + 56, fy + 44, 66, 12, 0, 0, TAU);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + 100, fy);
    ctx.lineTo(fx + 90, fy + 42);
    ctx.lineTo(fx + 10, fy + 42);
    ctx.closePath();
    const fg = ctx.createLinearGradient(fx, fy, fx + 100, fy);
    fg.addColorStop(0, '#363638');
    fg.addColorStop(0.28, '#1B1C1E');
    fg.addColorStop(1, '#0C0C0E');
    ctx.fillStyle = fg;
    ctx.fill();
  }
  ctx.restore();
}

function drawEnamelCabinet(ctx: CanvasCtx, x: number, y: number, w: number, h: number): void {
  ctx.save();
  // Top chrome and dark-leather laboratory carrying handle
  const hx0 = x + w * 0.36;
  const hx1 = x + w * 0.64;
  ctx.fillStyle = 'rgba(8,4,2,0.34)';
  roundedRectPath(ctx, hx0 + 10, y - 46, hx1 - hx0, 52, 16);
  ctx.fill();

  const strap = ctx.createLinearGradient(0, y - 50, 0, y - 16);
  strap.addColorStop(0, '#4A392E');
  strap.addColorStop(0.5, '#2A1F18');
  strap.addColorStop(1, '#16100C');
  roundedRectPath(ctx, hx0, y - 50, hx1 - hx0, 24, 10);
  ctx.fillStyle = strap;
  ctx.fill();

  for (const bx of [hx0 + 4, hx1 - 38]) {
    const cg = ctx.createLinearGradient(bx, y - 36, bx + 34, y + 4);
    cg.addColorStop(0, '#E8EEF2');
    cg.addColorStop(0.5, '#8A959E');
    cg.addColorStop(1, '#3D454D');
    roundedRectPath(ctx, bx, y - 36, 34, 42, 6);
    ctx.fillStyle = cg;
    ctx.fill();
  }

  // Mid-1960s baked blue-grey enamel steel outer shell
  const shell = ctx.createLinearGradient(x, y, x + w * 0.85, y + h);
  shell.addColorStop(0, '#516A7A');
  shell.addColorStop(0.38, '#3B515F');
  shell.addColorStop(0.8, '#283843');
  shell.addColorStop(1, '#1C2830');
  roundedRectPath(ctx, x, y, w, h, 22);
  ctx.fillStyle = shell;
  ctx.fill();

  // Subtle baked hammertone enamel micro-stipple on the outer case
  ctx.save();
  roundedRectPath(ctx, x + 2, y + 2, w - 4, h - 4, 20);
  ctx.clip();
  for (let i = 0; i < 220; i += 1) {
    const px = x + hash1(i * 3 + 17) * w;
    const py = y + hash1(i * 3 + 18) * h;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(218,236,246,0.06)' : 'rgba(10,18,24,0.12)';
    ctx.fillRect(px, py, 3, 2);
  }
  ctx.restore();

  // Top-left catchlight and shaded right/bottom enamel lip
  roundedRectPath(ctx, x + 1.5, y + 1.5, w - 3, h - 3, 21);
  ctx.strokeStyle = 'rgba(218,236,248,0.34)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Cast extruded aluminum perimeter trim bezel
  const trim = ctx.createLinearGradient(x + 28, y + 28, x + w - 28, y + h - 28);
  trim.addColorStop(0, '#DCE2E6');
  trim.addColorStop(0.3, '#A2ABB2');
  trim.addColorStop(0.75, '#687178');
  trim.addColorStop(1, '#434A50');
  roundedRectPath(ctx, x + 26, y + 26, w - 52, h - 52, 14);
  ctx.fillStyle = trim;
  ctx.fill();

  // Recessed satin brushed pale-aluminum faceplate
  const fx = x + 42;
  const fy = y + 42;
  const fw = w - 84;
  const fh = h - 84;
  const face = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
  face.addColorStop(0, '#CCD1CA');
  face.addColorStop(0.45, '#B8BEB7');
  face.addColorStop(1, '#9BA29B');
  roundedRectPath(ctx, fx, fy, fw, fh, 8);
  ctx.fillStyle = face;
  ctx.fill();

  ctx.save();
  roundedRectPath(ctx, fx, fy, fw, fh, 8);
  ctx.clip();
  ctx.lineWidth = 1;
  for (let i = 0; i < 110; i += 1) {
    const gy = fy + hash1(i * 5 + 3) * fh;
    const gx = fx + hash1(i * 5 + 4) * (fw * 0.7);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(42,48,46,0.07)';
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + 160 + hash1(i * 5 + 5) * 280, gy);
    ctx.stroke();
  }
  // Inner bezel shadow cast down-right onto the recessed aluminum faceplate
  ctx.strokeStyle = 'rgba(20,26,28,0.34)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(fx, fy + fh);
  ctx.lineTo(fx, fy);
  ctx.lineTo(fx + fw, fy);
  ctx.stroke();
  ctx.restore();
  ctx.restore();
}

function drawRoundCrt(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  r: number,
  ghost: readonly Point[],
  trail: readonly Point[],
): void {
  ctx.save();
  // Viewing hood cast shadow on the pale aluminum faceplate
  const sh = ctx.createRadialGradient(cx + 18, cy + 22, r * 0.72, cx + 18, cy + 22, r + 48);
  sh.addColorStop(0, 'rgba(18,22,20,0.44)');
  sh.addColorStop(0.75, 'rgba(18,22,20,0.22)');
  sh.addColorStop(1, 'rgba(18,22,20,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(cx + 18, cy + 22, r + 48, 0, TAU);
  ctx.fill();

  // Heavy black crinkle-enamel circular CRT hood bezel
  const hood = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  hood.addColorStop(0, '#3D4245');
  hood.addColorStop(0.28, '#1E2225');
  hood.addColorStop(0.75, '#111416');
  hood.addColorStop(1, '#262B2E');
  ctx.fillStyle = hood;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 30, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = 'rgba(230,236,238,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 29, -Math.PI * 0.85, -Math.PI * 0.1);
  ctx.stroke();

  // Recessed cathode-ray phosphor glass interior
  const crtBg = ctx.createRadialGradient(cx, cy, 18, cx, cy, r);
  crtBg.addColorStop(0, '#0E241B');
  crtBg.addColorStop(0.72, '#06140E');
  crtBg.addColorStop(1, '#020806');
  ctx.fillStyle = crtBg;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();

  // Clipped engraved graticule, ambient phosphor bloom, and decaying beam
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 2, 0, TAU);
  ctx.clip();

  const step = (r * 2) / 8;
  ctx.strokeStyle = rgba(PHOSPHOR_RGB, 0.15);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = -3; i <= 3; i += 1) {
    if (i === 0) continue;
    ctx.moveTo(cx + i * step, cy - r);
    ctx.lineTo(cx + i * step, cy + r);
    ctx.moveTo(cx - r, cy + i * step);
    ctx.lineTo(cx + r, cy + i * step);
  }
  ctx.stroke();

  ctx.strokeStyle = rgba(PHOSPHOR_RGB, 0.34);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx, cy + r);
  const sub = step / 5;
  for (let d = -r + sub; d < r; d += sub) {
    ctx.moveTo(cx + d, cy - 5);
    ctx.lineTo(cx + d, cy + 5);
    ctx.moveTo(cx - 5, cy + d);
    ctx.lineTo(cx + 5, cy + d);
  }
  ctx.stroke();

  const bloom = ctx.createRadialGradient(cx, cy, 10, cx, cy, r * 0.78);
  bloom.addColorStop(0, rgba(PHOSPHOR_RGB, 0.1));
  bloom.addColorStop(1, rgba(PHOSPHOR_RGB, 0));
  ctx.fillStyle = bloom;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Subtle residual P1 afterglow from the preceding sweep
  if (ghost.length > 1) {
    ctx.strokeStyle = rgba(PHOSPHOR_RGB, 0.14);
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(ghost[0].x, ghost[0].y);
    for (let i = 1; i < ghost.length; i += 1) {
      ctx.lineTo(ghost[i].x, ghost[i].y);
    }
    ctx.stroke();
  }

  drawPhosphorTrace(ctx, trail, {
    phosphorRgb: PHOSPHOR_RGB,
    lineWidth: 3.4,
    bands: 16,
    headRadius: 11,
  });

  // Inner top-left viewing hood shadow rim
  ctx.strokeStyle = 'rgba(0,0,0,0.68)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(cx + 4, cy + 4, r, 0, TAU);
  ctx.stroke();
  ctx.restore();

  drawWatchGlass(ctx, cx, cy, r - 2, 0.19);
  ctx.restore();
}

function drawBakeliteKnob(
  ctx: CanvasCtx,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  label: string,
  topText?: string,
): void {
  const r = safeRadius(radius, 34);
  const a0 = -Math.PI * 0.78;
  const a1 = Math.PI * 0.78;

  ctx.save();
  ctx.translate(cx, cy);

  // Silkscreened dark index scale around knob
  for (let i = 0; i <= 10; i += 1) {
    const a = lerp(a0, a1, i / 10);
    const major = i % 2 === 0;
    ctx.strokeStyle = major ? '#1F2528' : 'rgba(31,37,40,0.52)';
    ctx.lineWidth = major ? 2.4 : 1.3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r + 8), Math.sin(a) * (r + 8));
    ctx.lineTo(Math.cos(a) * (r + (major ? 20 : 14)), Math.sin(a) * (r + (major ? 20 : 14)));
    ctx.stroke();
  }

  // Soft directional drop shadow on the light faceplate
  ctx.fillStyle = 'rgba(20,24,22,0.38)';
  ctx.beginPath();
  ctx.arc(9, 12, r + 4, 0, TAU);
  ctx.fill();

  // Machined aluminum skirt flange
  const skirt = ctx.createLinearGradient(-r, -r, r, r);
  skirt.addColorStop(0, '#E6ECEE');
  skirt.addColorStop(0.5, '#9BA3A8');
  skirt.addColorStop(1, '#4C5358');
  ctx.fillStyle = skirt;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.04, 0, TAU);
  ctx.fill();

  // Classic 1960s scalloped 6-flute glossy black bakelite body
  const flutes = 6;
  const steps = 72;
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * TAU;
    const rad = r * (0.9 + 0.095 * Math.cos(flutes * (a - angle)));
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const body = ctx.createRadialGradient(-r * 0.34, -r * 0.36, 4, 0, 0, r * 1.05);
  body.addColorStop(0, '#4E4A46');
  body.addColorStop(0.32, '#22201E');
  body.addColorStop(0.82, '#100F0E');
  body.addColorStop(1, '#050505');
  ctx.fillStyle = body;
  ctx.fill();

  // Domed bakelite crown with inlaid brushed metal cap and ivory pointer bar
  const capR = r * 0.64;
  const dome = ctx.createRadialGradient(-capR * 0.36, -capR * 0.36, 2, 0, 0, capR);
  dome.addColorStop(0, '#5A5550');
  dome.addColorStop(0.45, '#1D1B1A');
  dome.addColorStop(1, '#0B0A0A');
  ctx.fillStyle = dome;
  ctx.beginPath();
  ctx.arc(0, 0, capR, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,250,240,0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, capR - 2, -Math.PI * 0.85, -Math.PI * 0.22);
  ctx.stroke();

  const hub = ctx.createRadialGradient(-4, -4, 1, 0, 0, r * 0.22);
  hub.addColorStop(0, '#EEF2F4');
  hub.addColorStop(1, '#757E84');
  ctx.fillStyle = hub;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.22, 0, TAU);
  ctx.fill();

  ctx.save();
  ctx.rotate(angle);
  ctx.strokeStyle = '#F5F0E2';
  ctx.lineWidth = Math.max(4.5, r * 0.085);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(r * 0.26, 0);
  ctx.lineTo(r * 0.86, 0);
  ctx.stroke();
  ctx.restore();

  // Silkscreened faceplate labels directly around the knob
  ctx.fillStyle = '#1E2428';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(label, 0, r + 24);
  if (topText) {
    ctx.textBaseline = 'bottom';
    ctx.fillText(topText, 0, -r - 24);
  }
  ctx.restore();
}

function drawToggleAndLamp(ctx: CanvasCtx, switchX: number, lampX: number, y: number): void {
  ctx.save();
  // Chrome bat-handle LINE toggle switch
  ctx.fillStyle = 'rgba(18,22,20,0.34)';
  ctx.beginPath();
  ctx.arc(switchX + 5, y + 6, 22, 0, TAU);
  ctx.fill();

  const nut = ctx.createLinearGradient(switchX - 18, y - 18, switchX + 18, y + 18);
  nut.addColorStop(0, '#EEF2F4');
  nut.addColorStop(0.5, '#8A939A');
  nut.addColorStop(1, '#3D444A');
  ctx.fillStyle = nut;
  ctx.beginPath();
  ctx.arc(switchX, y, 20, 0, TAU);
  ctx.fill();

  ctx.fillStyle = '#14171A';
  ctx.beginPath();
  ctx.arc(switchX, y, 10, 0, TAU);
  ctx.fill();

  const bat = ctx.createLinearGradient(switchX - 6, y - 34, switchX + 8, y);
  bat.addColorStop(0, '#F5F8FA');
  bat.addColorStop(0.55, '#9AA4AC');
  bat.addColorStop(1, '#464E54');
  ctx.strokeStyle = bat;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(switchX, y);
  ctx.lineTo(switchX, y - 28);
  ctx.stroke();

  ctx.fillStyle = '#1E2428';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('LINE', switchX, y + 26);

  // Faceted ruby-red incandescent pilot jewel
  ctx.fillStyle = 'rgba(18,22,20,0.34)';
  ctx.beginPath();
  ctx.arc(lampX + 4, y + 5, 22, 0, TAU);
  ctx.fill();

  ctx.fillStyle = nut;
  ctx.beginPath();
  ctx.arc(lampX, y, 21, 0, TAU);
  ctx.fill();

  const jewel = ctx.createRadialGradient(lampX - 5, y - 5, 2, lampX, y, 16);
  jewel.addColorStop(0, '#FFD2B8');
  jewel.addColorStop(0.32, '#E03E2D');
  jewel.addColorStop(0.8, '#8A1510');
  jewel.addColorStop(1, '#480806');
  ctx.fillStyle = jewel;
  ctx.beginPath();
  ctx.arc(lampX, y, 15.5, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawBncConnector(ctx: CanvasCtx, cx: number, cy: number, label: string): void {
  ctx.save();
  ctx.fillStyle = 'rgba(18,22,20,0.36)';
  ctx.beginPath();
  ctx.arc(cx + 5, cy + 7, 25, 0, TAU);
  ctx.fill();

  const barrel = ctx.createLinearGradient(cx - 24, cy - 24, cx + 24, cy + 24);
  barrel.addColorStop(0, '#EFF3F5');
  barrel.addColorStop(0.5, '#929BA2');
  barrel.addColorStop(1, '#42494F');
  ctx.fillStyle = barrel;
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, TAU);
  ctx.fill();

  ctx.fillStyle = '#181C20';
  ctx.beginPath();
  ctx.arc(cx, cy, 15, 0, TAU);
  ctx.fill();

  ctx.fillStyle = '#EDEAE2';
  ctx.beginPath();
  ctx.arc(cx, cy, 9.5, 0, TAU);
  ctx.fill();

  ctx.fillStyle = brassLinearGradient(ctx, cx - 4, cy - 4, cx + 4, cy + 4);
  ctx.beginPath();
  ctx.arc(cx, cy, 4.2, 0, TAU);
  ctx.fill();

  ctx.fillStyle = '#1E2428';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(label, cx, cy + 30);
  ctx.restore();
}

function drawControlDeck(
  ctx: CanvasCtx,
  fx: number,
  fy: number,
  deltaMod: number,
  phaseDeg: number,
): void {
  // Subtle silkscreened panel section rules on the right bay
  ctx.save();
  ctx.strokeStyle = 'rgba(30,36,40,0.30)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(990, 188);
  ctx.lineTo(990, 836);
  ctx.moveTo(1012, 294);
  ctx.lineTo(1596, 294);
  ctx.moveTo(1012, 566);
  ctx.lineTo(1596, 566);
  ctx.stroke();

  // Riveted enameled model plate on the front panel
  roundedRectPath(ctx, 1018, 190, 268, 54, 4);
  ctx.fillStyle = '#222E36';
  ctx.fill();
  ctx.strokeStyle = 'rgba(220,228,232,0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  for (const rx of [1032, 1272]) {
    ctx.fillStyle = '#C99B53';
    ctx.beginPath();
    ctx.arc(rx, 217, 3.6, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = '#ECE6D8';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TYPE 64-XY', 1152, 218);
  ctx.restore();

  drawToggleAndLamp(ctx, 1410, 1536, 218);

  const knobXAngle = lerp(-Math.PI * 0.72, Math.PI * 0.72, (fx - 1) / 5);
  const knobYAngle = lerp(-Math.PI * 0.72, Math.PI * 0.72, (fy - 1) / 5);
  drawBakeliteKnob(ctx, 1148, 440, 64, knobXAngle, 'FREQ X', `${fx}×`);
  drawBakeliteKnob(ctx, 1456, 440, 64, knobYAngle, 'FREQ Y', `${fy}×`);

  // Recessed vernier degree readout window above the large phase dial
  ctx.save();
  roundedRectPath(ctx, 1084, 582, 128, 38, 4);
  ctx.fillStyle = '#14181B';
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,36,40,0.55)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#EFE9DA';
  ctx.font = fontSpec('mono', MIN_LABEL_FONT_PX, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${String(phaseDeg).padStart(3, '0')}°`, 1148, 602);
  ctx.restore();

  drawBakeliteKnob(ctx, 1148, 718, 70, deltaMod - Math.PI * 0.5, 'PHASE');
  drawBncConnector(ctx, 1396, 706, 'CH X');
  drawBncConnector(ctx, 1528, 706, 'CH Y');
}

const DEFAULTS: OscilloscopeProps = {
  freqX: 3,
  freqY: 2,
  phaseSpeed: TAU / 24,
  beamSpeed: 3.4,
  persistence: TAU * 1.18,
  samples: 260,
  caption: true,
};

export const oscilloscope: Plate<OscilloscopeProps> = definePlate<OscilloscopeProps>({
  name: 'oscilloscope',
  title: 'Lissajous Oscilloscope',
  about:
    'Two orthogonal sine oscillators drive an X-Y cathode beam across a decaying phosphor screen.',
  duration: 24,
  theme: 'bench',
  surface: 'walnut',
  defaults: DEFAULTS,
  draw(frame: PlateFrame, props?: Partial<OscilloscopeProps>): void {
    const cfg: OscilloscopeProps = { ...DEFAULTS, ...props };
    const t = Number.isFinite(frame.t) ? frame.t : 0;
    const fx = Math.max(1, cfg.freqX);
    const fy = Math.max(1, cfg.freqY);
    const delta = t * cfg.phaseSpeed;
    const deltaMod = ((delta % TAU) + TAU) % TAU;
    const phaseDeg = Math.round((deltaMod / TAU) * 360) % 360;

    withStage(frame, (ctx) => {
      drawSurface(ctx, 'walnut', STAGE_WIDTH, STAGE_HEIGHT, 23);

      const cx = 248;
      const cy = 116;
      const cw = 1424;
      const ch = 790;
      drawShadowAndFeet(ctx, cx, cy, cw, ch);
      drawEnamelCabinet(ctx, cx, cy, cw, ch);

      const crtCx = 636;
      const crtCy = 512;
      const crtR = 258;
      const amp = crtR * 0.72;
      const n = Math.max(40, Math.round(cfg.samples));
      const headPhase = t * cfg.beamSpeed;
      const dtFactor = cfg.persistence / Math.max(0.2, cfg.beamSpeed);

      const ghost: Point[] = [];
      for (let i = 0; i <= 120; i += 1) {
        const p = headPhase - cfg.persistence - (1 - i / 120) * TAU;
        const pt = lissajousPoint(p, fx, fy, delta - dtFactor * cfg.phaseSpeed * 0.25);
        ghost.push({ x: crtCx + pt.x * amp, y: crtCy - pt.y * amp });
      }

      const trail: Point[] = [];
      for (let i = 0; i <= n; i += 1) {
        const u = i / n;
        const p = headPhase - (1 - u) * cfg.persistence;
        const d = delta - (1 - u) * dtFactor * cfg.phaseSpeed * 0.15;
        const pt = lissajousPoint(p, fx, fy, d);
        trail.push({ x: crtCx + pt.x * amp, y: crtCy - pt.y * amp });
      }

      drawRoundCrt(ctx, crtCx, crtCy, crtR, ghost, trail);
      drawControlDeck(ctx, fx, fy, deltaMod, phaseDeg);

      if (cfg.caption) {
        drawPlateCaption(ctx, 'Lissajous Oscilloscope', {
          surface: 'walnut',
          formula: `ωx : ωy = ${fx} : ${fy}`,
        });
      }
    });
  },
});
