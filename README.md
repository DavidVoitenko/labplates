<p align="center"><a href="https://davidvoitenko.github.io/labplates/"><img src="docs/hero.gif" width="880" alt="Brass pendulums, an oscilloscope and other instruments in motion"></a></p>

# labplates

Animated scientific instruments for video, drawn in plain canvas.

**[Open the collection](https://davidvoitenko.github.io/labplates/)**

There are no image files in this repository's library code. The walnut, the brass and the glass are all drawn by functions, and every instrument computes the thing it shows. The tide predictor sums real tidal constituents. The nerve cell solves Hodgkin and Huxley's equations. The gear teeth mesh.

```ts
import { pendulumWave } from 'labplates';

pendulumWave.draw({ ctx, width: 1920, height: 1080, t: 4.2 });
```

That is the whole interface: a canvas and a time in seconds. The same time always gives the same picture, so it works in Remotion, in Playwright, in HyperFrames and in a browser tab.

## Install

```bash
npm install --allow-git=root github:DavidVoitenko/labplates
```

npm 12 blocks installs from git unless you ask for them, hence the flag.

No dependencies.

## The collection

<!-- plates -->
26 plates.

| | Plate | What you see |
| --- | --- | --- |
| <img src="docs/plates/pendulum-wave.jpg" width="220" alt="Pendulum Wave"> | **Pendulum Wave**<br>`pendulumWave` | Fifteen brass pendulums with tuned lengths drift through traveling waves and return in unison. |
| <img src="docs/plates/oscilloscope.jpg" width="220" alt="Lissajous Oscilloscope"> | **Lissajous Oscilloscope**<br>`oscilloscope` | Two orthogonal sine oscillators drive an X-Y cathode beam across a decaying phosphor screen. |
| <img src="docs/plates/orrery.jpg" width="220" alt="Brass Orrery"> | **Brass Orrery**<br>`orrery` | Four inner planets orbit a brass sun at real Keplerian speeds driven by meshed clockwork gears. |
| <img src="docs/plates/double-pendulum.jpg" width="220" alt="Double Pendulum"> | **Double Pendulum**<br>`doublePendulum` | Two identical double pendulums released 0.001° apart trace twin paths before chaos tears them loose. |
| <img src="docs/plates/ripple-tank.jpg" width="220" alt="Double-Slit Ripple Tank"> | **Double-Slit Ripple Tank**<br>`rippleTank` | Two coherent circular wave trains emerge through brass slits and weave nodal rays across backlit water. |
| <img src="docs/plates/tide-predictor.jpg" width="220" alt="Kelvin Tide Predictor"> | **Kelvin Tide Predictor**<br>`tidePredictor` | Five harmonic pulley cranks sum real astronomical tide constituents along a single cord to trace ocean height. |
| <img src="docs/plates/gear-train.jpg" width="220" alt="Involute Gear Train"> | **Involute Gear Train**<br>`gearTrain` | Three compound involute gear stages step a slow great wheel up by twenty-seven to one. |
| <img src="docs/plates/chladni-plate.jpg" width="220" alt="Chladni Plate"> | **Chladni Plate**<br>`chladniPlate` | Silica sand leaps off vibrating antinodes and settles into geometric nodal curves as frequency climbs. |
| <img src="docs/plates/galton-board.jpg" width="220" alt="Galton Board"> | **Galton Board**<br>`galtonBoard` | Steel beads bounce through ten brass pin rows and accumulate into a binomial bell curve. |
| <img src="docs/plates/seismograph.jpg" width="220" alt="Drum Seismograph"> | **Drum Seismograph**<br>`seismograph` | Fast compressional P-waves arrive ahead of larger shear S-waves on a rotating paper drum. |
| <img src="docs/plates/foucault-pendulum.jpg" width="220" alt="Foucault Pendulum"> | **Foucault Pendulum**<br>`foucaultPendulum` | A suspended brass bob swings in a fixed plane while Earth rotates beneath it, toppling pegs around the dial. |
| <img src="docs/plates/steam-governor.jpg" width="220" alt="Watt Centrifugal Governor"> | **Watt Centrifugal Governor**<br>`steamGovernor` | Spinning brass flyballs rise with angular speed and close a linked steam throttle valve. |
| <img src="docs/plates/prism.jpg" width="220" alt="Dispersive Flint Prism"> | **Dispersive Flint Prism**<br>`prism` | A collimated white beam enters a 60-degree flint glass prism and splits by Snell dispersion. |
| <img src="docs/plates/nerve-impulse.jpg" width="220" alt="Nerve Impulse"> | **Nerve Impulse**<br>`nerveImpulse` | Repeated Hodgkin-Huxley action potentials sweep along a giant axon as voltage-gated channels open. |
| <img src="docs/plates/moon-dial.jpg" width="220" alt="Lunar Phase Dial"> | **Lunar Phase Dial**<br>`moonDial` | An engraved astronomical dial tracks the Moon across its 29.53-day synodic cycle with a geometrically true terminator. |
| <img src="docs/plates/stirling-engine.jpg" width="220" alt="Stirling Engine & P-V Loop"> | **Stirling Engine & P-V Loop**<br>`stirlingEngine` | Two pistons ninety degrees out of phase cycle gas between hot and cold chambers to trace net work. |
| <img src="docs/plates/harmonograph.jpg" width="220" alt="Harmonograph"> | **Harmonograph**<br>`harmonograph` | Coupled damped pendulums guide an inked brass nib across linen paper into a decaying harmonic web. |
| <img src="docs/plates/hydrogen-lines.jpg" width="220" alt="Hydrogen Balmer Spectroscope"> | **Hydrogen Balmer Spectroscope**<br>`hydrogenLines` | Excited hydrogen gas emits four visible Balmer lines matching quantum drops to the second shell. |
| <img src="docs/plates/heartbeat.jpg" width="220" alt="Cardiac Cycle"> | **Cardiac Cycle**<br>`heartbeat` | Four cardiac chambers contract in sequence with a Gaussian P-QRS-T electrocardiogram on a persistence monitor. |
| <img src="docs/plates/doppler.jpg" width="220" alt="Acoustic Doppler Tank"> | **Acoustic Doppler Tank**<br>`doppler` | A moving brass transducer compresses wavefronts ahead while dual chart pens trace the shifted frequencies. |
| <img src="docs/plates/barometer.jpg" width="220" alt="Aneroid Barometer"> | **Aneroid Barometer**<br>`barometer` | An open-face vacuum bellows expands as air pressure falls along a 4,000-meter mountain ascent. |
| <img src="docs/plates/inverse-square.jpg" width="220" alt="Inverse-Square Optical Bench"> | **Inverse-Square Optical Bench**<br>`inverseSquare` | A sliding photometer and gridded screens on a brass optical rail reveal light spreading over four times the area at twice the distance. |
| <img src="docs/plates/slide-rule.jpg" width="220" alt="Mannheim Slide Rule"> | **Mannheim Slide Rule**<br>`slideRule` | Sliding logarithmic C and D scales add logarithms mechanically to multiply two numbers. |
| <img src="docs/plates/petri-growth.jpg" width="220" alt="Logistic Colony Growth"> | **Logistic Colony Growth**<br>`petriGrowth` | Microbial colonies expand logistically toward carrying capacity across translucent agar beneath borosilicate glass. |
| <img src="docs/plates/decay-grid.jpg" width="220" alt="Radioactive Decay"> | **Radioactive Decay**<br>`decayGrid` | Unstable nuclei decay independently at random moments while their total follows an exact half-life curve. |
| <img src="docs/plates/brownian-microscope.jpg" width="220" alt="Brownian Motion"> | **Brownian Motion**<br>`brownianMicroscope` | Suspended resin spheres execute deterministic random walks under an eyepiece while a camera-lucida sheet plots Perrin steps. |
<!-- /plates -->

## Change a plate

Every plate has typed `defaults` you can override.

```ts
pendulumWave.draw({ ctx, width: 1080, height: 1080, t }, { caption: false });
```

## In Remotion

```tsx
const frame = useCurrentFrame();
const { fps, width, height } = useVideoConfig();
const ref = useRef<HTMLCanvasElement>(null);

useLayoutEffect(() => {
  pendulumWave.draw({ ctx: ref.current!.getContext('2d')!, width, height, t: frame / fps });
}, [frame, fps, width, height]);

return <canvas ref={ref} width={width} height={height} />;
```

## Add an instrument

A plate is one file in `src/plates`. Copy one that is close to yours, draw one large object on one surface, and test the physics against a number you can look up.

## License

Apache-2.0
