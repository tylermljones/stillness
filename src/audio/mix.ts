// The field's audio graph, and how the live settings drive it each frame.
//
//  Strudel ─┬─ dry ───────────────┐
//           └─ stretch ─ wet ─────┤
//  wind ──────────────────────────┼─ master ─ limiter ─ meter ─ speakers

import type { Engine } from './engine.ts';
import { createWind } from './wind.ts';
import { live } from '../mapping.ts';
import { TUNING as T } from '../tuning.ts';

export interface Mix {
  /** Listens to the final output, for the debug readout. */
  meter: AnalyserNode;
  /** Push the current `live` settings into the audio. Call every frame. */
  update(dt: number, now: number): void;
}

export function createMix({ ctx, strudelOut, stretch }: Engine): Mix {
  const dry = new GainNode(ctx, { gain: 0 });
  const wet = new GainNode(ctx, { gain: 0 });
  const master = new GainNode(ctx, { gain: 0 });
  // A safety net so stacked layers can't clip.
  const limiter = new DynamicsCompressorNode(ctx, {
    threshold: -6,
    knee: 6,
    ratio: 12,
    attack: 0.003,
    release: 0.25,
  });
  const meter = new AnalyserNode(ctx, { fftSize: 1024 });
  const wind = createWind(ctx);

  strudelOut.connect(dry).connect(master);
  strudelOut.connect(stretch).connect(wet).connect(master);
  wind.output.connect(master);
  master.connect(limiter).connect(meter).connect(ctx.destination);

  // Fade in gently rather than starting with a thump.
  master.gain.setTargetAtTime(T.masterLevel, ctx.currentTime, 1.2);
  stretch.port.postMessage({ windowSize: T.stretchSlice, layers: T.stretchLayers });

  let lastStretch = 0;
  let lastSent = 0;

  return {
    meter,
    update(dt, now) {
      // Equal-power blend, so the level doesn't dip in the middle.
      const t = ctx.currentTime;
      dry.gain.setTargetAtTime(Math.sin((live.dry * Math.PI) / 2), t, 0.4);
      wet.gain.setTargetAtTime(Math.cos((live.dry * Math.PI) / 2), t, 0.4);
      wind.set(live.windFreq, live.windGain, live.windPan, dt);

      // The stretch only needs an update when it has changed by a few percent.
      if (now - lastSent > 50 && Math.abs(Math.log(live.stretch / (lastStretch || 1))) > 0.02) {
        stretch.port.postMessage({ stretch: live.stretch });
        lastStretch = live.stretch;
        lastSent = now;
      }
    },
  };
}
