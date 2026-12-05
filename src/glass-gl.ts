// The fogged window, shader painter (a sketch, open /?glass). Same window as
// `window.ts` (fog, wiping, drips and lights all come from `glass.ts`), but
// painted on the graphics chip, one small program run for every pixel. That
// buys what the plain canvas can't afford:
// - real defocus: a fog edge cuts straight through an out-of-focus disc;
// - raindrops that act as tiny lenses, each holding a sharp, upside-down
//   view of the city behind it;
// - fine beads of condensation, a wet road that ripples when stirred, grain.
// The music runs on the main processor, so this also keeps out of its way.

import type { StirState } from './energy.ts';
import { TUNING } from './tuning.ts';
import { PALETTE, clamp01, createGlass, smooth } from './glass.ts';

const W = TUNING.window;
const MAX_LIGHTS = 64;
const MAX_DRIPS = 20;

const VERT = `
attribute vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
#define MAXL ${MAX_LIGHTS}
#define MAXD ${MAX_DRIPS}

uniform vec2 uRes;      // canvas size, device pixels
uniform vec2 uSize;     // screen size, css pixels
uniform float uScale;   // device pixels per css pixel
uniform float uTime;
uniform float uCalm;    // 1 still .. 0 stirred: how much road reflection
uniform float uUnrest;  // 0 calm .. 1 stirred: how much the reflection ripples
uniform float uHorizon; // css px
uniform float uUnit;    // shorter screen side, css px
uniform int uCount;
uniform vec4 uL[MAXL];  // light: x, y (css px), near, brightness
uniform vec3 uC[MAXL];  // light colour
uniform vec3 uD[MAXD];  // drip: x, y, radius (css px); radius 0 = none
uniform sampler2D uFog; // clearness grid, 0 fogged .. 1 wiped
uniform vec3 uFogCol;
uniform float uFogAlpha;
uniform float uReflect;
uniform float uGrain;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 17.31)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// The city behind the glass, at point p (css px). blur 0 = sharp, 1 = fully
// out of focus. Lights become discs as blur rises; below the horizon the wet
// road holds a long smear of each one.
vec3 city(vec2 p, float blur) {
  float hz = uHorizon;
  // Night sky to a faint warm glow at the horizon, then dark road.
  float t = p.y / hz;
  vec3 col = mix(vec3(0.016, 0.02, 0.04), vec3(0.06, 0.045, 0.04), smoothstep(0.4, 1.0, t));
  if (p.y > hz) col = mix(vec3(0.05, 0.035, 0.03), vec3(0.012), smoothstep(0.0, 0.25 * uSize.y, p.y - hz));

  // The road ripples while stirred.
  vec2 q = p;
  if (p.y > hz) q.x += sin(p.y * 0.09 + uTime * 3.0) * uUnrest * uUnit * 0.018
                     + sin(p.y * 0.23 - uTime * 2.1) * uUnrest * uUnit * 0.008;

  for (int i = 0; i < MAXL; i++) {
    if (i >= uCount) break;
    vec4 L = uL[i];
    vec3 c = uC[i] * L.w;
    float sr = uUnit * (0.016 + 0.03 * L.z);   // sharp glow size
    float br = uUnit * (0.012 + 0.045 * L.z);  // out-of-focus disc size
    float d = length(p - L.xy);
    if (d < br * 1.1 + sr) {
      float sharp = exp(-pow(d / (sr * 0.26), 2.0)) * 1.3 + exp(-d / (sr * 0.6)) * 0.2;
      // A camera's out-of-focus light: an even disc, a touch brighter at the rim.
      float disc = smoothstep(br, br * 0.9, d) * (0.26 + 0.14 * smoothstep(br * 0.5, br * 0.92, d));
      col += c * mix(sharp, disc, blur);
    }
    // Wet road: a tall streak below the horizon, only when still.
    if (p.y > hz && uCalm > 0.01) {
      float ry = hz + (hz - L.y) * 0.25;
      float rh = uUnit * (0.1 + 0.3 * L.z);
      float dy = q.y - ry;
      if (dy > 0.0 && dy < rh * 3.0) {
        float rw = sr * (0.18 + 0.3 * L.z) * (1.0 + 1.2 * blur);
        float dx = q.x - L.x;
        float s = exp(-dx * dx / (rw * rw)) * exp(-dy / rh) * smoothstep(0.0, rh * 0.1, dy);
        col += c * s * uReflect * 0.45 * uCalm * (1.0 - 0.5 * uUnrest);
      }
    }
  }
  return col;
}

// One layer of drops on a grid: finds the drop in this cell, if any.
// Returns (offset from centre / radius, radius) or radius 0 for none.
vec3 dropLayer(vec2 p, float cell, float seed, float density, float life) {
  vec2 id = floor(p / cell);
  vec2 h = hash2(id + seed);
  if (h.x > density) return vec3(0.0);
  float r = cell * (0.12 + 0.16 * hash(id + seed + 3.1));
  // Drops slowly come and go.
  if (life > 0.0) {
    float l = fract(uTime * life + h.y * 7.0);
    r *= smoothstep(0.0, 0.15, l) * smoothstep(1.0, 0.8, l);
  }
  vec2 centre = (id + 0.3 + 0.4 * hash2(id + seed + 9.7)) * cell;
  vec2 o = (p - centre) / max(r, 0.001);
  return dot(o, o) < 1.0 ? vec3(o, r) : vec3(0.0);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uScale;
  float clear = texture2D(uFog, p / uSize).r;
  clear = clear * clear * (3.0 - 2.0 * clear);
  float fog = 1.0 - clear;

  // Condensation isn't even: a slow, cloudy unevenness in its thickness.
  float dens = fog * (0.8 + 0.4 * noise(p * 0.012 + 3.0) * noise(p * 0.03));

  // Drops on the glass: drips running from a wipe, raindrops that come and go,
  // and fine beads of condensation where it's fogged.
  vec3 drop = vec3(0.0);
  for (int i = 0; i < MAXD; i++) {
    vec3 D = uD[i];
    if (D.z <= 0.0) continue;
    vec2 o = (p - D.xy) / (D.z * 1.6);
    if (dot(o, o) < 1.0) drop = vec3(o, D.z * 1.6);
  }
  if (drop.z == 0.0) drop = dropLayer(p, 52.0, 1.0, 0.12, 0.025);
  // Condensation beads: too small to be lenses, they just catch a little light.
  float bead = 0.0;
  if (drop.z == 0.0 && fog > 0.25) {
    vec3 b = dropLayer(p, 7.0, 5.0, 0.35, 0.0);
    if (b.z > 0.0) bead = (1.0 - length(b.xy)) * smoothstep(0.25, 0.7, fog);
  }

  vec3 col;
  if (drop.z > 0.5) {
    // A drop is a tiny lens: a sharp, upside-down, wider view of the city.
    vec2 o = drop.xy;
    float edge = length(o);
    vec2 centre = p - o * drop.z;
    vec2 look = centre - o * drop.z * 4.0;
    // What it focuses is soft-ish (it's close to the eye, the city is far).
    col = city(look, 0.55) * 1.4;
    // Light gathers in the lower half (it's coming from the city below the sky).
    col += city(centre + vec2(0.0, drop.z * 3.0), 1.0) * smoothstep(0.2, 0.9, o.y) * 0.6;
    col = mix(col, uFogCol * 1.4, 0.25);
    col *= mix(1.0, 0.55, smoothstep(0.75, 1.0, edge));             // soft rim
    col += vec3(0.95, 0.9, 0.85) * smoothstep(0.3, 0.0, length(o - vec2(-0.3, -0.38))) * 0.3; // glint
  } else {
    col = city(p, fog);
    // Fog veils the lights a little and lays its own cold haze over them.
    col = col * (1.0 - dens * 0.3) + uFogCol * dens * uFogAlpha;
    col += (uFogCol * 0.8 + col * 0.6) * bead * 0.35;
  }

  // Edges a touch darker, and film grain.
  vec2 v = p / uSize - 0.5;
  col *= 1.0 - dot(v, v) * 0.6;
  col += (hash(p + fract(uTime * 7.13) * 91.0) - 0.5) * uGrain;
  gl_FragColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader failed');
  return s;
}

/** Returns null if this browser can't run the shader (then use the canvas painter). */
export function createGlassGL(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('webgl', { antialias: false, alpha: false });
  if (!ctx) return null;
  const gl = ctx;

  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link failed');
  gl.useProgram(prog);

  // One big triangle that covers the screen.
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aLoc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(aLoc);
  gl.vertexAttribPointer(aLoc, 2, gl.FLOAT, false, 0, 0);

  const u = (name: string) => gl.getUniformLocation(prog, name);
  const U = {
    res: u('uRes'), size: u('uSize'), scale: u('uScale'), time: u('uTime'),
    calm: u('uCalm'), unrest: u('uUnrest'), horizon: u('uHorizon'), unit: u('uUnit'),
    count: u('uCount'), L: u('uL'), C: u('uC'), D: u('uD'), fog: u('uFog'),
    fogCol: u('uFogCol'), fogAlpha: u('uFogAlpha'), reflect: u('uReflect'), grain: u('uGrain'),
  };

  // The fog grid goes up as a small greyscale image each frame; the chip
  // smooths it when stretching it over the screen.
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.uniform1i(U.fog, 0);

  const glass = createGlass(canvas, MAX_LIGHTS);
  let fogBytes = new Uint8Array(0);
  let scale = 1;
  // If the device struggles, draw fewer pixels (softer, but smooth).
  let shrink = 1;
  let slowTime = 0;
  let sampleTime = 0;

  const resize = () => {
    // Pixel density, capped: soft focus doesn't need every pixel, and the
    // phone has the music to look after.
    scale = Math.min(window.devicePixelRatio || 1, W.glScale) * shrink;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    glass.resize(w, h);
    fogBytes = new Uint8Array(glass.gw * glass.gh);
  };
  resize();
  window.addEventListener('resize', resize);

  const lightData = new Float32Array(MAX_LIGHTS * 4);
  const colourData = new Float32Array(MAX_LIGHTS * 3);
  const dripData = new Float32Array(MAX_DRIPS * 3);

  /** Every couple of seconds: if frames are mostly slow, step the resolution down. */
  function watchSpeed(dt: number) {
    if (document.hidden || dt <= 0) return;
    sampleTime += dt;
    if (dt > 1 / 40) slowTime += dt;
    if (sampleTime < 2) return;
    if (slowTime / sampleTime > 0.5 && shrink > 0.4) {
      shrink *= 0.75;
      resize();
    }
    sampleTime = slowTime = 0;
  }

  function draw(s: StirState, dt: number) {
    watchSpeed(dt);
    glass.update(dt);
    const { w, h, lights, drips, clear, time } = glass;

    for (let i = 0; i < clear.length; i++) fogBytes[i] = clear[i] * 255;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, glass.gw, glass.gh, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, fogBytes);

    lights.forEach((L, i) => {
      const flick = 0.85 + 0.15 * Math.sin(time * L.flicker * 6 + L.phase);
      lightData.set([L.x * w, L.y * h, L.near, L.bright * flick], i * 4);
      const [r, g, b] = PALETTE[L.colour];
      colourData.set([r / 255, g / 255, b / 255], i * 3);
    });
    dripData.fill(0);
    drips.slice(0, MAX_DRIPS).forEach((d, i) => dripData.set([d.x, d.y, d.r], i * 3));

    const calm = smooth(clamp01(1 - s.energy * 1.4));
    const unrest = glass.reduceMotion ? 0 : Math.min(1, s.gust + s.energy * 0.5);

    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform2f(U.size, w, h);
    gl.uniform1f(U.scale, scale);
    gl.uniform1f(U.time, time);
    gl.uniform1f(U.calm, calm);
    gl.uniform1f(U.unrest, unrest);
    gl.uniform1f(U.horizon, h * W.horizon);
    gl.uniform1f(U.unit, Math.min(w, h));
    gl.uniform1i(U.count, lights.length);
    gl.uniform4fv(U.L, lightData);
    gl.uniform3fv(U.C, colourData);
    gl.uniform3fv(U.D, dripData);
    gl.uniform3f(U.fogCol, W.fogColour[0] / 255, W.fogColour[1] / 255, W.fogColour[2] / 255);
    gl.uniform1f(U.fogAlpha, W.fogAlpha);
    gl.uniform1f(U.reflect, W.reflection);
    gl.uniform1f(U.grain, W.grain);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return { draw };
}
