/**
 * Przetwarzanie audio w przeglądarce pod kątem automatycznego tworzenia napisów z głosów postaci:
 * - resampling do 16 kHz mono (wymagane przez Whisper)
 * - kondycjonowanie sygnału mowy (high-pass 80 Hz + delikatna normalizacja głośności)
 * - lekka segmentacja mowy po energii (VAD offline — działa bez modeli AI)
 * - podział długich chunków Whispera w pauzach między zdaniami (RMS valley snap)
 * - wielowymiarowy odcisk głosu: F0 + centroid widmowy + ZCR + 8-pasmowy profil energii (barwa)
 * - klastrowanie k-means++ z automatycznym wyborem liczby postaci (silhouette score 1–4)
 * - wygładzanie pojedynczych przeskoków mówcy (anti-flicker)
 */

export interface SpeakerSegment {
  start: number;
  end: number;
  text: string;
  pitchHz?: number;
  speakerIndex: number;
}

export interface DetectedSpeakerProfile {
  speakerIndex: number;
  label: string;
  color: string;
  avatarEmoji: string;
  avgPitchHz: number;
  timbreHint?: string;
  cueCount?: number;
  recommendedPreset: 'studio_pro' | 'clean' | 'boss' | 'high';
}

export interface VoiceFingerprint {
  pitchHz: number | null;
  pitchLog: number;     // znormalizowane log2(F0)
  pitchSpread: number;  // rozrzut wysokości w oktawach
  centroidLog: number;  // jasność / barwa głosu (log Hz)
  zcr: number;          // szorstkość / sybilanty
  bands: Float32Array;  // 8-pasmowy znormalizowany profil widmowy (120–4200 Hz)
  rms: number;
  voicedFrames: number;
}

const SPEAKER_PALETTE = ['#ffe600', '#00d8ff', '#ff5b7f', '#38d9a9'];
const SPEAKER_EMOJIS = ['🎙️', '🎭', '🗣️', '🎧'];

// 8 logarytmicznie rozłożonych pasm kluczowych dla barwy ludzkiego głosu (Hz)
const TIMBRE_BANDS: Array<[number, number]> = [
  [110, 220],
  [220, 380],
  [380, 620],
  [620, 980],
  [980, 1500],
  [1500, 2250],
  [2250, 3200],
  [3200, 4400],
];

/**
 * Resampluje AudioBuffer do 16 kHz mono Float32Array (standard Whisper).
 */
export async function resampleBufferTo16kMono(buffer: AudioBuffer): Promise<Float32Array> {
  const targetSr = 16000;
  const duration = buffer.duration;
  const targetLen = Math.max(1, Math.ceil(duration * targetSr));

  if (buffer.sampleRate === targetSr) {
    const out = new Float32Array(buffer.length);
    const chCount = buffer.numberOfChannels;
    for (let c = 0; c < chCount; c += 1) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < buffer.length; i += 1) out[i] += data[i] / chCount;
    }
    return out;
  }

  if (typeof OfflineAudioContext !== 'undefined') {
    const offline = new OfflineAudioContext(1, targetLen, targetSr);
    const src = offline.createBufferSource();
    src.buffer = buffer;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  }

  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < buffer.length; i += 1) mono[i] += data[i] / buffer.numberOfChannels;
  }
  const out = new Float32Array(targetLen);
  const ratio = buffer.sampleRate / targetSr;
  for (let i = 0; i < targetLen; i += 1) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(mono.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
  }
  return out;
}

/**
 * Kondycjonowanie sygnału przed rozpoznawaniem mowy (Whisper) i diaryzacją:
 * - usuwa składową stałą (DC offset) oraz niskie dudnienie (<80 Hz) filtrem górnoprzepustowym 1. rzędu,
 * - delikatnie normalizuje głośność cichych dialogów (max wzmocnienie 6×, bez podbijania samej ciszy).
 */
export function preprocessAudioForSpeech(samples: Float32Array, sampleRate = 16000): Float32Array {
  if (samples.length === 0) return samples;
  const out = new Float32Array(samples.length);

  const cutoffHz = 80;
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const alpha = rc / (rc + dt);

  let prevX = samples[0];
  let prevY = 0;
  let peak = 0;
  let sumSq = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i];
    const y = alpha * (prevY + x - prevX);
    prevX = x;
    prevY = y;
    out[i] = y;
    const a = Math.abs(y);
    if (a > peak) peak = a;
    sumSq += y * y;
  }

  const rms = Math.sqrt(sumSq / samples.length);
  // Nie podbijamy szumu, gdy cały klip jest praktycznie cichy
  if (rms < 0.002 || peak < 0.01) return out;

  const targetPeak = 0.9;
  const gain = Math.min(6, targetPeak / peak);
  if (gain > 1.05 || gain < 0.95) {
    for (let i = 0; i < out.length; i += 1) {
      out[i] = Math.max(-0.98, Math.min(0.98, out[i] * gain));
    }
  }
  return out;
}

