// The window itself, with no drawing: the lights out in the city, the fog on
// the glass, wiping it with the pointer, and the drips that run from a wipe.
// Two painters read this: `window.ts` (plain canvas, /?window) and
// `glass-gl.ts` (a shader, /?glass).
//
// The fog is a small grid of "clearness" numbers, 0 fogged to 1 just wiped.
// Wiping paints clearness in; after a few seconds it fades back, creeping in
// from the edges, at about the pace the music settles.

import { TUNING } from './tuning.ts';

const W = TUNING.window;

export interface Light {
  x: number; // 0..1 across
  y: number; // 0..1 down
  near: number; // 0 far .. 1 near: near lights blur into bigger discs
  colour: number; // index into PALETTE
  bright: number;
  phase: number;
  flicker: number; // flicker speed
  speed: number; // sideways travel, screen widths per second (0 for most)
}

export interface Drip {
  x: number; // px
  y: number; // px
  r: number;
  v: number; // px per second while sliding
  pause: number; // seconds left paused
  left: number; // px left to travel
}

// Sodium amber (mostly), warm white, cold blue-white, the odd red tail light.
export const PALETTE: [number, number, number][] = [
  [255, 158, 58],
  [255, 176, 92],
  [244, 200, 140],
  [190, 210, 255],
  [255, 84, 60],
];
const pickColour = () => {
  const r = Math.random();
  return r < 0.45 ? 0 : r < 0.7 ? 1 : r < 0.84 ? 2 : r < 0.94 ? 3 : 4;
};

export const smooth = (t: number) => t * t * (3 - 2 * t);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export type Glass = ReturnType<typeof createGlass>;

