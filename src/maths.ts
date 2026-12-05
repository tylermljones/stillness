// Small maths helpers used across the piece.

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Glide between two values on a log scale (for frequencies and stretch). */
export const logLerp = (a: number, b: number, t: number) => Math.exp(lerp(Math.log(a), Math.log(b), t));
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** 0 below a, 1 above b, an S-curve between (b may be less than a, to reverse it). */
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** A random number between lo and hi. */
export const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
/** A random item from a list. */
export const pick = <V>(list: readonly V[]) => list[Math.floor(Math.random() * list.length)];
