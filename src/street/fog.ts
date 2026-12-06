// The fog on the glass: a coarse grid, 0 fogged .. 1 just wiped. Moving the
// pointer wipes it; after a few seconds it creeps back in from the edges.
// Uploaded each frame as a small texture the glass shader reads.

import { TUNING } from '../tuning.ts';
import { clamp01 } from '../maths.ts';

const T = TUNING.street;

export function createFog(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement) {
  const texture = gl.createTexture()!;
  let gw = 0;
  let gh = 0;
  let clear = new Float32Array(0);
  let next = new Float32Array(0);
  let age = new Float32Array(0);
  let rough = new Float32Array(0);
  let bytes = new Uint8Array(0);

  /** Match the grid to the canvas, keeping roughly what was wiped. */
  function resize() {
    const ngw = Math.max(1, Math.ceil(canvas.clientWidth / T.fogCell));
    const ngh = Math.max(1, Math.ceil(canvas.clientHeight / T.fogCell));
    if (ngw === gw && ngh === gh) return;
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
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gw, gh, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  // --- Wiping: every pointer movement is kept as a segment, stamped next frame ---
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

  // Shaking has no spot on the screen, so it clears soft patches spread over the glass.
  let patchesDue = 0;

  /** shake: how hard the phone is being shaken, 0 to 1. */
  function update(dt: number, shake = 0) {
    const md = Math.min(canvas.clientWidth, canvas.clientHeight);
    const radius = Math.max(T.brushMin, Math.min(T.brushMax, md * T.brush));
    for (let k = 0; k < pending.length; k += 4) {
      const [x0, y0, x1, y1] = [pending[k], pending[k + 1], pending[k + 2], pending[k + 3]];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (radius * 0.35)));
      for (let s = 1; s <= steps; s++) stamp(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps, radius);
    }
    pending.length = 0;
    patchesDue += shake * TUNING.shakeFogPatches * dt;
    for (; patchesDue >= 1; patchesDue--) {
      stamp(Math.random() * canvas.clientWidth, Math.random() * canvas.clientHeight, radius * (TUNING.shakeFogSizeLight + (TUNING.shakeFogSizeFull - TUNING.shakeFogSizeLight) * shake));
    }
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
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gw, gh, gl.RED, gl.UNSIGNED_BYTE, bytes);
  }

  return { texture, resize, update };
}
