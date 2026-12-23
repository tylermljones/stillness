# stillness: design and build plan

Rebuilt 5 December 2026, after the original plan was lost. This file is the plan now: keep it up to date as decisions are made, so it can't go missing again.

## The idea

An interactive ambient generator in the browser. You arrive to a quiet, dark field. Moving the mouse (or a finger) through it **stirs up the sound**: tones wake, brighten and tumble over each other. When you stop, the piece **settles**. The movement melts into a slowly evolving ambient haze that can play on for hours, something to study or rest to.

The feeling we're after is the PS2 start-up: deep, glassy, spacious tones that seem to hang in a huge dark room. That's the mood to aim for, not a sound to copy. Every sound is our own, synthesised live in the visitor's browser, with nothing recorded.

Monthly pieces (same instrument, new palette each month) are parked for now. See "Later".

## Where we are now (end of Phase 1)

- **Proven:** an iPhone 11 can run Strudel synths into our live stretch without crackling, even at the heaviest setting (slice 16384, 4 layers, hold). The peak meter reads up to 113% on iPhone, but that's its rough timer: no crackles were heard.
- **The stretch** stays within about 6 seconds of live, hold freezes a moment, and the controls respond within seconds. This is the engine for the "settled" state.
- **Missing:** everything a visitor sees and touches. The page is still a test panel with sliders.

## The core design: one number called energy

Everything hangs off a single value, **energy**, from 0 (perfectly still) to 1 (stirred right up).

- **Stirring adds energy.** Faster movement adds more. Small, slow movements add a little, so gentle play gives gentle results.
- **When you stop, it settles gradually**: nothing changes for about 6 seconds, then it glides on a gentle S-curve (slow start, steady middle, soft landing) into the stretched haze over about 75 seconds. Stirring again at any point wakes it back up.
- **Where you stir matters too.** The field is split into soft zones (low, mid, high, for example), so stirring in one area wakes those voices more than others.

What energy controls:

| | Stirred (energy high) | Settled (energy low) |
|---|---|---|
| Notes | more of them, quicker, brighter | few, slow, long |
| Stretch | low: you hear the notes themselves | high, drifting towards hold: haze |
| Dry vs stretched | mostly dry (the actual synths) | mostly stretched |
| Tone | open, glassy, some sparkle | darker, softer |
| Visuals | ripples and light following your movement | slow drift, barely moving |

## Layers

All synthesised. Melodic layers go through the stretch (they melt into haze beautifully). Noise layers run beside it: stretched noise just turns to mush, and they cost the phone almost nothing.

**In Phase 2:**
- **Wind:** pink noise through a moving band-pass filter, made with the browser's own audio tools rather than Strudel, so it can sweep smoothly. Volume and tone come from position; stirring adds gusts.
- **Chords:** sawtooth Cm7, D♭maj7, Cm7, B♭m7 in **C phrygian**. Position sets a low-pass filter from very dark (about 120 Hz) up to a 4 kHz ceiling.
- **Arpeggio:** C phrygian, slow (about a note a second), uneven touch, the odd octave leap or doubled note.
- **Drone:** a pedal low C that never moves. The "floor", always there.
- **Glassy hits:** a single soft glass-like note at a random moment every 4 to 6 seconds (real time), C phrygian, high register, the odd two-note dyad. They pass through the stretch and smear into shimmer when settled. Sparse on purpose, unlike the removed chimes.
- **Tempo:** everything runs at half speed (chords change every 4 s, arpeggio about a note every 2 s).

**Hidden axes.** Position in the field shapes the sound, but nothing is obvious: each setting (wind volume, chord filter, wind tone, arpeggio density, drone level) reads the field along its own slanted direction, nudged at random each visit. Roughly: top is windier, right is brighter. Exact angles live in `src/tuning.ts`.

**Randomness everywhere, subtly.** Every setting slowly wanders on its own, and notes vary in loudness, pan and occasionally octave.

**Tried and removed:** wind-triggered chimes (FM bells set off when a gust crossed a threshold). Far too much; they drowned everything else.

**Candidates for Phase 3:** waves or breathing (deep noise swelling every 8 to 12 s), rain or droplets (sparse filtered clicks), a choir-like pad (vowel-filtered chords, use sparingly), soft crackle (optional, changes the mood a lot). Avoid synthesised birds and insects.

**Settled is not silence.** Once settled, a slow generative layer keeps the piece alive: chords drift every minute or two, voices fade in and out, and the haze breathes. It never quite repeats. Stirring again at any point wakes it back up.

## Build phases

Each phase ends with something you can open on your phone and judge by ear and eye. We don't move on until it feels right.

### Phase 2: the stir (interaction prototype)

Goal: find out whether stirring *feels* good, before any polish.

