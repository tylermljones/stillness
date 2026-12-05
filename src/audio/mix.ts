// The field's audio graph, and how the live settings drive it each frame.
//
//  Strudel (arpeggio, hits) ─┐
//  pad (chords, drone) ──────┤
//  choir ────────────────────┴─ music ─┬─ dry ───────────┐
//                                      └─ stretch ─ wet ─┴─ space ─┐
//  wind, rain ───────────────────────── (and a little into space) ─┴─ master ─ limiter ─ meter ─ speakers
//
// The stretch comes out in stereo; its spread grows as it stretches further.
//
// Space (delay then reverb, see space.ts) comes after the stretch, so the
// echoes and the room aren't smeared by it.

import type { Engine } from './engine.ts';
import type { Harmony } from '../harmony.ts';
import { createChoir, type Choir } from './choir.ts';
import { createPad, type Pad } from './pad.ts';
import { createRain } from './rain.ts';
import { createSpace } from './space.ts';
import { createWind } from './wind.ts';
import { live } from '../mapping.ts';
import { TUNING as T } from '../tuning.ts';

export interface Mix {
  /** Listens to the final output, for the debug readout. */
  meter: AnalyserNode;
  pad: Pad;
  choir: Choir;
  /** Push the current `live` settings into the audio. Call every frame. */
  update(dt: number, now: number): void;
}

export function createMix({ ctx, strudelOut, stretch }: Engine, harmony: Harmony): Mix {
  const music = new GainNode(ctx);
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
  const pad = createPad(ctx, harmony);
  const space = createSpace(ctx);
  const choir = createChoir(ctx, harmony);
  const rain = createRain(ctx);
  harmony.onChord((c) => {
    pad.change(c);
    choir.change(c);
  });

  strudelOut.connect(music);
  pad.output.connect(music);
  choir.output.connect(music);
  music.connect(dry).connect(space.input);
  music.connect(stretch).connect(wet).connect(space.input);
  space.output.connect(master);
  wind.output.connect(master);
  wind.output.connect(space.noiseInput);
  rain.output.connect(master);
  rain.output.connect(space.noiseInput);
  master.connect(limiter).connect(meter).connect(ctx.destination);

  // Fade in gently rather than starting with a thump.
  master.gain.setTargetAtTime(T.masterLevel, ctx.currentTime, 1.2);
  stretch.port.postMessage({ windowSize: T.stretchSlice, layers: T.stretchLayers });

  let lastStretch = 0;
  let lastSent = 0;

  return {
    meter,
    pad,
    choir,
    update(dt, now) {
      pad.update(live.chordLpf, live.droneGain);
      choir.update(live.choirLevel);
      rain.update(live.rainRate);
      // Equal-power blend, so the level doesn't dip in the middle.
      const t = ctx.currentTime;
      dry.gain.setTargetAtTime(Math.sin((live.dry * Math.PI) / 2), t, 0.4);
      wet.gain.setTargetAtTime(Math.cos((live.dry * Math.PI) / 2), t, 0.4);
      wind.set(live.windFreq, live.windGain, live.windPan, dt);
      space.update(live.delaySend, live.reverbSend);

      // The stretch only needs an update when it has changed by a few percent.
      if (now - lastSent > 50 && Math.abs(Math.log(live.stretch / (lastStretch || 1))) > 0.02) {
        stretch.port.postMessage({ stretch: live.stretch, width: live.width });
        lastStretch = live.stretch;
        lastSent = now;
      }
    },
  };
}