/**
 * Szybkie wyznaczenie RMS wycinka czasu (np. do odrzucenia halucynacji Whispera w ciszy).
 */
export function computeSliceRms(
  samples: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number
): number {
  const s0 = Math.max(0, Math.floor(startSec * sampleRate));
  const s1 = Math.min(samples.length, Math.floor(endSec * sampleRate));
  if (s1 <= s0) return 0;
  let sumSq = 0;
  for (let i = s0; i < s1; i += 1) sumSq += samples[i] * samples[i];
  return Math.sqrt(sumSq / (s1 - s0));
}

/**
 * Estymacja mediany wysokości głosu (F0 w Hz) dla fragmentu mono 16 kHz za pomocą autokorelacji.
 * Zwraca `null`, gdy fragment jest ciszą lub szumem bez wyraźnej okresowości.
 */
export function estimateSegmentPitchHz(samples: Float32Array, sampleRate = 16000): number | null {
  const frameLen = Math.min(1024, Math.floor(sampleRate * 0.04));
  const hop = Math.floor(frameLen * 0.75);
  const minLag = Math.floor(sampleRate / 380);
  const maxLag = Math.floor(sampleRate / 70);
  const pitches: number[] = [];

  for (let start = 0; start + frameLen < samples.length && pitches.length < 48; start += hop) {
    let energy = 0;
    for (let i = 0; i < frameLen; i += 1) energy += samples[start + i] * samples[start + i];
    const rms = Math.sqrt(energy / frameLen);
    if (rms < 0.02) continue;

    let bestCorr = 0;
    const corrs = new Float32Array(maxLag - minLag + 1);
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      let corr = 0;
      let normA = 0;
      let normB = 0;
      const limit = frameLen - lag;
      for (let i = 0; i < limit; i += 2) {
        const a = samples[start + i];
        const b = samples[start + i + lag];
        corr += a * b;
        normA += a * a;
        normB += b * b;
      }
      const denom = Math.sqrt(normA * normB);
      const val = denom > 1e-7 ? corr / denom : 0;
      corrs[lag - minLag] = val;
      if (val > bestCorr) bestCorr = val;
    }

    // Pierwszy wyraźny lokalny szczyt >= 0.90 * bestCorr unika subharmonik (np. 90 Hz zamiast 270 Hz)
    if (bestCorr > 0.4) {
      const target = bestCorr * 0.9;
      let chosenLag = -1;
      for (let idx = 1; idx < corrs.length - 1; idx += 1) {
        const v = corrs[idx];
        if (v >= target && v >= corrs[idx - 1] && v >= corrs[idx + 1]) {
          chosenLag = minLag + idx;
          break;
        }
      }
      if (chosenLag < 0) {
        for (let idx = 0; idx < corrs.length; idx += 1) {
          if (corrs[idx] >= target) {
            chosenLag = minLag + idx;
            break;
          }
        }
      }
      if (chosenLag > 0) pitches.push(sampleRate / chosenLag);
    }
  }

  if (pitches.length < 2) return null;
  pitches.sort((a, b) => a - b);
  return Math.round(pitches[Math.floor(pitches.length / 2)]);
}

/**
 * Ekstrakcja kompaktowego profilu barwy i wysokości głosu (F0 + pasma log-energii + centroid + ZCR).
 * Dzięki pasmom widmowym rozróżnia mówców o bardzo podobnym F0 (np. dwóch mężczyzn ~130 Hz).
 */
