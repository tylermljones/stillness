# Learning journal

## 2026-12-05: Phase 1, the phone go/no-go test

**What we built.** A small test page. Tap "enter" and Strudel plays a few synths (chords, an arpeggio, a bass note). Instead of going straight to the speakers, the sound goes through our own stretch: a rolling 20 second recording with a playhead that can slow down and hold. Each slice of audio keeps its frequencies but gets random timing, and the slices are blended back together. That's the paulstretch trick that turns music into haze. A slider sets how much it stretches, and a readout shows how hard the phone is working and whether the sound dropped out.

**What we checked first.** Strudel is still AGPL-3.0-or-later (version 1.4.0), so this repo stays public with the same licence. Strudel's final output is a normal Web Audio node we can unplug and re-route, so we didn't need the fallback plan of using Strudel only for timing.

**What went wrong.** The first try failed with "No execution context available". Strudel's start-up step closes any audio context that already exists, even the one it's about to reuse, so we were handing it a context it then shut down. Fix: make the audio context ourselves and give it to Strudel at start-up.

**Second finding.** Chrome doesn't give the audio thread a precise clock, so our timing readout only counts whole milliseconds. Chrome does count real dropouts, though, so the page shows that. It's the most honest go/no-go number.

**Small tune-up.** With four layers, each layer did its heaviest step on the same tiny block. Staggering them evened out the load.

**New concepts.**
- **AudioWorklet:** a bit of code that runs on the browser's dedicated audio lane, so the page can be busy without the sound stuttering. It gets 128 samples at a time (about 3 ms) and must finish before the next lot is due.
- **FFT (Fast Fourier Transform):** splits a slice of sound into its frequencies, like a prism splitting light. We split, scramble the timing, and recombine.
- **Secure context:** browsers only allow some features on https pages. Phones won't run the worklet from a plain local address, so the phone test uses a home-made https certificate (hence the warning you tap through).

**Screenshot reminder.** Take one (Win + Shift + S) of the test page on your phone at the worst-case setting (16384, 4 layers, hold) with the readout visible. It's the before-picture for Phase 2.

## 2026-12-05: Hold now really holds

**What Tyler heard.** On the iPhone 11 at the heaviest setting, "stop synths" seemed to be ignored, and extra layers of plain, unstretched synths kept turning up.

**What was actually happening.** Strudel stopped fine. The stretch keeps a 20 second recording, and on hold (or any big stretch) the playhead falls behind live by about a second every second. After 20 seconds it reached the oldest edge of the recording, and the code dragged it along at normal speed to stay inside. So "hold" quietly became "play what happened 20 seconds ago". That's the dry sound, and it's why stopping the synths took 20 seconds to be heard. The readout said "20.1 s behind live" the whole time, which was the clue.

**The fix (Tyler's call: protect what's held).** The recording now refuses to overwrite anything a layer still needs. When there's no room, new synth sound is simply skipped until the stretch moves on. Hold holds forever, and the readout says "recording paused to protect the hold" while that's happening.

**Correction.** Earlier I guessed the crackles came from the heavy maths landing on one block. It's already spread across blocks, so that wasn't it. 16384 with 4 layers crackles on an iPhone 11 at times; 2 layers doesn't. Worth retesting now that the hold is fixed.

**New concept.**
- **Ring buffer:** a recording that loops round and writes over its oldest part, like a tape loop. Fine for live sound, but it means the oldest audio is always about to disappear.

**Still to decide.** After a hold, letting go plays the held backlog at normal speed, so the sound stays about 20 seconds behind live from then on. We could add a gentle catch-up later if that matters.

## 2026-12-05: Redesign, the stretch stays close to live

**What Tyler noticed.** After the hold fix, it "had a mind of its own": the sound changed by itself, stop and the slider acted late or not at all, and the synths came back on by themselves after being stopped.

**Why.** The hold fix stopped the stretch losing what it held, but a big stretch was still slowly working through a long backlog of the past. At 14x, 20 seconds of memory takes around 5 minutes to play out, so every control acted on sound minutes old. Earlier starts and stops came back much later, which sounded like it switching itself on.

**The redesign (Tyler chose a 6 second limit).**
- Each layer may drift at most about 6 seconds behind live (each picks a random limit between 3 and 6 s), then jumps back to now. They jump at different moments, so the haze keeps evolving.
- Hold freezes the current moment. Each layer keeps the loudness of every frequency from one slice and keeps re-randomising it, without reading the recording. That also skips half the maths while holding.
- Layers sit 0.1 s apart instead of 3 s, so they thicken the sound instead of echoing.
- At 1x it sits right at live.
- The recording is now 10 seconds, which is all it needs.

**Tested in a browser (16384, 4 layers).** At 14x, stopping the synths went quiet within about 8 seconds. Hold kept holding after stop. Releasing came straight back to live, and restarting brought the sound back within a second or two. At 1x it was 0.4 s behind live, which is just the slice length.

