// The chord pad and drone, as plain Web Audio.
//
// Each chord voice is two slightly detuned sawtooths, all through one low-pass
// filter (set by position, capped at 4 kHz). The drone is a sine on the tonic.
//
// On a chord change, a voice that keeps its note just carries on. A voice that
// moves fades its old note out while the new note fades in. (It used to slide
// in pitch, but the slide passed through out-of-tune pitches and, stretched,
// smeared into something ugly. Tyler chose fading.)

import type { ChordChange, Harmony } from '../harmony.ts';
import { TUNING as T } from '../tuning.ts';

const freqOf = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** A gain that fades in a straight line and knows its level at any moment. */
class Fader {
  readonly node: GainNode;
  private from = 0;
  private to = 0;
  private t0 = 0;
  private t1 = 0;
  constructor(ctx: AudioContext) {
    this.node = new GainNode(ctx, { gain: 0 });
  }
  private at(t: number) {
    if (t >= this.t1) return this.to;
    if (t <= this.t0) return this.from;
    return this.from + ((this.to - this.from) * (t - this.t0)) / (this.t1 - this.t0);
  }
  fadeTo(level: number, now: number, seconds: number) {
    const here = this.at(now);
    const g = this.node.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(here, now);
    g.linearRampToValueAtTime(level, now + seconds);
    this.from = here;
    this.to = level;
    this.t0 = now;
    this.t1 = now + seconds;
  }
}

/** One sounding note: its oscillators and the fader they go through. */
interface Note {
  midi: number;
  oscs: OscillatorNode[];
  fader: Fader;
}

/**
 * A voice that plays one note at a time, fading between notes (used by the pad
 * and the choir). `vibrato`, if given, wobbles every oscillator's pitch (cents).
 */
export class Voice {
  private ctx: AudioContext;
  private dest: AudioNode;
  private type: OscillatorType;
  private detunes: number[];
  private vibrato?: AudioNode;
  private current: Note | null = null;
  constructor(ctx: AudioContext, dest: AudioNode, type: OscillatorType, detunes: number[], vibrato?: AudioNode) {
    this.ctx = ctx;
    this.dest = dest;
    this.type = type;
    this.detunes = detunes;
    this.vibrato = vibrato;
  }
  get midi() {
    return this.current?.midi ?? 0;
  }
  play(midi: number, fade: number) {
    if (this.current?.midi === midi) return; // same note: just keep sounding
    const now = this.ctx.currentTime;
    const old = this.current;
    if (old) {
      old.fader.fadeTo(0, now, fade);
      for (const o of old.oscs) o.stop(now + fade + 0.05);
      old.oscs[0].onended = () => {
        old.fader.node.disconnect();
        for (const o of old.oscs) this.vibrato?.disconnect(o.detune);
      };
    }
    const fader = new Fader(this.ctx);
    fader.node.connect(this.dest);
    const oscs = this.detunes.map((detune) => {
      const o = new OscillatorNode(this.ctx, { type: this.type, frequency: freqOf(midi), detune });
      o.connect(fader.node);
      this.vibrato?.connect(o.detune);
      o.start(now);
      return o;
    });
    fader.fadeTo(1, now, fade);
    this.current = { midi, oscs, fader };
  }
}

export interface Pad {
  output: AudioNode;
  /** Move to a new chord. */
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
    level.connect(filter);
    const voice = new Voice(ctx, level, 'sawtooth', [-T.padDetuneCents, T.padDetuneCents]);
    voice.play(midi, 0.05);
    return {
      level,
      voice,
      phase: Math.random() * 6.283,
      rate: 0.03 + Math.random() * 0.05, // breaths per second
    };
  });

  // Drone: a sine on the tonic, low.
  const droneLevel = new GainNode(ctx, { gain: 0 });
  droneLevel.connect(output);
  const drone = new Voice(ctx, droneLevel, 'sine', [0]);
  drone.play(harmony.drone, 0.05);

  // Fade the chords in rather than switching them on.
  chordBus.gain.setTargetAtTime(1, ctx.currentTime, 2);

  return {
    output,
    change(c) {
      c.voices.forEach((midi, i) => voices[i]?.voice.play(midi, c.fade));
      drone.play(c.drone, c.fade * 1.5);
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
      return voices.map((v) => freqOf(v.voice.midi));
    },
  };
}
