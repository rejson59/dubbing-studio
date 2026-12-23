import { averageEmbedding, cosine, dropSilence, VOICE_RATE } from './voiceEmbedding.ts';
import { measureIntegratedLufs, normalizeLoudnessInPlace } from './loudness.ts';

/** Every sample in Casting is played and saved at this level, so a loud voice does not seem to fit better. */
export const VOICE_LUFS = -18;

/** Below this similarity a line does not sound like the rest of the lines of its character. */
const MIN_OWN = 0.7;
/** A line must be closer to its own character than to any other by at least this much. */
const MIN_LEAD = 0.04;
/** No part of a line may be closer to somebody else by more than this: another person often answers at its end. */
const MAX_PART_LOSS = 0.05;

export interface SpokenClip {
  key: string;
  /** Voiceprints of the parts of the clip. */
  windows: ReadonlyArray<ArrayLike<number>>;
}

export interface ClipCheck {
  /** Similarity to the voice of its own character. */
  own: number;
  /** The most similar other character. */
  other: { key: string; similarity: number } | null;
  ok: boolean;
}

/** The voice most of the given parts agree on; a wrongly assigned line cannot pull it away. */
function commonVoice(windows: ReadonlyArray<ArrayLike<number>>): Float32Array {
  let best: Array<ArrayLike<number>> = [];
  for (const w of windows) {
    const near = windows.filter((o) => cosine(w, o) > 0.7);
    if (near.length > best.length) best = near;
  }
  let voice = averageEmbedding(best.length > 0 ? best : windows);
  for (let i = 0; i < 4; i++) {
    const near = windows.filter((w) => cosine(w, voice) > MIN_OWN);
    if (near.length < 2) break;
    voice = averageEmbedding(near);
  }
  return voice;
}

/**
 * Checks by ear of the voice model whether each line really holds its own character.
 * Subtitles can name the wrong speaker, and a cut can hold a neighbour, music or a scream.
 */
export function checkClips(clips: readonly SpokenClip[], known: Readonly<Record<string, ArrayLike<number>>> = {}): { checks: ClipCheck[]; voices: Record<string, Float32Array> } {
  const voices: Record<string, Float32Array> = {};
  for (const key of new Set(clips.map((c) => c.key))) {
    const windows = clips.filter((c) => c.key === key).flatMap((c) => [...c.windows]);
    if (windows.length > 0) voices[key] = commonVoice(windows);
  }
  const all: Record<string, ArrayLike<number>> = { ...known, ...voices };
  const checks = clips.map((clip): ClipCheck => {
    if (clip.windows.length === 0) return { own: 0, other: null, ok: false };
    const print = averageEmbedding(clip.windows);
    const own = cosine(print, all[clip.key]);
    const ownParts = clip.windows.map((w) => cosine(w, all[clip.key]));
    let foreignPart = false;
    let other: ClipCheck['other'] = null;
    for (const [key, voice] of Object.entries(all)) {
      if (key === clip.key) continue;
      const similarity = cosine(print, voice);
      if (!other || similarity > other.similarity) other = { key, similarity };
      foreignPart ||= clip.windows.some((w, i) => cosine(w, voice) - ownParts[i] > MAX_PART_LOSS);
    }
    return { own, other, ok: !foreignPart && own >= MIN_OWN && (!other || own - other.similarity >= MIN_LEAD) };
  });
  return { checks, voices };
}

/** Brings a recording to an even level; single loud peaks are rounded off instead of holding the rest down. */
export function levelVoice(samples: Float32Array, rate = VOICE_RATE, target = VOICE_LUFS): Float32Array {
  const knee = 0.7;
  const room = 0.95 - knee;
  let out = samples;
  // The second pass measures the voice again after a click or a bang has been rounded off.
  for (let pass = 0; pass < 2; pass++) {
    const lufs = measureIntegratedLufs(out, rate);
    if (!Number.isFinite(lufs)) return samples;
    const gain = Math.min(30, 10 ** ((target - lufs) / 20));
    out = out.map((x) => {
      const y = x * gain;
      const a = Math.abs(y);
      return a <= knee ? y : Math.sign(y) * (knee + room * Math.tanh((a - knee) / room));
    });
  }
  return out;
}

/** Joins lines of one person: every line equally loud, without long pauses, with soft edges. */
export function joinVoiceClips(clips: readonly Float32Array[], maxSec = 30, rate = VOICE_RATE): Float32Array {
  const gap = Math.round(rate * 0.15);
  const fade = Math.round(rate * 0.015);
  const parts: Float32Array[] = [];
  let length = 0;
  for (const clip of clips) {
    const part = levelVoice(dropSilence(clip), rate).slice();
    if (parts.length > 0 && length + part.length > maxSec * rate) continue;
    for (let i = 0; i < Math.min(fade, part.length); i++) {
      part[i] *= i / fade;
      part[part.length - 1 - i] *= i / fade;
    }
    parts.push(part);
    length += part.length + gap;
  }
  const out = new Float32Array(Math.max(0, length - gap));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length + gap;
  }
  return levelVoice(out, rate);
}

/** Same loudness for playback; the saved file stays as it was. */
export function levelBuffer(buffer: AudioBuffer, target = VOICE_LUFS): AudioBuffer {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  // One pass adds at most 15 dB; very quiet microphones need two.
  for (let pass = 0; pass < 2; pass++) normalizeLoudnessInPlace(channels, buffer.sampleRate, target);
  return buffer;
}
