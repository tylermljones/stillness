// Sporadic glassy hits: one soft glass-like note at a random moment every few
// seconds. They go out through Strudel, so they pass through the stretch too,
// where they smear into shimmer once the piece settles.

import { superdough } from '@strudel/web';
import { TUNING as T } from './tuning.ts';

// C phrygian, high up: C5 to Eb6.
const NOTES = ['c5', 'db5', 'eb5', 'f5', 'g5', 'ab5', 'bb5', 'c6', 'db6', 'eb6'];
const pick = <V>(list: V[]) => list[Math.floor(Math.random() * list.length)];

function glass(noteName: string, when: number, level: number) {
  const decay = 2 + Math.random() * 1.2;
  void superdough(
    {
      note: noteName,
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
export function startHits(ctx: AudioContext, onHit?: () => void) {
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
      const first = pick(NOTES);
      glass(first, when, level);
      // Now and then, a second note a moment later: a soft dyad.
      if (Math.random() < 0.15) glass(pick(NOTES), when + 0.05 + Math.random() * 0.15, level * 0.7);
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
