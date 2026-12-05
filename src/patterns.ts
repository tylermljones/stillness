// The Strudel layers, in C phrygian (C, Db, Eb, F, G, Ab, Bb). The Db a half
// step above C is what gives phrygian its dark colour. Synths only: no samples.
// `ref(() => value)` reads a live value each time Strudel schedules notes, so
// stirring changes the music without restarting it. `rand` and `perlin` add
// small per-note surprises.

import { note, stack, ref, rand, perlin } from '@strudel/web';
import { live } from './mapping.ts';
import { TUNING as T } from './tuning.ts';

export function piece() {
  return stack(
    // Chords: Cm7, Dbmaj7, Cm7, Bbm7. Sawtooth, filtered by position (max 4 kHz).
    note('<[c3,g3,bb3,eb4] [db3,f3,ab3,c4] [c3,g3,bb3,eb4] [bb2,f3,ab3,db4]>')
      .s('sawtooth')
      .lpf(ref(() => live.chordLpf))
      .attack(0.6)
      .release(1.8)
      .velocity(rand.range(0.85, 1))
      .pan(perlin.range(0.35, 0.65).slow(8))
      .gain(0.2),

    // Arpeggio: slow, uneven touch, the odd octave leap or doubled note.
    note('c5 db5 eb5 g5 ab5 g5 eb5 db5')
      .slow(T.arpSlow)
      .s('triangle')
      .decay(0.5)
      .sustain(0)
      .release(0.6)
      .lpf(ref(() => live.arpLpf))
      .sometimesBy(0.12, (x) => x.transpose(12))
      .rarely((x) => x.ply(2))
      .degradeBy(ref(() => 1 - live.arpChance))
      .velocity(rand.range(0.6, 1))
      .pan(perlin.range(0.3, 0.7).slow(5))
      .gain(0.24),

    // Drone: a pedal low C that never moves, gently breathing.
    note('c2')
      .slow(4) // one long note every 8 seconds, so it doesn't pulse
      .s('sine')
      .attack(1.5)
      .release(3)
      .velocity(perlin.range(0.8, 1).slow(6))
      .gain(ref(() => live.droneGain)),
  );
}
