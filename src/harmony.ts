// The harmony engine. Makes no sound: it decides the key, the current chord
// and where each chord voice moves, and tells the instruments.
//
// A key is a set of 7 notes plus a home note (tonic), and the home note always
// makes it dorian or lydian (Tyler's choice: other modes sounded too strange).
// Every few minutes the key moves: either one step around the circle of fifths
// (exactly one note changes) or home swaps between the dorian and lydian notes
// of the same set (no notes change). The change only lands on a chord that
// belongs to both keys (a pivot), so it slides rather than jumps.
//
// Notes are MIDI numbers (60 = middle C). Pitch classes are 0 to 11 (0 = C).

import { TUNING as T } from './tuning.ts';

const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const MODES = ['ionian', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian', 'locrian'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const DORIAN = 1;
const LYDIAN = 3;
const HALF_DIMINISHED = 6; // the chord on this scale step is too unstable: never used

const pc = (n: number) => ((n % 12) + 12) % 12;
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
  /** Seconds the instruments should take to fade across. */
  fade: number;
  keyChanged: boolean;
}

const scaleOf = (k: Key) => MAJOR.map((s) => pc(k.root + s));
const modeIndex = (k: Key) => scaleOf(k).indexOf(k.tonic);

function chordOn(scale: number[], degree: number): Chord {
  return { degree, pcs: [0, 2, 4, 6].map((s) => scale[(degree + s) % 7]) };
}

/** True if any two notes sit a semitone (or a semitone plus an octave) apart: a grinding clash. */
const grinds = (notes: number[]) =>
  notes.some((a, i) => notes.some((b, j) => j > i && [1, 13].includes(Math.abs(a - b))));

/**
 * Each voice moves to the nearest note of the new chord: smooth voice leading.
 * Spacings that grind (a semitone apart, like B under C) are avoided when possible.
 */
function voiceLead(prev: number[], pcs: number[], lo: number, hi: number) {
  let best: number[] = prev;
  let bestCost = Infinity;
  // Every way of giving each voice a chord note, in any octave within range.
  for (const order of permutations(pcs)) {
    for (const next of combos(order.map((p) => notesOf(p, lo, hi)))) {
      const moved = next.reduce((sum, n, i) => sum + Math.abs(n - prev[i]), 0);
      const cost = moved + (grinds(next) ? 100 : 0) + Math.random() * 0.5;
      if (new Set(next).size === next.length && cost < bestCost) {
        best = next;
        bestCost = cost;
      }
    }
  }
  return best;
}

/** Every note of pitch class p within a MIDI range. */
function notesOf(p: number, lo: number, hi: number) {
  const out: number[] = [];
  for (let n = lo; n <= hi; n++) if (pc(n) === pc(p)) out.push(n);
  return out;
}

/** Every way of picking one item from each list. */
function combos(lists: number[][]): number[][] {
  return lists.reduce<number[][]>((acc, list) => acc.flatMap((c) => list.map((n) => [...c, n])), [[]]);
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
  // C dorian shares its notes with Bb major.
  let key: Key = { root: 10, tonic: 0 };
  let chord = chordOn(scaleOf(key), modeIndex(key));
  let voices = [48, 55, 58, 63]; // C3 G3 Bb3 Eb4: Cm7, the home chord
  let drone = 36; // C2
  let pendingKey: Key | null = null;
  let untilChord = between(T.chordGapMin, T.chordGapMax);
  let untilKey = between(T.keyGapMin, T.keyGapMax);
  const listeners: ((c: ChordChange) => void)[] = [];

  /**
   * The next key. Usually one step around the circle of fifths, keeping the
   * mode (one note changes). Sometimes the same notes with home moved between
   * dorian and lydian (no notes change, only the mood).
   */
  function nextKey(): Key {
    if (Math.random() < T.modeSwapChance) {
      const swapTo = modeIndex(key) === DORIAN ? LYDIAN : DORIAN;
      return { root: key.root, tonic: scaleOf(key)[swapTo] };
    }
    const root = pc(key.root + (Math.random() < 0.5 ? 7 : 5));
    return { root, tonic: pc(root + MAJOR[modeIndex(key)]) };
  }

  function nextChord(): void {
    const scale = scaleOf(key);
    let options = [0, 1, 2, 3, 4, 5, 6]
      .filter((d) => d !== chord.degree && d !== HALF_DIMINISHED)
      .map((d) => chordOn(scale, d));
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
    // Lean towards the home chord.
    const home = modeIndex(key);
    const weight = (c: Chord) => (c.degree === home ? T.homeChordWeight : 1);
    const total = options.reduce((s, c) => s + weight(c), 0);
    let r = Math.random() * total;
    chord = options.find((c) => (r -= weight(c)) <= 0) ?? options[options.length - 1];

    voices = voiceLead(voices, chord.pcs, T.chordLow, T.chordHigh);
    drone = nearestInRange(drone, key.tonic, 31, 42); // G1 to F#2
    const change = { voices, drone, fade: between(T.fadeMin, T.fadeMax), keyChanged };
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
    /**
     * Notes for melodies: the chord's notes plus any key notes that don't sit a
     * semitone from a chord note (those grind against the chord).
     */
    melodyNotes(lo: number, hi: number) {
      const out: number[] = [];
      for (let n = lo; n <= hi; n++) {
        const p = pc(n);
        if (chord.pcs.includes(p) || (scaleOf(key).includes(p) && !chord.pcs.some((c) => [1, 11].includes(pc(p - c)))))
          out.push(n);
      }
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
    /** e.g. "C dorian" */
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
