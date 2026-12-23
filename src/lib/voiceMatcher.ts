import type { VoiceFeatures, VoiceMatchScore, VoicePresetId } from '../types/dubbing';
import { averageEmbedding, cosine } from './voiceEmbedding.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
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

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return percentile(sorted, 0.5);
}

function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel: number): number {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

/**
 * Two-stage cascaded speech band conditioning (~-12 dB/oct):
 * removes rumble/sub-bass music bleed (< ~95 Hz) and high-frequency AAC/mic hiss (> ~5.2 kHz).
 */
export function conditionSpeechMono(samples: Float32Array, sampleRate: number): Float32Array {
  if (samples.length < 4) return samples;
  const out = new Float32Array(samples);
  const dt = 1 / Math.max(8000, sampleRate);

  // Two cascaded 1st-order high-pass filters (~95 Hz) -> ~-12 dB/oct slope
  const hpCut = 95;
  const hpRc = 1 / (2 * Math.PI * hpCut);
  const hpAlpha = hpRc / (hpRc + dt);
  for (let pass = 0; pass < 2; pass++) {
    let prevIn = out[0];
    let prevOut = 0;
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      const y = hpAlpha * (prevOut + x - prevIn);
      prevIn = x;
      prevOut = y;
      out[i] = y;
    }
  }

  // Two cascaded 1st-order low-pass filters (~5.2 kHz) -> suppresses hiss & white noise
  const lpCut = Math.min(5200, sampleRate * 0.4);
  const lpRc = 1 / (2 * Math.PI * lpCut);
  const lpAlpha = dt / (lpRc + dt);
  for (let pass = 0; pass < 2; pass++) {
    let prevOut = 0;
    for (let i = 0; i < out.length; i++) {
      prevOut = prevOut + lpAlpha * (out[i] - prevOut);
      out[i] = prevOut;
    }
  }

  return out;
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

/**
 * YIN cumulative mean normalized difference (CMND) pitch estimator (65..520 Hz).
 * Dramatically reduces octave drops and false harmonic locks compared to plain autocorrelation.
 */
function estimateFramePitchYin(frame: Float32Array, sampleRate: number): { f0: number; confidence: number } | null {
  const n = frame.length;
  // DC removal
  let mean = 0;
  for (let i = 0; i < n; i++) mean += frame[i];
  mean /= Math.max(1, n);

  const minLag = Math.max(8, Math.floor(sampleRate / 520));
  const maxLag = Math.min(Math.floor(n / 2) - 2, Math.floor(sampleRate / 65));
  const winLen = Math.min(512, n - maxLag - 1);
  if (maxLag <= minLag + 3 || winLen < 128) return null;

  let energy = 0;
  for (let i = 0; i < winLen; i++) {
    const s = frame[i] - mean;
    energy += s * s;
  }
  if (energy < 1e-5) return null;

  const cmnd = new Float32Array(maxLag + 1);
  cmnd[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    let diffSum = 0;
    for (let i = 0; i < winLen; i++) {
      const d = frame[i] - frame[i + tau];
      diffSum += d * d;
    }
    runningSum += diffSum;
    cmnd[tau] = runningSum > 1e-12 ? (diffSum * tau) / runningSum : 1;
  }

  // Absolute threshold search (first local minimum below 0.16)
  const absThreshold = 0.16;
  let tauEstimate = -1;
  for (let tau = minLag; tau < maxLag; tau++) {
    if (cmnd[tau] < absThreshold) {
      while (tau + 1 < maxLag && cmnd[tau + 1] < cmnd[tau]) tau++;
      tauEstimate = tau;
      break;
    }
  }

  // Fallback to global minimum if periodic enough (handles noisy MP4 audio / continuous music beds)
  if (tauEstimate < 0) {
    let bestTau = minLag;
    let bestVal = cmnd[minLag];
    for (let tau = minLag + 1; tau < maxLag; tau++) {
      if (cmnd[tau] < bestVal) {
        bestVal = cmnd[tau];
        bestTau = tau;
      }
    }
    if (bestVal > 0.44) return null;
    tauEstimate = bestTau;
  }

  // Parabolic interpolation for sub-sample frequency precision
  const x0 = tauEstimate > minLag ? tauEstimate - 1 : tauEstimate;
  const x2 = tauEstimate < maxLag ? tauEstimate + 1 : tauEstimate;
  let betterTau = tauEstimate;
  if (x0 !== tauEstimate && x2 !== tauEstimate) {
    const s0 = cmnd[x0];
    const s1 = cmnd[tauEstimate];
    const s2 = cmnd[x2];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      betterTau = tauEstimate + clamp((s0 - s2) / denom, -0.5, 0.5);
    }
  }

  const f0 = sampleRate / betterTau;
  if (!Number.isFinite(f0) || f0 < 65 || f0 > 520) return null;
  const confidence = clamp01(1 - cmnd[tauEstimate]);
  return { f0, confidence };
}

