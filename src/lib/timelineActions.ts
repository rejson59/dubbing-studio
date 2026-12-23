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

/**
 * Closes empty gaps on a single character track while keeping locked cues in place.
 */
export function compactTrackCues(
  cues: DubCue[],
  characterId: string,
  gapSec = 0.15,
): { cues: DubCue[]; movedCount: number } {
  const trackCues = cues
    .filter((c) => c.characterId === characterId)
    .sort((a, b) => a.startSec - b.startSec);

  if (trackCues.length < 2) return { cues, movedCount: 0 };

  const nextStartById = new Map<string, number>();
  let cursor = Math.max(0, trackCues[0].startSec);
  let movedCount = 0;

  for (const cue of trackCues) {
    const dur = getEffectiveDurationLocal(cue);
    if (cue.locked) {
      cursor = Math.max(cursor, cue.startSec + dur + gapSec);
      continue;
    }
    const targetStart = Number(cursor.toFixed(2));
    if (Math.abs(targetStart - cue.startSec) > 0.04) {
      nextStartById.set(cue.id, targetStart);
      movedCount += 1;
    }
    cursor = targetStart + dur + gapSec;
  }

  if (movedCount === 0) return { cues, movedCount: 0 };
  return {
    cues: cues.map((c) => (nextStartById.has(c.id) ? { ...c, startSec: nextStartById.get(c.id)! } : c)),
    movedCount,
  };
}

/**
 * Moves a batch of selected cues horizontally by deltaSec (keeping locked cues fixed).
 */
export function moveCuesByDelta(
  cues: DubCue[],
  cueIds: string[],
  deltaSec: number,
): DubCue[] {
  if (cueIds.length === 0 || Math.abs(deltaSec) < 0.001) return cues;
  const set = new Set(cueIds);
  // Clamp delta so no unlocked selected cue goes below 0s
  let minStart = Infinity;
  for (const c of cues) {
    if (set.has(c.id) && !c.locked) {
      minStart = Math.min(minStart, c.startSec);
    }
  }
  const safeDelta = Number.isFinite(minStart) ? Math.max(-minStart, deltaSec) : deltaSec;
  return cues.map((c) => {
    if (!set.has(c.id) || c.locked) return c;
    return { ...c, startSec: Number(Math.max(0, c.startSec + safeDelta).toFixed(2)) };
  });
}

/**
 * Validates an optional cloud link (Google Drive / Mega / Dropbox / Discord) for sharing the MP4 with the team.
 */
export function normalizeSharedSourceUrl(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export interface RosterMatchCandidate {
  key: string;
  name: string;
  color: string;
  avatarEmoji: string;
  expectedF0Hz: [number, number];
  defaultVoicePreset: DubCue['voiceEffects']['presetId'];
}

export interface DetectedSpeakerSummary {
  speakerIndex: number;
  label: string;
  avgPitchHz: number;
  cueCount?: number;
}

/**
 * Greedily maps detected diarization speakers (Mówca 1/2/...) to the closest
 * unique characters in a series roster (e.g. Paws of Purity's 8 characters)
 * based on measured fundamental frequency (F0).
 */
export function suggestRosterMappingForSpeakers<T extends RosterMatchCandidate>(
  speakers: DetectedSpeakerSummary[],
  roster: T[],
): Map<number, T> {
  const result = new Map<number, T>();
  if (speakers.length === 0 || roster.length === 0) return result;

  // Assign speakers with more lines first for higher accuracy on main cast
  const ordered = [...speakers].sort((a, b) => (b.cueCount ?? 0) - (a.cueCount ?? 0));
  const usedKeys = new Set<string>();

  for (const spk of ordered) {
    const hz = spk.avgPitchHz > 40 ? spk.avgPitchHz : 175;
    let best: T | null = null;
    let bestDist = Infinity;

    for (const ch of roster) {
      if (usedKeys.has(ch.key)) continue;
      const [lo, hi] = ch.expectedF0Hz;
      const mid = (lo + hi) / 2;
      const dist =
        hz < lo
          ? (lo - hz) * 1.4
          : hz > hi
          ? (hz - hi) * 1.4
          : Math.abs(hz - mid) * 0.45;
      if (dist < bestDist) {
        bestDist = dist;
        best = ch;
      }
    }

    if (best) {
      result.set(spk.speakerIndex, best);
      usedKeys.add(best.key);
    }
  }

  return result;
}

/**
 * Returns IDs of all cues that overlap with another cue on the same character track.
 */
export function findOverlappingCueIds(cues: DubCue[], toleranceSec = 0.04): Set<string> {
  const overlapping = new Set<string>();
  const byChar = new Map<string, DubCue[]>();
  for (const c of cues) {
    const arr = byChar.get(c.characterId) ?? [];
    arr.push(c);
    byChar.set(c.characterId, arr);
  }
  for (const list of byChar.values()) {
    list.sort((a, b) => a.startSec - b.startSec);
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i];
      const aEnd = a.startSec + getEffectiveDurationLocal(a);
      for (let j = i + 1; j < list.length; j += 1) {
        const b = list[j];
        if (b.startSec >= aEnd - toleranceSec) break;
        overlapping.add(a.id);
        overlapping.add(b.id);
      }
    }
  }
  return overlapping;
}

