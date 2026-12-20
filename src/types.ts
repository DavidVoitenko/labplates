export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;

export const FONTS = {
  serif: '"Source Serif 4", Georgia, serif',
  sans: '"IBM Plex Sans", "Helvetica Neue", Arial, sans-serif',
  mono: '"IBM Plex Mono", Menlo, monospace',
} as const;

export type FontFamily = keyof typeof FONTS;

export type CanvasCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type PlateTheme = 'bench' | 'paper';

export const SURFACE_KINDS = [
  'walnut',
  'green-baize',
  'slate',
  'brushed-steel',
  'marble',
  'linen-paper',
  'graph-paper',
  'blackboard',
] as const;

export type SurfaceKind = (typeof SURFACE_KINDS)[number];

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CircleObstacle {
  cx: number;
  cy: number;
  r: number;
}

export type Obstacle = CircleObstacle | Rect;

export interface PlateFrame {
  ctx: CanvasCtx;
  width: number;
  height: number;
  /** seconds */
  t: number;
}

export interface Plate<P extends object = object> {
  name: string;
  title: string;
  /** one plain sentence about the phenomenon */
  about: string;
  duration: number;
  theme: PlateTheme;
  surface: SurfaceKind;
  defaults: P;
  draw(frame: PlateFrame, props?: Partial<P>): void;
}

export function definePlate<P extends object>(plate: Plate<P>): Plate<P> {
  return plate;
}

export function withStage(frame: PlateFrame, render: (ctx: CanvasCtx) => void): void {
  const { ctx } = frame;
  const w = Number.isFinite(frame.width) && frame.width > 0 ? frame.width : STAGE_WIDTH;
  const h = Number.isFinite(frame.height) && frame.height > 0 ? frame.height : STAGE_HEIGHT;
  ctx.save();
  ctx.scale(w / STAGE_WIDTH, h / STAGE_HEIGHT);
  try {
    render(ctx);
  } finally {
    ctx.restore();
  }
}
