# stillness

A monthly browser audio installation at stillness.jnsy.studio. Every sound is synthesised live in the visitor's browser: nothing is recorded.

This is **Phase 1**: a throwaway go/no-go test page. Strudel synths play into our own live paulstretch-style stretch (an AudioWorklet), so we can check phones can stretch live without crackling.

## Run it

```
npm install
npm run dev      # on this computer: http://localhost:5173
npm run phone    # on your phone, same Wi-Fi: see below
npm run build    # production build into dist/
```

## Phone test (Phase 1 go/no-go)

Phones only allow the stretch on secure (https) pages, so `npm run phone` serves the page over https with a home-made certificate.

1. Phone and computer on the same Wi-Fi.
2. Run `npm run phone`. If Windows Firewall asks about Node.js, allow it on **private** networks.
3. On the phone, open the `Network: https://192.168.x.x:5173` address it prints (the Wi-Fi one).
4. The browser will warn the certificate isn't trusted. That's expected for a local test: tap through (Chrome: "Advanced" then "Proceed"; Safari: "Show Details" then "visit this website").
5. iPhone: flip the silent switch off, or turn the volume up, in case your iOS version mutes web audio on silent.
6. Tap **enter**.

Alternative with no warnings: push to a branch other than `main` and open the Vercel preview link. That deploys a preview only, not the live site.

### What to try, in order

1. **Raw (stretch 1.0x).** Chords and an arpeggio. Both meters move: Strudel's sound is reaching the stretch. At 1.0x it's slightly smeared; that's normal.
2. **Slide stretch up slowly.** The arpeggio should melt into a haze. At the very top it reads "hold" and the sound freezes.
3. **Stop synths** while stretched. The haze should carry on from the recording.
4. **Worst case:** slice size 16384, layers 4, stretch at hold. Leave it for a minute or two. Lock and unlock the phone once.

### Go or no-go

**Go** if, at the worst case:
- no crackles, clicks or gaps you didn't expect, and
- (Android Chrome) **dropouts** stays at 0 or only ticks up during the first second or when you change a setting.

**No-go signs:** regular crackling, dropouts climbing steadily, load (peak) staying red. If so, try slice 4096 and 1 to 2 layers and note the heaviest setting that stays clean. That number decides whether we go lighter or move the stretch core to Rust/Wasm.

Notes on the readout:
- **dropouts** is the browser's own count of audio gaps. It's the most reliable number, but only Chrome reports it. On iPhone, trust your ears.
- **block time / load** measure our stretch only. Chrome's audio thread only has a millisecond clock, so the peak shows whole milliseconds (rough). The budget is how long each block may take before sound breaks up.
- A short gap when changing slice size or layers is expected: the stretch rebuilds.

### Known limits of this test

- Output is mono.
- "Hold" lasts about 20 seconds of real time before the held moment falls out of the rolling recording and the playhead gets pulled forward. Phase 3 will handle long holds properly.

## Licence

AGPL-3.0-or-later, the same as Strudel, which this bundles. See `LICENSE`.