/**
 * Pushes overlapping unlocked cues to the right on one or all character tracks.
 */
export function resolveTrackOverlaps(
  cues: DubCue[],
  characterId?: string,
  gapSec = 0.1,
): { cues: DubCue[]; movedCount: number } {
  const byChar = new Map<string, DubCue[]>();
  for (const c of cues) {
    if (characterId && c.characterId !== characterId) continue;
    const arr = byChar.get(c.characterId) ?? [];
    arr.push(c);
    byChar.set(c.characterId, arr);
  }
  const updates = new Map<string, number>();
  for (const list of byChar.values()) {
    list.sort((a, b) => a.startSec - b.startSec);
    let prevEnd = -Infinity;
    for (const c of list) {
      const dur = getEffectiveDurationLocal(c);
      if (!c.locked && c.startSec < prevEnd - 0.04) {
        const nextStart = Number((prevEnd + gapSec).toFixed(2));
        updates.set(c.id, nextStart);
        prevEnd = nextStart + dur;
      } else {
        prevEnd = Math.max(prevEnd, c.startSec + dur);
      }
    }
  }
  if (updates.size === 0) return { cues, movedCount: 0 };
  return {
    cues: cues.map((c) => (updates.has(c.id) ? { ...c, startSec: updates.get(c.id)! } : c)),
    movedCount: updates.size,
  };
}

/**
 * Reassigns a batch of selected cues to another character lane (ignoring locked cues).
 */
export function moveCuesToCharacter(cues: DubCue[], cueIds: string[], characterId: string): DubCue[] {
  if (cueIds.length === 0) return cues;
  const set = new Set(cueIds);
  return cues.map((c) => (set.has(c.id) && !c.locked ? { ...c, characterId } : c));
}

export interface VideoMismatchReport {
  hasMismatch: boolean;
  reasons: string[];
}

/**
 * Compares the locally loaded MP4 metadata against the synced project video metadata
 * to warn team members before recording over a different cut or filename.
 */
export function detectVideoMismatch(
  projectVideo: Pick<DubbingProject['video'], 'fileName' | 'durationSec'>,
  localFileName: string | undefined,
  localDurationSec: number | undefined,
): VideoMismatchReport {
  const reasons: string[] = [];
  if (
    projectVideo.fileName &&
    localFileName &&
    projectVideo.fileName.trim().toLowerCase() !== localFileName.trim().toLowerCase()
  ) {
    reasons.push(`Inna nazwa pliku: masz „${localFileName}”, a projekt używa „${projectVideo.fileName}”.`);
  }
  if (
    typeof projectVideo.durationSec === 'number' &&
    projectVideo.durationSec > 1 &&
    typeof localDurationSec === 'number' &&
    localDurationSec > 1
  ) {
    const diff = Math.abs(localDurationSec - projectVideo.durationSec);
    if (diff > 1.0) {
      reasons.push(
        `Inna długość wideo: lokalne ma ${localDurationSec.toFixed(1)} s, a projekt ${projectVideo.durationSec.toFixed(1)} s (różnica ${diff.toFixed(1)} s).`
      );
    }
  }
  return { hasMismatch: reasons.length > 0, reasons };
}

