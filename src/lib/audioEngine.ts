import type {
  BuiltinBgmId,
  BuiltinSfxId,
  DubCharacter,
  DubCue,
  DubbingProject,
} from '../types/dubbing';
import { loadMediaBlob } from './audioStore.ts';
import { backgroundIdOf, replacedInterval, voicelessCurve, type Interval } from './backgroundTrack.ts';
import { mixMusicIntoChannels, type SpeechInterval } from './ducking.ts';
import { measurePeakDb, normalizeLoudnessInPlace, resolveMasterLufs, type LoudnessResult } from './loudness.ts';
import { capClipGain, highpassRumble, mixDown, peakOf, refinePlaybackGain, speechLevel } from './matchLoudness.ts';
import { calcProjectTotalDuration, placeTakes } from './timecode.ts';

let sharedCtx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!sharedCtx || sharedCtx.state === 'closed') {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedCtx = new AC();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export async function decodeBlobToAudioBuffer(blob: Blob): Promise<AudioBuffer> {
  const arr = await blob.arrayBuffer();
  const ctx = getAudioContext();
  return ctx.decodeAudioData(arr.slice(0));
}

export function createPcmAudioBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
  const safeLen = Math.max(1, Math.floor(length));
  try {
    return new AudioBuffer({ numberOfChannels: channels, length: safeLen, sampleRate });
  } catch {
    return getAudioContext().createBuffer(channels, safeLen, sampleRate);
  }
}

export function computeWaveformBars(buffer: AudioBuffer, barCount = 64): number[] {
  const data = buffer.getChannelData(0);
  if (data.length === 0) return new Array(barCount).fill(0.06);
  const step = Math.max(1, Math.floor(data.length / barCount));
  const bars: number[] = [];
  let maxVal = 0.001;
  for (let i = 0; i < barCount; i += 1) {
    const start = i * step;
    const end = Math.min(data.length, start + step);
    let peak = 0;
    for (let j = start; j < end; j += 1) {
      const a = Math.abs(data[j]);
      if (a > peak) peak = a;
    }
    bars.push(peak);
    if (peak > maxVal) maxVal = peak;
  }
  return bars.map((v) => Math.max(0.05, Math.min(1, v / maxVal)));
}

export const RAW_MIC_KEY = 'dubbing_studio_raw_mic_v1';
export const AUTO_TRIM_KEY = 'dubbing_studio_auto_trim_v1';

export function getStudioMicConstraints(rawStudioMode: boolean, deviceId?: string): MediaStreamConstraints {
  const audio: MediaTrackConstraints = {
    echoCancellation: !rawStudioMode,
    noiseSuppression: !rawStudioMode,
    autoGainControl: false,
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  };
  if (deviceId) audio.deviceId = { exact: deviceId };
  return { audio };
}

export function getStudioRecorderConfig(): { mime: string; options?: MediaRecorderOptions } {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
  const mime =
    typeof MediaRecorder !== 'undefined' ? candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '' : '';
  if (!mime) return { mime: '', options: { audioBitsPerSecond: 192000 } };
  return { mime, options: { mimeType: mime, audioBitsPerSecond: 192000 } };
}

export function sliceAudioBuffer(buffer: AudioBuffer, trimStart = 0, trimEnd = 0): AudioBuffer {
  const sr = buffer.sampleRate;
  const startSample = Math.max(0, Math.floor(trimStart * sr));
  const endSec = trimEnd > trimStart ? trimEnd : buffer.duration;
  const endSample = Math.min(buffer.length, Math.max(startSample + 256, Math.floor(endSec * sr)));
  const len = endSample - startSample;
  const out = createPcmAudioBuffer(buffer.numberOfChannels, len, sr);
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    out.copyToChannel(buffer.getChannelData(c).subarray(startSample, endSample), c);
  }
  return out;
}

export function detectSpeechBounds(
  buffer: AudioBuffer,
  padHeadSec = 0.12,
  padTailSec = 0.35
): { trimStart: number; trimEnd: number; savedSec: number } {
  const sr = buffer.sampleRate;
  const ch = buffer.getChannelData(0);
  const totalSec = buffer.duration;
  if (ch.length < sr * 0.4 || totalSec < 0.5) return { trimStart: 0, trimEnd: 0, savedSec: 0 };

  const win = Math.max(128, Math.floor(sr * 0.02));
  const frameCount = Math.floor(ch.length / win);
  if (frameCount < 8) return { trimStart: 0, trimEnd: 0, savedSec: 0 };

  const rmsArr = new Float32Array(frameCount);
  let peakRms = 0;
  for (let f = 0; f < frameCount; f += 1) {
    let sum = 0;
    const base = f * win;
    for (let i = 0; i < win; i += 1) {
      const s = ch[base + i];
      sum += s * s;
    }
    const r = Math.sqrt(sum / win);
    rmsArr[f] = r;
    if (r > peakRms) peakRms = r;
  }
  if (peakRms < 0.008) return { trimStart: 0, trimEnd: 0, savedSec: 0 };

  const sorted = Array.from(rmsArr).sort((a, b) => a - b);
  const floorRms = sorted[Math.max(0, Math.floor(sorted.length * 0.15))];
  const threshold = Math.max(0.004, Math.min(peakRms * 0.12, Math.max(floorRms * 2.5, peakRms * 0.04)));

  const busy = (frame: number, step: number) => {
    let loud = 0;
    for (let i = 0; i < 5; i += 1) if ((rmsArr[frame + i * step] ?? 0) >= threshold) loud += 1;
    return loud >= 3;
  };
  let firstFrame = -1;
  let lastFrame = -1;
  for (let f = 0; f < frameCount; f += 1) {
    if (rmsArr[f] < threshold) continue;
    // A click of the mouse is over in a moment; a voice fills most of the neighbouring 0.1 s.
    if (firstFrame === -1 && busy(f, 1)) firstFrame = f;
    if (busy(f, -1)) lastFrame = f;
  }
  if (firstFrame === -1 || lastFrame === -1) return { trimStart: 0, trimEnd: 0, savedSec: 0 };

  let startSec = Math.max(0, (firstFrame * win) / sr - padHeadSec);
  let endSec = Math.min(totalSec, ((lastFrame + 1) * win) / sr + padTailSec);
  startSec = Math.floor(startSec * 50) / 50;
  endSec = Math.ceil(endSec * 50) / 50;
  if (startSec < 0.05) startSec = 0;
  if (totalSec - endSec < 0.07) endSec = totalSec;

  const finalDur = endSec - startSec;
  if (finalDur < 0.35) return { trimStart: 0, trimEnd: 0, savedSec: 0 };
  const savedSec = Math.max(0, totalSec - finalDur);
  if (savedSec < 0.12) return { trimStart: 0, trimEnd: 0, savedSec: 0 };

  return {
    trimStart: Number(startSec.toFixed(2)),
    trimEnd: endSec >= totalSec - 0.02 ? 0 : Number(endSec.toFixed(2)),
    savedSec: Number(savedSec.toFixed(2)),
  };
}