export function createGlass(canvas: HTMLCanvasElement, maxLights = Infinity) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const glass = {
    reduceMotion,
    w: 0,
    h: 0,
    gw: 0,
    gh: 0,
    clear: new Float32Array(0),
    lights: [] as Light[],
    drips: [] as Drip[],
    time: 0,
    resize,
    update,
    clearAt,
  };

  let next = new Float32Array(0);
  let age = new Float32Array(0); // seconds since each cell was last wiped
  let rough = new Float32Array(0); // fixed per-cell noise, for ragged edges

  function resize(w: number, h: number) {
    const { gw: ow, gh: oh, clear: old } = glass;
    const gw = Math.max(1, Math.ceil(w / W.fogCell));
    const gh = Math.max(1, Math.ceil(h / W.fogCell));
    const clear = new Float32Array(gw * gh);
    // Keep what was wiped, roughly, if the screen changes size.
    if (ow) for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const sx = Math.min(ow - 1, Math.floor((x / gw) * ow));
      const sy = Math.min(oh - 1, Math.floor((y / gh) * oh));
      clear[y * gw + x] = old[sy * ow + sx];
    }
    Object.assign(glass, { w, h, gw, gh, clear });
    next = new Float32Array(gw * gh);
    age = new Float32Array(gw * gh).fill(1e6);
    rough = new Float32Array(gw * gh).map(() => Math.random());
  }
  resize(canvas.clientWidth, canvas.clientHeight);

  // --- Lights: rows of streetlights and windows in the upper part ---
  const count = Math.min(
    maxLights,
    glass.w * glass.h < 500_000 ? W.lightsSmall : W.lightsLarge,
  );
  const rows = [0.18, 0.32, 0.44, 0.53, 0.6].map((r) => r * (W.horizon / 0.64));
  glass.lights = Array.from({ length: count }, () => {
    const row = rows[Math.floor(Math.random() * rows.length)];
    return {
      x: Math.random(),
      y: Math.min(W.horizon - 0.01, row + (Math.random() - 0.5) * 0.08),
      near: Math.random() ** 2.2,
      colour: pickColour(),
      bright: 0.35 + Math.random() * 0.65,
      phase: Math.random() * Math.PI * 2,
      flicker: 0.05 + Math.random() * 0.4,
      speed:
        !reduceMotion && Math.random() < W.movingLights
          ? (Math.random() < 0.5 ? -1 : 1) * (0.004 + Math.random() * 0.01)
          : 0,
    };
  });

  // --- Wiping: our own pointer path, so a new touch doesn't draw a line from the last ---
  const pending: number[] = []; // x0, y0, x1, y1 segments in px
  let last: { x: number; y: number } | null = null;
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (last) pending.push(last.x, last.y, x, y);
    last = { x, y };
  });
  const lift = () => (last = null);
  canvas.addEventListener('pointerdown', lift);
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('pointerleave', lift);

  let dripDebt = 0;

  /** Clear the glass in a soft round patch, with a ragged edge. */
  function stamp(px: number, py: number, radius: number, amount: number) {
    const { gw, gh, clear } = glass;
    const cr = radius / W.fogCell;
    const cx = px / W.fogCell;
    const cy = py / W.fogCell;
    const x0 = Math.max(0, Math.floor(cx - cr));
    const x1 = Math.min(gw - 1, Math.ceil(cx + cr));
    const y0 = Math.max(0, Math.floor(cy - cr));
    const y1 = Math.min(gh - 1, Math.ceil(cy + cr));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * gw + x;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / cr;
        if (d >= 1.15) continue;
        // Solid in the middle, frayed towards the rim.
        const v = clamp01((1.15 - d) * 2.2 - (rough[i] - 0.5) * 0.9) * amount;
        if (v > clear[i]) clear[i] = v;
        if (v > 0.3) age[i] = 0;
      }
    }
  }

  function wipe() {
    const { w, h, drips } = glass;
    const radius = Math.max(W.brushMin, Math.min(W.brushMax, Math.min(w, h) * W.brush));
    for (let k = 0; k < pending.length; k += 4) {
      const [x0, y0, x1, y1] = [pending[k], pending[k + 1], pending[k + 2], pending[k + 3]];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(len / (radius * 0.35)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        stamp(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius, 1);
      }
      // Wiping gathers water at the bottom of the stroke: now and then it runs.
      dripDebt += (len / 100) * W.dripRate;
      while (!reduceMotion && dripDebt >= 1) {
        dripDebt -= Math.random() * 2;
        if (drips.length >= W.maxDrips) continue;
        drips.push({
          x: x1 + (Math.random() - 0.5) * radius,
          y: y1 + radius * (0.7 + Math.random() * 0.3),
          r: 1.6 + Math.random() * 1.8,
          v: 30 + Math.random() * 70,
          pause: 0.3 + Math.random() * 1.2,
          left: 40 + Math.random() * h * 0.45,
        });
      }
    }
    pending.length = 0;
  }

  function updateDrips(dt: number) {
    const { h, drips } = glass;
    for (let i = drips.length - 1; i >= 0; i--) {
      const d = drips[i];
      if (d.pause > 0) {
        d.pause -= dt;
        continue;
      }
      const dy = d.v * dt;
      d.y += dy;
      d.left -= dy;
      d.x += (Math.random() - 0.5) * 0.6;
      stamp(d.x, d.y, d.r * 2.2, 0.85); // the thin clear line it leaves
      if (Math.random() < dt * 0.8) d.pause = 0.2 + Math.random() * 1.5; // stop-start
      if (d.left <= 0 || d.y > h + 10) drips.splice(i, 1);
    }
  }

  /** Fog returns: nothing for a few seconds, then it creeps back from the edges. */
  function updateFog(dt: number) {
    const { gw, gh, clear } = glass;
    const fall = dt / W.fogTime;
    const creep = Math.min(1, dt * W.fogCreep);
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        let c = clear[i];
        age[i] += dt;
        if (c > 0 && age[i] > W.fogDelay) {
          // Fog creeps in from foggier neighbours (it can only close in, not open up).
          const n =
            (clear[x > 0 ? i - 1 : i] +
              clear[x < gw - 1 ? i + 1 : i] +
              clear[y > 0 ? i - gw : i] +
              clear[y < gh - 1 ? i + gw : i]) *
            0.25;
          if (n < c) c += (n - c) * creep;
          c -= fall;
        }
        next[i] = c < 0 ? 0 : c;
      }
    }
    [glass.clear, next] = [next, clear];
  }

  /** Advance by dt seconds: wipes, drips, fog, and the slow-moving lights. */
  function update(dt: number) {
    glass.time += dt;
    wipe();
    updateDrips(dt);
    updateFog(dt);
    for (const L of glass.lights) {
      L.x += L.speed * dt;
      if (L.x < -0.05) L.x += 1.1;
      if (L.x > 1.05) L.x -= 1.1;
    }
  }

  /** How clear the glass is at a point (px), eased, 0 fogged to 1 clear. */
  function clearAt(px: number, py: number) {
    const { gw, gh, clear } = glass;
    const x = Math.min(gw - 1, Math.max(0, Math.floor(px / W.fogCell)));
    const y = Math.min(gh - 1, Math.max(0, Math.floor(py / W.fogCell)));
    return smooth(clear[y * gw + x]);
  }

  return glass;
}
