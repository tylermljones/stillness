// The real sky, as the street's shaders see it: the mood for this sun height,
// sun and moon directions in the view, which light the shadows follow, and the
// sky lines of the debug readout.

import { TUNING } from '../tuning.ts';
import { clamp01, smoothstep } from '../maths.ts';
import type { Sky, SkyState } from '../sky/sky.ts';
import { createMood } from '../sky/mood.ts';
import type { Setter } from './gl.ts';
import { VIEW } from './shared.ts';

const L = TUNING.street.lights;
const TH = TUNING.sky.thresholds;

// The view looks east (setting sun behind us). World directions from compass bearing and height.
const fwd = [Math.sin(VIEW.yaw), 0, Math.cos(VIEW.yaw)];
const right = [Math.cos(VIEW.yaw), 0, -Math.sin(VIEW.yaw)];
function dirOf(bearing: number, alt: number) {
  const a = ((bearing - VIEW.facing) * Math.PI) / 180;
  const e = (alt * Math.PI) / 180;
  const h = [0, 1, 2].map((i) => fwd[i] * Math.cos(a) + right[i] * Math.sin(a));
  return [h[0] * Math.cos(e), Math.sin(e), h[2] * Math.cos(e)];
}

/** Shadows follow the sun while it's up (or just below), then the moon. */
function keyOf(st: SkyState) {
  return st.sunAlt > TH.moonShadowsBelow
    ? { dir: dirOf(st.sunBearing, Math.max(st.sunAlt, 3)), moon: false }
    : { dir: dirOf(st.moonBearing, Math.max(st.moonAlt, 5)), moon: true };
}

export function createSkyLight(sky: Sky) {
  const mood = createMood(sky.state);
  const seed = Math.random() * 100; // each visit, the lights pick new moments
  let st = sky.state;
  let key = keyOf(st);

  /** Recalculated now and then, eased every frame. */
  function update(dt: number) {
    st = sky.update();
    mood.update(st, dt);
    key = keyOf(st);
  }

  /** Everything both the reflection and scene passes need about the sky. keyIsMoon: what the stored shadows were made for. */
  function uniforms(set: Setter, keyIsMoon: boolean) {
    const m = mood.mood;
    set.f3('uSkyTop', m.skyTop);
    set.f3('uSkyHorizon', m.skyHorizon);
    set.f3('uCloud', m.cloud);
    set.f3('uSunGlow', m.sunGlow);
    set.f3('uHaze', m.haze);
    set.f1('uHazeDensity', m.hazeDensity);
    set.f3('uAmbient', m.ambient);
    set.f3('uKey', m.key);
    const night = 1 - smoothstep(TH.nightFrom, TH.nightTo, st.sunAlt);
    const moonUp = smoothstep(0, 20, st.moonAlt);
    set.f3('uMoonKey', TUNING.sky.moonLight.map((v) => v * st.moonLit * moonUp * night));
    set.f3('uSunDir', dirOf(st.sunBearing, Math.max(st.sunAlt, 3)));
    set.f3('uSunSky', dirOf(st.sunBearing, st.sunAlt));
    set.f3('uMoonDir', dirOf(st.moonBearing, Math.max(st.moonAlt, 0.5)));
    set.f1('uKeyIsMoon', keyIsMoon ? 1 : 0);
    const moonShow = smoothstep(-1, 3, st.moonAlt) * (1 - 0.8 * smoothstep(-4, 8, st.sunAlt));
    set.f4('uMoon', st.moonLit, st.moonLitAngle, moonShow, 0);
    set.f1('uSunAlt', st.sunAlt);
    set.f1('uAltRate', st.altPerSecond);
    set.f1('uRising', st.rising ? 1 : 0);
    set.f1('uClock', st.clock);
    set.f1('uClockRate', st.hoursPerSecond);
    set.f1('uSeed', seed);
  }

  /** Lines for the debug readout. */
  function debugLines() {
    const st = sky.state;
    const f1 = (v: number) => v.toFixed(1);
    // A rough share of lights on, from the same rules the shader uses (TUNING.street.lights).
    const dark = st.rising
      ? clamp01((L.offTo - st.sunAlt) / (L.offTo - L.offFrom))
      : clamp01((L.onFrom - st.sunAlt) / (L.onFrom - L.onTo));
    const nc = st.clock < 12 ? st.clock + 24 : st.clock;
    const asleep = clamp01((nc - L.sleepFrom) / L.sleepSpread) * (1 - L.wakeShare * clamp01((nc - L.wakeFrom) / L.wakeSpread));
    const mins = Math.floor(st.clock * 60 + 1e-6);
    const hh = Math.floor(mins / 60) % 24;
    const mm = mins % 60;
    const ph = st.moonPhase;
    const phaseName = ph < 0.03 || ph > 0.97 ? 'new' : ph < 0.22 ? 'waxing crescent' : ph < 0.28 ? 'first quarter' : ph < 0.47 ? 'waxing gibbous'
      : ph < 0.53 ? 'full' : ph < 0.72 ? 'waning gibbous' : ph < 0.78 ? 'last quarter' : 'waning crescent';
    return [
      `sky      ${st.zone}  ${st.lat === null ? 'no place: clock-only sun' : `~${f1(st.lat)}, ${f1(st.lng!)}`}  ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}${sky.speed !== 1 ? `  x${sky.speed}` : ''}`,
      `sun      ${f1(st.sunAlt)}° up, bearing ${Math.round(st.sunBearing)}°, ${st.rising ? 'rising' : 'setting'}`,
      `moon     ${f1(st.moonAlt)}° up, bearing ${Math.round(st.moonBearing)}°, ${phaseName}, ${Math.round(st.moonLit * 100)}% lit`,
      `mood     ${mood.describe(st)}`,
      `lights   lamps ~${Math.round(dark * (1 - L.lampsOut) * 100)}%, windows ~${Math.round(dark * L.windowsLit * (1 - L.sleepShare * asleep) * 100)}% (estimate)`,
    ];
  }

  return {
    update,
    uniforms,
    debugLines,
    /** The light the shadows should follow right now. */
    get key() { return key; },
    get mood() { return mood.mood; },
  };
}
