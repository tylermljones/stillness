// Opening the audio. Kept apart from engine.ts (and its large Strudel import)
// so the page can make the AudioContext inside the tap itself, before waiting
// for the rest of the audio code to load: phones stay silent otherwise.

export interface OpenedAudio {
  ctx: AudioContext;
  /** Resolves once the browser has agreed to play. */
  resumed: Promise<void>;
}

/** Call straight from a tap or click, before any await. */
export function openAudioContext(): OpenedAudio {
  if (!window.isSecureContext || typeof AudioWorkletNode === 'undefined') {
    throw new Error(
      'This browser blocks AudioWorklets here. The page needs to be opened over https (or on localhost).',
    );
  }
  // iOS: play even with the silent switch on, where supported (Safari 16.4+).
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';
  const ctx = new AudioContext();
  return { ctx, resumed: ctx.resume() };
}
