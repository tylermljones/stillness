// Rain: tiny droplets, each a very short burst of noise through a band-pass
// filter at its own pitch, level and place left to right. They arrive at
// random (like real rain), more of them while stirring, the odd drip when
// settled. Beside the stretch, not through it: stretched noise turns to mush.

import { TUNING as T } from '../tuning.ts';
import { whiteNoise } from './noise.ts';

const AHEAD = 0.2; // seconds: book droplets a little ahead, for exact timing

export interface Rain {
  output: AudioNode;
  /** Droplets per second, from the live settings. Call every frame (or on the heartbeat). */
  update(rate: number): void;
}

export function createRain(ctx: AudioContext): Rain {
  const output = new GainNode(ctx, { gain: T.rainLevel });
  const noise = whiteNoise(ctx, 1);
  let nextAt = ctx.currentTime + 1;
  let lastRate = 1;
  const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

  function drop(when: number) {
    // Mostly small, high ticks; now and then a fuller, lower plop.
    const plop = Math.random() < T.rainPlopChance;
    const length = plop ? between(0.06, 0.12) : between(0.015, 0.05);
    const src = new AudioBufferSourceNode(ctx, { buffer: noise });
    const band = new BiquadFilterNode(ctx, {
      type: 'bandpass',
      frequency: plop ? between(700, 1600) : between(T.rainLow, T.rainHigh),
      Q: plop ? between(4, 9) : between(1.5, 5),
    });
    const env = new GainNode(ctx, { gain: 0 });
    const pan = new StereoPannerNode(ctx, { pan: between(-0.85, 0.85) });
    src.connect(band).connect(env).connect(pan).connect(output);
    const peak = between(0.3, 1) * (plop ? 1.6 : 1);
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, when + length);
    src.start(when, Math.random() * (noise.duration - 0.2));
    src.stop(when + length + 0.02);
    src.onended = () => pan.disconnect();
  }

  return {
    output,
    update(rate) {
      if (ctx.state !== 'running' || rate <= 0) return;
      const now = ctx.currentTime;
      if (nextAt < now) nextAt = now + Math.random() / rate; // after a pause, no backlog
      // If the rate changed, stretch or squeeze the wait for the next drop to
      // match, so a downpour starts straight away rather than after a long gap.
      else if (rate !== lastRate) nextAt = now + ((nextAt - now) * lastRate) / rate;
      lastRate = rate;
      while (nextAt < now + AHEAD) {
        drop(nextAt);
        // Random gaps that average 1/rate: how real, independent drops arrive.
        nextAt += -Math.log(1 - Math.random()) / rate;
      }
    },
  };
}
