/** Brings a quiet take up to the original line, without making it louder than the film or clipping. */

export const MATCH_GAIN_MAX = 4;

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
 * Gain for the take. Only turns it up when it is quieter than the original.
 * Never above `MATCH_GAIN_MAX`, and never so high that the peak would clip.
 */
export function matchClipGain(takeRms: number, origRms: number, takePeak: number): number {
  if (!(takeRms > 1e-5) || !(origRms > 1e-5)) return 1;
  if (takeRms >= origRms * 0.89) return 1;
  const want = origRms / takeRms;
  const byPeak = takePeak > 1e-5 ? 0.95 / takePeak : want;
  const gain = Math.min(MATCH_GAIN_MAX, want, byPeak);
  return gain > 1.02 ? Number(gain.toFixed(3)) : 1;
}