**Trade-off.** A big stretch can no longer slowly travel through a long stretch of the past. It's now a drifting haze of the last few seconds.

## 2026-12-05: Phase 2, the stir

**What we built.** The test panel became a full-screen dark field. Moving the mouse or a finger through it stirs the sound; stopping lets it settle over about a minute. Three new layers: wind, chimes the wind sets off, and a low drone. The old test panel lives on at `/test.html`.

**How it works.**
- **Energy** (0 to 1) rises as you stir and drains slowly when you stop. It sets how stretched the sound is, how bright the synths are, how many arpeggio notes play, and the blend of plain versus stretched sound.
- **Gust** is how hard you're stirring right now. It drives the wind, and when it crosses a line it sets off the chimes. They can't go again until the gust dies down, so it takes a fresh gust, not a twitch.
- **Zones:** stirring low wakes the drone, high up rings the chimes harder.
- Every tuning number is in one file, `src/tuning.ts`.

**Tested in a browser.** A gentle stir nudged things without ringing the chimes. A hard stir took energy to full, stretch to 1.5x, mostly plain sound, wind up, chimes ringing. Still for 70 seconds: energy down to 0.03, stretch at 43x and climbing, mostly haze, sound still going. Stirring again woke it within a second. No errors. The test panel still works.

**Small fix.** The fading trails left a grey ghost swirl, because fading towards a dark grey never quite reaches it. Fading towards pure black fixes it.

**New concepts.**
- **`ref` in Strudel:** lets a pattern read a live number from our code each time it schedules notes, so stirring can change the music without restarting it.
- **Hysteresis:** a switch that turns on at one level and only re-arms at a lower one, so it doesn't flicker when the value hovers near the line. Thermostats work the same way.
- **Equal-power crossfade:** blending two sounds along a curve rather than a straight line, so the overall loudness doesn't dip halfway.

**Still to judge by ear (Tyler):** does it respond straight away, does it settle naturally, do the chimes only come with a real gust, any crackles on the iPhone 11. One known choice to revisit: a long hard stir rings the chimes once, then they fade even while you keep stirring.

## 2026-12-05: Phase 2 tune-up, darker and harder to read

**Tyler's feedback after trying it live.** The chimes were far too much. He wanted the field itself to shape the sound (wind volume up and down, a much darker filter on the sawtooth chords left to right, capped at 4 kHz), but with every setting on its own axis so nothing is blatantly obvious. The arpeggio was too fast and in the wrong key: try phrygian. And a subtle element of randomness on everything, for excitement.

**What changed.**
- Chimes gone.
- Five settings now follow position, each along its own slanted direction, nudged at random every visit: wind volume (roughly top is windier), chord filter (roughly right is brighter, 120 Hz to 4 kHz, weighted dark), wind tone, arpeggio density, drone level.
- C phrygian: chords Cm7, D♭maj7, Cm7, B♭m7, a pedal low C, and a slow arpeggio (about a note a second instead of four).
- Every setting slowly wanders on its own; notes vary in loudness and pan, with the odd octave leap or doubled note.

**Tested in a browser.** Stirring top left gave more wind and very dark chords (about 210 Hz); bottom right gave less wind and brighter chords (about 1000 Hz). Across 30 random spots the chord filter stayed between about 300 and 1750 Hz, well under the 4 kHz cap. Held still, the values drifted gently. Settled after about 70 s as before. No errors.

**New concepts.**
- **Modes and phrygian:** a mode is a scale's starting point. Phrygian is the minor scale with its second note lowered a half step (D♭ in C), which gives that dark, slightly Spanish or Middle Eastern tension.
- **Projecting onto an axis:** measuring how far a point is along a chosen direction, like reading its shadow on a slanted ruler. That's how each setting gets its own hidden direction across the field.
- **Smooth noise:** randomness that changes gradually instead of jumping, made here from two slow waves that never line up.

## 2026-12-05: Half tempo, a gradual settle, glassy hits

**Tyler's feedback.** The arpeggio was still too fast at first: halve the tempo of everything. And the settle into the stretched ambient sound was very abrupt when it should fade gradually. Plus a new idea: random, sporadic glassy hits every 4 to 6 seconds, which give lovely texture when stretched.

**Why the settle felt abrupt.** Energy drained *exponentially*: it lost a fixed share every second, so the biggest change came right after you stopped. The wind also dropped within a second and a half. Now there's a 6 second pause where nothing changes, then a slow S-shaped glide over 75 seconds, and the wind eases off over about 6 seconds.

**Tested in a browser.** After a hard stir: energy stayed at 1.00 for the first 10 seconds, then glided down evenly (0.96, 0.91, 0.84 ... 0.12, 0.06) to settled at about 80 seconds, with the stretch climbing smoothly from 1.5x to about 60x. Stirring again lifted it straight away. Over about 95 seconds there were 18 hits, 4.2 to 6.1 seconds apart. No errors.