/** Smooth a sequence of pitch values using a 5-frame median filter (kills isolated consonant glitches). */
function medianFilterPitchTrack(track: number[]): number[] {
  if (track.length < 5) return track;
  const out: number[] = [];
  for (let i = 0; i < track.length; i++) {
    const lo = Math.max(0, i - 2);
    const hi = Math.min(track.length, i + 3);
    const win = track.slice(lo, hi);
    out.push(medianOf(win));
  }
  return out;
}

/** Reject pitch outliers outside [Q1 - 1.5*IQR, Q3 + 1.5*IQR] (in log/semitone space). */
function filterPitchOutliersIqr(values: number[]): number[] {
  if (values.length < 8) return values;
  const semis = values.map((hz) => 12 * Math.log2(Math.max(40, hz))).sort((a, b) => a - b);
  const q1 = percentile(semis, 0.25);
  const q3 = percentile(semis, 0.75);
  const iqr = Math.max(2.0, q3 - q1);
  const lo = q1 - 1.6 * iqr;
  const hi = q3 + 1.6 * iqr;
  const kept = values.filter((hz) => {
    const st = 12 * Math.log2(Math.max(40, hz));
    return st >= lo && st <= hi;
  });
  return kept.length >= 4 ? kept : values;
}

function buildMelFilterbank(fftSize: number, sampleRate: number, numBands: number): Array<Array<[number, number]>> {
  const bins = fftSize / 2 + 1;
  const minMel = hzToMel(90);
  const maxMel = hzToMel(Math.min(4800, sampleRate * 0.42));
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

/** Evenly resample a 1D vector of length M into targetLen via linear interpolation (no overlapping bugs). */
function resampleVectorLinear(input: number[], targetLen: number): number[] {
  if (input.length === targetLen) return [...input];
  if (input.length === 0) return Array(targetLen).fill(0);
  const out: number[] = [];
  for (let i = 0; i < targetLen; i++) {
    const pos = (i * (input.length - 1)) / Math.max(1, targetLen - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(input.length - 1, lo + 1);
    const frac = pos - lo;
    out.push(input[lo] * (1 - frac) + input[hi] * frac);
  }
  return out;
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

export function downsampleMono16k(samples: Float32Array, srcRate: number, targetRate = 16000): { data: Float32Array; rate: number } {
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
 * Extract channel-robust speaker-identity features (v2) from raw mono PCM samples.
 * Applies speech band conditioning, YIN CMND pitch tracking with median+IQR cleanup,
 * and voiced-only timbre aggregation to keep music, sibilants, and noise out of the profile.
 */
export function extractVoiceFeatures(rawSamples: Float32Array, sampleRate: number): VoiceFeatures {
  const totalDurationSec = rawSamples.length / Math.max(1, sampleRate);
  const { data: downData, rate } = downsampleMono16k(rawSamples, sampleRate, 16000);
  const data = conditionSpeechMono(downData, rate);

  const frameSize = 1024;
  const hopSize = 256;
  const melBands = 16;
  const numMelOut = 12;
  const melBank = buildMelFilterbank(frameSize, rate, melBands);

  const hann = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameSize - 1)));
  }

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
      version: 2,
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
      mfccStd12: Array(12).fill(0),
      logMelDb12: Array(12).fill(0),
      spectralFlatness: 0.25,
      sampleQuality: 0,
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
  const noiseFloor = percentile(sortedRms, 0.15);
  // Cap active threshold at 55% of peak RMS so continuous speech or background beds never zero out VAD.
  const activeThreshold = Math.min(
    peakRms * 0.55,
    Math.max(peakRms * 0.13, noiseFloor * 1.18, 0.0035),
  );

  const rawF0Track: number[] = [];
  const activeRmsDb: number[] = [];

  // Accumulate separate voiced-only vs all-active timbre stats
  const voicedMelAccum = new Array(melBands).fill(0);
  const activeMelAccum = new Array(melBands).fill(0);
  const voicedMfccFrames: number[][] = [];
  const activeMfccFrames: number[][] = [];

  let voicedCentroidSum = 0;
  let voicedRolloffSum = 0;
  let voicedZcrSum = 0;
  let voicedFlatnessSum = 0;
  let voicedCount = 0;

  let activeCentroidSum = 0;
  let activeRolloffSum = 0;
  let activeZcrSum = 0;
  let activeFlatnessSum = 0;
  let activeFrames = 0;
  let totalFrames = 0;

  const fftReal = new Float32Array(frameSize);
  const fftImag = new Float32Array(frameSize);
  const frameBuf = new Float32Array(frameSize);
  const mag = new Float32Array(frameSize / 2 + 1);
  const power = new Float32Array(frameSize / 2 + 1);

  const hzPerBin = rate / frameSize;
  const frameActiveFlags: boolean[] = [];

  const bins = frameSize / 2 + 1;
  const flatLoBin = Math.max(1, Math.floor(200 / hzPerBin));
  const flatHiBin = Math.min(bins - 1, Math.floor(5500 / hzPerBin));

  for (let fi = 0, pos = 0; pos + frameSize <= data.length; fi++, pos += hopSize) {
    totalFrames++;
    const rms = rmsList[fi];
    const isActive = rms >= activeThreshold;
    frameActiveFlags.push(isActive);
    if (!isActive) continue;

    activeFrames++;
    activeRmsDb.push(20 * Math.log10(Math.max(1e-6, rms)));

    let zc = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = data[pos + i];
      frameBuf[i] = s;
      if (i > 0 && ((s >= 0 && data[pos + i - 1] < 0) || (s < 0 && data[pos + i - 1] >= 0))) zc++;
    }
    const frameZcr = zc / frameSize;

    const pitchEst = estimateFramePitchYin(frameBuf, rate);
    if (pitchEst !== null) rawF0Track.push(pitchEst.f0);

    // Mild pre-emphasis (0.55) + Hann window: boosts formants without amplifying mic hiss by +25 dB
    for (let i = 0; i < frameSize; i++) {
      const prev = i > 0 ? data[pos + i - 1] : data[pos];
      fftReal[i] = (data[pos + i] - 0.55 * prev) * hann[i];
      fftImag[i] = 0;
    }
    fftRadix2(fftReal, fftImag);

    let totalPower = 0;
    let totalMag = 0;
    let weightedMag = 0;
    let logPowerSum = 0;
    let arithPowerSum = 0;
    let flatCount = 0;
    const vocalHiBin = Math.min(bins - 1, Math.floor(4600 / hzPerBin));

    for (let k = 0; k < bins; k++) {
      const p = fftReal[k] * fftReal[k] + fftImag[k] * fftImag[k];
      const m = Math.sqrt(p);
      power[k] = p;
      mag[k] = m;
      if (k <= vocalHiBin) {
        totalPower += p;
        totalMag += m;
        weightedMag += m * k * hzPerBin;
      }
      if (k >= flatLoBin && k <= flatHiBin) {
        logPowerSum += Math.log(Math.max(1e-12, p));
        arithPowerSum += Math.max(1e-12, p);
        flatCount++;
      }
    }

    const centroid = totalMag > 1e-8 ? weightedMag / totalMag : 0;
    let cumulative = 0;
    const target85 = totalPower * 0.85;
    let rolloffHz = rate * 0.44;
    for (let k = 0; k < bins; k++) {
      cumulative += power[k];
      if (cumulative >= target85) {
        rolloffHz = k * hzPerBin;
        break;
      }
    }
    const geoMean = flatCount > 0 ? Math.exp(logPowerSum / flatCount) : 0;
    const arithMean = flatCount > 0 ? arithPowerSum / flatCount : 1;
    const flatness = clamp01(geoMean / Math.max(1e-12, arithMean));

    const frameLogMel: number[] = [];
    for (let m = 0; m < melBands; m++) {
      let e = 0;
      for (const [k, w] of melBank[m]) {
        e += power[k] * w;
      }
      const lm = Math.log(Math.max(1e-10, e));
      frameLogMel.push(lm);
      activeMelAccum[m] += lm;
    }
    const frameMean = frameLogMel.reduce((a, b) => a + b, 0) / melBands;
    const frameCentered = frameLogMel.map((v) => v - frameMean);
    const frameMfcc = dctII(frameCentered, 12);

    activeCentroidSum += centroid;
    activeRolloffSum += rolloffHz;
    activeZcrSum += frameZcr;
    activeFlatnessSum += flatness;
    activeMfccFrames.push(frameMfcc);

    // Keep voiced, low-noise frames exclusively for speaker vocal-tract timbre
    if (pitchEst !== null && pitchEst.confidence >= 0.56 && flatness < 0.62) {
      voicedCount++;
      voicedCentroidSum += centroid;
      voicedRolloffSum += rolloffHz;
      voicedZcrSum += frameZcr;
      voicedFlatnessSum += flatness;
      for (let m = 0; m < melBands; m++) voicedMelAccum[m] += frameLogMel[m];
      voicedMfccFrames.push(frameMfcc);
    }
  }

  // Prefer voiced-only timbre when we have enough voiced frames (>= 6)
  const useVoiced = voicedCount >= 6;
  const timbreCount = useVoiced ? voicedCount : Math.max(1, activeFrames);
  const melSourceAccum = useVoiced ? voicedMelAccum : activeMelAccum;
  const mfccFrames = useVoiced ? voicedMfccFrames : activeMfccFrames;

  const logMelMean = melSourceAccum.map((s) => s / timbreCount);
  const globalMelMean = logMelMean.reduce((a, b) => a + b, 0) / melBands;
  const centeredMel = logMelMean.map((v) => v - globalMelMean);

  const resampled12 = resampleVectorLinear(centeredMel, numMelOut);
  const logMelDb12 = resampled12.map((v) => Number((v * 4.3429).toFixed(3))); // natural log -> dB-like relative slope
  const melNorm = Math.sqrt(resampled12.reduce((s, v) => s + v * v, 0)) || 1;
  const logMel12 = resampled12.map((v) => Number((v / melNorm).toFixed(4)));

  const mfcc12 = dctII(centeredMel, 12).map((v) => Number(v.toFixed(4)));
  const mfccStd12 = Array.from({ length: 12 }, (_, idx) => {
    if (mfccFrames.length < 3) return 0;
    const mean = mfcc12[idx];
    let vSum = 0;
    for (const f of mfccFrames) {
      const d = (f[idx] ?? 0) - mean;
      vSum += d * d;
    }
    return Number(Math.sqrt(vSum / mfccFrames.length).toFixed(4));
  });

  // Clean pitch track: median filter + IQR outlier rejection
  const smoothedF0 = medianFilterPitchTrack(rawF0Track);
  const cleanF0 = filterPitchOutliersIqr(smoothedF0);
  const sortedF0 = [...cleanF0].sort((a, b) => a - b);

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

  activeRmsDb.sort((a, b) => a - b);
  const dynamicRangeDb =
    activeRmsDb.length > 4 ? clamp(percentile(activeRmsDb, 0.9) - percentile(activeRmsDb, 0.1), 0, 48) : 0;

  let bursts = 0;
  let prevActive = false;
  for (const act of frameActiveFlags) {
    if (act && !prevActive) bursts++;
    prevActive = act;
  }
  const activeDur = (activeFrames * hopSize) / rate;
  const speechRateHint = activeDur > 0.25 ? clamp(bursts / Math.max(0.5, totalDurationSec), 0.2, 8) : 0;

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

  const voicedDurationSec = (rawF0Track.length * hopSize) / rate;
  const voicedRatio = clamp(rawF0Track.length / Math.max(1, totalFrames), 0, 1);
  const spectralFlatness = (useVoiced ? voicedFlatnessSum : activeFlatnessSum) / timbreCount;

  // Estimate overall sample cleanliness (0..1) based on voiced length, voiced ratio, and low noise flatness
  const durFactor = clamp01(voicedDurationSec / 5.0);
  const ratioFactor = clamp01((voicedRatio - 0.12) / 0.55);
  const noiseFactor = clamp01(1 - spectralFlatness * 1.35);
  const sampleQuality = Number((0.45 * durFactor + 0.30 * ratioFactor + 0.25 * noiseFactor).toFixed(2));

  return {
    version: 2,
    f0MedianHz: Number(f0MedianHz.toFixed(1)),
    f0P10Hz: Number(f0P10Hz.toFixed(1)),
    f0P90Hz: Number(f0P90Hz.toFixed(1)),
    f0StdSemitones: Number(f0StdSemitones.toFixed(2)),
    f0RangeSemitones: Number(f0RangeSemitones.toFixed(2)),
    voicedRatio: Number(voicedRatio.toFixed(3)),
    voicedDurationSec: Number(voicedDurationSec.toFixed(3)),
    totalDurationSec: Number(totalDurationSec.toFixed(3)),
    logMel12,
    mfcc12,
    mfccStd12,
    logMelDb12,
    spectralFlatness: Number(spectralFlatness.toFixed(3)),
    sampleQuality,
    segmentCount: 1,
    spectralCentroidHz: Number(((useVoiced ? voicedCentroidSum : activeCentroidSum) / timbreCount).toFixed(1)),
    spectralRolloffHz: Number(((useVoiced ? voicedRolloffSum : activeRolloffSum) / timbreCount).toFixed(1)),
    zcr: Number(((useVoiced ? voicedZcrSum : activeZcrSum) / timbreCount).toFixed(4)),
    dynamicRangeDb: Number(dynamicRangeDb.toFixed(2)),
    speechRateHint: Number(speechRateHint.toFixed(2)),
    energyContour8,
  };
}

