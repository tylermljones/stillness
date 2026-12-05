import { initStrudel, initAudio, getAudioContext, getSuperdoughAudioController } from '@strudel/web';
// `?worker&url` makes Vite bundle the worklet as its own file and give us its address.
import stretchWorkletUrl from '../stretch-worklet.ts?worker&url';
import type { OpenedAudio } from './context.ts';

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
 * Starts the audio on a context opened in the tap (see context.ts): Strudel
 * on top of it, and the stretch.
 */
export async function startEngine({ ctx, resumed }: OpenedAudio): Promise<Engine> {
  // We make the audio context and hand it to Strudel. Strudel 1.4's start-up
  // closes whatever context already exists, even the one it's about to reuse,
  // so nothing may call getAudioContext() before initStrudel().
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
