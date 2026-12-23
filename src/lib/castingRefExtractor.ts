import type { CueEmotion, DubCue, DubbingProject } from '../types/dubbing';
import { inferCharacterKey } from './avatarStore.ts';
import type { CharacterTemplate } from './castRoster.ts';
import { downsampleMono16k } from './voiceMatcher.ts';

export interface CleanCueSelection {
  characterKey: string;
  characterName: string;
  cues: DubCue[];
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
  roster: readonly CharacterTemplate[],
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
    // A singer may be somebody else, and singing sounds nothing like the character speaking.
    if (/śpiew|piosenk|sing|song/i.test(cue.voiceNote ?? '')) continue;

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
