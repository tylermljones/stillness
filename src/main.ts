// stillness: stir the field to wake the sound; stop, and it settles.

import './field.css';
import type { StretchStats } from './audio/engine.ts';
import { openAudioContext } from './audio/context.ts';
import { createMix } from './audio/mix.ts';
import { loadPercent, meterLevel } from './audio/stats.ts';
import { createStir } from './energy.ts';
import { createShake } from './shake.ts';
import { createField } from './field.ts';
import { createStreet } from './street/street.ts';
import { createSky, skyOptionsFromUrl } from './sky/sky.ts';
import { live, updateMapping } from './mapping.ts';
import { createHarmony, type Harmony } from './harmony.ts';
import { TUNING } from './tuning.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let canvas = $<HTMLCanvasElement>('field');
const intro = $('intro');
const enterBtn = $<HTMLButtonElement>('enter');
const errorEl = $('error');
const debugEl = $('debug');

// Shaking the phone stirs it too, once the enter tap has asked for the sensor.
const shake = createShake();
let stir = createStir(canvas, shake);
// The rainy street through a window is the main view; /?stars (or a device that can't draw the street) gets the star field.
type Music = { chord(keyChanged: boolean, fade: number): void; hit(): void; drone(level: number): void };
type Visual = {
  draw: (s: typeof stir.state, dt: number) => void;
  hold?: (seconds: number) => void;
  debug?: () => string[];
  /** Loading progress, if it has any (the street does). */
  stats?: { firstPicture: number | null };
  /** Small cues from the music (the street uses them; the star field doesn't). */
  music?: Music;
};
// Test settings from the address: ?stars, and for the street ?tz= ?time= ?speed= ?clear ?cast.
const params = new URLSearchParams(location.search);
let field: Visual =
  (!params.has('stars') &&
    createStreet(canvas, {
      sky: createSky(skyOptionsFromUrl(params)),
      onFail: useStars,
      clear: params.has('clear'),
      cast: params.has('cast'),
    })) ||
  useStarsLabel(createField(canvas));

// If the street's shaders fail on this device, swap in a fresh canvas with the star field.
function useStars() {
  const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  canvas = fresh;
  stir = createStir(canvas, shake);
  canvas.addEventListener('touchstart', threeFingers);
  field = useStarsLabel(createField(canvas));
}
function useStarsLabel<V>(v: V) {
  canvas.setAttribute('aria-label', 'A dark field. Move through it to stir the sound.');
  return v;
}

// The audio code that needs Strudel is big: load it in the background once the
// street is showing (or after a few seconds), not with the page.
let audioCode: Promise<typeof import('./audio/start.ts')> | null = null;
const loadAudioCode = () => (audioCode ??= import('./audio/start.ts'));
const pageStart = performance.now();

async function enter() {
  enterBtn.disabled = true;
  try {
    // Open the audio in the tap itself, before any waiting, or phones stay silent.
    const opened = openAudioContext();
    shake.start(); // also in the tap: iPhones only ask for motion from one
    field.hold?.(2); // let the audio start cleanly before building more of the street
    const { startEngine, createConductor, createHits } = await loadAudioCode();
    const engine = await startEngine(opened);
    const { ctx, stretch } = engine;
    const harmony = createHarmony();
    const mix = createMix(engine, harmony);

    const hits: number[] = [];
    const notes: number[] = [];
    const hitter = createHits(ctx, harmony, () => {
      hits.push(performance.now());
      field.music?.hit();
    });
    harmony.onChord((c) => field.music?.chord(c.keyChanged, c.fade));
    const conductor = createConductor(ctx, harmony, (when) => notes.push(when));

    let stats: StretchStats | null = null;
    stretch.port.onmessage = (e: MessageEvent<StretchStats | 'tick'>) => {
      // The heartbeat keeps the piece moving while the tab is hidden.
      if (e.data === 'tick') {
        if (document.hidden) step(performance.now());
      } else stats = e.data;
    };
    const meterBuf = new Float32Array(mix.meter.fftSize);

    audioFrame = (dt, now) => {
      harmony.update(dt, stir.state.energy);
      updateMapping(stir.state);
      mix.update(Math.min(dt, 0.1), now);
      field.music?.drone((live.droneGain - TUNING.droneQuiet) / (TUNING.droneFull - TUNING.droneQuiet));
      conductor.tick();
      hitter.tick();
      if (!debugEl.hidden) debugEl.textContent = debugText(meterLevel(mix.meter, meterBuf), stats, ctx, harmony);
    };

    // For tests and poking around in the browser console.
    (window as unknown as { __stillness: unknown }).__stillness = { ctx, stir: stir.state, live, hits, notes, harmony, pad: mix.pad };
    intro.hidden = true;
  } catch (err) {
    console.error(err);
    errorEl.textContent = err instanceof Error ? err.message : String(err);
    errorEl.hidden = false;
    enterBtn.disabled = false;
  }
}