- Full-screen dark field; mouse and touch both work. Plain shapes only for now.
- The energy model (adds when stirring, drains when still), shown on a small debug readout you can hide.
- Energy drives three things: note density, brightness, and stretch amount. Strudel can read live values while it plays (its `ref` feature), so the pattern doesn't need restarting.
- Smooth changes in the stretch: glide rather than jump when energy changes.
- Dry and stretched sound blended by energy (right now you only hear the stretched sound).
- Keep the Phase 1 test panel at a hidden address (for example `/test`) for diagnosing phones.

**Check:** stir on phone and desktop. Does it respond straight away? Does it settle in a way that feels natural? No crackles on the iPhone 11.

**Your calls:** how fast it settles, how much a small movement does, whether the zones idea earns its place.

### Phase 3: the sound world

Detailed plan agreed 5 Dec 2026. Our own code now decides *when* and *which* notes; Strudel just plays the short ones (arpeggio, hits); gliding sounds (chords, drone, choir) are plain Web Audio. Steps, each with a preview:

- **3a, harmony (built):** chords move between random chords from the current key every 8 to 20 s, with smooth voice leading; moving voices fade (not slide) to the new note, and semitone clashes are avoided in the chord, arpeggio and hits. The key drifts one note at a time every 2 to 5 minutes around the circle of fifths ("wander freely"), landing on a chord both keys share. Since 5 Dec it is only ever dorian or lydian (starts C dorian): about a third of shifts swap home between the two on the same notes. The half-diminished chord is never used.
- **5 Dec, hidden landscape (built):** position no longer reads straight axes. Each setting reads its own bumpy terrain (a faint tendency plus two random ripples per visit) that creeps over a few minutes. Wind pan mostly follows its own terrain.
- **3b, loose time (built):** while stirred the arpeggio has a 2 s pulse whose tempo swells ±15% over about 40 s, notes landing up to 8% early or late. As it settles it blends into free time: each note after its own 1.5 to 5 s gap.
- **3c, space (partly built):** a very subtle stereo delay (0.43 / 0.61 s, darkening repeats) then a 5 s generated reverb, both after the stretch, wetter when settled. Still to do: per-layer stereo in the stretch.
- **3d, new layers:** rain or droplets (beside the stretch) and a choir-like pad (formant filters, follows the chords, blooms when settled).
- **3e, long play:** hour-long soak test, and resuming after the iPhone locks.

Goal: make it beautiful, and make the settled state last for hours.

- Stereo: the stretch gives slightly different haze to left and right, for width (cheap to do).
- A space effect (reverb) for the "huge dark room" feel, if the phone budget allows.
- Design the first palette: synth patches, harmony, register. This is mostly listening sessions together; I build and tweak, you judge.
- The generative settled layer: slow chord drift, voices fading in and out, no obvious loop.
- Long-play test: leave it running for an hour or more on the phone. Check nothing drifts, grows, gets louder or stutters.

**Check:** you'd happily leave it on while working.

**Your calls:** the sound itself, and how much happens once settled.

### Phase 4: the experience

Goal: the first moment and everything around the sound.

