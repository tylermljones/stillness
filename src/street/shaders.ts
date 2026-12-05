// GLSL for the street. Three passes (plus a small one for reflections):
//
// 1. BUILD (a strip at a time, in the background): ray-marches the whole
//    street and stores, per pixel, its shadows, normal, position and where a
//    wet surface's reflection lands. Redone when the screen changes size, and
//    every so often as the sun or moon moves, so shadows follow them.
// 2. SCENE (every frame): lights it all live from the sky and the lights that
//    are on (see sky/ for the real sky), then adds what moves: rain, ripples in
//    the puddles, streaky reflections, the glow of lamps in the wet air, a
//    passing car, and the ink outlines that give the cel-shaded look.
// 3. GLASS (every frame): the window. Fog, drops, banded halos, and the
//    painted frame and sill in front.
//
// World units are metres. x runs along the street, y is up, z is away from
// our building. We're on the second floor, looking down the street to the right.

import { TUNING } from '../tuning.ts';
import { VIEW, WIN_GROUPS, glsl } from './shared.ts';

const L = TUNING.street.lights;
const TH = TUNING.sky.thresholds;

export const VERT = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform vec2 uRes; // scene buffer size in pixels

const vec3 CAM = vec3(0.0, 6.4, -0.4);

float hash1(float n) { return fract(sin(n * 127.1 + 0.37) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec3 camRay(vec2 frag) {
  vec2 q = (frag - 0.5 * uRes) / min(uRes.x, uRes.y);
  const float yaw = ${glsl(VIEW.yaw)};
  const float pitch = -0.1;
  vec3 f = vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
  vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), f));
  vec3 u = cross(f, r);
  return normalize(f * 0.95 + q.x * r + q.y * u);
}

float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }

