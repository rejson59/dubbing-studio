/**
 * Speaker embedding: 256 numbers describing how a voice sounds, independent of the words.
 * JavaScript port of the Resemblyzer voice encoder (Apache-2.0, github.com/resemble-ai/Resemblyzer);
 * `public/voice-model.bin` holds its weights as 16-bit floats.
 */
export const VOICE_RATE = 16000;
const FFT = 400;
const HOP = 160;
const MELS = 40;
const HIDDEN = 256;
/** The model listens to 1.6 s at a time. */
export const WINDOW_FRAMES = 160;
const WINDOW_SAMPLES = WINDOW_FRAMES * HOP;

interface Layer {
  size: number;
  /** Weights for [input, hidden], one row per gate unit. */
  weights: Float32Array;
  bias: Float32Array;
}

export interface VoiceModel {
  layers: Layer[];
  outWeights: Float32Array;
  outBias: Float32Array;
}

export interface VoiceWindow {
  startSec: number;
  endSec: number;
  embedding: Float32Array;
}

function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exponent = (h >> 10) & 31;
  const fraction = h & 1023;
  return sign * (exponent === 0 ? fraction * 2 ** -24 : (1 + fraction / 1024) * 2 ** (exponent - 15));
}

export function parseVoiceModel(buffer: ArrayBuffer): VoiceModel {
  const values = Float32Array.from(new Uint16Array(buffer), fromHalf);
  let at = 0;
  const take = (n: number) => values.subarray(at, (at += n));
  const layers = [MELS, HIDDEN, HIDDEN].map((size): Layer => {
    const rows = 4 * HIDDEN;
    const input = take(rows * size);
    const hidden = take(rows * HIDDEN);
    const biasInput = take(rows);
    const biasHidden = take(rows);
    const width = size + HIDDEN;
    const weights = new Float32Array(rows * width);
    for (let r = 0; r < rows; r++) {
      weights.set(input.subarray(r * size, (r + 1) * size), r * width);
      weights.set(hidden.subarray(r * HIDDEN, (r + 1) * HIDDEN), r * width + size);
    }
    return { size, weights, bias: biasInput.map((b, i) => b + biasHidden[i]) };
  });
  const model = { layers, outWeights: take(HIDDEN * HIDDEN), outBias: take(HIDDEN) };
  if (at !== values.length) throw new Error('Uszkodzony plik modelu głosu.');
  return model;
}

function melScale(hz: number): number {
  return hz < 1000 ? (3 * hz) / 200 : 15 + (Math.log(hz / 1000) * 27) / Math.log(6.4);
}

function melToHz(mel: number): number {
  return mel < 15 ? (200 * mel) / 3 : 1000 * Math.exp((Math.log(6.4) / 27) * (mel - 15));
}

let tables: { cos: Float32Array; sin: Float32Array; window: Float32Array; bands: Array<Array<[number, number]>> } | null = null;

function getTables() {
  if (tables) return tables;
  const edges = Array.from({ length: MELS + 2 }, (_, i) => melToHz((melScale(VOICE_RATE / 2) * i) / (MELS + 1)));
  tables = {
    cos: Float32Array.from({ length: FFT }, (_, i) => Math.cos((2 * Math.PI * i) / FFT)),
    sin: Float32Array.from({ length: FFT }, (_, i) => Math.sin((2 * Math.PI * i) / FFT)),
    window: Float32Array.from({ length: FFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT)),
    bands: Array.from({ length: MELS }, (_, m) => {
      const [lo, mid, hi] = edges.slice(m, m + 3);
      const band: Array<[number, number]> = [];
      for (let k = 0; k <= FFT / 2; k++) {
        const hz = (k * VOICE_RATE) / FFT;
        const w = Math.min((hz - lo) / (mid - lo), (hi - hz) / (hi - mid));
        if (w > 0) band.push([k, (w * 2) / (hi - lo)]);
      }
      return band;
    }),
  };
  return tables;
}