**New concepts.**
- **Exponential versus S-curve:** exponential is like a cup of tea cooling, fastest at the start. An S-curve is like a car pulling away and parking: gentle, steady, gentle.
- **Scheduling ahead:** each hit is booked a tenth of a second ahead on the audio clock, so its timing stays steady even if the page is busy.

## 2026-12-05: Tidy-up (code audit)

**What and why.** An audit for duplicated code and functions doing too many jobs, in up to five passes, stopping once a pass found nothing worth fixing. It stopped after three. No change to the sound.

**Fixed.**
- The start-up function on the main page was doing four jobs. The audio wiring and per-frame sound control moved into their own file (`src/audio/mix.ts`).
- Tuning numbers had crept out of `src/tuning.ts`. They're all back, including how far and how fast each setting wanders (one `drift` table).
- Meter and load maths was written twice (field and test panel). Now shared (`src/audio/stats.ts`).
- Hidden-axis names now come from one list, so adding an axis is a single edit.
- Test plumbing moved out of the glassy-hit code.

**Left alone on purpose.** The test panel keeps its own Phase 1 music: it's a fixed diagnostic, so tying it to the field's music would make it change when it shouldn't.

**Checked.** Builds, and a browser run behaved exactly as before: same settle, hits 4 to 6 seconds apart, test panel working, no errors.

