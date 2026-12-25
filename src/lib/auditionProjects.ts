import { inferCharacterKey } from './avatarStore.ts';
import { groupPeople, personId } from './castingTools.ts';
import { meetClipOfProject, matchMeetClip, type MeetClip } from './meetClips.ts';
import { PAWS_WARMUP_SHORTS } from './pawsOfPurityTrailerProject.ts';
import type { ProjectRow } from './projectList.ts';
import { copyTakesOntoCues, withMainTakesOnProject } from './takes.ts';
import { compareVoiceFeatures } from './voiceMatcher.ts';
import type { DubbingProject, VoiceSampleRecord } from '../types/dubbing.ts';

const MARK = '--';

export function auditionSlug(actorName: string): string {
  const s = actorName
    .toLocaleLowerCase('pl-PL')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return s || 'kto';
}

export function parseAuditionId(id: string): { parentId: string; slug: string } | null {
  const at = id.indexOf(MARK);
  if (at <= 0 || at + MARK.length >= id.length) return null;
  return { parentId: id.slice(0, at), slug: id.slice(at + MARK.length) };
}

export function rootAuditionId(id: string): string {
  return parseAuditionId(id)?.parentId ?? id;
}

export function auditionProjectId(parentId: string, actorName: string): string {
  return `${rootAuditionId(parentId)}${MARK}${auditionSlug(actorName)}`;
}

export function meetClipOfRow(row: Pick<ProjectRow, 'episodeCode' | 'local' | 'title'>): MeetClip | null {
  if (row.local) return meetClipOfProject(row.local);
  const fromCode = matchMeetClip((row.episodeCode ?? '').replace(/-/g, ' '));
  if (fromCode) return fromCode;
  return matchMeetClip(row.title);
}

export function canHostAuditions(row: Pick<ProjectRow, 'id' | 'episodeCode' | 'local' | 'title'>): boolean {
  return !parseAuditionId(row.id) && !row.local?.auditionOf && Boolean(meetClipOfRow(row));
}

export function shortAuditionLabel(clip: MeetClip | null, fallback: string): string {
  return PAWS_WARMUP_SHORTS.find((s) => s.episodeCode === clip?.episodeCode)?.shortLabel ?? fallback;
}

export function actorNameOf(row: ProjectRow): string {
  if (row.local?.auditionBy?.trim()) return row.local.auditionBy.trim();
  const parts = row.title.split(' · ');
  if (parts.length >= 2) return parts[parts.length - 1]!.trim();
  const slug = parseAuditionId(row.id)?.slug ?? '';
  return slug.replace(/-/g, ' ').replace(/\b\p{L}/gu, (c) => c.toLocaleUpperCase('pl-PL')) || 'Ktoś';
}

/** Fresh copy of the clip: same film and lines, no takes, so two people do not overwrite each other. */
export function createAuditionProject(source: DubbingProject, actorName: string, now = Date.now()): DubbingProject {
  const parentId = source.auditionOf ?? rootAuditionId(source.id);
  const name = actorName.trim() || 'Ja';
  const clip = meetClipOfProject(source);
  const label = shortAuditionLabel(clip, source.episodeTitle || source.title);
  const copy = structuredClone(source);
  return {
    ...copy,
    id: auditionProjectId(parentId, name),
    title: `${label} · ${name}`,
    description: `Próba dubbingu: ${name}. Ranking z innymi wersjami jest w Projektach.`,
    auditionOf: parentId,
    auditionBy: name,
    createdBy: name,
    createdAt: now,
    updatedAt: now,
    tombstones: {},
    deletedCueIds: [],
    characters: copy.characters.map((ch) => ({
      ...ch,
      actorName: clip && inferCharacterKey(ch.name) === clip.characterKey ? name : ch.actorName,
    })),
    cues: copy.cues.map((cue) => ({
      ...cue,
      takes: [],
      activeTakeId: undefined,
      reviewStatus: 'todo',
      comments: [],
      trimStart: 0,
      trimEnd: 0,
      fadeInSec: 0.02,
      fadeOutSec: 0.02,
      clipGain: 1,
      updatedAt: now,
    })),
  };
}