/**
 * Robustly aggregate multiple clean segment feature vectors of the SAME speaker
 * (e.g., 5–8 clean cues extracted from an MP4 pilot) using per-dimension medians.
 */
export function aggregateVoiceFeatures(list: readonly VoiceFeatures[]): VoiceFeatures {
  if (list.length === 0) {
    return extractVoiceFeatures(new Float32Array(0), 16000);
  }
  if (list.length === 1) return { ...list[0], segmentCount: list[0].segmentCount ?? 1 };

  const medField = (pick: (f: VoiceFeatures) => number) => medianOf(list.map(pick));
  const vecMed = (pick: (f: VoiceFeatures) => number[] | undefined, len = 12): number[] =>
    Array.from({ length: len }, (_, i) => medianOf(list.map((f) => pick(f)?.[i] ?? 0)));

  const rawMel = vecMed((f) => f.logMel12, 12);
  const melNorm = Math.sqrt(rawMel.reduce((s, v) => s + v * v, 0)) || 1;
  const logMel12 = rawMel.map((v) => Number((v / melNorm).toFixed(4)));

  const totalVoicedDur = list.reduce((s, f) => s + f.voicedDurationSec, 0);
  const totalDur = list.reduce((s, f) => s + f.totalDurationSec, 0);
  const voiceprints = list.flatMap((f) => (f.voiceprint?.length ? [f.voiceprint] : []));
  const weightedQuality = list.reduce((s, f) => s + (f.sampleQuality ?? 0.5), 0) / list.length;

  return {
    version: 2,
    f0MedianHz: Number(medField((f) => f.f0MedianHz).toFixed(1)),
    f0P10Hz: Number(medField((f) => f.f0P10Hz).toFixed(1)),
    f0P90Hz: Number(medField((f) => f.f0P90Hz).toFixed(1)),
    f0StdSemitones: Number(medField((f) => f.f0StdSemitones).toFixed(2)),
    f0RangeSemitones: Number(medField((f) => f.f0RangeSemitones).toFixed(2)),
    voicedRatio: Number(medField((f) => f.voicedRatio).toFixed(3)),
    voicedDurationSec: Number(totalVoicedDur.toFixed(3)),
    totalDurationSec: Number(totalDur.toFixed(3)),
    logMel12,
    mfcc12: vecMed((f) => f.mfcc12, 12).map((v) => Number(v.toFixed(4))),
    mfccStd12: vecMed((f) => f.mfccStd12, 12).map((v) => Number(v.toFixed(4))),
    logMelDb12: vecMed((f) => f.logMelDb12, 12).map((v) => Number(v.toFixed(3))),
    spectralFlatness: Number(medField((f) => f.spectralFlatness ?? 0.2).toFixed(3)),
    sampleQuality: Number(clamp01(Math.max(weightedQuality, clamp01(totalVoicedDur / 8))).toFixed(2)),
    segmentCount: list.length,
    spectralCentroidHz: Number(medField((f) => f.spectralCentroidHz).toFixed(1)),
    spectralRolloffHz: Number(medField((f) => f.spectralRolloffHz).toFixed(1)),
    zcr: Number(medField((f) => f.zcr).toFixed(4)),
    dynamicRangeDb: Number(medField((f) => f.dynamicRangeDb).toFixed(2)),
    speechRateHint: Number(medField((f) => f.speechRateHint).toFixed(2)),
    energyContour8: vecMed((f) => f.energyContour8, 8).map((v) => Number(v.toFixed(3))),
    ...(voiceprints.length > 0 ? { voiceprint: Array.from(averageEmbedding(voiceprints)) } : {}),
  };
}

