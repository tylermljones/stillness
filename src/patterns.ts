// The Strudel layers. Synths only: no samples, nothing recorded.
// `ref(() => value)` reads a live value each time Strudel schedules notes, so
// stirring changes the music without restarting it.

import { note, stack, ref } from '@strudel/web';
import { live } from './mapping.ts';

export function piece() {
  return stack(
    // Chord bed: slow, warm. Brightens as you stir.
    note('<[c3,g3,bb3,d4] [ab2,eb3,g3,c4] [f2,c3,eb3,g3] [g2,d3,f3,bb3]>')
      .s('sawtooth')
      .lpf(ref(() => live.synthLpf))
      .attack(0.3)
      .release(1.2)
      .gain(0.2),

    // Arpeggio: thins out to the odd note when settled.
    note('c5 eb5 g5 bb5 d6 bb5 g5 eb5')
      .s('triangle')
      .decay(0.18)
      .sustain(0)
      .lpf(ref(() => live.synthLpf * 1.5))
      .degradeBy(ref(() => 1 - live.arpChance))
      .gain(0.26),

    // Chimes: glassy FM bells from the minor pentatonic, which sits over
    // every chord above. Silent until a gust sets them off.
    note('c6 g6 eb6 bb6 f6 c7 g5 d6 bb5 eb7 f6 g6 c6 bb6 d7 eb6')
      .fast(2)
      .s('sine')
      .fm(3)
      .fmh(2.76) // a ratio that isn't a whole number gives the bell-like edge
      .attack(0.002)
      .decay(2.2)
      .sustain(0)
      .release(2)
      .pan(ref(() => 0.2 + Math.random() * 0.6))
      .degradeBy(ref(() => 1 - live.chimeChance))
      .gain(0.13),

    // Drone: the floor. Always there, follows the chord root.
    note('<c2 ab1 f1 g1>')
      .s('sine')
      .attack(1.5)
      .release(3)
      .gain(ref(() => live.droneGain)),
  );
}
