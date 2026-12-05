// The harmony engine. Makes no sound: it decides the key, the current chord
// and where each chord voice moves, and tells the instruments.
//
// A key is a set of 7 notes plus a home note (tonic). Every few minutes the set
// moves one step around the circle of fifths, which changes exactly one note,
// so the music slides into the new key rather than jumping. The change only
// lands on a chord that belongs to both keys (a pivot).
//
// Notes are MIDI numbers (60 = middle C). Pitch classes are 0 to 11 (0 = C).

import { TUNING as T } from './tuning.ts';

const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const MODES = ['ionian', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian', 'locrian'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const LOCRIAN = 6; // the mode we never rest on: too unstable

const pc = (n: number) => ((n % 12) + 12) % 12;
/** Shortest distance between two pitch classes, 0 to 6. */
const pcDistance = (a: number, b: number) => Math.min(pc(a - b), pc(b - a));
const pick = <V>(list: V[]) => list[Math.floor(Math.random() * list.length)];
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

export interface Key {
  /** The major scale this key shares its 7 notes with (pitch class). */
  root: number;
  /** The home note (pitch class). */
  tonic: number;
}

export interface Chord {
  /** Which scale step it's built on, 0 to 6. */
  degree: number;
  /** Its four pitch classes. */
  pcs: number[];
}

export interface ChordChange {
  /** One MIDI note per chord voice, low to high-ish (voices may cross). */
  voices: number[];
  /** The drone's MIDI note: the tonic, low. */
  drone: number;
  /** Seconds the instruments should take to glide there. */
  glide: number;
  keyChanged: boolean;
}

const scaleOf = (k: Key) => MAJOR.map((s) => pc(k.root + s));
const modeIndex = (k: Key) => scaleOf(k).indexOf(k.tonic);

function chordOn(scale: number[], degree: number): Chord {
  return { degree, pcs: [0, 2, 4, 6].map((s) => scale[(degree + s) % 7]) };
}

/** Each voice moves to the nearest note of the new chord: smooth voice leading. */
function voiceLead(prev: number[], pcs: number[], lo: number, hi: number) {
  let best: number[] = prev;
  let bestCost = Infinity;
  for (const order of permutations(pcs)) {
    const next = prev.map((v, i) => nearestInRange(v, order[i], lo, hi));
    const cost = next.reduce((sum, n, i) => sum + Math.abs(n - prev[i]), 0) + Math.random() * 0.5;
    if (new Set(next).size === next.length && cost < bestCost) {
      best = next;
      bestCost = cost;
    }
  }
  return best;
}

function nearestInRange(from: number, target: number, lo: number, hi: number) {
  let best = 0;
  let bestD = Infinity;
  for (let n = lo; n <= hi; n++) {
    if (pc(n) !== pc(target)) continue;
    const d = Math.abs(n - from);
    if (d < bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

function permutations<V>(list: V[]): V[][] {
  if (list.length <= 1) return [list];
  return list.flatMap((v, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((p) => [v, ...p]));
}

export function createHarmony() {
  // C phrygian shares its notes with Ab major.
  let key: Key = { root: 8, tonic: 0 };
  let chord = chordOn(scaleOf(key), modeIndex(key));
  let voices = [48, 55, 58, 63]; // C3 G3 Bb3 Eb4
  let drone = 36; // C2
  let pendingKey: Key | null = null;
  let untilChord = between(T.chordGapMin, T.chordGapMax);
  let untilKey = between(T.keyGapMin, T.keyGapMax);
  const listeners: ((c: ChordChange) => void)[] = [];

  /**
   * The next key: one step around the circle of fifths. Usually the home note
   * stays as close as it can (so only the mood shifts); sometimes it moves to a
   * natural neighbour (a fourth, fifth or the relative major/minor) so the
   * home itself travels over a long session.
   */
  function nextKey(): Key {
    const root = pc(key.root + (Math.random() < 0.5 ? 7 : 5));
    const scale = MAJOR.map((s) => pc(root + s));
    const homes = scale.filter((_, i) => i !== LOCRIAN);
    const neighbours = homes.filter((t) => [3, 4, 5].includes(pcDistance(t, key.tonic)));
    if (neighbours.length && Math.random() < T.tonicMoveChance) return { root, tonic: pick(neighbours) };
    const closest = Math.min(...homes.map((t) => pcDistance(t, key.tonic)));
    return { root, tonic: pick(homes.filter((t) => pcDistance(t, key.tonic) === closest)) };
  }

  function nextChord(): void {
    const scale = scaleOf(key);
    let options = [0, 1, 2, 3, 4, 5, 6].map((d) => chordOn(scale, d)).filter((c) => c.degree !== chord.degree);
    let keyChanged = false;
    if (pendingKey) {
      // Pivot: only chords that live in both keys, then switch.
      const next = new Set(scaleOf(pendingKey));
      const pivots = options.filter((c) => c.pcs.every((p) => next.has(p)));
      if (pivots.length) {
        options = pivots;
        key = pendingKey;
        pendingKey = null;
        keyChanged = true;
      }
    }
    // Lean towards the home chord; the unstable chord on the locrian step only rarely.
    const home = modeIndex(key);
    const weight = (c: Chord) => (c.degree === home ? T.homeChordWeight : c.degree === LOCRIAN ? 0.3 : 1);
    const total = options.reduce((s, c) => s + weight(c), 0);
    let r = Math.random() * total;
    chord = options.find((c) => (r -= weight(c)) <= 0) ?? options[options.length - 1];

    voices = voiceLead(voices, chord.pcs, T.chordLow, T.chordHigh);
    drone = nearestInRange(drone, key.tonic, 31, 42); // G1 to F#2
    const change = { voices, drone, glide: between(T.glideMin, T.glideMax), keyChanged };
    for (const l of listeners) l(change);
  }

  return {
    /** Advance by dt seconds. Stirring (energy) brings chord changes a little sooner. */
    update(dt: number, energy: number) {
      untilChord -= dt * (1 + T.chordStirHurry * energy);
      untilKey -= dt;
      if (untilKey <= 0) {
        pendingKey = nextKey();
        untilKey = between(T.keyGapMin, T.keyGapMax);
      }
      if (untilChord <= 0) {
        nextChord();
        untilChord = between(T.chordGapMin, T.chordGapMax);
      }
    },
    onChord(listener: (c: ChordChange) => void) {
      listeners.push(listener);
    },
    /** The notes of the current key within a MIDI range, for melodies. */
    keyNotes(lo: number, hi: number) {
      const set = new Set(scaleOf(key));
      const out: number[] = [];
      for (let n = lo; n <= hi; n++) if (set.has(pc(n))) out.push(n);
      return out;
    },
    /** The current chord's notes within a MIDI range. */
    chordNotes(lo: number, hi: number) {
      const set = new Set(chord.pcs);
      const out: number[] = [];
      for (let n = lo; n <= hi; n++) if (set.has(pc(n))) out.push(n);
      return out;
    },
    get voices() {
      return voices;
    },
    get drone() {
      return drone;
    },
    get scale() {
      return scaleOf(key);
    },
    get chordPcs() {
      return chord.pcs;
    },
    /** e.g. "C phrygian" */
    get keyName() {
      return `${NAMES[key.tonic]} ${MODES[modeIndex(key)]}`;
    },
    /** e.g. "Dbmaj7" */
    get chordName() {
      const [, third, fifth, seventh] = chord.pcs.map((p) => pc(p - chord.pcs[0]));
      const quality = third === 3 ? (fifth === 6 ? 'm7b5' : 'm7') : seventh === 10 ? '7' : 'maj7';
      return NAMES[chord.pcs[0]] + quality;
    },
    get secondsToChord() {
      return untilChord;
    },
    get secondsToKey() {
      return pendingKey ? 0 : untilKey;
    },
    /** For tests: move the key on at the next chord, and change chord now. */
    forceKeyChange() {
      pendingKey = nextKey();
      nextChord();
      untilChord = between(T.chordGapMin, T.chordGapMax);
    },
  };
}

export type Harmony = ReturnType<typeof createHarmony>;
