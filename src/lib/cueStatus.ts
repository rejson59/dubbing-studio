import type { CueReviewStatus, DubCue, TimelineMarker } from '../types/dubbing.ts';

/** Status shown to people: a cue with a recording and no explicit decision waits for review. */
export function getCueStatus(cue: DubCue): CueReviewStatus {
  return cue.reviewStatus ?? (cue.takes.length > 0 ? 'review' : 'todo');
}

export const CUE_STATUS_META: Record<CueReviewStatus, { label: string; chip: string; dot: string }> = {
  todo: { label: 'Do nagrania', chip: 'border-rose-500/50 bg-rose-500/15 text-rose-200', dot: 'bg-rose-500' },
  review: { label: 'Do sprawdzenia', chip: 'border-amber-500/45 bg-amber-500/15 text-amber-200', dot: 'bg-amber-400' },
  retake: { label: 'Do poprawki', chip: 'border-amber-500/45 bg-amber-500/15 text-amber-200', dot: 'bg-amber-400' },
  approved: { label: 'Zatwierdzona', chip: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200', dot: 'bg-emerald-400' },
};

/** Queue lights: red = not recorded, yellow = recorded but unsure, green = locked in. */
export const QUEUE_DOT: Record<CueReviewStatus, string> = {
  todo: '#ff4757',
  review: '#f59e0b',
  retake: '#f59e0b',
  approved: '#34d399',
};

export const QUEUE_DOT_LABEL: Record<CueReviewStatus, string> = {
  todo: 'Nie nagrane',
  review: 'Nagrane, niepewne',
  retake: 'Nagrane, niepewne',
  approved: 'Nagrane na pewno',
};

export function cueQueueDot(status: CueReviewStatus): string {
  return QUEUE_DOT[status];
}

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
