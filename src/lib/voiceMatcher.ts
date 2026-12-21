import type { VoiceFeatures, VoiceMatchScore, VoicePresetId } from '../types/dubbing';
import type { HazbinCharacterTemplate } from './hazbinRoster';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function computeBarsFromMono(mono: Float32Array, bars = 64): number[] {
  if (mono.length === 0 || bars <= 0) return Array(Math.max(0, bars)).fill(0);
  const blockSize = Math.max(1, Math.floor(mono.length / bars));
  const out: number[] = [];
  let maxVal = 0;
  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    const end = i === bars - 1 ? mono.length : Math.min(mono.length, start + blockSize);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const a = Math.abs(mono[j]);
      if (a > peak) peak = a;
    }
    if (peak > maxVal) maxVal = peak;
    out.push(peak);
  }
  const scale = maxVal > 1e-5 ? maxVal : 1;
  return out.map((v) => Number((v / scale).toFixed(3)));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = clamp(p * (sorted.length - 1), 0, sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel: number): number {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

/** In-place radix-2 Cooley-Tukey FFT (length must be power of 2). */
function fftRadix2(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wStepR = Math.cos(ang);
    const wStepI = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let j = 0; j < half; j++) {
        const uR = real[i + j];
        const uI = imag[i + j];
        const vR = real[i + j + half] * wr - imag[i + j + half] * wi;
        const vI = real[i + j + half] * wi + imag[i + j + half] * wr;
        real[i + j] = uR + vR;
        imag[i + j] = uI + vI;
        real[i + j + half] = uR - vR;
        imag[i + j + half] = uI - vI;
        const nextWr = wr * wStepR - wi * wStepI;
        wi = wr * wStepI + wi * wStepR;
        wr = nextWr;
      }
    }
  }
}

/** Autocorrelation F0 estimate (65..520 Hz) with subharmonic-peak guard. */
function estimateFramePitchHz(frame: Float32Array, sampleRate: number): number | null {
  const n = frame.length;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += frame[i] * frame[i];
  if (energy < 1e-6) return null;

  const minLag = Math.max(8, Math.floor(sampleRate / 520));
  const maxLag = Math.min(n - 2, Math.floor(sampleRate / 65));
  if (maxLag <= minLag + 2) return null;

  const corrs = new Float32Array(maxLag + 1);
  let bestCorr = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      sum += frame[i] * frame[i + lag];
    }
    const norm = sum / energy;
    corrs[lag] = norm;
    if (norm > bestCorr) bestCorr = norm;
  }

  if (bestCorr < 0.34) return null;

  // Choose the first local peak ≥ 0.9 * bestCorr to prevent subharmonic octave drops
  const threshold = bestCorr * 0.9;
  let chosenLag = -1;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (corrs[lag] >= threshold && corrs[lag] >= corrs[lag - 1] && corrs[lag] >= corrs[lag + 1]) {
      chosenLag = lag;
      break;
    }
  }
  if (chosenLag < 0) return null;

  // Parabolic interpolation for fractional lag accuracy
  const c0 = corrs[chosenLag - 1];
  const c1 = corrs[chosenLag];
  const c2 = corrs[chosenLag + 1];
  const denom = 2 * (2 * c1 - c0 - c2);
  const shift = Math.abs(denom) > 1e-6 ? clamp((c2 - c0) / denom, -0.5, 0.5) : 0;
  const f0 = sampleRate / (chosenLag + shift);
  return f0 >= 65 && f0 <= 520 ? f0 : null;
}

function buildMelFilterbank(fftSize: number, sampleRate: number, numBands: number): Array<Array<[number, number]>> {
  const bins = fftSize / 2 + 1;
  const minMel = hzToMel(80);
  const maxMel = hzToMel(Math.min(7600, sampleRate * 0.45));
  const melPoints: number[] = [];
  for (let i = 0; i < numBands + 2; i++) {
    melPoints.push(melToHz(minMel + ((maxMel - minMel) * i) / (numBands + 1)));
  }
  const binIdx = melPoints.map((hz) => Math.floor(((fftSize + 1) * hz) / sampleRate));
  const bank: Array<Array<[number, number]>> = [];
  for (let m = 1; m <= numBands; m++) {
    const start = Math.max(1, binIdx[m - 1]);
    const center = Math.max(start + 1, binIdx[m]);
    const end = Math.min(bins - 1, Math.max(center + 1, binIdx[m + 1]));
    const weights: Array<[number, number]> = [];
    for (let k = start; k < center; k++) {
      weights.push([k, (k - start) / Math.max(1, center - start)]);
    }
    for (let k = center; k <= end; k++) {
      weights.push([k, (end - k) / Math.max(1, end - center)]);
    }
    bank.push(weights);
  }
  return bank;
}