export function extractVoiceFingerprint(samples: Float32Array, sampleRate = 16000): VoiceFingerprint {
  const bands = new Float32Array(TIMBRE_BANDS.length);
  if (samples.length < 400) {
    return { pitchHz: null, pitchLog: 0, pitchSpread: 0, centroidLog: 0, zcr: 0, bands, rms: 0, voicedFrames: 0 };
  }

  const win = 512;
  const hop = Math.max(256, Math.floor(samples.length / 18)); // do ~18 reprezentatywnych ramek
  const hann = new Float32Array(win);
  for (let i = 0; i < win; i += 1) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1));

  // Częstotliwości DFT używane w pasmach (co 1 bin do 4.5 kHz)
  const binHz = sampleRate / win;
  const maxBin = Math.min(Math.floor(win / 2), Math.ceil(4500 / binHz));
  const minBin = Math.max(1, Math.floor(100 / binHz));

  let totalRmsSq = 0;
  for (let i = 0; i < samples.length; i += 1) totalRmsSq += samples[i] * samples[i];
  const rms = Math.sqrt(totalRmsSq / samples.length);
  const frameGate = Math.max(0.012, rms * 0.45);

  let usedFrames = 0;
  let centroidSum = 0;
  let zcrSum = 0;
  const bandSums = new Float64Array(TIMBRE_BANDS.length);

  for (let start = 0; start + win <= samples.length && usedFrames < 24; start += hop) {
    let fSq = 0;
    let zeroCross = 0;
    for (let i = 0; i < win; i += 1) {
      const s = samples[start + i];
      fSq += s * s;
      if (i > 0 && ((s >= 0 && samples[start + i - 1] < 0) || (s < 0 && samples[start + i - 1] >= 0))) {
        zeroCross += 1;
      }
    }
    const fRms = Math.sqrt(fSq / win);
    if (fRms < frameGate) continue;

    // Lekkie DFT tylko dla binów mowy (co 2. bin = 2× szybciej i nadal wystarczająca rozdzielczość barwy)
    let magSum = 0;
    let weightedFreqSum = 0;
    const frameBands = new Float64Array(TIMBRE_BANDS.length);

    for (let k = minBin; k <= maxBin; k += 2) {
      const omega = (2 * Math.PI * k) / win;
      let re = 0;
      let im = 0;
      for (let n = 0; n < win; n += 2) {
        const w = samples[start + n] * hann[n];
        const ang = omega * n;
        re += w * Math.cos(ang);
        im -= w * Math.sin(ang);
      }
      const mag = Math.sqrt(re * re + im * im);
      const freq = k * binHz;
      magSum += mag;
      weightedFreqSum += mag * freq;

      for (let b = 0; b < TIMBRE_BANDS.length; b += 1) {
        if (freq >= TIMBRE_BANDS[b][0] && freq < TIMBRE_BANDS[b][1]) {
          frameBands[b] += mag;
          break;
        }
      }
    }

    if (magSum > 1e-6) {
      const cHz = weightedFreqSum / magSum;
      centroidSum += Math.log2(Math.max(120, cHz));
      zcrSum += zeroCross / win;
      for (let b = 0; b < TIMBRE_BANDS.length; b += 1) {
        bandSums[b] += Math.log1p(frameBands[b]);
      }
      usedFrames += 1;
    }
  }

  let centroidLog = 0;
  let zcr = 0;
  if (usedFrames > 0) {
    centroidLog = centroidSum / usedFrames;
    zcr = zcrSum / usedFrames;
    // Normalizacja profilu barwy (średnia 0, odchylenie ~1) — odporność na głośność mikrofonu
    let mean = 0;
    for (let b = 0; b < TIMBRE_BANDS.length; b += 1) mean += bandSums[b] / usedFrames;
    mean /= TIMBRE_BANDS.length;
    let varSum = 0;
    for (let b = 0; b < TIMBRE_BANDS.length; b += 1) {
      const v = bandSums[b] / usedFrames - mean;
      bands[b] = v;
      varSum += v * v;
    }
    const std = Math.sqrt(varSum / TIMBRE_BANDS.length);
    if (std > 1e-5) {
      for (let b = 0; b < TIMBRE_BANDS.length; b += 1) bands[b] /= std;
    }
  }

  const pitchHz = estimateSegmentPitchHz(samples, sampleRate);
  const pitchLog = pitchHz ? Math.log2(Math.max(55, pitchHz)) : 0;

  // Przybliżony rozrzut pitchu między pierwszą i drugą połową segmentu
  let pitchSpread = 0;
  if (pitchHz && samples.length >= sampleRate * 0.9) {
    const mid = Math.floor(samples.length / 2);
    const p1 = estimateSegmentPitchHz(samples.subarray(0, mid), sampleRate);
    const p2 = estimateSegmentPitchHz(samples.subarray(mid), sampleRate);
    if (p1 && p2) pitchSpread = Math.abs(Math.log2(p1) - Math.log2(p2));
  }

  return { pitchHz, pitchLog, pitchSpread, centroidLog, zcr, bands, rms, voicedFrames: usedFrames };
}

/**
 * Segmentacja mowy na podstawie energii (offline VAD — działa w <1s bez pobierania modelu AI).
 */
