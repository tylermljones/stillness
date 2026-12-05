// The fogged window (a sketch, open /?window). Amber city lights sit blurred
// behind condensation. Moving wipes the glass: where you've wiped, the lights
// snap into focus and a few drips run down. Be still and the fog breathes back
// over about a minute, the same pace the music settles. Below, a wet road
// mirrors the lights, but only once you're still.
//
// Nothing here is really blurred (too costly on phones). Each light is drawn
// twice, as a sharp point and as a soft out-of-focus disc, mixed by how clear
// the glass is in front of it. The fog is a small grid, stretched to fill the
// screen, so its edges come out soft for free.

import type { StirState } from './energy.ts';
import { TUNING } from './tuning.ts';

const W = TUNING.window;

interface Light {
  x: number; // 0..1 across
  y: number; // 0..1 down
  near: number; // 0 far .. 1 near: near lights blur into bigger discs
  colour: number; // index into PALETTE
  bright: number;
  phase: number;
  flicker: number; // flicker speed
  speed: number; // sideways travel, screen widths per second (0 for most)
}

interface Drip {
  x: number; // px
  y: number; // px
  r: number;
  v: number; // px per second while sliding
  pause: number; // seconds left paused
  left: number; // px left to travel
}

// Sodium amber (mostly), warm white, cold blue-white, the odd red tail light.
const PALETTE: [number, number, number][] = [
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

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function sprite(size: number, paint: (g: CanvasRenderingContext2D, c: number) => void) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  paint(cv.getContext('2d')!, size / 2);
  return cv;
}

