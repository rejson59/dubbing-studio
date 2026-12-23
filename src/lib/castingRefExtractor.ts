import type { CueEmotion, DubCue, DubbingProject, VoiceFeatures } from '../types/dubbing';
import { inferCharacterKey } from './avatarStore.ts';
import type { HazbinCharacterTemplate } from './hazbinRoster.ts';
import { aggregateVoiceFeatures, computeBarsFromMono, downsampleMono16k, extractVoiceFeatures } from './voiceMatcher.ts';

export interface CleanCueSelection {
  characterKey: string;
  characterName: string;
  cues: DubCue[];
}

export interface ExtractedCharacterRef {
  characterKey: string;
  characterName: string;
  mono16k: Float32Array;
  durationSec: number;
  features: VoiceFeatures;
  waveform: number[];
  usedCues: number;
  rejectedCues: number;
  sampleQuality: number;
}

const CALM_EMOTIONS = new Set<CueEmotion>(['neutral', 'serious', 'sad', 'happy', 'sarcastic']);
const NOISY_EMOTIONS = new Set<CueEmotion>(['panic', 'laugh', 'whisper', 'angry', 'shock']);

function scoreCueCleanliness(cue: DubCue): number {
  const dur = Math.max(0, cue.durationSec);
  const text = `${cue.text} ${cue.textAlt ?? ''}`.trim();
  let score = 0;

  // Sweet spot duration: 2.0 .. 5.5 s gives stable voiced pitch and formants
  if (dur >= 2.0 && dur <= 5.5) score += 40;
  else if (dur >= 1.5 && dur <= 7.5) score += 26;
  else score += 10;

  if (CALM_EMOTIONS.has(cue.emotion)) score += 24;
  else if (NOISY_EMOTIONS.has(cue.emotion)) score -= 18;

  // Penalize sound-effect / laughter / bracketed cues
  if (/\[[^\]]+\]|\([^)]+\)|♪/.test(text)) score -= 35;
  if (/!{2,}|\?{2,}/.test(text)) score -= 10;

  const words = cue.text.trim().split(/\s+/).filter(Boolean).length;
  if (words >= 4 && words <= 18) score += 16;
  else if (words < 2) score -= 20;

  return score;
}

/**
 * Selects the cleanest, non-overlapping spoken cues per roster character from a project script.
 * Spreads selections across the timeline so one loud background-music scene cannot skew the voice profile.
 */
