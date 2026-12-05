// The little LED clock on the window sill: the sky's local time, 12 or 24
// hour as the device shows its own clock. The glass shader draws it.

import type { Sky } from '../sky/sky.ts';
import type { Setter } from './gl.ts';

export function createSillClock(sky: Sky) {
  const twelve = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle?.startsWith('h1') ?? false;
  let readAt = -1e9;
  let digits = [0, 0, 0, 0];
  let pm = 0;

  /** The digits (-1 blank), a colon blinking once a second, and the afternoon dot. */
  function uniforms(set: Setter) {
    const realNow = performance.now();
    if (realNow - readAt > 500) {
      readAt = realNow;
      const mins = Math.floor(sky.clock() * 60 + 1e-6) % 1440;
      let h = Math.floor(mins / 60);
      pm = twelve && h >= 12 ? 1 : 0;
      if (twelve) h = h % 12 || 12;
      digits = [h >= 10 ? Math.floor(h / 10) : twelve ? -1 : 0, h % 10, Math.floor((mins % 60) / 10), mins % 10];
    }
    set.f4v('uDigits', digits);
    set.f2('uClockOn', realNow % 1000 < 500 ? 1 : 0, pm);
  }

  return { uniforms };
}
