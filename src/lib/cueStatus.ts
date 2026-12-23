import type { CueReviewStatus, DubCue, TimelineMarker } from '../types/dubbing.ts';

/** Status shown to people: a cue with a recording and no explicit decision waits for review. */
export function getCueStatus(cue: DubCue): CueReviewStatus {
  return cue.reviewStatus ?? (cue.takes.length > 0 ? 'review' : 'todo');
}

export const CUE_STATUS_META: Record<CueReviewStatus, { label: string; chip: string; dot: string }> = {
  todo: { label: 'Do nagrania', chip: 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]', dot: 'bg-[var(--text-muted)]' },
  review: { label: 'Do sprawdzenia', chip: 'border-amber-500/45 bg-amber-500/15 text-amber-200', dot: 'bg-amber-500' },
  retake: { label: 'Do poprawki', chip: 'border-rose-500/50 bg-rose-500/15 text-rose-200', dot: 'bg-rose-500' },
  approved: { label: 'Zatwierdzona', chip: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200', dot: 'bg-emerald-500' },
};

export function countByStatus(cues: DubCue[]): Record<CueReviewStatus, number> {
  const out: Record<CueReviewStatus, number> = { todo: 0, review: 0, retake: 0, approved: 0 };
  for (const cue of cues) out[getCueStatus(cue)] += 1;
  return out;
}

/** Markers that split the script: "Rozdz. …" when present, otherwise every marker with a real name. */
export function getChapterMarkers(markers: TimelineMarker[]): TimelineMarker[] {
  const sorted = [...markers].sort((a, b) => a.timeSec - b.timeSec);
  const chapters = sorted.filter((m) => /^rozdz/i.test(m.label));
  return chapters.length > 0 ? chapters : sorted.filter((m) => !/^marker \d+$/i.test(m.label));
}

export interface CueGroup {
  id: string;
  label: string | null;
  cues: DubCue[];
}

/** Groups cues already sorted by time. A cue may start slightly before the marker that opens its chapter. */
export function groupCuesByChapter(cues: DubCue[], markers: TimelineMarker[]): CueGroup[] {
  const chapters = getChapterMarkers(markers);
  if (chapters.length === 0) return [{ id: 'all', label: null, cues }];
  const groups: CueGroup[] = [
    { id: 'intro', label: 'Początek', cues: [] },
    ...chapters.map((m) => ({ id: m.id, label: m.label, cues: [] as DubCue[] })),
  ];
  let at = 0;
  for (const cue of cues) {
    while (at < chapters.length && chapters[at].timeSec <= cue.startSec + 0.25) at += 1;
    groups[at].cues.push(cue);
  }
  return groups.filter((g) => g.cues.length > 0);
}

const normalizeName = (name: string | undefined): string => (name ?? '').trim().toLocaleLowerCase('pl-PL');

export function isSamePerson(a: string | undefined, b: string | undefined): boolean {
  return normalizeName(a) !== '' && normalizeName(a) === normalizeName(b);
}

/** Days from `today` to a YYYY-MM-DD date; negative when overdue. */
export function daysUntil(dueDate: string | undefined, today = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate ?? '');
  if (!match) return null;
  const due = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((due - now) / 86_400_000);
}
