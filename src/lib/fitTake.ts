/** Cuts silence around a recorded line, then time-stretches speech to the slot without changing pitch (WSOLA). */

/** Natural ADR window: enough to fit the picture, not so much that the voice turns rubbery. */
export const SLOWEST = 0.8;
export const FASTEST = 1.25;

const HOP_SEC = 0.0025;

/**
 * First and last moment of speech, exact to a few milliseconds. `null` when nothing was said.
 * A mouse click is much shorter than a word, so it does not count.
 */
export function speechEdges(samples: Float32Array, rate: number, fromSec = 0): { start: number; end: number } | null {
  const hop = Math.max(1, Math.round(rate * HOP_SEC));
  const first = Math.max(0, Math.floor(fromSec * rate));
  const frames = Math.floor((samples.length - first) / hop);
  if (frames < 30) return null;
  // Rumble and a constant offset of a microphone would hide the silence.
  const keep = Math.exp((-2 * Math.PI * 90) / rate);
  const level = new Float32Array(frames);
  let low = samples[first];
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    for (let i = first + f * hop, end = i + hop; i < end; i += 1) {
      low = low * keep + samples[i] * (1 - keep);
      sum += (samples[i] - low) ** 2;
    }
    level[f] = Math.sqrt(sum / hop);
  }
  const sorted = Float32Array.from(level).sort();
  const loud = sorted[Math.floor(frames * 0.98)];
  if (loud < 0.004) return null;
  const threshold = Math.min(loud * 0.15, Math.max(0.0012, loud * 0.025, sorted[Math.floor(frames * 0.1)] * 3));

  const gap = 0.13 / HOP_SEC;
  const shortest = 0.07 / HOP_SEC;
  let start = -1;
  let end = -1;
  let runStart = -1;
  let runEnd = -1;
  let busy = 0;
  const closeRun = () => {
    if (runStart < 0 || runEnd - runStart < shortest || busy < shortest / 2) return;
    if (start < 0) start = runStart;
    end = runEnd;
  };
  for (let f = 0; f < frames; f += 1) {
    if (level[f] < threshold) continue;
    if (runStart < 0 || f - runEnd > gap) {
      closeRun();
      runStart = f;
      busy = 0;
    }
    runEnd = f + 1;
    busy += 1;
  }
  closeRun();
  if (start < 0) return null;
  // A few milliseconds stay, so the short fade does not eat the first sound.
  return {
    start: Math.max(0, first + start * hop - 0.005 * rate) / rate,
    end: Math.min(samples.length, first + end * hop + 0.01 * rate) / rate,
  };
}

/** How many times faster the voice has to go. Above 1 it speeds up, below 1 it slows down. */
export function fitRate(spokenSec: number, lineSec: number): number {
  if (!(spokenSec > 0.05) || !(lineSec > 0.05)) return 1;
  // A few tens of milliseconds is already "on the lips" — don't process the voice.
  if (Math.abs(spokenSec - lineSec) < 0.08) return 1;
  const rate = Math.min(FASTEST, Math.max(SLOWEST, spokenSec / lineSec));
  return Math.abs(rate - 1) < 0.01 ? 1 : rate;
}

/** Changes the length of a voice and keeps its pitch (WSOLA: overlaps pieces where their waves match). */
export function stretchVoice(samples: Float32Array, sampleRate: number, rate: number): Float32Array {
  const length = Math.round(samples.length / rate);
  // ~40 ms grains keep formants of a dubbed voice; shorter windows made it sound like someone else.
  const half = Math.round(sampleRate * 0.02);
  const reach = Math.round(sampleRate * 0.01);
  if (rate === 1 || samples.length < half * 4 + reach) return samples.slice();
  const out = new Float32Array(length);
  const at = (i: number) => (i >= 0 && i < samples.length ? samples[i] : 0);
  const step = Math.max(1, Math.round(sampleRate / 12000));

  out.set(samples.subarray(0, Math.min(half, length)));
  /** Where the current piece would naturally go on. */
  let next = half;
  for (let to = half; to < length; to += half) {
    const ideal = Math.round(to * rate);
    let best = 0;
    let bestScore = -Infinity;
    const score = (shift: number, every: number) => {
      let cross = 0;
      let power = 1e-9;
      for (let i = 0; i < half; i += every) {
        const v = at(ideal + shift + i);
        cross += v * at(next + i);
        power += v * v;
      }
      const s = cross / Math.sqrt(power);
      if (s > bestScore) {
        bestScore = s;
        best = shift;
      }
    };
    for (let shift = -reach; shift <= reach; shift += step) score(shift, step);
    const rough = best;
    bestScore = -Infinity;
    for (let shift = rough - step; shift <= rough + step; shift += 1) score(shift, 1);

    const from = ideal + best;
    for (let i = 0; i < half && to + i < length; i += 1) {
      const w = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / half);
      out[to + i] = at(next + i) * (1 - w) + at(from + i) * w;
    }
    next = from + half;
  }
  return out;
}

export interface FittedTake {
  /** The whole recording; only the spoken part has a new tempo, so the cut can still be moved. */
  samples: Float32Array;
  trimStart: number;
  trimEnd: number;
  rate: number;
}

export function fitTake(samples: Float32Array, sampleRate: number, lineSec: number, fromSec = 0): FittedTake | null {
  const edges = speechEdges(samples, sampleRate, fromSec);
  if (!edges) return null;
  const from = Math.round(edges.start * sampleRate);
  const to = Math.round(edges.end * sampleRate);
  const spoken = samples.subarray(from, to);
  const spokenSec = spoken.length / sampleRate;
  const rate = fitRate(spokenSec, lineSec);
  const trimStart = from / sampleRate;
  if (rate === 1) {
    return { samples, trimStart, trimEnd: to / sampleRate, rate: 1 };
  }
  const stretched = stretchVoice(spoken, sampleRate, rate);
  const out = new Float32Array(from + stretched.length + (samples.length - to));
  out.set(samples.subarray(0, from), 0);
  out.set(stretched, from);
  out.set(samples.subarray(to), from + stretched.length);
  return {
    samples: out,
    trimStart,
    trimEnd: (from + stretched.length) / sampleRate,
    rate,
  };
}
