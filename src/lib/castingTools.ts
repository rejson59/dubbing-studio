import type { VoiceMatchScore, VoiceSampleRecord } from '../types/dubbing.ts';
import { aggregateVoiceFeatures } from './voiceMatcher.ts';

export interface CastingCharacterLike {
  key: string;
  name: string;
  role?: string;
  voiceNote?: string;
}

export interface CastingAssignmentLike {
  characterKey: string;
  characterName: string;
  collaboratorId: string;
  collaboratorName: string;
  score: VoiceMatchScore;
}

export type CastingFilterMode = 'all' | 'assigned' | 'unassigned';

function normalizePl(value: string): string {
  return (value || '')
    .toLocaleLowerCase('pl-PL')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Filters casting roster characters by search text (Polish diacritic-insensitive)
 * and assignment state (all / assigned in project / still free).
 */
export function filterCastingCharacters<T extends CastingCharacterLike>(
  roster: readonly T[],
  options: {
    query?: string;
    mode?: CastingFilterMode;
    assignedNamesLower?: ReadonlySet<string>;
    matchedCharKeys?: ReadonlySet<string>;
    collaboratorNamesByChar?: ReadonlyMap<string, string[]>;
  }
): T[] {
  const q = normalizePl((options.query ?? '').trim());
  const mode = options.mode ?? 'all';
  return roster.filter((ch) => {
    const isAssigned =
      options.assignedNamesLower?.has(ch.name.toLowerCase()) ||
      options.matchedCharKeys?.has(ch.key) ||
      false;
    if (mode === 'assigned' && !isAssigned) return false;
    if (mode === 'unassigned' && isAssigned) return false;
    if (!q) return true;
    const collabNames = options.collaboratorNamesByChar?.get(ch.key)?.join(' ') ?? '';
    const haystack = normalizePl(
      `${ch.name} ${ch.role ?? ''} ${ch.voiceNote ?? ''} ${collabNames}`
    );
    return haystack.includes(q);
  });
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = raw.replace(/\r?\n/g, ' ').trim();
  if (safe.includes(';') || safe.includes('"') || safe.includes(',')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Exports casting assignments as an Excel-friendly Polish UTF-8 CSV (BOM + semicolon delimiter).
 */
export function exportCastingToCsv(
  projectTitle: string,
  assignments: readonly CastingAssignmentLike[],
  roster: readonly CastingCharacterLike[]
): string {
  const charMap = new Map(roster.map((c) => [c.key, c]));
  const header = [
    'Projekt',
    'Postać',
    'Aktor / Współpracownik',
    'Dopasowanie (%)',
    'Preset FX',
    'Pitch (st)',
    'Uzasadnienie',
  ].join(';');

  const lines = assignments.map((a) => {
    const ch = charMap.get(a.characterKey);
    const fx = a.score.suggestedFx;
    const reason = (a.score.reasons ?? []).slice(0, 2).join(' | ');
    return [
      escapeCsvCell(projectTitle),
      escapeCsvCell(ch?.name ?? a.characterName),
      escapeCsvCell(a.collaboratorName),
      escapeCsvCell(a.score.overall),
      escapeCsvCell(fx.presetId),
      escapeCsvCell(fx.pitchSemitones > 0 ? `+${fx.pitchSemitones}` : fx.pitchSemitones),
      escapeCsvCell(reason),
    ].join(';');
  });

  return `\uFEFF${[header, ...lines].join('\r\n')}`;
}

export interface CandidateComparison {
  winner: 'a' | 'b' | 'tie';
  overallDelta: number;
  pitchDelta: number;
  timbreDelta: number;
  summary: string;
}

/**
 * Compares two voice candidates scored against the same casting character.
 */
export function compareCastingCandidates(
  nameA: string,
  scoreA: VoiceMatchScore,
  nameB: string,
  scoreB: VoiceMatchScore
): CandidateComparison {
  const overallDelta = Math.round(scoreA.overall - scoreB.overall);
  const pitchDelta = Math.round((scoreA.pitchScore ?? 0) - (scoreB.pitchScore ?? 0));
  const timbreDelta = Math.round((scoreA.timbreScore ?? 0) - (scoreB.timbreScore ?? 0));

  if (Math.abs(overallDelta) < 2) {
    return {
      winner: 'tie',
      overallDelta,
      pitchDelta,
      timbreDelta,
      summary: `${nameA} i ${nameB} są praktycznie na równi (różnica ${Math.abs(overallDelta)} pkt %). Odsłuchaj próbki pod emocję postaci.`,
    };
  }
  const winName = overallDelta > 0 ? nameA : nameB;
  const diff = Math.abs(overallDelta);
  return {
    winner: overallDelta > 0 ? 'a' : 'b',
    overallDelta,
    pitchDelta,
    timbreDelta,
    summary: `${winName} prowadzi o +${diff} pkt % w ogólnym dopasowaniu głosowym.`,
  };
}

export function personId(name: string): string {
  return `person:${normalizePl(name).trim().replace(/\s+/g, ' ')}`;
}

/**
 * Joins all samples of one person, so everyone gets one result and at most one role.
 * Playback uses the longest sample.
 */
export function groupPeople(samples: readonly VoiceSampleRecord[]): VoiceSampleRecord[] {
  const groups = new Map<string, VoiceSampleRecord[]>();
  for (const s of samples) {
    if (s.kind !== 'collaborator') continue;
    const id = personId(s.subjectName);
    groups.set(id, [...(groups.get(id) ?? []), s]);
  }
  return [...groups].map(([id, list]) => {
    const measured = list.filter((s) => s.features.voiceprint?.length);
    const used = measured.length > 0 ? measured : list;
    const longest = used.reduce((a, b) => (b.durationSec > a.durationSec ? b : a));
    return {
      ...longest,
      id,
      durationSec: used.reduce((sum, s) => sum + s.durationSec, 0),
      features: aggregateVoiceFeatures(used.map((s) => s.features)),
    };
  });
}