/** Dynamic programming continuous narration splitter (inspired by ODLOTek Studio). */
export function splitContinuousNarration(
  buffer: AudioBuffer,
  texts: readonly string[]
): Array<{ startSec: number; endSec: number }> {
  if (texts.length === 0) return [];
  const sr = buffer.sampleRate;
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const src = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i += 1) mono[i] += src[i] / buffer.numberOfChannels;
  }
  const bounds = detectSpeechBounds(buffer, 0.04, 0.06);
  const startSec = bounds.trimStart;
  const endSec = bounds.trimEnd > startSec ? bounds.trimEnd : buffer.duration;
  const count = texts.length;
  if (count === 1) return [{ startSec, endSec }];

  const usableSec = Math.max(0.35 * count, endSec - startSec);
  const frameSec = 0.02;
  const frameSamples = Math.max(128, Math.round(sr * frameSec));
  const rms: number[] = [];
  let peak = 0;
  for (let base = 0; base < mono.length; base += frameSamples) {
    const end = Math.min(mono.length, base + frameSamples);
    let pwr = 0;
    for (let i = base; i < end; i += 1) pwr += mono[i] * mono[i];
    const v = Math.sqrt(pwr / Math.max(1, end - base));
    rms.push(v);
    if (v > peak) peak = v;
  }
  const ordered = [...rms].sort((a, b) => a - b);
  const floor = ordered[Math.min(ordered.length - 1, Math.floor(ordered.length * 0.15))] ?? 0;
  const silenceThr = Math.max(0.008, Math.min(peak * 0.16, floor * 2.3));

  const firstFrame = Math.max(0, Math.floor(startSec / frameSec));
  const lastFrame = Math.min(rms.length - 1, Math.ceil(endSec / frameSec));
  const pauses: Array<{ at: number; length: number }> = [];
  let qStart = -1;
  for (let f = firstFrame; f <= lastFrame + 1; f += 1) {
    const quiet = f <= lastFrame && rms[f] <= silenceThr;
    if (quiet && qStart < 0) qStart = f;
    if ((!quiet || f === lastFrame + 1) && qStart >= 0) {
      const length = (f - qStart) * frameSec;
      if (length >= 0.16) pauses.push({ at: (qStart + (f - qStart) / 2) * frameSec, length });
      qStart = -1;
    }
  }

  const weights = texts.map((text) => {
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    const punct = (text.match(/[,.!?;:—–-]/g) ?? []).length;
    return Math.max(1, words + punct * 1.4 + Math.min(8, text.length / 32));
  });
  const totalW = weights.reduce((a, b) => a + b, 0);
  const expected: number[] = [];
  let acc = 0;
  for (let i = 0; i < count - 1; i += 1) {
    acc += weights[i];
    expected.push(startSec + usableSec * (acc / totalW));
  }

  const candidates = pauses.filter((p) => p.at > startSec + 0.1 && p.at < endSec - 0.1);
  const minClip = 0.28;
  const boundaries: number[] = [];

  if (candidates.length >= count - 1) {
    const n = count - 1;
    const m = candidates.length;
    const dp: number[][] = Array.from({ length: n }, () => new Array(m).fill(Infinity));
    const from: number[][] = Array.from({ length: n }, () => new Array(m).fill(-1));
    const cost = (i: number, j: number) =>
      Math.abs(candidates[j].at - expected[i]) - Math.min(0.55, candidates[j].length) * 0.45;
    for (let j = 0; j < m; j += 1) {
      if (candidates[j].at >= startSec + minClip) dp[0][j] = cost(0, j);
    }
    for (let i = 1; i < n; i += 1) {
      for (let j = 0; j < m; j += 1) {
        if (candidates[j].at >= endSec - minClip * (n - i)) continue;
        for (let k = 0; k < j; k += 1) {
          if (!Number.isFinite(dp[i - 1][k])) continue;
          if (candidates[j].at - candidates[k].at < minClip) continue;
          const v = dp[i - 1][k] + cost(i, j);
          if (v < dp[i][j]) {
            dp[i][j] = v;
            from[i][j] = k;
          }
        }
      }
    }
    let best = -1;
    let bestC = Infinity;
    for (let j = 0; j < m; j += 1) {
      if (!Number.isFinite(dp[n - 1][j]) || candidates[j].at > endSec - minClip) continue;
      const v = dp[n - 1][j];
      if (v < bestC) {
        bestC = v;
        best = j;
      }
    }
    if (best >= 0) {
      const picked = new Array(n).fill(0);
      let cur = best;
      for (let i = n - 1; i >= 0; i -= 1) {
        picked[i] = cur;
        cur = from[i][cur];
      }
      picked.forEach((idx) => boundaries.push(candidates[idx].at));
    }
  }

  if (boundaries.length !== count - 1) {
    boundaries.length = 0;
    for (let i = 0; i < count - 1; i += 1) {
      const target = expected[i];
      let bestF = Math.round(target / frameSec);
      let bestV = Infinity;
      for (let f = Math.max(firstFrame, Math.round((target - 0.35) / frameSec)); f <= Math.min(lastFrame, Math.round((target + 0.35) / frameSec)); f += 1) {
        if ((rms[f] ?? Infinity) < bestV) {
          bestV = rms[f];
          bestF = f;
        }
      }
      boundaries.push(bestF * frameSec);
    }
  }

  for (let i = 0; i < boundaries.length; i += 1) {
    const lo = (i ? boundaries[i - 1] : startSec) + minClip;
    const hi = endSec - minClip * (count - 1 - i);
    boundaries[i] = Math.max(lo, Math.min(hi, boundaries[i]));
  }

  const out: Array<{ startSec: number; endSec: number }> = [];
  let cursor = startSec;
  for (let i = 0; i < count; i += 1) {
    const stop = i === count - 1 ? endSec : boundaries[i];
    out.push({ startSec: cursor, endSec: stop });
    cursor = stop;
  }
  return out;
}

