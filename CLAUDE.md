# stillness

Monthly browser audio installation, deployed to stillness.jnsy.studio by Vercel from this public repo. Pushing to `main` deploys the live site: never push unless Tyler asks.

The design and build plan is `docs/plan.md` (the original was lost, so keep it current). Phase 1 (the phone go/no-go test) passed; Phase 2 is the stir prototype.

## Stack
- Vite + plain TypeScript, no framework.
- `@strudel/web` for patterns, **synths only**: no sample packs, no audio files, nothing recorded.
- Our own paulstretch-style stretch in `src/stretch-worklet.ts` (AudioWorklet, hand-written FFT, no extra deps).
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
- Preview in the built-in browser: no console errors, context running, in and out meters moving, dropouts 0.
- Claude can't hear the audio; sound quality is Tyler's call.

## Tyler
Product and design person, less familiar with code. Plain, concise NZ English, no em-dashes, explain technical terms briefly. Keep a dated entry in `learning-journal.md` after meaningful work.