/**
 * Selects cue IDs whose horizontal time range overlaps [startSec, endSec]
 * and whose character lane index overlaps [minRow, maxRow].
 */
export function selectCuesInBox(
  cues: DubCue[],
  characterIdsOrder: string[],
  box: { startSec: number; endSec: number; minRow: number; maxRow: number },
): string[] {
  const loT = Math.min(box.startSec, box.endSec);
  const hiT = Math.max(box.startSec, box.endSec);
  const loR = Math.min(box.minRow, box.maxRow);
  const hiR = Math.max(box.minRow, box.maxRow);
  const rowMap = new Map(characterIdsOrder.map((id, i) => [id, i]));
  const ids: string[] = [];
  for (const c of cues) {
    const row = rowMap.get(c.characterId);
    if (row === undefined || row < loR || row > hiR) continue;
    const end = c.startSec + getEffectiveDurationLocal(c);
    if (end >= loT && c.startSec <= hiT) ids.push(c.id);
  }
  return ids;
}

export interface VideoStripTile {
  index: number;
  leftPx: number;
  widthPx: number;
  thumbIndex: number;
}

/**
 * Computes windowed, aspect-safe filmstrip tiles so even 10 thumbnails across
 * a 25-minute timeline stay razor-sharp without stretching into blurry bars
 * and without mounting hundreds of off-screen DOM nodes.
 */
export function computeVisibleVideoTiles(
  stripWidthPx: number,
  thumbCount: number,
  scrollLeftPx: number,
  viewportWidthPx: number,
  tileWidthPx = 86,
): VideoStripTile[] {
  if (thumbCount <= 0 || stripWidthPx <= 0 || tileWidthPx <= 0) return [];
  const safeViewport = Math.max(320, viewportWidthPx);
  const overscan = tileWidthPx * 2;
  const startPx = Math.max(0, scrollLeftPx - overscan);
  const endPx = Math.min(stripWidthPx, scrollLeftPx + safeViewport + overscan);
  const firstIdx = Math.floor(startPx / tileWidthPx);
  const lastIdx = Math.ceil(endPx / tileWidthPx);
  const totalTiles = Math.max(1, Math.ceil(stripWidthPx / tileWidthPx));

  const tiles: VideoStripTile[] = [];
  for (let i = firstIdx; i <= lastIdx; i += 1) {
    const leftPx = i * tileWidthPx;
    if (leftPx >= stripWidthPx) break;
    const widthPx = Math.min(tileWidthPx, stripWidthPx - leftPx);
    const ratio = totalTiles > 1 ? i / (totalTiles - 1) : 0;
    const thumbIndex = Math.min(thumbCount - 1, Math.max(0, Math.round(ratio * (thumbCount - 1))));
    tiles.push({ index: i, leftPx, widthPx, thumbIndex });
  }
  return tiles;
}

/**
 * Checks whether the project actually requires Web Audio offline mixing.
 * On a 25-min MP4 with zero recordings/music/SFX, bypassing mixProjectAudio
 * avoids allocating ~1.2 GB of PCM buffers and makes Play instantaneous (0 ms).
 */
export function hasWebAudioContent(project: DubbingProject): boolean {
  if (project.demoAudioEnabled) return true;
  if (project.originalAudio.audioId) return true;
  if (project.music.id !== 'none') return true;
  if (project.sfxClips.length > 0) return true;
  for (const cue of project.cues) {
    if (cue.takes.length > 0 && cue.activeTakeId) return true;
  }
  return false;
}

/**
 * Stable signature for caching the offline master mix.
 * Intentionally ignores text edits, markers, colors, and UI selection so
 * editing subtitles or names never forces a costly re-mix of a 25-min episode.
 */
