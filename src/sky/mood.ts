// Turns the sky state into the scene's mood: blends the two moods either side
// of the real sun height (dawn and dusk sets, mixed by time of day), then eases
// towards it so nothing ever jumps. Knows nothing about shaders: just numbers.

import { TUNING } from '../tuning.ts';
import type { SkyState } from './sky.ts';

type Key = Exclude<keyof (typeof TUNING.sky.dusk)[number], 'alt'>;
type Anchor = { alt: number } & Record<Key, number | readonly number[]>;
export type Mood = { [K in Key]: (typeof TUNING.sky.dusk)[number][K] extends readonly number[] ? number[] : number };
const DUSK = TUNING.sky.dusk as readonly Anchor[];
const DAWN = TUNING.sky.dawn as readonly Anchor[];

const KEYS = Object.keys(TUNING.sky.dusk[0]).filter((k) => k !== 'alt') as Key[];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = <T extends number | readonly number[]>(a: T, b: T, t: number): number | number[] =>
  typeof a === 'number' ? lerp(a, b as number, t) : (a as readonly number[]).map((v, i) => lerp(v, (b as readonly number[])[i], t));

/** Which two moods the sun height falls between, and how far across. */
export function between(anchors: readonly Anchor[], alt: number) {
  if (alt <= anchors[0].alt) return { lo: 0, hi: 0, t: 0 };
  for (let i = 0; i < anchors.length - 1; i++)
    if (alt <= anchors[i + 1].alt) return { lo: i, hi: i + 1, t: (alt - anchors[i].alt) / (anchors[i + 1].alt - anchors[i].alt) };
  const last = anchors.length - 1;
  return { lo: last, hi: last, t: 0 };
}

function target(sky: SkyState): Mood {
  const out = {} as Record<Key, number | number[]>;
  const pick = (set: readonly Anchor[]) => {
    const { lo, hi, t } = between(set, sky.sunAlt);
    return (k: Key) => mix(set[lo][k] as never, set[hi][k] as never, t);
  };
  const dusk = pick(DUSK);
  const dawn = pick(DAWN);
  for (const k of KEYS) out[k] = mix(dawn(k) as never, dusk(k) as never, sky.evening);
  return out as unknown as Mood;
}

export function createMood(first: SkyState) {
  // A deep copy, so easing never edits the tuning values.
  const mood = JSON.parse(JSON.stringify(target(first))) as Mood;
  function update(sky: SkyState, dt: number) {
    const goal = target(sky);
    const f = 1 - Math.exp(-dt / TUNING.sky.ease);
    for (const k of KEYS) {
      const g = goal[k];
      if (typeof g === 'number') (mood[k] as number) = lerp(mood[k] as number, g, f);
      else (mood[k] as number[]).forEach((v, i, arr) => (arr[i] = lerp(v, g[i], f)));
    }
    return mood;
  }
  /** For the debug readout: e.g. "dusk -6 > 3 (40%)". */
  function describe(sky: SkyState) {
    const set = sky.evening >= 0.5 ? DUSK : DAWN;
    const { lo, hi, t } = between(set, sky.sunAlt);
    return `${sky.evening >= 0.5 ? 'dusk' : 'dawn'} ${set[lo].alt}° > ${set[hi].alt}° (${Math.round(t * 100)}%), evening ${sky.evening.toFixed(2)}`;
  }
  return { mood, update, describe };
}