// --- Shapes ---
float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
float sdRBox(vec3 p, vec3 b, float r) { return sdBox(p, b - r) - r; }
float sdBox2(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}
float sdCylY(vec3 p, float r, float y0, float y1) {
  vec2 d = vec2(length(p.xz) - r, abs(p.y - 0.5 * (y0 + y1)) - 0.5 * (y1 - y0));
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
vec2 opU(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

// --- Street lamps: near kerb and far kerb, staggered ---
const float LAMP_GAP = 18.0;
const vec3 SODIUM = vec3(1.0, 0.6, 0.26);
float lampOff(float side) { return side < 0.5 ? 5.0 : 14.0; }
vec3 lampPos(float k, float side) {
  return vec3(k * LAMP_GAP + lampOff(side), 5.92, side < 0.5 ? 6.7 : 15.3);
}
vec3 lampCol(float k, float side) {
  float h = hash1(k * 3.7 + side * 11.0);
  if (h < ${glsl(L.lampsOut)}) return vec3(0.0); // a few are out
  if (h < 0.28) return vec3(0.75, 0.85, 1.0) * 0.9; // a newer white LED
  return SODIUM;
}

// --- A car, in its own space: 4.2 m long along x, front at +x ---
vec2 carSdf(vec3 p) {
  float body = sdRBox(p - vec3(0.0, 0.62, 0.0), vec3(2.1, 0.32, 0.88), 0.2);
  // Wheel arches cut into the body.
  vec3 w = p;
  w.x = abs(w.x) - 1.3;
  w.y -= 0.34;
  body = max(body, -(length(w.xy) - 0.44));
  vec3 c = p - vec3(-0.25, 1.17, 0.0);
  c.z *= 1.0 + max(c.y, 0.0) * 0.6; // narrower roof
  float cabin = sdRBox(c, vec3(1.15, 0.3, 0.76), 0.22);
  // Cabin: glass in the middle, painted roof and pillars.
  float cm = (c.y > 0.19 || abs(c.x) > 1.02 || abs(c.x + 0.05) < 0.07) ? 9.0 : 10.0;
  vec2 r = vec2(body, 9.0);
  r = opU(r, vec2(cabin, cm));
  // Bumpers, front and back.
  vec3 bq = p; bq.x = abs(bq.x) - 2.12; bq.y -= 0.45;
  r = opU(r, vec2(sdRBox(bq, vec3(0.08, 0.09, 0.86), 0.04), 11.0));
  w.z = abs(p.z) - 0.8;
  float wheel = max(length(w.xy) - 0.34, abs(w.z) - 0.13);
  r = opU(r, vec2(wheel, 11.0));
  // Hubcaps.
  float hub = max(length(w.xy) - 0.16, abs(w.z) - 0.14);
  return opU(r, vec2(hub, 6.0));
}

// Power poles on the far footpath, with wires sagging between them.
const float POLE_GAP = 36.0;
const float POLE_OFF = 23.0;
const float POLE_Z = 16.85;

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

// Someone walking with an umbrella, facing +x, feet on the ground. phase swings the legs.
vec2 walkerSdf(vec3 p, float phase) {
  float sw = sin(phase) * 0.22;
  float bob = abs(cos(phase)) * 0.03;
  p.y -= bob;
  float legs = min(sdCapsule(p, vec3(0.0, 0.9, 0.1), vec3(sw, 0.08, 0.1), 0.075),
                   sdCapsule(p, vec3(0.0, 0.9, -0.1), vec3(-sw, 0.08, -0.1), 0.075));
  vec2 r = vec2(legs, 23.0);
  float coat = sdCapsule(p, vec3(0.0, 0.85, 0.0), vec3(0.0, 1.42, 0.0), 0.2);
  r = opU(r, vec2(coat, 22.0));
  r = opU(r, vec2(length(p - vec3(0.02, 1.68, 0.0)) - 0.11, 23.0));
  float arm = sdCapsule(p, vec3(0.0, 1.38, 0.18), vec3(0.18, 1.3, 0.12), 0.05);
  r = opU(r, vec2(arm, 22.0));
  float shaft = sdCapsule(p, vec3(0.18, 1.28, 0.1), vec3(0.1, 2.25, 0.05), 0.012);
  r = opU(r, vec2(shaft, 23.0));
  vec3 u = p - vec3(0.1, 1.45, 0.05);
  float canopy = max(abs(length(u) - 0.9) - 0.015, 0.6 - u.y);
  return opU(r, vec2(canopy, 24.0));
}

// --- The sky and the lights, set every frame from the visitor's real sky ---
uniform vec3 uSkyTop, uSkyHorizon, uCloud, uSunGlow, uHaze, uAmbient, uKey, uMoonKey;
uniform float uHazeDensity;
uniform vec3 uSunDir, uMoonDir; // world directions towards the sun and moon (light, clamped above the horizon)
uniform vec3 uSunSky;           // towards the real sun, even below the horizon (for the glow in the cloud)
uniform float uKeyIsMoon;       // 1 if the stored shadows were made for the moon, 0 for the sun
uniform vec4 uMoon;             // lit fraction, lit-side angle (radians anticlockwise from up), up 0..1, unused
uniform float uSunAlt, uAltRate, uRising, uClock, uClockRate, uSeed;
// The music. Chord changes flip a few groups of windows; key changes flicker a lamp or darken a shop.
uniform vec4 uWinFlip, uWinFade; // up to four window groups (-1 none), and how far each has flipped
uniform vec4 uMusicLamp;         // lamp number, side, flicker 0..1 (0 normal), shop number
uniform float uShopOff;          // how far that shop has gone dark, 0..1
const float WIN_GROUPS = ${glsl(WIN_GROUPS)};

const float BW = 11.0; // building plot width

// Each light has its own random moment. on = 1 once x has dropped below th; fades over about 1.5 s.
float below(float x, float th, float width) { return 1.0 - smoothstep(th - width, th + width, x); }
// Dark enough for this light? Evening: on somewhere between onFrom and onTo degrees; morning: off between offFrom and offTo (TUNING.street.lights).
float darkFor(float h1, float h2) {
  float th = uRising > 0.5 ? mix(${glsl(L.offFrom)}, ${glsl(L.offTo)}, h2) : mix(${glsl(L.onFrom)}, ${glsl(L.onTo)}, h1);
  return below(uSunAlt, th, max(uAltRate * 0.75, 1e-4));
}
// Hours since the evening started, so 23:00 is 23 and 01:30 is 25.5.
float nightClock() { return uClock < 12.0 ? uClock + 24.0 : uClock; }
float clockPast(float at) { float w = max(uClockRate * 0.75, 1e-5); return smoothstep(at - w, at + w, nightClock()); }

float lampOn(float k, float side) {
  float flick = k == uMusicLamp.x && side == uMusicLamp.y ? 1.0 - uMusicLamp.z : 1.0;
  return darkFor(hash1(k * 5.1 + side * 3.3 + uSeed), hash1(k * 2.9 + side * 7.7 + uSeed * 1.3)) * flick;
}
// People's windows: on when it's dark; some go to bed late at night, and a few
// of those get up again before dawn (shares and hours in TUNING.street.lights).
float windowOn(float key) {
  float dark = darkFor(hash1(key + uSeed), hash1(key * 1.7 + uSeed));
  float h = hash1(key * 3.1 + uSeed * 0.7);
  if (h < ${glsl(L.sleepShare)}) {
    float sleep = clockPast(${glsl(L.sleepFrom)} + hash1(key * 4.3 + uSeed) * ${glsl(L.sleepSpread)});
    float wake = hash1(key * 5.9 + uSeed) < ${glsl(L.wakeShare)} ? clockPast(${glsl(L.wakeFrom)} + hash1(key * 6.7 + uSeed) * ${glsl(L.wakeSpread)}) : 0.0;
    dark *= 1.0 - sleep * (1.0 - wake);
  }
  // The music: a window in a flipped group swaps (only lights up when it's dusky or darker).
  vec4 hit = vec4(equal(uWinFlip, vec4(floor(hash1(key * 7.7 + 3.1) * WIN_GROUPS)))) * uWinFade;
  float flip = max(max(hit.x, hit.y), max(hit.z, hit.w));
  return mix(dark, (1.0 - dark) * below(uSunAlt, ${glsl(TH.flipLightsBelow)}, 3.0), flip);
}
// Shops: open and close by the clock, whatever the sky (hours in TUNING.street.lights).
float shopOn(float id) {
  float open = ${glsl(L.shopOpenFrom)} + hash1(id * 2.3 + uSeed) * ${glsl(L.shopOpenSpread)};
  float close = ${glsl(L.shopCloseFrom)} + hash1(id * 3.9 + uSeed) * ${glsl(L.shopCloseSpread)};
  float w = max(uClockRate * 0.75, 1e-5);
  return smoothstep(open - w, open + w, uClock) * (1.0 - smoothstep(close - w, close + w, uClock));
}

float shopLit(float id) {
  float off = id == uMusicLamp.w ? 1.0 - uShopOff : 1.0;
  return hash1(id * 4.4 + 1.3) < ${glsl(L.shopsLit)} ? shopOn(id) * off : 0.0;
}

// All the light reaching a point. sh: stored shadows (x key light, y nearest lamp this side, z nearest lamp far side).
vec3 lightAt(vec3 p, vec3 n, vec4 sh) {
  vec3 L = uAmbient * (0.55 + 0.45 * n.y);
  L += uKey * max(dot(n, uSunDir), 0.0) * mix(sh.x, 1.0, uKeyIsMoon);
  L += uMoonKey * max(dot(n, uMoonDir), 0.0) * mix(1.0, sh.x, uKeyIsMoon);
  for (int s = 0; s < 2; s++) {
    float side = float(s);
    float kc = floor((p.x - lampOff(side)) / LAMP_GAP + 0.5);
    for (int j = -1; j <= 1; j++) {
      float k = kc + float(j);
      vec3 col = lampCol(k, side) * lampOn(k, side);
      if (col.r < 0.002) continue;
      vec3 d = lampPos(k, side) - p;
      float dist = length(d);
      vec3 l = d / dist;
      float ndl = dot(n, l);
      if (ndl <= 0.0) continue;
      float att = 48.0 / (dist * dist + 2.0) * smoothstep(-0.25, 0.35, l.y);
      float shade = j == 0 ? (s == 0 ? sh.y : sh.z) : 1.0;
      L += col * att * ndl * shade;
    }
  }
  // Light spilling out of shop windows onto the far footpath.
  if (p.z > 12.0 && p.y < 4.0) {
    float id = floor(p.x / BW);
    float lit = shopLit(id);
    float fall = exp(-max(0.0, 20.0 - p.z) * 0.5) * smoothstep(4.0, 1.0, p.y);
    L += vec3(1.0, 0.72, 0.42) * lit * 0.7 * fall * (0.4 + 0.6 * max(0.0, -n.z + n.y * 0.5));
  }
  return L;
}

// Cel shading: light comes in a few flat steps, keeping its colour.
vec3 toon(vec3 L) {
  float l = lum(L);
  float q = l < 0.045 ? 0.03 : l < 0.12 ? 0.075 : l < 0.3 ? 0.19 : l < 0.7 ? 0.45 : l < 1.5 ? 0.9 : 1.6;
  return L * (q / max(l, 1e-4));
}

// Building plots: height in floors, set-back, the odd alley.
float bFloors(float id) { return 2.0 + floor(hash1(id * 3.1) * 5.0); }
float bHeight(float id) { return 3.6 + bFloors(id) * 3.0 + 0.8; }
float bSet(float id) { return hash1(id * 7.7) * 0.8; }
float bGap(float id) { return hash1(id * 1.9) < 0.22 ? 1.6 : 0.0; }
float bHalf(float id) { return 0.5 * (BW - bGap(id)); }
float bCols(float hw) { return floor((2.0 * hw - 0.8) / 2.2); }

// Which upper window a facade point belongs to: (x in window, y in window, column, floor).
vec4 winCell(vec3 q, float hw, float floors) {
  float cols = bCols(hw);
  float off = (cols - 1.0) * 0.5;
  float k = clamp(floor(q.x / 2.2 + off + 0.5), 0.0, cols - 1.0);
  float fl = clamp(floor((q.y - 3.6) / 3.0), 0.0, floors - 1.0);
  return vec4(q.x - (k - off) * 2.2, q.y - (3.6 + fl * 3.0 + 1.55), k, fl);
}

// Simple value noise, for clouds and puddles.
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return s;
}

// Always overcast: a gradient, banded low cloud, a brighter patch where the sun is,
// and the moon showing faintly through, with its real phase.
vec3 sky(vec3 rd) {
  float y = max(rd.y, 0.0);
  vec3 c = mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.45, y));
  vec2 uv = rd.xz / max(rd.y, 0.05) * 0.6;
  float cl = fbm(uv + vec2(3.0, 1.0));
  float band = floor(cl * 4.0) / 4.0;
  c += uCloud * (band - 0.4) * (1.0 - smoothstep(0.1, 0.8, y)) * 1.4;
  // The sun through cloud, and its glow along the horizon (also after it has set).
  vec3 sh = normalize(vec3(uSunSky.x, 0.0, uSunSky.z) + 1e-4);
  float toward = max(dot(normalize(vec3(rd.x, 0.0, rd.z) + 1e-4), sh), 0.0);
  float near = max(dot(rd, uSunSky), 0.0);
  float glow = pow(near, 12.0) * 0.8 + pow(toward, 3.0) * (1.0 - smoothstep(0.0, 0.3, y)) * 0.6;
  c += uSunGlow * floor((glow * (0.6 + 0.6 * cl)) * 5.0) / 5.0;
  // The moon: a soft disc, lit on the right side for its phase, dimmed by the cloud.
  if (uMoon.z > 0.0) {
    vec3 md = uMoonDir;
    float cosd = dot(rd, md);
    if (cosd > 0.999) {
      vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), md));
      vec3 up = cross(md, right);
      const float R = 0.022;
      vec2 q = vec2(dot(rd, right), dot(rd, up)) / R;
      float r2 = dot(q, q);
      if (r2 < 1.0) {
        float z = sqrt(1.0 - r2);
        float i = acos(clamp(2.0 * uMoon.x - 1.0, -1.0, 1.0)); // 0 full .. pi new
        // The lit side faces the sun (even below the horizon): exact for every hemisphere and tilt.
        vec2 L2 = normalize(vec2(dot(uSunSky, right), dot(uSunSky, up)) + 1e-5);
        float lit = step(0.0, dot(vec3(q, z), vec3(L2 * sin(i), cos(i))));
        float through = 0.25 + 0.6 * smoothstep(0.65, 0.35, cl);
        c = mix(c, c + vec3(0.75, 0.78, 0.85) * lit * through * uMoon.z, smoothstep(1.0, 0.85, r2));
      }
    }
  }
  return c;
}
vec3 haze(vec3 c, vec3 rd, float t) {
  return mix(c, uHaze, 1.0 - exp(-t * uHazeDensity));
}

struct Surf { vec3 alb; vec3 emi; float wet; };

vec3 facadeCol(float id) {
  float h = hash1(id * 5.3);
  return h < 0.2 ? vec3(0.42, 0.19, 0.14)   // brick
       : h < 0.4 ? vec3(0.6, 0.55, 0.46)    // cream plaster
       : h < 0.6 ? vec3(0.27, 0.33, 0.4)    // slate blue
       : h < 0.8 ? vec3(0.34, 0.42, 0.34)   // sage
       : vec3(0.56, 0.33, 0.23);            // terracotta
}