export function proposeTakeCuts(buffer: AudioBuffer, texts: readonly string[], markers: readonly number[]): number[] {
  const ranges = splitContinuousNarration(buffer, texts);
  if (!ranges.length) return [];
  const start = ranges[0].startSec;
  const end = ranges[ranges.length - 1].endSec;
  const cuts = ranges.slice(0, -1).map((r) => r.endSec);
  for (let i = 0; i < Math.min(markers.length, cuts.length); i += 1) {
    const m = markers[i];
    const lo = i === 0 ? start : cuts[i - 1];
    const hi = Number.isFinite(markers[i + 1]) ? Math.min(end, markers[i + 1]) : end;
    if (Number.isFinite(m) && m > lo + 0.08 && m < hi - 0.08) cuts[i] = m;
  }
  return [start, ...cuts, end];
}

function removeDcAndFade(samples: Float32Array, sampleRate: number, fadeInSec = 0.008, fadeOutSec = 0.015): Float32Array {
  const n = samples.length;
  if (n === 0) return samples;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += samples[i];
  const mean = sum / n;
  const out = new Float32Array(n);
  const fIn = Math.min(Math.floor(sampleRate * Math.max(0.004, fadeInSec)), Math.floor(n / 3));
  const fOut = Math.min(Math.floor(sampleRate * Math.max(0.008, fadeOutSec)), Math.floor(n / 3));
  for (let i = 0; i < n; i += 1) {
    let v = samples[i] - mean;
    if (i < fIn) v *= i / Math.max(1, fIn);
    else if (i >= n - fOut) v *= (n - 1 - i) / Math.max(1, fOut);
    out[i] = v;
  }
  return out;
}

/** The recording as it was made: only cut to the chosen part, joined to mono and set to the volume of the clip. */
export function cutTake(
  raw: AudioBuffer,
  cue: Pick<DubCue, 'trimStart' | 'trimEnd' | 'fadeInSec' | 'fadeOutSec' | 'clipGain'>,
  origRms?: number
): AudioBuffer {
  const sliced = sliceAudioBuffer(raw, cue.trimStart, cue.trimEnd);
  const mono = new Float32Array(sliced.length);
  for (let c = 0; c < sliced.numberOfChannels; c += 1) {
    const ch = sliced.getChannelData(c);
    for (let i = 0; i < sliced.length; i += 1) mono[i] += ch[i] / sliced.numberOfChannels;
  }
  const faded = highpassRumble(removeDcAndFade(mono, sliced.sampleRate, cue.fadeInSec, cue.fadeOutSec), sliced.sampleRate);
  const peak = peakOf(faded);
  const takeLevel = speechLevel(faded, sliced.sampleRate);
  let gain = capClipGain(cue.clipGain, takeLevel, origRms ?? 0, peak);
  const apply = (g: number) => {
    const shaped = new Float32Array(faded.length);
    for (let i = 0; i < faded.length; i += 1) shaped[i] = Math.max(-0.98, Math.min(0.98, faded[i] * g));
    return shaped;
  };
  let shaped = apply(gain);
  if (origRms && origRms > 1e-5) {
    gain = refinePlaybackGain(gain, speechLevel(shaped, sliced.sampleRate), origRms, peak);
    shaped = apply(gain);
  }
  const out = createPcmAudioBuffer(1, faded.length, sliced.sampleRate);
  out.copyToChannel(shaped, 0);
  return out;
}

