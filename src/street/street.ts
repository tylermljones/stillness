// The street through the window: a cel-shaded rainy evening, built as a real
// 3D scene in a shader (see shaders.ts), seen through a fogged sash window.
// Moving wipes the glass clear; stillness lets the fog creep back at about
// the pace the music settles. Stirring brings heavier, slanting rain.
//
// Loading is spread out so the page never freezes: the window frame shows at
// once with dark fogged glass; the heavy shaders compile in the background;
// the street is built in strips sized to fit each frame; then it fades in.
//
// Returns null if the device clearly can't do it. If the shaders later fail
// to compile, onFail is called so the caller can switch to something else.

import type { StirState } from '../energy.ts';
import { TUNING } from '../tuning.ts';
import { BUILD, GLASS, REFLECT, SCENE, VERT } from './shaders.ts';
import { createSky, type SkyState } from '../sky/sky.ts';
import { createMood } from '../sky/mood.ts';
import { clamp01, rand, smoothstep } from '../maths.ts';
import { SEEN, VIEW, WIN_GROUPS } from './shared.ts';

const T = TUNING.street;
const L = T.lights;
const TH = TUNING.sky.thresholds;

export interface StreetStats {
  /** Seconds from page start until the street was built, or null while building. */
  readySeconds: number | null;
  /** Frames per second, smoothed. */
  fps: number;
  /** Rows of the street built per frame at the moment. */
  stripRows: number;
}

interface Target {
  w: number;
  h: number;
  g: WebGLTexture[];
  gFbo: WebGLFramebuffer;
  scene: WebGLTexture;
  sceneFbo: WebGLFramebuffer;
  /** Half-size: what wet surfaces reflect, coloured each frame. */
  refl: WebGLTexture;
  reflFbo: WebGLFramebuffer;
  /** The light these shadows were made for. */
  key: number[];
  keyIsMoon: boolean;
}

