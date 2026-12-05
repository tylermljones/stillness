// Wind: pink noise through a moving band-pass filter. Plain Web Audio rather
// than Strudel on purpose: Strudel plays noise as separate notes with a fixed
// filter each, so it can't sweep smoothly the way wind does.

import { pinkNoise, LOOP_FADE } from './noise.ts';

export interface Wind {
  output: AudioNode;
  /** Glide towards these values. Call every frame. */
  set(freq: number, gain: number, pan: number, dt: number): void;
}

export function createWind(ctx: AudioContext): Wind {
  const buffer = pinkNoise(ctx, 6);
  // Loop short of the end: the faded tail is already blended into the start.
  const source = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopEnd: buffer.duration - LOOP_FADE });
  const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 400, Q: 0.9 });
  const soften = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3000 });
  const level = new GainNode(ctx, { gain: 0 });
  const panner = new StereoPannerNode(ctx);
  source.connect(band).connect(soften).connect(level).connect(panner);
  source.start();

  // A slow random wander so the wind never sits perfectly still.
  let wander = 0;
  let wanderVel = 0;

  return {
    output: panner,
    set(freq, gain, pan, dt) {
      wanderVel += (Math.random() - 0.5) * dt * 0.8 - wanderVel * dt * 0.5;
      wander = Math.max(-1, Math.min(1, wander + wanderVel * dt));
      const t = ctx.currentTime;
      band.frequency.setTargetAtTime(freq * Math.pow(2, 0.5 * wander), t, 0.08);
      band.Q.setTargetAtTime(0.7 + 0.6 * (1 + wander) * 0.5, t, 0.2);
      level.gain.setTargetAtTime(gain * (0.8 + 0.2 * wander), t, 0.08);
      panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.3);
    },
  };
}