export function renderDemoBabble(text: string, durationSec: number, basePitchHz: number, sampleRate = 48000): AudioBuffer {
  const safeDur = Math.max(0.3, durationSec);
  const totalSamples = Math.max(1, Math.ceil(safeDur * sampleRate));
  const buf = createPcmAudioBuffer(1, totalSamples, sampleRate);
  const trimmed = text.trim();
  if (!trimmed || /^[.…]+$/.test(trimmed)) return buf;

  const out = buf.getChannelData(0);
  const words = trimmed.split(/\s+/).filter(Boolean);
  const isLoud = trimmed === trimmed.toUpperCase() && trimmed.length > 4;
  const masterGain = isLoud ? 0.18 : 0.13;

  const punctUnits = words.map((w) => (/(\.\.\.|…|[.!?])$/.test(w) ? 3.2 : /[,;:–—]$/.test(w) ? 1.5 : 0.45));
  const wordUnits = words.map((w) => Math.max(2.2, w.length));
  const totalUnits = Math.max(1, wordUnits.reduce((a, b) => a + b, 0) + punctUnits.reduce((a, b) => a + b, 0));
  const usable = Math.max(0.25, safeDur - 0.12);
  let t = 0.04;
  const invSr = 1 / sampleRate;

  for (let wi = 0; wi < words.length; wi += 1) {
    const w = words[wi];
    const cleanLen = w.replace(/[^a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ0-9]/g, '').length;
    if (cleanLen === 0) {
      t += (punctUnits[wi] / totalUnits) * usable;
      continue;
    }
    const syllables = Math.max(1, Math.min(5, Math.ceil(cleanLen / 2.7)));
    const wDur = (wordUnits[wi] / totalUnits) * usable;
    const step = wDur / syllables;
    const cutoff = isLoud ? 1400 : 950;
    const lpAlpha = Math.min(0.95, (2 * Math.PI * cutoff) / (2 * Math.PI * cutoff + sampleRate));

    for (let s = 0; s < syllables; s += 1) {
      const code = w.charCodeAt(Math.min(w.length - 1, s * 2));
      const ratio = 0.88 + ((code % 9) / 8) * 0.28;
      const f0 = basePitchHz * ratio * (isLoud ? 1.1 : 1);
      const f1 = f0 * (s === syllables - 1 && w.includes('?') ? 1.25 : 0.9);
      const blip = Math.max(0.03, step * 0.72);
      const startIdx = Math.max(0, Math.floor(t * sampleRate));
      const lenIdx = Math.min(totalSamples - startIdx, Math.ceil(blip * sampleRate));
      const atk = Math.max(1, Math.floor(0.01 * sampleRate));
      let phase = 0;
      let lp = 0;
      for (let k = 0; k < lenIdx; k += 1) {
        const u = k / Math.max(1, lenIdx);
        phase += (f0 + (f1 - f0) * u) * invSr;
        if (phase >= 1) phase -= 1;
        const raw = isLoud ? 2 * phase - 1 : 4 * Math.abs(phase - 0.5) - 1;
        lp += lpAlpha * (raw - lp);
        const env = k < atk ? k / atk : Math.exp(-4.8 * ((k - atk) / Math.max(1, lenIdx - atk)));
        out[startIdx + k] += lp * env * masterGain;
      }
      t += step;
    }
    t += (punctUnits[wi] / totalUnits) * usable;
    if (t >= safeDur - 0.04) break;
  }
  return buf;
}

/** Synthesize built-in procedural SFX clips cleanly in JS PCM. */
export function synthesizeSfx(id: BuiltinSfxId, sampleRate = 48000): AudioBuffer {
  const specs: Record<BuiltinSfxId, number> = {
    'vine-boom': 1.2,
    whoosh: 0.65,
    'beep-censor': 0.55,
    pop: 0.16,
    'door-knock': 0.75,
    'radio-static': 0.85,
    alert: 0.7,
    rimshot: 1.15,
    ding: 0.85,
  };
  const dur = specs[id] ?? 0.6;
  const len = Math.ceil(dur * sampleRate);
  const buf = createPcmAudioBuffer(1, len, sampleRate);
  const out = buf.getChannelData(0);

  if (id === 'vine-boom') {
    let ph = 0;
    for (let i = 0; i < len; i += 1) {
      const t = i / sampleRate;
      const freq = 38 + 110 * Math.exp(-t * 14);
      ph += (2 * Math.PI * freq) / sampleRate;
      const env = Math.exp(-t * 3.1) * Math.min(1, t / 0.008);
      out[i] = Math.tanh(Math.sin(ph) * 1.9 + Math.sin(ph * 0.5) * 0.6) * env * 0.78;
    }
  } else if (id === 'whoosh') {
    let lp = 0;
    for (let i = 0; i < len; i += 1) {
      const u = i / len;
      const env = Math.sin(u * Math.PI) ** 1.5;
      const cutoff = 180 + Math.sin(u * Math.PI) * 2600;
      const alpha = Math.min(0.95, (2 * Math.PI * cutoff) / sampleRate);
      const n = Math.random() * 2 - 1;
      lp += alpha * (n - lp);
      out[i] = lp * env * 0.68;
    }
  } else if (id === 'beep-censor') {
    for (let i = 0; i < len; i += 1) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.006) * Math.min(1, (dur - t) / 0.012);
      out[i] = Math.sin(2 * Math.PI * 1000 * t) * env * 0.42;
    }
  } else if (id === 'pop') {
    let ph = 0;
    for (let i = 0; i < len; i += 1) {
      const t = i / sampleRate;
      const f = 140 + 480 * Math.exp(-t * 45);
      ph += (2 * Math.PI * f) / sampleRate;
      out[i] = Math.sin(ph) * Math.exp(-t * 28) * 0.7;
    }
  } else if (id === 'door-knock') {
    const hits = [0.02, 0.22, 0.42];
    for (const h of hits) {
      const start = Math.floor(h * sampleRate);
      const hitLen = Math.floor(0.14 * sampleRate);
      for (let k = 0; k < hitLen && start + k < len; k += 1) {
        const t = k / sampleRate;
        const body = Math.sin(2 * Math.PI * (125 + 65 * Math.exp(-t * 40)) * t);
        const snap = (Math.random() * 2 - 1) * Math.exp(-t * 95) * 0.45;
        out[start + k] += (body * Math.exp(-t * 32) + snap) * 0.65;
      }
    }
  } else if (id === 'radio-static') {
    let last = 0;
    for (let i = 0; i < len; i += 1) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.02) * Math.min(1, (dur - t) / 0.04);
      const w = (Math.random() * 2 - 1) * 0.35;
      const bp = (w - last) * 0.7;
      last = w;
      const sq = t < 0.09 ? Math.sin(2 * Math.PI * 1850 * t) * 0.28 : 0;
      out[i] = (bp + sq) * env;
    }
  } else if (id === 'alert') {
    for (let i = 0; i < len; i += 1) {
      const t = i / sampleRate;
      const f = Math.floor(t * 7) % 2 === 0 ? 780 : 540;
      const env = Math.min(1, t / 0.015) * Math.min(1, (dur - t) / 0.05);
      out[i] = (Math.sin(2 * Math.PI * f * t) * 0.35 + Math.sin(4 * Math.PI * f * t) * 0.14) * env;
    }
  } else if (id === 'rimshot') {
    const tom = (startS: number, freq: number) => {
      const s = Math.floor(startS * sampleRate);
      for (let k = 0; k < sampleRate * 0.22 && s + k < len; k += 1) {
        const t = k / sampleRate;
        out[s + k] += (Math.sin(2 * Math.PI * (freq * (0.7 + 0.6 * Math.exp(-t * 20))) * t) + (Math.random() * 2 - 1) * Math.exp(-t * 35) * 0.35) * Math.exp(-t * 14) * 0.48;
      }
    };
    tom(0.02, 190);
    tom(0.24, 150);
    const cs = Math.floor(0.46 * sampleRate);
    for (let k = 0; cs + k < len; k += 1) {
      const t = k / sampleRate;
      out[cs + k] += (Math.random() * 2 - 1) * Math.exp(-t * 4.5) * 0.38;
    }
  } else {
    for (let i = 0; i < len; i += 1) {
      const t = i / sampleRate;
      out[i] = (Math.sin(2 * Math.PI * 1046.5 * t) * 0.42 + Math.sin(2 * Math.PI * 2093 * t) * 0.2) * Math.exp(-t * 4.5);
    }
  }
  return buf;
}

