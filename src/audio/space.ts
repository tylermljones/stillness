// Space: a very subtle delay, then a big soft reverb, after the stretch.
//
//  input ─┬───────────────────────────────────── output
//         ├─ delay send ─ echoes (L and R) ─┬─── output
//         │                                 └─┐
//         └─ reverb send ─────────────────────┴─ reverb ─ output
//  wind, rain ───────────── (small send) ─────── reverb
//
// The reverb is a ConvolverNode: it plays every sound through a recipe for a
// room (an "impulse response"). Ours is made in code, nothing recorded: a few
// seconds of noise that fades away and gets darker as it goes, like a large
// soft room rather than a metal tank.

import { TUNING as T } from '../tuning.ts';

export interface Space {
  /** The music after the stretch (plain and stretched). */
  input: AudioNode;
  /** Wind and rain, for a small fixed send into the reverb. */
  noiseInput: AudioNode;
  output: AudioNode;
  /** Send levels from the live settings. Call every frame. */
  update(delaySend: number, reverbSend: number): void;
}

export function createSpace(ctx: AudioContext): Space {
  const input = new GainNode(ctx);
  const output = new GainNode(ctx);
  input.connect(output);

  // --- Delay: one echo line on each side, slightly different lengths. ---
  const delaySend = new GainNode(ctx, { gain: 0 });
  const echoes = new GainNode(ctx, { gain: T.delayLevel });
  input.connect(delaySend);
  const lines = [
    { seconds: T.delayLeft, pan: -0.7 },
    { seconds: T.delayRight, pan: 0.7 },
  ].map(({ seconds, pan }) => {
    const delay = new DelayNode(ctx, { maxDelayTime: 2, delayTime: seconds });
    // Each repeat goes back round through a darkening filter, so it fades and dulls.
    const tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: T.delayTone, Q: 0.5 });
    const feedback = new GainNode(ctx, { gain: T.delayFeedback });
    const panner = new StereoPannerNode(ctx, { pan });
    delaySend.connect(delay).connect(tone).connect(feedback).connect(delay);
    tone.connect(panner).connect(echoes);
    return { delay, seconds, phase: Math.random() * 6.283, rate: 0.05 + Math.random() * 0.05 };
  });
  echoes.connect(output);

  // --- Reverb ---
  const reverb = new ConvolverNode(ctx, { buffer: impulse(ctx, T.reverbSeconds) });
  const reverbSend = new GainNode(ctx, { gain: 0 });
  const noiseSend = new GainNode(ctx, { gain: T.reverbWindSend });
  const reverbReturn = new GainNode(ctx, { gain: T.reverbLevel });
  input.connect(reverbSend).connect(reverb);
  echoes.connect(reverb);
  noiseSend.connect(reverb);
  reverb.connect(reverbReturn).connect(output);

  return {
    input,
    noiseInput: noiseSend,
    output,
    update(delayLevel, reverbLevel) {
      const t = ctx.currentTime;
      delaySend.gain.setTargetAtTime(delayLevel, t, 0.5);
      reverbSend.gain.setTargetAtTime(reverbLevel, t, 0.5);
      // A slow wobble in each echo's length: a gentle tape feel.
      for (const l of lines) {
        const wobble = T.delayWobble * Math.sin(t * l.rate * 6.283 + l.phase);
        l.delay.delayTime.setTargetAtTime(l.seconds + wobble, t, 0.5);
      }
    },
  };
}

/** A made-up room: stereo noise that fades out and darkens over `seconds`. */
function impulse(ctx: BaseAudioContext, seconds: number) {
  const rate = ctx.sampleRate;
  const length = Math.floor(seconds * rate);
  const preDelay = Math.floor(0.02 * rate);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let smooth = 0;
    for (let i = preDelay; i < length; i++) {
      const progress = (i - preDelay) / (length - preDelay);
      // Low-pass that closes as the tail goes on: bright at first, dark at the end.
      const brightness = 0.6 * Math.pow(1 - progress, 2) + 0.03;
      smooth += brightness * (Math.random() * 2 - 1 - smooth);
      const fadeIn = Math.min(1, (i - preDelay) / (0.01 * rate));
      // Fades to about -60 dB by the end.
      data[i] = smooth * Math.exp(-6.9 * progress) * fadeIn;
    }
  }
  return buffer;
}
