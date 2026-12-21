import type { DubCharacter, DubCue, DubbingProject, SfxClip, TimelineMarker } from '../types/dubbing';

function mergeById<T extends { id: string; updatedAt?: number }>(
  localList: T[],
  remoteList: T[],
  localProjectTs: number,
  remoteProjectTs: number,
  deletedIds: Set<string>,
  preserveOrderFrom: 'remote' | 'local' = 'remote',
): T[] {
  const localMap = new Map(localList.map((item) => [item.id, item]));
  const remoteMap = new Map(remoteList.map((item) => [item.id, item]));
  const orderedIds: string[] = [];
  const seen = new Set<string>();

  const primary = preserveOrderFrom === 'remote' ? remoteList : localList;
  const secondary = preserveOrderFrom === 'remote' ? localList : remoteList;

  for (const item of primary) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      orderedIds.push(item.id);
    }
  }
  for (const item of secondary) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      orderedIds.push(item.id);
    }
  }

  const out: T[] = [];
  for (const id of orderedIds) {
    if (deletedIds.has(id)) continue;
    const l = localMap.get(id);
    const r = remoteMap.get(id);
    if (l && r) {
      const lTs = typeof l.updatedAt === 'number' ? l.updatedAt : localProjectTs;
      const rTs = typeof r.updatedAt === 'number' ? r.updatedAt : remoteProjectTs;
      out.push(lTs > rTs ? l : r);
    } else if (r) {
      out.push(r);
    } else if (l) {
      out.push(l);
    }
  }
  return out;
}

function mergeTakesForCue(localCue: DubCue, remoteCue: DubCue): DubCue['takes'] {
  const map = new Map<string, DubCue['takes'][number]>();
  for (const t of remoteCue.takes ?? []) map.set(t.id, t);
  for (const t of localCue.takes ?? []) {
    if (!map.has(t.id)) map.set(t.id, t);
  }
  return Array.from(map.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

function mergeCommentsForCue(localCue: DubCue, remoteCue: DubCue): DubCue['comments'] {
  const lComments = localCue.comments ?? [];
  const rComments = remoteCue.comments ?? [];
  if (lComments.length === 0 && rComments.length === 0) return undefined;
  const map = new Map<string, NonNullable<DubCue['comments']>[number]>();
  for (const c of rComments) map.set(c.id, c);
  for (const c of lComments) {
    const existing = map.get(c.id);
    if (!existing) {
      map.set(c.id, c);
    } else {
      const lTs = typeof c.updatedAt === 'number' ? c.updatedAt : c.createdAt || 0;
      const rTs = typeof existing.updatedAt === 'number' ? existing.updatedAt : existing.createdAt || 0;
      if (lTs > rTs) map.set(c.id, c);
    }
  }
  return Array.from(map.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

/**
 * Conflict-free entity-level merge between local and remote project states.
 * Preserves concurrent edits made by different collaborators on distinct cues/characters/SFX,
 * unions takes per cue when timestamps are close, honors explicit tombstones (`deletedCueIds`),
 * and preserves local filmstrip thumbnails when both point to the same local videoId.
 */
export function mergeProjectsSmart(local: DubbingProject, remote: DubbingProject): DubbingProject {
  const localTs = local.updatedAt || 0;
  const remoteTs = remote.updatedAt || 0;
  const remoteNewer = remoteTs >= localTs;

  const deletedCueIds = new Set<string>([
    ...(local.deletedCueIds ?? []),
    ...(remote.deletedCueIds ?? []),
  ]);

  const localCueMap = new Map(local.cues.map((c) => [c.id, c]));
  const remoteCueMap = new Map((remote.cues ?? []).map((c) => [c.id, c]));

  const mergedCueBase = mergeById<DubCue>(
    local.cues,
    Array.isArray(remote.cues) ? remote.cues : [],
    localTs,
    remoteTs,
    deletedCueIds,
    remoteNewer ? 'remote' : 'local',
  );

  // Union newly recorded takes so simultaneous recording of two takes on one cue never drops audio
  const mergedCues = mergedCueBase.map((chosen) => {
    const l = localCueMap.get(chosen.id);
    const r = remoteCueMap.get(chosen.id);
    if (!l || !r) return chosen;
    const unionTakes = mergeTakesForCue(l, r);
    const mergedComments = mergeCommentsForCue(l, r);
    const activeTakeExists = chosen.activeTakeId && unionTakes.some((t) => t.id === chosen.activeTakeId);
    return {
      ...chosen,
      takes: unionTakes,
      ...(mergedComments ? { comments: mergedComments } : {}),
      activeTakeId: activeTakeExists ? chosen.activeTakeId : unionTakes[unionTakes.length - 1]?.id,
    };
  });

  mergedCues.sort((a, b) => a.startSec - b.startSec);

  const mergedChars = mergeById<DubCharacter>(
    local.characters,
    Array.isArray(remote.characters) ? remote.characters : [],
    localTs,
    remoteTs,
    new Set(),
    remoteNewer ? 'remote' : 'local',
  );

  const mergedSfx = mergeById<SfxClip>(
    local.sfxClips,
    Array.isArray(remote.sfxClips) ? remote.sfxClips : [],
    localTs,
    remoteTs,
    new Set(),
    remoteNewer ? 'remote' : 'local',
  );

  const markerMap = new Map<string, TimelineMarker>();
  for (const m of remote.markers ?? []) markerMap.set(m.id, m);
  for (const m of local.markers ?? []) {
    if (!markerMap.has(m.id)) markerMap.set(m.id, m);
  }

  const keepLocalThumbs =
    local.video?.videoId &&
    remote.video?.videoId &&
    local.video.videoId === remote.video.videoId &&
    (!remote.video.thumbnails || remote.video.thumbnails.length === 0) &&
    local.video.thumbnails &&
    local.video.thumbnails.length > 0;

  const base = remoteNewer ? remote : local;

  return {
    ...base,
    video: {
      ...(remote.video ?? local.video ?? {}),
      thumbnails: keepLocalThumbs ? local.video.thumbnails : remote.video?.thumbnails ?? local.video?.thumbnails ?? [],
    },
    originalAudio: base.originalAudio ?? local.originalAudio,
    music: base.music ?? local.music,
    characters: mergedChars,
    cues: mergedCues,
    sfxClips: mergedSfx,
    markers: Array.from(markerMap.values()).sort((a, b) => a.timeSec - b.timeSec),
    deletedCueIds: Array.from(deletedCueIds).slice(-200),
    updatedAt: Math.max(localTs, remoteTs),
  };
}
