import type { DubCue, DubbingProject, DubTake } from '../types/dubbing.ts';

type CueTakes = {
  takes: DubTake[];
  activeTakeId?: string;
};

/** The take that plays in the mix: the chosen one, else the starred (best) one, else the only one. */
export function mainTakeOf<T extends CueTakes>(cue: T): T['takes'][number] | undefined {
  const takes = cue.takes;
  if (takes.length === 0) return undefined;
  const active = cue.activeTakeId ? takes.find((t) => t.id === cue.activeTakeId) : undefined;
  if (active) return active;
  const starred = takes.find((t) => t.starred);
  if (starred) return starred;
  if (takes.length === 1) return takes[0];
  return takes.reduce((a, b) => ((b.createdAt ?? 0) >= (a.createdAt ?? 0) ? b : a));
}

/** Makes the main take the active one so playback, export and the booth agree. */
export function withMainTake<C extends CueTakes & { trimStart: number; trimEnd: number }>(cue: C): C {
  const take = mainTakeOf(cue);
  if (!take) {
    if (!cue.activeTakeId) return cue;
    return { ...cue, activeTakeId: undefined };
  }
  if (cue.activeTakeId === take.id) return cue;
  return { ...cue, activeTakeId: take.id, trimStart: take.trimStart ?? cue.trimStart, trimEnd: take.trimEnd ?? cue.trimEnd };
}

export function withMainTakesOnProject(project: DubbingProject): DubbingProject {
  let changed = false;
  const cues = project.cues.map((c) => {
    const next = withMainTake(c);
    if (next !== c) changed = true;
    return next;
  });
  return changed ? { ...project, cues } : project;
}

/** Star this take as the best one — it also becomes the main take in the mix. */
export function withStarredTake(cue: DubCue, takeId: string): DubCue {
  const exists = cue.takes.some((t) => t.id === takeId);
  if (!exists) return cue;
  const wasStarred = Boolean(cue.takes.find((t) => t.id === takeId)?.starred);
  const takes = cue.takes.map((t) => ({
    ...t,
    starred: wasStarred ? (t.id === takeId ? false : t.starred) : t.id === takeId,
  }));
  const next = { ...cue, takes };
  return withMainTake(wasStarred ? next : { ...next, activeTakeId: takeId });
}

function overlapSec(a: DubCue, b: DubCue): number {
  const aEnd = a.startSec + Math.max(0.05, a.durationSec);
  const bEnd = b.startSec + Math.max(0.05, b.durationSec);
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(a.startSec, b.startSec));
}

/**
 * Puts recordings from one script onto another (same ids, then overlap, then order per character).
 * Never overwrites a line that already has a take.
 */
export function copyTakesOntoCues(from: readonly DubCue[], onto: readonly DubCue[]): DubCue[] {
  const sources = from.filter((c) => c.takes.length > 0);
  if (sources.length === 0) return onto as DubCue[];

  const next = onto.map((c) => c);
  const used = new Set<string>();

  const assign = (src: DubCue, destIndex: number): boolean => {
    const dest = next[destIndex];
    if (!dest || dest.takes.length > 0) return false;
    next[destIndex] = withMainTake({
      ...dest,
      takes: src.takes.map((t) => ({ ...t })),
      activeTakeId: src.activeTakeId,
      reviewStatus: dest.reviewStatus === 'todo' || !dest.reviewStatus ? (src.reviewStatus ?? 'review') : dest.reviewStatus,
      trimStart: src.trimStart,
      trimEnd: src.trimEnd,
    });
    used.add(src.id);
    return true;
  };

  for (const src of sources) {
    const i = next.findIndex((c) => c.id === src.id);
    if (i >= 0) assign(src, i);
  }

  for (const src of sources) {
    if (used.has(src.id)) continue;
    let best = -1;
    let bestScore = 0;
    next.forEach((dest, i) => {
      if (dest.takes.length > 0) return;
      const ov = overlapSec(src, dest);
      if (ov <= 0) return;
      const score = ov + (dest.characterId === src.characterId ? 100 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (best >= 0) assign(src, best);
  }

  const leftover = new Map<string, DubCue[]>();
  for (const src of sources) {
    if (used.has(src.id)) continue;
    leftover.set(src.characterId, [...(leftover.get(src.characterId) ?? []), src]);
  }
  for (const [charId, list] of leftover) {
    const dests = next
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c.characterId === charId && c.takes.length === 0)
      .sort((a, b) => a.c.startSec - b.c.startSec);
    [...list].sort((a, b) => a.startSec - b.startSec).forEach((src, k) => {
      const dest = dests[k];
      if (dest) assign(src, dest.i);
    });
  }

  return next.some((c, i) => c !== onto[i]) ? next : (onto as DubCue[]);
}

export function countCharacterTakes(cues: readonly DubCue[], characterId: string): { cues: number; takes: number } {
  let cueCount = 0;
  let takeCount = 0;
  for (const c of cues) {
    if (c.characterId !== characterId || c.takes.length === 0) continue;
    cueCount += 1;
    takeCount += c.takes.length;
  }
  return { cues: cueCount, takes: takeCount };
}

/** Drops every recording for a role. Locked lines stay. Script text is kept. */
export function clearCharacterTakes(
  project: DubbingProject,
  characterId: string
): { project: DubbingProject; removed: number } {
  let removed = 0;
  const now = Date.now();
  const cues = project.cues.map((c) => {
    if (c.characterId !== characterId || c.takes.length === 0 || c.locked) return c;
    removed += c.takes.length;
    return {
      ...c,
      takes: [],
      activeTakeId: undefined,
      trimStart: 0,
      trimEnd: 0,
      clipGain: 1,
      reviewStatus: 'todo' as const,
      updatedAt: now,
    };
  });
  return { project: { ...project, cues }, removed };
}
