import type { Plate } from '../types';
import { pendulumWave } from './pendulum-wave';
import { oscilloscope } from './oscilloscope';
import { orrery } from './orrery';
import { doublePendulum } from './double-pendulum';
import { rippleTank } from './ripple-tank';
import { tidePredictor } from './tide-predictor';
import { gearTrain } from './gear-train';
import { chladniPlate } from './chladni-plate';
import { galtonBoard } from './galton-board';
import { seismograph } from './seismograph';
import { foucaultPendulum } from './foucault-pendulum';
import { steamGovernor } from './steam-governor';
import { prism } from './prism';
import { nerveImpulse } from './nerve-impulse';
import { moonDial } from './moon-dial';
import { stirlingEngine } from './stirling-engine';
import { harmonograph } from './harmonograph';
import { hydrogenLines } from './hydrogen-lines';
import { heartbeat } from './heartbeat';
import { doppler } from './doppler';
import { barometer } from './barometer';
import { inverseSquare } from './inverse-square';
import { slideRule } from './slide-rule';
import { petriGrowth } from './petri-growth';
import { decayGrid } from './decay-grid';
import { brownianMicroscope } from './brownian-microscope';

export type { PendulumWaveProps } from './pendulum-wave';
export type { OscilloscopeProps } from './oscilloscope';
export type { OrreryProps } from './orrery';
export type { DoublePendulumProps } from './double-pendulum';
export type { RippleTankProps } from './ripple-tank';
export type { TidePredictorProps } from './tide-predictor';
export type { GearTrainProps } from './gear-train';
export type { ChladniPlateProps } from './chladni-plate';
export type { GaltonBoardProps } from './galton-board';
export type { SeismographProps } from './seismograph';
export type { FoucaultPendulumProps } from './foucault-pendulum';
export type { SteamGovernorProps } from './steam-governor';
export type { PrismProps } from './prism';
export type { NerveImpulseProps } from './nerve-impulse';
export type { MoonDialProps } from './moon-dial';
export type { StirlingEngineProps } from './stirling-engine';
export type { HarmonographProps } from './harmonograph';
export type { HydrogenLinesProps } from './hydrogen-lines';
export type { HeartbeatProps } from './heartbeat';
export type { DopplerProps } from './doppler';
export type { BarometerProps } from './barometer';
export type { InverseSquareProps } from './inverse-square';
export type { SlideRuleProps } from './slide-rule';
export type { PetriGrowthProps } from './petri-growth';
export type { DecayGridProps } from './decay-grid';
export type { BrownianMicroscopeProps } from './brownian-microscope';

export {
  pendulumWave,
  oscilloscope,
  orrery,
  doublePendulum,
  rippleTank,
  tidePredictor,
  gearTrain,
  chladniPlate,
  galtonBoard,
  seismograph,
  foucaultPendulum,
  steamGovernor,
  prism,
  nerveImpulse,
  moonDial,
  stirlingEngine,
  harmonograph,
  hydrogenLines,
  heartbeat,
  doppler,
  barometer,
  inverseSquare,
  slideRule,
  petriGrowth,
  decayGrid,
  brownianMicroscope,
};

/** Every plate in the collection, in display order. */
export const plates: readonly Plate<object>[] = [
  pendulumWave,
  oscilloscope,
  orrery,
  doublePendulum,
  rippleTank,
  tidePredictor,
  gearTrain,
  chladniPlate,
  galtonBoard,
  seismograph,
  foucaultPendulum,
  steamGovernor,
  prism,
  nerveImpulse,
  moonDial,
  stirlingEngine,
  harmonograph,
  hydrogenLines,
  heartbeat,
  doppler,
  barometer,
  inverseSquare,
  slideRule,
  petriGrowth,
  decayGrid,
  brownianMicroscope,
];

/** Finds a plate by its kebab-case name. */
export function getPlate(name: string): Plate<object> | undefined {
  return plates.find((plate) => plate.name === name);
}