Surf surface(vec3 p, vec3 n, float m) {
  Surf s;
  s.emi = vec3(0.0);
  s.wet = 0.0;
  if (m < 1.5) { // road
    s.alb = vec3(0.13, 0.135, 0.15);
    float lane = abs(p.z - 11.0);
    if (lane < 0.07 && fract(p.x / 6.0) < 0.5) s.alb = vec3(0.6, 0.55, 0.38);
    if (abs(lane - 4.4) < 0.06) s.alb = vec3(0.45, 0.45, 0.42);
    float puddle = smoothstep(0.52, 0.6, fbm(p.xz * vec2(0.18, 0.35)));
    s.wet = mix(0.5, 0.95, puddle);
    if (puddle > 0.5) s.alb *= 0.6;
  } else if (m < 2.5) { // footpath and kerb
    bool kerb = abs(p.z - 6.0) < 0.22 || abs(p.z - 16.0) < 0.22;
    s.alb = kerb ? vec3(0.42, 0.41, 0.39) : vec3(0.3, 0.29, 0.29);
    if (!kerb && (fract(p.x / 1.2) < 0.04 || fract(p.z / 1.2) < 0.04)) s.alb *= 0.75;
    s.wet = kerb ? 0.2 : 0.3;
  } else if (m < 5.5) { // facade or upper window glass
    float id = floor(p.x / BW);
    s.alb = facadeCol(id);
    if (m > 4.5) {
      vec3 q = p - vec3((id + 0.5) * BW, 0.0, 20.0 + bSet(id));
      vec4 w = winCell(q, bHalf(id), bFloors(id));
      float h = hash2(vec2(id * 13.0 + w.z, w.w));
      s.alb = vec3(0.03, 0.035, 0.05);
      s.wet = 0.35;
      float on = h < ${glsl(L.windowsLit)} ? windowOn(id * 131.0 + w.z * 17.0 + w.w * 7.3) : 0.0;
      if (on > 0.001) {
        vec3 e = on * (h < 0.24 ? vec3(1.0, 0.68, 0.36) : h < 0.33 ? vec3(0.5, 0.72, 1.0) * 0.7 : vec3(1.0, 0.82, 0.58) * 0.55);
        // Half-drawn curtains on some, a soft lamp-lit gradient on all.
        float curtain = hash2(vec2(w.w, id + w.z * 3.0)) < 0.4 && w.x > -0.05 ? 0.35 : 1.0;
        s.emi = e * curtain * (0.8 + 0.3 * smoothstep(0.8, -0.8, w.y));
        s.wet = 0.1;
      }
      // Glazing bars.
      if (abs(w.x) < 0.035 || abs(w.y - 0.25) < 0.035) { s.emi *= 0.15; s.alb = vec3(0.5, 0.48, 0.44); s.wet = 0.0; }
    }
  } else if (m < 6.5) { // window sills
    s.alb = vec3(0.62, 0.6, 0.55);
  } else if (m < 7.5) { // lamp post
    s.alb = vec3(0.07, 0.1, 0.09);
  } else if (m < 8.5) { // lamp head: glows underneath
    float k = floor((p.x - 5.0) / LAMP_GAP + 0.5);
    float side = p.z > 11.0 ? 1.0 : 0.0;
    k = floor((p.x - lampOff(side)) / LAMP_GAP + 0.5);
    s.alb = vec3(0.12, 0.14, 0.13);
    vec3 lc = lampCol(k, side) * lampOn(k, side);
    s.emi = n.y < -0.4 ? lc * 4.0 : lc * 0.25;
  } else if (m < 9.5) { // car body
    float k = p.z > 11.0 ? floor((p.x - 2.0) / 7.4 + 0.5) : floor((p.x - 6.0) / 8.6 + 0.5) + 40.0;
    float h = hash1(k * 6.6);
    s.alb = h < 0.25 ? vec3(0.45, 0.08, 0.07) : h < 0.45 ? vec3(0.1, 0.16, 0.3) : h < 0.65 ? vec3(0.7, 0.7, 0.68)
          : h < 0.8 ? vec3(0.38, 0.4, 0.42) : vec3(0.6, 0.45, 0.12);
    s.wet = 0.2;
  } else if (m < 10.5) { // car windows
    s.alb = vec3(0.03, 0.04, 0.06);
    s.wet = 0.4;
  } else if (m < 11.25) { // tyres
    s.alb = vec3(0.03);
  } else if (m < 11.75) { // tree trunk
    s.alb = vec3(0.16, 0.11, 0.08);
  } else if (m < 12.5) { // tree crown
    s.alb = vec3(0.13, 0.22, 0.13) * (0.85 + 0.3 * hash2(floor(p.xy * 3.0)));
  } else if (m < 13.5) { // the taller row behind: a few lit windows
    s.alb = vec3(0.1, 0.11, 0.16);
    vec2 g = vec2(abs(n.x) > 0.5 ? p.z : p.x, p.y) / vec2(1.8, 2.6);
    vec2 f = fract(g);
    if (f.x > 0.25 && f.x < 0.75 && f.y > 0.3 && f.y < 0.8 && hash2(floor(g) + floor(p.x / 16.0) * 7.0) < 0.13)
      s.emi = vec3(1.0, 0.75, 0.45) * 0.55 * windowOn(dot(floor(g), vec2(7.1, 13.3)) + floor(p.x / 16.0) * 3.0);
  } else if (m < 14.5) { // awning: stripes
    float id = floor(p.x / BW);
    vec3 a = hash1(id * 4.9) < 0.5 ? vec3(0.5, 0.12, 0.1) : vec3(0.13, 0.3, 0.22);
    s.alb = fract(p.x / 0.7) < 0.5 ? a : vec3(0.62, 0.58, 0.5);
  } else if (m < 15.5) { // cornices, bands, chimneys
    s.alb = facadeCol(floor(p.x / BW)) * 0.75 + 0.06;
  } else if (m < 16.5) { // shop glass: lit shops show shelves and a counter
    float id = floor(p.x / BW);
    s.alb = vec3(0.03, 0.035, 0.05);
    s.wet = 0.3;
    float open = shopLit(id);
    if (open > 0.001) {
      float shelf = fract(p.y * 1.4) < 0.12 ? 0.45 : 1.0;
      float counter = p.y < 1.25 ? 0.6 : 1.0;
      float mull = fract((p.x - id * BW) / 2.5) < 0.03 ? 0.1 : 1.0;
      s.emi = vec3(1.0, 0.74, 0.45) * 0.75 * open * shelf * counter * mull;
      s.wet = 0.1;
    }
  } else if (m < 19.5) { // timber power pole
    s.alb = vec3(0.24, 0.2, 0.17);
  } else if (m < 20.5) { // shelter glass
    s.alb = vec3(0.04, 0.05, 0.07);
    s.wet = 0.35;
  } else { // the lit advert: a pale panel with a soft shape on it
    vec2 a = vec2(p.z - 18.6, p.y - 1.3);
    float blob = smoothstep(0.45, 0.4, length(a - vec2(0.05, 0.15)));
    s.alb = vec3(0.1);
    s.emi = mix(vec3(0.75, 0.85, 1.0), vec3(0.95, 0.45, 0.35), blob) * 0.9;
  }
  return s;
}

`;

// ---------------------------------------------------------------------------
// 1. BUILD
// ---------------------------------------------------------------------------

export const BUILD = COMMON + /* glsl */ `
layout(location = 0) out vec4 oShadow; // key light, nearest lamp this side, nearest lamp far side
layout(location = 1) out vec4 oNormal; // normal, material
layout(location = 2) out vec4 oPos;    // position, distance
layout(location = 3) out vec4 oRefl;   // what a wet surface reflects: distance along the bounce, material, its normal (packed)

uniform vec3 uBuildKey; // towards the key light (sun or moon) these shadows are made for

vec2 building(vec3 p, float id) {
  float hw = bHalf(id);
  float H = bHeight(id);
  float floors = bFloors(id);
  vec3 q = p - vec3((id + 0.5) * BW, 0.0, 20.0 + bSet(id));
  float d = sdBox(q - vec3(0.0, H * 0.5, 6.0), vec3(hw, H * 0.5, 6.0));
  if (d > 2.0) return vec2(d, 4.0);
  float mat = 4.0;
  // Upper windows, recessed, each with a sill.
  vec4 w = winCell(q, hw, floors);
  float hole = sdBox(vec3(w.xy, q.z), vec3(0.55, 0.82, 0.28));
  if (-hole > d) { d = -hole; mat = q.z > 0.25 ? 5.0 : 4.0; }
  // Shopfront on the ground floor.
  float shop = sdBox(q - vec3(0.0, 1.8, 0.0), vec3(hw - 0.7, 1.25, 0.34));
  if (-shop > d) { d = -shop; mat = q.z > 0.3 ? 16.0 : 4.0; }
  vec2 r = vec2(d, mat);
  float sill = sdBox(vec3(w.x, w.y + 0.88, q.z + 0.06), vec3(0.66, 0.06, 0.12));
  r = opU(r, vec2(sill, 6.0));
  // Cornice along the roof, and a band above the shop.
  float corn = sdBox(q - vec3(0.0, H - 0.22, -0.1), vec3(hw + 0.12, 0.22, 0.32));
  float band = sdBox(q - vec3(0.0, 3.3, -0.05), vec3(hw, 0.14, 0.12));
  r = opU(r, vec2(min(corn, band), 15.0));
  // Some shops have an awning.
  if (hash1(id * 9.3) < 0.5) {
    vec3 a = q - vec3(0.0, 3.0, -0.75);
    float c = cos(0.38), s = sin(0.38);
    a.yz = vec2(c * a.y - s * a.z, s * a.y + c * a.z);
    r = opU(r, vec2(sdBox(a, vec3(hw - 0.5, 0.035, 0.8)), 14.0));
  }
  // A chimney or a water tank on some roofs.
  if (hash1(id * 2.7) < 0.45) {
    float cx = (hash1(id * 6.1) - 0.5) * (hw - 1.5) * 2.0;
    r = opU(r, vec2(sdBox(q - vec3(cx, H + 0.8, 3.0), vec3(0.45, 0.8, 0.45)), 15.0));
  }
  return r;
}

