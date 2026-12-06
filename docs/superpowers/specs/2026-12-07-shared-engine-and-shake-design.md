# Shared engine and shake: design

Date: 2026-12-07. Step 1 of 4 in turning Stillness into a collection.

## Where this fits

A friend of Tyler's suggested more Stillness pieces in other places (a forest), and tried shaking his phone to stir the music. From that, Tyler decided:

- **Stillness becomes a collection.** Every piece shares one rule: move to stir, keep still to settle. Shaking the phone is a way to move, in every piece.
- **Every piece shares an art style.** Cel shading with ink outlines, the visitor's real sky, a fixed viewpoint, the same muted palette, something in the air that stirring parts, and one warm light. Each piece expresses these in its own way: the street has fog on a window and sodium lamps; the forest will have mist and smoke, and a campfire, out among the trees with no window.
- **The pieces.** The forest takes today's music (dorian/lydian harmony, arpeggio, stretch). The street later gets a new, Burial-inspired sound.
- **A gallery** becomes the front page: the pieces hung as fogged frames on a dark wall, with an empty frame for the next one.

The agreed order: (1) shared engine and shake, (2) the gallery, (3) the forest, (4) the street's new sound. This document covers step 1 only.

## Intent

Ship shake soon, so people can try it on their phones, and separate what every piece will share from what belongs to the street. That way the gallery and forest steps start from clean ground. To a visitor, the only change is that shaking a phone now stirs the piece.

## Goals

- Shaking a phone stirs the piece the way moving a finger does: energy rises, the music wakes, the visuals respond. Keeping the phone still lets it settle as it does today.
- A calm hand counts as still. Normal hand wobble must not stop the piece settling.
- The sound and input code is split into shared parts and the street's own music, so a second piece can reuse the shared parts and the forest can take over today's music without rewriting it.

## Non-goals (later steps)

- The gallery, new addresses (`/street`, `/forest`) and the rewritten "how it works" page.
- The forest scene.
- The street's new music.
- Splitting the drawing code (the shaders). This happens in the forest step, when we know exactly what the forest reuses.

## Anti-goals (failure even if it technically works)

- The street sounds or looks different in any way other than responding to shake. This step is a reshuffle plus one new input.
- Shake makes it hard to reach stillness: a phone held in a normal hand never settles.
- A refused or missing motion permission blocks entry, shows an error, or nags. Touch must keep working exactly as now.
- Any network call, location request or recorded audio. The existing rules stand.
- Strudel ends up in `main.ts`'s static imports (it must stay loaded on demand).

## Approaches considered

- **A. Shake, plus split the sound and input now; split the drawing code in the forest step.** Chosen by Tyler. Shake ships fast; nothing visible changes but shake; the art style stays shared because the forest will reuse the street's actual drawing code, lifted out at that point.
- **B. Split everything now, shaders included.** Rejected: it means guessing what an undesigned forest needs, and risks the street's look.
- **C. Shake only, no split.** Rejected: fastest, but pushes all the splitting into the gallery step and makes it riskier.

## Shake: how it behaves

Decided with Tyler:

- Shaking feeds the same stir as pointer movement, in `src/energy.ts`. Pointer and shake can both be active; whichever is stronger at that moment counts (no double-counting).
- The settle (hold, then the 75 s S-curve) is unchanged and applies to shake too.
- **Walking stirs it.** Any phone movement above the calm-hand level counts, including walking or riding in a vehicle. You settle the piece by stopping. So shake is a plain dead zone plus scaling, with no filtering to tell a walk from a deliberate shake.

Calls made in writing this (Tyler to check):

- **Permission is asked in the "enter" tap.** iPhones only give motion data after `DeviceMotionEvent.requestPermission()` is called from a tap. The enter tap already exists, so we ask there, without delaying the audio start (audio must still open first, in the same tap, before any await). A line on the intro says phones can be shaken too, so Apple's dialog isn't a surprise. Android and other browsers give motion data on https without asking.
- **If permission is refused or there's no sensor** (laptops), nothing changes and nothing is shown. Touch and mouse work as now.
- **Tilt sets the position while shaking.** The hidden terrain needs a position. While a shake is stirring, the stir position follows how the phone is tilted (left-right and forward-back mapped to across and down), so shaking in different poses lands in different places, like the pointer does. When the phone is still, the position stays put, as it does when the pointer stops.
- **Tilt is measured from how you're holding it, not from flat.** The centre is a slowly-following average of the phone's pose (over roughly 10 seconds), so a phone held at a reading angle sits in the middle and every part of the terrain can be reached. Holding the phone in landscape swaps the axes to match the screen.
- **A moving finger always sets the position.** Tilt only sets it while a shake is stirring and no pointer is moving, so touch works exactly as now even though a finger stroke jiggles the phone.
- **A shake has a direction.** The sideways part of the acceleration (in screen terms) stands in for the pointer's sideways speed, so the rain slants and star-field motes get pushed the way the phone was shaken.
- **Shake starts listening at "enter" on every phone,** so Android and iPhone behave the same.
- **Shaking wipes the street's fog in soft patches.** A shake has no point on the screen, so it clears the glass in a few soft patches spread over it, more and larger the harder the shake, rather than in a line. The star field (fallback) gets the same: motes near those patches get pushed.
- **The debug readout gets a shake line:** motion state (`on`, `refused`, `none`, `waiting`) and current shake strength.

