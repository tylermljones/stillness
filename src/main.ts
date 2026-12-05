// stillness: stir the field to wake the sound; stop, and it settles.

import './field.css';
import { startEngine, type StretchStats } from './audio/engine.ts';
import { createMix } from './audio/mix.ts';
import { loadPercent, meterLevel } from './audio/stats.ts';
import { createStir } from './energy.ts';
import { createField } from './field.ts';
import { live, updateMapping } from './mapping.ts';
import { createHarmony, type Harmony } from './harmony.ts';
import { startConductor } from './conductor.ts';
import { startHits } from './hits.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('field');
const intro = $('intro');
const enterBtn = $<HTMLButtonElement>('enter');
const errorEl = $('error');
const debugEl = $('debug');

const stir = createStir(canvas);
const field = createField(canvas);

async function enter() {
  enterBtn.disabled = true;
  try {
    const engine = await startEngine();
    const { ctx, stretch } = engine;
    const harmony = createHarmony();
    const mix = createMix(engine, harmony);

    const hits: number[] = [];
    const notes: number[] = [];
    startHits(ctx, harmony, () => hits.push(performance.now()));
    startConductor(ctx, harmony, (when) => notes.push(when));

    let stats: StretchStats | null = null;
    stretch.port.onmessage = (e: MessageEvent<StretchStats>) => (stats = e.data);
    const meterBuf = new Float32Array(mix.meter.fftSize);

    audioFrame = (dt, now) => {
      harmony.update(dt, stir.state.energy);
      updateMapping(stir.state);
      mix.update(dt, now);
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
  ].join('\n');
}

// One loop drives the stir, the sound settings and the visuals.
let audioFrame: ((dt: number, now: number) => void) | null = null;
let prev = performance.now();
function frame(now: number) {
  const dt = (now - prev) / 1000;
  prev = now;
  stir.update(dt);
  audioFrame?.(Math.min(dt, 0.1), now);
  field.draw(stir.state, Math.min(dt, 0.1));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Debug readout: press D, or tap with three fingers.
const toggleDebug = () => (debugEl.hidden = !debugEl.hidden);
window.addEventListener('keydown', (e) => {
  if (e.key === 'd' || e.key === 'D') toggleDebug();
});
canvas.addEventListener('touchstart', (e) => {
  if (e.touches.length === 3) toggleDebug();
});

enterBtn.addEventListener('click', enter);
