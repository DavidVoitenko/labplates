import type { PlateTheme } from '../types';
import { clamp, lerp } from './math';

export type Rgb = readonly [number, number, number];

export interface PlatePalette {
  bg: string;
  bgAlt: string;
  surface: string;
  surfaceAlt: string;
  ink: string;
  muted: string;
  rule: string;
  accent: string;
  accentRgb: Rgb;
  brass: string;
  shadow: string;
}

export const PALETTES: Record<PlateTheme, PlatePalette> = {
  bench: {
    bg: '#0E1013',
    bgAlt: '#171B20',
    surface: '#1D2228',
    surfaceAlt: '#12161B',
    ink: '#EFEAE0',
    muted: '#A39D91',
    rule: '#343A42',
    accent: '#D4A15E',
    accentRgb: [212, 161, 94],
    brass: '#C99B53',
    shadow: 'rgba(0,0,0,0.58)',
  },
  paper: {
    bg: '#EFE7D6',
    bgAlt: '#FAF5E8',
    surface: '#F6EFE0',
    surfaceAlt: '#E6DAC2',
    ink: '#1C2229',
    muted: '#584E41',
    rule: '#BFA98B',
    accent: '#9E3424',
    accentRgb: [158, 52, 36],
    brass: '#A67A38',
    shadow: 'rgba(38,28,16,0.28)',
  },
};

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3 ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2] : clean;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [200, 200, 200];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgba(rgb: Rgb, alpha: number): string {
  const a = clamp(alpha, 0, 1);
  return `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},${a.toFixed(4)})`;
}

export function hexAlpha(hex: string, alpha: number): string {
  return rgba(hexToRgb(hex), alpha);
}

export function mixRgb(a: Rgb, b: Rgb, u: number): Rgb {
  const t = clamp(u, 0, 1);
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function rgbCss(rgb: Rgb): string {
  return `rgb(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])})`;
}
