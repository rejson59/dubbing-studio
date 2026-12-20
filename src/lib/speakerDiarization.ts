/**
 * Przetwarzanie audio w przeglądarce pod kątem automatycznego tworzenia napisów z głosów postaci:
 * - resampling do 16 kHz mono (wymagane przez Whisper)
 * - lekka segmentacja mowy po energii (VAD offline — działa bez modeli AI)
 * - estymacja wysokości głosu (pitch F0 metodą autokorelacji) i energii
 * - klastrowanie mówców (diaryzacja akustyczna na 1–4 role postaci)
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
  recommendedPreset: 'studio_pro' | 'clean' | 'boss' | 'high';
}

const SPEAKER_PALETTE = ['#ffe600', '#00d8ff', '#ff5b7f', '#38d9a9'];
const SPEAKER_EMOJIS = ['🎙️', '🎭', '🗣️', '🎧'];

/**
 * Resampluje AudioBuffer do 16 kHz mono Float32Array (standard Whisper).
 */
export async function resampleBufferTo16kMono(buffer: AudioBuffer): Promise<Float32Array> {
  const targetSr = 16000;
  const duration = buffer.duration;
  const targetLen = Math.max(1, Math.ceil(duration * targetSr));

  // Szybka ścieżka bez OfflineAudioContext, gdy bufor ma już 16 kHz
  if (buffer.sampleRate === targetSr) {
    const out = new Float32Array(buffer.length);
    const chCount = buffer.numberOfChannels;
    for (let c = 0; c < chCount; c += 1) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < buffer.length; i += 1) out[i] += data[i] / chCount;
    }
    return out;
  }

  // OfflineAudioContext daje bardzo czyste filtrowanie antyaliasingowe
  if (typeof OfflineAudioContext !== 'undefined') {
    const offline = new OfflineAudioContext(1, targetLen, targetSr);
    const src = offline.createBufferSource();
    src.buffer = buffer;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  }

  // Fallback liniowy (np. środowisko Node)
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
 * Estymacja mediany wysokości głosu (F0 w Hz) dla fragmentu mono 16 kHz za pomocą autokorelacji.
 * Zwraca `null`, gdy fragment jest ciszą lub szumem bez wyraźnej okresowości.
 */