vec2 buildings(vec3 p) {
  float id = floor(p.x / BW);
  float nb = id + (fract(p.x / BW) < 0.5 ? -1.0 : 1.0);
  return opU(building(p, id), building(p, nb));
}

// A taller, plainer row of buildings further back.
vec2 skylineCell(vec3 p, float id) {
  float h = hash1(id * 5.9 + 2.0);
  float H = 10.0 + h * h * 22.0; // kept low so sunrise and moonrise show over it
  vec3 c = vec3((id + 0.5) * 16.0, H * 0.5, 52.0 + hash1(id * 3.3) * 14.0);
  return vec2(sdBox(p - c, vec3(5.0 + hash1(id) * 2.5, H * 0.5, 7.0)), 13.0);
}
vec2 skyline(vec3 p) {
  float id = floor(p.x / 16.0);
  float nb = id + (fract(p.x / 16.0) < 0.5 ? -1.0 : 1.0);
  return opU(skylineCell(p, id), skylineCell(p, nb));
}

vec2 lamps(vec3 p) {
  vec2 r = vec2(1e9, 7.0);
  for (int s = 0; s < 2; s++) {
    float side = float(s);
    float k = floor((p.x - lampOff(side)) / LAMP_GAP + 0.5);
    vec3 q = p - vec3(k * LAMP_GAP + lampOff(side), 0.0, side < 0.5 ? 5.5 : 16.5);
    if (side > 0.5) q.z = -q.z; // far lamps lean the other way
    float pole = min(sdCylY(q, 0.08, 0.0, 6.12), sdCylY(q, 0.15, 0.0, 0.7));
    float arm = sdBox(q - vec3(0.0, 6.08, 0.6), vec3(0.045, 0.045, 0.62));
    r = opU(r, vec2(min(pole, arm), 7.0));
    float head = sdRBox(q - vec3(0.0, 6.04, 1.2), vec3(0.2, 0.08, 0.4), 0.06);
    r = opU(r, vec2(head, 8.0));
  }
  return r;
}

vec2 parkedCar(vec3 p, float gap, float off, float z, float chance, float seed) {
  float k = floor((p.x - off) / gap + 0.5);
  if (hash1(k * 1.7 + seed) > chance) return vec2(1e9, 0.0);
  vec3 q = p - vec3(k * gap + off, 0.0, z);
  if (hash1(k * 4.1 + seed) < 0.5) q.x = -q.x;
  if (abs(q.x) > 3.5) return vec2(abs(q.x) - 2.6, 0.0);
  vec2 c = carSdf(q);
  return vec2(c.x, c.y + (c.y < 9.5 ? 0.0 : 0.0));
}

vec2 trees(vec3 p) {
  float k = floor(p.x / 18.0 + 0.5);
  if (hash1(k * 8.3) > 0.7) return vec2(1e9, 0.0);
  vec3 q = p - vec3(k * 18.0 + (hash1(k) - 0.5) * 2.0, 0.0, 18.6);
  float trunk = sdCylY(q, 0.14, 0.0, 3.4);
  vec3 c = q - vec3(0.0, 4.7, 0.0);
  float crown = length(c) - 1.9 + 0.24 * sin(4.1 * c.x + 1.0) * sin(3.7 * c.y) * sin(4.3 * c.z + 2.0);
  return opU(vec2(trunk, 11.5), vec2(crown * 0.8, 12.0));
}

vec2 powerPoles(vec3 p) {
  float k = floor((p.x - POLE_OFF) / POLE_GAP + 0.5);
  vec3 q = p - vec3(k * POLE_GAP + POLE_OFF, 0.0, POLE_Z);
  float pole = sdCylY(q, 0.13, 0.0, 9.0);
  float arm = sdBox(q - vec3(0.0, 8.6, 0.0), vec3(0.06, 0.07, 0.95));
  return vec2(min(pole, arm), 19.0);
}

// One bus shelter: posts, roof, glass back, a bench and a lit advert.
vec2 busStop(vec3 p) {
  vec3 q = p - vec3(43.0, 0.0, 18.6);
  if (length(q) > 6.0) return vec2(length(q) - 4.0, 0.0);
  vec2 r = vec2(sdBox(q - vec3(0.0, 2.45, -0.05), vec3(2.05, 0.06, 0.85)), 7.0);
  vec3 pq = q; pq.x = abs(pq.x) - 1.98; pq.z -= 0.7;
  r = opU(r, vec2(sdBox(pq - vec3(0.0, 1.2, 0.0), vec3(0.04, 1.2, 0.04)), 7.0));
  r = opU(r, vec2(sdBox(q - vec3(0.0, 1.3, 0.72), vec3(1.95, 1.05, 0.02)), 20.0));
  r = opU(r, vec2(sdBox(q - vec3(0.0, 0.48, 0.45), vec3(1.2, 0.04, 0.18)), 7.0));
  r = opU(r, vec2(sdBox(q - vec3(-1.98, 1.3, 0.0), vec3(0.05, 1.0, 0.68)), 21.0));
  return r;
}

vec2 map(vec3 p) {
  vec2 r = vec2(p.y, 1.0);
  float nearPath = sdBox2(vec2(p.z - 2.0, p.y + 0.425), vec2(4.0, 0.575));
  float farPath = sdBox2(vec2(p.z - 18.5, p.y + 0.425), vec2(2.5, 0.575));
  r = opU(r, vec2(min(nearPath, farPath), 2.0));
  r = opU(r, buildings(p));
  r = opU(r, skyline(p));
  r = opU(r, lamps(p));
  r = opU(r, parkedCar(p, 7.4, 2.0, 14.95, 0.6, 0.0));
  r = opU(r, parkedCar(p, 8.6, 6.0, 7.05, 0.35, 5.0));
  r = opU(r, trees(p));
  r = opU(r, powerPoles(p));
  r = opU(r, busStop(p));
  return r;
}

vec2 march(vec3 ro, vec3 rd, float tmax) {
  float t = 0.05;
  for (int i = 0; i < 180; i++) {
    vec2 h = map(ro + rd * t);
    if (h.x < 0.0012 * t) return vec2(t, h.y);
    t += min(h.x * 0.9, 8.0);
    if (t > tmax) break;
  }
  return vec2(tmax, 0.0);
}

// Our own building (the one we're looking out of). Never drawn, since we're inside
// it, but it blocks the sun: with the sun behind us, its shadow reaches across the street.
float ownBuilding(vec3 p) {
  return sdBox(p - vec3(0.0, 6.5, -8.0), vec3(16.0, 6.5, 8.0));
}

float shadowRay(vec3 ro, vec3 rd, float maxt) {
  float res = 1.0;
  float t = 0.05;
  for (int i = 0; i < 40; i++) {
    vec3 q = ro + rd * t;
    float h = min(map(q).x, ownBuilding(q));
    res = min(res, 12.0 * h / t);
    t += clamp(h, 0.04, 3.0);
    if (res < 0.05 || t > maxt) break;
  }
  return smoothstep(0.2, 0.45, res); // a hard, inked shadow edge
}

