// @strudel/web ships without TypeScript types. These cover only what we use.
declare module '@strudel/web' {
  export interface Pattern {
    s(v: string): Pattern;
    lpf(v: number | string): Pattern;
    attack(v: number): Pattern;
    decay(v: number): Pattern;
    sustain(v: number): Pattern;
    release(v: number): Pattern;
    gain(v: number): Pattern;
    pan(v: number | string): Pattern;
    slow(v: number): Pattern;
    play(): Pattern;
  }
  export function initStrudel(options?: Record<string, unknown>): Promise<unknown>;
  export function initAudio(options?: Record<string, unknown>): Promise<void>;
  export function note(v: string): Pattern;
  export function stack(...patterns: Pattern[]): Pattern;
  export function hush(): void;
  export function getAudioContext(): AudioContext;
  export function getSuperdoughAudioController(): {
    output: { destinationGain: GainNode };
  };
}
