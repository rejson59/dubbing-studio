/**
 * Splits film sound into the dialogue and the rest (effects, music), so a dub can replace only the voice.
 * The network is HTDemucs trained for films by MVSEP (MIT, github.com/ZFTurbo/MVSEP-CDX23-Cinematic-Sound-Demixing).
 * `public/voice-remover.bin` holds it without the Fourier transforms, which are done here.
 */
export const REMOVER_RATE = 44100;
/** The network takes exactly this many samples at a time (8.68 s). */
export const SEGMENT = 382788;
const FFT = 4096;
const HOP = 1024;
const BINS = FFT / 2;
export const FRAMES = Math.ceil(SEGMENT / HOP);
const PAD = (HOP / 2) * 3;
/** Neighbouring segments share this much and fade into each other. */
const OVERLAP = 48000;

export type Stereo = [Float32Array, Float32Array];

const WINDOW = Float32Array.from({ length: FFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT));
const COS = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / FFT));
const SIN = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / FFT));

/** In-place Fourier transform of `FFT` complex numbers, without scaling. Swap the arguments for the inverse. */
function transform(re: Float64Array, im: Float64Array): void {
  for (let i = 1, j = 0; i < FFT; i += 1) {
    let bit = FFT >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= FFT; size *= 2) {
    const half = size / 2;
    const step = FFT / size;
    for (let from = 0; from < FFT; from += size) {
      for (let k = 0; k < half; k += 1) {
        const c = COS[k * step];
        const s = -SIN[k * step];
        const a = from + k;
        const b = a + half;
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/** Mirrors the sound at both ends, as the network saw it in training. */
function mirrored(channel: Float32Array, i: number): number {
  const last = channel.length - 1;
  return channel[i < 0 ? -i : i > last ? 2 * last - i : i];
}

/** Spectrum laid out as [left re, left im, right re, right im][bin][frame]. */
export function spectrum([left, right]: Stereo): Float32Array {
  const out = new Float32Array(4 * BINS * FRAMES);
  const plane = BINS * FRAMES;
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  const scale = 1 / Math.sqrt(FFT);
  for (let f = 0; f < FRAMES; f += 1) {
    const from = f * HOP - PAD;
    // Two real channels fit in one complex transform.
    for (let i = 0; i < FFT; i += 1) {
      re[i] = mirrored(left, from + i) * WINDOW[i] * scale;
      im[i] = mirrored(right, from + i) * WINDOW[i] * scale;
    }
    transform(re, im);
    for (let k = 0; k < BINS; k += 1) {
      const n = (FFT - k) % FFT;
      const at = k * FRAMES + f;
      out[at] = (re[k] + re[n]) / 2;
      out[plane + at] = (im[k] - im[n]) / 2;
      out[2 * plane + at] = (im[k] + im[n]) / 2;
      out[3 * plane + at] = (re[n] - re[k]) / 2;
    }
  }
  return out;
}

/** The way back from `spectrum`. */
export function fromSpectrum(z: Float32Array): Stereo {
  const out: Stereo = [new Float32Array(SEGMENT), new Float32Array(SEGMENT)];
  const plane = BINS * FRAMES;
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  // Squared windows, four at a time, add up to 1.5.
  const scale = Math.sqrt(FFT) / FFT / 1.5;
  for (let f = 0; f < FRAMES; f += 1) {
    re[BINS] = 0;
    im[BINS] = 0;
    for (let k = 0; k < BINS; k += 1) {
      const at = k * FRAMES + f;
      const [lr, li, rr, ri] = [z[at], k ? z[plane + at] : 0, z[2 * plane + at], k ? z[3 * plane + at] : 0];
      re[k] = lr - ri;
      im[k] = li + rr;
      if (k > 0) {
        re[FFT - k] = lr + ri;
        im[FFT - k] = rr - li;
      }
    }
    transform(im, re);
    const from = f * HOP - PAD;
    for (let i = Math.max(0, -from); i < FFT && from + i < SEGMENT; i += 1) {
      out[0][from + i] += re[i] * WINDOW[i] * scale;
      out[1][from + i] += im[i] * WINDOW[i] * scale;
    }
  }
  return out;
}

/** First sample of every segment needed for the whole sound. */
export function segmentStarts(length: number): number[] {
  const starts = [0];
  while (starts[starts.length - 1] + SEGMENT < length) {
    starts.push(Math.min(starts[starts.length - 1] + SEGMENT - OVERLAP, length - SEGMENT));
  }
  return starts;
}

/** `findVoice` gets one segment and returns the dialogue in it. The result is the sound without the dialogue. */
export async function removeVoice(
  sound: Stereo,
  findVoice: (segment: Stereo) => Promise<Stereo>,
  onProgress?: (done: number, total: number) => void
): Promise<Stereo> {
  const length = sound[0].length;
  const voice: Stereo = [new Float32Array(length), new Float32Array(length)];
  const starts = segmentStarts(length);
  for (let s = 0; s < starts.length; s += 1) {
    const from = starts[s];
    const segment = sound.map((ch) => {
      const part = new Float32Array(SEGMENT);
      part.set(ch.subarray(from, from + SEGMENT));
      return part;
    }) as Stereo;
    // Total silence has no voice, and its level cannot be measured by the network.
    const found = segment.some((ch) => ch.some((v) => Math.abs(v) > 1e-4)) ? await findVoice(segment) : null;
    const shared = s > 0 ? starts[s - 1] + SEGMENT - from : 0;
    const end = Math.min(SEGMENT, length - from);
    for (let c = 0; c < 2; c += 1) {
      for (let i = 0; i < end; i += 1) {
        const w = i < shared ? i / shared : 1;
        voice[c][from + i] = voice[c][from + i] * (1 - w) + (found ? found[c][i] * w : 0);
      }
    }
    onProgress?.(s + 1, starts.length);
  }
  return sound.map((ch, c) => ch.map((v, i) => v - voice[c][i])) as Stereo;
}

export interface RemoverModel {
  graph: Uint8Array;
  weights: Uint8Array;
}

/** File: two sizes, shapes of the weights (JSON), the network (ONNX), weights as 8-bit numbers with a scale for each row. */
export function parseRemoverModel(buffer: ArrayBuffer): RemoverModel {
  const [indexSize, graphSize] = new Uint32Array(buffer, 0, 2);
  const shapes = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, indexSize))) as Array<[number, number]>;
  const graph = new Uint8Array(buffer, 8 + indexSize, graphSize);
  let at = 8 + indexSize + Math.ceil(graphSize / 4) * 4;
  const weights = new Float32Array(shapes.reduce((sum, [rows, width]) => sum + rows * width, 0));
  let to = 0;
  for (const [rows, width] of shapes) {
    const scales = new Float32Array(buffer, at, rows);
    const packed = new Int8Array(buffer, at + rows * 4, rows * width);
    for (let i = 0; i < packed.length; i += 1) weights[to + i] = packed[i] * scales[(i / width) | 0];
    to += packed.length;
    at += Math.ceil((rows * 4 + packed.length) / 4) * 4;
  }
  if (at !== buffer.byteLength) throw new Error('Uszkodzony plik modelu do usuwania głosu.');
  return { graph, weights: new Uint8Array(weights.buffer) };
}
