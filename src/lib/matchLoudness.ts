/** Match a take to the original line: turn it up when it is quiet, down when it is shouting. */

import { kWeight } from './loudness.ts';

export const MATCH_GAIN_MAX = 4;
/** Close-mic ADR is often 10× the film. 0.2 left it shouting. */
export const MATCH_GAIN_MIN = 0.05;
/** −17 dBFS. Extra peak ceiling when the original cannot be read. */
export const DIALOGUE_PEAK = 0.141;
/**
 * −26 dBFS. Typical mixed film dialogue (not a close mic).
 * Laptop AGC keeps the peak modest while RMS stays hot — a peak-only cap then does nothing.
 */
export const DIALOGUE_SPEECH_RMS = 0.05;

export function rmsOf(samples: ArrayLike<number>, from = 0, to = samples.length): number {
  const start = Math.max(0, Math.floor(from));
  const end = Math.min(samples.length, Math.floor(to));
  const n = end - start;
  if (n < 8) return 0;
  let sum = 0;
  for (let i = start; i < end; i += 1) sum += samples[i] * samples[i];
  return Math.sqrt(sum / n);
}

export function peakOf(samples: ArrayLike<number>, from = 0, to = samples.length): number {
  const start = Math.max(0, Math.floor(from));
  const end = Math.min(samples.length, Math.floor(to));
  let peak = 0;
  for (let i = start; i < end; i += 1) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  return peak;
}

/**
 * Loudness of speech only. Silence and a quiet room do not count, so a close mic
 * is not treated as "too quiet" and then boosted, and a shout is not hidden by pauses.
 */
export function speechRms(samples: ArrayLike<number>, sampleRate = 48000, from = 0, to = samples.length): number {
  const start = Math.max(0, Math.floor(from));
  const end = Math.min(samples.length, Math.floor(to));
  if (end - start < 8) return 0;
  const hop = Math.max(8, Math.round(sampleRate * 0.01));
  const levels: number[] = [];
  for (let i = start; i + hop <= end; i += hop) {
    levels.push(rmsOf(samples, i, i + hop));
  }
  if (levels.length < 3) return rmsOf(samples, start, end);
  const sorted = [...levels].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  if (loud < 0.004) return rmsOf(samples, start, end);
  const gate = Math.max(0.003, loud * 0.12);
  let sum = 0;
  let n = 0;
  for (const level of levels) {
    if (level < gate) continue;
    sum += level * level;
    n += 1;
  }
  return n > 0 ? Math.sqrt(sum / n) : rmsOf(samples, start, end);
}

function copySlice(samples: ArrayLike<number>, start: number, end: number): Float32Array {
  const n = Math.max(0, end - start);
  const out = new Float32Array(n);
  if (samples instanceof Float32Array) {
    out.set(samples.subarray(start, end));
    return out;
  }
  for (let i = 0; i < n; i += 1) out[i] = Number(samples[start + i] ?? 0);
  return out;
}

/**
 * How loud the voice *sounds*: K-weighted (ITU-R BS.1770) speech RMS.
 * A close mic has more presence than a film line at the same raw RMS, so matching
 * raw RMS still left the dub shouting over Mal.
 */
export function speechLevel(samples: ArrayLike<number>, sampleRate = 48000, from = 0, to = samples.length): number {
  const start = Math.max(0, Math.floor(from));
  const end = Math.min(samples.length, Math.floor(to));
  if (end - start < 8) return 0;
  return speechRms(kWeight(copySlice(samples, start, end), sampleRate), sampleRate);
}

export function mixDown(channels: ArrayLike<number>[], from = 0, to?: number): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  const len = channels[0]?.length ?? 0;
  const start = Math.max(0, Math.floor(from));
  const end = Math.min(len, Math.floor(to ?? len));
  const n = Math.max(0, end - start);
  const out = new Float32Array(n);
  const chs = channels.length;
  for (let c = 0; c < chs; c += 1) {
    const ch = channels[c];
    if (!ch) continue;
    for (let i = 0; i < n; i += 1) out[i] += Number(ch[start + i] ?? 0) / chs;
  }
  return out;
}

/**
 * Gain that makes the take as loud as the original voice.
 * Quiet takes are turned up (without clipping the peak). Loud close-mic takes are turned down.
 * When the original cannot be read, a close mic is limited to mixed-film dialogue, not just peak.
 */
export function matchClipGain(takeRms: number, origRms: number, takePeak: number): number {
  if (!(takeRms > 1e-5)) return 1;
  const hasOrig = origRms > 1e-5;
  const target = hasOrig ? origRms : DIALOGUE_SPEECH_RMS;
  let gain = 1;
  if (hasOrig) {
    if (takeRms < target * 0.89 || takeRms > target * 1.12) gain = target / takeRms;
  } else if (takeRms > target) {
    gain = target / takeRms;
  }
  if (!hasOrig && takePeak > DIALOGUE_PEAK) {
    gain = Math.min(gain, DIALOGUE_PEAK / takePeak);
  }
  if (gain > 1 && takePeak > 1e-5) gain = Math.min(gain, 0.95 / takePeak);
  gain = Math.min(MATCH_GAIN_MAX, Math.max(MATCH_GAIN_MIN, gain));
  return Math.abs(gain - 1) < 0.02 ? 1 : Number(gain.toFixed(3));
}

/**
 * Playback gain: keep a director's cut, but never let the dub shout over the original line.
 * Fixes older takes stored at clipGain=1 that were already twice as loud as the film.
 */
export function capClipGain(clipGain: number, takeRms: number, origRms: number, takePeak: number): number {
  const matched = matchClipGain(takeRms, origRms, takePeak);
  const stored = Number.isFinite(clipGain) && clipGain > 0 ? clipGain : 1;
  return Number(Math.min(stored, matched).toFixed(3));
}