/** Mel power spectrogram, one row of 40 bands per 10 ms. */
function melFrames(samples: Float32Array, frames: number): Float32Array {
  const { cos, sin, window, bands } = getTables();
  const out = new Float32Array(frames * MELS);
  const frame = new Float32Array(FFT);
  const power = new Float32Array(FFT / 2 + 1);
  for (let f = 0; f < frames; f++) {
    const start = f * HOP - FFT / 2;
    for (let i = 0; i < FFT; i++) frame[i] = (samples[start + i] ?? 0) * window[i];
    for (let k = 0; k <= FFT / 2; k++) {
      let re = 0;
      let im = 0;
      for (let i = 0, a = 0; i < FFT; i++) {
        re += frame[i] * cos[a];
        im += frame[i] * sin[a];
        a += k;
        if (a >= FFT) a -= FFT;
      }
      power[k] = re * re + im * im;
    }
    for (let m = 0; m < MELS; m++) {
      let sum = 0;
      for (const [k, w] of bands[m]) sum += power[k] * w;
      out[f * MELS + m] = sum;
    }
  }
  return out;
}

function runWindow(model: VoiceModel, mel: Float32Array): Float32Array {
  let input = mel;
  for (const { size, weights, bias } of model.layers) {
    const width = size + HIDDEN;
    const output = new Float32Array(WINDOW_FRAMES * HIDDEN);
    const x = new Float32Array(width);
    const cell = new Float32Array(HIDDEN);
    const gates = new Float32Array(4 * HIDDEN);
    for (let t = 0; t < WINDOW_FRAMES; t++) {
      x.set(input.subarray(t * size, (t + 1) * size));
      for (let r = 0, w = 0; r < gates.length; r++) {
        let a = bias[r];
        let b = 0;
        let c = 0;
        let d = 0;
        for (let i = 0; i < width; i += 4, w += 4) {
          a += weights[w] * x[i];
          b += weights[w + 1] * x[i + 1];
          c += weights[w + 2] * x[i + 2];
          d += weights[w + 3] * x[i + 3];
        }
        gates[r] = a + b + c + d;
      }
      for (let i = 0; i < HIDDEN; i++) {
        const inputGate = 1 / (1 + Math.exp(-gates[i]));
        const forgetGate = 1 / (1 + Math.exp(-gates[HIDDEN + i]));
        const outputGate = 1 / (1 + Math.exp(-gates[3 * HIDDEN + i]));
        cell[i] = forgetGate * cell[i] + inputGate * Math.tanh(gates[2 * HIDDEN + i]);
        x[size + i] = outputGate * Math.tanh(cell[i]);
      }
      output.set(x.subarray(size), t * HIDDEN);
    }
    input = output;
  }
  const last = input.subarray((WINDOW_FRAMES - 1) * HIDDEN);
  const out = new Float32Array(HIDDEN);
  for (let r = 0; r < HIDDEN; r++) {
    let sum = model.outBias[r];
    for (let i = 0; i < HIDDEN; i++) sum += model.outWeights[r * HIDDEN + i] * last[i];
    out[r] = Math.max(0, sum);
  }
  return normalize(out);
}

function normalize(v: Float32Array): Float32Array {
  let sum = 0;
  for (const x of v) sum += x * x;
  const length = Math.sqrt(sum) || 1;
  return v.map((x) => x / length);
}

export function averageEmbedding(list: ReadonlyArray<ArrayLike<number>>): Float32Array {
  const sum = new Float32Array(HIDDEN);
  for (const e of list) for (let i = 0; i < HIDDEN; i++) sum[i] += e[i];
  return normalize(sum);
}

/** 1 = the same direction, i.e. the same voice. */
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}

/** Raise quiet recordings to the level the model was trained on. */
function levelled(samples: Float32Array): Float32Array {
  let sum = 0;
  for (const s of samples) sum += s * s;
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  const target = 10 ** (-30 / 20);
  return rms > 0 && rms < target ? samples.map((s) => (s * target) / rms) : samples;
}

