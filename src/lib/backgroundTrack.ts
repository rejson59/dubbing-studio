import type { DubbingProject } from '../types/dubbing';

/**
 * Film sound without voices. Its id follows from the id of the original sound, so nothing has to be stored
 * in the project: whoever has the file, uses it, and a new film never gets the background of the old one.
 */
export const backgroundIdOf = (audioId: string) => `bg-${audioId}`;

export interface Interval {
  start: number;
  end: number;
}

/** The original voice goes away a moment before the line and comes back a moment after it. */
const MARGIN_SEC = 0.15;
const FADE_SEC = 0.06;

/** Where the original voice has to go: the whole original line, and the dub when it is longer. */
export function replacedInterval(cue: DubbingProject['cues'][number], dubStart: number, dubDuration: number): Interval {
  return {
    start: Math.min(cue.startSec, dubStart) - MARGIN_SEC,
    end: Math.max(cue.startSec + cue.durationSec, dubStart + dubDuration) + MARGIN_SEC,
  };
}

/** 0 = the film as it is, 1 = the film without voices. */
export function voicelessCurve(length: number, sampleRate: number, intervals: readonly Interval[]): Float32Array {
  const curve = new Float32Array(length);
  const fade = FADE_SEC * sampleRate;
  for (const { start, end } of intervals) {
    const from = start * sampleRate;
    const to = end * sampleRate;
    const last = Math.min(length, Math.ceil(to));
    for (let i = Math.max(0, Math.floor(from)); i < last; i += 1) {
      const v = Math.min(1, (i - from) / fade, (to - i) / fade);
      if (v > curve[i]) curve[i] = v;
    }
  }
  return curve;
}