function dctII(logMel: number[], numCoeffs: number): number[] {
  const M = logMel.length;
  const out: number[] = [];
  for (let n = 1; n <= numCoeffs; n++) {
    let sum = 0;
    for (let m = 0; m < M; m++) {
      sum += logMel[m] * Math.cos((Math.PI * n * (m + 0.5)) / M);
    }
    out.push(sum * Math.sqrt(2 / M));
  }
  return out;
}

function downsampleMono(samples: Float32Array, srcRate: number, targetRate = 16000): { data: Float32Array; rate: number } {
  if (srcRate <= targetRate + 200) return { data: samples, rate: srcRate };
  const ratio = srcRate / targetRate;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j];
    out[i] = sum / (end - start);
  }
  return { data: out, rate: targetRate };
}

/**
 * Extract acoustic speaker-identity features (F0 statistics, normalized log-Mel & MFCC timbre,
 * spectral brightness, ZCR, dynamic range, and energy contour) from raw mono PCM samples.
 */
export function extractVoiceFeatures(rawSamples: Float32Array, sampleRate: number): VoiceFeatures {
  const totalDurationSec = rawSamples.length / Math.max(1, sampleRate);
  const { data, rate } = downsampleMono(rawSamples, sampleRate, 16000);

  const frameSize = 1024;
  const hopSize = 256;
  const melBands = 16;
  const numMelOut = 12;
  const melBank = buildMelFilterbank(frameSize, rate, melBands);

  const hann = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameSize - 1)));
  }

  // First pass: frame RMS for adaptive speech threshold
  const rmsList: number[] = [];
  for (let pos = 0; pos + frameSize <= data.length; pos += hopSize) {
    let s = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = data[pos + i];
      s += v * v;
    }
    rmsList.push(Math.sqrt(s / frameSize));
  }

  if (rmsList.length === 0) {
    return {
      version: 1,
      f0MedianHz: 160,
      f0P10Hz: 130,
      f0P90Hz: 190,
      f0StdSemitones: 0,
      f0RangeSemitones: 0,
      voicedRatio: 0,
      voicedDurationSec: 0,
      totalDurationSec: Number(totalDurationSec.toFixed(3)),
      logMel12: Array(12).fill(0),
      mfcc12: Array(12).fill(0),
      spectralCentroidHz: 1500,
      spectralRolloffHz: 3200,
      zcr: 0.05,
      dynamicRangeDb: 0,
      speechRateHint: 0,
      energyContour8: Array(8).fill(0),
    };
  }

  const sortedRms = [...rmsList].sort((a, b) => a - b);
  const peakRms = sortedRms[sortedRms.length - 1] || 1e-6;
  const noiseFloor = percentile(sortedRms, 0.2);
  const activeThreshold = Math.max(peakRms * 0.11, noiseFloor * 1.9, 0.004);

  const f0Values: number[] = [];
  const melAccum = new Array(melBands).fill(0);
  const activeRmsDb: number[] = [];
  let centroidSum = 0;
  let rolloffSum = 0;
  let zcrSum = 0;
  let activeFrames = 0;
  let totalFrames = 0;

  const fftReal = new Float32Array(frameSize);
  const fftImag = new Float32Array(frameSize);
  const frameBuf = new Float32Array(frameSize);
  const mag = new Float32Array(frameSize / 2 + 1);
  const power = new Float32Array(frameSize / 2 + 1);

  const hzPerBin = rate / frameSize;
  const frameActiveFlags: boolean[] = [];

  for (let fi = 0, pos = 0; pos + frameSize <= data.length; fi++, pos += hopSize) {
    totalFrames++;
    const rms = rmsList[fi];
    const isActive = rms >= activeThreshold;
    frameActiveFlags.push(isActive);
    if (!isActive) continue;

    activeFrames++;
    activeRmsDb.push(20 * Math.log10(Math.max(1e-6, rms)));

    // Pitch estimation on non-windowed centered frame (better low-F0 fidelity)
    let zc = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = data[pos + i];
      frameBuf[i] = s;
      if (i > 0 && ((s >= 0 && data[pos + i - 1] < 0) || (s < 0 && data[pos + i - 1] >= 0))) zc++;
    }
    zcrSum += zc / frameSize;

    const f0 = estimateFramePitchHz(frameBuf, rate);
    if (f0 !== null) f0Values.push(f0);

    // Pre-emphasis (0.97) + Hann window for timbre/spectral analysis
    for (let i = 0; i < frameSize; i++) {
      const prev = i > 0 ? data[pos + i - 1] : data[pos];
      fftReal[i] = (data[pos + i] - 0.97 * prev) * hann[i];
      fftImag[i] = 0;
    }
    fftRadix2(fftReal, fftImag);

    let totalPower = 0;
    let totalMag = 0;
    let weightedMag = 0;
    const bins = frameSize / 2 + 1;
    for (let k = 0; k < bins; k++) {
      const p = fftReal[k] * fftReal[k] + fftImag[k] * fftImag[k];
      const m = Math.sqrt(p);
      power[k] = p;
      mag[k] = m;
      totalPower += p;
      totalMag += m;
      weightedMag += m * k * hzPerBin;
    }

    if (totalMag > 1e-8) {
      centroidSum += weightedMag / totalMag;
    }
    let cumulative = 0;
    const target85 = totalPower * 0.85;
    let rolloffHz = rate * 0.45;
    for (let k = 0; k < bins; k++) {
      cumulative += power[k];
      if (cumulative >= target85) {
        rolloffHz = k * hzPerBin;
        break;
      }
    }
    rolloffSum += rolloffHz;

    for (let m = 0; m < melBands; m++) {
      let e = 0;
      for (const [k, w] of melBank[m]) {
        e += power[k] * w;
      }
      melAccum[m] += Math.log(Math.max(1e-10, e));
    }
  }

  // Fallback if recording was very quiet
  const usableFrames = Math.max(1, activeFrames);
  const logMelMean = melAccum.map((s) => s / usableFrames);
  const globalMelMean = logMelMean.reduce((a, b) => a + b, 0) / melBands;
  const centeredMel = logMelMean.map((v) => v - globalMelMean);

  // Compress 16 log-mel bands into 12 timbre bands & L2 normalize
  const raw12: number[] = [];
  for (let i = 0; i < numMelOut; i++) {
    const start = (i * melBands) / numMelOut;
    const end = ((i + 1) * melBands) / numMelOut;
    const lo = Math.floor(start);
    const hi = Math.min(melBands - 1, Math.floor(end));
    let sum = 0;
    let cnt = 0;
    for (let j = lo; j <= hi; j++) {
      sum += centeredMel[j];
      cnt++;
    }
    raw12.push(cnt > 0 ? sum / cnt : 0);
  }
  const melNorm = Math.sqrt(raw12.reduce((s, v) => s + v * v, 0)) || 1;
  const logMel12 = raw12.map((v) => Number((v / melNorm).toFixed(4)));

  const mfcc12 = dctII(centeredMel, 12).map((v) => Number(v.toFixed(4)));

  // Pitch stats
  const sortedF0 = [...f0Values].sort((a, b) => a - b);
  const f0MedianHz = sortedF0.length > 0 ? percentile(sortedF0, 0.5) : 160;
  const f0P10Hz = sortedF0.length > 0 ? percentile(sortedF0, 0.1) : f0MedianHz * 0.85;
  const f0P90Hz = sortedF0.length > 0 ? percentile(sortedF0, 0.9) : f0MedianHz * 1.15;
  const f0RangeSemitones = f0P10Hz > 0 ? 12 * Math.log2(Math.max(1, f0P90Hz / f0P10Hz)) : 0;

  let f0StdSemitones = 0;
  if (sortedF0.length > 2) {
    const semis = sortedF0.map((hz) => 12 * Math.log2(hz / Math.max(1, f0MedianHz)));
    const mean = semis.reduce((a, b) => a + b, 0) / semis.length;
    const variance = semis.reduce((s, x) => s + (x - mean) * (x - mean), 0) / semis.length;
    f0StdSemitones = Math.sqrt(variance);
  }

  // Dynamic range (dB)
  activeRmsDb.sort((a, b) => a - b);
  const dynamicRangeDb =
    activeRmsDb.length > 4 ? clamp(percentile(activeRmsDb, 0.9) - percentile(activeRmsDb, 0.1), 0, 48) : 0;

  // Approximate syllable/energy burst rate (bursts per second of speech)
  let bursts = 0;
  let prevActive = false;
  for (const act of frameActiveFlags) {
    if (act && !prevActive) bursts++;
    prevActive = act;
  }
  const activeDur = (activeFrames * hopSize) / rate;
  const speechRateHint = activeDur > 0.25 ? clamp(bursts / Math.max(0.5, totalDurationSec), 0.2, 8) : 0;

  // Normalized 8-point energy contour over active region
  const energyContour8: number[] = [];
  const step = Math.max(1, Math.floor(rmsList.length / 8));
  for (let b = 0; b < 8; b++) {
    const start = b * step;
    const end = b === 7 ? rmsList.length : Math.min(rmsList.length, start + step);
    let sum = 0;
    let cnt = 0;
    for (let i = start; i < end; i++) {
      sum += rmsList[i];
      cnt++;
    }
    energyContour8.push(Number(clamp((cnt > 0 ? sum / cnt : 0) / Math.max(1e-5, peakRms), 0, 1).toFixed(3)));
  }

  const voicedDurationSec = (f0Values.length * hopSize) / rate;

  return {
    version: 1,
    f0MedianHz: Number(f0MedianHz.toFixed(1)),
    f0P10Hz: Number(f0P10Hz.toFixed(1)),
    f0P90Hz: Number(f0P90Hz.toFixed(1)),
    f0StdSemitones: Number(f0StdSemitones.toFixed(2)),
    f0RangeSemitones: Number(f0RangeSemitones.toFixed(2)),
    voicedRatio: Number(clamp(f0Values.length / Math.max(1, totalFrames), 0, 1).toFixed(3)),
    voicedDurationSec: Number(voicedDurationSec.toFixed(3)),
    totalDurationSec: Number(totalDurationSec.toFixed(3)),
    logMel12,
    mfcc12,
    spectralCentroidHz: Number((centroidSum / usableFrames).toFixed(1)),
    spectralRolloffHz: Number((rolloffSum / usableFrames).toFixed(1)),
    zcr: Number((zcrSum / usableFrames).toFixed(4)),
    dynamicRangeDb: Number(dynamicRangeDb.toFixed(2)),
    speechRateHint: Number(speechRateHint.toFixed(2)),
    energyContour8,
  };
}

