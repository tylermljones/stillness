// The conductor: decides when arpeggio notes play and which ones, then plays
// them through Strudel's synth (`superdough`). Off Strudel's grid, so the
// notes can follow the harmony engine and loosen in time: a breathing pulse
// while stirred, dissolving into free time (no beat at all) as it settles.

import { superdough } from '@strudel/web';
import type { Harmony } from './harmony.ts';
import { live } from './mapping.ts';
import { TUNING as T } from './tuning.ts';
import { rand } from './maths.ts';

const AHEAD = 0.1; // seconds: book each note a little ahead, for steady timing

function play(midi: number, when: number, velocity: number) {
  void superdough(
    {
      note: midi,
      s: 'triangle',
      attack: 0.01,
      decay: 0.5,
      sustain: 0,
      release: 0.6,
      cutoff: live.arpLpf,
      velocity,
      gain: T.arpLevel,
      pan: 0.3 + Math.random() * 0.4,
    },
    when,
    0.5,
  ).catch((err) => console.error(err));
}

/**
 * Starts the arpeggio. Call `tick()` often (every frame, or on the audio
 * heartbeat when the tab is hidden). `onNote` hears each note's audio time.
 */
export function createConductor(ctx: AudioContext, harmony: Harmony, onNote?: (when: number) => void) {
  let last = 72; // C5: where the melody line currently sits
  let next = ctx.currentTime + 1;
  const breathPeriod = T.arpBreathSeconds * (0.8 + Math.random() * 0.4);
  const breathStart = Math.random() * 6.283;

  /** Seconds until the next note: a pulse when stirred, free when settled, blended by looseness. */
  function gap(at: number) {
    const breath = 1 + T.arpBreath * Math.sin((at * 6.283) / breathPeriod + breathStart);
    const pulse = T.arpBeat * breath * (1 + (Math.random() * 2 - 1) * T.arpJitter);
    const free = rand(T.arpFreeMin, T.arpFreeMax);
    return pulse + (free - pulse) * live.looseness;
  }

  /** Mostly step to a nearby chord tone, sometimes a passing note that sits well with the chord. */
  function nextNote() {
    const pool = Math.random() < 0.75 ? harmony.chordNotes(T.arpLow, T.arpHigh) : harmony.melodyNotes(T.arpLow, T.arpHigh);
    const near = pool.filter((n) => n !== last && Math.abs(n - last) <= 7);
    const choices = near.length ? near : pool;
    last = choices[Math.floor(Math.random() * choices.length)];
    return last;
  }

  // Book any note due soon.
  function tick() {
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (next < now) next = now + AHEAD; // after a pause, don't rush to catch up
    while (next < now + AHEAD * 2) {
      const step = gap(next);
      if (Math.random() < live.arpChance) {
        const note = nextNote() + (Math.random() < T.arpLeapChance ? 12 : 0);
        const velocity = 0.6 + Math.random() * 0.4;
        play(note, next, velocity);
        // Now and then, the same note again halfway to the next one.
        if (Math.random() < T.arpDoubleChance) play(note, next + step / 2, velocity * 0.8);
        onNote?.(next);
      }
      next += step;
    }
  }

  return { tick };
}
