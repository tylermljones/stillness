// The visitor's real sky, from their device clock and time zone only: no
// location prompt, no network. Knows nothing about drawing; it just says
// where the sun and moon are and what the local clock reads.
//
// Made from options (see skyOptionsFromUrl for the test settings in the address:
// ?time=2026-06-21T17:30 local time in the zone, &tz=Europe/London, &speed=600,
// where one real second is ten sky minutes).

import SunCalc from 'suncalc';
import { ZONES } from './zones.ts';

export interface SkyState {
  zone: string;
  /** Rough position from the time zone, or null if unknown (clock-only fallback). */
  lat: number | null;
  lng: number | null;
  /** Local clock, hours 0..24 (e.g. 23.5 = 11:30 pm). */
  clock: number;
  /** Sun: degrees above the horizon, and compass bearing (0 north, 90 east). */
  sunAlt: number;
  sunBearing: number;
  /** True while the sun is climbing (morning). */
  rising: boolean;
  /** 0 morning side of the day .. 1 evening side, smooth through noon and midnight. */
  evening: number;
  moonAlt: number;
  moonBearing: number;
  /** Lit fraction 0..1, and phase 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
  moonLit: number;
  moonPhase: number;
  /** Which way the lit side faces on screen, radians anticlockwise from straight up. */
  moonLitAngle: number;
  /** How fast things are changing per real second, for smooth fades at any speed. */
  altPerSecond: number;
  hoursPerSecond: number;
  /** The moment this describes. */
  date: Date;
}

const DEG = 180 / Math.PI;

export interface SkyOptions {
  /** IANA time zone name, e.g. "Pacific/Auckland". */
  zone: string;
  /** Start at this local wall time in the zone ("2026-06-21T17:30"); omit for now. */
  time?: string;
  /** How fast sky time runs: 1 real, 600 = ten sky minutes per second. */
  speed: number;
}

/** The test settings from the address bar, or the visitor's own zone and now. */
export function skyOptionsFromUrl(params: URLSearchParams): SkyOptions {
  return {
    zone: params.get('tz') ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
    time: params.get('time') ?? undefined,
    speed: Math.max(0, Number(params.get('speed') ?? 1) || 1),
  };
}

/**
 * The sky now. Recomputed every 30 real seconds (or more often when sped up,
 * so it moves at most a few sky-minutes between updates).
 */