const bgmCache = new Map<string, AudioBuffer>();

/** Synthesize loopable stereo procedural background music beds (zero external MP3s needed!). */
export function synthesizeBgmBed(id: BuiltinBgmId, sampleRate = 48000): AudioBuffer | null {
  if (id === 'none' || id === 'custom') return null;
  const key = `${id}:${sampleRate}`;
  const cached = bgmCache.get(key);
  if (cached) return cached;

  const loopSec = 8.0;
  const len = Math.floor(loopSec * sampleRate);
  const buf = createPcmAudioBuffer(2, len, sampleRate);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);

  const chordProg: Record<Exclude<BuiltinBgmId, 'none' | 'custom'>, number[][]> = {
    lofi: [
      [220, 261.63, 329.63, 392.0],
      [174.61, 220, 261.63, 329.63],
      [196.0, 246.94, 293.66, 349.23],
      [164.81, 196.0, 246.94, 293.66],
    ],
    elevator: [
      [261.63, 329.63, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
      [293.66, 349.23, 440.0, 523.25],
      [196.0, 246.94, 293.66, 349.23],
    ],
    tension: [
      [110.0, 130.81, 155.56, 220.0],
      [103.83, 130.81, 155.56, 207.65],
      [110.0, 130.81, 164.81, 220.0],
      [98.0, 123.47, 146.83, 196.0],
    ],
    action: [
      [146.83, 220.0, 293.66],
      [130.81, 196.0, 261.63],
      [116.54, 174.61, 233.08],
      [130.81, 196.0, 246.94],
    ],
    ambient: [
      [130.81, 196.0, 246.94, 329.63],
      [146.83, 220.0, 261.63, 349.23],
      [110.0, 164.81, 220.0, 261.63],
      [98.0, 146.83, 196.0, 293.66],
    ],
  };

  const chords = chordProg[id];
  const barSec = loopSec / chords.length;

  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    const bar = Math.min(chords.length - 1, Math.floor(t / barSec));
    const localT = t - bar * barSec;
    const notes = chords[bar];

    // Smooth crossfade pad envelope
    const padEnv = Math.min(1, localT / 0.14) * Math.min(1, (barSec - localT) / 0.14);
    let padL = 0;
    let padR = 0;
    for (let n = 0; n < notes.length; n += 1) {
      const f = notes[n];
      const v = Math.sin(2 * Math.PI * f * t + (n % 2 ? 0.35 : 0)) * (0.048 / notes.length) * padEnv;
      padL += v * (n % 2 === 0 ? 1 : 0.72);
      padR += v * (n % 2 === 0 ? 0.72 : 1);
    }

    // Bass pulse & percussion depending on mood
    let beat = 0;
    if (id === 'lofi') {
      const bt = t % 0.5;
      if (t % 1.0 < 0.18) beat += Math.sin(2 * Math.PI * (52 + 65 * Math.exp(-bt * 35)) * bt) * Math.exp(-bt * 16) * 0.15;
      const sn = (t + 0.5) % 1.0;
      if (sn < 0.12) beat += (Math.random() * 2 - 1) * Math.exp(-sn * 36) * 0.045;
      const hh = t % 0.25;
      beat += (Math.random() * 2 - 1) * Math.exp(-hh * 85) * 0.018;
      // Vinyl dust crackle
      if (Math.random() < 0.0005) beat += (Math.random() * 2 - 1) * 0.04;
    } else if (id === 'action') {
      const bt = t % 0.25;
      beat += Math.sin(2 * Math.PI * (58 + 90 * Math.exp(-bt * 40)) * bt) * Math.exp(-bt * 20) * 0.16;
      const arpNote = notes[Math.floor(t / 0.125) % notes.length] * 2;
      beat += Math.sin(2 * Math.PI * arpNote * t) * Math.exp(-(t % 0.125) * 14) * 0.06;
    } else if (id === 'tension') {
      const pulse = Math.sin(2 * Math.PI * (notes[0] * 0.5) * t) * (0.08 + 0.04 * Math.sin(2 * Math.PI * 1.0 * t));
      const tick = t % 0.5;
      beat += pulse + (Math.random() * 2 - 1) * Math.exp(-tick * 95) * 0.025;
    } else if (id === 'elevator') {
      const pluckT = t % 0.5;
      const n = notes[Math.floor(t / 0.5) % notes.length];
      beat += Math.sin(2 * Math.PI * n * 1.5 * pluckT) * Math.exp(-pluckT * 8) * 0.06;
    } else {
      // ambient shimmer
      beat += Math.sin(2 * Math.PI * notes[notes.length - 1] * 2 * t) * (0.015 + 0.01 * Math.sin(t * 0.8));
    }

    L[i] = Math.max(-0.9, Math.min(0.9, padL + beat));
    R[i] = Math.max(-0.9, Math.min(0.9, padR + beat));
  }

  bgmCache.set(key, buf);
  return buf;
}