export function estimateSegmentPitchHz(samples: Float32Array, sampleRate = 16000): number | null {
  const frameLen = Math.min(1024, Math.floor(sampleRate * 0.04));
  const hop = Math.floor(frameLen * 0.75);
  const minLag = Math.floor(sampleRate / 380);
  const maxLag = Math.floor(sampleRate / 70);
  const pitches: number[] = [];

  for (let start = 0; start + frameLen < samples.length && pitches.length < 40; start += hop) {
    let energy = 0;
    for (let i = 0; i < frameLen; i += 1) energy += samples[start + i] * samples[start + i];
    const rms = Math.sqrt(energy / frameLen);
    if (rms < 0.025) continue;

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

    // Wybierz pierwszy wyraźny szczyt lokalny >= 0.90 * bestCorr,
    // żeby uniknąć subharmonik (np. 90 Hz zamiast 270 Hz).
    if (bestCorr > 0.42) {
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

  // Próg adaptacyjny na bazie 25. percentyla hałasu tła i maksimum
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
 * Grupuje segmenty w role postaci po wysokości głosu F0 (prosta lokalna diaryzacja akustyczna).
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
    const pitchHz = slice.length > 0 ? estimateSegmentPitchHz(slice, sampleRate) : null;
    return { ...seg, pitchHz };
  });

  if (speakerCountMode === 1 || segments.length === 1) {
    const valid = enriched.map((e) => e.pitchHz).filter((p): p is number => p !== null);
    const avg = valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : 165;
    return {
      segments: enriched.map((e) => ({ ...e, pitchHz: e.pitchHz ?? undefined, speakerIndex: 0 })),
      profiles: [
        {
          speakerIndex: 0,
          label: 'Narrator',
          color: SPEAKER_PALETTE[0],
          avatarEmoji: SPEAKER_EMOJIS[0],
          avgPitchHz: avg,
          recommendedPreset: 'studio_pro',
        },
      ],
    };
  }

  const pitched = enriched.map((e) => e.pitchHz).filter((p): p is number => p !== null);
  if (pitched.length < 2) {
    return {
      segments: enriched.map((e) => ({ ...e, pitchHz: e.pitchHz ?? undefined, speakerIndex: 0 })),
      profiles: [
        {
          speakerIndex: 0,
          label: 'Postać 1',
          color: SPEAKER_PALETTE[0],
          avatarEmoji: SPEAKER_EMOJIS[0],
          avgPitchHz: 165,
          recommendedPreset: 'clean',
        },
      ],
    };
  }

  const sortedPitches = [...pitched].sort((a, b) => a - b);
  const spread = sortedPitches[sortedPitches.length - 1] - sortedPitches[0];

  let k: number;
  if (speakerCountMode === 'auto') {
    if (spread < 32) k = 1;
    else if (spread < 85) k = 2;
    else if (spread < 135) k = 3;
    else k = 4;
    k = Math.min(k, Math.max(1, Math.floor(pitched.length / 2) + 1));
  } else {
    k = Math.min(speakerCountMode, pitched.length);
  }

  if (k <= 1) {
    const avg = Math.round(pitched.reduce((a, b) => a + b, 0) / pitched.length);
    return {
      segments: enriched.map((e) => ({ ...e, pitchHz: e.pitchHz ?? undefined, speakerIndex: 0 })),
      profiles: [
        {
          speakerIndex: 0,
          label: 'Postać 1',
          color: SPEAKER_PALETTE[0],
          avatarEmoji: SPEAKER_EMOJIS[0],
          avgPitchHz: avg,
          recommendedPreset: 'clean',
        },
      ],
    };
  }

  // K-means 1D na F0 w skali logarytmicznej (półtony są percepcyjnie równomierne!)
  const toLog = (hz: number) => Math.log2(Math.max(55, hz));
  const centers: number[] = [];
  for (let i = 0; i < k; i += 1) {
    const idx = Math.floor(((i + 0.5) / k) * sortedPitches.length);
    centers.push(toLog(sortedPitches[Math.min(sortedPitches.length - 1, idx)]));
  }

  const assignments = new Array<number>(enriched.length).fill(0);
  for (let iter = 0; iter < 12; iter += 1) {
    const sums = new Array<number>(k).fill(0);
    const counts = new Array<number>(k).fill(0);
    for (let i = 0; i < enriched.length; i += 1) {
      const p = enriched[i].pitchHz;
      if (p === null) continue;
      const lp = toLog(p);
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c += 1) {
        const d = Math.abs(lp - centers[c]);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      assignments[i] = best;
      sums[best] += lp;
      counts[best] += 1;
    }
    for (let c = 0; c < k; c += 1) {
      if (counts[c] > 0) centers[c] = sums[c] / counts[c];
    }
  }

  // Uzupełnij segmenty bez wyraźnego F0 ostatnim rozpoznanym mówcą
  let lastSpeaker = 0;
  for (let i = 0; i < enriched.length; i += 1) {
    if (enriched[i].pitchHz === null) assignments[i] = lastSpeaker;
    else lastSpeaker = assignments[i];
  }

  // Przenumeruj puste klastry i posortuj rosnąco po wysokości głosu
  const used = [...new Set(assignments)];
  const clusterStats = used
    .map((c) => {
      const hzList = enriched.filter((_, i) => assignments[i] === c && enriched[i].pitchHz !== null).map((e) => e.pitchHz!);
      const avgPitchHz = hzList.length ? Math.round(hzList.reduce((a, b) => a + b, 0) / hzList.length) : 165;
      return { oldIdx: c, avgPitchHz };
    })
    .sort((a, b) => a.avgPitchHz - b.avgPitchHz);

  const remap = new Map<number, number>();
  const profiles: DetectedSpeakerProfile[] = clusterStats.map((st, newIdx) => {
    remap.set(st.oldIdx, newIdx);
    const preset: DetectedSpeakerProfile['recommendedPreset'] =
      st.avgPitchHz < 125 ? 'boss' : st.avgPitchHz > 240 ? 'high' : 'clean';
    return {
      speakerIndex: newIdx,
      label: `Postać ${newIdx + 1}`,
      color: SPEAKER_PALETTE[newIdx % SPEAKER_PALETTE.length],
      avatarEmoji: SPEAKER_EMOJIS[newIdx % SPEAKER_EMOJIS.length],
      avgPitchHz: st.avgPitchHz,
      recommendedPreset: preset,
    };
  });

  return {
    segments: enriched.map((e, i) => ({
      ...e,
      pitchHz: e.pitchHz ?? undefined,
      speakerIndex: remap.get(assignments[i]) ?? 0,
    })),
    profiles,
  };
}