function debugText(out: number, s: StretchStats | null, ctx: AudioContext, h: Harmony) {
  const st = stir.state;
  const f = (v: number) => v.toFixed(2);
  return [
    `energy   ${f(st.energy)}   settle ${Math.round(st.settle * 100)}%`,
    `gust     ${f(st.gust)}`,
    `shake    ${shake.status}  ${f(st.shake)}`,
    `key      ${h.keyName}  chord ${h.chordName}  next chord ${Math.round(h.secondsToChord)} s, key ${Math.round(h.secondsToKey)} s`,
    `where    x ${f(st.x)}  y ${f(st.y)}`,
    `axes     ${Object.entries(live.axes).map(([k, v]) => `${k} ${f(v)}`).join('  ')}`,
    `chords   ${Math.round(live.chordLpf)} Hz   arp ${f(live.arpChance)}   drone ${f(live.droneGain)}`,
    `stretch  ${live.stretch.toFixed(1)}x`,
    `dry/wet  ${f(live.dry)} / ${f(1 - live.dry)}`,
    `wind     ${Math.round(live.windFreq)} Hz, ${f(live.windGain)}`,
    `output   ${out.toFixed(3)}`,
    s
      ? `load     ${loadPercent(s.avgMs, s).toFixed(0)}% avg, ${loadPercent(s.maxMs, s).toFixed(0)}% peak (${s.timer})`
      : 'load     -',
    `audio    ${ctx.state}, ${ctx.sampleRate} Hz`,
    ...(field.debug?.() ?? []),
  ].join('\n');
}

// One step moves the stir and the sound on by however much real time has
// passed. While visible it runs every animation frame; while hidden the
// browser stops those, so the audio thread's heartbeat runs it instead.
let audioFrame: ((dt: number, now: number) => void) | null = null;
let prev = performance.now();
function step(now: number) {
  const dt = (now - prev) / 1000;
  if (dt <= 0) return;
  prev = now;
  stir.update(dt);
  audioFrame?.(dt, now);
}

let prevDraw = performance.now();
function frame(now: number) {
  step(now);
  if (!audioCode && (field.stats?.firstPicture != null || now - pageStart > 3000)) void loadAudioCode();
  field.draw(stir.state, Math.min((now - prevDraw) / 1000, 0.1));
  // Before the sound starts, the readout shows just the visuals.
  if (!audioFrame && !debugEl.hidden && field.debug) debugEl.textContent = field.debug().join('\n');
  prevDraw = now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Debug readout: press D, or tap with three fingers.
const toggleDebug = () => (debugEl.hidden = !debugEl.hidden);
window.addEventListener('keydown', (e) => {
  if (e.key === 'd' || e.key === 'D') toggleDebug();
});
function threeFingers(e: TouchEvent) {
  if (e.touches.length === 3) toggleDebug();
}
canvas.addEventListener('touchstart', threeFingers);

enterBtn.addEventListener('click', enter);
