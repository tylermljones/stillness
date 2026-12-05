// The fogged window, plain-canvas painter (a sketch, open /?window). Amber city lights sit blurred
// behind condensation. Moving wipes the glass: where you've wiped, the lights
// snap into focus and a few drips run down. Be still and the fog breathes back
// over about a minute, the same pace the music settles. Below, a wet road
// mirrors the lights, but only once you're still.
//
// Nothing here is really blurred (too costly on phones). Each light is drawn
// twice, as a sharp point and as a soft out-of-focus disc, mixed by how clear
// the glass is in front of it. The fog is a small grid, stretched to fill the
// screen, so its edges come out soft for free. The window itself (fog,
// wiping, drips, lights) lives in `glass.ts`.

import type { StirState } from './energy.ts';
import { TUNING } from './tuning.ts';
import { PALETTE, clamp01, createGlass, smooth } from './glass.ts';

const W = TUNING.window;

function sprite(size: number, paint: (g: CanvasRenderingContext2D, c: number) => void) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  paint(cv.getContext('2d')!, size / 2);
  return cv;
}

export function createWindow(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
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

  const glass = createGlass(canvas);
  const { lights, drips } = glass;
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

    glass.resize(w, h);
    const { gw, gh } = glass;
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

  function drawFog() {
    const d = fogImg!.data;
    const [r, gg, b] = W.fogColour;
    const clear = glass.clear;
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

  function draw(s: StirState, dt: number) {
    glass.update(dt);
    const time = glass.time;
    const clearAt = glass.clearAt;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.drawImage(backdrop!, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = 'lighter';

    const horizonY = h * W.horizon;
    const calm = smooth(clamp01(1 - s.energy * 1.4));
    const unrest = glass.reduceMotion ? 0 : Math.min(1, s.gust + s.energy * 0.5);
    const unit = Math.min(w, h);

    for (const L of lights) {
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