/**
 * How close this take is to winning.
 * Voice vs the original counts most; unfinished work cannot beat a complete dub.
 * Without a measured voice the result stays low, so nagrane kwestie same do not look like the best actor.
 */
export function scoreAudition(recorded: number, total: number, voicePct: number | null): {
  overall: number;
  recordedPct: number;
  voicePct: number | null;
} {
  const safeTotal = Math.max(0, total);
  const safeRecorded = Math.min(Math.max(0, recorded), safeTotal);
  const recordedPct = safeTotal === 0 ? 0 : Math.round((100 * safeRecorded) / safeTotal);
  const ratio = safeTotal === 0 ? 0 : safeRecorded / safeTotal;
  if (voicePct == null) {
    return { overall: Math.round(recordedPct * 0.45), recordedPct, voicePct: null };
  }
  const voice = Math.min(100, Math.max(0, voicePct));
  return { overall: Math.round(voice * (0.35 + 0.65 * ratio)), recordedPct, voicePct: voice };
}

export function voicePctForActor(
  actorName: string,
  characterKey: string,
  samples: readonly VoiceSampleRecord[]
): number | null {
  const person = groupPeople(samples).find((p) => p.id === personId(actorName));
  const ref = samples
    .filter((s) => s.kind === 'character_ref' && s.characterKey === characterKey)
    .sort((a, b) => Number(Boolean(b.features.voiceprint)) - Number(Boolean(a.features.voiceprint)) || b.createdAt - a.createdAt)[0];
  if (!person || !ref) return null;
  return compareVoiceFeatures(person.features, ref.features)?.overall ?? null;
}

export interface RankedAudition {
  row: ProjectRow;
  actorName: string;
  /** The main Meet-clip project, ranked next to the attempts. It cannot be deleted from the list. */
  isMain?: boolean;
  recorded: number;
  total: number;
  recordedPct: number;
  voicePct: number | null;
  overall: number;
  place: number;
}

/** Name of the main project's actor for this character, when the project has one. */
export function mainActorName(row: Pick<ProjectRow, 'local'>, characterKey: string): string {
  const ch = row.local?.characters.find((c) => inferCharacterKey(c.name) === characterKey);
  return ch?.actorName?.trim() || 'Projekt główny';
}

export function rankAuditions(
  attempts: readonly ProjectRow[],
  characterKey: string,
  samples: readonly VoiceSampleRecord[],
  main?: { row: ProjectRow; actorName: string }
): RankedAudition[] {
  const entries = [
    ...(main ? [{ row: main.row, actorName: main.actorName, isMain: true }] : []),
    ...attempts.map((row) => ({ row, actorName: actorNameOf(row), isMain: false })),
  ];
  const ranked = entries
    .map(({ row, actorName, isMain }) => {
      const scored = scoreAudition(row.recorded, row.total, voicePctForActor(actorName, characterKey, samples));
      return { row, actorName, isMain, recorded: row.recorded, total: row.total, ...scored };
    })
    .sort(
      (a, b) =>
        b.overall - a.overall ||
        b.recorded - a.recorded ||
        a.actorName.localeCompare(b.actorName, 'pl')
    );
  return ranked.map((item, i) => ({ ...item, place: i + 1 }));
}

export interface AuditionBoard {
  parent: ProjectRow;
  clip: MeetClip;
  attempts: RankedAudition[];
}

export type ProjectListEntry =
  | { type: 'single'; row: ProjectRow }
  | { type: 'auditions'; board: AuditionBoard };

/** Attempts plus the main project, once anyone has tried the clip. */
function boardAttempts(
  parent: ProjectRow,
  kids: readonly ProjectRow[],
  clip: MeetClip,
  samples: readonly VoiceSampleRecord[]
): RankedAudition[] {
  if (kids.length === 0) return [];
  return rankAuditions(kids, clip.characterKey, samples, {
    row: parent,
    actorName: mainActorName(parent, clip.characterKey),
  });
}