/** LRU cache for raw decoded blobs (video audio, custom BGM, SFX, takes) so Play/Scrub never re-decodes 100MB MP4s. */
const decodedMediaCache = new Map<string, AudioBuffer>();

/** Short takes are all kept; only long files count against memory. */
const DECODED_LIMIT_BYTES = 96 * 1024 * 1024;

/** Forget one file, and only that one, after its content has changed. */
export function evictDecodedMedia(audioId: string) {
  decodedMediaCache.delete(audioId);
  for (const key of cutCache.keys()) if (key.startsWith(`${audioId}|`)) cutCache.delete(key);
}

export async function decodeMediaCached(audioId: string, blob: Blob): Promise<AudioBuffer> {
  const hit = decodedMediaCache.get(audioId);
  if (hit) {
    // refresh LRU order
    decodedMediaCache.delete(audioId);
    decodedMediaCache.set(audioId, hit);
    return hit;
  }
  const buf = await decodeBlobToAudioBuffer(blob);
  decodedMediaCache.set(audioId, buf);
  let bytes = 0;
  for (const b of decodedMediaCache.values()) bytes += b.length * b.numberOfChannels * 4;
  for (const [id, b] of decodedMediaCache) {
    if (decodedMediaCache.size <= 16 || bytes <= DECODED_LIMIT_BYTES) break;
    decodedMediaCache.delete(id);
    bytes -= b.length * b.numberOfChannels * 4;
  }
  return buf;
}

/** Cut takes, so changing one clip does not prepare the whole episode again. */
const cutCache = new Map<string, AudioBuffer>();

export function clearVoiceCache() {
  cutCache.clear();
}

export function clearAllAudioCaches() {
  cutCache.clear();
  decodedMediaCache.clear();
}

/** How loud the original voice is on this line (K-weighted speech, all channels). */
export function lineSpeechLevel(buffer: AudioBuffer, startSec: number, durationSec: number): number {
  const pad = Math.round(0.05 * buffer.sampleRate);
  const from = Math.max(0, startSec * buffer.sampleRate - pad);
  const to = Math.min(buffer.length, (startSec + Math.max(0.05, durationSec)) * buffer.sampleRate + pad);
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c));
  return speechLevel(mixDown(channels, from, to), buffer.sampleRate);
}

export async function origLineRms(
  audioId: string | undefined,
  startSec: number,
  durationSec: number
): Promise<number | undefined> {
  if (!audioId) return undefined;
  try {
    const blob = await loadMediaBlob(audioId);
    if (!blob) return undefined;
    const orig = await decodeMediaCached(audioId, blob);
    const level = lineSpeechLevel(orig, startSec, durationSec);
    return level > 1e-5 ? level : undefined;
  } catch {
    return undefined;
  }
}

export async function resolveCueAudio(
  cue: DubCue,
  character: DubCharacter | undefined,
  demoAudioEnabled: boolean,
  sampleRate = 48000,
  origRms?: number
): Promise<AudioBuffer | null> {
  const take = cue.takes.find((t) => t.id === cue.activeTakeId) ?? (cue.takes.length === 1 ? cue.takes[0] : cue.takes.find((t) => t.starred));
  if (take?.audioId) {
    const matchKey = `g${(origRms && origRms > 1e-5 ? origRms : 0).toFixed(5)}`;
    const key = [take.audioId, cue.trimStart, cue.trimEnd, cue.fadeInSec, cue.fadeOutSec, cue.clipGain, matchKey].join('|');
    const hit = cutCache.get(key);
    if (hit) return hit;

    try {
      const blob = await loadMediaBlob(take.audioId);
      if (blob) {
        const raw = await decodeMediaCached(take.audioId, blob);
        const processed = cutTake(raw, cue, origRms);
        cutCache.set(key, processed);
        if (cutCache.size > 200) {
          const oldest = cutCache.keys().next().value;
          if (oldest) cutCache.delete(oldest);
        }
        return processed;
      }
    } catch {
      return null;
    }
  }
  if (demoAudioEnabled) {
    return renderDemoBabble(cue.text, Math.max(0.4, cue.durationSec), character?.demoPitchHz ?? 165, sampleRate);
  }
  return null;
}

