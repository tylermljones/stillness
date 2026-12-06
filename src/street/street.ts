// The street through the window: a cel-shaded rainy evening, built as a real
// 3D scene in a shader (see shaders.ts), seen through a fogged sash window.
// Moving wipes the glass clear; stillness lets the fog creep back at about
// the pace the music settles. Stirring brings heavier, slanting rain.
//
// Loading is spread out so the page never freezes: the window frame shows at
// once with dark fogged glass; the heavy shaders compile in the background;
// the street is built in strips sized to fit each frame; then it fades in.
//
// This file wires the parts together and runs the passes in order:
//   gl.ts         shader programs, textures, the buffers a street is built into
//   fog.ts        the fog on the glass, and wiping it
//   traffic.ts    the passing car and walker
//   cues.ts       the music's small effects on the street
//   sky-light.ts  the real sky, as the shaders see it
//   sill-clock.ts the clock on the window sill
//
// Returns null if the device clearly can't do it. If the shaders later fail
// to compile, onFail is called so the caller can switch to something else.

import type { StirState } from '../energy.ts';
import { TUNING } from '../tuning.ts';
import { smoothstep } from '../maths.ts';
import type { Sky } from '../sky/sky.ts';
import { BUILD, GLASS, REFLECT, SCENE } from './shaders.ts';
import { createGl, type Program, type Target } from './gl.ts';
import { createFog } from './fog.ts';
import { createTraffic } from './traffic.ts';
import { createCues } from './cues.ts';
import { createSkyLight } from './sky-light.ts';
import { createSillClock } from './sill-clock.ts';

const T = TUNING.street;

/** Loading and speed, for the debug readout. Times are seconds since the page started. */
export interface StreetStats {
  /** When each big shader finished compiling, or null while it's still going. */
  compiled: { build: number | null; reflect: number | null; scene: number | null };
  /** When the first (soft) picture showed, and when the full-size street was done. */
  firstPicture: number | null;
  readySeconds: number | null;
  /** The slowest frame while loading, in milliseconds. */
  worstFrameMs: number;
  /** Frames per second, smoothed. */
  fps: number;
  /** Rows of the street built per frame at the moment. */
  stripRows: number;
}

export interface StreetOptions {
  /** The visitor's sky (see sky/sky.ts). */
  sky: Sky;
  /** Called if the shaders fail to compile after all. */
  onFail: () => void;
  /** No fog on the glass, for judging the street itself. */
  clear?: boolean;
  /** Park the car and walker in view, for checking how they look. */
  cast?: boolean;
}

