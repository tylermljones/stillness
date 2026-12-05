// Live paulstretch-style stretch, running on the audio thread.
//
// Everything that comes in is kept in a short rolling recording. Each
// "layer" has its own playhead into that recording. For every slice it reads
// one window of audio, keeps the loudness of each frequency, throws away the
// timing (randomises the phases) and blends the slices back together. When
// the playhead moves slower than real time, the sound melts into a haze; when
// it stops, the sound holds.
//
// The stretch stays close to live. A layer may drift a few seconds behind
// (MAX_LAG_SECONDS); when it reaches its limit it jumps back to now. Each layer
// picks a fresh random limit after every jump, so they refresh at different
// moments and the haze keeps evolving instead of lurching.
//
// Hold freezes the current moment: each layer keeps the loudness of every
// frequency from one slice and keeps re-randomising it. It no longer reads the
// recording at all, which also skips half the maths while holding.
//
// Stereo: each layer sits at its own place left to right (spread evenly, so
// with 3 layers: left, centre, right). How far apart they sit (`width`) is set
// by the page and grows as the stretch deepens, so the haze opens out wide.
//
// The FFT work for each slice is spread across many small audio blocks rather
// than done all at once, so no single block is much heavier than the others.
// Phones care about the worst block, not the average.

// Minimal declarations for the worklet scope, which TypeScript's DOM lib lacks.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, ctor: unknown): void;

const RING_SECONDS = 10;
const BLOCK = 128;
// Furthest a layer may fall behind live before it jumps back to now.
const MAX_LAG_SECONDS = 6;
// Layers sit this far apart, so they thicken the sound rather than echo.
const LAYER_SPACING_SECONDS = 0.1;

class FFT {
  readonly size: number;
  readonly stages: number;
  readonly cos: Float32Array;
  readonly sin: Float32Array;
  readonly rev: Uint32Array;

