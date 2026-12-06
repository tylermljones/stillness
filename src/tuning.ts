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

  // --- Shaking the phone (see src/shake.ts). Tune these on a real phone. ---
  /** Movement below this (m/s², gravity removed) is a calm hand and counts as still. Walking goes over it, on purpose. */
  shakeDeadZone: 1.2,
  /** Movement that counts as a full stir, m/s². A firm but comfortable shake (12 needed shaking hard on an iPhone). */
  shakeFull: 6,
  /** Seconds for the shake stir to rise and fall, so one bump (putting the phone down) only stirs a little. */
  shakeRise: 0.25,
  shakeFall: 0.12,
  /** How slowly gravity is followed, in seconds (to take it out, and for tilt). */
  shakeGravitySeconds: 0.4,
  /** Tilt is measured from the usual pose, averaged over this many seconds. */
  shakeRestSeconds: 10,
  /** Tilting this many degrees from the usual pose reaches the edge of the field. */
  shakeTiltEdge: 45,
  /** Fog patches a full shake wipes per second, spread over the glass. Big and quick, because you can't watch the screen while shaking: it should look clearly wiped when you stop. Set two-fifths of the way from the first, too-subtle numbers to ones that cleared the whole glass (Tyler). */
  shakeFogPatches: 11.2,
  /** Patch size, in wiping brushes: at a light shake, and at a full one. */
  shakeFogSizeLight: 1.44,
  shakeFogSizeFull: 2.88,

  // --- Harmony ---
  /** Seconds between chord changes (random in this range)... */
  chordGapMin: 8,
  chordGapMax: 20,
  /** ...arriving up to this much sooner at full stir (0.6 = 60% faster). */
  chordStirHurry: 0.6,
  /** Seconds each chord change takes to fade from old notes to new (random in this range). */
  fadeMin: 2,
  fadeMax: 6,
  /** Minutes-scale: seconds between key shifts, one note at a time. */
  keyGapMin: 120,
  keyGapMax: 300,
  /** Chance a key shift swaps dorian and lydian on the same notes (otherwise it moves one note). */
  modeSwapChance: 0.35,
  /** How much more often the home chord comes round than the others. */
  homeChordWeight: 3,
  /** Range the chord voices stay in (MIDI: 46 = Bb2, 68 = Ab4). Wide enough to space every chord without semitone clashes. */
  chordLow: 46,
  chordHigh: 68,

  // --- Glassy hits ---
  /** A single glassy note at a random moment, every this many seconds. */
  hitGapMin: 4,
  hitGapMax: 6,
  hitLevel: 0.1,
  /** Range the hits are drawn from (MIDI: 72 = C5, 87 = Eb6). */
  hitLow: 72,
  hitHigh: 87,

  // --- Hidden landscape ---
  // Each setting reads its own bumpy, slowly shifting terrain over the field.
  // Underneath is a faint tendency in one direction, in degrees:
  // 0 = towards the right, 90 = towards the top, 180 = left, 270 = bottom.
  // Every visit nudges each direction by up to `axisJitter` either way.
  axes: {
    windLevel: 80, // top is a bit windier
    chordFilter: 10, // right is a bit brighter
    windTone: 135, // up and left is a bit airier
    arpDensity: 45, // up and right is a bit fuller
    droneLevel: 250, // low is a bit fuller
    windPan: 0, // wind leans a bit towards you
  },
  axisJitter: 20,
  /** How strongly the faint tendency shows through the bumps. */
  landscapeTendency: 0.5,
  /** Bumps on top of it: how many waves, how tall, and how many ripples across the field. */
  landscapeWaves: 2,
  landscapeDepth: 0.25,
  landscapeDetailMin: 0.5,
  landscapeDetailMax: 1.5,
  /** Roughly how many seconds the terrain takes to shift by one ripple, so learned spots change. */
  landscapeShiftSeconds: 180,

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
  /** Level of each chord voice, how far apart its two sawtooths are tuned, and how much it breathes. */
  padVoiceLevel: 0.03,
  padDetuneCents: 7,
  padBreath: 0.15,

  // --- Arpeggio ---
  /** Seconds between notes while stirred (the pulse)... */
  arpBeat: 2,
  /** ...whose tempo swells by up to this much (0.15 = 15%) over about this many seconds... */
  arpBreath: 0.15,
  arpBreathSeconds: 40,
  /** ...and each note lands up to this much early or late (0.08 = 8% of a beat). */
  arpJitter: 0.08,
  /** Settled, there's no pulse: each note comes after its own random gap, in seconds. */
  arpFreeMin: 1.5,
  arpFreeMax: 5,
  arpLevel: 0.24,
  /** Range the melody moves in (MIDI: 72 = C5, 84 = C6). */
  arpLow: 72,
  arpHigh: 84,
  /** Chance of a note leaping up an octave, and of a note being played twice. */
  arpLeapChance: 0.12,
  arpDoubleChance: 0.1,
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
  /** How far the wind follows you left and right (-1 to 1 is full pan); the rest comes from its landscape. */
  windPanFollow: 0.3,
  windPanLandscape: 0.8,

  // --- Space (after the stretch) ---
  /** Echo lengths, left and right (seconds), how much of each echo comes back round, and how dark it gets (Hz). */
  delayLeft: 0.43,
  delayRight: 0.61,
  delayFeedback: 0.3,
  delayTone: 2500,
  /** Slow wobble in the echo length (seconds): a gentle tape feel. */
  delayWobble: 0.004,
  /** Echo level, and how much goes into the echoes, stirred and settled. Very subtle on purpose. */
  delayLevel: 0.12,
  delayStirred: 0.6,
  delaySettled: 1,
  /** Reverb length (seconds; the heaviest new piece on phones, so shorten if it struggles) and level. */
  reverbSeconds: 5,
  reverbLevel: 0.7,
  /** How much goes into the reverb, stirred and settled, and a small fixed amount of wind. */
  reverbStirred: 0.25,
  reverbSettled: 0.6,
  reverbWindSend: 0.15,

  // --- Drone ---
  droneQuiet: 0.2,
  droneFull: 0.4,
  /** Overall drone level relative to the two values above. */
  droneScale: 0.25,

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
    reverb: { depth: 0.15, seconds: 43 },
  },

  // --- Overall ---
  masterLevel: 0.9,

  // --- The street through the window (the main view) ---
  street: {
    /** Scene detail: most scene pixels per screen pixel, and a cap on the total (phones). */
    sceneScale: 1,
    sceneMaxPixels: 1_100_000,
    /** Glass and frame detail: most device pixels per screen pixel. */
    glassScale: 1.5,
    /** The street is built in the background, a strip at a time: about this many pixels per frame,
     *  fewer while frames are slow, never fewer than stripRowsMin rows. */
    stripPixels: 40_000,
    stripRowsStart: 8,
    stripRowsMin: 4,
    /** The first build is at this fraction of full width and height (a quick soft picture behind
     *  the fog), then a full-size one replaces it in the background. 1 = full size straight away. */
    firstBuildScale: 0.5,
    /** Seconds the street takes to fade in through the glass once it's built. */
    revealSeconds: 1.5,
    /** Fog grid cell size in screen pixels: bigger is cheaper and softer. */
    fogCell: 10,
    /** Once wiped: seconds before the fog starts to return, then seconds to fog over fully. */
    fogDelay: 6,
    fogTime: 75,
    /** How fast fog creeps in from the edges of a wiped patch (per second). */
    fogCreep: 0.3,
    /** How thick full fog is, 0 to 1. Kept moderate so the street still reads through it. */
    fogThickness: 0.7,
    /** Wiping brush radius as a share of the screen's shorter side, with pixel limits. */
    brush: 0.075,
    brushMin: 28,
    brushMax: 80,
    /** Rain, settled and stirred (0 to 1), and how far a gust slants it. */
    rainSettled: 0.4,
    rainStirred: 1,
    rainSlant: 0.5,
    /** A car passes every this many seconds (random in the range), at this speed (m/s). */
    carGapMin: 18,
    carGapMax: 45,
    carSpeed: 9,
    /** Someone walks past every this many seconds (random in the range), at this speed (m/s). */
    walkGapMin: 40,
    walkGapMax: 100,
    walkSpeed: 1.3,
    /** Film grain strength. */
    grain: 0.035,

    // --- The music in the street (only once the sound has started) ---
    /** Each chord change flips a few windows (lit goes dark, dark lights up). How many stay flipped at once. */
    flippedMax: 3,
    /** Seconds a window takes to switch when the chords change. */
    flipSeconds: 2.5,
    /** Key change at night: one lamp flickers for this long. */
    flickerSeconds: 2.4,
    /** Key change by day: one shop goes dark for this long (seconds), then comes back. */
    shopDarkMin: 90,
    shopDarkMax: 180,
    /** Lamp glow follows the drone's level, up or down by this much. */
    breathDepth: 0.15,
    /** And dips by this much as the drone slides to a new note. */
    breathDip: 0.25,
    /** Chance that a hit sets a drop running down the glass, and how fast (screen heights per second). */
    hitRunChance: 0.5,
    runSpeedMin: 0.07,
    runSpeedMax: 0.12,
    /** Settled: puddles go glassier (ripples calmer, shine stronger) and cars come this many times less often. */
    glassyRipple: 0.6,
    glassyShine: 0.3,
    settledCarGap: 2.2,

    // --- When the street's lights are on (read by the shader and the debug readout) ---
    // Sun heights in degrees, clock times in hours (past midnight counts on: 1:30 am is 25.5).
    lights: {
      /** Evening: each light switches on somewhere between these sun heights. */
      onFrom: -1,
      onTo: -7,
      /** Morning: each switches off somewhere between these. */
      offFrom: -7,
      offTo: 2,
      /** Share of street lamps that are broken (never on). */
      lampsOut: 0.1,
      /** Share of window panes that can be lit at all. */
      windowsLit: 0.4,
      /** Share of lit windows whose people go to bed, from this hour, spread over this many hours. */
      sleepShare: 0.5,
      sleepFrom: 23,
      sleepSpread: 2.5,
      /** Share of those who get up again before dawn, from this hour, spread over this many. */
      wakeShare: 0.25,
      wakeFrom: 29.5,
      wakeSpread: 1.5,
      /** Shops open between these hours (from, plus up to spread), whatever the sky. */
      shopOpenFrom: 7,
      shopOpenSpread: 2,
      shopCloseFrom: 18,
      shopCloseSpread: 3,
      /** Share of shops that light up at all. */
      shopsLit: 0.65,
    },
  },

  // --- The street's sky moods (follows the visitor's real sky; see src/sky/) ---
  // Each mood is a set of the scene's settings at one sun height (degrees above
  // the horizon). The scene blends between the two either side of the real
  // sun. Dusk and dawn have their own sets: mornings cooler, evenings warmer.
  // Colours are [red, green, blue], roughly 0 to 1 (light can go higher).
  //   skyTop / skyHorizon: the sky gradient. cloud: the banded low cloud.
  //   sunGlow: the brighter patch in the cloud where the sun is (always overcast).
  //   haze + hazeDensity: the air colour and how fast distance fades into it.
  //   ambient: light from the whole sky. key: direct light from the sun (shadows).
  //   fogTint: the fog on the glass. halo: how bright a light must be to get a halo.
  //   room: how lit the room and window frame are. grain, rain (x the stir's rain), exposure.
  //   airGlow: how much lamp light hangs in the wet air (low in the small hours, for a dark sky).
  sky: {
    dusk: [
      // True night (sun 18 degrees down, roughly 10 pm to 4 am in summer): dark and moody, the lamps do the work.
      { alt: -18, skyTop: [0.006, 0.008, 0.02], skyHorizon: [0.035, 0.03, 0.055], cloud: [0.015, 0.015, 0.028], sunGlow: [0, 0, 0],
        haze: [0.03, 0.03, 0.05], hazeDensity: 0.012, ambient: [0.012, 0.016, 0.04], key: [0, 0, 0],
        fogTint: [0.03, 0.034, 0.048], halo: 0.3, room: 0.65, grain: 0.035, rain: 1, exposure: 0.85, airGlow: 0.4 },
      { alt: -12, skyTop: [0.03, 0.035, 0.08], skyHorizon: [0.2, 0.13, 0.17], cloud: [0.06, 0.05, 0.08], sunGlow: [0, 0, 0],
        haze: [0.12, 0.1, 0.15], hazeDensity: 0.012, ambient: [0.035, 0.05, 0.12], key: [0, 0, 0],
        fogTint: [0.075, 0.085, 0.105], halo: 0.3, room: 1, grain: 0.035, rain: 1, exposure: 1, airGlow: 1 },
      { alt: -6, skyTop: [0.06, 0.08, 0.19], skyHorizon: [0.3, 0.2, 0.28], cloud: [0.1, 0.09, 0.15], sunGlow: [0.3, 0.12, 0.12],
        haze: [0.17, 0.15, 0.24], hazeDensity: 0.012, ambient: [0.08, 0.09, 0.19], key: [0.03, 0.02, 0.03],
        fogTint: [0.1, 0.1, 0.14], halo: 0.35, room: 1.1, grain: 0.033, rain: 1, exposure: 1, airGlow: 1 },
      { alt: 3, skyTop: [0.26, 0.25, 0.32], skyHorizon: [0.66, 0.44, 0.34], cloud: [0.36, 0.3, 0.32], sunGlow: [0.75, 0.4, 0.18],
        haze: [0.46, 0.36, 0.34], hazeDensity: 0.01, ambient: [0.3, 0.28, 0.32], key: [0.6, 0.38, 0.2],
        fogTint: [0.3, 0.27, 0.27], halo: 0.7, room: 1.8, grain: 0.03, rain: 1, exposure: 1.1, airGlow: 1 },
      { alt: 20, skyTop: [0.5, 0.53, 0.58], skyHorizon: [0.64, 0.65, 0.67], cloud: [0.6, 0.62, 0.66], sunGlow: [0.22, 0.2, 0.15],
        haze: [0.56, 0.58, 0.61], hazeDensity: 0.009, ambient: [0.7, 0.72, 0.8], key: [0.35, 0.33, 0.3],
        fogTint: [0.45, 0.47, 0.5], halo: 0.95, room: 2.6, grain: 0.025, rain: 1, exposure: 1.25, airGlow: 1 },
    ],
    dawn: [
      // True night (sun 18 degrees down, roughly 10 pm to 4 am in summer): dark and moody, the lamps do the work.
      { alt: -18, skyTop: [0.006, 0.008, 0.02], skyHorizon: [0.035, 0.03, 0.055], cloud: [0.015, 0.015, 0.028], sunGlow: [0, 0, 0],
        haze: [0.03, 0.03, 0.05], hazeDensity: 0.012, ambient: [0.012, 0.016, 0.04], key: [0, 0, 0],
        fogTint: [0.03, 0.034, 0.048], halo: 0.3, room: 0.65, grain: 0.035, rain: 1, exposure: 0.85, airGlow: 0.4 },
      { alt: -12, skyTop: [0.025, 0.035, 0.08], skyHorizon: [0.14, 0.12, 0.18], cloud: [0.05, 0.05, 0.08], sunGlow: [0, 0, 0],
        haze: [0.1, 0.1, 0.15], hazeDensity: 0.012, ambient: [0.03, 0.045, 0.11], key: [0, 0, 0],
        fogTint: [0.07, 0.08, 0.105], halo: 0.3, room: 1, grain: 0.035, rain: 1, exposure: 1, airGlow: 1 },
      { alt: -6, skyTop: [0.05, 0.08, 0.2], skyHorizon: [0.22, 0.22, 0.34], cloud: [0.08, 0.09, 0.16], sunGlow: [0.18, 0.12, 0.2],
        haze: [0.14, 0.16, 0.26], hazeDensity: 0.012, ambient: [0.07, 0.09, 0.2], key: [0.02, 0.02, 0.04],
        fogTint: [0.09, 0.1, 0.15], halo: 0.35, room: 1.1, grain: 0.033, rain: 1, exposure: 1, airGlow: 1 },
      { alt: 3, skyTop: [0.24, 0.27, 0.36], skyHorizon: [0.6, 0.48, 0.5], cloud: [0.32, 0.31, 0.37], sunGlow: [0.6, 0.38, 0.32],
        haze: [0.4, 0.38, 0.42], hazeDensity: 0.01, ambient: [0.28, 0.29, 0.36], key: [0.45, 0.34, 0.28],
        fogTint: [0.27, 0.27, 0.3], halo: 0.7, room: 1.8, grain: 0.03, rain: 1, exposure: 1.1, airGlow: 1 },
      { alt: 20, skyTop: [0.48, 0.53, 0.6], skyHorizon: [0.62, 0.65, 0.69], cloud: [0.58, 0.62, 0.68], sunGlow: [0.18, 0.18, 0.16],
        haze: [0.54, 0.58, 0.63], hazeDensity: 0.009, ambient: [0.68, 0.72, 0.82], key: [0.32, 0.32, 0.31],
        fogTint: [0.44, 0.47, 0.51], halo: 0.95, room: 2.6, grain: 0.025, rain: 1, exposure: 1.25, airGlow: 1 },
    ],
    /** Moonlight at full moon, high in the sky (cool, faint; overcast). */
    moonLight: [0.05, 0.06, 0.09],
    /** Seconds for the scene to ease towards a new mood (so nothing ever jumps). */
    ease: 2,
    /** Rebuild the shadows when the sun or moon has moved this many degrees. */
    shadowDegrees: 1,
    /** Sun heights (degrees) where the street changes what counts as night. */
    thresholds: {
      /** Shadows come from the moon once the sun is lower than this. */
      moonShadowsBelow: -4,
      /** Moonlight fades in as the sun sinks from nightTo down to nightFrom. */
      nightFrom: -8,
      nightTo: -2,
      /** A key change flickers a lamp below this (or when shops are shut); above it, darkens a shop. */
      flickerBelow: -3,
      /** Chord changes can only light a dark window below this. */
      flipLightsBelow: 3,
    },
  },
} as const;