export function extractVoiceFeaturesFromAudioBuffer(buffer: AudioBuffer): {
  features: VoiceFeatures;
  waveform: number[];
} {
  const len = buffer.length;
  const chs = buffer.numberOfChannels;
  const mono = new Float32Array(len);
  for (let c = 0; c < chs; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < len; i++) mono[i] += ch[i] / chs;
  }
  return {
    features: extractVoiceFeatures(mono, buffer.sampleRate),
    waveform: computeBarsFromMono(mono, 64),
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom < 1e-9) return 0;
  return clamp(dot / denom, -1, 1);
}

function pickVerdict(overall: number, mode: 'sample' | 'profile'): string {
  const prefix = mode === 'profile' ? 'Wstępnie: ' : '';
  if (overall >= 88) return `${prefix}Idealne dopasowanie`;
  if (overall >= 76) return `${prefix}Bardzo dobre dopasowanie`;
  if (overall >= 63) return `${prefix}Dobry potencjał`;
  if (overall >= 48) return `${prefix}Możliwe z pomocą FX`;
  return `${prefix}Wyraźnie inna barwa`;
}

function pickSuggestedPreset(
  basePitchDiffSemi: number,
  centroidDiffHz: number,
  fallbackPreset: VoicePresetId = 'studio_pro',
): VoicePresetId {
  if (Math.abs(basePitchDiffSemi) >= 5.5) {
    return basePitchDiffSemi < 0 ? 'boss' : 'high';
  }
  if (basePitchDiffSemi <= -3) return 'boss';
  if (basePitchDiffSemi >= 3) return 'buddy';
  if (centroidDiffHz > 500) return 'studio_pro';
  return fallbackPreset;
}

