// Sporadic glassy hits: one soft glass-like note at a random moment every few
// seconds, in the current key. They go out through Strudel, so they pass through the stretch too,
// where they smear into shimmer once the piece settles.

import { superdough } from '@strudel/web';
import type { Harmony } from './harmony.ts';
import { TUNING as T } from './tuning.ts';

const pick = <V>(list: V[]) => list[Math.floor(Math.random() * list.length)];

function glass(midi: number, when: number, level: number) {
  const decay = 2 + Math.random() * 1.2;
  void superdough(
    {
      note: midi,
      s: 'sine',
      fm: 1.5,
      fmh: 3.01, // close to a whole number: a clear glass ring rather than a clangy bell
      attack: 0.003,
      decay,
      sustain: 0,
      release: 1,
      gain: level,
      pan: 0.2 + Math.random() * 0.6,
    },
    when,
    decay,
  ).catch((err) => console.error(err));
}

/**
 * Starts the hits. Call `tick()` often (every frame, or on the audio heartbeat
 * when the tab is hidden). Timing runs on the audio clock, so it holds steady
 * in a background tab. `onHit` is told each time one plays (handy for tests).
 */
export function createHits(ctx: AudioContext, harmony: Harmony, onHit?: () => void) {
  const AHEAD = 0.1; // seconds: book each hit a little ahead, for steady timing

  // Mostly 4 to 6 s apart, now and then a little longer, so it never ticks like a clock.
  const gap = () => {
    let g = T.hitGapMin + Math.random() * (T.hitGapMax - T.hitGapMin);
    if (Math.random() < 0.15) g += Math.random() * 1.5;
    return g;
  };
  let nextAt = ctx.currentTime + gap();

  function tick() {
    const now = ctx.currentTime;
    if (ctx.state !== 'running' || now < nextAt - AHEAD) return;
    if (nextAt < now) nextAt = now + AHEAD; // after a pause, don't fire a backlog
    const level = T.hitLevel * (0.7 + Math.random() * 0.3);
    // Notes that sit well with whatever chord is playing right now.
    const notes = harmony.melodyNotes(T.hitLow, T.hitHigh);
    const first = pick(notes);
    glass(first, nextAt, level);
    // Now and then, a second note a moment later: a soft dyad (never a semitone or whole tone away).
    const partners = notes.filter((n) => Math.abs(n - first) > 2);
    if (partners.length && Math.random() < 0.15) glass(pick(partners), nextAt + 0.05 + Math.random() * 0.15, level * 0.7);
    onHit?.();
    nextAt += gap();
  }

  return { tick };
}