function pickVerdict(overall: number): string {
  if (overall >= 85) return 'Prawie ten sam głos';
  if (overall >= 70) return 'Bardzo podobny głos';
  if (overall >= 55) return 'Podobny głos';
  if (overall >= 40) return 'Częściowo podobny';
  return 'Inny głos';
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

export interface MatchOptions {
  strategy?: 'natural' | 'with_fx';
}

/** How much each part counts towards the final score. */
export const SCORE_WEIGHTS = { timbre: 0.5, pitch: 0.35, brightness: 0.15 };

/**
 * Compares a voice with the original voice of a character.
 * Returns null until both recordings have a voiceprint: there is nothing to measure without them.
 */
export function compareVoiceFeatures(
  candidate: VoiceFeatures,
  reference: VoiceFeatures,
  defaultPreset: VoicePresetId = 'studio_pro',
  options?: MatchOptions,
): VoiceMatchScore | null {
  if (!candidate.voiceprint?.length || candidate.voiceprint.length !== reference.voiceprint?.length) return null;
  const strategy = options?.strategy ?? 'natural';
  const pitchDiff = 12 * Math.log2(Math.max(40, reference.f0MedianHz) / Math.max(40, candidate.f0MedianHz));
  const absPitch = Math.abs(pitchDiff);
  // The studio can shift a voice by about 3 semitones before it sounds processed.
  const pitchGap = strategy === 'with_fx' ? Math.max(0, absPitch - 3.2) : absPitch;
  const pitchScore = 100 * Math.exp(-(pitchGap * pitchGap) / 36);

  // On real recordings strangers land near 0.5 and the same person near 0.86.
  const timbreScore = clamp((cosine(candidate.voiceprint, reference.voiceprint) - 0.3) * 200, 0, 100);

  const octaves = (a: number, b: number, min: number) => Math.abs(Math.log2(Math.max(min, a) / Math.max(min, b)));
  const brightnessGap =
    0.5 * (octaves(candidate.spectralCentroidHz, reference.spectralCentroidHz, 180) / 1.15) +
    0.32 * (octaves(candidate.spectralRolloffHz, reference.spectralRolloffHz, 250) / 1.25) +
    0.18 * (Math.abs(candidate.zcr - reference.zcr) / 0.14);
  const brightnessScore = 100 * Math.exp(-brightnessGap * brightnessGap * 0.9);

  const overall = Math.round(
    SCORE_WEIGHTS.timbre * timbreScore + SCORE_WEIGHTS.pitch * pitchScore + SCORE_WEIGHTS.brightness * brightnessScore,
  );

  const seconds = Math.min(candidate.voicedDurationSec, reference.voicedDurationSec);
  const confidence = seconds >= 6 ? 'high' : seconds >= 2.5 ? 'medium' : 'low';

  const centroidDiff = reference.spectralCentroidHz - candidate.spectralCentroidHz;
  const hz = `${Math.round(candidate.f0MedianHz)} i ${Math.round(reference.f0MedianHz)} Hz`;
  const semitones = absPitch.toFixed(1).replace('.', ',');
  const reasons: string[] = [];
  const cautions: string[] = [];
  if (absPitch <= 1.8) reasons.push(`Ta sama wysokość głosu co w oryginale (${hz}).`);
  else if (strategy === 'with_fx' && absPitch <= 4.8) reasons.push(`Wysokość da się wyrównać efektem (różnica ${semitones} półtonu).`);
  else if (absPitch >= 4) cautions.push(`Głos ${pitchDiff > 0 ? 'niższy' : 'wyższy'} od oryginału o ${semitones} półtonu (${hz}).`);
  if (timbreScore >= 65) reasons.push('Barwa bliska oryginałowi.');
  else if (timbreScore < 35) cautions.push('Barwa wyraźnie inna niż w oryginale.');
  if (confidence === 'low') cautions.push('Mało nagranego głosu, wynik jest niepewny. Nagraj 10 sekund lub więcej.');

  return {
    overall,
    pitchScore: Math.round(pitchScore),
    timbreScore: Math.round(timbreScore),
    brightnessScore: Math.round(brightnessScore),
    pitchDiffSemitones: Number(pitchDiff.toFixed(1)),
    confidence,
    matchStrategy: strategy,
    verdict: pickVerdict(overall),
    reasons,
    cautions,
    suggestedFx: {
      pitchSemitones: clamp(Math.round(pitchDiff * 2) / 2, -8, 8),
      eqLowDb: clamp(Math.round((-centroidDiff / 650) * 2) / 2, -3.5, 4),
      eqHighDb: clamp(Math.round((centroidDiff / 480) * 2) / 2, -4, 4.5),
      presetId: pickSuggestedPreset(pitchDiff, centroidDiff, defaultPreset),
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
