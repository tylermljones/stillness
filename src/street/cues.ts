// The music, told to the street by main.ts once the sound has started.
// Chord changes flip a window or two; key changes flicker a lamp (night) or
// darken a shop (day); the lamp glow breathes with the drone; hits set drops
// running down the glass. All small, on purpose.

import { TUNING } from '../tuning.ts';
import { rand } from '../maths.ts';
import type { Sky } from '../sky/sky.ts';
import type { Setter } from './gl.ts';
import { SEEN, WIN_GROUPS } from './shared.ts';

const T = TUNING.street;
const L = T.lights;
const TH = TUNING.sky.thresholds;

export function createCues(sky: Sky) {
  let time = 0; // the street's clock (what the shaders call uTime)
  const flips = [0, 1, 2, 3].map(() => ({ group: -1, fade: 0, on: false, since: 0 }));
  let flickerAt = -1e9; // time the last lamp flicker started
  let flickerLamp = [-99, 0];
  const flickerSteps = Array.from({ length: 24 }, () => Math.random());
  let shopId = -99;
  let shopOff = 0;
  let shopBackAt = 0;
  let droneLevel = 0.5; // 0..1
  let droneSlide = { at: -1e9, seconds: 1 };
  let breath = 1;
  const runs = [0, 1, 2, 3].map(() => ({ x: 0, start: -1e9, speed: 0.1, on: false }));
  let musicOn = false;
  let lastCue = '';

  const music = {
    /** The chords changed (keyChanged: the key moved too). fade: seconds the drone takes to slide. */
    chord(keyChanged: boolean, fade: number) {
      musicOn = true;
      // Let the oldest flipped window go back, then flip a new group.
      const lit = flips.filter((f) => f.on).sort((a, b) => a.since - b.since);
      if (lit.length >= T.flippedMax) lit[0].on = false;
      const free = flips.find((f) => !f.on && f.fade < 0.01);
      if (free) Object.assign(free, { group: Math.floor(Math.random() * WIN_GROUPS), on: true, since: time });
      droneSlide = { at: time, seconds: Math.max(1, fade * 1.5) };
      lastCue = 'chord: a window';
      if (!keyChanged) return;
      const st = sky.state;
      // Every shop is open between the latest opening and the earliest closing.
      const shopsOpen = st.clock > L.shopOpenFrom + L.shopOpenSpread && st.clock < L.shopCloseFrom;
      if (st.sunAlt < TH.flickerBelow || !shopsOpen) {
        flickerLamp = [Math.floor(Math.random() * SEEN.lamps), Math.random() < 0.5 ? 0 : 1];
        flickerAt = time;
        flickerSteps.forEach((_, i) => (flickerSteps[i] = Math.random()));
        lastCue = 'key: a lamp flickers';
      } else {
        shopId = Math.floor(Math.random() * SEEN.shops);
        shopBackAt = time + rand(T.shopDarkMin, T.shopDarkMax);
        lastCue = 'key: a shop goes dark';
      }
    },
    /** A hit played: now and then a drop starts running down the glass. */
    hit() {
      musicOn = true;
      if (Math.random() > T.hitRunChance) return;
      const r = runs.reduce((a, b) => (a.start < b.start ? a : b));
      Object.assign(r, { x: rand(0.12, 0.88), start: time, speed: rand(T.runSpeedMin, T.runSpeedMax), on: true });
      lastCue = 'hit: a drop runs';
    },
    /** The drone's level, 0 quiet .. 1 full. Call every frame. */
    drone(level: number) {
      droneLevel = Math.min(1, Math.max(0, level));
    },
  };

  /** Move on to the street's clock `now`, dt (real seconds) after the last frame. */
  function update(now: number, dt: number) {
    time = now;
    for (const f of flips) f.fade = Math.min(1, Math.max(0, f.fade + ((f.on ? 1 : -1) * dt) / T.flipSeconds));
    // The drone's slide to a new note: a soft dip and swell.
    const u = (time - droneSlide.at) / droneSlide.seconds;
    const dip = u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0;
    const target = musicOn ? (1 + T.breathDepth * (droneLevel * 2 - 1)) * (1 - T.breathDip * dip) : 1;
    breath += (target - breath) * Math.min(1, dt / 0.8);
    if (time > shopBackAt) shopOff = Math.max(0, shopOff - dt / 2);
    else if (shopId > -99) shopOff = Math.min(1, shopOff + dt / 1.5);
    for (const r of runs) if (time - r.start > 40) r.on = false;
  }

  /** The windows, lamp and shop settings (the reflection and scene passes). */
  function uniforms(set: Setter) {
    set.f4v('uWinFlip', flips.map((f) => f.group));
    set.f4v('uWinFade', flips.map((f) => f.fade * f.fade * (3 - 2 * f.fade)));
    // A flicker: on and off unevenly, mostly off at first, catching more as it goes.
    const ft = time - flickerAt;
    const step = flickerSteps[Math.floor(ft * 10) % flickerSteps.length];
    const flick = ft >= 0 && ft < T.flickerSeconds ? (step < 0.65 - 0.4 * (ft / T.flickerSeconds) ? 0.9 : 0) : 0;
    set.f4('uMusicLamp', flickerLamp[0], flickerLamp[1], flick, shopId);
    set.f1('uShopOff', shopOff);
  }

  /** The drops running down the glass (the glass pass). */
  function glassUniforms(set: Setter) {
    set.f4v('uRun', runs.flatMap((r) => [r.x, r.start, r.speed, r.on ? 1 : 0]));
  }

  function debugLine(glassy: number) {
    return `music    ${musicOn ? `${flips.filter((f) => f.on).length} windows flipped, glow ${breath.toFixed(2)}, puddles ${Math.round(glassy * 100)}% glassy${lastCue ? `, last: ${lastCue}` : ''}` : 'waiting for the sound'}`;
  }

  return { music, update, uniforms, glassUniforms, debugLine, get breath() { return breath; } };
}