export function arrangeProjectList(
  rows: readonly ProjectRow[],
  samples: readonly VoiceSampleRecord[]
): ProjectListEntry[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const attempts = new Map<string, ProjectRow[]>();
  const leftover: ProjectRow[] = [];
  for (const row of rows) {
    const parentId = row.local?.auditionOf ?? parseAuditionId(row.id)?.parentId;
    if (!parentId) {
      leftover.push(row);
      continue;
    }
    const list = attempts.get(parentId) ?? [];
    list.push(row);
    attempts.set(parentId, list);
  }

  const used = new Set<string>();
  const entries: Array<{ updatedAt: number; entry: ProjectListEntry }> = [];

  for (const row of leftover) {
    const clip = meetClipOfRow(row);
    const mine = attempts.get(row.id) ?? [];
    if (!clip && mine.length === 0) {
      entries.push({ updatedAt: row.updatedAt, entry: { type: 'single', row } });
      continue;
    }
    if (clip) {
      used.add(row.id);
      const kids = mine;
      attempts.delete(row.id);
      entries.push({
        updatedAt: Math.max(row.updatedAt, ...kids.map((k) => k.updatedAt)),
        entry: {
          type: 'auditions',
          board: { parent: row, clip, attempts: boardAttempts(row, kids, clip, samples) },
        },
      });
      continue;
    }
    entries.push({ updatedAt: row.updatedAt, entry: { type: 'single', row } });
  }

  for (const [parentId, kids] of attempts) {
    if (used.has(parentId) || kids.length === 0) continue;
    const clip = meetClipOfRow(kids[0]!) ?? meetClipOfProject({ episodeCode: byId.get(parentId)?.episodeCode ?? '', video: {} });
    if (!clip) {
      for (const row of kids) entries.push({ updatedAt: row.updatedAt, entry: { type: 'single', row } });
      continue;
    }
    const parent =
      byId.get(parentId) ??
      ({
        id: parentId,
        title: shortAuditionLabel(clip, clip.title),
        recorded: 0,
        approved: 0,
        total: kids[0]?.total ?? 0,
        updatedAt: Math.max(...kids.map((k) => k.updatedAt)),
        episodeCode: clip.episodeCode,
        shared: kids.some((k) => k.shared),
      } satisfies ProjectRow);
    entries.push({
      updatedAt: Math.max(parent.updatedAt, ...kids.map((k) => k.updatedAt)),
      entry: { type: 'auditions', board: { parent, clip, attempts: boardAttempts(parent, kids, clip, samples) } },
    });
  }

  return entries.sort((a, b) => b.updatedAt - a.updatedAt).map((e) => e.entry);
}

function recordedCount(project: DubbingProject): number {
  return project.cues.filter((c) => c.takes.length > 0).length;
}

/**
 * The main Meet-clip project should carry the best (or only) dubbing attempt.
 * Personal copies stay for ranking; empty parent lines get the winner's takes.
 */
export function hydrateMainFromAttempts(parent: DubbingProject, attempts: readonly DubbingProject[]): DubbingProject {
  if (parent.auditionOf) return parent;
  const kids = attempts.filter((p) => p.id !== parent.id && recordedCount(p) > 0);
  if (kids.length === 0) return withMainTakesOnProject(parent);
  const parentN = recordedCount(parent);
  const winner = [...kids].sort((a, b) => recordedCount(b) - recordedCount(a) || a.updatedAt - b.updatedAt)[0]!;
  if (parentN >= recordedCount(winner) && parentN > 0) return withMainTakesOnProject(parent);
  const cues = copyTakesOntoCues(winner.cues, parent.cues);
  if (cues === parent.cues) return withMainTakesOnProject(parent);
  return withMainTakesOnProject({ ...parent, cues, updatedAt: Math.max(parent.updatedAt, winner.updatedAt) });
}

export function entryMatchesQuery(entry: ProjectListEntry, needle: string): boolean {
  const q = needle.trim().toLocaleLowerCase('pl-PL');
  if (!q) return true;
  const has = (text: string) => text.toLocaleLowerCase('pl-PL').includes(q);
  if (entry.type === 'single') return has(entry.row.title);
  return (
    has(entry.board.parent.title) ||
    has(entry.board.clip.title) ||
    has(entry.board.clip.characterKey) ||
    entry.board.attempts.some((a) => has(a.actorName) || has(a.row.title))
  );
}