  constructor(size: number) {
    this.size = size;
    this.stages = Math.log2(size);
    this.cos = new Float32Array(size / 2);
    this.sin = new Float32Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((2 * Math.PI * i) / size);
    }
    this.rev = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < this.stages; b++) r |= ((i >> b) & 1) << (this.stages - 1 - b);
      this.rev[i] = r;
    }
  }

  bitReverse(re: Float32Array, im: Float32Array) {
    const rev = this.rev;
    for (let i = 0; i < this.size; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
  }

  // One butterfly pass. Running all `stages` passes after bitReverse is a full
  // FFT; splitting them up is what lets us spread the cost across blocks.
  stage(re: Float32Array, im: Float32Array, s: number, inverse: boolean) {
    const n = this.size;
    const len = 2 << s;
    const half = len >> 1;
    const step = n / len;
    const sign = inverse ? -1 : 1;
    for (let i = 0; i < n; i += len) {
      for (let j = 0; j < half; j++) {
        const wr = this.cos[j * step];
        const wi = -sign * this.sin[j * step];
        const a = i + j;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

// One independent stretch voice with its own playhead.
class Layer {
  readonly n: number;
  readonly hop: number;
  playhead: number; // absolute sample position in the input stream
  private fft: FFT;
  private re: Float32Array;
  private im: Float32Array;
  private tail: Float32Array; // second half of the previous slice, waiting to be blended
  private playing: Float32Array; // the hop currently being played out
  private next: Float32Array; // the hop being computed
  private mag: Float32Array; // loudness of each frequency in the latest slice
  private held = false; // true while `mag` is a frozen snapshot for hold
  private lagLimit = 0; // this layer's current drift limit, in samples
  readonly offset: number; // how far behind live this layer sits, in samples
  readonly place: number; // where it sits left to right at full width, -1 to 1
  private readPos = 0;
  private step = 0;
  private readonly totalSteps: number;
  private readonly stepsPerBlock: number;

  constructor(fft: FFT, playhead: number, index = 0, count = 1) {
    const stagger = index / count;
    this.offset = Math.round(index * LAYER_SPACING_SECONDS * sampleRate);
    this.place = count > 1 ? -1 + (2 * index) / (count - 1) : 0;
    this.fft = fft;
    this.n = fft.size;
    this.hop = this.n / 2;
    this.playhead = playhead;
    this.re = new Float32Array(this.n);
    this.im = new Float32Array(this.n);
    this.tail = new Float32Array(this.hop);
    this.playing = new Float32Array(this.hop);
    this.next = new Float32Array(this.hop);
    this.mag = new Float32Array(this.hop);
    this.pickLagLimit();
    // grab + forward stages + randomise + reorder + inverse stages + blend
    this.totalSteps = 2 * fft.stages + 4;
    const blocksPerHop = Math.max(1, this.hop / BLOCK);
    // Leave a block of slack so the job finishes before its audio is needed.
    this.stepsPerBlock = Math.ceil(this.totalSteps / Math.max(1, blocksPerHop - 1));
    // Start layers at different points in their cycle so their heaviest steps
    // don't all land on the same block.
    this.readPos = Math.floor((stagger * this.hop) / BLOCK) * BLOCK;
    this.step = this.totalSteps;
  }

  // Between half and all of the maximum, so layers jump at different moments.
  private pickLagLimit() {
    this.lagLimit = MAX_LAG_SECONDS * sampleRate * (0.5 + 0.5 * Math.random());
  }

  get holding() {
    return this.held;
  }

  // Adds this layer's output for one block into the left and right mixes.
  render(left: Float32Array, right: Float32Array, gainL: number, gainR: number, ctx: StretchContext) {
    for (let k = 0; k < this.stepsPerBlock && this.step < this.totalSteps; k++) this.runStep(ctx);

    for (let i = 0; i < left.length; i++) {
      if (this.readPos >= this.hop) {
        // Safety net: if the job is somehow behind, finish it now.
        while (this.step < this.totalSteps) this.runStep(ctx);
        const t = this.playing; this.playing = this.next; this.next = t;
        this.readPos = 0;
        this.step = 0;
      }
      const v = this.playing[this.readPos++];
      left[i] += v * gainL;
      right[i] += v * gainR;
    }
  }

  private runStep(ctx: StretchContext) {
    const { re, im, fft, n, hop } = this;
    const L = fft.stages;
    const s = this.step++;

    if (s === 0) {
      const holding = ctx.stretch === Infinity;
      if (holding && this.held) {
        // Holding: reuse the frozen loudness, skip the grab and forward FFT.
        this.step = L + 2;
        this.randomPhases();
        return;
      }
      const live = ctx.newestStart(n) - this.offset;
      if (holding || this.held) {
        // Starting a hold freezes this moment; ending one comes back to now.
        this.playhead = live;
        this.held = false;
      } else if (live - this.playhead > (ctx.stretch <= 1 ? 0 : this.lagLimit)) {
        // Drifted too far behind: jump back to now. At 1x it never drifts on
        // its own, so it would stay however late it was; snap it to live.
        this.playhead = live;
        this.pickLagLimit();
      }
      // Grab one window of the recording at the playhead.
      const p = ctx.clampPlayhead(this.playhead, n);
      this.playhead = p;
      const ring = ctx.ring;
      const cap = ring.length;
      let idx = Math.floor(p) % cap;
      const win = ctx.analysisWindow(n);
      for (let i = 0; i < n; i++) {
        re[i] = ring[idx] * win[i];
        im[i] = 0;
        if (++idx === cap) idx = 0;
      }
      fft.bitReverse(re, im);
    } else if (s <= L) {
      fft.stage(re, im, s - 1, false);
    } else if (s === L + 1) {
      // Keep each frequency's loudness. If we're holding, this slice becomes
      // the frozen moment.
      const mag = this.mag;
      mag[0] = 0;
      for (let k = 1; k < hop; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]); // hypot is much slower
      if (ctx.stretch === Infinity) this.held = true;
      this.randomPhases();
    } else if (s === L + 2) {
      fft.bitReverse(re, im);
    } else if (s <= 2 * L + 2) {
      fft.stage(re, im, s - (L + 3), true);
    } else {
      // Blend: sine window, then add to the tail of the previous slice.
      // Random-phase slices don't line up, so a constant-power window (sine)
      // keeps the level steady where a Hann window would pulse.
      const win = ctx.synthesisWindow(n);
      const scale = (2 / n) * ctx.levelFix;
      const next = this.next;
      const tail = this.tail;
      for (let i = 0; i < hop; i++) {
        next[i] = tail[i] + re[i] * win[i] * scale;
        tail[i] = re[i + hop] * win[i + hop] * scale;
      }
      if (!this.held) this.playhead += hop / ctx.stretch;
    }
  }

  // Give each frequency its loudness from `mag` and a random phase. Only the
  // positive frequencies are kept; doubling the real part later turns that
  // back into a proper real signal.
  private randomPhases() {
    const { re, im, mag, n, hop } = this;
    re[0] = 0; im[0] = 0;
    for (let k = 1; k < hop; k++) {
      const ph = Math.random() * 6.283185307179586;
      re[k] = mag[k] * Math.cos(ph);
      im[k] = mag[k] * Math.sin(ph);
    }
    for (let k = hop; k < n; k++) { re[k] = 0; im[k] = 0; }
  }
}

interface StretchContext {
  ring: Float32Array;
  stretch: number;
  levelFix: number;
  newestStart(n: number): number;
  clampPlayhead(p: number, n: number): number;
  analysisWindow(n: number): Float32Array;
  synthesisWindow(n: number): Float32Array;
}

class StretchProcessor extends AudioWorkletProcessor implements StretchContext {
  ring = new Float32Array(Math.round(RING_SECONDS * sampleRate));
  written = 0; // total samples ever recorded
  stretch = 1;
  private width = 0; // how far apart the layers sit, 0 (mono) to 1
  private targetWidth = 0;
  // Hann analysis loses some level; this brings it back to roughly the input level.
  levelFix = 1 / Math.sqrt(0.375);
  private windowSize = 8192;
  private layerCount = 1;
  private layers: Layer[] = [];
  private ffts = new Map<number, FFT>();
  private hann = new Map<number, Float32Array>();
  private sine = new Map<number, Float32Array>();
  private mono = new Float32Array(BLOCK);
  private mixL = new Float32Array(BLOCK);
  private mixR = new Float32Array(BLOCK);

  // Stats sent to the page a few times a second.
  private now: () => number;
  private timer: string;
  private statBlocks = 0;
  private statSum = 0;
  private statMax = 0;
  private inSq = 0;
  private outSq = 0;
  private tickBlocks = 0;

  constructor() {
    super();
    // `performance` isn't exposed in every browser's audio thread. Date.now
    // only has millisecond steps, so its numbers are rough averages at best.
    const perf = (globalThis as { performance?: Performance }).performance;
    if (perf && typeof perf.now === 'function') {
      this.now = () => perf.now();
      this.timer = 'performance.now';
    } else {
      this.now = () => Date.now();
      this.timer = 'Date.now (rough)';
    }
    this.port.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (typeof m.stretch === 'number') this.stretch = m.stretch;
      if (typeof m.width === 'number') this.targetWidth = Math.min(1, Math.max(0, m.width));
      if (typeof m.windowSize === 'number' && m.windowSize !== this.windowSize) {
        this.windowSize = m.windowSize;
        this.buildLayers();
      }
      if (typeof m.layers === 'number' && m.layers !== this.layerCount) {
        this.layerCount = m.layers;
        this.buildLayers();
      }
    };
    this.buildLayers();
  }

  private buildLayers() {
    const n = this.windowSize;
    if (!this.ffts.has(n)) this.ffts.set(n, new FFT(n));
    const fft = this.ffts.get(n)!;
    const old = this.layers;
    this.layers = [];
    for (let i = 0; i < this.layerCount; i++) {
      // Keep existing playheads where we can, so changing settings doesn't
      // jump. New layers start near live, a little apart from each other.
      const p = old[i]?.playhead ?? this.newestStart(n) - i * LAYER_SPACING_SECONDS * sampleRate;
      this.layers.push(new Layer(fft, p, i, this.layerCount));
    }
  }

  // The latest position a whole window can be read from.
  newestStart(n: number) {
    return this.written - n;
  }

  clampPlayhead(p: number, n: number) {
    const newest = this.newestStart(n); // can't read audio that hasn't arrived
    const oldest = this.written - this.ring.length + BLOCK * 4; // or audio already overwritten
    if (p > newest) p = newest;
    if (p < oldest) p = oldest;
    return Math.max(0, p);
  }

  analysisWindow(n: number) {
    let w = this.hann.get(n);
    if (!w) {
      w = new Float32Array(n);
      for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
      this.hann.set(n, w);
    }
    return w;
  }

  synthesisWindow(n: number) {
    let w = this.sine.get(n);
    if (!w) {
      w = new Float32Array(n);
      for (let i = 0; i < n; i++) w[i] = Math.sin((Math.PI * i) / n);
      this.sine.set(n, w);
    }
    return w;
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const t0 = this.now();

    // 1. Record: mix the input to mono and append it to the rolling recording.
    const input = inputs[0];
    const mono = this.mono;
    const len = outputs[0][0]?.length ?? BLOCK;
    mono.fill(0);
    if (input && input.length > 0) {
      const g = 1 / input.length;
      for (const ch of input) for (let i = 0; i < len; i++) mono[i] += ch[i] * g;
    }
    const ring = this.ring;
    let w = this.written % ring.length;
    for (let i = 0; i < len; i++) {
      ring[w] = mono[i];
      this.inSq += mono[i] * mono[i];
      if (++w === ring.length) w = 0;
    }
    this.written += len;

    // 2. Stretch: sum every layer, each placed left to right (equal power, so
    // the level holds as it moves). Uncorrelated layers add up in power, hence sqrt.
    const { mixL, mixR } = this;
    mixL.fill(0);
    mixR.fill(0);
    this.width += (this.targetWidth - this.width) * 0.01; // ease, so it never jumps
    const gain = 1 / Math.sqrt(this.layers.length);
    for (const layer of this.layers) {
      const angle = ((layer.place * this.width + 1) * Math.PI) / 4;
      layer.render(mixL, mixR, gain * Math.SQRT2 * Math.cos(angle), gain * Math.SQRT2 * Math.sin(angle), this);
    }

    // 3. Out, in stereo (a mono output just gets the left).
    const out = outputs[0];
    out[0]?.set(mixL.subarray(0, len));
    out[1]?.set(mixR.subarray(0, len));
    for (let i = 0; i < len; i++) this.outSq += (mixL[i] * mixL[i] + mixR[i] * mixR[i]) / 2;

    // 4. Heartbeat. The audio thread keeps running when the tab is hidden, but
    // the page's animation timer stops, so the page uses this to keep time.
    if (++this.tickBlocks >= Math.round((0.05 * sampleRate) / BLOCK)) {
      this.tickBlocks = 0;
      this.port.postMessage('tick');
    }

    // 5. Stats.
    const dt = this.now() - t0;
    this.statSum += dt;
    if (dt > this.statMax) this.statMax = dt;
    if (++this.statBlocks >= Math.round((0.25 * sampleRate) / BLOCK)) {
      const samples = this.statBlocks * len;
      const first = this.layers[0];
      const p0 = first?.playhead ?? this.written;
      this.port.postMessage({
        avgMs: this.statSum / this.statBlocks,
        maxMs: this.statMax,
        budgetMs: (len / sampleRate) * 1000,
        inRms: Math.sqrt(this.inSq / samples),
        outRms: Math.sqrt(this.outSq / samples),
        behindSec: Math.max(0, this.written - p0) / sampleRate,
        holding: first?.holding ?? false,
        timer: this.timer,
      });
      this.statBlocks = 0;
      this.statSum = 0;
      this.statMax = 0;
      this.inSq = 0;
      this.outSq = 0;
    }
    return true;
  }
}

registerProcessor('stretch', StretchProcessor);
