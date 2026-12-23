import type { DubCue, DubbingProject } from '../types/dubbing';

/**
 * Central bookkeeping for collaborative edits.
 *
 * Every local edit goes through `stampProjectChanges`, so no call site has to remember
 * to set `updatedAt` or to record a deletion. Undo/redo go through `applyProjectDelta`,
 * which touches only what the undone step changed and keeps edits made by other people.
 */

type Entity = { id: string; updatedAt?: number };
type CollectionKey = 'characters' | 'cues' | 'sfxClips' | 'markers';

const COLLECTIONS: CollectionKey[] = ['characters', 'cues', 'sfxClips', 'markers'];
const BOOKKEEPING_KEYS = new Set<string>([...COLLECTIONS, 'id', 'createdAt', 'updatedAt', 'tombstones', 'deletedCueIds']);
const MAX_TOMBSTONES = 1500;

function listOf(project: DubbingProject, key: CollectionKey): Entity[] {
  return (project[key] ?? []) as Entity[];
}

export function trimTombstones(tombstones: Record<string, number>): Record<string, number> {
  const entries = Object.entries(tombstones);
  if (entries.length <= MAX_TOMBSTONES) return tombstones;
  return Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, MAX_TOMBSTONES));
}

/** Later than both the wall clock and the previous edit, so a peer's fast clock cannot hide our edits. */
export function nextTimestamp(prev: DubbingProject, now = Date.now()): number {
  return Math.max(now, (prev.updatedAt || 0) + 1);
}

/** Compare `next` with `prev`; stamp changed entities, record deletions and revive restored ones. */
export function stampProjectChanges(prev: DubbingProject, next: DubbingProject, now = Date.now()): DubbingProject {
  if (next === prev) return prev;
  const ts = nextTimestamp(prev, now);
  const tombstones: Record<string, number> = { ...(prev.tombstones ?? {}), ...(next.tombstones ?? {}) };
  const legacyDeleted = new Set([...(prev.deletedCueIds ?? []), ...(next.deletedCueIds ?? [])]);
  const out: DubbingProject = { ...next, updatedAt: ts };

  for (const key of COLLECTIONS) {
    const before = new Map(listOf(prev, key).map((item) => [item.id, item]));
    const after = listOf(next, key);
    const afterIds = new Set(after.map((item) => item.id));

    for (const id of before.keys()) {
      if (!afterIds.has(id)) {
        tombstones[id] = ts;
        if (key === 'cues') legacyDeleted.add(id);
      }
    }

    const stamped = after.map((item) => {
      const old = before.get(item.id);
      if (old === item) return item;
      if (!old && (tombstones[item.id] !== undefined || legacyDeleted.has(item.id))) {
        // Restored after deletion: the entity must look newer than its tombstone on every client.
        tombstones[item.id] = ts - 1;
        legacyDeleted.delete(item.id);
      }
      const result: Entity = { ...item, updatedAt: ts };
      if (key === 'cues') {
        const cue = result as DubCue;
        const oldTakes = new Set(((old as DubCue | undefined)?.takes ?? []).map((t) => t.id));
        const takeIds = new Set((cue.takes ?? []).map((t) => t.id));
        for (const id of oldTakes) if (!takeIds.has(id)) tombstones[id] = ts;
        cue.takes = (cue.takes ?? []).map((t) => {
          if (oldTakes.has(t.id) || tombstones[t.id] === undefined) return t;
          tombstones[t.id] = ts - 1;
          return { ...t, restoredAt: ts };
        });
      }
      return result;
    });
    (out as unknown as Record<string, Entity[]>)[key] = stamped;
  }

  out.tombstones = trimTombstones(tombstones);
  out.deletedCueIds = Array.from(legacyDeleted).slice(-200);
  return out;
}

/** Re-apply the difference `from` -> `to` on top of `current` (used for undo and redo). */
export function applyProjectDelta(current: DubbingProject, from: DubbingProject, to: DubbingProject): DubbingProject {
  const out = { ...current } as DubbingProject;
  const record = out as unknown as Record<string, unknown>;
  const a = from as unknown as Record<string, unknown>;
  const b = to as unknown as Record<string, unknown>;

  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!BOOKKEEPING_KEYS.has(key) && a[key] !== b[key]) record[key] = b[key];
  }

  for (const key of COLLECTIONS) {
    const fromMap = new Map(listOf(from, key).map((item) => [item.id, item]));
    const toList = listOf(to, key);
    const toMap = new Map(toList.map((item) => [item.id, item]));
    const list = listOf(current, key).slice();
    let changed = false;

    for (const id of fromMap.keys()) {
      if (toMap.has(id)) continue;
      const at = list.findIndex((item) => item.id === id);
      if (at >= 0) {
        list.splice(at, 1);
        changed = true;
      }
    }

    toList.forEach((target, index) => {
      const source = fromMap.get(target.id);
      if (source === target) return;
      changed = true;
      const at = list.findIndex((item) => item.id === target.id);
      if (at < 0) {
        list.splice(Math.min(index, list.length), 0, target);
        return;
      }
      if (key !== 'cues') {
        list[at] = target;
        return;
      }
      // Keep takes and comments that somebody added after the step we are undoing.
      const currentCue = list[at] as DubCue;
      const targetCue = target as DubCue;
      const known = new Set([
        ...((source as DubCue | undefined)?.takes ?? []).map((t) => t.id),
        ...(targetCue.takes ?? []).map((t) => t.id),
      ]);
      const knownComments = new Set([
        ...((source as DubCue | undefined)?.comments ?? []).map((c) => c.id),
        ...(targetCue.comments ?? []).map((c) => c.id),
      ]);
      const extraComments = (currentCue.comments ?? []).filter((c) => !knownComments.has(c.id));
      list[at] = {
        ...targetCue,
        takes: [...(targetCue.takes ?? []), ...(currentCue.takes ?? []).filter((t) => !known.has(t.id))],
        ...(targetCue.comments || extraComments.length > 0
          ? { comments: [...(targetCue.comments ?? []), ...extraComments] }
          : {}),
      } as DubCue;
    });

    if (changed) record[key] = list;
  }
  return out;
}

/**
 * Small realtime message: only entities edited after `sinceTs`. Receivers merge it, and an entity
 * missing from the message is never treated as deleted (deletions travel as tombstones).
 */
export function buildProjectPatch(project: DubbingProject, sinceTs: number): DubbingProject {
  const recent = <T extends { updatedAt?: number }>(items: T[] | undefined): T[] =>
    (items ?? []).filter((item) => (item.updatedAt ?? 0) > sinceTs);
  return {
    ...project,
    characters: recent(project.characters),
    cues: recent(project.cues),
    sfxClips: recent(project.sfxClips),
    markers: recent(project.markers),
    tombstones: Object.fromEntries(Object.entries(project.tombstones ?? {}).filter(([, ts]) => ts >= sinceTs - 1)),
  };
}

/** True for a project nobody has worked on yet. */
export function isUntouchedProject(project: DubbingProject): boolean {
  return (
    project.cues.length === 0 &&
    project.sfxClips.length === 0 &&
    project.markers.length === 0 &&
    !project.video.videoId &&
    !project.video.youtubeId &&
    !project.originalAudio.audioId &&
    !project.music.customAudioId &&
    !project.seriesId
  );
}
