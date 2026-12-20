export {
  FONTS,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  SURFACE_KINDS,
  definePlate,
  withStage,
  type CanvasCtx,
  type CircleObstacle,
  type FontFamily,
  type Obstacle,
  type Plate,
  type PlateFrame,
  type PlateTheme,
  type Point,
  type Rect,
  type SurfaceKind,
} from './types';

export * from './core/math';
export * from './core/rng';
export * from './core/color';
export * from './core/text';
export * from './core/layout';
export * from './core/cache';

export * from './materials/metal';
export * from './materials/brass';
export * from './materials/glass';
export * from './materials/paper';
export * from './materials/ink';
export * from './materials/screw';
export * from './materials/bench';
export * from './materials/surface';

export * from './parts/gauge';
export * from './parts/scope';
export * from './parts/lens';
export * from './parts/folio';
export * from './parts/dial';
export * from './parts/scale';
export * from './parts/counter';
export * from './parts/label';

export {
  STANDARD_GRAVITY,
  pendulumAngle,
  pendulumLength,
  pendulumPeriod,
} from './plates/pendulum-wave';
export { lissajousPoint } from './plates/oscilloscope';
export * from './plates';
