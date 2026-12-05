// Wind: pink noise through a moving band-pass filter. Plain Web Audio rather
// than Strudel on purpose: Strudel plays noise as separate notes with a fixed
// filter each, so it can't sweep smoothly the way wind does.

const LOOP_FADE = 0.05; // seconds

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

/** Pink noise (softer than white, more like air), made in code. Paul Kellet's filter. */
function pinkNoise(ctx: AudioContext, seconds: number) {
  const buf = ctx.createBuffer(1, Math.round(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  // Fade the loop's ends into each other so there's no click each time round.
  const fade = Math.round(LOOP_FADE * ctx.sampleRate);
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    d[i] = d[i] * g + d[d.length - fade + i] * (1 - g);
  }
  return buf;
}
