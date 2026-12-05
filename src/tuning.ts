// Every number worth tuning by ear lives here. Change one, reload, listen.

export const TUNING = {
  // --- Stirring ---
  /** Pointer speed (field widths per second) that counts as a full stir. */
  fullStirSpeed: 1.5,
  /** How fast stirring fills energy: per second, at full stir. */
  energyRise: 0.45,
  /** Stirring slower than this (share of a full stir) counts as still. */
  stillThreshold: 0.03,
  /** Once still: seconds before anything starts to settle... */
  settleDelay: 6,
  /** ...then seconds to glide (on an S-curve) all the way to settled. */
  settleTime: 75,
  /** Gust follows stirring: seconds to rise and to fall back. */
  gustRise: 0.1,
  gustFall: 6,
  /** Smoothing for where in the field you're stirring, in seconds. */
  positionSmoothing: 0.6,

  // --- Tempo ---
  /** 2 = everything at half speed. */
  tempoDivide: 2,

  // --- Glassy hits ---
  /** A single glassy note at a random moment, every this many seconds. */
  hitGapMin: 4,
  hitGapMax: 6,
  hitLevel: 0.1,

  // --- Hidden axes ---
  // Each setting reads the field along its own direction, in degrees:
  // 0 = towards the right, 90 = towards the top, 180 = left, 270 = bottom.
  // Every visit nudges each one by up to `axisJitter` either way.
  axes: {
    windLevel: 80, // top is windier
    chordFilter: 10, // right is brighter
    windTone: 135, // up and left is airier
    arpDensity: 45, // up and right is fuller
    droneLevel: 250, // low is fuller
  },
  axisJitter: 20,

  // --- Stretch ---
  /** Stretch when fully stirred and when fully settled. */
  stretchStirred: 1.5,
  stretchSettled: 60,
  /** Slice size and layers. The iPhone 11 copes with 16384 x 4; this leaves headroom. */
  stretchSlice: 8192,
  stretchLayers: 3,
  /** How much plain (unstretched) sound you hear: fully stirred, and settled. */
  dryStirred: 0.85,
  drySettled: 0.08,

  // --- Chords (sawtooth) ---
  /** Filter (Hz) at the dark and bright ends of its axis. Never above 4000. */
  chordDark: 120,
  chordBright: 4000,
  /** Above 1 spends more of the field on the dark end. */
  chordDarkBias: 1.6,
  /** How much a full stir opens the chord filter (0.3 = 30% brighter). */
  chordStirLift: 0.3,

  // --- Arpeggio ---
  /** Cycles per run of 8 notes. 4 is about one note a second. */
  arpSlow: 4,
  /** Share of notes that play, settled and stirred (before the position axis). */
  arpSettled: 0.25,
  arpStirred: 0.9,
  /** The density axis scales that share between these. */
  arpAxisLow: 0.5,
  arpAxisHigh: 1.3,
  /** Arpeggio filter (Hz), settled and stirred. */
  arpDark: 900,
  arpBright: 3000,

  // --- Wind ---
  /** Wind filter centre (Hz) at each end of its tone axis. */
  windLow: 200,
  windHigh: 1200,
  /** Wind volume at each end of its axis, plus how much a gust adds. */
  windQuiet: 0.02,
  windLoud: 0.32,
  windGust: 0.25,
  /** How much a full gust raises the wind's pitch (0.8 = 80% higher). */
  windGustTone: 0.8,
  /** How far the wind follows you left and right (-1 to 1 is full pan). */
  windPanFollow: 0.8,

  // --- Drone ---
  droneQuiet: 0.2,
  droneFull: 0.4,

  // --- Randomness ---
  /**
   * Slow wander on each setting. depth: how far (0.25 = up to 25% either way;
   * for dry and pan it's an amount added or taken away). seconds: roughly how
   * long one wander takes. Different periods keep them from lining up.
   */
  drift: {
    stretch: { depth: 0.15, seconds: 47 },
    dry: { depth: 0.05, seconds: 61 },
    chordFilter: { depth: 0.25, seconds: 37 },
    arp: { depth: 0.15, seconds: 29 },
    drone: { depth: 0.15, seconds: 53 },
    wind: { depth: 0.2, seconds: 23 },
    windTone: { depth: 0.15, seconds: 31 },
    windPan: { depth: 0.3, seconds: 19 },
  },

  // --- Overall ---
  masterLevel: 0.9,
} as const;
