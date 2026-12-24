import type { DubbingProject } from '../types/dubbing.ts';
import { CUE_STATUS_META, getCueStatus } from './cueStatus.ts';

export interface ProjectDiff {
  lines: string[];
  addedCues: number;
  removedCues: number;
  changedTexts: number;
  addedTakes: number;
  removedTakes: number;
  statusChanges: number;
  otherChanges: number;
}

/** What is different in `to` compared with `from`, in words that make sense to the crew. */
export function diffProjects(from: DubbingProject, to: DubbingProject): ProjectDiff {
  const before = new Map(from.cues.map((c) => [c.id, c]));
  const after = new Map(to.cues.map((c) => [c.id, c]));
  const nameOf = new Map([...from.characters, ...to.characters].map((c) => [c.id, c.name]));
  const d: ProjectDiff = { lines: [], addedCues: 0, removedCues: 0, changedTexts: 0, addedTakes: 0, removedTakes: 0, statusChanges: 0, otherChanges: 0 };
  const cut = (text: string) => (text.length > 60 ? `${text.slice(0, 57)}…` : text);

  for (const cue of from.cues) {
    if (after.has(cue.id)) continue;
    d.removedCues += 1;
    d.removedTakes += cue.takes.length;
    d.lines.push(`Usunięta kwestia: ${nameOf.get(cue.characterId) ?? 'Postać'} — „${cut(cue.text)}”`);
  }
  for (const cue of to.cues) {
    const old = before.get(cue.id);
    const who = nameOf.get(cue.characterId) ?? 'Postać';
    if (!old) {
      d.addedCues += 1;
      d.addedTakes += cue.takes.length;
      d.lines.push(`Nowa kwestia: ${who} — „${cut(cue.text)}”`);
      continue;
    }
    if (old.text !== cue.text) {
      d.changedTexts += 1;
      d.lines.push(`${who}: „${cut(old.text)}” → „${cut(cue.text)}”`);
    }
    const oldTakes = new Set(old.takes.map((t) => t.id));
    const newTakes = new Set(cue.takes.map((t) => t.id));
    const added = cue.takes.filter((t) => !oldTakes.has(t.id)).length;
    const removed = old.takes.filter((t) => !newTakes.has(t.id)).length;
    d.addedTakes += added;
    d.removedTakes += removed;
    if (added > 0) d.lines.push(`${who}: nowe duble (${added}) — „${cut(cue.text)}”`);
    if (removed > 0) d.lines.push(`${who}: usunięte duble (${removed}) — „${cut(cue.text)}”`);
    const a = getCueStatus(old);
    const b = getCueStatus(cue);
    if (a !== b) {
      d.statusChanges += 1;
      d.lines.push(`${who}: ${CUE_STATUS_META[a].label} → ${CUE_STATUS_META[b].label} — „${cut(cue.text)}”`);
    }
    if (old.startSec !== cue.startSec || old.durationSec !== cue.durationSec || old.characterId !== cue.characterId) {
      d.otherChanges += 1;
      d.lines.push(`${who}: zmieniony czas lub postać — „${cut(cue.text)}”`);
    }
  }
  if (from.title !== to.title) d.lines.push(`Tytuł: „${from.title}” → „${to.title}”`);
  return d;
}

/** An older version as an ordinary edit of the open project, so undo and team sync keep working. */
export function buildRestoredProject(current: DubbingProject, version: DubbingProject): DubbingProject {
  return {
    ...version,
    id: current.id,
    createdAt: current.createdAt,
    tombstones: current.tombstones,
    deletedCueIds: current.deletedCueIds,
    // The video file lives on this device, not in the version.
    video: { ...version.video, videoId: current.video.videoId, thumbnails: current.video.thumbnails, poster: current.video.poster },
  };
}
