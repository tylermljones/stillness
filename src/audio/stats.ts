// Small shared readings for the debug readout and the test panel.

import type { StretchStats } from './engine.ts';

/** Time taken as a share of the time allowed, in percent. */
export function loadPercent(ms: number, s: StretchStats) {
  return (ms / s.budgetMs) * 100;
}

/** Current loudness (RMS) of whatever an analyser is listening to. */
export function meterLevel(analyser: AnalyserNode, buf: Float32Array<ArrayBuffer>) {
  analyser.getFloatTimeDomainData(buf);
  let sq = 0;
  for (const v of buf) sq += v * v;
  return Math.sqrt(sq / buf.length);
}
