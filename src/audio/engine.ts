import { initStrudel, initAudio, getAudioContext, getSuperdoughAudioController } from '@strudel/web';
// `?worker&url` makes Vite bundle the worklet as its own file and give us its address.
import stretchWorkletUrl from '../stretch-worklet.ts?worker&url';

export interface Engine {
  ctx: AudioContext;
  /** Strudel's final output, already unplugged from the speakers. Connect it wherever. */
  strudelOut: GainNode;
  /** Our live stretch. Not connected to anything yet. */
  stretch: AudioWorkletNode;
}

/** What the stretch worklet reports a few times a second. */
export interface StretchStats {
  avgMs: number;
  maxMs: number;
  budgetMs: number;
  inRms: number;
  outRms: number;
  behindSec: number;
  holding: boolean;
  timer: string;
}

/**
 * Starts the audio: our own context, Strudel on top of it, and the stretch.
 * Must be called from inside a tap or click, or phones keep it silent.
 */
export async function startEngine(): Promise<Engine> {
  if (!window.isSecureContext || typeof AudioWorkletNode === 'undefined') {
    throw new Error(
      'This browser blocks AudioWorklets here. The page needs to be opened over https (or on localhost).',
    );
  }

  // iOS: play even with the silent switch on, where supported (Safari 16.4+).
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';

  // We make the audio context and hand it to Strudel. Strudel 1.4's start-up
  // closes whatever context already exists, even the one it's about to reuse,
  // so nothing may call getAudioContext() before initStrudel().
  // Resume inside the tap itself, before any await, or iOS keeps it silent.
  const ctx = new AudioContext();
  const resumed = ctx.resume();
  await Promise.all([
    resumed,
    initStrudel({ audioContext: ctx }),
    ctx.audioWorklet.addModule(stretchWorkletUrl),
  ]);
  if (getAudioContext() !== ctx) throw new Error('Strudel is using a different audio context');
  // Load Strudel's own effect worklets now rather than on the next mouse press.
  await initAudio();

  const stretch = new AudioWorkletNode(ctx, 'stretch', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
  });

  // The tap: Strudel's final output normally goes straight to the speakers.
  // Unplug it so the caller can route it.
  const strudelOut = getSuperdoughAudioController().output.destinationGain;
  strudelOut.disconnect();

  return { ctx, strudelOut, stretch };
}
