import './style.css';
import {
  initStrudel,
  initAudio,
  note,
  stack,
  hush,
  getAudioContext,
  getSuperdoughAudioController,
} from '@strudel/web';
// `?worker&url` makes Vite bundle the worklet as its own file and give us its address.
import stretchWorkletUrl from './stretch-worklet.ts?worker&url';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const enterBtn = $<HTMLButtonElement>('enter');
const errorEl = $<HTMLParagraphElement>('error');
const controls = $<HTMLElement>('controls');
const stretchIn = $<HTMLInputElement>('stretch');
const stretchOut = $<HTMLOutputElement>('stretch-out');
const windowSel = $<HTMLSelectElement>('window');
const layersSel = $<HTMLSelectElement>('layers');
const toggleBtn = $<HTMLButtonElement>('toggle');
const blockEl = $('block');
const loadEl = $('load');
const dropoutsEl = $('dropouts');
const inMeter = $<HTMLMeterElement>('in-meter');
const outMeter = $<HTMLMeterElement>('out-meter');
const behindEl = $('behind');
const audioEl = $('audio');

// Synths only: no samples, nothing recorded. A slow chord bed plus a soft arpeggio.
function pattern() {
  return stack(
    note('<[c3,g3,bb3,d4] [ab2,eb3,g3,c4] [f2,c3,eb3,g3] [g2,d3,f3,bb3]>')
      .s('sawtooth')
      .lpf(900)
      .attack(0.3)
      .release(1.2)
      .gain(0.22),
    note('c5 eb5 g5 bb5 d6 bb5 g5 eb5')
      .s('triangle')
      .decay(0.18)
      .sustain(0)
      .gain(0.3),
    note('<c2 ab1 f1 g1>').s('sine').gain(0.35),
  );
}

// Slider 0..1 maps to 1x..200x on a curve, and the very top holds still.
function stretchFor(v: number) {
  return v >= 0.995 ? Infinity : Math.pow(200, v);
}

function fail(msg: string) {
  errorEl.textContent = msg;
  errorEl.hidden = false;
}

async function enter() {
  enterBtn.disabled = true;
  try {
    if (!window.isSecureContext || typeof AudioWorkletNode === 'undefined') {
      throw new Error(
        'This browser blocks AudioWorklets here. The page needs to be opened over https (or on localhost).',
      );
    }

    // iOS: play even with the silent switch on, where supported (Safari 16.4+).
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';

    // We make the audio context and hand it to Strudel. Strudel 1.4's start-up
    // closes whatever context already exists, even the one it's about to reuse,
    // so nothing may call getAudioContext() before initStrudel().
    // Resume inside the tap itself, before any await, or iOS keeps it silent.
    const ctx = new AudioContext();
    const resumed = ctx.resume();
    await Promise.all([
      resumed,
      initStrudel({ audioContext: ctx }),
      ctx.audioWorklet.addModule(stretchWorkletUrl),
    ]);
    if (getAudioContext() !== ctx) throw new Error('Strudel is using a different audio context');
    // Load Strudel's own effect worklets now rather than on the next mouse press.
    await initAudio();

    const stretch = new AudioWorkletNode(ctx, 'stretch', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    const analyser = new AnalyserNode(ctx, { fftSize: 2048 });

    // The tap: Strudel's final output normally goes straight to the speakers.
    // Unplug it and send it through our stretch instead.
    const strudelOut = getSuperdoughAudioController().output.destinationGain;
    strudelOut.disconnect();
    strudelOut.connect(stretch);
    stretch.connect(analyser);
    analyser.connect(ctx.destination);

    pattern().play();

    wireControls(stretch);
    watch(ctx, stretch, analyser);
    (window as unknown as { __stillness: unknown }).__stillness = { ctx, stretch, analyser };

    enterBtn.hidden = true;
    controls.hidden = false;
  } catch (err) {
    console.error(err);
    fail(err instanceof Error ? err.message : String(err));
    enterBtn.disabled = false;
  }
}

function wireControls(node: AudioWorkletNode) {
  const sendStretch = () => {
    const s = stretchFor(Number(stretchIn.value));
    stretchOut.textContent = s === Infinity ? 'hold' : `${s.toFixed(1)}x`;
    node.port.postMessage({ stretch: s });
  };
  stretchIn.addEventListener('input', sendStretch);
  windowSel.addEventListener('change', () =>
    node.port.postMessage({ windowSize: Number(windowSel.value) }),
  );
  layersSel.addEventListener('change', () =>
    node.port.postMessage({ layers: Number(layersSel.value) }),
  );

  let playing = true;
  toggleBtn.addEventListener('click', () => {
    playing = !playing;
    if (playing) pattern().play();
    else hush();
    toggleBtn.textContent = playing ? 'stop synths' : 'start synths';
  });

  sendStretch();
}

interface Stats {
  avgMs: number;
  maxMs: number;
  budgetMs: number;
  inRms: number;
  outRms: number;
  behindSec: number;
  recordingPaused: boolean;
  timer: string;
}

function watch(ctx: AudioContext, node: AudioWorkletNode, analyser: AnalyserNode) {
  // Peak load over the last few seconds, so a single bad block stays visible.
  let recentPeaks: number[] = [];
  const dropoutsAtStart =
    (ctx as { playbackStats?: { underrunEvents: number } }).playbackStats?.underrunEvents ?? 0;

  node.port.onmessage = (e: MessageEvent<Stats>) => {
    const s = e.data;
    recentPeaks.push(s.maxMs);
    if (recentPeaks.length > 12) recentPeaks.shift();
    const peak = Math.max(...recentPeaks);
    const peakPct = (peak / s.budgetMs) * 100;
    blockEl.textContent = `avg ${s.avgMs.toFixed(3)} ms, peak ${peak.toFixed(3)} ms (budget ${s.budgetMs.toFixed(2)} ms)`;
    loadEl.textContent = `${((s.avgMs / s.budgetMs) * 100).toFixed(0)}% avg, ${peakPct.toFixed(0)}% peak`;
    loadEl.className = peakPct > 70 ? 'bad' : peakPct > 40 ? 'warn' : 'ok';
    inMeter.value = s.inRms;
    behindEl.textContent = s.recordingPaused
      ? `${s.behindSec.toFixed(1)} s back, recording paused to protect the hold`
      : `${s.behindSec.toFixed(1)} s behind the newest sound`;
    // Chrome counts real audio dropouts for us. Other browsers: listen for crackles.
    const stats = (ctx as { playbackStats?: { underrunEvents: number; underrunDuration: number } })
      .playbackStats;
    if (stats) {
      const n = stats.underrunEvents - dropoutsAtStart;
      dropoutsEl.textContent = `${n} since enter (${(stats.underrunDuration * 1000).toFixed(0)} ms total)`;
      dropoutsEl.className = n > 0 ? 'bad' : 'ok';
    } else {
      dropoutsEl.textContent = 'not reported here, listen for crackles';
    }
    audioEl.textContent = `${ctx.state}, ${ctx.sampleRate} Hz, timer: ${s.timer}`;
  };

  const buf = new Float32Array(analyser.fftSize);
  const tick = () => {
    analyser.getFloatTimeDomainData(buf);
    let sq = 0;
    for (const v of buf) sq += v * v;
    outMeter.value = Math.sqrt(sq / buf.length);
    requestAnimationFrame(tick);
  };
  tick();
}

enterBtn.addEventListener('click', enter);