export function createWindow(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0;
  let h = 0;
  let dpr = 1;

  // --- Sprites: each colour drawn once as a sharp point and as a bokeh disc ---
  const sharp = PALETTE.map(([r, gg, b]) =>
    sprite(64, (s, c) => {
      const grad = s.createRadialGradient(c, c, 0, c, c, c);
      grad.addColorStop(0, 'rgba(255, 250, 240, 1)');
      grad.addColorStop(0.08, `rgba(${r}, ${gg}, ${b}, 0.95)`);
      grad.addColorStop(0.25, `rgba(${r}, ${gg}, ${b}, 0.25)`);
      grad.addColorStop(1, `rgba(${r}, ${gg}, ${b}, 0)`);
      s.fillStyle = grad;
      s.fillRect(0, 0, c * 2, c * 2);
    }),
  );
  // A camera's out-of-focus light: a fairly even disc, a touch brighter at the rim.
  const bokeh = PALETTE.map(([r, gg, b]) =>
    sprite(128, (s, c) => {
      const grad = s.createRadialGradient(c, c, 0, c, c, c);
      grad.addColorStop(0, `rgba(${r}, ${gg}, ${b}, 0.32)`);
      grad.addColorStop(0.7, `rgba(${r}, ${gg}, ${b}, 0.36)`);
      grad.addColorStop(0.88, `rgba(${r}, ${gg}, ${b}, 0.44)`);
      grad.addColorStop(1, `rgba(${r}, ${gg}, ${b}, 0)`);
      s.fillStyle = grad;
      s.fillRect(0, 0, c * 2, c * 2);
    }),
  );
  // A wet-road reflection: a tall soft streak, brightest near the top.
  const streak = PALETTE.map(([r, gg, b]) =>
    sprite(64, (s, c) => {
      const across = s.createLinearGradient(0, 0, c * 2, 0);
      across.addColorStop(0, `rgba(${r}, ${gg}, ${b}, 0)`);
      across.addColorStop(0.5, `rgba(${r}, ${gg}, ${b}, 1)`);
      across.addColorStop(1, `rgba(${r}, ${gg}, ${b}, 0)`);
      s.fillStyle = across;
      s.fillRect(0, 0, c * 2, c * 2);
      s.globalCompositeOperation = 'destination-in';
      const down = s.createLinearGradient(0, 0, 0, c * 2);
      down.addColorStop(0, 'rgba(0, 0, 0, 0)');
      down.addColorStop(0.12, 'rgba(0, 0, 0, 0.9)');
      down.addColorStop(0.45, 'rgba(0, 0, 0, 0.45)');
      down.addColorStop(1, 'rgba(0, 0, 0, 0)');
      s.fillStyle = down;
      s.fillRect(0, 0, c * 2, c * 2);
    }),
  );
  // Film grain: one tile of noise, shifted about each frame.
  const grainTile = sprite(128, (s) => {
    const img = s.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() < 0.5 ? 0 : 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = Math.random() * 255;
    }
    s.putImageData(img, 0, 0);
  });
  const grain = g.createPattern(grainTile, 'repeat')!;

  // --- Fog: a small grid of "clearness", 0 fogged .. 1 just wiped ---
  let gw = 0;
  let gh = 0;
  let clear = new Float32Array(0);
  let next = new Float32Array(0);
  let age = new Float32Array(0); // seconds since each cell was last wiped
  let rough = new Float32Array(0); // fixed per-cell noise, for ragged edges
  const fogCanvas = document.createElement('canvas');
  const fg = fogCanvas.getContext('2d')!;
  let fogImg: ImageData | null = null;
  let backdrop: HTMLCanvasElement | null = null;

  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const ow = gw;
    const oh = gh;
    const old = clear;
    gw = Math.max(1, Math.ceil(w / W.fogCell));
    gh = Math.max(1, Math.ceil(h / W.fogCell));
    clear = new Float32Array(gw * gh);
    next = new Float32Array(gw * gh);
    age = new Float32Array(gw * gh).fill(1e6);
    rough = new Float32Array(gw * gh).map(() => Math.random());
    // Keep what was wiped, roughly, if the screen changes size.
    if (ow) for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const sx = Math.min(ow - 1, Math.floor((x / gw) * ow));
      const sy = Math.min(oh - 1, Math.floor((y / gh) * oh));
      clear[y * gw + x] = old[sy * ow + sx];
    }
    fogCanvas.width = gw;
    fogCanvas.height = gh;
    fogImg = fg.createImageData(gw, gh);
    backdrop = makeBackdrop();
  };

  // The night behind the glass: deep blue at the top, a faint warm city glow
  // low down, near-black road.
  function makeBackdrop() {
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    const b = cv.getContext('2d')!;
    b.scale(dpr, dpr);
    const grad = b.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#04050a');
    grad.addColorStop(W.horizon * 0.75, '#0b0a0d');
    grad.addColorStop(W.horizon, '#1a120c');
    grad.addColorStop(Math.min(1, W.horizon + 0.02), '#0a0807');
    grad.addColorStop(1, '#030304');
    b.fillStyle = grad;
    b.fillRect(0, 0, w, h);
    return cv;
  }

  resize();
  window.addEventListener('resize', resize);

  // --- Lights: rows of streetlights and windows in the upper part ---
  const count = w * h < 500_000 ? W.lightsSmall : W.lightsLarge;
  const rows = [0.18, 0.32, 0.44, 0.53, 0.6].map((r) => r * (W.horizon / 0.64));
  const lights: Light[] = Array.from({ length: count }, () => {
    const row = rows[Math.floor(Math.random() * rows.length)];
    const near = Math.random() ** 2.2;
    return {
      x: Math.random(),
      y: Math.min(W.horizon - 0.01, row + (Math.random() - 0.5) * 0.08),
      near,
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

  const drips: Drip[] = [];
  let dripDebt = 0;

  /** Clear the glass in a soft round patch, with a ragged edge. */
  function stamp(px: number, py: number, radius: number, amount: number) {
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
    [clear, next] = [next, clear];
  }

  function drawFog() {
    const d = fogImg!.data;
    const [r, gg, b] = W.fogColour;
    for (let i = 0, j = 0; i < clear.length; i++, j += 4) {
      d[j] = r;
      d[j + 1] = gg;
      d[j + 2] = b;
      d[j + 3] = (1 - smooth(clear[i])) * W.fogAlpha * 255;
    }
    fg.putImageData(fogImg!, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(fogCanvas, 0, 0, w, h);
  }

  const clearAt = (px: number, py: number) => {
    const x = Math.min(gw - 1, Math.max(0, Math.floor(px / W.fogCell)));
    const y = Math.min(gh - 1, Math.max(0, Math.floor(py / W.fogCell)));
    return smooth(clear[y * gw + x]);
  };

  let time = 0;

  function draw(s: StirState, dt: number) {
    time += dt;
    wipe();
    updateDrips(dt);
    updateFog(dt);

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.drawImage(backdrop!, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = 'lighter';

    const horizonY = h * W.horizon;
    const calm = smooth(clamp01(1 - s.energy * 1.4));
    const unrest = reduceMotion ? 0 : Math.min(1, s.gust + s.energy * 0.5);
    const unit = Math.min(w, h);

    for (const L of lights) {
      L.x += L.speed * dt;
      if (L.x < -0.05) L.x += 1.1;
      if (L.x > 1.05) L.x -= 1.1;
      const x = L.x * w;
      const y = L.y * h;
      const flick = 0.85 + 0.15 * Math.sin(time * L.flicker * 6 + L.phase);
      const b = L.bright * flick;
      const c = clearAt(x, y);

      // Sharp where the glass has been wiped (and a faint core either way).
      // The out-of-focus disc is drawn later, on top of the fog.
      const sr = unit * (0.016 + 0.03 * L.near);
      g.globalAlpha = Math.min(1, (0.12 + 0.88 * c) * b);
      g.drawImage(sharp[L.colour], x - sr, y - sr, sr * 2, sr * 2);

      // The wet road: a tall smear below the horizon, only when you're still.
      const refl = W.reflection * calm * b;
      if (refl > 0.01) {
        const ry = horizonY + (horizonY - y) * 0.25;
        const rh = unit * (0.1 + 0.3 * L.near);
        const rw = sr * (1.2 + 1.5 * L.near);
        g.globalAlpha = refl * (1 - unrest * 0.6);
        if (unrest < 0.05) {
          // Calm water: one unbroken smear.
          g.drawImage(streak[L.colour], x - rw / 2, ry, rw, rh);
        } else {
          // Stirred: drawn in slices that sway apart, so the mirror breaks up.
          const slices = 4;
          for (let k = 0; k < slices; k++) {
            const sway = Math.sin(time * 3 + k * 1.7 + L.phase) * unrest * unit * 0.02;
            g.drawImage(streak[L.colour], 0, (k * 64) / slices, 64, 64 / slices,
              x - rw / 2 + sway, ry + (k * rh) / slices, rw, rh / slices);
          }
        }
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

    drawFog();

    // Fogged glass catches the light: each light blooms into a soft disc there.
    g.globalCompositeOperation = 'lighter';
    for (const L of lights) {
      const x = L.x * w;
      const y = L.y * h;
      const c = clearAt(x, y);
      if (c > 0.98) continue;
      const b = L.bright * (0.85 + 0.15 * Math.sin(time * L.flicker * 6 + L.phase));
      const br = unit * (0.012 + 0.045 * L.near);
      g.globalAlpha = (1 - c) * b * 0.75;
      g.drawImage(bokeh[L.colour], x - br, y - br, br * 2, br * 2);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

    // Drips sit on the glass, in front of the fog: a small bead with a highlight.
    for (const d of drips) {
      g.fillStyle = 'rgba(200, 210, 225, 0.22)';
      g.beginPath();
      g.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255, 245, 230, 0.5)';
      g.beginPath();
      g.arc(d.x - d.r * 0.3, d.y - d.r * 0.35, d.r * 0.35, 0, Math.PI * 2);
      g.fill();
    }

    // Film grain.
    if (W.grain > 0) {
      const ox = Math.floor(Math.random() * 128);
      const oy = Math.floor(Math.random() * 128);
      g.globalAlpha = W.grain;
      g.translate(-ox, -oy);
      g.fillStyle = grain;
      g.fillRect(0, 0, w + 128, h + 128);
      g.globalAlpha = 1;
    }
  }

  return { draw };
}
