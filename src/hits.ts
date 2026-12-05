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

/** Starts the hits. `onHit` is told each time one plays (handy for tests). */
export function startHits(ctx: AudioContext, harmony: Harmony, onHit?: () => void) {
  let timer = 0;

  const schedule = () => {
    // Mostly 4 to 6 s apart, now and then a little longer, so it never ticks like a clock.
    let gap = T.hitGapMin + Math.random() * (T.hitGapMax - T.hitGapMin);
    if (Math.random() < 0.15) gap += Math.random() * 1.5;
    timer = window.setTimeout(fire, gap * 1000);
  };

  const fire = () => {
    if (ctx.state === 'running') {
      const when = ctx.currentTime + 0.1; // a little ahead, for steady timing
      const level = T.hitLevel * (0.7 + Math.random() * 0.3);
      // Notes from whatever key the harmony engine is in right now.
      const notes = harmony.keyNotes(T.hitLow, T.hitHigh);
      glass(pick(notes), when, level);
      // Now and then, a second note a moment later: a soft dyad.
      if (Math.random() < 0.15) glass(pick(notes), when + 0.05 + Math.random() * 0.15, level * 0.7);
      onHit?.();
    }
    schedule();
  };

  // Pause while the tab is hidden, so hits don't bunch up on return.
  document.addEventListener('visibilitychange', () => {
    window.clearTimeout(timer);
    if (!document.hidden) schedule();
  });

  schedule();
}