export function detectSpeechSegmentsVad(
  samples: Float32Array,
  sampleRate = 16000,
  opts: { minSpeechSec?: number; minSilenceSec?: number; padSec?: number } = {}
): Array<{ start: number; end: number }> {
  const minSpeechSec = opts.minSpeechSec ?? 0.35;
  const minSilenceSec = opts.minSilenceSec ?? 0.38;
  const padSec = opts.padSec ?? 0.08;

  const win = Math.max(160, Math.round(sampleRate * 0.04)); // 40 ms
  const frameCount = Math.floor(samples.length / win);
  if (frameCount === 0) return [];

  const rmsList = new Float32Array(frameCount);
  let maxRms = 0;
  for (let f = 0; f < frameCount; f += 1) {
    let sumSq = 0;
    const base = f * win;
    for (let i = 0; i < win; i += 1) sumSq += samples[base + i] * samples[base + i];
    const rms = Math.sqrt(sumSq / win);
    rmsList[f] = rms;
    if (rms > maxRms) maxRms = rms;
  }

  if (maxRms < 0.01) return [];

  const sorted = Float32Array.from(rmsList).sort();
  const noiseFloor = sorted[Math.floor(sorted.length * 0.2)];
  const threshold = Math.max(0.014, noiseFloor * 2.6, maxRms * 0.14);

  const raw: Array<{ start: number; end: number }> = [];
  let inSpeech = false;
  let segStart = 0;
  let silenceFrames = 0;
  const maxGapFrames = Math.ceil(minSilenceSec / (win / sampleRate));

  for (let f = 0; f < frameCount; f += 1) {
    if (rmsList[f] >= threshold) {
      if (!inSpeech) {
        inSpeech = true;
        segStart = f;
      }
      silenceFrames = 0;
    } else if (inSpeech) {
      silenceFrames += 1;
      if (silenceFrames >= maxGapFrames) {
        const endFrame = f - silenceFrames + 1;
        const startSec = (segStart * win) / sampleRate;
        const endSec = (endFrame * win) / sampleRate;
        if (endSec - startSec >= minSpeechSec) {
          raw.push({ start: startSec, end: endSec });
        }
        inSpeech = false;
      }
    }
  }

  if (inSpeech) {
    const startSec = (segStart * win) / sampleRate;
    const endSec = samples.length / sampleRate;
    if (endSec - startSec >= minSpeechSec) raw.push({ start: startSec, end: endSec });
  }

  const totalSec = samples.length / sampleRate;
  return raw.map((seg) => ({
    start: Number(Math.max(0, seg.start - padSec).toFixed(2)),
    end: Number(Math.min(totalSec, seg.end + padSec).toFixed(2)),
  }));
}

/**
 * Buduje zwarte okna mowy do szybkiej transkrypcji Whisperem (z pominięciem długiej ciszy/intra/outra):
 * - łączy sąsiednie segmenty VAD w okna do `maxWindowSec` (domyślnie 24 s),
 * - dodaje bezpieczny margines `padSec` na początku i końcu każdego okna,
 * - gdy VAD nie znajdzie wyraźnej ciszy (np. głośna muzyka w tle), dzieli całość na regularne okna
 *   z lekką zakładką, dzięki czemu pasek postępu zawsze idzie płynnie do przodu.
 */
export function buildSpeechWindows(
  samples: Float32Array,
  sampleRate = 16000,
  opts: { maxWindowSec?: number; mergeGapSec?: number; padSec?: number } = {}
): Array<{ start: number; end: number }> {
  const totalSec = samples.length / sampleRate;
  if (totalSec <= 0) return [];
  const maxWindowSec = opts.maxWindowSec ?? 24;
  const mergeGapSec = opts.mergeGapSec ?? 1.8;
  const padSec = opts.padSec ?? 0.35;

  if (totalSec <= maxWindowSec) {
    return [{ start: 0, end: Number(totalSec.toFixed(2)) }];
  }

  const vad = detectSpeechSegmentsVad(samples, sampleRate, {
    minSpeechSec: 0.25,
    minSilenceSec: 0.35,
    padSec: 0.15,
  });

  // Fallback na regularne okna, gdy całe nagranie ma głośne tło bez wykrywalnej ciszy
  if (vad.length === 0) {
    const out: Array<{ start: number; end: number }> = [];
    const stride = Math.max(8, maxWindowSec - 1.5);
    for (let t = 0; t < totalSec; t += stride) {
      const end = Math.min(totalSec, t + maxWindowSec);
      out.push({ start: Number(t.toFixed(2)), end: Number(end.toFixed(2)) });
      if (end >= totalSec) break;
    }
    return out;
  }

  const merged: Array<{ start: number; end: number }> = [];
  for (const seg of vad) {
    const start = Math.max(0, seg.start - padSec);
    const end = Math.min(totalSec, seg.end + padSec);
    const last = merged[merged.length - 1];
    if (last && start - last.end <= mergeGapSec && end - last.start <= maxWindowSec) {
      last.end = end;
    } else if (end - start <= maxWindowSec) {
      merged.push({ start, end });
    } else {
      // Jeśli pojedynczy nieprzerwany blok jest dłuższy niż maxWindowSec, potnij go z lekką zakładką
      const stride = Math.max(8, maxWindowSec - 1.5);
      for (let t = start; t < end; t += stride) {
        const subEnd = Math.min(end, t + maxWindowSec);
        merged.push({ start: t, end: subEnd });
        if (subEnd >= end) break;
      }
    }
  }

  return merged.map((w) => ({
    start: Number(Math.max(0, w.start).toFixed(2)),
    end: Number(Math.min(totalSec, w.end).toFixed(2)),
  }));
}