vec3 calcNormal(vec3 p, float t) {
  vec2 e = vec2(1.0, -1.0) * (0.0008 + 0.0004 * t);
  return normalize(
    e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x +
    e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
}

// Normals packed into two numbers (octahedral encoding), to fit the reflection buffer.
vec2 octPack(vec3 n) {
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  vec2 o = n.y >= 0.0 ? n.xz : (1.0 - abs(n.zx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.z >= 0.0 ? 1.0 : -1.0);
  return o;
}

float lampShadow(vec3 p, vec3 n, float side) {
  float k = floor((p.x - lampOff(side)) / LAMP_GAP + 0.5);
  vec3 d = lampPos(k, side) - p;
  float dist = length(d);
  vec3 l = d / dist;
  if (dot(n, l) <= 0.0 || dist > 30.0) return 1.0;
  return shadowRay(p + n * 0.04, l, dist - 0.4);
}

void main() {
  vec3 rd = camRay(gl_FragCoord.xy);
  vec2 h = march(CAM, rd, 240.0);
  float t = h.x;
  float m = h.y;
  vec3 p = CAM + rd * t;
  if (m < 0.5) {
    oShadow = vec4(1.0);
    oNormal = vec4(0.0, 0.0, -1.0, 0.0);
    oPos = vec4(CAM + rd * 1000.0, 1000.0);
    oRefl = vec4(0.0);
    return;
  }
  vec3 n = calcNormal(p, t);
  float key = dot(n, uBuildKey) > 0.0 ? shadowRay(p + n * 0.05, uBuildKey, 80.0) : 0.0;
  oShadow = vec4(key, lampShadow(p, n, 0.0), lampShadow(p, n, 1.0), 1.0);
  oNormal = vec4(n, m);
  oPos = vec4(p, t);
  // Where the bounce off a wet surface lands; it's coloured live each frame.
  oRefl = vec4(0.0);
  Surf s = surface(p, n, m);
  if (s.wet > 0.0) {
    vec3 r = reflect(rd, n);
    vec3 ro = p + n * 0.03;
    vec2 rh = march(ro, r, 160.0);
    vec3 rn = rh.y < 0.5 ? vec3(0.0, 1.0, 0.0) : calcNormal(ro + r * rh.x, rh.x);
    oRefl = vec4(rh.x, rh.y, octPack(rn));
  }
}
`;

// ---------------------------------------------------------------------------
// 1b. REFLECT (every frame, half size): colours what each wet surface mirrors,
//     so lights switching on show in the puddles too.
// ---------------------------------------------------------------------------

export const REFLECT = COMMON + /* glsl */ `
uniform sampler2D uNormal, uPos, uRefl;
out vec4 o;

vec3 octUnpack(vec2 e) {
  vec3 n = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
  if (n.y < 0.0) n.xz = (1.0 - abs(n.zx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.z >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}

void main() {
  vec2 frag = gl_FragCoord.xy * 2.0 - 0.5;
  ivec2 ip = clamp(ivec2(frag), ivec2(0), ivec2(uRes) - 1);
  vec4 rf = texelFetch(uRefl, ip, 0);
  if (rf.x == 0.0) { o = vec4(0.0); return; }
  vec4 g1 = texelFetch(uNormal, ip, 0);
  vec4 g2 = texelFetch(uPos, ip, 0);
  vec3 rd = camRay(frag);
  vec3 r = reflect(rd, g1.xyz);
  vec3 c;
  if (rf.y < 0.5) {
    c = sky(r);
  } else {
    vec3 rp = g2.xyz + g1.xyz * 0.03 + r * rf.x;
    vec3 rn = octUnpack(rf.zw);
    Surf s = surface(rp, rn, rf.y);
    c = haze(s.alb * toon(lightAt(rp, rn, vec4(1.0))) + s.emi, r, g2.w + rf.x);
  }
  o = vec4(c, 1.0);
}
`;

// ---------------------------------------------------------------------------
// 2. SCENE
// ---------------------------------------------------------------------------

export const SCENE = COMMON + /* glsl */ `
uniform sampler2D uShadow, uNormal, uPos, uReflCol;
uniform float uTime, uRain, uSlant, uExposure;
uniform float uFall; // how far the rain has fallen: only ever grows, so rain never runs backwards
uniform float uBreath; // lamp glow in the air, breathing with the drone
uniform float uAirGlow; // how much lamp light hangs in the air (the mood: less in the small hours)
uniform float uGlassy; // settled: calmer, shinier puddles
uniform vec4 uCar; // x, z, direction (+1/-1), on
uniform vec3 uCarCol;
uniform vec4 uWalker; // x, z, direction, on
uniform vec3 uWalkerCol;
out vec4 o;

vec4 at(sampler2D s, ivec2 ip) {
  return texelFetch(s, clamp(ip, ivec2(0), ivec2(uRes) - 1), 0);
}

// Rain rings in the puddles: returns a nudge for the reflection, and ring brightness.
vec3 ripples(vec2 xz) {
  vec2 nudge = vec2(0.0);
  float ring = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 g = xz / (0.55 + float(i) * 0.3) + float(i) * 7.3;
    vec2 c = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = hash2(c);
    if (h > uRain) continue;
    vec2 ctr = vec2(hash2(c + 1.7), hash2(c + 3.1)) - 0.5;
    float life = fract(uTime * (0.7 + h * 0.5) + h * 9.0);
    vec2 d = (f - ctr * 0.6);
    float r = length(d);
    float wave = 1.0 - smoothstep(0.0, 0.05, abs(r - life * 0.45));
    float a = wave * (1.0 - life);
    ring += a;
    nudge += normalize(d + 1e-4) * a;
  }
  return vec3(nudge, ring);
}

// The passing car, ray-marched only where it could be.
vec2 boxHit(vec3 ro, vec3 rd, vec3 b) {
  vec3 inv = 1.0 / rd;
  vec3 t1 = (-b - ro) * inv, t2 = (b - ro) * inv;
  vec3 lo = min(t1, t2), hi = max(t1, t2);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}
vec3 carLocal(vec3 p) { vec3 q = p - vec3(uCar.x, 0.0, uCar.y); q.x *= uCar.z; return q; }

void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 g0 = at(uShadow, ip);
  vec4 g1 = at(uNormal, ip);
  vec4 g2 = at(uPos, ip);
  vec3 n = g1.xyz;
  vec3 p = g2.xyz;
  float t = g2.w;
  float m = g1.w;
  vec3 rd = camRay(gl_FragCoord.xy);
  bool ground = n.y > 0.9 && t < 200.0;

  // Light everything live, from the sky as it is now and whichever lights are on.
  vec3 col;
  vec4 g3 = vec4(0.0); // .a: how much this surface mirrors
  if (m < 0.5) {
    col = sky(rd);
  } else {
    Surf s = surface(p, n, m);
    col = haze(s.alb * toon(lightAt(p, n, g0)) + s.emi, rd, t);
    g3.a = s.wet * (0.25 + 0.75 * pow(1.0 - max(dot(-rd, n), 0.0), 4.0));
  }

  // Wet surfaces: a streaky, rippling reflection.
  vec3 rip = vec3(0.0);
  if (g3.a > 0.01) {
    if (ground) rip = ripples(p.xz) * vec3(vec2(1.0 - uGlassy), 1.0);
    g3.a *= 1.0 + uGlassy;
    int len = int(2.0 + 14.0 / (1.0 + t * 0.12));
    vec3 r = vec3(0.0);
    float wsum = 0.0;
    for (int k = -4; k <= 4; k++) {
      float w = 1.0 - abs(float(k)) / 5.0;
      ivec2 q = ip + ivec2(rip.xy * 5.0) + ivec2(0, k * len / 4);
      r += texture(uReflCol, (vec2(q) + 0.5) / uRes).rgb * w;
      wsum += w;
    }
    r /= wsum;
    col += r * g3.a;
    col += vec3(0.5, 0.45, 0.4) * rip.z * 0.25 * g3.a * (0.15 + lum(r));
  }

  // The passing car.
  float carT = 1e9;
  if (uCar.w > 0.5) {
    vec3 ro = CAM - vec3(uCar.x, 1.0, uCar.y);
    vec2 tb = boxHit(ro, rd, vec3(2.5, 1.05, 1.2));
    if (tb.x < tb.y && tb.y > 0.0 && tb.x < t) {
      float tt = max(tb.x, 0.0);
      float closest = 1e9;
      for (int i = 0; i < 48; i++) {
        vec3 q = carLocal(CAM + rd * tt);
        vec2 h = carSdf(q);
        closest = min(closest, h.x);
        if (h.x < 0.002) {
          vec3 wp = CAM + rd * tt;
          vec2 e = vec2(0.002, 0.0);
          vec3 cn = normalize(vec3(
            carSdf(carLocal(wp + e.xyy)).x - carSdf(carLocal(wp - e.xyy)).x,
            carSdf(carLocal(wp + e.yxy)).x - carSdf(carLocal(wp - e.yxy)).x,
            carSdf(carLocal(wp + e.yyx)).x - carSdf(carLocal(wp - e.yyx)).x));
          vec3 alb = h.y < 6.5 ? vec3(0.6) : h.y < 9.5 ? uCarCol : vec3(0.03, 0.04, 0.06);
          vec3 c = alb * toon(lightAt(wp, cn, vec4(1.0)));
          // Glossy top: a flat band of sky and lamp light.
          if (h.y > 8.5 && h.y < 9.5 && cn.y > 0.6) c += vec3(0.12, 0.1, 0.1);
          if (h.y > 9.5 && h.y < 10.5) c += vec3(0.05, 0.05, 0.08) * step(0.3, cn.y);
          // Lights: white at the front, red at the back.
          if (q.x > 1.95 && abs(abs(q.z) - 0.62) < 0.2 && abs(q.y - 0.72) < 0.1) c = vec3(1.6, 1.5, 1.3);
          if (q.x < -1.95 && abs(abs(q.z) - 0.66) < 0.2 && abs(q.y - 0.78) < 0.08) c = vec3(1.3, 0.12, 0.08);
          col = c;
          carT = tt;
          break;
        }
        tt += h.x;
        if (tt > tb.y || tt > t) break;
      }
      // Inked silhouette.
      if (carT > 1e8 && closest < 0.012 * tt / 10.0 + 0.008) col = vec3(0.02, 0.02, 0.04);
    }
  }

  // The car's lights on the road, and their reflections in the wet.
  if (uCar.w > 0.5 && carT > 1e8 && t < 200.0) {
    vec3 fwd = vec3(uCar.z, 0.0, 0.0);
    vec3 front = vec3(uCar.x, 0.7, uCar.y) + fwd * 2.1;
    vec3 v = p - front;
    float along = dot(v, fwd);
    if (along > 0.0 && n.y > 0.5) {
      float side = length(v - fwd * along);
      float cone = smoothstep(0.5 + along * 0.35, 0.2 + along * 0.2, side);
      col += toon(vec3(1.0, 0.92, 0.75) * cone * 9.0 / (along * along * 0.25 + 2.0)) * 0.35;
    }
    if (g3.a > 0.01) {
      vec3 r = reflect(rd, normalize(n + vec3(rip.x, 0.0, rip.y) * 0.05));
      for (int i = 0; i < 4; i++) {
        float zs = (i % 2 == 0) ? 0.62 : -0.62;
        bool head = i < 2;
        vec3 lp = vec3(uCar.x + uCar.z * (head ? 2.1 : -2.1), head ? 0.72 : 0.78, uCar.y + zs);
        vec3 d = lp - p;
        float a = dot(d, r);
        if (a <= 0.0) continue;
        float off = length(d - r * a) / (a * 0.03 + 0.05);
        vec3 lc = head ? vec3(1.0, 0.95, 0.8) : vec3(1.0, 0.1, 0.06);
        col += lc * step(off, 1.0) * g3.a * 1.5 + lc * step(off, 2.2) * g3.a * 0.4;
      }
    }
  }

  // Someone walking past with an umbrella.
  if (uWalker.w > 0.5) {
    vec3 ro = CAM - vec3(uWalker.x, 1.25, uWalker.y);
    vec2 tb = boxHit(ro, rd, vec3(1.1, 1.3, 1.1));
    float front = min(t, carT);
    if (tb.x < tb.y && tb.y > 0.0 && tb.x < front) {
      float tt = max(tb.x, 0.0);
      float closest = 1e9;
      float phase = uWalker.x * 3.4;
      for (int i = 0; i < 40; i++) {
        vec3 wp = CAM + rd * tt;
        vec3 q = wp - vec3(uWalker.x, 0.0, uWalker.y);
        q.x *= uWalker.z;
        vec2 h = walkerSdf(q, phase);
        closest = min(closest, h.x);
        if (h.x < 0.002) {
          vec2 e = vec2(0.003, 0.0);
          vec3 wn = normalize(vec3(
            walkerSdf(q + e.xyy, phase).x - walkerSdf(q - e.xyy, phase).x,
            walkerSdf(q + e.yxy, phase).x - walkerSdf(q - e.yxy, phase).x,
            walkerSdf(q + e.yyx, phase).x - walkerSdf(q - e.yyx, phase).x));
          wn.x *= uWalker.z;
          vec3 alb = h.y > 23.5 ? uWalkerCol : h.y > 22.5 ? vec3(0.06, 0.06, 0.07) : vec3(0.16, 0.15, 0.2);
          col = alb * toon(lightAt(wp, wn, vec4(1.0)) + vec3(0.04));
          carT = tt;
          break;
        }
        tt += h.x;
        if (tt > tb.y || tt > front) break;
      }
      if (carT > 1e8 && closest < 0.012 * tt / 10.0 + 0.006) { col = vec3(0.02, 0.02, 0.04); }
    }
  }

  float tv = min(t, carT);

  // Power lines: three wires on the cross-arm and one lower, sagging between poles.
  for (int i = 0; i < 4; i++) {
    float zw = POLE_Z + (i == 0 ? -0.85 : i == 1 ? 0.0 : i == 2 ? 0.85 : -0.4);
    float y0 = i == 3 ? 7.8 : 8.72;
    float tz = (zw - CAM.z) / rd.z;
    if (tz <= 0.0 || tz > tv || tz > 150.0) continue;
    vec3 P = CAM + rd * tz;
    float u = fract((P.x - POLE_OFF) / POLE_GAP);
    float wy = y0 - 1.1 * 4.0 * u * (1.0 - u);
    float wpx = tz / (min(uRes.x, uRes.y) * 0.95);
    float line = 1.0 - smoothstep(0.6 * wpx, 1.4 * wpx, abs(P.y - wy));
    // Dark against the sky, a faint wet glint against dark walls.
    vec3 wc = lum(col) > 0.1 ? vec3(0.02, 0.02, 0.04) : vec3(0.2, 0.18, 0.17) + toon(lightAt(P, vec3(0.0, 1.0, 0.0), vec4(1.0))) * 0.4;
    col = mix(col, wc, line * 0.85 * (1.0 - smoothstep(90.0, 150.0, tz)));
  }

  // Every lamp streaks down the wet road (the stored reflection is too coarse to catch them).
  if (g3.a > 0.01 && carT > 1e8) {
    vec3 r = reflect(rd, normalize(n + vec3(rip.x, 0.0, rip.y) * 0.04));
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), r));
    vec3 up = cross(r, right);
    vec3 streak = vec3(0.0);
    for (int s = 0; s < 2; s++) {
      for (int j = -1; j < 9; j++) {
        vec3 lc = lampCol(float(j), float(s)) * lampOn(float(j), float(s));
        if (lc.r < 0.002) continue;
        vec3 e = normalize(lampPos(float(j), float(s)) - p) - r;
        float hx = abs(dot(e, right)) / 0.006;
        float vy = abs(dot(e, up)) / 0.09;
        float k = hx * hx + vy * vy;
        streak += lc * (step(k, 1.0) * 0.9 + step(k, 3.0) * 0.3);
      }
    }
    col += streak * g3.a;
  }

  // Lamp light caught in the wet air, in flat rings.
  vec3 glow = vec3(0.0);
  vec3 core = vec3(0.0);
  for (int s = 0; s < 2; s++) {
    float side = float(s);
    for (int j = -1; j < 9; j++) {
      float k = float(j);
      vec3 lc = lampCol(k, side) * lampOn(k, side);
      if (lc.r < 0.002) continue;
      vec3 L = lampPos(k, side) - CAM;
      float a = dot(L, rd);
      float hh = max(length(L - rd * a), 0.05);
      float g = (atan((tv - a) / hh) - atan(-a / hh)) / hh;
      glow += lc * g * uBreath;
      // The lamp itself: a hard bright dot, if nothing's in front of it.
      if (a > 0.0 && a < tv + 0.3) core += lc * (1.0 - smoothstep(0.1 + a * 0.003, 0.16 + a * 0.004, hh));
    }
  }
  glow *= 0.035 + 0.05 * uRain;
  float gl = lum(glow);
  glow *= (gl < 0.03 ? 0.0 : gl < 0.08 ? 0.05 : gl < 0.2 ? 0.12 : gl < 0.5 ? 0.25 : 0.45) / max(gl, 1e-4);
  col += glow * uAirGlow + core * 1.5;

  // Rain: three layers at different distances, hidden behind anything nearer.
  for (int i = 0; i < 3; i++) {
    float dist = i == 0 ? 3.5 : i == 1 ? 8.0 : 16.0;
    if (dist > tv) continue;
    float scale = i == 0 ? 9.0 : i == 1 ? 17.0 : 30.0;
    vec2 uv = gl_FragCoord.xy / uRes.y;
    vec2 q = uv * vec2(scale, scale * 0.22);
    q.x += uv.y * scale * uSlant;
    q.y += uFall * (i == 0 ? 2.2 : i == 1 ? 1.6 : 1.1);
    vec2 c = floor(q);
    vec2 f = fract(q);
    float h = hash2(c + float(i) * 17.0);
    if (h > uRain * 0.55) continue;
    float x0 = 0.15 + 0.7 * hash2(c + 3.1);
    float len = 0.3 + 0.4 * hash2(c + 5.3);
    float y0 = hash2(c + 7.9) * (1.0 - len);
    float wpx = uRes.y / scale; // pixels per cell across
    float line = 1.0 - smoothstep(0.4, 1.1, abs(f.x - x0) * wpx);
    float along = (f.y - y0) / len;
    line *= step(0.0, along) * step(along, 1.0) * (1.0 - along);
    vec3 P = CAM + rd * dist;
    vec3 lit = toon(lightAt(P, normalize(CAM - P), vec4(1.0)) * 1.3);
    col += (vec3(0.07, 0.08, 0.1) + lit * 0.7) * line * (i == 0 ? 0.35 : i == 1 ? 0.45 : 0.4);
  }

  // Ink outlines: where depth jumps, the surface turns a corner, or the material changes.
  // Compared with all four neighbours so lines don't break up.
  if (carT > 1e8) {
    float c0 = 1.0 / t;
    float lap = 0.0, crease = 0.0, matEdge = 0.0;
    float m0 = g1.w;
    for (int i = 0; i < 4; i++) {
      ivec2 o1 = i == 0 ? ivec2(1, 0) : i == 1 ? ivec2(-1, 0) : i == 2 ? ivec2(0, 1) : ivec2(0, -1);
      vec4 pa = at(uPos, ip + o1), pb = at(uPos, ip - o1);
      lap = max(lap, abs(1.0 / pa.w + 1.0 / pb.w - 2.0 * c0) / c0);
      vec4 na = at(uNormal, ip + o1);
      crease = max(crease, 1.0 - dot(n, na.xyz));
      // Only draw a material line on one side, so it stays one pixel thin.
      if (i == 0 || i == 2) matEdge = max(matEdge, step(0.5, abs(na.w - m0)));
    }
    float near = step(t, 140.0);
    float edge = max(smoothstep(0.006, 0.02, lap), smoothstep(0.2, 0.4, crease) * near);
    edge = max(edge, matEdge * near * 0.8);
    col = mix(col, vec3(0.02, 0.02, 0.045), edge * 0.9);
  }

  col = 1.0 - exp(-col * 1.3 * uExposure); // gentle film curve
  o = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------------------