function mixIntoStereo(
  dstL: Float32Array,
  dstR: Float32Array,
  dstSr: number,
  src: AudioBuffer,
  startSec: number,
  gain: number,
  pan = 0,
  vocalCut = false
) {
  if (gain <= 0.0001 || src.length === 0) return;
  const startIdx = Math.max(0, Math.floor(startSec * dstSr));
  const dstLen = dstL.length;
  if (startIdx >= dstLen) return;

  const p = Math.max(-1, Math.min(1, pan));
  const gL = gain * Math.cos(((p + 1) * Math.PI) / 4) * Math.SQRT2;
  const gR = gain * Math.sin(((p + 1) * Math.PI) / 4) * Math.SQRT2;
  const ratio = src.sampleRate / dstSr;
  const sL = src.getChannelData(0);
  const sR = src.numberOfChannels >= 2 ? src.getChannelData(1) : sL;
  const count = Math.min(Math.floor((src.length - 1) / ratio), dstLen - startIdx);

  for (let i = 0; i < count; i += 1) {
    const pos = i * ratio;
    const idx = pos | 0;
    const frac = pos - idx;
    const vL = sL[idx] + ((sL[idx + 1] ?? sL[idx]) - sL[idx]) * frac;
    const vR = sR[idx] + ((sR[idx + 1] ?? sR[idx]) - sR[idx]) * frac;
    if (vocalCut && src.numberOfChannels >= 2) {
      const side = (vL - vR) * 0.85;
      dstL[startIdx + i] += side * gL;
      dstR[startIdx + i] += -side * gR;
    } else {
      dstL[startIdx + i] += vL * gL;
      dstR[startIdx + i] += vR * gR;
    }
  }
}

export type MixStemMode =
  | { kind: 'master' }
  | { kind: 'dub' }
  | { kind: 'original' }
  | { kind: 'music' }
  | { kind: 'sfx' }
  | { kind: 'character'; characterId: string };

export interface MixResult {
  buffer: AudioBuffer;
  loudness: LoudnessResult;
  peakDb: number;
  durationSec: number;
  warnings?: string[];
}

/**
 * Full offline multi-track mixer for playback, loudness audit, stems, WAV, and MP4/WebM export!
 */