/**
 * Dzieli długie chunki Whispera (> maxSegSec) na granicy zdań (. ! ?) i przyciąga punkt cięcia
 * do najcichszego dołka energii RMS w pobliżu (±0.4 s) — lepsza synchronizacja z ruchem ust i głosami.
 */
export function splitLongSegmentsAtPauses(
  samples: Float32Array,
  sampleRate: number,
  segments: Array<{ start: number; end: number; text: string }>,
  maxSegSec = 3.8
): Array<{ start: number; end: number; text: string }> {
  const out: Array<{ start: number; end: number; text: string }> = [];

  const snapToEnergyValley = (approxSec: number, minSec: number, maxSec: number): number => {
    const searchStart = Math.max(minSec, approxSec - 0.4);
    const searchEnd = Math.min(maxSec, approxSec + 0.4);
    if (searchEnd <= searchStart + 0.08) return approxSec;

    const win = Math.max(160, Math.floor(sampleRate * 0.04));
    let bestT = approxSec;
    let bestRms = Infinity;
    for (let t = searchStart; t <= searchEnd; t += 0.03) {
      const s0 = Math.max(0, Math.floor(t * sampleRate));
      const s1 = Math.min(samples.length, s0 + win);
      if (s1 <= s0) continue;
      let sumSq = 0;
      for (let i = s0; i < s1; i += 1) sumSq += samples[i] * samples[i];
      const rms = Math.sqrt(sumSq / (s1 - s0));
      if (rms < bestRms) {
        bestRms = rms;
        bestT = t;
      }
    }
    return bestT;
  };

  for (const seg of segments) {
    const dur = seg.end - seg.start;
    const text = seg.text.trim();
    if (!text) continue;
    if (dur < maxSegSec) {
      out.push({ start: seg.start, end: seg.end, text });
      continue;
    }

    const sentences = text
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (sentences.length <= 1) {
      out.push({ start: seg.start, end: seg.end, text });
      continue;
    }

    const totalChars = Math.max(1, sentences.reduce((acc, s) => acc + s.length, 0));
    let cursorSec = seg.start;
    let consumedChars = 0;

    for (let i = 0; i < sentences.length; i += 1) {
      const part = sentences[i];
      consumedChars += part.length;
      const isLast = i === sentences.length - 1;
      const rawBoundary = seg.start + (consumedChars / totalChars) * dur;
      const minNext = cursorSec + 0.45;
      const remainingParts = sentences.length - i - 1;
      const maxNext = seg.end - remainingParts * 0.45;

      const endSec = isLast
        ? seg.end
        : samples.length > 0
          ? snapToEnergyValley(Math.max(minNext, Math.min(maxNext, rawBoundary)), minNext, maxNext)
          : Math.max(minNext, Math.min(maxNext, rawBoundary));

      out.push({
        start: Number(cursorSec.toFixed(2)),
        end: Number(Math.max(cursorSec + 0.4, endSec).toFixed(2)),
        text: part,
      });
      cursorSec = endSec;
    }
  }

  return out;
}

/**
 * Buduje wektor cech do klastrowania (z wagami dopasowanymi pod rozróżnianie aktorów dubbingowych):
 * - pitchLog (waga wysoka, jeśli oba segmenty są dźwięczne)
 * - centroidLog (jasność głosu)
 * - zcr (szorstkość / barwa spółgłoskowa)
 * - 8 znormalizowanych pasm widmowych (formanty / barwa)
 */
function buildFeatureVector(fp: VoiceFingerprint): Float32Array {
  const vec = new Float32Array(3 + TIMBRE_BANDS.length);
  vec[0] = fp.pitchLog * 2.4;      // 1 oktawa różnicy = 2.4 jednostki
  vec[1] = fp.centroidLog * 0.85;  // jasność widmowa
  vec[2] = fp.zcr * 4.5;           // sybilanty / barwa
  for (let b = 0; b < TIMBRE_BANDS.length; b += 1) {
    vec[3 + b] = fp.bands[b] * 0.48; // 8-pasmowy profil barwy głosu
  }
  return vec;
}