// 3. GLASS
// ---------------------------------------------------------------------------

export const GLASS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uScene, uFog;
uniform vec2 uRes;
uniform float uTime, uThick, uGrain, uMotion, uReveal, uHalo, uRoom;
uniform vec3 uFogTint;
uniform vec4 uRun[4]; // drops set running by the music: x (0..1 across), start time, speed, on
uniform vec4 uDigits;  // the clock on the sill: four digits (-1 blank)
uniform vec2 uClockOn; // colon lit, afternoon dot lit (12-hour clocks)
out vec4 o;

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
float sdBox2(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

// Water on the glass: still beads, and a few drops that run.
// p in units of the screen's shorter side. Returns (lens nudge xy, drop, trail).
vec4 water(vec2 p) {
  vec2 nudge = vec2(0.0);
  float drop = 0.0;
  // Beads.
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? 0.022 : 0.045;
    vec2 g = p / s + float(i) * 3.7;
    vec2 c = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = hash2(c);
    if (h > 0.45) continue;
    vec2 ctr = (vec2(hash2(c + 1.3), hash2(c + 2.9)) - 0.5) * 0.5;
    float r = 0.1 + 0.18 * hash2(c + 4.4);
    vec2 d = f - ctr;
    d.y *= 1.0 + 0.3 * step(0.0, -d.y); // heavier at the bottom
    float k = length(d) / r;
    if (k < 1.0) {
      nudge += -d / r * sqrt(1.0 - k * k) * s * 0.7;
      drop = max(drop, smoothstep(1.0, 0.8, k));
    }
  }
  // Runners: one per column, stop-start down the glass, leaving a clear trail.
  float trail = 0.0;
  float cw = 0.09;
  float col = floor(p.x / cw);
  float hc = hash2(vec2(col, 7.0));
  if (hc < 0.55) {
    float speed = 0.04 + 0.05 * hc;
    float tt = uTime * speed * uMotion + hc * 10.0;
    float y = 1.2 - fract(tt * 0.5) * 1.6 + 0.05 * sin(tt * 6.0 + hc * 20.0); // stutter
    float x = (col + 0.5) * cw + 0.012 * sin(p.y * 40.0 + hc * 9.0);
    vec2 d = vec2(p.x - x, (p.y - y) * 0.75);
    float r = 0.011;
    float k = length(d) / r;
    if (k < 1.0) {
      nudge += -d / r * sqrt(1.0 - k * k) * 0.02;
      drop = max(drop, smoothstep(1.0, 0.75, k));
    }
    if (p.y > y && p.y < y + 0.5) trail = (1.0 - smoothstep(0.003, 0.006, abs(p.x - x))) * (1.0 - (p.y - y) / 0.5);
  }
  // Drops the music sets off: each gathers for a moment at the top, then runs, stop-start.
  float top = uRes.y / min(uRes.x, uRes.y);
  for (int i = 0; i < 4; i++) {
    vec4 R = uRun[i];
    if (R.w < 0.5) continue;
    float age = (uTime - R.y) * uMotion;
    float grow = smoothstep(0.0, 0.8, age);
    float run = max(age - 0.8, 0.0);
    float y = top - 0.08 - R.z * (run + 0.3 * sin(run * 2.5));
    float x = R.x * uRes.x / min(uRes.x, uRes.y) + 0.008 * sin(p.y * 35.0 + R.x * 60.0);
    float r = 0.012 * grow;
    vec2 d = vec2(p.x - x, (p.y - y) * 0.75);
    float k = length(d) / max(r, 1e-4);
    if (k < 1.0) {
      nudge += -d / r * sqrt(1.0 - k * k) * 0.02;
      drop = max(drop, smoothstep(1.0, 0.75, k));
    }
    if (p.y > y && p.y < top) trail = max(trail, (1.0 - smoothstep(0.003, 0.006, abs(p.x - x))) * (1.0 - smoothstep(0.0, 0.7, p.y - y)));
  }
  return vec4(nudge, drop, trail);
}

