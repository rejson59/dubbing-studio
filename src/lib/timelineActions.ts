import type { DubCue, DubbingProject } from '../types/dubbing';

export interface CueClipboardPayload {
  text: string;
  textAlt?: string;
  characterId: string;
  durationSec: number;
  pauseAfterSec: number;
  emotion: DubCue['emotion'];
  voiceNote?: string;
  fadeInSec: number;
  fadeOutSec: number;
  clipGain: number;
  voiceEffects: DubCue['voiceEffects'];
}

export function getEffectiveDurationLocal(cue: DubCue): number {
  const take = cue.activeTakeId ? cue.takes.find((t) => t.id === cue.activeTakeId) : undefined;
  if (take && take.durationSec > 0) {
    const start = Math.max(0, cue.trimStart || 0);
    const end = cue.trimEnd && cue.trimEnd > start ? cue.trimEnd : take.durationSec;
    const speed = cue.voiceEffects?.speed && cue.voiceEffects.speed > 0.2 ? cue.voiceEffects.speed : 1;
    return Math.max(0.25, (end - start) / speed);
  }
  return Math.max(0.25, cue.durationSec || 2);
}

/**
 * Ripple Delete (CapCut style): removes a cue and pulls subsequent unlocked cues
 * on the SAME character track to the left to close the gap.
 */
export function rippleDeleteCue(
  cues: DubCue[],
  cueId: string,
): { cues: DubCue[]; removed: DubCue | null; shiftedCount: number } {
  const target = cues.find((c) => c.id === cueId);
  if (!target) return { cues, removed: null, shiftedCount: 0 };

  const targetDur = getEffectiveDurationLocal(target);
  let shiftedCount = 0;

  const next = cues
    .filter((c) => c.id !== cueId)
    .map((c) => {
      if (c.characterId !== target.characterId || c.locked) return c;
      if (c.startSec >= target.startSec + targetDur - 0.05) {
        shiftedCount += 1;
        return {
          ...c,
          startSec: Number(Math.max(0, c.startSec - targetDur).toFixed(2)),
        };
      }
      return c;
    });

  return { cues: next, removed: target, shiftedCount };
}

export function cloneCueForClipboard(cue: DubCue): CueClipboardPayload {
  return {
    text: cue.text,
    textAlt: cue.textAlt,
    characterId: cue.characterId,
    durationSec: getEffectiveDurationLocal(cue),
    pauseAfterSec: cue.pauseAfterSec,
    emotion: cue.emotion,
    voiceNote: cue.voiceNote,
    fadeInSec: cue.fadeInSec,
    fadeOutSec: cue.fadeOutSec,
    clipGain: cue.clipGain,
    voiceEffects: { ...cue.voiceEffects },
  };
}

export function instantiatePastedCue(
  clip: CueClipboardPayload,
  opts: { id: string; targetSec: number; characterId?: string; availableCharacterIds?: string[] },
): DubCue {
  const fallbackChar = opts.availableCharacterIds?.[0] ?? clip.characterId;
  const targetChar =
    opts.characterId ??
    (opts.availableCharacterIds && !opts.availableCharacterIds.includes(clip.characterId)
      ? fallbackChar
      : clip.characterId);

  return {
    id: opts.id,
    characterId: targetChar,
    text: clip.text,
    textAlt: clip.textAlt,
    startSec: Number(Math.max(0, opts.targetSec).toFixed(2)),
    durationSec: Number(Math.max(0.4, clip.durationSec).toFixed(2)),
    pauseAfterSec: clip.pauseAfterSec,
    emotion: clip.emotion,
    voiceNote: clip.voiceNote,
    takes: [],
    trimStart: 0,
    trimEnd: 0,
    fadeInSec: clip.fadeInSec,
    fadeOutSec: clip.fadeOutSec,
    clipGain: clip.clipGain,
    voiceEffects: { ...clip.voiceEffects },
    locked: false,
  };
}

/**
 * Finds the best unlocked cue under the playhead to split — preferring the
 * currently selected cue when the playhead sits strictly inside it.
 */
export function findCueToSplit(
  cues: DubCue[],
  selectedCueId: string | null,
  playheadSec: number,
  edgeMarginSec = 0.2,
): DubCue | null {
  const isInside = (c: DubCue) =>
    !c.locked &&
    playheadSec > c.startSec + edgeMarginSec &&
    playheadSec < c.startSec + getEffectiveDurationLocal(c) - edgeMarginSec;

  if (selectedCueId) {
    const selected = cues.find((c) => c.id === selectedCueId);
    if (selected && isInside(selected)) return selected;
  }

  return cues.find(isInside) ?? null;
}

/**
 * Dynamic timeline zoom range so both short trailers (30s) and full 25–60 min
 * episodes (e.g. Paws of Purity pilot MP4) can be fitted onto one screen.
 */
export function computeZoomBounds(totalDurationSec: number): { minPxPerSec: number; maxPxPerSec: number } {
  const dur = Math.max(5, totalDurationSec);
  if (dur >= 900) return { minPxPerSec: 0.5, maxPxPerSec: 220 };
  if (dur >= 300) return { minPxPerSec: 1.5, maxPxPerSec: 220 };
  if (dur >= 120) return { minPxPerSec: 4, maxPxPerSec: 220 };
  return { minPxPerSec: 10, maxPxPerSec: 220 };
}

export function computeFitPxPerSec(containerWidthPx: number, totalDurationSec: number): number {
  const dur = Math.max(5, totalDurationSec);
  const { minPxPerSec, maxPxPerSec } = computeZoomBounds(dur);
  const raw = Math.max(24, containerWidthPx - 28) / dur;
  return Number(Math.max(minPxPerSec, Math.min(maxPxPerSec, raw)).toFixed(2));
}

export function isSupportedMediaFile(file: { type?: string; name?: string }): boolean {
  const type = (file.type ?? '').toLowerCase();
  const name = (file.name ?? '').toLowerCase();
  return (
    type.startsWith('video/') ||
    type.startsWith('audio/') ||
    /\.(mp4|mov|mkv|webm|m4v|mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(name)
  );
}

export function clampMenuPosition(
  x: number,
  y: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 8,
): { left: number; top: number } {
  const left = Math.max(margin, Math.min(x, viewportWidth - menuWidth - margin));
  const top = Math.max(margin, Math.min(y, viewportHeight - menuHeight - margin));
  return { left, top };
}

/**
 * Helper to check if a project currently uses a local uploaded video vs YT iframe.
 */
export function getActiveMediaSourceKind(project: Pick<DubbingProject, 'video'>, hasLocalVideoUrl: boolean): 'local' | 'youtube' | 'none' {
  if (hasLocalVideoUrl) return 'local';
  if (project.video.youtubeId) return 'youtube';
  return 'none';
}
