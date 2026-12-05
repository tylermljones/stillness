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

## 2026-12-05: Sketch of "the fogged window"

**The idea (from a brainstorm with Tyler).** Stillness, seen through a fogged window late at night, with Burial's music as the personal touchstone. Amber city lights blur behind condensation. Moving wipes the glass: the lights snap into focus where you've wiped and a few drips run down. Being still lets the fog breathe back over about a minute, the same pace the music settles, so the glass becomes a clock you can see. Below the lights, a wet road mirrors them, but only once you're still.

**What was built.** A throwaway sketch at `/?window`. The normal address still shows the star field, and the sound is unchanged. Every tunable number is in the `window` section of `src/tuning.ts`.

**How it works without real blur (too costly on phones).**
- Each light is pre-drawn twice: a sharp point and a soft out-of-focus disc. Each frame, the two are mixed by how clear the glass is in front of that light.
- The fog is a tiny grid (one cell per 8 pixels) of "clearness" numbers. Wiping paints clearness in, and it fades back after 6 seconds, creeping in from the edges. The grid is stretched to fill the screen, and that stretching makes its edges soft for free.
- The discs are drawn on top of the fog, so fogged glass glows with the light instead of dimming it.
- Reflections are tall soft streaks that split and sway while you're stirring.

**Tested in a browser.** Build passes, no console errors. Screenshots fogged, mid-wipe (drips working) and after waiting (fog back). A phone-sized screen holds about 60 frames a second, but that's a desktop pretending to be a phone: it needs a real iPhone check with the sound on.

**New concepts.**
- **Sprite:** a small image drawn once and then stamped many times, which is much cheaper than drawing the shape fresh each frame.
- **Bokeh:** the soft round blobs an out-of-focus camera makes of points of light.

## 2026-12-05: The fogged window as a shader

**What Tyler asked for.** A shader version of the fogged window, after looking at Shadertoy.

**What changed.**
- **New version at `/?glass`.** `/?window` (the plain canvas version) and `/` (the star field) are unchanged.
- **One shared window.** The fog, wiping, drips and lights moved into `src/glass.ts`, so both versions behave the same and only the painting differs.
- **What the shader adds:** real defocus (a fog edge cuts straight through a blurred light), raindrops that come and go and work as tiny lenses showing an upside-down view of the city, fine beads of condensation, uneven fog, a wet road that ripples while you stir, grain and a soft vignette.
- **A safety net.** If frames are mostly slow for a couple of seconds, it draws fewer pixels (softer, but smooth), down to about 40% resolution.
- All written from scratch for this project. Shadertoy code is usually under a non-commercial licence that clashes with ours, so nothing was copied.

**Tested in a browser.** Build passes, no errors, screenshots fogged and wiped look right. The test browser has no graphics chip (it fakes one on the main processor), so its speed says nothing about a real phone: the iPhone check with sound on is the real test.

**New concepts.**
- **Shader:** a small program the graphics chip runs once for every pixel, every frame. You don't draw shapes, you write a rule for "what colour is this pixel?".
- **Uniform:** a value handed from the page to the shader each frame (the time, the stillness, the light positions).
- **Texture:** an image the shader can read. Here the fog grid goes up each frame as a tiny greyscale image.
