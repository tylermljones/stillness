# stillness

An ambient piece you play by keeping still. Live at [stillness.jnsy.studio](https://stillness.jnsy.studio).

You look out of a fogged window onto a rainy street at night. Moving your mouse or finger wipes the glass and stirs the music: notes come quicker and brighter, with a loose pulse. Stop, and over a minute or so it settles into a slow, stretched haze that keeps drifting and can play for hours. Move again and it wakes back up.

Nothing is recorded. Every sound is synthesised live in the browser, and the stretching happens there too, so no two visits sound alike.

I came up with the idea, shaped the sound and direct the design, and built it with Claude as the engineer. It's part of my portfolio at [jnsy.studio](https://jnsy.studio).

## How it works

### One number: energy

Everything hangs off a single value from 0 (still) to 1 (stirred right up). Movement adds energy, faster movement more. On a phone, shaking counts as movement too (`src/shake.ts`): above a calm-hand dead zone, it stirs like a finger, wipes patches of fog, and while shaking, tilt picks where you are on the terrain. Walking counts, so you settle it by stopping. When you stop, nothing changes for a few seconds, then it glides down an S-curve over about 75 seconds. Energy sets how much of the sound is stretched, how much plain sound you hear under it, wind gusts and how busy the arpeggio is.

Where you move matters too, but nothing is marked. Each setting reads its own gently bumpy terrain across the window, which creeps over a few minutes and is new each visit.

### A live stretch on the audio thread

The settled haze comes from my own paulstretch-style stretch, an AudioWorklet (`src/stretch-worklet.ts`) with a hand-written FFT. Incoming audio goes into a short rolling recording; several layers each read it with their own playhead, keep each slice's spectrum, randomise the phases and blend the slices back together. Slow the playheads and the sound melts; stop them and it holds.

Phones set the budget, so the FFT work for each slice is spread across many small audio blocks. A phone cares about its worst block, not the average. Before any design work, a Phase 1 test page proved an iPhone 11 could run the heaviest setting without crackling.

### Harmony that wanders

`src/harmony.ts` decides the key and chords; it makes no sound itself. Chords change every 8 to 20 seconds with smooth voice leading, and semitone clashes are avoided across chords, arpeggio and hits. Every few minutes the key moves one step around the circle of fifths, landing on a chord both keys share. It only ever sits in dorian or lydian.

Short sounds (arpeggio, glassy hits) are played by [Strudel](https://strudel.cc). Gliding sounds (chords, drone, wind) are plain Web Audio so they can move smoothly. A subtle stereo delay and a generated reverb sit after the stretch and get wetter as it settles.

### The street follows your real sky

The street is ray-marched in a WebGL2 shader and drawn cel-shaded through a painted sash window. Its sky follows the real sun and moon where the visitor is, worked out from the device clock and time zone alone: no location prompt, no network calls. A built-in table (`src/sky/zones.ts`, generated from the IANA time zone data by `scripts/make-zones.mjs`) maps the zone to rough coordinates, and [suncalc](https://github.com/mourner/suncalc) does the astronomy. Lamps and windows switch on one by one at dusk, and late at night people start going to bed.

The street also listens to the music, quietly: chord changes flip a few windows, key changes flicker a lamp, and the glow in the air breathes with the drone.

### Loading fast

The shaders are big, and on Windows Chrome translates them for Direct3D, which can take seconds. So the street starts building as soon as the first shader is ready, shows a half-size picture behind the fog first, then swaps in the full one. The audio library (about 550 KB) loads only after the street is showing, which cut the first download from about 660 KB to about 110 KB. Devices that can't draw the street get a star field instead.

## Status

Live, and still being worked on. The sound world is partly built: harmony, loose timing and the space effects are in; a rain layer, a choir-like pad and hour-long soak tests on phones are still to come. `docs/plan.md` has the full plan and the decisions behind it.

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check, then build into dist/
npm run phone    # serve over https on your Wi-Fi, to test on a phone
```

Phones only allow the stretch on secure pages, so `npm run phone` uses a self-signed certificate; tap through the browser's warning. Pushing to any branch other than `main` also gives a Vercel preview link with no warnings.

### Pages and test options

- `/` the window. Press D, or tap with three fingers, for a debug readout (energy, sky, frame and audio timings).
- `/how.html` how it works, for visitors.
- `/test.html` the Phase 1 test panel, kept for diagnosing phones: sliders for stretch, slice size and layers, with dropout and load meters.
- `/?stars` the star field instead of the street.
- `/?time=2026-06-21T17:30&tz=Europe/London&speed=600` any place and time, sped up. `?clear` removes the fog and `?cast` parks the passing car and walker in view.

Tuning numbers for the sound, energy and street live in `src/tuning.ts`.

## Layout

```
src/main.ts              Wires it together: sky from the address, street or star field, audio on enter
src/energy.ts            The energy model
src/mapping.ts           Energy and position (the hidden terrain) to sound settings
src/conductor.ts         When arpeggio notes play and which, from a loose pulse to free time
src/harmony.ts           Key, chords and key changes
src/hits.ts              The glassy hits
src/stretch-worklet.ts   The live stretch (AudioWorklet)
src/audio/               Web Audio graph: drone and chords, wind, delay and reverb, mix
src/sky/                 Time zone to place, sun and moon, sky moods
src/street/              The WebGL2 street: shaders, fog, traffic, music cues, sill clock
src/field.ts             The star field
src/tuning.ts            Every adjustable number
```

## Security

`vercel.json` sends a strict content security policy and the usual hardening headers. See `SECURITY.md` to report a problem.

## Licence

AGPL-3.0-or-later, the same as Strudel, which this bundles. See `LICENSE`.