export function createSky({ zone, time, speed }: SkyOptions) {
  // --- Where: time zone -> rough coordinates ---
  const place = ZONES[zone] ?? null; // UTC, Etc/... and unknown names: no place

  // --- When: the clock, maybe faked and sped up ---
  const parts = (date: Date) =>
    Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: zoneOrUtc(),
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
        .formatToParts(date)
        .map((p) => [p.type, p.value]),
    );
  function zoneOrUtc() {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: zone });
      return zone;
    } catch {
      return 'UTC';
    }
  }
  /** Offset of the zone from UTC at a moment, in ms. */
  function offsetAt(ms: number) {
    const p = parts(new Date(ms));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
  }
  /** "2026-06-21T17:30" read as local time in the zone. */
  function fromLocal(text: string) {
    const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{1,2}):(\d{2}))?/);
    if (!m) return Date.now();
    const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 12), +(m[5] ?? 0));
    let ms = wall - offsetAt(wall);
    ms = wall - offsetAt(ms); // once more, in case the guess crossed a daylight-saving change
    return ms;
  }
  const startMs = time ? fromLocal(time) : Date.now();
  const startReal = performance.now();
  const now = () => new Date(startMs + (performance.now() - startReal) * speed);

  function clockOf(date: Date) {
    const p = parts(date);
    return +p.hour + +p.minute / 60 + +p.second / 3600;
  }

  // --- Without a place: a simple clock sun, up at 6:30, highest at noon, down at 18:30 ---
  function fallback(clock: number) {
    const day = (clock - 6.5) / 12; // 0 sunrise .. 1 sunset
    const alt = day >= 0 && day <= 1 ? 50 * Math.sin(Math.PI * day) : -40 * Math.sin(Math.PI * ((clock - 18.5 + 24) % 24) / 12);
    const bearing = 90 + ((clock - 6.5 + 24) % 24) * 15; // east at sunrise, round through north... south at noon
    return { alt, bearing: bearing % 360, noon: 12 };
  }

  function compute(date: Date): Omit<SkyState, 'altPerSecond' | 'hoursPerSecond'> {
    const clock = clockOf(date);
    const ill = SunCalc.getMoonIllumination(date);
    let sunAlt: number, sunBearing: number, moonAlt: number, moonBearing: number, litAngle: number, evening: number;
    if (place) {
      const [lat, lng] = place;
      const sun = SunCalc.getPosition(date, lat, lng);
      const moon = SunCalc.getMoonPosition(date, lat, lng);
      // SunCalc measures azimuth from south, turning west. Compass bearing is from north, turning east.
      sunAlt = sun.altitude * DEG;
      sunBearing = (sun.azimuth * DEG + 180 + 360) % 360;
      moonAlt = moon.altitude * DEG;
      moonBearing = (moon.azimuth * DEG + 180 + 360) % 360;
      // Bright side relative to straight up, anticlockwise (SunCalc's own recipe).
      litAngle = ill.angle - moon.parallacticAngle;
      const noon = SunCalc.getTimes(date, lat, lng).solarNoon.getTime();
      const hourAngle = (((date.getTime() - noon) / 3.6e6) * Math.PI) / 12;
      evening = 0.5 + 0.5 * Math.sin(hourAngle);
    } else {
      const s = fallback(clock);
      sunAlt = s.alt;
      sunBearing = s.bearing;
      // A rough moon: it trails the sun by its phase (full moon opposite the sun).
      const m = fallback((clock - ill.phase * 24 + 48) % 24);
      moonAlt = m.alt;
      moonBearing = m.bearing;
      litAngle = ill.phase < 0.5 ? -Math.PI / 2 : Math.PI / 2;
      evening = 0.5 + 0.5 * Math.sin(((clock - 12) * Math.PI) / 12);
    }
    return {
      zone,
      lat: place?.[0] ?? null,
      lng: place?.[1] ?? null,
      clock,
      sunAlt,
      sunBearing,
      rising: evening < 0.5 ? true : false,
      evening,
      moonAlt,
      moonBearing,
      moonLit: ill.fraction,
      moonPhase: ill.phase,
      moonLitAngle: litAngle,
      date,
    };
  }

  let state: SkyState = { ...compute(now()), altPerSecond: 0, hoursPerSecond: speed / 3600 };
  let lastReal = performance.now();
  const every = Math.min(30, Math.max(0.1, 180 / speed)); // seconds of real time

  function update() {
    const real = performance.now();
    if ((real - lastReal) / 1000 < every) return state;
    const prev = state;
    const next = compute(now());
    const dt = (real - lastReal) / 1000;
    lastReal = real;
    // Sun height changes slowly and smoothly, so its rate between updates is a good guide.
    state = {
      ...next,
      rising: next.sunAlt > prev.sunAlt || (next.sunAlt === prev.sunAlt && prev.rising),
      altPerSecond: Math.abs(next.sunAlt - prev.sunAlt) / dt,
      hoursPerSecond: speed / 3600,
    };
    return state;
  }
  // A first rate estimate from a moment ahead, so fades are right from the start.
  const ahead = compute(new Date(state.date.getTime() + 60_000));
  state.altPerSecond = (Math.abs(ahead.sunAlt - state.sunAlt) / 60) * speed;
  state.rising = ahead.sunAlt > state.sunAlt;

  /** The local clock right now (hours 0..24), read fresh: for the clock on the sill. */
  const clock = () => clockOf(now());
  return { update, get state() { return state; }, speed, clock };
}

export type Sky = ReturnType<typeof createSky>;