export function computeAudioMixSignature(project: DubbingProject): string {
  const cuesSig = project.cues
    .filter((c) => c.takes.length > 0 || project.demoAudioEnabled)
    .map(
      (c) =>
        `${c.id}:${c.characterId}:${c.activeTakeId ?? ''}:${c.startSec}:${c.durationSec}:${c.trimStart}:${c.trimEnd}:${c.clipGain}:${c.fadeInSec}:${c.fadeOutSec}:${c.voiceEffects.presetId}:${c.voiceEffects.speed}:${c.voiceEffects.pitchSemitones}:${c.voiceEffects.gain}`
    )
    .join(';');
  const charsSig = project.characters
    .map((ch) => `${ch.id}:${ch.muted ? 1 : 0}:${ch.solo ? 1 : 0}:${ch.volume}:${ch.pan}`)
    .join(',');
  const sfxSig = project.sfxClips
    .map((s) => `${s.id}:${s.startSec}:${s.durationSec}:${s.volume}:${s.builtinId ?? s.audioId ?? ''}`)
    .join(';');
  return [
    project.id,
    project.demoAudioEnabled ? 1 : 0,
    project.targetLufs ?? 'none',
    project.masterGain,
    project.originalAudio.audioId ?? '',
    project.originalAudio.muted ? 1 : 0,
    project.originalAudio.solo ? 1 : 0,
    project.originalAudio.volume,
    project.originalAudio.vocalCut ? 1 : 0,
    project.originalAudio.duckUnderDub ? 1 : 0,
    project.originalAudio.duckAmountDb,
    project.music.id,
    project.music.customAudioId ?? '',
    project.music.muted ? 1 : 0,
    project.music.solo ? 1 : 0,
    project.music.volume,
    project.music.duckingEnabled ? 1 : 0,
    project.music.duckAmountDb,
    project.music.offsetSec,
    charsSig,
    sfxSig,
    cuesSig,
  ].join('|');
}

/**
 * Viewport culling helper for timeline clips and ruler ticks.
 */
export function isRangeVisibleInWindow(
  startSec: number,
  endSec: number,
  pxPerSec: number,
  scrollLeftPx: number,
  viewportWidthPx: number,
  overscanPx = 320,
): boolean {
  const left = startSec * pxPerSec;
  const right = Math.max(left + 24, endSec * pxPerSec);
  const winL = scrollLeftPx - overscanPx;
  const winR = scrollLeftPx + Math.max(320, viewportWidthPx) + overscanPx;
  return right >= winL && left <= winR;
}

export type CueClipLod = 'dot' | 'compact' | 'full';

/**
 * Determines clip rendering density based on real pixel width (dur * pxPerSec)
 * so zoomed-out full episodes stay clean instead of spamming overlapping FX badges.
 */
export function getCueClipLod(rawWidthPx: number): CueClipLod {
  if (rawWidthPx < 44) return 'dot';
  if (rawWidthPx < 108) return 'compact';
  return 'full';
}

export interface MarkerLayoutItem<T extends { id: string; timeSec: number; label: string }> {
  marker: T;
  leftPx: number;
  showLabel: boolean;
}

/**
 * Lays out timeline chapter markers on their own lane above the time ruler,
 * suppressing overlapping text labels (leaving compact flag dots) so text never collides.
 */
export function layoutTimelineMarkers<T extends { id: string; timeSec: number; label: string }>(
  markers: T[],
  pxPerSec: number,
  minLabelGapPx = 6,
  minDotGapPx = 6,
): MarkerLayoutItem<T>[] {
  const sorted = [...markers].sort((a, b) => a.timeSec - b.timeSec);
  const out: MarkerLayoutItem<T>[] = [];
  let lastLabelRight = -Infinity;
  let lastDotRight = -Infinity;

  for (const marker of sorted) {
    const leftPx = marker.timeSec * pxPerSec;
    const estLabelW = Math.min(116, Math.max(48, Math.round(marker.label.length * 5.6 + 22)));
    const canShowLabel = leftPx >= lastLabelRight + minLabelGapPx;
    if (canShowLabel) {
      out.push({ marker, leftPx, showLabel: true });
      lastLabelRight = leftPx + estLabelW;
      lastDotRight = Math.max(lastDotRight, leftPx + 14);
    } else if (leftPx >= lastDotRight + minDotGapPx) {
      out.push({ marker, leftPx, showLabel: false });
      lastDotRight = leftPx + 14;
    }
  }
  return out;
}

