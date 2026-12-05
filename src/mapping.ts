// Turns the stir into sound settings. `live` is read by the Strudel patterns
// (through `ref`) and by the audio graph each frame.
//
// Energy (how stirred up it is) sets the stretch, the plain/stretched blend,
// wind gusts and how busy the arpeggio is. Position in the field sets the rest,
// each setting along its own slanted, slightly random direction, so no single
// movement obviously maps to one change. Everything also wanders a little.

import type { StirState } from './energy.ts';
import { TUNING as T } from './tuning.ts';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Glide between two values on a log scale (for frequencies and stretch). */
const logLerp = (a: number, b: number, t: number) => Math.exp(lerp(Math.log(a), Math.log(b), t));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

type AxisName = keyof typeof T.axes;

// This visit's directions: the base angles, each nudged at random.
const angles = Object.fromEntries(
  Object.entries(T.axes).map(([k, deg]) => [k, ((deg + (Math.random() * 2 - 1) * T.axisJitter) * Math.PI) / 180]),
) as Record<AxisName, number>;

/** How far along an axis the stir position is, 0 to 1. Screen y runs down, hence the minus. */
function along(s: StirState, axis: AxisName) {
  const a = angles[axis];
  return clamp01(0.5 + (s.x - 0.5) * Math.cos(a) - (s.y - 0.5) * Math.sin(a));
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
  /** Where the stir sits on each hidden axis (for the debug readout). */
  axes: Object.fromEntries(Object.keys(T.axes).map((k) => [k, 0])) as Record<AxisName, number>,
};

export function updateMapping(s: StirState) {
  // Energy straight through, so the settle's S-curve carries through evenly.
  const e = s.energy;
  for (const k of Object.keys(live.axes) as AxisName[]) live.axes[k] = along(s, k);
  const ax = live.axes;

  live.stretch = logLerp(T.stretchSettled, T.stretchStirred, e) * (1 + drift('stretch'));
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
  live.windPan = (s.x - 0.5) * T.windPanFollow + drift('windPan');
}