**New concepts.**
- **Single responsibility:** each piece of code should have one reason to change. Easier to find things and safer to edit.
- **DRY (don't repeat yourself):** keep each rule or number in one place, so changing it once changes it everywhere.

## 2026-12-05: Phase 3a, gliding chords and a wandering key

**What Tyler asked for.** Background chords that glide between random chords, and a key that shifts over time but still feels natural. He chose "wander freely": it may drift anywhere, including brighter moods. (He also asked for looser timing; that's the next step.)

**What changed.**
- **A harmony engine** (`src/harmony.ts`) now makes the musical decisions. It makes no sound itself; it tells the instruments what to play.
- **Chords** change every 8 to 20 seconds (a bit sooner while stirring), picked at random from the current key, leaning towards the home chord and never repeating. Each voice moves to the nearest note of the new chord, so most move a step or stay put.
- **The chord pad and drone** are rebuilt as the browser's own oscillators, so they can actually *glide* in pitch, over 2 to 6 seconds per change. Strudel can't slide pitch.
- **The key** moves every 2 to 5 minutes by changing exactly one note. The change only happens on a chord that belongs to both keys, so you slide into the new key through a shared door. Usually the home note stays and only the mood shifts (phrygian to minor, say); about a third of the time the home note moves to a close neighbour, so over a long session it really travels.
- **The arpeggio and glassy hits** now pick their notes from whatever key and chord are current. The arpeggio moved off Strudel's grid onto our own scheduler, which sets up the looser timing next.
- Loudness matched to before.

**Tested in a browser.** Chords changed every 13 to 20 seconds with no repeats. Pitch never moved more than a quarter of a semitone per quarter second (smooth glides, no jumps). Twenty forced key changes: every one changed exactly one note and landed on a shared chord; the home note travelled C, Db, E. No errors.

**New concepts.**
- **Voice leading:** moving each note of a chord to the nearest note of the next chord. It's why some chord changes feel like a gentle shift and others like a jump cut.
- **Circle of fifths:** keys arranged so neighbours differ by just one note. Stepping round it one place at a time is the smoothest possible key change.
- **Pivot chord:** a chord that belongs to both the old and new key, used as the doorway between them.
- **Modes:** the same seven notes with a different home note give different moods, from bright (lydian, ionian) to dark (aeolian, phrygian).

## 2026-12-05: Fix, settling stalled in a background tab

**What Tyler noticed.** Leave the mouse still and the stretch comes in. But stir, then switch to another tab, and it stayed stuck in the plain, unstretched sound.

**Why.** Browsers pause the animation timer (the thing that redraws the screen about 60 times a second) when a tab is hidden, to save battery. Our "how settled are we" clock ran on that timer, so in a hidden tab time simply stopped. The sound kept playing, but frozen at whatever energy it had when you left.

**What changed.**
- The audio thread (which browsers never pause, or the music would stop) now sends a tiny "tick" about 20 times a second. When the tab is hidden, those ticks drive the settle instead.
- The arpeggio and glassy hits now run off the same clock, so they keep their timing in a hidden tab too (browsers also slow ordinary timers down to once a second there).

**Tested in a browser,** pretending the tab was hidden after a hard stir: after 30 s energy was 0.76, after 60 s 0.19, after 90 s fully settled with the stretch at 58x. Chords, hits and arpeggio carried on throughout. Loudness unchanged, test panel fine, no errors.

## 2026-12-05: Dorian and lydian only

**What Tyler asked for.** Too many weird, atonal sounds. Only lydian and dorian scales; the key doesn't matter as long as each change follows on from the last. Keep the four-note seventh chords.

**What changed.**
- It now starts in **C dorian** (minor, but with a hopeful raised 6th) instead of C phrygian, whose note just above home is a semitone away and grinds.
- Every key change is now one of two moves: step round the circle of fifths keeping the mode (one note changes), or keep the same seven notes and swap home between dorian and lydian (no notes change, the mood brightens or darkens). It can still travel anywhere over a long session, but only ever as dorian or lydian.
- The one genuinely unstable chord in every key (half-diminished, the "horror film" chord) is never used now.

**Tested in a browser.** 200 forced key changes: all dorian or lydian, 24 different keys visited, never more than one note changed, every change landed on a shared chord, no half-diminished chords. Loudness the same, no errors.

**New concepts.**
- **Dorian:** a minor mode with a raised 6th, so it's moody but not sad.
- **Lydian:** a major mode with a raised 4th, which gives that floaty, dreamy, film-score lift.

## 2026-12-05: Fading chords, and no more semitone clashes

**What Tyler heard.** Still ugly, atonal moments, mostly while stirring and during chord changes.

**Why (best guess, I can't hear it).** Two things:
- The chords *slid* in pitch to the next chord over 2 to 6 seconds. Halfway through a slide, a note is between two real notes: out of tune. Stretched, that becomes a long sour smear.
- Some chords were stacked with two notes a semitone apart (like B right under C). That grinds, especially low down. The arpeggio and glassy hits could also land a semitone off a chord note.

**What changed.**
- **Chords now fade instead of sliding.** A voice that keeps its note just carries on; a voice that moves fades its old note out while the new one fades in, over 2 to 6 seconds. Every note stays in tune the whole time.
- **Chord spacing:** the chord voices now choose octaves so no two notes sit a semitone apart. To always have room for that, their range widened slightly (Bb2 to Ab4, was C3 to E4).
- **Arpeggio and hits** only use the chord's notes plus key notes that aren't a semitone from any chord note. Two-note hits are never a semitone or whole tone apart.

**Tested in a browser.** 300 forced chord changes: zero semitone clashes in the chords, zero clashing melody notes, the chord voices always on the right notes. Loudness the same, no errors.

**New concept.**
- **Semitone clash:** two notes right next to each other on a keyboard. Played together they beat and grind; it's the single biggest source of "wrong" sounding harmony.

## 2026-12-05: Hidden landscape, loose time, delay and reverb

**What Tyler asked for.** Hide the mouse-over areas more, then looser timing, then a very subtle delay and reverb after the stretch for more dreaminess.

**What changed.**
- **Hidden landscape.** Before, each setting changed steadily as you moved one way across the screen. Now each one reads its own invisible terrain of gentle hills and valleys: a faint tendency in one direction, plus two random ripples that are different every visit. The terrain also creeps slowly over a few minutes, so a spot you've learned won't stay the same. The wind's left-right position now mostly follows its own terrain instead of your pointer.
- **Loose timing.** While you stir, the arpeggio has a pulse (a note about every 2 s) whose tempo slowly swells faster and slower, with each note landing slightly early or late, like a person playing. As it settles, the pulse dissolves until there's no beat at all: each note just comes after its own random pause.
- **Delay.** Two quiet echoes, one each side, at slightly different lengths, so they never line up. Each echo is darker and quieter than the last, and their length wobbles very slightly like old tape.
- **Reverb.** A big soft room, made in code rather than recorded, after the stretch. More of it when settled.
- Loudness matched to before.

**Tested in a browser.** Walking the pointer across the screen, every setting rose and fell rather than moving one way. Arpeggio gaps: a steady-ish pulse when stirred, spread out when settled. Loudness the same (0.068 settled, 0.072 stirred). No errors.

**New concepts.**
- **Impulse response:** a recording (or here, a recipe) of how a room answers a single click. A convolution reverb plays every sound through it, so the music sounds like it's in that room.
- **Feedback (in a delay):** sending part of the echo back into the delay so it echoes again, a little quieter each time.

## 2026-12-05: Clearer intro and a "how it works" page

**What Tyler asked for.** The intro line "Be still, and it settles" didn't explain the idea, and a "how it works" page linked from the intro.

**What changed.**
- **Intro now reads:** "This piece is played by being still. Moving stirs it up; stillness lets it unfold." (Tyler picked it from five options.) It tells people stillness is the point, not just an off switch.
- **New page, `/how.html`**, linked as "How it works" next to "Headphones help". It covers moving, being still (the heart of it), where you are, that everything is made live, and a few tips. It stays vague about the hidden landscape on purpose, so the field keeps its mystery.

**Tested in a browser.** Build passes, the link opens the page, it reads well on a phone-sized screen, no console errors.

**New concept.**
- **Static page:** a page that's just text and styling, with no code running. It loads instantly and can't break the audio.

## 2026-12-05: Cleaner star trails, and a link home

**What Tyler saw.** Moving stars left odd marks behind them.

**Why.** The field never wiped the screen. Each frame it laid a see-through black sheet over the last one, so old stars faded slowly into trails. Two side effects: fast stars left a dotted line (one stamp per frame, with gaps), and the faintest leftovers never fully disappeared. Screen colours are whole numbers from 0 to 255, and 65% of a tiny number like 1 rounds back to 1, so faint grey smudges hung around forever.

**The fix.** The screen is now wiped to pure black every frame, and each moving star draws its own tail: a smooth line pointing back the way it came, fading to nothing. Faster stars get longer tails (capped), still stars are plain dots. Same stars, same drift and stir, just tidy.

**Also.** A small dim "jnsy.studio" link sits in the top-left corner, on the intro and in the field, and brightens when you hover. The debug readout (press D) moved to the top-right so they don't overlap.

**New concept.**
- **Gradient:** a colour that changes smoothly along a line. Each tail is a short line whose colour goes from the star's brightness to fully see-through.

## 2026-12-05: A favicon of its own

The site still had the default favicon from Vite (the build tool). The new one matches jnsy.studio's icon: the same near-black square, bone-coloured line and amber dot, all flat. Here the amber dot is a star with a short fading tail, like the stars in the field, and two tiny bone-coloured stars sit beside it. Both pages (the field and the test panel) already point at `public/favicon.svg`, so no other changes were needed.

## 2026-12-05: The street through the window, from scratch

**What Tyler asked for.** Start the shader again, same idea (a window on a rainy night) but fresh work: a cel-shaded view of a street from a window, rainy evening, street lamps, and actually build the scene rather than suggest it with blurry lights.

**What's there now** (open `/?street`, or `/?street&clear` to see it without fog).
- **A real street, built in 3D.** Buildings of different heights and colours (brick, cream plaster, slate, sage, terracotta) with recessed windows and sills, some lit warm, some TV-blue, some with curtains half drawn. Shopfronts on the ground floor, some lit with shelves inside, some with striped awnings. Chimneys, cornices, the odd alley. Lamp posts on both kerbs (one in ten is out, a few are newer white LEDs). Parked cars, trees, kerbs, paving, road markings, puddles, and a taller row of buildings behind against a low, town-lit sky.
- **Cel shading.** Light comes in a few flat steps instead of smooth gradients, shadows have hard edges, and ink outlines trace every edge and corner.
- **What moves.** Rain in three layers (lit amber where it passes a lamp), rings in the puddles, reflections that streak and ripple, light caught in the wet air around each lamp in flat rings, and a car that passes every half minute or so with its headlights lighting and reflecting in the road.
- **The window.** A painted sash window and sill in front. Fog on the glass, beads of water that act as tiny lenses, and drops that run down leaving a clear trail. Moving wipes the fog away; when you're still it creeps back over about a minute and a half. Stirring brings heavier rain that slants with your movement.

**How it stays light enough for a phone.** The camera never moves, so the expensive part (working out what every pixel sees, with shadows and reflections) is done once, a strip at a time over the first half second, and stored. Every frame after that only adds the moving things on top.

**Tested in a browser** (software graphics, so only looks, not speed): the street, lamps, reflections, rain, fog and wiping all draw, no errors, and the build passes. I haven't seen it on a real phone yet, so speed there is unknown. Sound is unchanged.

**New concepts.**
- **Ray marching:** for each pixel, step along a line out of the eye until it touches something. The world is described as maths ("how far am I from the nearest wall?"), not as a 3D model file.
- **Cel shading:** the cartoon look. Light snaps to a few flat tones, with drawn outlines.
- **Deferred rendering:** work out what each pixel sees once and store it, then do the lighting and effects later from that stored picture.

## 2026-12-05: Street step 1, polish

**What Tyler asked for.** He loved the street. Agreed a five-step plan (in `docs/plan.md`); this is step 1, polish.

**What changed.**
- **Cleaner outlines.** Window edges were drawn as broken, dashed lines. The recesses are shallow, so from across the street the "depth jump" test barely noticed them. Now each pixel is compared with all four neighbours (not two), the depth test is more sensitive, and a line is also drawn wherever two materials meet, like glass and wall.
- **Sharper cars.** Proper windows with roof and pillars painted body colour, wheel arches cut into the body, bumpers and hubcaps.
- **Thinner, cooler fog.** Less brown and milky, so the street still reads as soft shapes through it.
- **Street life.** Timber power poles with wires sagging between them (dark against the sky, a faint wet glint against walls), a bus shelter with a lit advert and a bench, and now and then a person walking past with a coloured umbrella, usually on the footpath right below the window.
- Two checking views: `/?street&clear` (no fog) and `/?street&cast` (the car and walker parked in view).

**New concept.**
- **Signed distance function:** how every shape here is described: a little formula that says how far any point is from the shape's surface. Shapes combine by taking the nearest, and cut into each other by subtracting, which is how the wheel arches were made.

## 2026-12-05: Street step 2, smoother on load

**Before.** On opening the page, three heavy jobs ran at once: preparing the shaders (which can freeze a phone for a second or more), building the street in 24 fixed strips (each could stutter on a slow phone), and you could see it painting in from the top.

**Now.**
- The window frame appears straight away with dark, fogged glass. Only that small, quick shader is prepared up front.
- The two big shaders are prepared in the background where the browser supports it (most do), so the page keeps responding.
- The street is built in strips whose size follows the frame rate: if frames slow down the next strip is smaller, if they're quick it's bigger. A fast computer finishes in a blink; a slow phone just takes a little longer without stuttering.
- Once built, the street fades in through the glass over about two and a half seconds.
- Tapping enter pauses the building for two seconds so the sound starts cleanly.
- Turning the phone keeps the old picture up (a bit stretched) until the new one is ready, instead of going blank.
- If the shaders fail on some device, it quietly switches to the star field.

**Dropped from the plan.** A quick rough version first. With the build hidden behind the fogged glass and a fade at the end, it would have added work without being seen.

**New concepts.**
- **Shader compiling:** turning the drawing code into instructions for the phone's graphics chip. It happens once, but it can be slow.
- **Double buffering:** keeping two copies, showing one while preparing the other, then swapping. Used here when the screen turns.

## 2026-12-05: The street follows the visitor's real sky

**What Tyler asked for.** The scene should follow each visitor's own sky, using only their device clock and time zone: no location prompt, no network. Moods for night, blue hour, golden hour and day (separate dawn and dusk versions), the sun and moon in the right places, lights coming on one by one at dusk, people going to bed, and test controls. Tyler chose: setting sun behind the window, casting shadows; always overcast for now.

**What changed.**
- **Where you are, roughly.** The browser tells us the time zone name (like "Pacific/Auckland"). A small built-in table turns that into the coordinates of the zone's main city. Unknown zones, and plain "UTC", get a simple clock sun instead.
- **The sky.** A small library (suncalc) works out the sun and moon from the time and those coordinates. Recalculated every 30 seconds, and everything eases smoothly towards it.
- **Moods.** Four moods each for dusk and dawn, set by sun height, blended between. All their colours and strengths live in `TUNING.sky` for Tyler to adjust.
- **The big rebuild.** The street used to be lit once and frozen. Now the build stores only shapes, shadows and where reflections land, and the lighting happens live every frame. That's what lets lights switch on one at a time and the sky change.
- **Lights.** Every lamp and window has its own random moment to switch on as the sun goes down, and fades in over a second or so. About half the windows go off between 11 pm and 1:30 am; a few come back on before dawn. Shops open and close on the clock.
- **Sun and moon.** The window faces east, so sunset is behind you and its light comes over your shoulder; our own building now throws its long shadow across the street. Sunrise and moonrise happen in front. The moon is drawn faintly through the cloud with its real phase, lit on the side facing the sun.
- **Test controls.** `?street&tz=Europe/London&time=2026-06-21T17:30&speed=600`. Press D to see the zone, rough position, sun, moon, which moods are blending and roughly how many lights are on.

**Checked.** Auckland 20:30 in December: golden, sun setting in the south-west, lights off. London 16:30 in December: blue hour, lights coming on. A sped-up Auckland night: lamps on one by one around 21:00, windows thinning after 23:00, sunrise in the east-south-east around 06:00, sun to the north at midday. The moon's lit side checked two independent ways. No errors, build passes.

**New concepts.**
- **Altitude and azimuth:** how high something is above the horizon (degrees), and which compass direction it's in.
- **Uniform:** a setting the page hands the shader every frame, like the sky colour or the sun's direction.
- **Hash:** a repeatable random number made from something's position, so each window always has "its own" random switch-on moment.

## 2026-12-05: The street listens to the music

**What changed.** Once the sound starts, the street quietly follows it:
- **Chord change:** a few windows swap, lit to dark or dark to lit, fading over a couple of seconds. Only three groups stay swapped; the oldest goes back.
- **Key change:** at night one street lamp flickers; by day one shop goes dark for a few minutes.
- **Drone:** the glow of the lamps in the wet air follows how loud the drone is, and dips softly while it slides to a new note.
- **Hits:** about half of them set a drop gathering at the top of the glass, then running down.
- **Settled:** puddles go calmer and shinier, and cars come about half as often.

**How.** The music already announces chord changes and hits to whoever is listening (a "callback": a function you hand over to be called when something happens). Main.ts now passes those on to the street, which turns them into a few numbers the shader reads each frame.

**Checked.** In a test browser at 22:00 London: forced three key changes, saw windows swap, the lamp flicker and drops run, readout line "music" reports it. Build passes, no errors. Sound and feel are Tyler's call.

## 2026-12-05: The street goes live as the main page

Tyler asked to make the street the main page and push it live. `/` now shows the rainy window; the star field is still there at `/?stars`, and anyone whose device can't draw the street gets it automatically. The how-it-works page gained a short "The window" section (real sky from clock and time zone, nothing sent anywhere; the street quietly listens to the music). Phone testing (plan step 4) was skipped to go live sooner, so the first thing to watch is how phones cope.

## 2026-12-05: Darker small hours

Tyler, at midnight: why isn't the sky dark? The deepest night mood was a lit, overcast city sky (cloud catching street light, glowing haze, lamp light in the wet air), so it stayed murky brown. Added a fifth mood at sun 18 degrees down ("true night", roughly 10 pm to 4 am in a New Zealand summer): near-black sky, darker haze and fog, a dimmer room and window frame (room 0.65; the lit edges and sill now dim with it too), and a new `airGlow` setting that cuts the lamp light hanging in the air to 40%. Evenings keep their glow and slide into it. Lamps and windows now do the work.

## 2026-12-05: Rain no longer falls upwards

Tyler noticed the rain sometimes running upwards. Cause: the rain's position was "time since the page opened × speed", and the speed rose with a gust and eased back after. After a few minutes that time is large, so even a small drop in speed pulled the result backwards fast: the rain shot upwards for a moment whenever a gust died down. Now the page keeps a running total of how far the rain has fallen and only ever adds to it (a gust just adds faster). Also made each streak brightest at its bottom end, the leading edge, so it reads as falling rather than rising.

## 2026-12-05: A clock on the sill

Tyler asked for a small old-school digital clock on the window sill, so people can connect the sky to the real time. It's drawn in the glass shader like the frame: a little black LED alarm clock, right of centre, red seven-segment digits (unlit segments faintly visible, as on old clocks), a blinking colon, a dot for afternoon on 12-hour devices, a soft shadow and a faint red glow on the sill. It reads the same clock as the sky, so it shows the device's local time, or the test time with `?time=`. 12 or 24 hour follows the device's own setting.

## 2026-12-05: Tidying after the code audit (findings 1 to 5)

A code audit found the same numbers typed in two places with nothing keeping them in step. The main risk was the shader (the program on the graphics chip that draws the street) and the page's own code both knowing things like the camera's angle or how many window groups there are. Change one and the other would silently go wrong: the sun in the wrong place, or chord changes flipping no windows.

**What changed (nothing looks or sounds different):**
- **Shared numbers** (camera angle, window groups, which lamps and shops are in view) now live once in `src/street/shared.ts`. The shader text is filled in from them when the page loads.
- **When lights come on** (sun heights for switch-on and switch-off, bedtime hours, shop hours, how many windows and shops ever light up, how many lamps are broken) moved from inside the shader into `TUNING.street.lights`, so they're adjustable alongside everything else. The shader and the debug readout's "lights" estimate both read them.
- **"Is it night?" thresholds** (when shadows switch to the moon, when moonlight fades in, lamp flicker or shop, when a chord change can light a window) are named together in `TUNING.sky.thresholds`.
- **Small maths helpers** that had been rewritten in six files now live in `src/maths.ts`.
- Fixed a comment that had drifted onto the wrong line.

**How we know nothing changed:** the shader code the page produces is identical to before apart from comments, the debug readout gives exactly the same numbers at three test times, and the music cues and all four pages still work with no errors.

## 2026-12-05: Splitting up the street (audit findings 6 and 7)

The street's main file had grown to about 675 lines doing eight different jobs, and the sky quietly read the address bar the moment it loaded. Both make later changes slower and riskier: to change the fog you had to read past the car, the music and the clock.

**What changed (nothing looks, sounds or behaves differently):**
- `street.ts` is now about 280 lines that wire the parts together and run the drawing steps in order. The jobs moved to their own small files: graphics setup (`gl.ts`), the fog and wiping (`fog.ts`), the car and walker (`traffic.ts`), the music's effects (`cues.ts`), the sky as the shader sees it (`sky-light.ts`) and the sill clock (`sill-clock.ts`).
- The sky is now made once in `main.ts` from the address (time zone, test time, speed) and handed to the street. So the music could follow the same sky later, and tests can make a sky for any place and time without touching the address bar.

**New concept: "dependency injection".** Instead of a part reaching out and grabbing what it needs (like the sky reading the address itself), it's handed what it needs by whoever creates it. That makes each part easier to test and swap.

**Checked:** the shader code is identical, the debug readout matches exactly at three test times, music cues still work, wiping the fog works, `?cast` still parks the car and walker, resizing rebuilds, the star field still takes over without WebGL, and all four pages load with no errors.

## 2026-12-05: Faster loading

Tyler, on his Windows PC: the street takes too long to appear and the page feels sluggish while it loads.

**What was happening.** The page waited for all three big shaders (the drawing programs for the graphics chip) to finish compiling before doing anything, then drew the whole street at full size, a strip at a time, then faded it in over 2.5 seconds. Meanwhile it was also downloading and starting the audio library (Strudel, about 550 KB, five times the rest of the page) even though nobody had pressed enter yet. On Windows, Chrome translates shaders for Direct3D, which can take seconds for big ones like ours.

**What changed:**
- Building starts as soon as the first shader is ready; the other two keep compiling meanwhile.
- The first picture is built at half width and height (a quarter of the work), shown behind the fog, then a full-size one is quietly built and swapped in.
- Strips are a steady size (about 40,000 pixels a frame), shrinking if frames slow, instead of growing until frames stall.
- The audio library loads in the background once the street is showing, not with the page. The first download drops from about 660 KB to about 110 KB. To keep phones happy, the audio is still switched on in the tap itself, before waiting for that code.
- The fade-in is 1.5 s instead of 2.5 s.
- The debug readout has a new "loading" line: when each shader finished compiling, when the first picture showed, when the full one was done, and the slowest frame.

**Checked.** In my test browser (which draws in software, so everything is far slower than a real PC) the first picture now shows after about 5 seconds instead of about 20. The finished street, readout and sound are unchanged; the test panel still works.

**New concept: "code splitting".** Splitting the page's code into pieces so the browser only downloads what it needs right now, and fetches the rest later.

## 2026-12-05: A lamppost favicon

Tyler asked for the favicon to become a lamppost, in the same style. It keeps the same near-black square, flat bone lines and two small bone dots, and the amber dot is now the lamp itself, hanging from a shepherd's-crook post with a small hood, like the old lamps in the street. The lines are a little finer than the old star's trail so the shape still reads at 16 pixels. All three pages already point at `public/favicon.svg`, so nothing else changed.

## 2026-12-06: The README catches up

The README still described Phase 2 (the stir) and was mostly the Phase 1 phone-test instructions, while the live site is now the rainy window that follows the visitor's sky. Tyler asked for it to say what the piece really is, for developers and hiring managers, since this repo is public. It now covers the idea, the energy model, the live stretch, the wandering harmony, the real sky, how loading was made fast, what's still to come, and the test pages and address options.


## 2026-12-07: Shake the phone to stir it

**What we built.** A friend tried shaking his phone to stir the piece, so now that works. Shaking stirs the music the same way a finger does, clears soft patches of fog from the glass, and slants the rain the way you shook. While you shake, tilting the phone moves you around the hidden terrain. A calm hand counts as still; walking counts as moving, on purpose, so you settle it by stopping. Laptops and anyone who says no to motion carry on exactly as before.

**Why it fits.** This is the first step of turning Stillness into a collection (a forest piece and a gallery come next). Holding your phone still becomes another way to play stillness.

**What surprised us.** Desktop Chrome now asks for motion permission too, like iPhones always have. The in-app browser said no, which was a handy test that refusing breaks nothing. To test shaking itself on a laptop, we pretended permission was granted and fed in made-up sensor readings: a wobble, one bump, a firm shake, walking.

**On a real phone (iPhone).** First try felt like nothing happened. Two problems, found in order:
- The debug readout was pinned right and never wrapped, so on a phone its long lines pushed it off the left edge and cut off every label. Fixed so it wraps inside the screen. Only then could Tyler read the shake line.
- The readout showed shake reaching 1.00, but only with aggressive shaking. So the sensor worked; the settings were too stiff. A full shake needed about 12 m/s², and the fog patches were fingertip-sized, which you can't see while you're shaking the screen. Halved the full-shake level (the calm-hand level stayed), and made the patches bigger and more frequent. Clearing the whole glass was too much, so Tyler had it set two-fifths of the way back.

**Lesson.** Check the readout itself works on a phone before asking someone to read it. And for anything you feel through your hands, a laptop test with made-up numbers only proves the wiring; the feel needs a real phone.

**New concepts.**
- **Accelerometer:** the phone's motion sensor. It always feels gravity pulling down, so we take that out to see only your movement. What's left over also tells us how the phone is tilted.
- **Dead zone:** a level of movement that's ignored, so small wobbles don't count. Like a steering wheel with a little play in it.

**Screenshot reminder.** Once it's on a phone, record a short screen video (or a photo) of the fog clearing in patches as you shake.

## 2026-12-23: The words around the window get the jnsy type

**What we built.** VT323 (a blocky, old-terminal typeface) for the title, enter button, jnsy.studio link and section labels, and IBM Plex Sans for reading. The font files live in the repo with their licences. "stillness" now comes into focus once as the page opens, and the amber text is gone. The street, the sound and the sill clock weren't touched.

**What went wrong.**
- The grey intro text was hard to read over a daytime sky (as low as 2.5:1, where 4.5:1 is the usual minimum). The old grey had the same problem. It's now lighter on the intro only.
- The bigger type pushed "How it works" onto the sill clock on a sideways phone. Short screens now get tighter spacing.

**New concepts.**
- **Contrast ratio:** how far apart the brightness of text and background is. 1:1 is invisible, 21:1 is white on black. Over a moving picture you have to measure against the brightest thing behind the words, not the page colour.
- **Self-hosting fonts:** serving the font files ourselves. Our security policy only lets the page load from its own address, so a Google Fonts link would be blocked.

**Steps in from Tyler:** none during the build.

**Screenshot reminder.** Win + Shift + S on the intro at dusk, with the title sharp and the street behind it.
