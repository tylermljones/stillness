// Noise made in code, shared by the wind and the rain. Nothing recorded.

/** Seconds at each end of a noise buffer that are blended together, so it loops without a click. */
export const LOOP_FADE = 0.05;

/** Pink noise (softer than white, more like air). Paul Kellet's filter. */
export function pinkNoise(ctx: BaseAudioContext, seconds: number) {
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
  blendEnds(d, ctx.sampleRate);
  return buf;
}

/** White noise (every frequency equally): bright, good for tiny clicks like droplets. */
export function whiteNoise(ctx: BaseAudioContext, seconds: number) {
  const buf = ctx.createBuffer(1, Math.round(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** Fade the loop's ends into each other so there's no click each time round. */
function blendEnds(d: Float32Array, sampleRate: number) {
  const fade = Math.round(LOOP_FADE * sampleRate);
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    d[i] = d[i] * g + d[d.length - fade + i] * (1 - g);
  }
}
