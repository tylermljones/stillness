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
