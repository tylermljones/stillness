// The chord pad and drone, as plain Web Audio so their pitch can glide.
// (Strudel restarts each note and can't slide between pitches.)
//
// Each chord voice is two slightly detuned sawtooths, all through one low-pass
// filter (set by position, capped at 4 kHz). The drone is a sine on the tonic.
// On each chord change, every voice glides to its new note.

import type { ChordChange, Harmony } from '../harmony.ts';
import { TUNING as T } from '../tuning.ts';

const freqOf = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** A pitch that glides: keeps track of where it is between scheduled points. */
class Glider {
  private from: number;
  private to: number;
  private t0 = 0;
  private t1 = 0;
  private params: AudioParam[];
  constructor(params: AudioParam[], hz: number) {
    this.params = params;
    this.from = this.to = hz;
    for (const p of params) p.value = hz;
  }
  /** Where the pitch is at audio time t (exponential, like the ramp itself). */
  at(t: number) {
    if (t >= this.t1) return this.to;
    if (t <= this.t0) return this.from;
    return this.from * Math.pow(this.to / this.from, (t - this.t0) / (this.t1 - this.t0));
  }
  glideTo(hz: number, now: number, seconds: number) {
    const here = this.at(now);
    for (const p of this.params) {
      p.cancelScheduledValues(now);
      p.setValueAtTime(here, now);
      p.exponentialRampToValueAtTime(hz, now + seconds);
    }
    this.from = here;
    this.to = hz;
    this.t0 = now;
    this.t1 = now + seconds;
  }
}

export interface Pad {
  output: AudioNode;
  /** Glide to a new chord. */
  change(c: ChordChange): void;
  /** Filter and levels from the live settings. Call every frame. */
  update(chordLpf: number, droneLevel: number): void;
  /** Current pitch of each chord voice, Hz (for tests and the debug readout). */
  voiceHz(): number[];
}

export function createPad(ctx: AudioContext, harmony: Harmony): Pad {
  const output = new GainNode(ctx, { gain: 1 });
  const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: T.chordDark, Q: 0.7 });
  const chordBus = new GainNode(ctx, { gain: 0 });
  filter.connect(chordBus).connect(output);

  // Chord voices: two detuned sawtooths each, with a slowly breathing level.
  const voices = harmony.voices.map((midi) => {
    const level = new GainNode(ctx, { gain: T.padVoiceLevel });
    const oscs = [-1, 1].map((side) => {
      const o = new OscillatorNode(ctx, { type: 'sawtooth', detune: side * T.padDetuneCents });
      o.connect(level);
      o.start();
      return o;
    });
    level.connect(filter);
    return {
      level,
      glider: new Glider(oscs.map((o) => o.frequency), freqOf(midi)),
      phase: Math.random() * 6.283,
      rate: 0.03 + Math.random() * 0.05, // breaths per second
    };
  });

  // Drone: a sine on the tonic, low.
  const droneLevel = new GainNode(ctx, { gain: 0 });
  const droneOsc = new OscillatorNode(ctx, { type: 'sine' });
  droneOsc.connect(droneLevel).connect(output);
  droneOsc.start();
  const drone = new Glider([droneOsc.frequency], freqOf(harmony.drone));

  // Fade the chords in rather than switching them on.
  chordBus.gain.setTargetAtTime(1, ctx.currentTime, 2);

  return {
    output,
    change(c) {
      const now = ctx.currentTime;
      c.voices.forEach((midi, i) => voices[i]?.glider.glideTo(freqOf(midi), now, c.glide));
      drone.glideTo(freqOf(c.drone), now, c.glide * 1.5);
    },
    update(chordLpf, droneGain) {
      const t = ctx.currentTime;
      filter.frequency.setTargetAtTime(chordLpf, t, 0.15);
      for (const v of voices) {
        const breath = 1 + T.padBreath * Math.sin(t * v.rate * 6.283 + v.phase);
        v.level.gain.setTargetAtTime(T.padVoiceLevel * breath, t, 0.3);
      }
      droneLevel.gain.setTargetAtTime(droneGain * T.droneScale, t, 0.3);
    },
    voiceHz() {
      const t = ctx.currentTime;
      return voices.map((v) => v.glider.at(t));
    },
  };
}