/** Joins the parts louder than the background, so pauses do not count as voice. */
export function dropSilence(samples: Float32Array): Float32Array {
  const size = 480;
  const count = Math.floor(samples.length / size);
  if (count < 10) return samples;
  const level = Array.from({ length: count }, (_, b) => {
    let sum = 0;
    for (let i = b * size; i < (b + 1) * size; i++) sum += samples[i] ** 2;
    return Math.sqrt(sum / size);
  });
  const sorted = [...level].sort((a, b) => a - b);
  const threshold = Math.min(sorted[Math.floor(count * 0.9)] * 0.12, Math.max(sorted[Math.floor(count * 0.1)] * 3, 0.002));
  // Keep short pauses around speech.
  const keep = level.map((_, b) => level.slice(Math.max(0, b - 3), b + 4).some((l) => l > threshold));
  const out = new Float32Array(keep.filter(Boolean).length * size);
  let at = 0;
  keep.forEach((k, b) => {
    if (!k) return;
    out.set(samples.subarray(b * size, (b + 1) * size), at);
    at += size;
  });
  return out.length >= size * 10 ? out : samples;
}

/** Embeds overlapping 1.6 s windows. Expects mono audio at 16 kHz. */
export function embedWindows(
  model: VoiceModel,
  samples: Float32Array,
  options: { stepSec?: number; skipQuiet?: boolean; onProgress?: (done: number, total: number) => void } = {}
): VoiceWindow[] {
  const audio = levelled(samples);
  const step = Math.round(((options.stepSec ?? 0.8) * VOICE_RATE) / HOP);
  const frames = Math.max(WINDOW_FRAMES, Math.ceil((audio.length + 1) / HOP));
  let starts: number[] = [];
  for (let s = 0; s + WINDOW_FRAMES <= frames; s += step) starts.push(s);
  if (options.skipQuiet) {
    const power = starts.map((s) => audio.subarray(s * HOP, s * HOP + WINDOW_SAMPLES).reduce((sum, x) => sum + x * x, 0));
    const loud = [...power].sort((a, b) => a - b)[Math.floor(power.length * 0.9)];
    starts = starts.filter((_, i) => power[i] > loud * 0.1);
  }
  const mel = melFrames(audio, frames);
  return starts.map((s, i) => {
    const embedding = runWindow(model, mel.subarray(s * MELS, (s + WINDOW_FRAMES) * MELS));
    options.onProgress?.(i + 1, starts.length);
    return { startSec: (s * HOP) / VOICE_RATE, endSec: (s * HOP + WINDOW_SAMPLES) / VOICE_RATE, embedding };
  });
}

export function embedVoice(model: VoiceModel, samples: Float32Array): Float32Array {
  return averageEmbedding(embedWindows(model, dropSilence(samples)).map((w) => w.embedding));
}

/** Two 1.6 s windows this similar most likely hold the same person. */
const SAME_VOICE = 0.7;
/** One window compared with the average of many varies less, so the bar is higher. */
const SAME_AS_AVERAGE = 0.78;

export interface LeadVoice {
  embedding: Float32Array;
  /** Parts of the recording with that voice, most typical first. */
  windows: VoiceWindow[];
  /** Which part of all windows it takes, 0..1. */
  share: number;
}

/** Leaves out the parts where one of the given people speaks. */
export function withoutVoices(windows: readonly VoiceWindow[], others: ReadonlyArray<ArrayLike<number>>): VoiceWindow[] {
  return windows.filter((w) => others.every((o) => cosine(w.embedding, o) < SAME_VOICE));
}

/** Finds the voice heard the most, ignoring other people and music. */
export function findLeadVoice(windows: readonly VoiceWindow[]): LeadVoice | null {
  let members: VoiceWindow[] = [];
  for (const w of windows) {
    const near = windows.filter((o) => cosine(w.embedding, o.embedding) > SAME_VOICE);
    if (near.length > members.length) members = near;
  }
  if (members.length < 3) return null;
  let embedding = averageEmbedding(members.map((w) => w.embedding));
  for (let i = 0; i < 3; i++) {
    const near = windows.filter((w) => cosine(w.embedding, embedding) > SAME_AS_AVERAGE);
    if (near.length < 3) break;
    members = near;
    embedding = averageEmbedding(members.map((w) => w.embedding));
  }
  members.sort((a, b) => cosine(b.embedding, embedding) - cosine(a.embedding, embedding));
  return { embedding, windows: members, share: members.length / windows.length };
}
