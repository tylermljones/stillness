// The choir: soft "ooh / ohh / aah" voices that follow the chords, an octave
// above the pad. It blooms as the piece settles and goes through the stretch.
//
// A voice sounds like a vowel because the mouth boosts a few bands of
// frequencies ("formants"). Here each sawtooth goes through three band-pass
// filters set to those bands, and the bands slowly morph between vowels.

import type { ChordChange, Harmony } from '../harmony.ts';
import { TUNING as T } from '../tuning.ts';
import { Voice } from './pad.ts';

// Formant bands (Hz) for each vowel, low to high.
const VOWELS = [
  [325, 700, 2530], // oo
  [450, 800, 2830], // oh
  [730, 1090, 2440], // ah
];
const BAND_LEVELS = [1, 0.5, 0.25];

export interface Choir {
  output: AudioNode;
  change(c: ChordChange): void;
  /** Overall level from the live settings. Call every frame. */
  update(level: number): void;
}

export function createChoir(ctx: AudioContext, harmony: Harmony): Choir {
  const output = new GainNode(ctx, { gain: 0 });
  const voicesIn = new GainNode(ctx, { gain: T.choirVoiceLevel });
  const soften = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3500, Q: 0.5 });
  soften.connect(output);
  const bands = BAND_LEVELS.map((level, i) => {
    const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: VOWELS[0][i], Q: T.choirFormantQ });
    const gain = new GainNode(ctx, { gain: level * T.choirFormantBoost });
    voicesIn.connect(band).connect(gain).connect(soften);
    return band;
  });

  // A gentle vibrato shared by all voices, as singers do.
  const lfo = new OscillatorNode(ctx, { frequency: T.choirVibratoRate });
  const depth = new GainNode(ctx, { gain: T.choirVibratoCents });
  lfo.connect(depth);
  lfo.start();

  const voices = harmony.voices.map((midi) => {
    const v = new Voice(ctx, voicesIn, 'sawtooth', [-T.choirDetuneCents, T.choirDetuneCents], depth);
    v.play(midi + 12, 0.05);
    return v;
  });

  const vowelPeriod = T.choirVowelSeconds * (0.8 + Math.random() * 0.4);
  const vowelStart = Math.random() * 6.283;

  return {
    output,
    change(c) {
      c.voices.forEach((midi, i) => voices[i]?.play(midi + 12, c.fade * 1.3));
    },
    update(level) {
      const t = ctx.currentTime;
      output.gain.setTargetAtTime(level, t, 0.5);
      // Morph slowly through oo, oh, ah and back.
      const pos = (Math.sin((t * 6.283) / vowelPeriod + vowelStart) + 1) * (VOWELS.length - 1) * 0.5;
      const lo = Math.min(VOWELS.length - 2, Math.floor(pos));
      const mix = pos - lo;
      bands.forEach((band, i) => {
        const hz = VOWELS[lo][i] + (VOWELS[lo + 1][i] - VOWELS[lo][i]) * mix;
        band.frequency.setTargetAtTime(hz, t, 0.5);
      });
    },
  };
}
