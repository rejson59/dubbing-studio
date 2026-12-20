/**
 * Ducking podkładu muzycznego i oryginalnego audio pod mowę (inspirowane ODLOTek Studio).
 */

export interface SpeechInterval {
  start: number;
  end: number;
}

export interface DuckOptions {
  amountDb?: number;
  attackSec?: number;
  releaseSec?: number;
  minGapSec?: number;
  stepSec?: number;
}

export const DUCK_DEFAULTS: Required<DuckOptions> = {
  amountDb: 18,
  attackSec: 0.12,
  releaseSec: 0.4,
  minGapSec: 0.25,
  stepSec: 0.02,
};

export interface DuckCurve {
  times: number[];
  gains: number[];
  amountDb: number;
  totalSec: number;
  duckedSec: number;
  speechSec: number;
}

export const dbToGain = (db: number): number => 10 ** (db / 20);
export const gainToDb = (gain: number): number => (gain <= 0 ? -Infinity : 20 * Math.log10(gain));

export function normalizeIntervals(intervals: SpeechInterval[], minGapSec = DUCK_DEFAULTS.minGapSec): SpeechInterval[] {
  const clean = intervals
    .filter((item) => item && Number.isFinite(item.start) && Number.isFinite(item.end))
    .map((item) => ({ start: Math.max(0, Math.min(item.start, item.end)), end: Math.max(item.start, item.end) }))
    .filter((item) => item.end - item.start > 0.01)
    .sort((a, b) => a.start - b.start);

  const merged: SpeechInterval[] = [];
  for (const item of clean) {
    const prev = merged[merged.length - 1];
    if (prev && item.start - prev.end <= minGapSec) {
      prev.end = Math.max(prev.end, item.end);
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

export function buildDuckCurve(totalSec: number, intervals: SpeechInterval[], options: DuckOptions = {}): DuckCurve {
  const { amountDb, attackSec, releaseSec, stepSec } = { ...DUCK_DEFAULTS, ...options };
  const total = Math.max(0, Number(totalSec) || 0);
  const speech = normalizeIntervals(intervals, options.minGapSec ?? DUCK_DEFAULTS.minGapSec);
  const duckGain = dbToGain(-Math.abs(amountDb));
  const times: number[] = [];
  const gains: number[] = [];

  if (total <= 0 || speech.length === 0) {
    const steps = total > 0 ? Math.min(600, Math.ceil(total / stepSec) + 1) : 2;
    for (let i = 0; i < steps; i += 1) {
      times.push((total * i) / Math.max(1, steps - 1));
      gains.push(1);
    }
    return { times, gains, amountDb, totalSec: total, duckedSec: 0, speechSec: 0 };
  }

  const attack = Math.max(0.005, attackSec);
  const release = Math.max(0.005, releaseSec);
  const effStep = Math.max(stepSec, total / 8000);
  const steps = Math.max(2, Math.ceil(total / effStep) + 1);

  for (let i = 0; i < steps; i += 1) {
    const t = Math.min(total, i * effStep);
    let gain = 1;
    for (const span of speech) {
      if (t >= span.start && t <= span.end) {
        const progress = Math.min(1, (t - span.start) / attack);
        gain = Math.min(gain, 1 + (duckGain - 1) * progress);
      } else if (t > span.end && t < span.end + release) {
        const progress = (t - span.end) / release;
        gain = Math.min(gain, duckGain + (1 - duckGain) * progress);
      } else if (t < span.start && t > span.start - attack) {
        const progress = 1 - (span.start - t) / attack;
        gain = Math.min(gain, 1 + (duckGain - 1) * progress);
      }
    }
    times.push(t);
    gains.push(gain);
  }

  const speechSec = Math.round(speech.reduce((sum, item) => sum + (item.end - item.start), 0) * 100) / 100;
  return { times, gains, amountDb, totalSec: total, duckedSec: Math.min(total, speechSec), speechSec };
}

export function mixMusicIntoChannels(
  target: Float32Array[],
  sampleRate: number,
  music: Float32Array[],
  musicSampleRate: number,
  speech: SpeechInterval[],
  volume = 0.35,
  ducking = true,
  options: DuckOptions = {},
  loop = true,
  offsetSec = 0
): void {
  if (target.length === 0 || music.length === 0 || musicSampleRate <= 0 || volume <= 0.0001) return;
  const frames = target[0].length;
  const musicFrames = music[0].length;
  if (musicFrames === 0) return;

  const rate = musicSampleRate / sampleRate;
  const gain = Math.max(0, Math.min(2, volume));
  const effStep = Math.max(0.01, (frames / sampleRate) / 8000);
  const curve = ducking ? buildDuckCurve(frames / sampleRate, speech, { ...options, stepSec: effStep }) : null;
  const stepSamples = curve ? Math.max(1, Math.round(effStep * sampleRate)) : 1;
  const offsetFrames = Math.max(0, Math.floor(offsetSec * sampleRate));

  for (let i = offsetFrames; i < frames; i += 1) {
    const rawPos = Math.floor((i - offsetFrames) * rate);
    if (!loop && rawPos >= musicFrames) break;
    const src = rawPos % musicFrames;
    let scale = gain;
    if (curve) {
      const idx = Math.min(curve.gains.length - 1, Math.floor(i / stepSamples));
      scale *= curve.gains[idx] ?? 1;
    }
    for (let c = 0; c < target.length; c += 1) {
      const source = music[c % music.length];
      target[c][i] += (source[src] ?? 0) * scale;
    }
  }
}

export const DUCK_PRESETS = [
  { id: 'subtle', label: 'Subtelny (−10 dB)', amountDb: 10, attackSec: 0.2, releaseSec: 0.55 },
  { id: 'standard', label: 'Standard (−18 dB)', amountDb: 18, attackSec: 0.12, releaseSec: 0.4 },
  { id: 'heavy', label: 'Mocny (−26 dB)', amountDb: 26, attackSec: 0.06, releaseSec: 0.3 },
] as const;