export function selectCleanReferenceCues(
  project: Pick<DubbingProject, 'characters' | 'cues'>,
  roster: readonly HazbinCharacterTemplate[],
  options?: {
    maxCuesPerChar?: number;
    minDurSec?: number;
    maxDurSec?: number;
    overlapMarginSec?: number;
  },
): CleanCueSelection[] {
  const maxCues = options?.maxCuesPerChar ?? 8;
  const minDur = options?.minDurSec ?? 1.25;
  const maxDur = options?.maxDurSec ?? 10.5;
  const margin = options?.overlapMarginSec ?? 0.14;

  const rosterByKey = new Map(roster.map((r) => [r.key, r]));
  const charById = new Map(project.characters.map((c) => [c.id, c]));

  const sortedAll = [...project.cues].sort((a, b) => a.startSec - b.startSec);

  const hasOverlapWithOther = (idx: number): boolean => {
    const cur = sortedAll[idx];
    const curStart = cur.startSec - margin;
    const curEnd = cur.startSec + Math.max(0.2, cur.durationSec) + margin;
    for (let j = idx - 1; j >= 0; j--) {
      const prev = sortedAll[j];
      const prevEnd = prev.startSec + Math.max(0.2, prev.durationSec);
      if (prevEnd < curStart - 12) break;
      if (prev.characterId !== cur.characterId && prevEnd > curStart && prev.startSec < curEnd) {
        return true;
      }
    }
    for (let j = idx + 1; j < sortedAll.length; j++) {
      const next = sortedAll[j];
      if (next.startSec > curEnd) break;
      if (next.characterId !== cur.characterId) {
        return true;
      }
    }
    return false;
  };

  const candidatesByKey = new Map<string, Array<{ cue: DubCue; score: number }>>();

  for (let i = 0; i < sortedAll.length; i++) {
    const cue = sortedAll[i];
    if (cue.durationSec < minDur || cue.durationSec > maxDur) continue;
    const ch = charById.get(cue.characterId);
    if (!ch) continue;
    const key = inferCharacterKey(ch.name);
    if (!key || !rosterByKey.has(key)) continue;
    if (hasOverlapWithOther(i)) continue;

    const words = cue.text.trim().split(/\s+/).filter(Boolean).length;
    if (words < 2 && cue.durationSec < 1.8) continue;

    const arr = candidatesByKey.get(key) ?? [];
    arr.push({ cue, score: scoreCueCleanliness(cue) });
    candidatesByKey.set(key, arr);
  }

  const selections: CleanCueSelection[] = [];
  for (const r of roster) {
    const pool = candidatesByKey.get(r.key);
    if (!pool || pool.length === 0) continue;

    // Sort by cleanliness score, then pick spread across the episode so music varies/cancels out
    pool.sort((a, b) => b.score - a.score);
    const chosen: DubCue[] = [];
    const remaining = [...pool];

    while (chosen.length < maxCues && remaining.length > 0) {
      let pickIdx = 0;
      if (chosen.length > 0) {
        // Favor cues at least 15s away from already selected ones
        const farIdx = remaining.findIndex((item) =>
          chosen.every((c) => Math.abs(c.startSec - item.cue.startSec) >= 15),
        );
        if (farIdx >= 0 && remaining[farIdx].score >= remaining[0].score - 22) {
          pickIdx = farIdx;
        }
      }
      chosen.push(remaining[pickIdx].cue);
      remaining.splice(pickIdx, 1);
    }

    chosen.sort((a, b) => a.startSec - b.startSec);
    selections.push({
      characterKey: r.key,
      characterName: r.name,
      cues: chosen,
    });
  }

  return selections;
}

function median(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Concatenates clean mono segments with short fade edges and gaps for smooth audition playback.
 */
function concatSegmentsWithFades(segments: Float32Array[], sampleRate: number, maxTotalSec = 18): Float32Array {
  const maxSamples = Math.floor(maxTotalSec * sampleRate);
  const gapSamples = Math.floor(0.06 * sampleRate);
  const fadeSamples = Math.floor(0.014 * sampleRate);

  const pieces: Float32Array[] = [];
  let total = 0;

  for (const seg of segments) {
    if (total >= maxSamples) break;
    const room = maxSamples - total;
    const take = Math.min(seg.length, room);
    if (take < Math.floor(0.25 * sampleRate)) continue;
    const copy = seg.slice(0, take);
    const f = Math.min(fadeSamples, Math.floor(copy.length / 4));
    for (let i = 0; i < f; i++) {
      const gain = i / Math.max(1, f);
      copy[i] *= gain;
      copy[copy.length - 1 - i] *= gain;
    }
    pieces.push(copy);
    total += take + gapSamples;
  }

  if (pieces.length === 0) return new Float32Array(0);
  const outLen = pieces.reduce((s, p) => s + p.length, 0) + Math.max(0, pieces.length - 1) * gapSamples;
  const out = new Float32Array(outLen);
  let pos = 0;
  for (let i = 0; i < pieces.length; i++) {
    out.set(pieces[i], pos);
    pos += pieces[i].length + gapSamples;
  }

  // Peak normalize playback clip to ~-1.5 dBFS
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-4) {
    const gain = 0.84 / peak;
    for (let i = 0; i < out.length; i++) out[i] *= gain;
  }
  return out;
}

/**
 * Extracts multi-segment, outlier-filtered, median-aggregated reference voice profiles
 * for every matching character in `roster` directly from a mono 16 kHz episode track.
 */
