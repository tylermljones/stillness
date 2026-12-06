// The stir. Turns pointer movement, and shaking the phone, into a few smooth
// numbers that the sound and visuals both read. Nothing here makes sound.

import { TUNING as T } from './tuning.ts';
import { smoothstep } from './maths.ts';
import type { Shake } from './shake.ts';

export interface StirState {
  /** 0 = perfectly still, 1 = stirred right up. Settles slowly once you stop. */
  energy: number;
  /** How far through settling it is, 0 (still stirring or holding) to 1 (settled). */
  settle: number;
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
  /** How hard the phone is being shaken, 0 to 1 (0 on laptops, or without permission). */
  shake: number;
  /** Which way the shake is going, field widths per second, like vx and vy. */
  shakeVx: number;
  shakeVy: number;
}

export function createStir(el: HTMLElement, shaker?: Shake) {
  const state: StirState = {
    energy: 0,
    settle: 1,
    gust: 0,
    x: 0.5,
    y: 0.5,
    vx: 0,
    vy: 0,
    px: 0.5,
    py: 0.5,
    shake: 0,
    shakeVx: 0,
    shakeVy: 0,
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

  // The settle: when you stop, hold for a moment, then glide down an S-curve.
  let stillFor = 0;
  let energyAtStill = 0;

  const follow = (from: number, to: number, seconds: number, dt: number) =>
    from + (to - from) * (1 - Math.exp(-dt / seconds));

  /** Advance by dt seconds. Call once per animation frame. */
  function update(dt: number) {
    // dt is real elapsed time, so settling keeps pace even if updates come
    // slowly (a hidden tab). Speed just needs a sensible floor to divide by.
    const vdt = Math.max(dt, 1 / 240);
    const vx = dx / vdt;
    const vy = dy / vdt;
    dx = 0;
    dy = 0;
    state.vx = vx;
    state.vy = vy;
    const pointer = Math.min(1, Math.hypot(vx, vy) / T.fullStirSpeed);

    // Shaking: above a calm hand's wobble, scaled to a firm shake, and smoothed
    // so a single bump only stirs a little.
    if (shaker) {
      const m = shaker.take();
      const raw = Math.min(1, Math.max(0, (m.peak - T.shakeDeadZone) / (T.shakeFull - T.shakeDeadZone)));
      state.shake = follow(state.shake, raw, raw > state.shake ? T.shakeRise : T.shakeFall, dt);
      const len = Math.hypot(m.sideways, m.up) || 1;
      state.shakeVx = (m.sideways / len) * state.shake * T.fullStirSpeed;
      state.shakeVy = (-m.up / len) * state.shake * T.fullStirSpeed;
    }
    // Whichever is stronger counts, so a finger and a jiggling phone don't add up.
    const stir = Math.max(pointer, state.shake);

    state.gust = follow(state.gust, stir, stir > state.gust ? T.gustRise : T.gustFall, dt);

    if (stir > T.stillThreshold) {
      stillFor = 0;
      state.settle = 0;
      state.energy = Math.min(1, state.energy + stir * T.energyRise * dt);
      energyAtStill = state.energy;
    } else {
      // Exponential draining changes most right after you stop, which feels
      // abrupt. An S-curve starts gently, glides, then lands softly.
      stillFor += dt;
      const p = Math.min(1, Math.max(0, (stillFor - T.settleDelay) / T.settleTime));
      state.settle = p;
      state.energy = energyAtStill * (1 - smoothstep(0, 1, p));
    }

    // A moving finger always sets the place; otherwise a shake goes where the phone is tilted.
    if (pointer > 0) {
      state.x = follow(state.x, state.px, T.positionSmoothing, dt);
      state.y = follow(state.y, state.py, T.positionSmoothing, dt);
    } else if (shaker && state.shake > T.stillThreshold) {
      state.x = follow(state.x, shaker.tiltX, T.positionSmoothing, dt);
      state.y = follow(state.y, shaker.tiltY, T.positionSmoothing, dt);
    }
  }

  return { state, update };
}
