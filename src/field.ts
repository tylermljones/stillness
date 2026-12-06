// The star field: soft points of light pushed around by the pointer, glowing
// with energy and drifting slowly when settled. Moving stars draw a short
// fading tail behind them. The canvas is cleared fully every frame: the old
// approach (dimming the last frame) left dotted trails and grey smudges that
// never quite faded.

import type { StirState } from './energy.ts';

interface Mote {
  x: number; // 0..1 across
  y: number; // 0..1 down
  vx: number;
  vy: number;
  size: number;
  phase: number;
}

// Tail length: how far back along its path a moving star's tail reaches.
const TAIL_SECONDS = 0.15;
const MAX_TAIL_PX = 120;

export function createField(canvas: HTMLCanvasElement) {
  const g = canvas.getContext('2d')!;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0;
  let h = 0;
  let dpr = 1;

  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };
  resize();
  window.addEventListener('resize', resize);

  // Fewer on small screens: phones have the audio to look after.
  const count = w * h < 500_000 ? 220 : 420;
  const motes: Mote[] = Array.from({ length: count }, () => ({
    x: Math.random(),
    y: Math.random(),
    vx: 0,
    vy: 0,
    size: 0.6 + Math.random() * 1.6,
    phase: Math.random() * Math.PI * 2,
  }));

  let time = 0;

  function draw(s: StirState, dt: number) {
    time += dt;
    const aspect = h / Math.max(1, w);
    const push = reduceMotion ? 0.15 : 1;
    const reach = 0.12; // how far the pointer's influence spreads, in field widths

    for (const m of motes) {
      // Slow ambient drift, a gentle swirl that never stops.
      const drift = reduceMotion ? 0.002 : 0.006;
      m.vx += Math.sin(m.y * 6 + time * 0.07 + m.phase) * drift * dt;
      m.vy += Math.cos(m.x * 5 + time * 0.05) * drift * dt * 0.6;

      // The stir: motes near the pointer get carried along with it.
      const dx = m.x - s.px;
      const dy = (m.y - s.py) * aspect;
      const d2 = dx * dx + dy * dy;
      if (d2 < reach * reach) {
        const f = (1 - Math.sqrt(d2) / reach) * push * dt * 6;
        m.vx += s.vx * f;
        m.vy += (s.vy / aspect) * f;
      }

      // Shaking the phone: every mote gets a nudge the way it's shaken, each a
      // little differently, like a snow globe.
      if (s.shake > 0.01) {
        const f = push * dt * 0.6 * (0.5 + Math.sin(m.phase * 7.3) * 0.5);
        m.vx += s.shakeVx * f;
        m.vy += (s.shakeVy / aspect) * f;
      }

      m.vx *= Math.exp(-dt * 1.2);
      m.vy *= Math.exp(-dt * 1.2);
      m.x = (m.x + m.vx * dt + 1) % 1;
      m.y = (m.y + m.vy * dt + 1) % 1;
    }

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';

    const glow = 0.18 + 0.7 * s.energy;
    for (const m of motes) {
      const speed = Math.min(1, Math.hypot(m.vx, m.vy) * 8);
      const twinkle = 0.75 + 0.25 * Math.sin(time * 0.8 + m.phase);
      const a = Math.min(1, (glow + speed * 0.6) * twinkle) * 0.55;
      const rgb = `${Math.round(200 + 40 * speed)}, ${Math.round(205 + 20 * speed)}, 230`;
      const x = m.x * w;
      const y = m.y * h;
      const r = m.size * (1 + speed);

      // Tail: where the star was a moment ago, fading to nothing.
      const tx = x - m.vx * w * TAIL_SECONDS;
      const ty = y - m.vy * h * TAIL_SECONDS;
      const len = Math.hypot(x - tx, y - ty);
      if (len > 1.5) {
        const k = len > MAX_TAIL_PX ? MAX_TAIL_PX / len : 1;
        const ex = x + (tx - x) * k;
        const ey = y + (ty - y) * k;
        const grad = g.createLinearGradient(x, y, ex, ey);
        grad.addColorStop(0, `rgba(${rgb}, ${a * 0.7})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        g.strokeStyle = grad;
        g.lineWidth = r * 1.6;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(ex, ey);
        g.stroke();
      }

      g.fillStyle = `rgba(${rgb}, ${a})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }

  return { draw };
}
