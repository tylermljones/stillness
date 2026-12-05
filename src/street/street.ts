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
import { BUILD, GLASS, SCENE, VERT } from './shaders.ts';

const T = TUNING.street;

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
    return { w, h, g, gFbo, scene, sceneFbo };
  }
  function dropTarget(t: Target) {
    t.g.forEach((x) => gl!.deleteTexture(x));
    gl!.deleteTexture(t.scene);
    gl!.deleteFramebuffer(t.gFbo);
    gl!.deleteFramebuffer(t.sceneFbo);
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

  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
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
      car.wait = T.carGapMin + Math.random() * (T.carGapMax - T.carGapMin);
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
      walker.wait = T.walkGapMin + Math.random() * (T.walkGapMax - T.walkGapMin);
    }
  }

  // /?street&cast: park the car and the walker in view and hold them still, for checking how they look.
  if (look.has('cast')) {
    Object.assign(car, { on: true, x: 22, z: 8.6, dir: -1 });
    Object.assign(walker, { on: true, x: 16, z: 4.2, dir: 1 });
  }
  const castStill = look.has('cast');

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
      scene = startProgram(SCENE);
      phase = 'compiling';
      return;
    }
    if (phase === 'compiling') {
      if (!build!.ready() || !scene!.ready()) return;
      if (!build!.ok() || !scene!.ok()) {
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
    const target = T.rainSettled + (T.rainStirred - T.rainSettled) * s.energy;
    rain += (target - rain) * Math.min(1, dt / 3);
    slant += (s.gust * T.rainSlant * Math.sign(s.vx || 1) - slant) * Math.min(1, dt / 1.5);

    if (dt > 0) stats.fps += (1 / dt - stats.fps) * 0.05;

    // 1. Build the street, a strip at a time, until it's done.
    load(dt);
    if (front) reveal = Math.min(1, reveal + dt / T.revealSeconds);

    // 2. What moves.
    if (front && scene) {
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, front.sceneFbo);
    gl!.viewport(0, 0, front.w, front.h);
    gl!.useProgram(scene.p);
    gl!.uniform2f(scene.u('uRes'), front.w, front.h);
    gl!.uniform1f(scene.u('uTime'), time);
    gl!.uniform1f(scene.u('uRain'), rain);
    gl!.uniform1f(scene.u('uSlant'), reduceMotion ? 0 : slant);
    gl!.uniform4f(scene.u('uCar'), car.x, car.z, car.dir, car.on ? 1 : 0);
    gl!.uniform3fv(scene.u('uCarCol'), car.colour);
    gl!.uniform4f(scene.u('uWalker'), walker.x, walker.z, walker.dir, walker.on ? 1 : 0);
    gl!.uniform3fv(scene.u('uWalkerCol'), walker.colour);
    ['uColour', 'uNormal', 'uPos', 'uRefl'].forEach((n, i) => bindTex(scene!, n, i, front!.g[i]));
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
    gl!.uniform1f(glass.u('uGrain'), T.grain);
    gl!.uniform1f(glass.u('uMotion'), reduceMotion ? 0.2 : 1);
    gl!.uniform1f(glass.u('uReveal'), reveal * reveal * (3 - 2 * reveal));
    bindTex(glass, 'uScene', 0, front?.scene ?? blank);
    bindTex(glass, 'uFog', 1, fogTex);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }

  return { draw, hold, stats };
}
