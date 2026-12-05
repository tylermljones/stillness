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