export function createStreet(canvas: HTMLCanvasElement, { sky, onFail, clear = false, cast = false }: StreetOptions) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false });
  if (!gl) return null;
  // The build pass stores positions and normals, so it needs float buffers.
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stats: StreetStats = {
    compiled: { build: null, reflect: null, scene: null },
    firstPicture: null,
    readySeconds: null,
    worstFrameMs: 0,
    fps: 60,
    stripRows: T.stripRowsStart,
  };
  const since = () => performance.now() / 1000; // page start is 0
  const { startProgram, tex, bindTex, makeTarget, dropTarget } = createGl(gl);

  // --- Programs ---
  // The glass is small and quick: it shows the window straight away.
  const glass = startProgram(GLASS);
  if (!glass.ok()) return null;
  let build: Program | null = null;
  let reflect: Program | null = null;
  let scene: Program | null = null;
  // start: nothing yet. compiling: waiting for the build shader. building: a street is being
  // built (the scene shaders may still be compiling). ready: built and idle. failed: give up.
  let phase: 'start' | 'compiling' | 'building' | 'ready' | 'failed' = 'start';
  let canDraw = false; // the scene and reflection shaders are compiled and fine
  gl.bindVertexArray(gl.createVertexArray());

  // --- The parts ---
  const skyLight = createSkyLight(sky);
  const fog = createFog(gl, canvas);
  const traffic = createTraffic({ reduceMotion, cast });
  const cues = createCues(sky);
  const sillClock = createSillClock(sky);

  // --- Buffers ---
  // The street on screen (front), and the one being built (back). On a resize
  // the old picture stays up, stretched, until the new one is finished.
  let front: Target | null = null;
  let back: Target | null = null;
  let buildY = 0; // rows of the back target built so far, from the top
  let wantW = 0;
  let wantH = 0;
  const blank = tex(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);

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
    fog.resize();
  }

  /** Start building a street in the background. scale: a fraction of full size (the quick first picture). */
  function startBuild(scale = 1) {
    if (back) dropTarget(back);
    back = makeTarget(Math.max(1, Math.round(wantW * scale)), Math.max(1, Math.round(wantH * scale)), skyLight.key);
    buildY = 0;
    if (phase === 'ready') phase = 'building';
  }

  resize();
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 250);
  });

  // --- Loading ---
  let holdUntil = 0;
  let reveal = 0; // 0 dark fogged glass .. 1 the street showing

  /** Pause building for a moment (while the audio starts up). */
  function hold(seconds: number) {
    holdUntil = performance.now() + seconds * 1000;
  }

  /** Note when each shader finishes compiling; give up if one fails. False once failed. */
  function poll() {
    const c = stats.compiled;
    for (const [name, prog] of [['build', build], ['reflect', reflect], ['scene', scene]] as const) {
      if (c[name] !== null || !prog || !prog.ready()) continue;
      if (!prog.ok()) {
        phase = 'failed';
        onFail();
        return false;
      }
      c[name] = since();
    }
    canDraw = c.reflect !== null && c.scene !== null;
    return true;
  }

  let stripScale = 1; // eases down while frames are slow, back up while quick

  function load(dt: number) {
    if (phase === 'start') {
      // Leave the first frame alone so the page and intro paint, then start compiling.
      build = startProgram(BUILD);
      reflect = startProgram(REFLECT);
      scene = startProgram(SCENE);
      phase = 'compiling';
      return;
    }
    if (phase === 'failed' || !poll()) return;
    if (phase === 'compiling') {
      // Start building as soon as the build shader is ready; the others carry on compiling.
      if (stats.compiled.build === null) return;
      phase = 'building';
      startBuild(T.firstBuildScale);
      return;
    }
    if (phase !== 'building' || !back || performance.now() < holdUntil) return;
    // A strip of about stripPixels pixels, fewer while frames are slow.
    if (dt > 1 / 40) stripScale = Math.max(0.1, stripScale * 0.6);
    else if (dt < 1 / 50) stripScale = Math.min(1, stripScale * 1.15);
    stats.stripRows = Math.max(T.stripRowsMin, Math.round((T.stripPixels / back.w) * stripScale));
    const rows = Math.min(stats.stripRows, back.h - buildY);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, back.gFbo);
    gl!.viewport(0, 0, back.w, back.h);
    gl!.enable(gl!.SCISSOR_TEST);
    gl!.scissor(0, back.h - buildY - rows, back.w, rows); // top down
    gl!.useProgram(build!.p);
    build!.set.f2('uRes', back.w, back.h);
    build!.set.f3('uBuildKey', back.key);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    gl!.disable(gl!.SCISSOR_TEST);
    buildY += rows;
    if (buildY >= back.h) {
      if (front) dropTarget(front);
      front = back;
      back = null;
      phase = 'ready';
      // The quick soft picture is up: now build the full-size one behind it.
      if (front.w < wantW || front.h < wantH) startBuild();
      else stats.readySeconds ??= since();
    }
  }

  // --- Drawing ---
  let time = 0;
  let rain = T.rainSettled;
  let slant = 0;
  let fall = 0; // the rain's fall so far: speeds up with a gust, never goes back
  let glassy = 0; // settled: calmer, shinier puddles, fewer cars

  function draw(s: StirState, dt: number) {
    time += reduceMotion ? dt * 0.3 : dt;
    fog.update(dt, s.shake);
    traffic.update(dt, glassy);
    glassy += (smoothstep(0.4, 0.05, s.energy) - glassy) * Math.min(1, dt / 4);
    cues.update(time, dt);
    const target = T.rainSettled + (T.rainStirred - T.rainSettled) * s.energy;
    rain += (target - rain) * Math.min(1, dt / 3);
    slant += (s.gust * T.rainSlant * Math.sign(s.vx || s.shakeVx || 1) - slant) * Math.min(1, dt / 1.5);
    fall = (fall + (reduceMotion ? dt * 0.3 : dt) * (1 + Math.abs(slant))) % 10000;

    if (dt > 0) stats.fps += (1 / dt - stats.fps) * 0.05;
    if (stats.readySeconds === null && phase !== 'start') stats.worstFrameMs = Math.max(stats.worstFrameMs, dt * 1000);

    skyLight.update(dt);
    const mood = skyLight.mood;
    // Once a street is up and nothing is building, rebuild the shadows when the sun or moon has moved.
    if (phase === 'ready' && front) {
      const key = skyLight.key;
      const d = key.dir.reduce((a, v, i) => a + v * front!.key[i], 0);
      if (key.moon !== front.keyIsMoon || d < Math.cos((TUNING.sky.shadowDegrees * Math.PI) / 180)) startBuild();
    }

    // 1. Build the street, a strip at a time, until it's done.
    load(dt);
    if (front && canDraw) reveal = Math.min(1, reveal + dt / T.revealSeconds);

    // 2. What moves.
    if (front && canDraw && scene && reflect) {
      stats.firstPicture ??= since();
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, front.reflFbo);
      gl!.viewport(0, 0, Math.ceil(front.w / 2), Math.ceil(front.h / 2));
      gl!.useProgram(reflect.p);
      reflect.set.f2('uRes', front.w, front.h);
      skyLight.uniforms(reflect.set, front.keyIsMoon);
      cues.uniforms(reflect.set);
      ['uNormal', 'uPos', 'uRefl'].forEach((n, i) => bindTex(reflect!, n, i, front!.g[i + 1]));
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);

      const u = scene.set;
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, front.sceneFbo);
      gl!.viewport(0, 0, front.w, front.h);
      gl!.useProgram(scene.p);
      u.f2('uRes', front.w, front.h);
      u.f1('uTime', time);
      u.f1('uRain', Math.min(1, rain * mood.rain));
      u.f1('uExposure', mood.exposure);
      skyLight.uniforms(u, front.keyIsMoon);
      cues.uniforms(u);
      u.f1('uBreath', cues.breath);
      u.f1('uAirGlow', mood.airGlow);
      u.f1('uGlassy', glassy);
      u.f1('uSlant', reduceMotion ? 0 : slant);
      u.f1('uFall', fall);
      const { car, walker } = traffic;
      u.f4('uCar', car.x, car.z, car.dir, car.on ? 1 : 0);
      u.f3('uCarCol', car.colour);
      u.f4('uWalker', walker.x, walker.z, walker.dir, walker.on ? 1 : 0);
      u.f3('uWalkerCol', walker.colour);
      ['uShadow', 'uNormal', 'uPos'].forEach((n, i) => bindTex(scene!, n, i, front!.g[i]));
      bindTex(scene, 'uReflCol', 3, front.refl);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      gl!.bindTexture(gl!.TEXTURE_2D, front.scene);
      gl!.generateMipmap(gl!.TEXTURE_2D);
    }

    // 3. The glass and the window frame.
    const g = glass.set;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.viewport(0, 0, canvas.width, canvas.height);
    gl!.useProgram(glass.p);
    g.f2('uRes', canvas.width, canvas.height);
    g.f1('uTime', time);
    g.f1('uThick', clear ? 0 : T.fogThickness);
    g.f1('uGrain', mood.grain);
    g.f1('uHalo', mood.halo);
    g.f1('uRoom', mood.room);
    g.f3('uFogTint', mood.fogTint);
    g.f1('uMotion', reduceMotion ? 0.2 : 1);
    g.f1('uReveal', reveal * reveal * (3 - 2 * reveal));
    sillClock.uniforms(g);
    cues.glassUniforms(g);
    bindTex(glass, 'uScene', 0, front?.scene ?? blank);
    bindTex(glass, 'uFog', 1, fog.texture);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }

  /** Lines for the debug readout (press D). */
  function debug() {
    const c = stats.compiled;
    const t = (v: number | null) => (v === null ? '...' : `${v.toFixed(1)} s`);
    return [
      ...skyLight.debugLines(),
      cues.debugLine(glassy),
      `street   ${stats.readySeconds === null ? 'building' : `built in ${stats.readySeconds.toFixed(1)} s`}${phase === 'building' && stats.readySeconds !== null ? ', updating shadows' : ''}  ${Math.round(stats.fps)} fps`,
      `loading  compiled ${t(c.build)} build, ${t(c.reflect)} reflect, ${t(c.scene)} scene; first picture ${t(stats.firstPicture)}, full ${t(stats.readySeconds)}; worst frame ${Math.round(stats.worstFrameMs)} ms`,
    ];
  }

  return { draw, hold, stats, debug, music: cues.music };
}
