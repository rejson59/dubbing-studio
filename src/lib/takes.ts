import type { DubCue, DubbingProject } from '../types/dubbing.ts';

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
