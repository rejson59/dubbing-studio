/**
 * Pomiar i normalizacja głośności ITU-R BS.1770 (LUFS).
 * Inspirowane modułem loudness.ts z ODLOTek Studio.
 */

/** YouTube / streaming sweet spot: not too quiet, not shouting. */
export const YOUTUBE_LUFS = -14;
export const LUFS_TARGET = YOUTUBE_LUFS;
export const LUFS_TOLERANCE = 0.3;
export const LUFS_GAIN_MIN = 0.25;
export const LUFS_GAIN_MAX = 6;
/** −1 dBTP. YouTube will not smash a mix that already sits under this. */
export const LUFS_CEILING = 0.89125;

/**
 * Overall loudness of the finished dub.
 * An explicit `null` override is “raw mix” (export). Missing project target → YouTube −14.
 */
export function resolveMasterLufs(
  projectTarget: number | null | undefined,
  override?: number | null
): number | null {
  if (override === null) return null;
  if (typeof override === 'number' && Number.isFinite(override)) return override;
  if (typeof projectTarget === 'number' && Number.isFinite(projectTarget)) return projectTarget;
  return YOUTUBE_LUFS;
}

export type MonoSignal = Float32Array | Float64Array | number[];

function biquad(input: Float32Array, b: [number, number, number], a: [number, number]): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i += 1) {
    const x0 = input[i];
    const y0 = b[0] * x0 + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

function highPassCoefficients(sampleRate: number, freq: number) {
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  return {
    b: [((1 + cos) / 2) / a0, -(1 + cos) / a0, ((1 + cos) / 2) / a0] as [number, number, number],
    a: [(-2 * cos) / a0, (1 - alpha) / a0] as [number, number],
  };
}

function highShelfCoefficients(sampleRate: number, freq: number, gainDb: number) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = (sin / 2) * Math.SQRT2;
  const beta = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cos + beta;
  return {
    b: [
      (A * (A + 1 + (A - 1) * cos + beta)) / a0,
      (-2 * A * (A - 1 + (A + 1) * cos)) / a0,
      (A * (A + 1 + (A - 1) * cos - beta)) / a0,
    ] as [number, number, number],
    a: [
      (2 * (A - 1 - (A + 1) * cos)) / a0,
      (A + 1 - (A - 1) * cos - beta) / a0,
    ] as [number, number],
  };
}

export function kWeight(signal: MonoSignal, sampleRate = 48000): Float32Array {
  const src = signal instanceof Float32Array ? signal : Float32Array.from(signal);
  const hp = highPassCoefficients(sampleRate, 38);
  const shelf = highShelfCoefficients(sampleRate, 1500, 4);
  return biquad(biquad(src, hp.b, hp.a), shelf.b, shelf.a);
}

export function blockLufs(energy: number, samples: number): number {
  if (energy <= 0 || samples <= 0) return Number.NEGATIVE_INFINITY;
  return -0.691 + 10 * Math.log10(energy / samples);
}

export function measureIntegratedLufs(signal: MonoSignal, sampleRate = 48000): number {
  if (!signal || signal.length === 0 || sampleRate <= 0) return Number.NEGATIVE_INFINITY;
  const weighted = kWeight(signal, sampleRate);
  const blockSize = Math.max(1, Math.round(0.4 * sampleRate));
  const hop = Math.max(1, Math.round(0.1 * sampleRate));
  const blocks: Array<{ energy: number; lufs: number }> = [];
  for (let start = 0; start + blockSize <= weighted.length; start += hop) {
    let sum = 0;
    for (let i = start; i < start + blockSize; i += 1) sum += weighted[i] * weighted[i];
    blocks.push({ energy: sum, lufs: blockLufs(sum, blockSize) });
  }
  if (blocks.length === 0) {
    let sum = 0;
    for (let i = 0; i < weighted.length; i += 1) sum += weighted[i] * weighted[i];
    return blockLufs(sum, weighted.length);
  }
  const absolute = blocks.filter((b) => b.lufs > -70);
  if (absolute.length === 0) return Number.NEGATIVE_INFINITY;
  const absoluteMean = absolute.reduce((sum, b) => sum + b.energy, 0) / absolute.length;
  const relativeGate = blockLufs(absoluteMean, blockSize) - 10;
  const gated = absolute.filter((b) => b.lufs > relativeGate);
  const pool = gated.length > 0 ? gated : absolute;
  const meanEnergy = pool.reduce((sum, b) => sum + b.energy, 0) / pool.length;
  return blockLufs(meanEnergy, blockSize);
}

