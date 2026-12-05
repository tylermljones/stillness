// Every number worth tuning by ear lives here. Change one, reload, listen.

export const TUNING = {
  // --- Stirring ---
  /** Pointer speed (field widths per second) that counts as a full stir. */
  fullStirSpeed: 1.5,
  /** How fast stirring fills energy: per second, at full stir. */
  energyRise: 0.45,
  /** Energy halves every this many seconds. ~14 s means settled about a minute after you stop. */
  energyHalfLife: 14,
  /** Gust follows stirring: seconds to rise and to fall back. */
  gustRise: 0.1,
  gustFall: 1.5,
  /** Smoothing for where in the field you're stirring, in seconds. */
  positionSmoothing: 0.6,

  // --- Chimes, set off by the wind ---
  /** Gust above this rings the chimes... */
  chimeOn: 0.6,
  /** ...and they can't be set off again until gust falls below this. */
  chimeRearm: 0.4,
  /** How strongly they ring when set off (0 to 1). */
  chimeBurst: 0.9,
  /** Seconds for the ringing to fade away. */
  chimeFade: 3,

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

  // --- Synths ---
  /** Filter brightness (Hz) settled and stirred. */
  synthDark: 500,
  synthBright: 2600,
  /** Share of arpeggio notes that play, settled and stirred. */
  arpSettled: 0.15,
  arpStirred: 1,

  // --- Wind ---
  /** Wind filter centre (Hz), calm and gusting. */
  windLow: 250,
  windHigh: 1400,
  /** Wind volume, settled (a faint breath) and at full gust. */
  windFloor: 0.05,
  windGust: 0.5,

  // --- Drone ---
  droneLevel: 0.3,
  /** Extra drone when stirring low in the field. */
  droneBoost: 0.2,

  // --- Overall ---
  masterLevel: 0.9,
} as const;