function distSq(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return sum;
}

function runKMeans(vectors: Float32Array[], k: number): { assignments: number[]; inertia: number } {
  const n = vectors.length;
  const dim = vectors[0].length;
  // Deterministyczna inicjalizacja farthest-first (k-means++ bez losowości — powtarzalne wyniki!)
  const centers: Float32Array[] = [];
  // Zacznij od elementu najbardziej oddalonego od globalnej średniej (najczystsza separacja)
  const mean = new Float32Array(dim);
  for (const v of vectors) for (let d = 0; d < dim; d += 1) mean[d] += v[d] / n;
  let firstIdx = 0;
  let maxMeanD = -1;
  for (let i = 0; i < n; i += 1) {
    const d = distSq(vectors[i], mean);
    if (d > maxMeanD) {
      maxMeanD = d;
      firstIdx = i;
    }
  }
  centers.push(Float32Array.from(vectors[firstIdx]));

  while (centers.length < k) {
    let bestIdx = 0;
    let bestMinD = -1;
    for (let i = 0; i < n; i += 1) {
      let minD = Infinity;
      for (const c of centers) {
        const d = distSq(vectors[i], c);
        if (d < minD) minD = d;
      }
      if (minD > bestMinD) {
        bestMinD = minD;
        bestIdx = i;
      }
    }
    centers.push(Float32Array.from(vectors[bestIdx]));
  }

  const assignments = new Array<number>(n).fill(0);
  for (let iter = 0; iter < 16; iter += 1) {
    let changed = false;
    for (let i = 0; i < n; i += 1) {
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c += 1) {
        const d = distSq(vectors[i], centers[c]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      if (assignments[i] !== bestC) {
        assignments[i] = bestC;
        changed = true;
      }
    }

    const sums = Array.from({ length: k }, () => new Float64Array(dim));
    const counts = new Array<number>(k).fill(0);
    for (let i = 0; i < n; i += 1) {
      const c = assignments[i];
      counts[c] += 1;
      for (let d = 0; d < dim; d += 1) sums[c][d] += vectors[i][d];
    }
    for (let c = 0; c < k; c += 1) {
      if (counts[c] > 0) {
        for (let d = 0; d < dim; d += 1) centers[c][d] = sums[c][d] / counts[c];
      }
    }
    if (!changed) break;
  }

  let inertia = 0;
  for (let i = 0; i < n; i += 1) inertia += distSq(vectors[i], centers[assignments[i]]);
  return { assignments, inertia };
}

/**
 * Średni silhouette score dla oceny, czy k mówców jest rzeczywiście rozdzielnych.
 */
function computeSilhouetteScore(vectors: Float32Array[], assignments: number[], k: number): number {
  const n = vectors.length;
  if (k <= 1 || n <= k) return 0;

  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const ci = assignments[i];
    let intraSum = 0;
    let intraCount = 0;
    const interSums = new Float64Array(k);
    const interCounts = new Int32Array(k);

    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const d = Math.sqrt(distSq(vectors[i], vectors[j]));
      if (assignments[j] === ci) {
        intraSum += d;
        intraCount += 1;
      } else {
        interSums[assignments[j]] += d;
        interCounts[assignments[j]] += 1;
      }
    }

    const a = intraCount > 0 ? intraSum / intraCount : 0;
    let b = Infinity;
    for (let c = 0; c < k; c += 1) {
      if (c === ci || interCounts[c] === 0) continue;
      const avg = interSums[c] / interCounts[c];
      if (avg < b) b = avg;
    }
    if (!Number.isFinite(b) || (a === 0 && b === 0)) continue;
    total += (b - a) / Math.max(a, b);
  }
  return total / n;
}

/**
 * Redukuje krótkie błędy przypisania („migotanie” mówcy):
 * jeśli krótki fragment (<= 0.8s) stoi między dwoma segmentami tej samej postaci z małą przerwą,
 * przypisujemy go do tej samej postaci.
 */
function smoothSpeakerFlicker(
  segments: Array<{ start: number; end: number; hasReliablePitch: boolean }>,
  assignments: number[]
): void {
  for (let i = 1; i < segments.length - 1; i += 1) {
    const prev = segments[i - 1];
    const cur = segments[i];
    const next = segments[i + 1];
    const dur = cur.end - cur.start;
    const gapBefore = cur.start - prev.end;
    const gapAfter = next.start - cur.end;
    if (
      assignments[i - 1] === assignments[i + 1] &&
      assignments[i] !== assignments[i - 1] &&
      gapBefore <= 0.45 &&
      gapAfter <= 0.45 &&
      (dur <= 0.65 || (!cur.hasReliablePitch && dur <= 1.1))
    ) {
      assignments[i] = assignments[i - 1];
    }
  }
}

