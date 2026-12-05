// What passes by: a car now and then, and someone with an umbrella. Plain
// numbers only; street.ts hands them to the shader.

import { TUNING } from '../tuning.ts';
import { pick, rand } from '../maths.ts';

const T = TUNING.street;

const carColours = [
  [0.5, 0.09, 0.07],
  [0.12, 0.18, 0.34],
  [0.72, 0.72, 0.7],
  [0.2, 0.22, 0.24],
  [0.62, 0.46, 0.12],
];
const umbrellas = [
  [0.62, 0.1, 0.08],
  [0.75, 0.6, 0.12],
  [0.1, 0.38, 0.4],
  [0.06, 0.06, 0.08],
  [0.5, 0.42, 0.6],
];

/** reduceMotion: nothing passes. cast: park both in view and hold them still, for checking how they look. */
export function createTraffic({ reduceMotion, cast }: { reduceMotion: boolean; cast: boolean }) {
  const car = { on: false, x: 0, z: 0, dir: 1, colour: [0.5, 0.1, 0.08], wait: 4 + Math.random() * 8 };
  const walker = { on: false, x: 0, z: 17.3, dir: 1, colour: [0.6, 0.1, 0.08], wait: 10 + Math.random() * 20 };
  if (cast) {
    Object.assign(car, { on: true, x: 22, z: 8.6, dir: -1 });
    Object.assign(walker, { on: true, x: 16, z: 4.2, dir: 1 });
  }

  /** glassy: how settled it is (0..1); settled means cars come less often. */
  function updateCar(dt: number, glassy: number) {
    if (!car.on) {
      car.wait -= dt;
      if (car.wait > 0) return;
      car.on = true;
      car.dir = Math.random() < 0.5 ? 1 : -1;
      car.z = car.dir > 0 ? 13.4 : 8.6; // keep left
      car.x = car.dir > 0 ? -30 : 160;
      car.colour = pick(carColours);
    }
    if (cast) return;
    car.x += car.dir * T.carSpeed * dt;
    if (car.x < -35 || car.x > 165) {
      car.on = false;
      car.wait = rand(T.carGapMin, T.carGapMax) * (1 + (T.settledCarGap - 1) * glassy);
    }
  }

  // On the near footpath (below the window) a bit more often than the far one.
  function updateWalker(dt: number) {
    if (!walker.on) {
      walker.wait -= dt;
      if (walker.wait > 0) return;
      walker.on = true;
      walker.dir = Math.random() < 0.5 ? 1 : -1;
      walker.z = Math.random() < 0.6 ? 3.4 + Math.random() * 1.6 : 17.0 + Math.random() * 0.8;
      walker.x = walker.dir > 0 ? -20 : 110;
      walker.colour = pick(umbrellas);
    }
    if (cast) return;
    walker.x += walker.dir * T.walkSpeed * dt;
    if (walker.x < -15 || walker.x > 115) {
      walker.on = false;
      walker.wait = rand(T.walkGapMin, T.walkGapMax);
    }
  }

  return {
    car,
    walker,
    update(dt: number, glassy: number) {
      if (reduceMotion) return;
      updateCar(dt, glassy);
      updateWalker(dt);
    },
  };
}