/**
 * Compare a collaborator's voice features against an uploaded original character voice sample.
 * Weights: Pitch F0 (30%), Timbre MFCC+Log-Mel (35%), Expressive Range (12%), Brightness (13%), Dynamics (10%).
 */
export function compareVoiceFeatures(
  candidate: VoiceFeatures,
  reference: VoiceFeatures,
  defaultPreset: VoicePresetId = 'studio_pro',
): VoiceMatchScore {
  const pitchDiffSemitones = 12 * Math.log2(Math.max(40, reference.f0MedianHz) / Math.max(40, candidate.f0MedianHz));
  const absPitch = Math.abs(pitchDiffSemitones);
  // Gaussian-like smooth decay: 0 st -> 100%, 3 st -> 79%, 6 st -> 40%, 12 st -> 6%
  const pitchScore = 100 * Math.exp(-(absPitch * absPitch) / 36);

  // Timbre: cosine similarity over MFCC (emphasizes vocal tract envelope) + centered Log-Mel bands
  const mfccCos = (cosineSimilarity(candidate.mfcc12, reference.mfcc12) + 1) / 2;
  const melCos = (cosineSimilarity(candidate.logMel12, reference.logMel12) + 1) / 2;
  const rawTimbre = 0.58 * mfccCos + 0.42 * melCos;
  // Slightly sharpen typical human-speech cosine band [0.45..0.98] -> [0..100]
  const timbreScore = clamp(((rawTimbre - 0.35) / 0.62) * 100, 0, 100);

  // Pitch spread / expressiveness
  const rangeDiff = Math.abs(candidate.f0RangeSemitones - reference.f0RangeSemitones);
  const stdDiff = Math.abs(candidate.f0StdSemitones - reference.f0StdSemitones);
  const rangeScore = 100 * Math.exp(-((rangeDiff * 0.55 + stdDiff * 0.9) ** 2) / 34);

  // Spectral brightness & texture (centroid + rolloff + ZCR)
  const centroidNormDiff = Math.abs(candidate.spectralCentroidHz - reference.spectralCentroidHz) / 1400;
  const rolloffNormDiff = Math.abs(candidate.spectralRolloffHz - reference.spectralRolloffHz) / 2800;
  const zcrNormDiff = Math.abs(candidate.zcr - reference.zcr) / 0.14;
  const brightnessDist = 0.5 * centroidNormDiff + 0.32 * rolloffNormDiff + 0.18 * zcrNormDiff;
  const brightnessScore = 100 * Math.exp(-brightnessDist * brightnessDist * 1.45);

  // Dynamics & articulation energy
  const dynDiff = Math.abs(candidate.dynamicRangeDb - reference.dynamicRangeDb) / 16;
  const rateDiff = Math.abs(candidate.speechRateHint - reference.speechRateHint) / 3.2;
  const dynDist = 0.65 * dynDiff + 0.35 * rateDiff;
  const dynamicsScore = 100 * Math.exp(-dynDist * dynDist * 1.3);

  const overall = clamp(
    0.30 * pitchScore + 0.35 * timbreScore + 0.12 * rangeScore + 0.13 * brightnessScore + 0.10 * dynamicsScore,
    0,
    100,
  );

  const minVoiced = Math.min(candidate.voicedDurationSec, reference.voicedDurationSec);
  const confidence: 'high' | 'medium' | 'low' =
    minVoiced >= 2.2 ? 'high' : minVoiced >= 0.9 ? 'medium' : 'low';

  const centroidDiff = reference.spectralCentroidHz - candidate.spectralCentroidHz;
  const eqHighDb = clamp(Math.round((centroidDiff / 450) * 2) / 2, -4, 4.5);
  const eqLowDb = clamp(Math.round((-centroidDiff / 600) * 2) / 2, -3.5, 4);
  const suggestedPitch = clamp(Math.round(pitchDiffSemitones * 2) / 2, -8, 8);

  return {
    overall: Math.round(overall),
    pitchScore: Math.round(pitchScore),
    timbreScore: Math.round(timbreScore),
    rangeScore: Math.round(rangeScore),
    brightnessScore: Math.round(brightnessScore),
    dynamicsScore: Math.round(dynamicsScore),
    pitchDiffSemitones: Number(pitchDiffSemitones.toFixed(1)),
    confidence,
    mode: 'sample',
    verdict: pickVerdict(Math.round(overall), 'sample'),
    suggestedFx: {
      pitchSemitones: suggestedPitch,
      eqLowDb,
      eqHighDb,
      presetId: pickSuggestedPreset(pitchDiffSemitones, centroidDiff, defaultPreset),
    },
  };
}

