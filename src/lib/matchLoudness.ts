/** Match a take to the original line: turn it up when it is quiet, down when it is shouting. */

export const MATCH_GAIN_MAX = 4;
export const MATCH_GAIN_MIN = 0.2;
/** −17 dBFS. A close mic that peaks at −11 dB is about twice as loud as a film line. */
export const DIALOGUE_PEAK = 0.141;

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

/**
 * Gain that makes the take as loud as the original voice.
 * Quiet takes are turned up (without clipping the peak). Loud close-mic takes are turned down.
 * When the original cannot be read, a close mic is still limited to film-dialogue peak.
 */
export function matchClipGain(takeRms: number, origRms: number, takePeak: number): number {
  if (!(takeRms > 1e-5)) return 1;
  let gain = 1;
  if (origRms > 1e-5) {
    if (takeRms < origRms * 0.89 || takeRms > origRms * 1.12) gain = origRms / takeRms;
  } else if (takePeak > DIALOGUE_PEAK) {
    gain = DIALOGUE_PEAK / takePeak;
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
