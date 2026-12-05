// @strudel/web ships without TypeScript types. These cover only what we use.
declare module '@strudel/web' {
  type Value = number | string | Pattern;
  export interface Pattern {
    s(v: string): Pattern;
    lpf(v: Value): Pattern;
    attack(v: Value): Pattern;
    decay(v: Value): Pattern;
    sustain(v: Value): Pattern;
    release(v: Value): Pattern;
    gain(v: Value): Pattern;
    pan(v: Value): Pattern;
    degradeBy(v: Value): Pattern;
    fast(v: Value): Pattern;
    velocity(v: Value): Pattern;
    range(min: number, max: number): Pattern;
    transpose(v: Value): Pattern;
    ply(v: Value): Pattern;
    sometimesBy(chance: Value, f: (p: Pattern) => Pattern): Pattern;
    rarely(f: (p: Pattern) => Pattern): Pattern;
    slow(v: Value): Pattern;
    play(): Pattern;
  }
  export function initStrudel(options?: Record<string, unknown>): Promise<unknown>;
  export function initAudio(options?: Record<string, unknown>): Promise<void>;
  export function note(v: string): Pattern;
  export function stack(...patterns: Pattern[]): Pattern;
  /** A pattern that reads a live JavaScript value each time notes are scheduled. */
  export function ref(get: () => number): Pattern;
  /** Random value per event, 0 to 1. */
  export const rand: Pattern;
  /** Smooth random value, 0 to 1. */
  export const perlin: Pattern;
  export function hush(): void;
  /** Play one note (a plain object of Strudel settings) at an exact audio-clock time. */
  export function superdough(value: Record<string, unknown>, time: number, duration: number): Promise<void>;
  export function getAudioContext(): AudioContext;
  export function getSuperdoughAudioController(): {
    output: { destinationGain: GainNode };
  };
}
