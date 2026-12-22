import type { CueEmotion, DubCharacter, DubbingProject } from '../types/dubbing';
import { formatClock } from './timecode.ts';

export const EMOTION_LABELS_PL: Record<CueEmotion, string> = {
  neutral: '',
  happy: 'RADOŚĆ',
  angry: 'ZŁOŚĆ',
  shock: 'SZOK',
  sad: 'SMUTEK',
  whisper: 'SZEPT',
  sarcastic: 'IRONIA',
  panic: 'PANIKA',
  laugh: 'ŚMIECH',
  serious: 'POWAGA',
};

/**
 * Builds a clean, mobile-friendly plain-text script pack for a single voice actor.
 * Includes timestamps, recording status, emotion/direction notes, and optional EN reference.
 */
export function buildRolePackText(project: DubbingProject, character: DubCharacter): string {
  const cues = project.cues
    .filter((c) => c.characterId === character.id)
    .sort((a, b) => a.startSec - b.startSec);

  const recordedCount = cues.filter((c) => c.takes.length > 0).length;
  const header = [
    `HARAKA STUDIO — PACZKA ROLI: ${character.name.toUpperCase()}`,
    `Projekt: ${project.title}`,
    `Kwestie: ${cues.length} (nagrane: ${recordedCount}/${cues.length})`,
    '------------------------------------------------------------',
  ];

  if (cues.length === 0) {
    return [...header, '', 'Brak przypisanych kwestii dla tej postaci.'].join('\n');
  }

  const lines: string[] = [...header];
  cues.forEach((cue, idx) => {
    const start = formatClock(cue.startSec);
    const end = formatClock(cue.startSec + cue.durationSec);
    const status =
      cue.reviewStatus === 'approved'
        ? 'OK'
        : cue.reviewStatus === 'retake'
        ? 'POPRAWKA'
        : cue.takes.length > 0
        ? 'NAGRANE'
        : 'BRAK';
    const emotionLabel = EMOTION_LABELS_PL[cue.emotion] || '';
    const directionParts = [emotionLabel, cue.voiceNote?.trim() || ''].filter(Boolean);
    const directionSuffix = directionParts.length > 0 ? ` [${directionParts.join(' · ')}]` : '';

    lines.push('');
    lines.push(`${idx + 1}. [${start} → ${end}] (${status})${directionSuffix}`);
    lines.push(`   PL: ${cue.text.trim()}`);
    if (cue.textAlt?.trim()) {
      lines.push(`   EN: ${cue.textAlt.trim()}`);
    }
    if (cue.collabNote?.trim()) {
      lines.push(`   Reżyser: ${cue.collabNote.trim()}`);
    }
  });

  return lines.join('\n') + '\n';
}

export function buildRolePackFilename(projectTitle: string, characterName: string): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/ł/g, 'l')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
  const p = slug(projectTitle) || 'projekt';
  const c = slug(characterName) || 'rola';
  return `role-pack-${p}-${c}.txt`;
}

export function downloadRolePack(project: DubbingProject, character: DubCharacter): void {
  const text = buildRolePackText(project, character);
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = buildRolePackFilename(project.title, character.name);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
