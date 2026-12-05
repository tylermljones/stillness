// Turns the stir into sound settings. `live` is read by the instruments
// (through `ref`) and by the audio graph each frame.
//
// Energy (how stirred up it is) sets the stretch, the plain/stretched blend,
// wind gusts and how busy the arpeggio is. Position in the field sets the rest,
// each setting from its own hidden, bumpy terrain that slowly shifts, so no
// single movement obviously maps to one change. Everything also wanders a little.

import type { StirState } from './energy.ts';
import { TUNING as T } from './tuning.ts';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Glide between two values on a log scale (for frequencies and stretch). */
const logLerp = (a: number, b: number, t: number) => Math.exp(lerp(Math.log(a), Math.log(b), t));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

type AxisName = keyof typeof T.axes;

const TAU = Math.PI * 2;
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const degToRad = (deg: number) => (deg * Math.PI) / 180;

/** One ripple across the field: a direction, how many ripples per field width, where it starts, how fast it creeps. */
interface Wave {
  angle: number;
  cycles: number;
  phase: number;
  creep: number;
}

// This visit's terrain for each setting: a faint slanted tendency (its base
// angle, nudged at random) plus a few ripples in random directions.
const terrains = Object.fromEntries(
  Object.entries(T.axes).map(([k, deg]) => [
    k,
    {
      tendency: degToRad(deg + rand(-1, 1) * T.axisJitter),
      waves: Array.from(
        { length: T.landscapeWaves },
        (): Wave => ({
          angle: rand(0, TAU),
          cycles: rand(T.landscapeDetailMin, T.landscapeDetailMax),
          phase: rand(0, TAU),
          creep: (Math.random() < 0.5 ? -1 : 1) * rand(0.7, 1.3),
        }),
      ),
    },
  ]),
) as Record<AxisName, { tendency: number; waves: Wave[] }>;

/** How far along a direction a position is, centred on the middle. Screen y runs down, hence the minus. */
const towards = (s: StirState, angle: number) => (s.x - 0.5) * Math.cos(angle) - (s.y - 0.5) * Math.sin(angle);

/** This setting's terrain height under the stir position, 0 to 1. */
function landscape(s: StirState, axis: AxisName, t: number) {
  const { tendency, waves } = terrains[axis];
  let h = 0.5 + T.landscapeTendency * towards(s, tendency);
  for (const w of waves) {
    const shift = (w.creep * t) / T.landscapeShiftSeconds;
    h += T.landscapeDepth * Math.sin(TAU * (w.cycles * towards(s, w.angle) + shift) + w.phase);
  }
  return clamp01(h);
}

// Slow wander: two slow waves with random starting points and periods that
// never line up, so it doesn't repeat. Returns -depth to +depth.
type DriftName = keyof typeof T.drift;
const wanderers = Object.fromEntries(
  (Object.keys(T.drift) as DriftName[]).map((k) => [
    k,
    { a: Math.random() * 6.283, b: Math.random() * 6.283, period: T.drift[k].seconds * (0.8 + Math.random() * 0.4) },
  ]),
) as Record<DriftName, { a: number; b: number; period: number }>;
function drift(name: DriftName) {
  const w = wanderers[name];
  const t = performance.now() / 1000;
  const wave = (Math.sin((t * 6.283) / w.period + w.a) + Math.sin((t * 6.283) / (w.period * 1.618) + w.b)) / 2;
  return wave * T.drift[name].depth;
}

export const live = {
  stretch: T.stretchSettled as number,
  dry: T.drySettled as number,
  chordLpf: T.chordDark as number,
  arpLpf: T.arpDark as number,
  arpChance: T.arpSettled as number,
  droneGain: T.droneQuiet as number,
  windFreq: T.windLow as number,
  windGain: T.windQuiet as number,
  windPan: 0,
  /** Stereo spread of the stretched layers, 0 to 1 (grows with the stretch). */
  width: T.stereoWidth as number,
  rainRate: T.rainSettled as number,
  choirLevel: 0,
  delaySend: T.delaySettled as number,
  reverbSend: T.reverbSettled as number,
  /** 0 = stirred (a pulse), 1 = settled (free time, no beat). */
  looseness: 0,
  /** Where the stir sits on each hidden axis (for the debug readout). */
  axes: Object.fromEntries(Object.keys(T.axes).map((k) => [k, 0])) as Record<AxisName, number>,
};

export function updateMapping(s: StirState) {
  // Energy straight through, so the settle's S-curve carries through evenly.
  const e = s.energy;
  const t = performance.now() / 1000;
  for (const k of Object.keys(live.axes) as AxisName[]) live.axes[k] = landscape(s, k, t);
  const ax = live.axes;

  live.looseness = 1 - e;
  live.rainRate =
    lerp(T.rainSettled, T.rainStirred, e) * lerp(T.rainAxisLow, T.rainAxisHigh, ax.rainDensity) * (1 + drift('rain'));
  live.choirLevel =
    lerp(T.choirStirred, T.choirSettled, 1 - e) * lerp(T.choirAxisLow, T.choirAxisHigh, ax.choirLevel) * (1 + drift('choir'));

  live.delaySend = lerp(T.delaySettled, T.delayStirred, e);
  live.reverbSend = lerp(T.reverbSettled, T.reverbStirred, e) * (1 + drift('reverb'));
  live.stretch = logLerp(T.stretchSettled, T.stretchStirred, e) * (1 + drift('stretch'));
  // Stereo opens out as the stretch deepens (measured on the same log scale).
  const depth = Math.log(live.stretch / T.stretchStirred) / Math.log(T.stretchSettled / T.stretchStirred);
  live.width = T.stereoWidth * clamp01(depth);
  live.dry = clamp01(lerp(T.drySettled, T.dryStirred, e) + drift('dry'));

  // Chords: position sets the filter, a hard stir opens it a touch. Capped at 4 kHz.
  const chord = logLerp(T.chordDark, T.chordBright, Math.pow(ax.chordFilter, T.chordDarkBias));
  live.chordLpf = Math.min(T.chordBright, chord * (1 + T.chordStirLift * e) * (1 + drift('chordFilter')));

  live.arpLpf = logLerp(T.arpDark, T.arpBright, e);
  live.arpChance = clamp01(
    lerp(T.arpSettled, T.arpStirred, e) * lerp(T.arpAxisLow, T.arpAxisHigh, ax.arpDensity) * (1 + drift('arp')),
  );

  live.droneGain = lerp(T.droneQuiet, T.droneFull, ax.droneLevel) * (1 + drift('drone'));

  const windDrift = 1 + drift('wind');
  live.windGain = (lerp(T.windQuiet, T.windLoud, ax.windLevel) + T.windGust * Math.pow(s.gust, 1.5)) * windDrift;
  live.windFreq = logLerp(T.windLow, T.windHigh, ax.windTone) * (1 + T.windGustTone * s.gust) * (1 + drift('windTone'));
  live.windPan =
    (s.x - 0.5) * T.windPanFollow + (ax.windPan - 0.5) * T.windPanLandscape + drift('windPan');
}
