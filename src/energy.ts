// The stir. Turns pointer movement into a few smooth numbers that the sound
// and visuals both read. Nothing here makes sound.

import { TUNING as T } from './tuning.ts';

export interface StirState {
  /** 0 = perfectly still, 1 = stirred right up. Drains slowly on its own. */
  energy: number;
  /** How hard you're stirring right now, 0 to 1. Quick to rise, a second or two to fall. */
  gust: number;
  /** Where you're stirring, 0 to 1 across and down. Smoothed. */
  x: number;
  y: number;
  /** Pointer velocity this frame, field widths per second (for the visuals). */
  vx: number;
  vy: number;
  /** Raw pointer position this frame, 0 to 1 (for the visuals). */
  px: number;
  py: number;
  /** How likely each chime note is to play right now, 0 to 1. */
  chimeChance: number;
  /** False after the chimes ring, until the gust dies down. */
  chimeArmed: boolean;
}

export function createStir(el: HTMLElement) {
  const state: StirState = {
    energy: 0,
    gust: 0,
    x: 0.5,
    y: 0.5,
    vx: 0,
    vy: 0,
    px: 0.5,
    py: 0.5,
    chimeChance: 0,
    chimeArmed: true,
  };

  // Pointer movement since the last frame, in field widths.
  let dx = 0;
  let dy = 0;
  let last: { x: number; y: number } | null = null;

  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    const unit = Math.max(1, r.width);
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (last) {
      dx += (x - last.x) / unit;
      dy += (y - last.y) / unit;
    }
    last = { x, y };
    state.px = x / unit;
    state.py = y / Math.max(1, r.height);
  });
  // A new touch shouldn't count as a leap from where the last one ended.
  const lift = () => (last = null);
  el.addEventListener('pointerdown', lift);
  el.addEventListener('pointerup', lift);
  el.addEventListener('pointercancel', lift);
  el.addEventListener('pointerleave', lift);

  const follow = (from: number, to: number, seconds: number, dt: number) =>
    from + (to - from) * (1 - Math.exp(-dt / seconds));

  /** Advance by dt seconds. Call once per animation frame. */
  function update(dt: number) {
    dt = Math.min(dt, 0.1); // a hidden tab can hand us a huge gap
    const vx = dx / dt;
    const vy = dy / dt;
    dx = 0;
    dy = 0;
    state.vx = vx;
    state.vy = vy;
    const stir = Math.min(1, Math.hypot(vx, vy) / T.fullStirSpeed);

    state.gust = follow(state.gust, stir, stir > state.gust ? T.gustRise : T.gustFall, dt);

    state.energy *= Math.pow(0.5, dt / T.energyHalfLife);
    state.energy = Math.min(1, state.energy + stir * T.energyRise * dt);

    if (stir > 0) {
      state.x = follow(state.x, state.px, T.positionSmoothing, dt);
      state.y = follow(state.y, state.py, T.positionSmoothing, dt);
    }

    // Chimes: ring when the gust crosses the line, then wait until it calms down.
    if (state.chimeArmed && state.gust > T.chimeOn) {
      state.chimeChance = Math.max(state.chimeChance, T.chimeBurst);
      state.chimeArmed = false;
    } else if (!state.chimeArmed && state.gust < T.chimeRearm) {
      state.chimeArmed = true;
    }
    state.chimeChance *= Math.exp(-dt / T.chimeFade);
  }

  return { state, update };
}