export function gainDbForTarget(currentLufs: number, targetLufs = LUFS_TARGET): number {
  if (!Number.isFinite(currentLufs)) return 0;
  return targetLufs - currentLufs;
}

export function gainForTarget(currentLufs: number, targetLufs = LUFS_TARGET, min = LUFS_GAIN_MIN, max = LUFS_GAIN_MAX): number {
  const db = gainDbForTarget(currentLufs, targetLufs);
  if (db === 0) return 1;
  return Math.min(max, Math.max(min, Math.pow(10, db / 20)));
}

export function measurePeakDb(channels: Float32Array[]): number {
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i += 1) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak <= 1e-6) return Number.NEGATIVE_INFINITY;
  return 20 * Math.log10(peak);
}

export interface LoudnessResult {
  before: number;
  after: number;
  peakDb: number;
  gain: number;
  changed: boolean;
}

function centerDc(channels: Float32Array[]) {
  for (const ch of channels) {
    let sum = 0;
    for (let i = 0; i < ch.length; i += 1) sum += ch[i];
    const mean = sum / ch.length;
    if (Math.abs(mean) < 1e-6) continue;
    for (let i = 0; i < ch.length; i += 1) ch[i] -= mean;
  }
}

function mixMono(channels: Float32Array[], length: number): Float32Array {
  const mono = new Float32Array(length);
  const n = channels.length;
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (const ch of channels) sum += ch[i] ?? 0;
    mono[i] = sum / n;
  }
  return mono;
}

/** Same gain on L and R so the image stays in the centre. */
function applyLinkedGain(channels: Float32Array[], gain: number) {
  const knee = 0.72;
  const range = Math.max(0.04, LUFS_CEILING - knee);
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i += 1) {
      const x = ch[i] * gain;
      const ax = Math.abs(x);
      if (ax <= knee) ch[i] = x;
      else {
        const limited = knee + range * Math.tanh((ax - knee) / range);
        ch[i] = x < 0 ? -limited : limited;
      }
    }
  }
}

export function normalizeLoudnessInPlace(
  channels: Float32Array[],
  sampleRate: number,
  targetLufs = LUFS_TARGET,
  tolerance = LUFS_TOLERANCE
): LoudnessResult {
  const usable = channels.filter((ch) => ch && ch.length > 0);
  if (usable.length === 0) {
    return { before: Number.NEGATIVE_INFINITY, after: Number.NEGATIVE_INFINITY, peakDb: Number.NEGATIVE_INFINITY, gain: 1, changed: false };
  }
  const length = usable[0].length;
  centerDc(usable);
  const before = measureIntegratedLufs(mixMono(usable, length), sampleRate);
  if (!Number.isFinite(before)) {
    return { before, after: before, peakDb: measurePeakDb(usable), gain: 1, changed: false };
  }
  const dbDiff = gainDbForTarget(before, targetLufs);
  if (Math.abs(dbDiff) <= tolerance) {
    return { before, after: before, peakDb: measurePeakDb(usable), gain: 1, changed: false };
  }
  let gain = gainForTarget(before, targetLufs);
  if (gain === 1) {
    return { before, after: before, peakDb: measurePeakDb(usable), gain: 1, changed: false };
  }
  applyLinkedGain(usable, gain);
  let after = measureIntegratedLufs(mixMono(usable, length), sampleRate);
  if (Number.isFinite(after) && Math.abs(after - targetLufs) > 0.4) {
    const extra = gainForTarget(after, targetLufs);
    if (Math.abs(extra - 1) > 0.02) {
      applyLinkedGain(usable, extra);
      gain *= extra;
      after = measureIntegratedLufs(mixMono(usable, length), sampleRate);
    }
  }
  return {
    before,
    after,
    peakDb: measurePeakDb(usable),
    gain,
    changed: true,
  };
}

export function formatLufs(value: number): string {
  if (!Number.isFinite(value)) return 'cisza';
  return `${value.toFixed(1).replace('.', ',')} LUFS`;
}

export function formatDb(value: number): string {
  if (!Number.isFinite(value)) return '−∞ dB';
  return `${value >= 0 ? '+' : ''}${value.toFixed(1).replace('.', ',')} dB`;
}