- A calm enter screen (browsers need one tap before sound can start), with a "headphones help" note.
- **Type, the jnsy system (built 23 Dec, Tyler's brief):** VT323 for titles, the enter button, the jnsy.studio link and section labels; IBM Plex Sans for reading; off-white, no amber text. Fonts are self-hosted in `public/fonts` because the security policy blocks font hosts. "stillness" focuses in once over 0.85 s (not with reduce motion). The intro's grey is lighter than the how-it-works page's, to stay readable over a daytime sky. `test.html` keeps the old look.
- **Street through the window (5 Dec, sketch at `/?street`, `/?street&clear` without fog):** a fresh start on the fogged-window idea (the earlier `/?glass` sketch is on branch `claude/happy-darwin-te3irl`). A real 3D street built in a shader and drawn cel-shaded: facades with recessed windows and sills, lit shopfronts, awnings, lamps, parked cars, trees, a skyline behind, wet road with streaky reflections, rain, the odd passing car. Seen through a painted sash window. Moving wipes the fog; stillness lets it return at the settle pace; stirring brings heavier, slanting rain. Tyler to judge before it replaces the star field.
- **Street plan (agreed 5 Dec), stopping after each step for Tyler to look:**
  1. Polish: clean window outlines, sharper cars, thinner cooler fog, more street life (power lines, bus stop, maybe one person with an umbrella, Tyler to judge).
  2. Smoother on load (built 5 Dec): window frame shows at once over dark fogged glass; the heavy shaders compile in the background (where the browser allows); the street builds top-down in strips that grow or shrink with the frame rate; it fades in over 2.5 s once built; building pauses 2 s when enter is tapped; on rotate the old picture stays until the new one is done; a failed compile falls back to the star field. The quick rough first pass was dropped: the build now hides behind the fogged glass, so it wasn't needed.
  2b. Real sky (built 5 Dec, Tyler's brief): the scene follows each visitor's own sky from their device clock and time zone only (no location prompt, no network). Time zone name -> rough coordinates from a built-in table (`src/sky/zones.ts`, made by `scripts/make-zones.mjs` from IANA zone.tab + zone1970.tab, with old-name aliases); unknown, UTC and Etc/ zones use a clock sun (up 06:30, down 18:30). `src/sky/sky.ts` (suncalc) gives sun and moon position, moon phase, rising or setting; `src/sky/mood.ts` blends dawn and dusk mood sets by sun height (moods in `TUNING.sky`) and eases them. The window faces east (Tyler: setting sun behind, casting shadows; our own building's shadow reaches across the street). Always overcast: no sun disc, a brighter patch in the cloud. Moon drawn faintly with its real phase, lit side facing the real sun. Every lamp and window has its own switch moment (-1 to -7 degrees evening, -7 to +2 morning, fading over about 1.5 s); about half the windows go off between 23:00 and 01:30, a few back on 05:30 to 07:00; shops open 7 to 9 until 18 to 21. Shadows are rebuilt in the background when the sun or moon moves a degree. Testing: `?time=2026-06-21T17:30&tz=Europe/London&speed=600`, D shows sky lines. The far skyline was lowered so moonrise and sunrise show over it.
  3. Tie to the music, subtly (built 5 Dec): each chord change flips a group of windows (lit goes dark, dark lights up if it's dusky; at most 3 groups flipped, the oldest goes back); a key change flickers a lamp at night or darkens a shop for a few minutes by day; the lamp glow in the air follows the drone's level and dips as the drone slides to a new note; about half the hits set a drop running down the glass; settled means calmer, shinier puddles and cars about half as often. Main.ts passes the cues (`field.music`); numbers in `TUNING.street` (flippedMax onwards). Nothing happens until the sound starts.
  4. Phone testing: frame rate and build time in the debug readout, check audio dropouts, fall back to 30 fps and lower detail if needed.
  Code tidy (5 Dec, after a SOLID/DRY audit): shared numbers in `street/shared.ts`, light rules in `TUNING.street.lights`, `street.ts` split into single-job files, the sky created in `main.ts` and passed in. No visible change.
  Faster loading (5 Dec, Tyler on Windows: slow to appear, sluggish): build starts while the scene shaders still compile, a half-size first picture then full size behind it, gentler strips, audio code (Strudel, 550 KB) loaded on demand, fade 1.5 s. Timings in the readout's `loading` line; waiting on Tyler's Windows numbers.
  5. Made it the main view at `/` (5 Dec, Tyler said go live; step 4 phone testing skipped for now, so watch phones). Star field at `/?stars` and as the fallback; reduce-motion slows time and stops the car and walker; how-it-works has a "The window" section.
- Visuals for stirring and settling, designed with you. Respect the phone's "reduce motion" setting. Tyler likes the star field (`src/field.ts`): keep it as the base. Moving stars draw smooth fading tails and the canvas is cleared every frame, so nothing is left behind.
- A quiet "jnsy.studio" link back to the main site, top-left (debug readout moved to top-right).
- Volume and mute, and a gentle fade in and out.
- Phone details: what happens when the screen locks or you switch apps, and the iPhone silent switch.
- Works with the keyboard and for screen readers, at least the basics.

**Check:** someone who's never seen it can open the link and get it without instructions.

### Phase 5: launch

- Launch checklist: performance on a few older phones, sharing preview image, licence notice (AGPL, since we use Strudel).
- Retire the test panel, or keep it hidden.

### Later (parked): monthly pieces

A new piece each month without rebuilding anything: one small settings file per month (palette, harmony, colours, pace), the site plays the current one, past months stay listenable in an archive.

## Constraints to remember

- **Phones set the budget.** The iPhone 11 is the reference. Defaults should leave headroom (for example slice 8192, 3 layers), with heavier settings only where they clearly sound better.
- **Synthesised only.** No samples or recordings, which keeps it light and fits the idea.
- **Open source.** Strudel is AGPL, so this project stays public under the same licence.
- **Pushing to `main` updates the live site.** Work happens on branches with Vercel preview links until you say go.

## Open questions

1. Does a visit ever end, or does the settled piece play forever?
2. Should anything stay from one visit to the next (for example, it remembers how you left it)?
3. Is there anything to read on the page (title, month, a line of text), or is it sound and image only?
4. Do visitors share it, and should a shared link capture "their" moment?
5. Name and feel for the first palette.
