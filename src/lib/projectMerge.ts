import { trimTombstones } from './projectChanges.ts';
import type { DubCharacter, DubCue, DubbingProject, SfxClip, TimelineMarker } from '../types/dubbing';

type Timed = { id: string; updatedAt?: number };

/** Unstamped entities lose to stamped ones; two unstamped ones fall back to project age. */
function pickNewer<T extends Timed>(l: T, r: T, localProjectTs: number, remoteProjectTs: number): T {
  if (l.updatedAt === undefined && r.updatedAt === undefined) return localProjectTs > remoteProjectTs ? l : r;
  return (l.updatedAt ?? 0) > (r.updatedAt ?? 0) ? l : r;
}

function mergeById<T extends Timed>(
  localList: T[],
  remoteList: T[],
  localProjectTs: number,
  remoteProjectTs: number,
  isDeleted: (item: T) => boolean,
): T[] {
  const localMap = new Map(localList.map((item) => [item.id, item]));
  const remoteMap = new Map(remoteList.map((item) => [item.id, item]));
  // A realtime patch holds only a few entities, so it must not dictate the order.
  const remoteFirst = remoteProjectTs >= localProjectTs && remoteList.length >= localList.length;
  const ids = new Set((remoteFirst ? [...remoteList, ...localList] : [...localList, ...remoteList]).map((x) => x.id));

  const out: T[] = [];
  for (const id of ids) {
    const l = localMap.get(id);
    const r = remoteMap.get(id);
    const chosen = l && r ? pickNewer(l, r, localProjectTs, remoteProjectTs) : (l ?? r)!;
    if (!isDeleted(chosen)) out.push(chosen);
  }
  return out;
}

type Take = DubCue['takes'][number];

function mergeTakesForCue(localCue: DubCue, remoteCue: DubCue, tombstones: Record<string, number>): Take[] {
  const map = new Map<string, Take>();
  for (const t of [...(remoteCue.takes ?? []), ...(localCue.takes ?? [])]) {
    const known = map.get(t.id);
    if (!known || (t.restoredAt ?? 0) > (known.restoredAt ?? 0)) map.set(t.id, t);
  }
  return Array.from(map.values())
    .filter((t) => !(tombstones[t.id] >= Math.max(t.createdAt || 0, t.restoredAt ?? 0)))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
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

function mergeTombstones(a: Record<string, number> = {}, b: Record<string, number> = {}): Record<string, number> {
  const out = { ...a };
  for (const [id, ts] of Object.entries(b)) out[id] = Math.max(out[id] ?? 0, ts);
  return trimTombstones(out);
}

/** Media files live in each person's browser, so a peer's state must never unlink a file loaded here. */
function mergeVideo(local: DubbingProject, remote: DubbingProject, remoteNewer: boolean): DubbingProject['video'] {
  const base = (remoteNewer ? remote.video : local.video) ?? local.video ?? remote.video ?? {};
  if (!local.video?.videoId) return base;
  const { videoId, fileName, durationSec, width, height, thumbnails, hasAudioTrack } = local.video;
  const poster = local.video.poster ?? (remote.video?.videoId === videoId ? remote.video?.poster : undefined);
  return { ...base, videoId, fileName, durationSec, width, height, thumbnails, poster, hasAudioTrack };
}

/** Mute and solo say what THIS person listens to, so somebody else's edit must not switch them. */
function keepListening<T extends object>(merged: T, local: T | undefined, keys: Array<keyof T>): T {
  const out = { ...merged };
  for (const key of keys) if (local?.[key] !== undefined) out[key] = local[key];
  return out;
}

/**
 * Entity-level merge of two states of the SAME project.
 * Newest edit wins per cue/character/SFX/marker, takes and comments are united, and explicit
 * tombstones decide about deletions. Two different projects are never mixed: `local` is returned as is.
 */
export function mergeProjectsSmart(local: DubbingProject, remote: DubbingProject): DubbingProject {
  if (!remote || remote.id !== local.id) return local;

  const localTs = local.updatedAt || 0;
  const remoteTs = remote.updatedAt || 0;
  const remoteNewer = remoteTs >= localTs;
  const tombstones = mergeTombstones(local.tombstones, remote.tombstones);
  const legacyDeleted = new Set([...(local.deletedCueIds ?? []), ...(remote.deletedCueIds ?? [])]);

  const isDeleted = (item: Timed) => {
    const deletedAt = tombstones[item.id];
    return deletedAt === undefined ? legacyDeleted.has(item.id) : deletedAt >= (item.updatedAt ?? 0);
  };
  const merge = <T extends Timed>(l: T[] | undefined, r: T[] | undefined): T[] =>
    mergeById(l ?? [], Array.isArray(r) ? r : [], localTs, remoteTs, isDeleted);

  const localCharacters = new Map((local.characters ?? []).map((c) => [c.id, c]));
  const localCues = new Map(local.cues.map((c) => [c.id, c]));
  const remoteCues = new Map((remote.cues ?? []).map((c) => [c.id, c]));

  const cues = merge<DubCue>(local.cues, remote.cues).map((chosen) => {
    const l = localCues.get(chosen.id);
    const r = remoteCues.get(chosen.id);
    if (!l || !r) return chosen;
    const takes = mergeTakesForCue(l, r, tombstones);
    const comments = mergeCommentsForCue(l, r);
    const activeExists = chosen.activeTakeId && takes.some((t) => t.id === chosen.activeTakeId);
    return {
      ...chosen,
      takes,
      ...(comments ? { comments } : {}),
      activeTakeId: activeExists ? chosen.activeTakeId : takes[takes.length - 1]?.id,
    };
  });
  cues.sort((a, b) => a.startSec - b.startSec);

  const base = remoteNewer ? remote : local;
  const aliveCueIds = new Set(cues.map((c) => c.id));

  return {
    ...base,
    video: keepListening(mergeVideo(local, remote, remoteNewer), local.video, ['youtubeMuted']),
    originalAudio: keepListening(
      {
        ...(base.originalAudio ?? local.originalAudio),
        ...(local.originalAudio?.audioId ? { audioId: local.originalAudio.audioId } : {}),
      },
      local.originalAudio,
      ['muted', 'solo']
    ),
    music: keepListening(base.music ?? local.music, local.music, ['muted', 'solo']),
    characters: merge<DubCharacter>(local.characters, remote.characters).map((c) =>
      keepListening(c, localCharacters.get(c.id), ['muted', 'solo'])
    ),
    cues,
    sfxClips: merge<SfxClip>(local.sfxClips, remote.sfxClips),
    markers: merge<TimelineMarker>(local.markers, remote.markers).sort((a, b) => a.timeSec - b.timeSec),
    tombstones,
    deletedCueIds: Array.from(legacyDeleted).filter((id) => !aliveCueIds.has(id)).slice(-200),
    updatedAt: Math.max(localTs, remoteTs),
  };
}
