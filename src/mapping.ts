// Turns the stir into sound settings. `live` is read by the Strudel patterns
// (through `ref`) and by the audio graph each frame.

import type { StirState } from './energy.ts';
import { TUNING as T } from './tuning.ts';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Glide between two values on a log scale (for frequencies and stretch). */
const logLerp = (a: number, b: number, t: number) => Math.exp(lerp(Math.log(a), Math.log(b), t));

export const live: Record<
  | 'stretch' | 'dry' | 'synthLpf' | 'arpChance' | 'chimeChance'
  | 'droneGain' | 'windFreq' | 'windGain' | 'windPan',
  number
> = {
  stretch: T.stretchSettled,
  dry: T.drySettled,
  synthLpf: T.synthDark,
  arpChance: T.arpSettled,
  chimeChance: 0,
  droneGain: T.droneLevel,
  windFreq: T.windLow,
  windGain: T.windFloor,
  windPan: 0,
};

export function updateMapping(s: StirState) {
  // Ease in, so a little stirring nudges the sound and a lot transforms it.
  const e = Math.pow(s.energy, 0.7);

  live.stretch = logLerp(T.stretchSettled, T.stretchStirred, e);
  live.dry = lerp(T.drySettled, T.dryStirred, e);
  live.synthLpf = logLerp(T.synthDark, T.synthBright, e);
  live.arpChance = lerp(T.arpSettled, T.arpStirred, e);

  // Zones: stirring low in the field wakes the drone, high up wakes the chimes.
  const low = Math.max(0, (s.y - 0.5) * 2); // 0 above the middle, 1 at the bottom
  const high = Math.max(0, (0.5 - s.y) * 2); // 0 below the middle, 1 at the top
  live.droneGain = T.droneLevel + T.droneBoost * low * s.energy;
  live.chimeChance = Math.min(1, s.chimeChance * (0.6 + 0.8 * high));

  live.windFreq = logLerp(T.windLow, T.windHigh, s.gust);
  live.windGain = lerp(T.windFloor, T.windGust, Math.pow(s.gust, 1.5));
  live.windPan = (s.x - 0.5) * 1.4;
}