function buildTimbreHint(avgPitchHz: number, avgCentroidHz: number): string {
  const pitchTag = avgPitchHz < 130 ? 'niski' : avgPitchHz > 215 ? 'wysoki' : 'średni';
  const brightTag = avgCentroidHz < 950 ? 'ciemny' : avgCentroidHz > 1600 ? 'jasny' : 'neutralny';
  return `${pitchTag} · ${brightTag}`;
}

/**
 * Grupuje segmenty w role postaci po wielowymiarowym odcisku głosu (F0 + barwa widmowa + ZCR).
 */
export function assignSpeakersByVoice(
  samples: Float32Array,
  sampleRate: number,
  segments: Array<{ start: number; end: number; text: string }>,
  speakerCountMode: 'auto' | 1 | 2 | 3 | 4 = 'auto'
): { segments: SpeakerSegment[]; profiles: DetectedSpeakerProfile[] } {
  if (segments.length === 0) return { segments: [], profiles: [] };

  const enriched = segments.map((seg) => {
    const s0 = Math.max(0, Math.floor(seg.start * sampleRate));
    const s1 = Math.min(samples.length, Math.floor(seg.end * sampleRate));
    const slice = s1 > s0 + 400 ? samples.subarray(s0, s1) : new Float32Array(0);
    const fp = slice.length > 0
      ? extractVoiceFingerprint(slice, sampleRate)
      : {
          pitchHz: null,
          pitchLog: 0,
          pitchSpread: 0,
          centroidLog: 0,
          zcr: 0,
          bands: new Float32Array(TIMBRE_BANDS.length),
          rms: 0,
          voicedFrames: 0,
        };
    return { ...seg, fp, hasReliablePitch: fp.pitchHz !== null };
  });

  const validPitches = enriched.map((e) => e.fp.pitchHz).filter((p): p is number => p !== null);
  const avgFallback = validPitches.length
    ? Math.round(validPitches.reduce((a, b) => a + b, 0) / validPitches.length)
    : 165;

  if (speakerCountMode === 1 || segments.length === 1) {
    const avgCent = enriched.reduce((s, e) => s + (e.fp.centroidLog ? 2 ** e.fp.centroidLog : 1200), 0) / enriched.length;
    return {
      segments: enriched.map((e) => ({
        start: e.start,
        end: e.end,
        text: e.text,
        pitchHz: e.fp.pitchHz ?? undefined,
        speakerIndex: 0,
      })),
      profiles: [
        {
          speakerIndex: 0,
          label: 'Narrator',
          color: SPEAKER_PALETTE[0],
          avatarEmoji: SPEAKER_EMOJIS[0],
          avgPitchHz: avgFallback,
          timbreHint: buildTimbreHint(avgFallback, avgCent),
          cueCount: enriched.length,
          recommendedPreset: 'studio_pro',
        },
      ],
    };
  }

  // Indeksy segmentów z użytecznym profilem głosowym (wymaga choć 1 ramki mowy)
  const validIndices = enriched
    .map((e, i) => (e.fp.voicedFrames > 0 || e.fp.pitchHz !== null ? i : -1))
    .filter((i) => i >= 0);

  if (validIndices.length < 2) {
    return {
      segments: enriched.map((e) => ({
        start: e.start,
        end: e.end,
        text: e.text,
        pitchHz: e.fp.pitchHz ?? undefined,
        speakerIndex: 0,
      })),
      profiles: [
        {
          speakerIndex: 0,
          label: 'Postać 1',
          color: SPEAKER_PALETTE[0],
          avatarEmoji: SPEAKER_EMOJIS[0],
          avgPitchHz: avgFallback,
          cueCount: enriched.length,
          recommendedPreset: 'clean',
        },
      ],
    };
  }

  // Uzupełnij brakujący F0 średnią przed budową wektora (barwa widmowa nadal działa!)
  const avgPitchLog = Math.log2(Math.max(55, avgFallback));
  const vectors = validIndices.map((idx) => {
    const fp = enriched[idx].fp;
    const patched: VoiceFingerprint = fp.pitchHz !== null ? fp : { ...fp, pitchLog: avgPitchLog };
    return buildFeatureVector(patched);
  });

  // Wybór optymalnej liczby mówców
  let bestAssignments: number[];
  if (speakerCountMode === 'auto') {
    const maxK = Math.min(4, validIndices.length);
    let bestK = 1;
    let bestScore = 0.28; // minimalny próg silhouette, by nie rozbijać jednego lektora na 2 postacie
    bestAssignments = new Array<number>(validIndices.length).fill(0);

    // Sprawdź czy w ogóle istnieje realny rozrzut wysokości lub barwy między wypowiedziami
    let maxPairDist = 0;
    for (let i = 0; i < vectors.length; i += 1) {
      for (let j = i + 1; j < vectors.length; j += 1) {
        const d = Math.sqrt(distSq(vectors[i], vectors[j]));
        if (d > maxPairDist) maxPairDist = d;
      }
    }

    if (maxPairDist >= 1.15) {
      for (let k = 2; k <= maxK; k += 1) {
        // Dla małych próbek (2 segmenty) pozwalamy na k=2 tylko przy bardzo wyraźnej różnicy głosów
        if (validIndices.length === 2 && k === 2 && maxPairDist < 1.6) continue;
        const { assignments } = runKMeans(vectors, k);
        // Sprawdź, czy każdy klaster ma sensowną liczbę elementów
        const sil = validIndices.length === 2 ? 0.55 : computeSilhouetteScore(vectors, assignments, k);
        if (sil > bestScore) {
          bestScore = sil;
          bestK = k;
          bestAssignments = assignments;
        }
      }
    }
    if (bestK === 1) {
      bestAssignments = new Array<number>(validIndices.length).fill(0);
    }
  } else {
    const k = Math.min(speakerCountMode, validIndices.length);
    bestAssignments = runKMeans(vectors, k).assignments;
  }

  // Wpisz przypisania do pełnej tablicy segmentów
  const fullAssignments = new Array<number>(enriched.length).fill(0);
  validIndices.forEach((segIdx, vIdx) => {
    fullAssignments[segIdx] = bestAssignments[vIdx];
  });

  // Uzupełnij segmenty bez użytecznego profilu ostatnim mówcą
  const validSet = new Set(validIndices);
  let lastSpeaker = bestAssignments[0] ?? 0;
  for (let i = 0; i < enriched.length; i += 1) {
    if (!validSet.has(i)) fullAssignments[i] = lastSpeaker;
    else lastSpeaker = fullAssignments[i];
  }

  // Anti-flicker (w trybie auto albo gdy segment jest bardzo krótki)
  if (enriched.length >= 3) {
    smoothSpeakerFlicker(enriched, fullAssignments);
  }

  // Przenumeruj aktywne klastry i posortuj rosnąco po wysokości głosu
  const used = [...new Set(fullAssignments)];
  const clusterStats = used
    .map((c) => {
      const items = enriched.filter((_, i) => fullAssignments[i] === c);
      const hzList = items.map((e) => e.fp.pitchHz).filter((p): p is number => p !== null);
      const avgPitchHz = hzList.length ? Math.round(hzList.reduce((a, b) => a + b, 0) / hzList.length) : avgFallback;
      const centList = items.filter((e) => e.fp.centroidLog > 0).map((e) => 2 ** e.fp.centroidLog);
      const avgCentroidHz = centList.length ? centList.reduce((a, b) => a + b, 0) / centList.length : 1200;
      return { oldIdx: c, avgPitchHz, avgCentroidHz, cueCount: items.length };
    })
    .sort((a, b) => a.avgPitchHz - b.avgPitchHz);

  const remap = new Map<number, number>();
  const profiles: DetectedSpeakerProfile[] = clusterStats.map((st, newIdx) => {
    remap.set(st.oldIdx, newIdx);
    const preset: DetectedSpeakerProfile['recommendedPreset'] =
      st.avgPitchHz < 125 ? 'boss' : st.avgPitchHz > 235 ? 'high' : 'clean';
    return {
      speakerIndex: newIdx,
      label: clusterStats.length === 1 ? 'Narrator' : `Postać ${newIdx + 1}`,
      color: SPEAKER_PALETTE[newIdx % SPEAKER_PALETTE.length],
      avatarEmoji: SPEAKER_EMOJIS[newIdx % SPEAKER_EMOJIS.length],
      avgPitchHz: st.avgPitchHz,
      timbreHint: buildTimbreHint(st.avgPitchHz, st.avgCentroidHz),
      cueCount: st.cueCount,
      recommendedPreset: preset,
    };
  });

  return {
    segments: enriched.map((e, i) => ({
      start: e.start,
      end: e.end,
      text: e.text,
      pitchHz: e.fp.pitchHz ?? undefined,
      speakerIndex: remap.get(fullAssignments[i]) ?? 0,
    })),
    profiles,
  };
}