export async function mixProjectAudio(
  project: DubbingProject,
  stem: MixStemMode = { kind: 'master' },
  sampleRate = 48000,
  range?: { startSec: number; endSec: number },
  targetLufsOverride?: number | null
): Promise<MixResult> {
  const warnings: string[] = [];
  const charMap = new Map(project.characters.map((c) => [c.id, c]));
  const anySolo =
    project.characters.some((c) => c.solo) || project.music.solo || project.originalAudio.solo;

  const totalDur = Math.max(1, calcProjectTotalDuration(project));
  const fullLen = Math.ceil(totalDur * sampleRate);
  const dstL = new Float32Array(fullLen);
  const dstR = new Float32Array(fullLen);

  const includeOrig = stem.kind === 'original' || (stem.kind === 'master' && !project.originalAudio.muted && (!anySolo || project.originalAudio.solo));
  const includeMusic = stem.kind === 'music' || (stem.kind === 'master' && !project.music.muted && (!anySolo || project.music.solo));
  const includeSfx = stem.kind === 'sfx' || (stem.kind === 'master' && !anySolo);
  const includeDub = stem.kind === 'dub' || stem.kind === 'character' || stem.kind === 'master';

  const speechIntervals: SpeechInterval[] = [];
  /** Where a dub replaces the voice from the film. */
  const replaced: Interval[] = [];

  let origBuf: AudioBuffer | null = null;
  const origMediaId = project.originalAudio.audioId ?? project.video.videoId;
  if (origMediaId && (includeOrig || includeDub)) {
    try {
      const origBlob = await loadMediaBlob(origMediaId);
      if (origBlob) origBuf = await decodeMediaCached(origMediaId, origBlob);
    } catch {
      if (includeOrig) warnings.push('Nie udało się zdekodować oryginalnego audio wideo.');
    }
  }

  if (includeDub) {
    const starts = placeTakes(project.cues);
    const heard = project.cues.filter((cue) => {
      const ch = charMap.get(cue.characterId);
      if (stem.kind === 'character') return cue.characterId === stem.characterId;
      return stem.kind !== 'master' || (!ch?.muted && (!anySolo || Boolean(ch?.solo)));
    });
    // Browsers decode in parallel, so all takes together take about as long as the longest one.
    const voices = await Promise.all(
      heard.map((cue) => {
        const origRms = origBuf ? lineSpeechLevel(origBuf, cue.startSec, cue.durationSec) : undefined;
        return resolveCueAudio(cue, charMap.get(cue.characterId), project.demoAudioEnabled, sampleRate, origRms);
      })
    );
    for (const [i, cue] of heard.entries()) {
      const ch = charMap.get(cue.characterId);
      const buf = voices[i];
      if (!buf) continue;
      const dur = buf.duration;
      const start = starts.get(cue.id) ?? cue.startSec;
      speechIntervals.push({ start, end: start + dur });
      replaced.push(replacedInterval(cue, start, dur));
      mixIntoStereo(dstL, dstR, sampleRate, buf, start, ch?.volume ?? 1, ch?.pan ?? 0, false);
    }
  } else {
    for (const cue of project.cues) {
      speechIntervals.push({ start: cue.startSec, end: cue.startSec + cue.durationSec });
    }
  }

  // Original video audio (with optional vocal-cut & ducking under dubbing)
  const origAudioId = project.originalAudio.audioId;
  if (includeOrig && origBuf && origAudioId) {
    try {
      const tmpL = new Float32Array(fullLen);
      const tmpR = new Float32Array(fullLen);
      const backgroundId = backgroundIdOf(origAudioId);
      const background =
        project.originalAudio.duckUnderDub && replaced.length > 0 && stem.kind === 'master' ? await loadMediaBlob(backgroundId) : null;
      mixIntoStereo(tmpL, tmpR, sampleRate, origBuf, 0, 1, 0, project.originalAudio.vocalCut && !background);
      if (background) {
        // Effects and music go on; only the voice gives way to the dub.
        const bgL = new Float32Array(fullLen);
        const bgR = new Float32Array(fullLen);
        mixIntoStereo(bgL, bgR, sampleRate, await decodeMediaCached(backgroundId, background), 0, 1);
        const curve = voicelessCurve(fullLen, sampleRate, replaced);
        const gain = project.originalAudio.volume;
        for (let i = 0; i < fullLen; i += 1) {
          dstL[i] += (tmpL[i] + (bgL[i] - tmpL[i]) * curve[i]) * gain;
          dstR[i] += (tmpR[i] + (bgR[i] - tmpR[i]) * curve[i]) * gain;
        }
      } else if (project.originalAudio.duckUnderDub && speechIntervals.length > 0 && stem.kind === 'master') {
        mixMusicIntoChannels(
          [dstL, dstR],
          sampleRate,
          [tmpL, tmpR],
          sampleRate,
          speechIntervals,
          project.originalAudio.volume,
          true,
          { amountDb: project.originalAudio.duckAmountDb, attackSec: 0.1, releaseSec: 0.35 },
          false,
          0
        );
      } else {
        for (let i = 0; i < fullLen; i += 1) {
          dstL[i] += tmpL[i] * project.originalAudio.volume;
          dstR[i] += tmpR[i] * project.originalAudio.volume;
        }
      }
    } catch {
      warnings.push('Nie udało się zdekodować oryginalnego audio wideo.');
    }
  }

  // Background Music Bed with live ducking
  if (includeMusic && project.music.id !== 'none') {
    let musicBuf: AudioBuffer | null = null;
    try {
      if (project.music.id === 'custom' && project.music.customAudioId) {
        const blob = await loadMediaBlob(project.music.customAudioId);
        if (blob) musicBuf = await decodeMediaCached(project.music.customAudioId, blob);
      } else {
        musicBuf = synthesizeBgmBed(project.music.id, sampleRate);
      }
    } catch {
      warnings.push('Nie udało się zdekodować podkładu muzycznego.');
    }
    if (musicBuf) {
      const mCh: Float32Array[] = [];
      for (let c = 0; c < musicBuf.numberOfChannels; c += 1) mCh.push(musicBuf.getChannelData(c));
      mixMusicIntoChannels(
        [dstL, dstR],
        sampleRate,
        mCh,
        musicBuf.sampleRate,
        speechIntervals,
        project.music.volume,
        project.music.duckingEnabled,
        {
          amountDb: project.music.duckAmountDb,
          attackSec: project.music.duckAttackSec,
          releaseSec: project.music.duckReleaseSec,
        },
        project.music.loop,
        project.music.offsetSec
      );
    }
  }

  // SFX Clips
  if (includeSfx) {
    for (const sfx of project.sfxClips) {
      let sfxBuf: AudioBuffer | null = null;
      try {
        if (sfx.sourceType === 'builtin' && sfx.builtinId) {
          sfxBuf = synthesizeSfx(sfx.builtinId, sampleRate);
        } else if (sfx.audioId) {
          const blob = await loadMediaBlob(sfx.audioId);
          if (blob) sfxBuf = await decodeMediaCached(sfx.audioId, blob);
        }
      } catch {
        warnings.push(`Nie udało się wczytać SFX „${sfx.label}”.`);
      }
      if (sfxBuf) {
        mixIntoStereo(dstL, dstR, sampleRate, sfxBuf, sfx.startSec, sfx.volume, 0, false);
      }
    }
  }

  // Master gain + gentle pre-limiter
  const mg = stem.kind === 'master' ? project.masterGain : 1;
  for (let i = 0; i < fullLen; i += 1) {
    let l = dstL[i] * mg;
    let r = dstR[i] * mg;
    if (Math.abs(l) > 0.94) l = Math.tanh(l);
    if (Math.abs(r) > 0.94) r = Math.tanh(r);
    dstL[i] = l;
    dstR[i] = r;
  }

  // Slice optional range
  let finalL = dstL;
  let finalR = dstR;
  if (range && range.endSec > range.startSec) {
    const sIdx = Math.max(0, Math.floor(range.startSec * sampleRate));
    const eIdx = Math.min(fullLen, Math.max(sIdx + 256, Math.floor(range.endSec * sampleRate)));
    finalL = dstL.slice(sIdx, eIdx);
    finalR = dstR.slice(sIdx, eIdx);
  }

  let loudness: LoudnessResult = {
    before: Number.NEGATIVE_INFINITY,
    after: Number.NEGATIVE_INFINITY,
    peakDb: measurePeakDb([finalL, finalR]),
    gain: 1,
    changed: false,
  };
  const effectiveTargetLufs = resolveMasterLufs(project.targetLufs, targetLufsOverride);
  if (stem.kind === 'master' && effectiveTargetLufs !== null) {
    loudness = normalizeLoudnessInPlace([finalL, finalR], sampleRate, effectiveTargetLufs);
  }

  const outBuf = createPcmAudioBuffer(2, finalL.length, sampleRate);
  outBuf.copyToChannel(finalL, 0);
  outBuf.copyToChannel(finalR, 1);

  return {
    buffer: outBuf,
    loudness,
    peakDb: measurePeakDb([finalL, finalR]),
    durationSec: outBuf.duration,
    warnings,
  };
}

export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const dataSize = length * numChannels * 2;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c += 1) channels.push(buffer.getChannelData(c));
  for (let i = 0; i < length; i += 1) {
    for (let c = 0; c < numChannels; c += 1) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([ab], { type: 'audio/wav' });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
