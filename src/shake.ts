// Shaking the phone. Reads the motion sensor and keeps a few raw numbers that
// energy.ts turns into stirring: how hard the phone is moving, which way
// sideways, and how it's tilted. Nothing here makes sound or draws.
//
// Walking counts as movement on purpose (Tyler's call): you settle the piece
// by stopping. A calm hand stays under the dead zone in tuning.ts.

import { TUNING as T } from './tuning.ts';
import { clamp01 } from './maths.ts';

export type ShakeStatus = 'waiting' | 'on' | 'refused' | 'none';

export interface Shake {
  status: ShakeStatus;
  /** Strongest movement since the last take(), in m/s² with gravity removed. */
  take(): { peak: number; sideways: number; up: number };
  /** Where the tilt puts you, 0 to 1 across and down, measured from how the phone is usually held. */
  tiltX: number;
  tiltY: number;
  /** Call straight from a tap, before any await: iPhones only ask for permission from one. */
  start(): void;
}

type Vec = { x: number; y: number; z: number };
const read = (a: DeviceMotionEventAcceleration | null): Vec | null =>
  a && a.x != null && a.y != null && a.z != null ? { x: a.x, y: a.y, z: a.z } : null;

export function createShake(): Shake {
  let peak = 0;
  let sideways = 0;
  let up = 0;
  // Gravity, followed slowly. Used to take gravity out when the phone doesn't,
  // and for tilt.
  let gravity: Vec | null = null;
  // The usual pose: gravity's direction on screen, averaged over many seconds.
  let restX = 0;
  let restY = 0;
  let lastTime = 0;

  const shake: Shake = {
    status: 'waiting',
    tiltX: 0.5,
    tiltY: 0.5,
    take() {
      const out = { peak, sideways, up };
      peak = 0;
      sideways = 0;
      up = 0;
      return out;
    },
    start() {
      if (shake.status !== 'waiting') return;
      if (typeof DeviceMotionEvent === 'undefined') {
        shake.status = 'none';
        return;
      }
      const ask = (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
      if (typeof ask === 'function') {
        ask.call(DeviceMotionEvent).then(
          (answer) => (answer === 'granted' ? listen() : (shake.status = 'refused')),
          () => (shake.status = 'refused'),
        );
      } else listen();
    },
  };

  function listen() {
    window.addEventListener('devicemotion', onMotion);
    // Laptops may never send a reading, or send empty ones. Give up quietly.
    setTimeout(() => {
      if (shake.status === 'waiting') shake.status = 'none';
    }, 3000);
  }

  function onMotion(e: DeviceMotionEvent) {
    const withG = read(e.accelerationIncludingGravity);
    let lin = read(e.acceleration);
    if (!withG && !lin) return;
    shake.status = 'on';

    const now = performance.now();
    const dt = lastTime ? Math.min(0.2, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;

    if (withG) {
      const k = 1 - Math.exp(-dt / T.shakeGravitySeconds);
      gravity = gravity
        ? { x: gravity.x + (withG.x - gravity.x) * k, y: gravity.y + (withG.y - gravity.y) * k, z: gravity.z + (withG.z - gravity.z) * k }
        : withG;
      // No gravity-free reading on this phone: take our own gravity out.
      lin ??= { x: withG.x - gravity.x, y: withG.y - gravity.y, z: withG.z - gravity.z };
    }
    if (!lin) return;

    // Turn the phone's own axes into the screen's, whichever way up it's held.
    const angle = ((screen.orientation?.angle ?? 0) * Math.PI) / 180;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const toScreen = (v: Vec) => ({ x: v.x * c - v.y * s, y: v.x * s + v.y * c });

    const size = Math.hypot(lin.x, lin.y, lin.z);
    if (size > peak) {
      peak = size;
      const on = toScreen(lin);
      sideways = on.x;
      up = on.y;
    }

    if (gravity) {
      const g = Math.max(1, Math.hypot(gravity.x, gravity.y, gravity.z));
      const on = toScreen(gravity);
      const gx = on.x / g;
      const gy = on.y / g;
      const r = 1 - Math.exp(-dt / T.shakeRestSeconds);
      if (!restX && !restY) {
        restX = gx;
        restY = gy;
      }
      restX += (gx - restX) * r;
      restY += (gy - restY) * r;
      const edge = Math.sin((T.shakeTiltEdge * Math.PI) / 180);
      shake.tiltX = clamp01(0.5 + ((gx - restX) / edge) * 0.5);
      shake.tiltY = clamp01(0.5 + ((gy - restY) / edge) * 0.5);
    }
  }

  return shake;
}