export function createStreet(canvas: HTMLCanvasElement, onFail: () => void) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false });
  if (!gl) return null;
  // The build pass stores positions and normals, so it needs float buffers.
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  // Lets the browser compile shaders without freezing the page, where supported.
  const parallel = gl.getExtension('KHR_parallel_shader_compile');

  // /?street&clear: no fog, for judging the street itself.
  const look = new URLSearchParams(location.search);
  const noFog = look.has('clear');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stats: StreetStats = { readySeconds: null, fps: 60, stripRows: T.stripRowsStart };

  // --- Programs ---
  // Started without waiting; checked once the browser says they're done.
  function startProgram(frag: string) {
    const make = (type: number, src: string) => {
      const sh = gl!.createShader(type)!;
      gl!.shaderSource(sh, src);
      gl!.compileShader(sh);
      return sh;
    };
    const vs = make(gl!.VERTEX_SHADER, VERT);
    const fs = make(gl!.FRAGMENT_SHADER, frag);
    const p = gl!.createProgram()!;
    gl!.attachShader(p, vs);
    gl!.attachShader(p, fs);
    gl!.linkProgram(p);
    const u = new Map<string, WebGLUniformLocation | null>();
    return {
      p,
      ready: () => !parallel || gl!.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR),
      ok: () => {
        if (gl!.getProgramParameter(p, gl!.LINK_STATUS)) return true;
        console.error('street shader:', gl!.getShaderInfoLog(fs) || gl!.getProgramInfoLog(p));
        return false;
      },
      u: (name: string) => {
        if (!u.has(name)) u.set(name, gl!.getUniformLocation(p, name));
        return u.get(name)!;
      },
    };
  }
  type Program = ReturnType<typeof startProgram>;
  // The glass is small and quick: it shows the window straight away.
  const glass = startProgram(GLASS);
  if (!glass.ok()) return null;
  let build: Program | null = null;
  let reflect: Program | null = null;
  let scene: Program | null = null;
  let phase: 'start' | 'compiling' | 'building' | 'ready' | 'failed' = 'start';
  gl.bindVertexArray(gl.createVertexArray());

  // --- Buffers ---
  const tex = (w: number, h: number, internal: number, format: number, type: number, mips = false) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mips ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };

  function makeTarget(w: number, h: number): Target {
    const g = [0, 1, 2, 3].map((i) =>
      // Positions need full float precision far away; the rest are fine at half.
      i === 2 ? tex(w, h, gl!.RGBA32F, gl!.RGBA, gl!.FLOAT) : tex(w, h, gl!.RGBA16F, gl!.RGBA, gl!.HALF_FLOAT),
    );
    const gFbo = gl!.createFramebuffer()!;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, gFbo);
    g.forEach((t, i) => gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0 + i, gl!.TEXTURE_2D, t, 0));
    gl!.drawBuffers([0, 1, 2, 3].map((i) => gl!.COLOR_ATTACHMENT0 + i));
    if (gl!.checkFramebufferStatus(gl!.FRAMEBUFFER) !== gl!.FRAMEBUFFER_COMPLETE) {
      // Some phones can't render to 32-bit float: half for positions too.
      gl!.deleteTexture(g[2]);
      g[2] = tex(w, h, gl!.RGBA16F, gl!.RGBA, gl!.HALF_FLOAT);
      gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT2, gl!.TEXTURE_2D, g[2], 0);
    }
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    const scene = tex(w, h, gl!.RGBA8, gl!.RGBA, gl!.UNSIGNED_BYTE, true);
    const sceneFbo = gl!.createFramebuffer()!;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, sceneFbo);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, scene, 0);
    const rw = Math.max(1, Math.ceil(w / 2));
    const rh = Math.max(1, Math.ceil(h / 2));
    const refl = tex(rw, rh, gl!.RGBA16F, gl!.RGBA, gl!.HALF_FLOAT);
    gl!.bindTexture(gl!.TEXTURE_2D, refl);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    const reflFbo = gl!.createFramebuffer()!;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, reflFbo);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, refl, 0);
    return { w, h, g, gFbo, scene, sceneFbo, refl, reflFbo, key: [...keyNow.dir], keyIsMoon: keyNow.moon };
  }
  function dropTarget(t: Target) {
    t.g.forEach((x) => gl!.deleteTexture(x));
    gl!.deleteTexture(t.scene);
    gl!.deleteFramebuffer(t.gFbo);
    gl!.deleteFramebuffer(t.sceneFbo);
    gl!.deleteTexture(t.refl);
    gl!.deleteFramebuffer(t.reflFbo);
  }

  // The street on screen (front), and the one being built (back). On a resize
  // the old picture stays up, stretched, until the new one is finished.
  let front: Target | null = null;
  let back: Target | null = null;
  let buildY = 0; // rows of the back target built so far, from the top
  let wantW = 0;
  let wantH = 0;
  const blank = tex(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
  const fogTex = gl.createTexture()!;

  // Fog grid: 0 fogged .. 1 just wiped.
  let gw = 0;
  let gh = 0;
  let clear = new Float32Array(0);
  let next = new Float32Array(0);
  let age = new Float32Array(0);
  let rough = new Float32Array(0);
  let bytes = new Uint8Array(0);

  function resize() {
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    const gs = Math.min(dpr, T.glassScale);
    canvas.width = Math.round(cw * gs);
    canvas.height = Math.round(ch * gs);
    let sc = Math.min(dpr, T.sceneScale);
    sc = Math.min(sc, Math.sqrt(T.sceneMaxPixels / Math.max(1, cw * ch)));
    wantW = Math.max(1, Math.round(cw * sc));
    wantH = Math.max(1, Math.round(ch * sc));
    const have = back ?? front;
    if (phase !== 'start' && phase !== 'compiling' && (!have || have.w !== wantW || have.h !== wantH)) startBuild();
    // Fog grid, keeping roughly what was wiped.
    const ngw = Math.max(1, Math.ceil(cw / T.fogCell));
    const ngh = Math.max(1, Math.ceil(ch / T.fogCell));
    if (ngw !== gw || ngh !== gh) {
      const nc = new Float32Array(ngw * ngh);
      if (gw) for (let y = 0; y < ngh; y++) for (let x = 0; x < ngw; x++)
        nc[y * ngw + x] = clear[Math.min(gh - 1, Math.floor((y / ngh) * gh)) * gw + Math.min(gw - 1, Math.floor((x / ngw) * gw))];
      gw = ngw;
      gh = ngh;
      clear = nc;
      next = new Float32Array(gw * gh);
      age = new Float32Array(gw * gh).fill(1e6);
      rough = new Float32Array(gw * gh).map(() => Math.random());
      bytes = new Uint8Array(gw * gh);
      gl!.bindTexture(gl!.TEXTURE_2D, fogTex);
      gl!.pixelStorei(gl!.UNPACK_ALIGNMENT, 1);
      gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.R8, gw, gh, 0, gl!.RED, gl!.UNSIGNED_BYTE, bytes);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
    }
  }

  function startBuild() {
    if (back) dropTarget(back);
    back = makeTarget(wantW, wantH);
    buildY = 0;
    if (phase === 'ready') phase = 'building';
  }

  resize();
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 250);
  });

  // --- Wiping the glass ---
  const pending: number[] = [];
  let last: { x: number; y: number } | null = null;
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (last) pending.push(last.x, last.y, x, y);
    last = { x, y };
  });
  const lift = () => (last = null);
  for (const ev of ['pointerdown', 'pointerup', 'pointercancel', 'pointerleave']) canvas.addEventListener(ev, lift);

  function stamp(px: number, py: number, radius: number) {
    const cr = radius / T.fogCell;
    const cx = px / T.fogCell;
    const cy = py / T.fogCell;
    for (let y = Math.max(0, Math.floor(cy - cr)); y <= Math.min(gh - 1, Math.ceil(cy + cr)); y++) {
      for (let x = Math.max(0, Math.floor(cx - cr)); x <= Math.min(gw - 1, Math.ceil(cx + cr)); x++) {
        const i = y * gw + x;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / cr;
        if (d >= 1.15) continue;
        const v = clamp01((1.15 - d) * 2.2 - (rough[i] - 0.5) * 0.9);
        if (v > clear[i]) clear[i] = v;
        if (v > 0.3) age[i] = 0;
      }
    }
  }

  function updateFog(dt: number) {
    const md = Math.min(canvas.clientWidth, canvas.clientHeight);
    const radius = Math.max(T.brushMin, Math.min(T.brushMax, md * T.brush));
    for (let k = 0; k < pending.length; k += 4) {
      const [x0, y0, x1, y1] = [pending[k], pending[k + 1], pending[k + 2], pending[k + 3]];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (radius * 0.35)));
      for (let s = 1; s <= steps; s++) stamp(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps, radius);
    }
    pending.length = 0;
    // Fog returns: nothing for a few seconds, then it creeps back in from the edges.
    const fall = dt / T.fogTime;
    const creep = Math.min(1, dt * T.fogCreep);
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        let c = clear[i];
        age[i] += dt;
        if (c > 0 && age[i] > T.fogDelay) {
          const n = (clear[x > 0 ? i - 1 : i] + clear[x < gw - 1 ? i + 1 : i] + clear[y > 0 ? i - gw : i] + clear[y < gh - 1 ? i + gw : i]) * 0.25;
          if (n < c) c += (n - c) * creep;
          c -= fall;
        }
        next[i] = c < 0 ? 0 : c;
        bytes[i] = Math.round(next[i] * 255);
      }
    }
    [clear, next] = [next, clear];
    gl!.bindTexture(gl!.TEXTURE_2D, fogTex);
    gl!.texSubImage2D(gl!.TEXTURE_2D, 0, 0, 0, gw, gh, gl!.RED, gl!.UNSIGNED_BYTE, bytes);
  }

  // --- A car now and then ---
  const car = { on: false, x: 0, z: 0, dir: 1, colour: [0.5, 0.1, 0.08], wait: 4 + Math.random() * 8 };
  const carColours = [
    [0.5, 0.09, 0.07],
    [0.12, 0.18, 0.34],
    [0.72, 0.72, 0.7],
    [0.2, 0.22, 0.24],
    [0.62, 0.46, 0.12],
  ];
  function updateCar(dt: number) {
    if (reduceMotion) return;
    if (!car.on) {
      car.wait -= dt;
      if (car.wait > 0) return;
      car.on = true;
      car.dir = Math.random() < 0.5 ? 1 : -1;
      car.z = car.dir > 0 ? 13.4 : 8.6; // keep left
      car.x = car.dir > 0 ? -30 : 160;
      car.colour = carColours[Math.floor(Math.random() * carColours.length)];
    }
    if (castStill) return;
    car.x += car.dir * T.carSpeed * dt;
    if (car.x < -35 || car.x > 165) {
      car.on = false;
      car.wait = rand(T.carGapMin, T.carGapMax) * (1 + (T.settledCarGap - 1) * glassy);
    }
  }

  // --- Now and then someone walks past with an umbrella, on the far footpath ---
  const walker = { on: false, x: 0, z: 17.3, dir: 1, colour: [0.6, 0.1, 0.08], wait: 10 + Math.random() * 20 };
  const umbrellas = [
    [0.62, 0.1, 0.08],
    [0.75, 0.6, 0.12],
    [0.1, 0.38, 0.4],
    [0.06, 0.06, 0.08],
    [0.5, 0.42, 0.6],
  ];
  function updateWalker(dt: number) {
    if (reduceMotion) return;
    if (!walker.on) {
      walker.wait -= dt;
      if (walker.wait > 0) return;
      walker.on = true;
      walker.dir = Math.random() < 0.5 ? 1 : -1;
      // Near footpath (below the window) a bit more often than the far one.
      walker.z = Math.random() < 0.6 ? 3.4 + Math.random() * 1.6 : 17.0 + Math.random() * 0.8;
      walker.x = walker.dir > 0 ? -20 : 110;
      walker.colour = umbrellas[Math.floor(Math.random() * umbrellas.length)];
    }
    if (castStill) return;
    walker.x += walker.dir * T.walkSpeed * dt;
    if (walker.x < -15 || walker.x > 115) {
      walker.on = false;
      walker.wait = rand(T.walkGapMin, T.walkGapMax);
    }
  }

  // /?street&cast: park the car and the walker in view and hold them still, for checking how they look.
  if (look.has('cast')) {
    Object.assign(car, { on: true, x: 22, z: 8.6, dir: -1 });
    Object.assign(walker, { on: true, x: 16, z: 4.2, dir: 1 });
  }
  const castStill = look.has('cast');

  // --- The music, told to the street by main.ts once the sound has started ---
  // Chord changes flip a window or two; key changes flicker a lamp (night) or
  // darken a shop (day); the lamp glow breathes with the drone; hits set drops
  // running down the glass. All small, on purpose.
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
  let glassy = 0; // settled: calmer, shinier puddles, fewer cars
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

  function updateMusic(s: StirState, dt: number) {
    glassy += (smoothstep(0.4, 0.05, s.energy) - glassy) * Math.min(1, dt / 4);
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

  function musicUniforms(prog: Program) {
    gl!.uniform4f(prog.u('uWinFlip'), ...(flips.map((f) => f.group) as [number, number, number, number]));
    gl!.uniform4f(prog.u('uWinFade'), ...(flips.map((f) => f.fade * f.fade * (3 - 2 * f.fade)) as [number, number, number, number]));
    // A flicker: on and off unevenly, mostly off at first, catching more as it goes.
    const ft = time - flickerAt;
    const step = flickerSteps[Math.floor(ft * 10) % flickerSteps.length];
    const flick = ft >= 0 && ft < T.flickerSeconds ? (step < 0.65 - 0.4 * (ft / T.flickerSeconds) ? 0.9 : 0) : 0;
    gl!.uniform4f(prog.u('uMusicLamp'), flickerLamp[0], flickerLamp[1], flick, shopId);
    gl!.uniform1f(prog.u('uShopOff'), shopOff);
  }

  // --- The real sky ---
  const sky = createSky();
  const mood = createMood(sky.state);
  const seed = Math.random() * 100; // each visit, the lights pick new moments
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
  let keyNow = keyOf(sky.state);

  /** Everything both the reflection and scene passes need about the sky. */
  function skyUniforms(prog: Program, st: SkyState) {
    const m = mood.mood;
    const u3 = (n: string, v: number[]) => gl!.uniform3fv(prog.u(n), v);
    const u1 = (n: string, v: number) => gl!.uniform1f(prog.u(n), v);
    u3('uSkyTop', m.skyTop);
    u3('uSkyHorizon', m.skyHorizon);
    u3('uCloud', m.cloud);
    u3('uSunGlow', m.sunGlow);
    u3('uHaze', m.haze);
    u1('uHazeDensity', m.hazeDensity);
    u3('uAmbient', m.ambient);
    u3('uKey', m.key);
    const night = 1 - smoothstep(TH.nightFrom, TH.nightTo, st.sunAlt);
    const moonUp = smoothstep(0, 20, st.moonAlt);
    u3('uMoonKey', TUNING.sky.moonLight.map((v) => v * st.moonLit * moonUp * night));
    u3('uSunDir', dirOf(st.sunBearing, Math.max(st.sunAlt, 3)));
    u3('uSunSky', dirOf(st.sunBearing, st.sunAlt));
    u3('uMoonDir', dirOf(st.moonBearing, Math.max(st.moonAlt, 0.5)));
    u1('uKeyIsMoon', front?.keyIsMoon ? 1 : 0);
    const moonShow = smoothstep(-1, 3, st.moonAlt) * (1 - 0.8 * smoothstep(-4, 8, st.sunAlt));
    gl!.uniform4f(prog.u('uMoon'), st.moonLit, st.moonLitAngle, moonShow, 0);
    u1('uSunAlt', st.sunAlt);
    u1('uAltRate', st.altPerSecond);
    u1('uRising', st.rising ? 1 : 0);
    u1('uClock', st.clock);
    u1('uClockRate', st.hoursPerSecond);
    u1('uSeed', seed);
  }

  // --- Loading ---
  const born = performance.now();
  let holdUntil = 0;
  let reveal = 0; // 0 dark fogged glass .. 1 the street showing

  /** Pause building for a moment (while the audio starts up). */
  function hold(seconds: number) {
    holdUntil = performance.now() + seconds * 1000;
  }

  function load(dt: number) {
    if (phase === 'start') {
      // Leave the first frame alone so the page and intro paint, then start compiling.
      build = startProgram(BUILD);
      reflect = startProgram(REFLECT);
      scene = startProgram(SCENE);
      phase = 'compiling';
      return;
    }
    if (phase === 'compiling') {
      if (!build!.ready() || !scene!.ready() || !reflect!.ready()) return;
      if (!build!.ok() || !scene!.ok() || !reflect!.ok()) {
        phase = 'failed';
        onFail();
        return;
      }
      phase = 'building';
      startBuild();
      return;
    }
    if (phase !== 'building' || !back || performance.now() < holdUntil) return;
    // Size each strip to the frame rate: smaller if frames are slow, bigger if quick.
    if (dt > 1 / 40) stats.stripRows = Math.max(T.stripRowsMin, Math.floor(stats.stripRows * 0.6));
    else if (dt < 1 / 50) stats.stripRows = Math.min(back.h, Math.ceil(stats.stripRows * 1.4));
    const rows = Math.min(stats.stripRows, back.h - buildY);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, back.gFbo);
    gl!.viewport(0, 0, back.w, back.h);
    gl!.enable(gl!.SCISSOR_TEST);
    gl!.scissor(0, back.h - buildY - rows, back.w, rows); // top down
    gl!.useProgram(build!.p);
    gl!.uniform2f(build!.u('uRes'), back.w, back.h);
    gl!.uniform3fv(build!.u('uBuildKey'), back.key);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    gl!.disable(gl!.SCISSOR_TEST);
    buildY += rows;
    if (buildY >= back.h) {
      if (front) dropTarget(front);
      front = back;
      back = null;
      phase = 'ready';
      stats.readySeconds ??= (performance.now() - born) / 1000;
    }
  }

  // --- Drawing ---
  let time = 0;
  let rain = T.rainSettled;
  let slant = 0;
  let fall = 0; // the rain's fall so far: speeds up with a gust, never goes back
  // The clock on the sill: 12 or 24 hour, as the device shows its own clock.
  const twelve = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle?.startsWith('h1') ?? false;
  let clockReadAt = -1e9;
  let digits = [0, 0, 0, 0];
  let pm = 0;
  const bindTex = (prog: Program, name: string, unit: number, t: WebGLTexture) => {
    gl!.activeTexture(gl!.TEXTURE0 + unit);
    gl!.bindTexture(gl!.TEXTURE_2D, t);
    gl!.uniform1i(prog.u(name), unit);
  };

  function draw(s: StirState, dt: number) {
    time += reduceMotion ? dt * 0.3 : dt;
    updateFog(dt);
    updateCar(dt);
    updateWalker(dt);
    updateMusic(s, dt);
    const target = T.rainSettled + (T.rainStirred - T.rainSettled) * s.energy;
    rain += (target - rain) * Math.min(1, dt / 3);
    slant += (s.gust * T.rainSlant * Math.sign(s.vx || 1) - slant) * Math.min(1, dt / 1.5);
    fall = (fall + (reduceMotion ? dt * 0.3 : dt) * (1 + Math.abs(slant))) % 10000;

    if (dt > 0) stats.fps += (1 / dt - stats.fps) * 0.05;

    // The sky: recalculated now and then, eased every frame.
    const st = sky.update();
    mood.update(st, dt);
    keyNow = keyOf(st);
    // Once a street is up and nothing is building, rebuild the shadows when the sun or moon has moved.
    if (phase === 'ready' && front) {
      const d = keyNow.dir.reduce((a, v, i) => a + v * front!.key[i], 0);
      if (keyNow.moon !== front.keyIsMoon || d < Math.cos((TUNING.sky.shadowDegrees * Math.PI) / 180)) startBuild();
    }

    // 1. Build the street, a strip at a time, until it's done.
    load(dt);
    if (front) reveal = Math.min(1, reveal + dt / T.revealSeconds);

    // 2. What moves.
    if (front && scene && reflect) {
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, front.reflFbo);
    gl!.viewport(0, 0, Math.ceil(front.w / 2), Math.ceil(front.h / 2));
    gl!.useProgram(reflect.p);
    gl!.uniform2f(reflect.u('uRes'), front.w, front.h);
    skyUniforms(reflect, st);
    musicUniforms(reflect);
    ['uNormal', 'uPos', 'uRefl'].forEach((n, i) => bindTex(reflect!, n, i, front!.g[i + 1]));
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);

    gl!.bindFramebuffer(gl!.FRAMEBUFFER, front.sceneFbo);
    gl!.viewport(0, 0, front.w, front.h);
    gl!.useProgram(scene.p);
    gl!.uniform2f(scene.u('uRes'), front.w, front.h);
    gl!.uniform1f(scene.u('uTime'), time);
    gl!.uniform1f(scene.u('uRain'), Math.min(1, rain * mood.mood.rain));
    gl!.uniform1f(scene.u('uExposure'), mood.mood.exposure);
    skyUniforms(scene, st);
    musicUniforms(scene);
    gl!.uniform1f(scene.u('uBreath'), breath);
    gl!.uniform1f(scene.u('uAirGlow'), mood.mood.airGlow);
    gl!.uniform1f(scene.u('uGlassy'), glassy);
    gl!.uniform1f(scene.u('uSlant'), reduceMotion ? 0 : slant);
    gl!.uniform1f(scene.u('uFall'), fall);
    gl!.uniform4f(scene.u('uCar'), car.x, car.z, car.dir, car.on ? 1 : 0);
    gl!.uniform3fv(scene.u('uCarCol'), car.colour);
    gl!.uniform4f(scene.u('uWalker'), walker.x, walker.z, walker.dir, walker.on ? 1 : 0);
    gl!.uniform3fv(scene.u('uWalkerCol'), walker.colour);
    ['uShadow', 'uNormal', 'uPos'].forEach((n, i) => bindTex(scene!, n, i, front!.g[i]));
    bindTex(scene, 'uReflCol', 3, front.refl);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    gl!.bindTexture(gl!.TEXTURE_2D, front.scene);
    gl!.generateMipmap(gl!.TEXTURE_2D);
    }

    // 3. The glass and the window frame.
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.viewport(0, 0, canvas.width, canvas.height);
    gl!.useProgram(glass.p);
    gl!.uniform2f(glass.u('uRes'), canvas.width, canvas.height);
    gl!.uniform1f(glass.u('uTime'), time);
    gl!.uniform1f(glass.u('uThick'), noFog ? 0 : T.fogThickness);
    gl!.uniform1f(glass.u('uGrain'), mood.mood.grain);
    gl!.uniform1f(glass.u('uHalo'), mood.mood.halo);
    gl!.uniform1f(glass.u('uRoom'), mood.mood.room);
    gl!.uniform3fv(glass.u('uFogTint'), mood.mood.fogTint);
    gl!.uniform1f(glass.u('uMotion'), reduceMotion ? 0.2 : 1);
    gl!.uniform1f(glass.u('uReveal'), reveal * reveal * (3 - 2 * reveal));
    const realNow = performance.now();
    if (realNow - clockReadAt > 500) {
      clockReadAt = realNow;
      const mins = Math.floor(sky.clock() * 60 + 1e-6) % 1440;
      let h = Math.floor(mins / 60);
      pm = twelve && h >= 12 ? 1 : 0;
      if (twelve) h = h % 12 || 12;
      digits = [h >= 10 ? Math.floor(h / 10) : twelve ? -1 : 0, h % 10, Math.floor((mins % 60) / 10), mins % 10];
    }
    gl!.uniform4fv(glass.u('uDigits'), digits);
    gl!.uniform2f(glass.u('uClockOn'), realNow % 1000 < 500 ? 1 : 0, pm);
    gl!.uniform4fv(glass.u('uRun'), runs.flatMap((r) => [r.x, r.start, r.speed, r.on ? 1 : 0]));
    bindTex(glass, 'uScene', 0, front?.scene ?? blank);
    bindTex(glass, 'uFog', 1, fogTex);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }

  /** Lines for the debug readout (press D). */
  function debug() {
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
      `music    ${musicOn ? `${flips.filter((f) => f.on).length} windows flipped, glow ${breath.toFixed(2)}, puddles ${Math.round(glassy * 100)}% glassy${lastCue ? `, last: ${lastCue}` : ''}` : 'waiting for the sound'}`,
      `street   ${stats.readySeconds === null ? 'building' : `built in ${stats.readySeconds.toFixed(1)} s`}${phase === 'building' && front ? ', updating shadows' : ''}  ${Math.round(stats.fps)} fps`,
    ];
  }

  return { draw, hold, stats, debug, music };
}