// An old LED clock's seven segments. p: digit space, 1 unit = digit height, centred.
// Returns (distance to the nearest lit segment, distance to any segment).
vec2 digit(vec2 p, int d) {
  p.x -= p.y * 0.12; // the classic forward lean
  int bits = d == 0 ? 0x3F : d == 1 ? 0x06 : d == 2 ? 0x5B : d == 3 ? 0x4F : d == 4 ? 0x66 : d == 5 ? 0x6D
           : d == 6 ? 0x7D : d == 7 ? 0x07 : d == 8 ? 0x7F : d == 9 ? 0x6F : 0;
  float lit = 1e9, anyD = 1e9;
  for (int i = 0; i < 7; i++) {
    // a top, b top right, c bottom right, d bottom, e bottom left, f top left, g middle
    vec2 c = i == 0 ? vec2(0.0, 0.5) : i == 1 ? vec2(0.27, 0.25) : i == 2 ? vec2(0.27, -0.25) : i == 3 ? vec2(0.0, -0.5)
           : i == 4 ? vec2(-0.27, -0.25) : i == 5 ? vec2(-0.27, 0.25) : vec2(0.0);
    vec2 h = (i == 0 || i == 3 || i == 6) ? vec2(0.19, 0.035) : vec2(0.035, 0.19);
    float dd = sdBox2(p - c, h) - 0.012;
    anyD = min(anyD, dd);
    if (((bits >> i) & 1) == 1) lit = min(lit, dd);
  }
  return vec2(lit, anyD);
}

// A small black LED clock sitting on the sill, cel-shaded like everything else.
// base: where its bottom sits; U: digit height in pixels. Returns colour with alpha.
vec4 sillClock(vec2 P, vec2 base, float U) {
  vec2 hb = vec2(2.6, 0.95) * U;
  vec2 ctr = base + vec2(0.0, hb.y);
  float topH = 0.32 * U; // its top, seen from just above
  float dBody = sdBox2(P - ctr, hb) - 0.12 * U;
  float dTop = sdBox2(P - (ctr + vec2(0.0, hb.y + topH * 0.5)), vec2(hb.x - 0.1 * U, topH * 0.5));
  float dAll = min(dBody, dTop);
  vec3 ink = vec3(0.02, 0.018, 0.03);
  vec3 red = vec3(1.0, 0.16, 0.08);
  if (dAll > 1.5) {
    // Outside: a soft shadow where it sits, and a faint red glow on the sill in front.
    float glow = exp(-max(dBody, 0.0) / (0.9 * U)) * step(P.y, base.y + 0.3 * U);
    float sh = (1.0 - smoothstep(0.0, 0.3 * U, abs(P.y - base.y))) * (1.0 - smoothstep(hb.x, hb.x + 0.5 * U, abs(P.x - ctr.x))) * 0.5;
    return vec4(red * 0.05 * glow * (1.0 - sh), sh);
  }
  float room = min(uRoom, 1.0);
  vec3 col = dTop < dBody ? vec3(0.09, 0.08, 0.085) * room : vec3(0.035, 0.032, 0.036) * room;
  // The display window, sunk into the front.
  vec2 scr = vec2(2.2, 0.68) * U;
  float dScr = sdBox2(P - ctr, scr) - 0.05 * U;
  if (dScr < 0.0) {
    col = vec3(0.025, 0.006, 0.006);
    // Four digits and a colon. Unlit segments show faintly, as they do on old clocks.
    float lit = 1e9, anyD = 1e9;
    for (int i = 0; i < 4; i++) {
      float x = (float(i) - 1.5) * 0.92 + (i < 2 ? -0.18 : 0.18);
      vec2 dd = digit((P - ctr) / U - vec2(x, 0.0), int(uDigits[i]));
      lit = min(lit, dd.x);
      anyD = min(anyD, dd.y);
    }
    vec2 q = (P - ctr) / U;
    float colon = min(length(q - vec2(0.02, 0.2)), length(q - vec2(-0.02, -0.2))) - 0.055;
    if (uClockOn.x > 0.5) lit = min(lit, colon);
    anyD = min(anyD, colon);
    float pm = length(q - vec2(-1.95, 0.42)) - 0.05;
    if (uClockOn.y > 0.5) lit = min(lit, pm);
    float px = 1.0 / U;
    col = mix(col, vec3(0.1, 0.022, 0.02), 1.0 - smoothstep(-px, px, anyD));
    col += red * 0.18 * exp(-max(lit, 0.0) * 9.0); // the glow around lit segments
    col = mix(col, red * 1.3, 1.0 - smoothstep(-px, px, lit));
    col = mix(col, ink, 1.0 - smoothstep(0.0, 1.5, -dScr));
  }
  // A thin highlight where the front meets the top, then ink outlines.
  col += vec3(0.05, 0.04, 0.04) * room * (1.0 - smoothstep(0.0, 1.5, abs(P.y - (ctr.y + hb.y)))) * step(dBody, 0.0);
  col = mix(col, ink, 1.0 - smoothstep(0.0, 1.5, abs(dAll)));
  col = mix(col, ink, (1.0 - smoothstep(0.0, 1.2, abs(dBody))) * step(dTop, 0.5));
  return vec4(col, 1.0 - smoothstep(0.0, 1.5, dAll));
}