export interface ProfileMatchOptions {
  strategy?: 'natural' | 'with_fx';
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/**
 * Estimate candidate vocal grit/roughness/noisiness (0..1) from zero-crossing rate,
 * high-vs-low log-mel energy balance, and spectral rolloff.
 * Distinguishes husky/gravelly voices (Husk, Striker, Mr. Howl) from smooth ones (Vox, Stolas).
 */
function estimateVoiceGravel(f: VoiceFeatures): number {
  const zcrNorm = clamp01((f.zcr - 0.045) / 0.14);
  const lowBand =
    f.logMel12.length >= 12
      ? (f.logMel12[0] + f.logMel12[1] + f.logMel12[2]) / 3
      : 0;
  const highBand =
    f.logMel12.length >= 12
      ? (f.logMel12[8] + f.logMel12[9] + f.logMel12[10] + f.logMel12[11]) / 4
      : 0;
  // Higher relative high-band energy at low pitch often correlates with fry/gravel/rasp
  const highLowRatio = clamp01((highBand - lowBand + 3.8) / 4.2);
  const lowPitchBonus = f.f0MedianHz > 0 && f.f0MedianHz < 145 ? 0.22 : f.f0MedianHz < 180 ? 0.08 : 0;
  return clamp01(0.42 * zcrNorm + 0.36 * highLowRatio + lowPitchBonus);
}

/**
 * Estimate candidate energy/expressiveness (0..1) from pitch range, std and dynamic range.
 */
function estimateVoiceEnergy(f: VoiceFeatures): number {
  const rangeNorm = clamp01(f.f0RangeSemitones / 14);
  const stdNorm = clamp01(f.f0StdSemitones / 5.2);
  const dynNorm = clamp01((f.dynamicRangeDb - 5) / 14);
  return clamp01(0.42 * rangeNorm + 0.3 * stdNorm + 0.28 * dynNorm);
}

/**
 * Estimate candidate speaking tempo / articulation pace (0..1) from speechRateHint & voicedRatio.
 */
function estimateSpeechPace(f: VoiceFeatures): number {
  const rateNorm = clamp01((f.speechRateHint - 1.5) / 5.0);
  const densityNorm = clamp01((f.voicedRatio - 0.25) / 0.6);
  return clamp01(0.68 * rateNorm + 0.32 * densityNorm);
}

/**
 * Multi-feature acoustic match against a character archetype profile (no manual reference audio needed).
 * Combines P10–P90 register overlap + F0 median, log-scale brightness (centroid + rolloff),
 * vocal grit/texture (ZCR + high/low log-mel balance), melodic expressiveness, and speaking energy/pace.
 */
export function compareAgainstProfile(
  candidate: VoiceFeatures,
  profile: HazbinCharacterTemplate,
  options?: ProfileMatchOptions,
): VoiceMatchScore {
  const strategy = options?.strategy ?? 'natural';
  const [minHz, maxHz] = profile.expectedF0Hz;
  const midHz = Math.sqrt(minHz * maxHz);
  const candMed = Math.max(40, candidate.f0MedianHz);
  const candP10 = Math.max(40, candidate.f0P10Hz || candMed * 0.85);
  const candP90 = Math.max(candP10 + 1, candidate.f0P90Hz || candMed * 1.18);

  // 1) Multi-point pitch & P10–P90 register overlap
  let edgeDiffSt = 0;
  if (candMed < minHz) edgeDiffSt = 12 * Math.log2(minHz / candMed);
  else if (candMed > maxHz) edgeDiffSt = 12 * Math.log2(candMed / maxHz);

  const midDiff = 12 * Math.log2(midHz / candMed);
  const absMidDiff = Math.abs(midDiff);

  const overlapLo = Math.max(candP10, minHz);
  const overlapHi = Math.min(candP90, maxHz);
  const overlapSt = overlapHi > overlapLo ? 12 * Math.log2(overlapHi / overlapLo) : 0;
  const targetSpanSt = Math.max(3, 12 * Math.log2(maxHz / Math.max(40, minHz)));
  const overlapRatio = clamp01(overlapSt / Math.min(targetSpanSt, 8));

  // In 'with_fx' mode, allow moderate pitch-shift (±4 semitones) with a softer penalty
  const fxAdjustedEdge = strategy === 'with_fx' ? Math.max(0, edgeDiffSt - 3.2) : edgeDiffSt;
  const fxAdjustedMid = strategy === 'with_fx' ? Math.max(0, absMidDiff - 3.5) : absMidDiff;
  const edgeScore = 100 * Math.exp(-(fxAdjustedEdge * fxAdjustedEdge) / 26);
  const centerScore = 100 * Math.exp(-(fxAdjustedMid * fxAdjustedMid) / 68);
  const pitchScore = clamp(0.55 * edgeScore + 0.25 * centerScore + 20 * overlapRatio, 8, 100);

  // 2) Log-scale brightness combining spectral centroid and spectral rolloff
  const centroidLogBright = clamp01((Math.log2(Math.max(200, candidate.spectralCentroidHz)) - Math.log2(650)) / 2.2);
  const rolloffLogBright = clamp01((Math.log2(Math.max(500, candidate.spectralRolloffHz || 2200)) - Math.log2(1400)) / 2.4);
  const candBright = 0.65 * centroidLogBright + 0.35 * rolloffLogBright;
  const brightDiff = Math.abs(candBright - profile.expectedBrightness);
  const brightnessScore = clamp(100 * (1 - brightDiff * 1.18), 12, 100);

  // 3) Texture / vocal grit / rasp compatibility (proxy for timbre without reference audio)
  const candGravel = estimateVoiceGravel(candidate);
  const expectedGravel = profile.expectedGravel ?? 0.35;
  const gravelDiff = Math.abs(candGravel - expectedGravel);
  const textureScore = clamp(100 * Math.exp(-(gravelDiff * gravelDiff) / 0.24), 18, 100);

  // 4) Melodic expressiveness & intonation range (lenient floor: short audition reads vary less than full scenes)
  const rangeDiff = Math.abs(candidate.f0RangeSemitones - profile.expectedRangeSemitones);
  const stdExpected = profile.expectedRangeSemitones * 0.34;
  const stdDiff = Math.abs((candidate.f0StdSemitones || rangeDiff * 0.3) - stdExpected);
  const rangeScore = clamp(
    0.72 * (100 * Math.exp(-(rangeDiff * rangeDiff) / 68)) +
      0.28 * (100 * Math.exp(-(stdDiff * stdDiff) / 14)),
    32,
    100,
  );

  // 5) Dynamics, energy & speaking pace (softer penalty so calm natural reads still match expressive roles)
  const candEnergy = estimateVoiceEnergy(candidate);
  const expectedEnergy = profile.expectedEnergy ?? 0.6;
  const energyDiff = Math.abs(candEnergy - expectedEnergy);
  const candPace = estimateSpeechPace(candidate);
  const expectedPace = profile.expectedSpeechRate ?? 0.58;
  const paceDiff = Math.abs(candPace - expectedPace);
  const dynQuality = candidate.dynamicRangeDb >= 7.5 ? 92 : candidate.dynamicRangeDb >= 4.5 ? 78 : 62;
  const energyFit = 100 * Math.exp(-(energyDiff * energyDiff) / 0.52);
  const paceFit = 100 * Math.exp(-(paceDiff * paceDiff) / 0.58);
  const energyScore = clamp(0.42 * energyFit + 0.28 * paceFit + 0.30 * dynQuality, 35, 98);
  const dynamicsScore = energyScore;

  // Composite timbre estimate (without original audio MFCC)
  const timbreScore = Math.round(0.48 * brightnessScore + 0.34 * textureScore + 0.18 * pitchScore);

  // Overall weighted score — pitch & brightness dominate natural matching; FX mode shifts weight toward timbre/energy
  const overallRaw =
    strategy === 'with_fx'
      ? 0.29 * pitchScore +
        0.24 * brightnessScore +
        0.19 * textureScore +
        0.15 * rangeScore +
        0.13 * energyScore
      : 0.43 * pitchScore +
        0.23 * brightnessScore +
        0.14 * textureScore +
        0.11 * rangeScore +
        0.09 * energyScore;
  const overall = Math.round(clamp(overallRaw, 0, 100));

  // Real confidence metric based on voiced speech length & cleanliness
  const confidence: VoiceMatchScore['confidence'] =
    candidate.voicedDurationSec >= 4.2 && candidate.voicedRatio >= 0.45
      ? 'high'
      : candidate.voicedDurationSec >= 1.8
      ? 'medium'
      : 'low';

  // Human-readable Polish reasons & cautions
  const reasons: string[] = [];
  const cautions: string[] = [];

  if (edgeDiffSt <= 1.2) {
    reasons.push(`Naturalny rejestr (${Math.round(candMed)} Hz) trafia prosto w zakres ${minHz}–${maxHz} Hz.`);
  } else if (overlapRatio >= 0.35) {
    reasons.push(
      `Zakres głosu (${Math.round(candP10)}–${Math.round(candP90)} Hz) pokrywa część rejestru roli.`,
    );
  } else if (strategy === 'with_fx' && absMidDiff <= 4.5) {
    reasons.push(`Po lekkiej korekcie tonacji (${midDiff > 0 ? '+' : ''}${midDiff.toFixed(1)} st) rejestr siądzie idealnie.`);
  } else {
    cautions.push(
      candMed < minHz
        ? `Głos niższy od roli o ok. ${edgeDiffSt.toFixed(1)} półt. (${Math.round(candMed)} Hz vs ${minHz}–${maxHz} Hz).`
        : `Głos wyższy od roli o ok. ${edgeDiffSt.toFixed(1)} półt. (${Math.round(candMed)} Hz vs ${minHz}–${maxHz} Hz).`,
    );
  }

  if (brightnessScore >= 76) {
    reasons.push('Barwa i jasność świetnie odpowiadają charakterowi postaci.');
  } else if (brightnessScore < 58) {
    cautions.push(
      candBright > profile.expectedBrightness
        ? 'Barwa nieco zbyt jasna — warto zdjąć trochę góry (EQ high -1.5 dB).'
        : 'Barwa nieco zbyt ciemna — warto rozjaśnić górę (EQ high +1.5 dB).',
    );
  }

  if (textureScore >= 76) {
    reasons.push(
      expectedGravel >= 0.6
        ? 'Wyczuwalna faktura / szorstkość pasuje do charakteru głosu.'
        : 'Czysta, gładka emisja dobrze pasuje do profilu postaci.',
    );
  }

  if (rangeScore >= 76) {
    reasons.push(`Ekspresja i intonacja (${candidate.f0RangeSemitones.toFixed(1)} st) dobrze pasują do roli.`);
  } else if (candidate.f0RangeSemitones < profile.expectedRangeSemitones - 3.2) {
    cautions.push('Spróbuj zagrać bardziej teatralnie / z większą zmianą wysokości tonu.');
  }

  if (candidate.voicedDurationSec < 2.8) {
    cautions.push('Krótka próbka (< 3 s) — nagraj 6–10 s mowy dla trafniejszego wyniku.');
  }

  // Smart EQ & pitch suggestions
  const eqShift = clamp(Math.round((profile.expectedBrightness - candBright) * 5 * 2) / 2, -3, 3);
  const suggestedPitch =
    strategy === 'natural'
      ? clamp(Math.round((Math.abs(midDiff) <= 1.2 ? 0 : midDiff * 0.45) * 2) / 2, -4, 4)
      : clamp(Math.round(midDiff * 2) / 2, -6, 6);

  return {
    overall,
    pitchScore: Math.round(pitchScore),
    timbreScore,
    rangeScore: Math.round(rangeScore),
    brightnessScore: Math.round(brightnessScore),
    dynamicsScore: Math.round(dynamicsScore),
    textureScore: Math.round(textureScore),
    energyScore: Math.round(energyScore),
    pitchDiffSemitones: Number(midDiff.toFixed(1)),
    confidence,
    mode: 'profile',
    matchStrategy: strategy,
    verdict: pickVerdict(overall, 'profile'),
    reasons: reasons.slice(0, 3),
    cautions: cautions.slice(0, 2),
    suggestedFx: {
      pitchSemitones: suggestedPitch,
      eqLowDb: clamp(Math.round(-eqShift * 0.7 * 2) / 2, -3, 3),
      eqHighDb: eqShift,
      presetId: profile.defaultVoicePreset,
    },
  };
}

export interface CastAssignment {
  collaboratorId: string;
  collaboratorName: string;
  characterKey: string;
  characterName: string;
  score: VoiceMatchScore;
}

/**
 * Find the highest-total-score 1-to-1 casting assignment between collaborators and characters.
 * Uses exact backtracking for small sets (≤ 9 collaborators and ≤ 12 chars) and greedy fallback otherwise.
 */
export function computeBestCastAssignment(
  collaborators: Array<{ id: string; name: string }>,
  characters: Array<{ key: string; name: string }>,
  matrix: Record<string, Record<string, VoiceMatchScore>>,
): CastAssignment[] {
  if (collaborators.length === 0 || characters.length === 0) return [];

  const rows = collaborators.length;
  const cols = characters.length;

  const getScore = (ci: number, ri: number) => matrix[collaborators[ci].id]?.[characters[ri].key]?.overall ?? 0;

  // Greedy fallback for large matrices
  if (rows > 8 || cols > 12) {
    const pairs: Array<{ ci: number; ri: number; s: number }> = [];
    for (let ci = 0; ci < rows; ci++) {
      for (let ri = 0; ri < cols; ri++) pairs.push({ ci, ri, s: getScore(ci, ri) });
    }
    pairs.sort((a, b) => b.s - a.s);
    const usedC = new Set<number>();
    const usedR = new Set<number>();
    const out: CastAssignment[] = [];
    for (const p of pairs) {
      if (usedC.has(p.ci) || usedR.has(p.ri)) continue;
      usedC.add(p.ci);
      usedR.add(p.ri);
      const col = collaborators[p.ci];
      const ch = characters[p.ri];
      const score = matrix[col.id]?.[ch.key];
      if (score) {
        out.push({ collaboratorId: col.id, collaboratorName: col.name, characterKey: ch.key, characterName: ch.name, score });
      }
    }
    return out;
  }

  // Exact branch-and-bound maximization
  const rowMax = Array.from({ length: rows }, (_, ci) =>
    Math.max(0, ...Array.from({ length: cols }, (_, ri) => getScore(ci, ri))),
  );
  const suffixMax = new Array(rows + 1).fill(0);
  for (let i = rows - 1; i >= 0; i--) suffixMax[i] = suffixMax[i + 1] + rowMax[i];

  let bestTotal = -1;
  let bestPick: number[] = [];
  const used = new Array(cols).fill(false);
  const current = new Array(rows).fill(-1);

  const maxAssignable = Math.min(rows, cols);

  function dfs(idx: number, assigned: number, sum: number) {
    if (idx === rows) {
      if (assigned === maxAssignable && sum > bestTotal) {
        bestTotal = sum;
        bestPick = [...current];
      }
      return;
    }
    if (sum + suffixMax[idx] <= bestTotal) return;

    const order = Array.from({ length: cols }, (_, r) => r)
      .filter((r) => !used[r])
      .sort((a, b) => getScore(idx, b) - getScore(idx, a));

    for (const r of order) {
      used[r] = true;
      current[idx] = r;
      dfs(idx + 1, assigned + 1, sum + getScore(idx, r));
      used[r] = false;
      current[idx] = -1;
    }
    if (rows - idx - 1 >= maxAssignable - assigned) {
      dfs(idx + 1, assigned, sum);
    }
  }

  dfs(0, 0, 0);

  const result: CastAssignment[] = [];
  for (let ci = 0; ci < bestPick.length; ci++) {
    const ri = bestPick[ci];
    if (ri < 0) continue;
    const col = collaborators[ci];
    const ch = characters[ri];
    const score = matrix[col.id]?.[ch.key];
    if (score) {
      result.push({ collaboratorId: col.id, collaboratorName: col.name, characterKey: ch.key, characterName: ch.name, score });
    }
  }
  return result.sort((a, b) => b.score.overall - a.score.overall);
}
