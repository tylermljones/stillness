# stillness

Monthly browser audio installation, deployed to stillness.jnsy.studio by Vercel from this public repo. Pushing to `main` deploys the live site: never push unless Tyler asks.

The design and build plan is `docs/plan.md` (the original was lost, so keep it current). Phase 1 (the phone go/no-go test) passed; Phase 2 is the stir prototype.

## Stack
- Vite + plain TypeScript, no framework.
- `@strudel/web` for patterns, **synths only**: no sample packs, no audio files, nothing recorded.
- Our own paulstretch-style stretch in `src/stretch-worklet.ts` (AudioWorklet, hand-written FFT, no extra deps).
- Pages: `index.html` + `src/main.ts` is the field; `how.html` + `src/how.css` is the static "how it works" page linked from the intro (keep the hidden landscape vague there); `test.html` + `src/test-panel.ts` is the Phase 1 test panel, kept for phone diagnostics. Both start audio through `src/audio/engine.ts`. The field's graph and per-frame audio control live in `src/audio/mix.ts`; shared meter maths in `src/audio/stats.ts`.
- The stir: `src/energy.ts` (pointer to energy and gust), `src/mapping.ts` (to sound settings in `live`). All tunable numbers live in `src/tuning.ts`.
- Phase 3 music: `src/harmony.ts` decides key, chords and voice leading (no sound). `src/audio/pad.ts` (chords + drone) is Web Audio; moving voices crossfade old note to new (pitch slides were removed: stretched, they sounded atonal). Melodies and hits use `harmony.melodyNotes()`, which skips notes a semitone from the chord. `src/conductor.ts` (arpeggio) and `src/hits.ts` play short notes via Strudel's `superdough()`; Strudel patterns and `.play()` are no longer used. Everything musical feeds one music bus into dry + stretch; then `src/audio/space.ts` adds a very subtle delay and a generated-impulse reverb after the stretch (Tyler wanted them after, not smeared by it). The arpeggio blends a breathing pulse (stirred) into free time (settled) by `live.looseness`.
- Position controls are deliberately hidden: each setting reads its own bumpy terrain over the field (a faint slanted tendency plus random ripples, new each visit, creeping over minutes), and everything drifts slightly. Tyler wants nothing blatantly obvious; keep it that way. Chord filter must never exceed 4 kHz. Key starts in C dorian and is only ever dorian or lydian (Tyler: other modes sounded atonal); it drifts one note at a time or swaps dorian/lydian on the same notes. Seventh chords stay, but never the half-diminished one. Chimes were removed on purpose.
- The main view (`src/street/`): a cel-shaded rainy street through a window. Shapes and shadows are ray-marched in the background into stored buffers (camera never moves, rebuilt when the sun or moon moves a degree); lighting, rain, ripples, the passing car, outlines and the fogged glass are drawn live each frame. Falls back to the star field (`src/field.ts`) without WebGL2 float buffers, or at `/?stars`. `street.ts` only wires the parts and runs the passes; the jobs live in `gl.ts` (programs, textures, build buffers), `fog.ts` (glass fog and wiping), `traffic.ts` (car, walker), `cues.ts` (music effects), `sky-light.ts` (sky to shader settings, sky debug lines) and `sill-clock.ts`. They set shader settings through a small `Setter`, not WebGL directly. The sky is made in `main.ts` from the address (`skyOptionsFromUrl`) and passed in, as are `clear` and `cast`; nothing in `src/sky/` or `src/street/` reads the address bar. Numbers both the shaders and `street.ts` need (camera turn, window groups, what's in view) live once in `src/street/shared.ts` and are written into the shader text with `glsl()`; the light-switching rules live in `TUNING.street.lights` and the night thresholds in `TUNING.sky.thresholds`, read by the shader and the debug readout alike. Tunables in `TUNING.street`. It follows the visitor's real sky (`src/sky/`: time zone to coordinates, suncalc, mood blending; moods in `TUNING.sky`); no geolocation or network calls, ever. The view faces east. A small LED clock on the sill (`sillClock` in the glass shader) shows the sky's clock, 12 or 24 hour as the device does. Lights switch individually by hash in the shader (`lampOn`, `windowOn`, `shopOn`). The music cues it through `field.music` (chord, key, hit, drone; see `music` in `street.ts`), all kept small. Test with `?time=...&tz=...&speed=600`, plus `&clear` (no fog) and `&cast` (car and walker held in view).
- Wind (`src/audio/wind.ts`) is plain Web Audio on purpose: Strudel noise is per-note with a fixed filter, so it can't sweep. Noise layers go beside the stretch, not through it.
- Small shared maths (lerp, clamp01, smoothstep, rand, pick) is in `src/maths.ts`; use it rather than redefining. Not in `stretch-worklet.ts`, which stays self-contained.
- Licence AGPL-3.0-or-later (Strudel is AGPL).

## Gotchas
- Strudel 1.4's `initStrudel()` closes any AudioContext that already exists (its `setAudioContext` closes the old one even when it's the same object). Create the context yourself, pass `initStrudel({ audioContext })`, and don't call `getAudioContext()` before that.
- The tap: `getSuperdoughAudioController().output.destinationGain` is Strudel's final output. Disconnect it and connect it to our worklet.
- AudioWorklets need a secure context. `npm run phone` serves https on the LAN for phone tests.
- Chrome's worklet scope has no `performance.now()`, only `Date.now()`. Use `AudioContext.playbackStats.underrunEvents` (Chrome) as the real dropout signal.
- Stretch FFT work is spread one step per block on purpose: phones fail on the worst block, not the average.
- The stretch stays within MAX_LAG_SECONDS of live and hold freezes a snapshot, on purpose: a long backlog made every control act minutes late.

## Checks
- `npm run build` must pass.
- Field: press D (or three-finger tap) for the debug readout. Stirring should raise energy and gust; still for about a minute should settle it (energy near 0, stretch high, wet over dry, output still moving). No console errors.
- `/test.html` still starts and its meters move.
- Claude can't hear the audio; sound quality is Tyler's call.

## Tyler
Product and design person, less familiar with code. Plain, concise NZ English, no em-dashes, explain technical terms briefly. Keep a dated entry in `learning-journal.md` after meaningful work.
