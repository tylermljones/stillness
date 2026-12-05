// stillness: stir the field to wake the sound; stop, and it settles.

import './field.css';
import { startEngine, type StretchStats } from './audio/engine.ts';
import { createWind } from './audio/wind.ts';
import { createStir } from './energy.ts';
import { createField } from './field.ts';
import { live, updateMapping } from './mapping.ts';
import { piece } from './patterns.ts';
import { startHits } from './hits.ts';
import { TUNING as T } from './tuning.ts';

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
    const { ctx, strudelOut, stretch } = await startEngine();

    //  Strudel ─┬─ dry ───────────────┐
    //           └─ stretch ─ wet ─────┤
    //  wind ──────────────────────────┼─ master ─ limiter ─ meter ─ speakers
    const dry = new GainNode(ctx, { gain: 0 });
    const wet = new GainNode(ctx, { gain: 0 });
    const master = new GainNode(ctx, { gain: 0 });
    const limiter = new DynamicsCompressorNode(ctx, {
      threshold: -6,
      knee: 6,
      ratio: 12,
      attack: 0.003,
      release: 0.25,
    });
    const meter = new AnalyserNode(ctx, { fftSize: 1024 });
    const wind = createWind(ctx);

    strudelOut.connect(dry).connect(master);
    strudelOut.connect(stretch).connect(wet).connect(master);
    wind.output.connect(master);
    master.connect(limiter).connect(meter).connect(ctx.destination);

    // Fade in gently rather than starting with a thump.
    master.gain.setTargetAtTime(T.masterLevel, ctx.currentTime, 1.2);

    stretch.port.postMessage({ windowSize: T.stretchSlice, layers: T.stretchLayers });
    piece().slow(T.tempoDivide).play();
    startHits(ctx);

    let stats: StretchStats | null = null;
    stretch.port.onmessage = (e: MessageEvent<StretchStats>) => (stats = e.data);

    let lastStretch = 0;
    let lastSent = 0;
    const meterBuf = new Float32Array(meter.fftSize);

    audioFrame = (dt, now) => {
      updateMapping(stir.state);

      // Equal-power blend, so the level doesn't dip in the middle.
      const t = ctx.currentTime;
      dry.gain.setTargetAtTime(Math.sin((live.dry * Math.PI) / 2), t, 0.4);
      wet.gain.setTargetAtTime(Math.cos((live.dry * Math.PI) / 2), t, 0.4);
      wind.set(live.windFreq, live.windGain, live.windPan, dt);

      // The stretch only needs an update when it has changed by a few percent.
      if (now - lastSent > 50 && Math.abs(Math.log(live.stretch / (lastStretch || 1))) > 0.02) {
        stretch.port.postMessage({ stretch: live.stretch });
        lastStretch = live.stretch;
        lastSent = now;
      }

      if (!debugEl.hidden) {
        meter.getFloatTimeDomainData(meterBuf);
        let sq = 0;
        for (const v of meterBuf) sq += v * v;
        debugEl.textContent = debugText(Math.sqrt(sq / meterBuf.length), stats, ctx);
      }
    };

    (window as unknown as { __stillness: unknown }).__stillness = { ctx, stir: stir.state, live };
    intro.hidden = true;
  } catch (err) {
    console.error(err);
    errorEl.textContent = err instanceof Error ? err.message : String(err);
    errorEl.hidden = false;
    enterBtn.disabled = false;
  }
}

function debugText(out: number, s: StretchStats | null, ctx: AudioContext) {
  const st = stir.state;
  const f = (v: number) => v.toFixed(2);
  return [
    `energy   ${f(st.energy)}   settle ${Math.round(st.settle * 100)}%`,
    `gust     ${f(st.gust)}`,
    `where    x ${f(st.x)}  y ${f(st.y)}`,
    `axes     wind ${f(live.axes.windLevel)}  chords ${f(live.axes.chordFilter)}  tone ${f(live.axes.windTone)}  arp ${f(live.axes.arpDensity)}  drone ${f(live.axes.droneLevel)}`,
    `chords   ${Math.round(live.chordLpf)} Hz   arp ${f(live.arpChance)}   drone ${f(live.droneGain)}`,
    `stretch  ${live.stretch.toFixed(1)}x`,
    `dry/wet  ${f(live.dry)} / ${f(1 - live.dry)}`,
    `wind     ${Math.round(live.windFreq)} Hz, ${f(live.windGain)}`,
    `output   ${out.toFixed(3)}`,
    s
      ? `load     ${((s.avgMs / s.budgetMs) * 100).toFixed(0)}% avg, ${((s.maxMs / s.budgetMs) * 100).toFixed(0)}% peak (${s.timer})`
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