## Shake: technical notes

- Use `devicemotion`. Prefer `event.acceleration` (gravity removed). Where that's null, high-pass `accelerationIncludingGravity` (subtract a slowly-following average) to get the same thing.
- Turn the acceleration's size into a 0 to 1 stir value: subtract a calm-hand floor (a dead zone), then scale so a firm shake reaches 1. Both numbers live in `TUNING`, next to `fullStirSpeed` and `stillThreshold`, so Tyler can tune them on a phone.
- Smooth it briefly so a single jolt (setting the phone down, a bump) gives a small stir rather than a full one.
- Tilt for position comes from the gravity direction in `accelerationIncludingGravity` (or `deviceorientation` if simpler), mapped to 0 to 1 with sensible limits (say 45 degrees either way is the edge), and only applied while shake is stirring.
- Use the existing `stillThreshold` logic unchanged: shake just contributes to `stir`.

## The split: what's shared, what's the street's

Shared (every piece will use these):

- **The stir** (`src/energy.ts`): pointer and shake into energy, gust, position.
- **The audio base:** opening the context (`audio/context.ts`), Strudel and the stretch (`audio/engine.ts`), the stretch worklet, space (delay and reverb), and the outer mix: dry/wet blend through the stretch, space, master, limiter, meter. Per-frame stretch, dry/wet and space sends stay driven by energy as now.
- **The hidden terrain and drift** from `mapping.ts`, as a mechanism any music can use with its own list of settings.
- **The sky** (`src/sky/`), maths, stats.
- **The page shell** (`main.ts`): loading, the enter tap, the frame loop, the hidden-tab heartbeat, the debug readout. It runs one piece, made of a view and a music.

The street's own (for now):

- **Its music:** `harmony.ts`, `conductor.ts`, `hits.ts`, `audio/pad.ts`, `audio/wind.ts`, and the music-specific part of `mapping.ts` (chord filter, arpeggio, drone, wind settings). Packaged together as one music, named for what it is rather than where it lives, because the forest will take it over. Suggested name: `src/music/modal/` (it only uses dorian and lydian modes).
- **Its view:** `src/street/` and its shaders, unchanged apart from the shake fog patches. `src/field.ts` stays as the fallback view.

How a music and a view talk:

- Today the street's view hears chord changes, key changes, hits and the drone level. Keep that, but name the cues generically (for example a change, a shift, an accent and a swell level) so the forest's view can listen to the same signals with its own meaning (a flare of the fire, a burst of sparks).
- The music reads the stir; the view reads the stir and the cues. Neither reads the other directly.

`TUNING` splits the same way: shared numbers (stirring, shake, stretch, space, overall level), the music's numbers, and the street's numbers. One file or several is the builder's choice, as long as each number has one home.

## Constraints

- Everything in the project `CLAUDE.md` still holds: synths only, no recordings, AudioContext opened in the tap before any await, Strudel's context gotcha, Strudel loaded on demand, no network or location calls, chord filter never above 4 kHz, dorian/lydian only.
- `/test.html` must still work.
- Pushing to `main` deploys the live site. Work on a branch; the Vercel preview link is how Tyler and his friend test shake on real phones. Merge only when Tyler says.

## Checks

- `npm run build` passes.
- The checks in `CLAUDE.md`: stirring raises energy and gust; still for about a minute settles it; no console errors; `/test.html` starts and its meters move.
- On the preview, on a phone: enter asks for motion (iPhone) or doesn't (Android); shaking raises energy in the readout; a calm hand lets it settle; refusing permission leaves touch working with no error.
- Tyler listens to confirm the street sounds as before. Claude can't hear the audio.

## Small follow-ons in this step

- `how.html`: one line that phones can be shaken too.
- `README.md` and `CLAUDE.md`: describe the new layout (shared parts, the modal music, the street view) and shake.
- A dated entry in `learning-journal.md`.

## Left to the builder

- Exact file and folder names beyond the suggestion above, and how the piece/music/view shapes are typed.
- The shake dead zone, scaling and smoothing numbers (starting points to be tuned by Tyler on a phone).
- How the fog patches are placed and sized, within "soft, spread out, more with a harder shake".
- Whether to use `deviceorientation` or gravity from `devicemotion` for tilt.