export function extractCharacterRefsFromMono16k(
  mono16k: Float32Array,
  sampleRate: number,
  project: Pick<DubbingProject, 'characters' | 'cues'>,
  roster: readonly HazbinCharacterTemplate[],
  options?: {
    onProgress?: (characterName: string, index: number, total: number) => void;
    maxCuesPerChar?: number;
  },
): ExtractedCharacterRef[] {
  const selections = selectCleanReferenceCues(project, roster, {
    maxCuesPerChar: options?.maxCuesPerChar ?? 8,
  });
  const results: ExtractedCharacterRef[] = [];

  for (let i = 0; i < selections.length; i++) {
    const sel = selections[i];
    options?.onProgress?.(sel.characterName, i + 1, selections.length);

    const segs: Array<{ pcm: Float32Array; feat: VoiceFeatures }> = [];
    for (const cue of sel.cues) {
      const startIdx = Math.max(0, Math.floor(cue.startSec * sampleRate));
      const endIdx = Math.min(mono16k.length, Math.floor((cue.startSec + cue.durationSec) * sampleRate));
      if (endIdx - startIdx < Math.floor(0.6 * sampleRate)) continue;

      const pcm = mono16k.subarray(startIdx, endIdx);
      const feat = extractVoiceFeatures(pcm, sampleRate);
      segs.push({ pcm, feat });
    }

    if (segs.length === 0) continue;

    // 1) Filter out silent / pure-music segments (keep at least best 1 segment if all noisy)
    const cleanVoiceSegs = segs.filter((s) => s.feat.voicedDurationSec >= 0.4 && s.feat.voicedRatio >= 0.18);
    let kept = cleanVoiceSegs.length > 0 ? cleanVoiceSegs : [segs.sort((a, b) => b.feat.voicedDurationSec - a.feat.voicedDurationSec)[0]];

    // 2) Reject F0 outliers > 7 semitones away from the speaker's median F0 (catches misattributed cues/screams)
    if (kept.length >= 3) {
      const medF0 = median(kept.map((s) => s.feat.f0MedianHz));
      const pitchConsistent = kept.filter(
        (s) => Math.abs(12 * Math.log2(Math.max(40, s.feat.f0MedianHz) / Math.max(40, medF0))) <= 7.0,
      );
      if (pitchConsistent.length >= 2) kept = pitchConsistent;
    }

    // Sort kept segments by cleanliness quality
    kept.sort((a, b) => (b.feat.sampleQuality ?? 0) - (a.feat.sampleQuality ?? 0));

    const aggregated = aggregateVoiceFeatures(kept.map((s) => s.feat));
    const combinedPcm = concatSegmentsWithFades(kept.map((s) => s.pcm), sampleRate, 18);
    const durationSec = Number((combinedPcm.length / Math.max(1, sampleRate)).toFixed(2));

    results.push({
      characterKey: sel.characterKey,
      characterName: sel.characterName,
      mono16k: combinedPcm,
      durationSec,
      features: aggregated,
      waveform: computeBarsFromMono(combinedPcm, 64),
      usedCues: kept.length,
      rejectedCues: segs.length - kept.length,
      sampleQuality: aggregated.sampleQuality ?? 0.5,
    });
  }

  return results;
}

/**
 * Decodes an MP4/audio Blob into a compact mono 16 kHz Float32Array and immediately releases the stereo AudioBuffer.
 */
export async function decodeMediaBlobToMono16k(blob: Blob): Promise<{ mono: Float32Array; sampleRate: number }> {
  const arrBuf = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrBuf);
    const len = decoded.length;
    const chs = decoded.numberOfChannels;
    const monoFull = new Float32Array(len);
    for (let c = 0; c < chs; c++) {
      const ch = decoded.getChannelData(c);
      for (let i = 0; i < len; i++) monoFull[i] += ch[i] / chs;
    }
    const down = downsampleMono16k(monoFull, decoded.sampleRate, 16000);
    return { mono: down.data, sampleRate: down.rate };
  } finally {
    await ctx.close().catch(() => {});
  }
}