vec3 blurAt(vec2 uv, float lod) {
  float r = exp2(lod) / uRes.y * 0.6;
  return 0.25 * (textureLod(uScene, uv + vec2(r, r * 0.5), lod).rgb + textureLod(uScene, uv - vec2(r, r * 0.5), lod).rgb +
                 textureLod(uScene, uv + vec2(-r * 0.5, r), lod).rgb + textureLod(uScene, uv - vec2(-r * 0.5, r), lod).rgb);
}

void main() {
  vec2 P = gl_FragCoord.xy;
  vec2 uv = P / uRes;
  float md = min(uRes.x, uRes.y);
  float px = 1.0;

  // --- The window: opening, sashes, sill ---
  vec2 lo = vec2(0.05 * md, 0.15 * md);
  vec2 hi = vec2(uRes.x - 0.05 * md, uRes.y - 0.045 * md);
  vec2 oc = 0.5 * (lo + hi), oh = 0.5 * (hi - lo);
  float dOpen = sdBox2(P - oc, oh);
  float sash = 0.024 * md;
  float rail = 0.017 * md;
  float bar = 0.0085 * md;
  float midY = lo.y + (hi.y - lo.y) * 0.5;
  // Four panes: two sashes, each split by one upright bar.
  vec2 inLo = lo + sash, inHi = hi - sash;
  float midX = 0.5 * (lo.x + hi.x);
  float dGlass = 1e9;
  for (int i = 0; i < 4; i++) {
    float sx = float(i % 2), sy = float(i / 2);
    vec2 a = vec2(sx < 0.5 ? inLo.x : midX + bar, sy < 0.5 ? inLo.y : midY + rail);
    vec2 b = vec2(sx < 0.5 ? midX - bar : inHi.x, sy < 0.5 ? midY - rail : inHi.y);
    dGlass = min(dGlass, sdBox2(P - 0.5 * (a + b), 0.5 * (b - a)));
  }

  vec3 col;
  if (dGlass < 0.0) {
    vec2 p = P / md;
    vec4 w = water(p);
    vec2 sp = uv + w.xy * vec2(md / uRes.x, md / uRes.y) * -1.0;
    // Fog: thicker towards the bottom of the glass, cleared by wiping and by runners.
    float clear = texture(uFog, vec2(uv.x, 1.0 - uv.y)).r;
    clear = max(clear, w.w * 0.9);
    float fog = (1.0 - smoothstep(0.0, 1.0, clear)) * uThick * mix(1.0, 0.8, uv.y);
    fog *= 1.0 - w.z * 0.5;
    float lod = fog * 4.6 + w.z * 1.2;
    vec3 sharp = textureLod(uScene, sp, w.z * 0.8).rgb;
    vec3 soft = blurAt(sp, max(lod, 0.001));
    col = mix(sharp, soft, smoothstep(0.0, 0.25, fog));
    vec3 heavy = textureLod(uScene, uv, 6.0).rgb;
    vec3 fogCol = uFogTint + vec3(lum(heavy)) * 0.35 + heavy * 0.2;
    // Condensation catches the light in tiny specks.
    float speck = step(0.93, hash2(floor(P / 2.0))) * 0.5;
    col = mix(col, fogCol * (1.0 + speck * 0.4), fog * 0.45);
    // Halos around bright lights, in flat rings: wider in fog.
    vec3 bl = textureLod(uScene, uv, 3.0 + fog * 2.0).rgb;
    float hl = max(lum(bl) - uHalo, 0.0) * (0.6 + fog * 2.0);
    float ring = floor(hl * 9.0) / 9.0;
    col += normalize(bl + 1e-3) * ring * 0.4;
    // A thin bright rim on each drop, darker inside edge: they read as lenses.
    col += vec3(0.05, 0.055, 0.07) * w.z * (1.0 - w.z) * 2.5;
    // The faintest reflection of the room on the glass.
    col += vec3(0.02, 0.012, 0.008) * (1.0 - uv.y);
    // Until the street is built, just dark fogged glass; then it fades in.
    col = mix(uFogTint * 0.8 + w.z * 0.03, col, uReveal);
    // Ink line where glass meets frame.
    col = mix(col, vec3(0.02, 0.018, 0.03), 1.0 - smoothstep(0.0, 1.5 * px, -dGlass));
  } else {
    // Painted timber and plaster, lit by the street through the glass: cel steps.
    // The room gets brighter by day (uRoom), and the lit edges take the sky's colour.
    vec3 paint = vec3(0.17, 0.16, 0.15) * uRoom;
    vec3 lit = mix(vec3(0.42, 0.34, 0.27) * min(uRoom, 1.0), paint * 1.45 + uFogTint * 0.15, smoothstep(1.0, 2.5, uRoom));
    vec3 wall = vec3(0.07, 0.05, 0.065) * uRoom;
    float trim = 0.032 * md;
    bool inOpen = dOpen < 0.0;
    bool inTrim = !inOpen && dOpen < trim;
    // Sill: a ledge under the opening, its top seen from above.
    float sillTop = lo.y, sillFront = lo.y - 0.035 * md, sillBot = sillFront - 0.03 * md;
    bool sill = P.y < sillTop && P.y > sillBot && P.x > lo.x - trim * 1.6 && P.x < hi.x + trim * 1.6;
    if (sill) {
      bool top = P.y > sillFront;
      col = top ? mix(paint, lit, 0.75) : paint * 0.8;
      // Light from the window pools on the sill top near the glass.
      if (top) col += vec3(0.08, 0.05, 0.03) * min(uRoom, 1.0) * step(sillTop - 0.012 * md, P.y);
      float e = min(min(abs(P.y - sillTop), abs(P.y - sillFront)), abs(P.y - sillBot));
      e = min(e, min(abs(P.x - (lo.x - trim * 1.6)), abs(P.x - (hi.x + trim * 1.6))));
      col = mix(col, vec3(0.02, 0.018, 0.03), 1.0 - smoothstep(0.0, 1.6 * px, e));
    } else if (inOpen || inTrim) {
      col = paint;
      // The edge facing the glass catches the street light.
      if (inOpen && dGlass < 0.004 * md) col = lit;
      if (inTrim && dOpen < 0.006 * md) col = mix(paint, lit, 0.5);
      float e = inOpen ? min(dGlass, -dOpen) : min(dOpen, trim - dOpen);
      if (inOpen && abs(P.y - midY) < rail + 1.0) e = min(e, abs(abs(P.y - midY) - rail));
      col = mix(col, vec3(0.02, 0.018, 0.03), 1.0 - smoothstep(0.0, 1.6 * px, e));
    } else {
      // Wall: dark, a little warmer low down where a lamp in the room might be.
      col = wall + vec3(0.03, 0.015, 0.01) * step(P.y, uRes.y * 0.25) * step(P.x, uRes.x * 0.3);
      float e = dOpen - trim;
      col = mix(col, vec3(0.015, 0.012, 0.02), 1.0 - smoothstep(0.0, 1.6 * px, e));
    }
  }

  // The clock on the sill, to the right.
  {
    float U = max(0.024 * md, 10.0);
    vec2 base = vec2(lo.x + (hi.x - lo.x) * 0.8, lo.y - 0.022 * md + 0.12 * U); // on the sill's top, back from its front edge
    vec4 c = sillClock(P, base, U);
    col = mix(col + c.rgb * (1.0 - c.a), c.rgb, c.a);
  }

  // Grain and a soft vignette.
  float g = hash2(P + fract(uTime * 7.0) * 100.0) - 0.5;
  col += g * uGrain;
  vec2 v = uv - 0.5;
  col *= 1.0 - dot(v, v) * 0.5;
  o = vec4(col, 1.0);
}
`;
