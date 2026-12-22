import type { CueEmotion, DubCharacter, DubbingProject, QaIssue } from '../types/dubbing';
import { computeCps, formatClock, getCueEffectiveDuration } from './timecode.ts';

export const MAX_SUBTITLE_LINE_CHARS = 42;
export const MAX_CUE_CHARS = 84;

const EMOTION_LABELS: Record<CueEmotion, string> = {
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

export interface CharacterScriptStat {
  characterId: string;
  name: string;
  color: string;
  actorName?: string;
  cues: number;
  recorded: number;
  approved: number;
  words: number;
  durationSec: number;
  pctRecorded: number;
}

export interface ScriptStats {
  totalCues: number;
  recordedCues: number;
  approvedCues: number;
  retakeCues: number;
  totalWords: number;
  totalChars: number;
  totalDialogueSec: number;
  avgCps: number;
  maxCps: number;
  maxCpsCueId: string | null;
  longLineCount: number;
  whitespaceIssueCount: number;
  duplicateTextCount: number;
  topCharacter: CharacterScriptStat | null;
  byCharacter: CharacterScriptStat[];
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function hasWhitespaceIssue(text: string): boolean {
  if (!text) return false;
  if (/^\s|\s$/.test(text)) return true;
  if (/[ \t]{2,}/.test(text)) return true;
  if (/\s+[,.;:!?]/.test(text)) return true;
  return false;
}

export function isLongSubtitleLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return false;
  const maxLineLen = Math.round(MAX_SUBTITLE_LINE_CHARS * 1.5); // 63 chars per visual line
  if (lines.some((line) => line.length > maxLineLen)) return true;
  // Single-line blocks over MAX_CUE_CHARS should be wrapped into two lines.
  return lines.length === 1 && trimmed.length > MAX_CUE_CHARS;
}

/**
 * Wraps a long single-line cue into two balanced subtitle lines without dropping words.
 * Returns null if the cue already wraps cleanly or cannot be split naturally.
 */
export function wrapLongLineInCue(text: string): string | null {
  if (!isLongSubtitleLine(text)) return null;
  const maxLineLen = Math.round(MAX_SUBTITLE_LINE_CHARS * 1.5);
  const parts = splitLongCueText(text);
  if (parts && parts[0].length <= maxLineLen && parts[1].length <= maxLineLen) {
    const wrapped = `${parts[0]}\n${parts[1]}`;
    return wrapped !== text.trim() ? wrapped : null;
  }
  // Fall back to a midpoint space split so both lines stay balanced within visual limit.
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const mid = Math.floor(cleaned.length / 2);
  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < cleaned.length; i += 1) {
    if (cleaned[i] !== ' ') continue;
    const dist = Math.abs(i - mid);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  if (bestIdx <= 0) return null;
  const left = cleaned.slice(0, bestIdx).trim();
  const right = cleaned.slice(bestIdx + 1).trim();
  if (!left || !right) return null;
  const wrapped = `${left}\n${right}`;
  return wrapped !== text.trim() ? wrapped : null;
}

/**
 * Safely cleans common Polish subtitle/dialogue spacing typos without altering meaning:
 * collapses duplicate spaces, removes space before punctuation, replaces " - " with " — ".
 */
export function normalizePolishDialogueTypography(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/[ \t]+/g, ' ')
        .replace(/\s+([,.;:!?…])/g, '$1')
        .replace(/(\S)\s+-\s+(\S)/g, '$1 — $2')
        .replace(/\.{3}/g, '…')
        .trim()
    )
    .join('\n')
    .trim();
}

/**
 * Splits a long cue text into two natural parts, preferring sentence boundaries,
 * then commas/semicolons/dashes near the midpoint, and finally the nearest space.
 */
export function splitLongCueText(text: string): [string, string] | null {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 18) return null;
  const words = cleaned.split(' ');
  if (words.length < 3) return null;

  const mid = cleaned.length / 2;
  const maxDist = Math.max(12, cleaned.length * 0.38);

  const pickBestBoundary = (regex: RegExp): number => {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (const match of cleaned.matchAll(regex)) {
      const idx = (match.index ?? 0) + match[0].length;
      if (idx < 6 || idx > cleaned.length - 6) continue;
      const dist = Math.abs(idx - mid);
      if (dist < bestDist && dist <= maxDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    }
    return bestIdx;
  };

  let splitAt = pickBestBoundary(/[.!?…]+(?=\s)/g);
  if (splitAt < 0) splitAt = pickBestBoundary(/[,;:—–]+(?=\s)/g);
  if (splitAt < 0) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < cleaned.length; i += 1) {
      if (cleaned[i] !== ' ') continue;
      if (i < 5 || i > cleaned.length - 5) continue;
      const d = Math.abs(i - mid);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    splitAt = bestIdx;
  }

  if (splitAt < 0) return null;
  const left = cleaned.slice(0, splitAt).trim();
  const right = cleaned.slice(splitAt).trim();
  if (!left || !right) return null;
  return [left, right];
}

export function computeScriptStats(project: DubbingProject): ScriptStats {
  const perChar = new Map<string, CharacterScriptStat>();
  for (const ch of project.characters) {
    perChar.set(ch.id, {
      characterId: ch.id,
      name: ch.name,
      color: ch.color,
      actorName: ch.actorName,
      cues: 0,
      recorded: 0,
      approved: 0,
      words: 0,
      durationSec: 0,
      pctRecorded: 0,
    });
  }

  let recordedCues = 0;
  let approvedCues = 0;
  let retakeCues = 0;
  let totalWords = 0;
  let totalChars = 0;
  let totalDialogueSec = 0;
  let maxCps = 0;
  let maxCpsCueId: string | null = null;
  let longLineCount = 0;
  let whitespaceIssueCount = 0;

  const seenNormalized = new Map<string, number>();

  for (const cue of project.cues) {
    const dur = getCueEffectiveDuration(cue);
    const words = countWords(cue.text);
    const trimmed = cue.text.trim();
    const cps = computeCps(cue.text, dur);

    totalWords += words;
    totalChars += trimmed.length;
    totalDialogueSec += dur;

    if (cue.takes.length > 0) recordedCues += 1;
    if (cue.reviewStatus === 'approved') approvedCues += 1;
    if (cue.reviewStatus === 'retake') retakeCues += 1;
    if (cps > maxCps) {
      maxCps = cps;
      maxCpsCueId = cue.id;
    }
    if (isLongSubtitleLine(cue.text)) longLineCount += 1;
    if (hasWhitespaceIssue(cue.text)) whitespaceIssueCount += 1;

    if (trimmed.length >= 6) {
      const key = trimmed.toLocaleLowerCase('pl-PL').replace(/\s+/g, ' ');
      seenNormalized.set(key, (seenNormalized.get(key) ?? 0) + 1);
    }

    const bucket = perChar.get(cue.characterId);
    if (bucket) {
      bucket.cues += 1;
      if (cue.takes.length > 0) bucket.recorded += 1;
      if (cue.reviewStatus === 'approved') bucket.approved += 1;
      bucket.words += words;
      bucket.durationSec += dur;
    }
  }

  let duplicateTextCount = 0;
  for (const count of seenNormalized.values()) {
    if (count > 1) duplicateTextCount += count - 1;
  }

  const byCharacter = [...perChar.values()]
    .map((stat) => ({
      ...stat,
      durationSec: Number(stat.durationSec.toFixed(1)),
      pctRecorded: stat.cues > 0 ? Math.round((stat.recorded / stat.cues) * 100) : 0,
    }))
    .sort((a, b) => b.cues - a.cues || b.words - a.words || a.name.localeCompare(b.name, 'pl'));

  const avgCps = totalDialogueSec > 0.1 ? Math.round((totalChars / totalDialogueSec) * 10) / 10 : 0;

  return {
    totalCues: project.cues.length,
    recordedCues,
    approvedCues,
    retakeCues,
    totalWords,
    totalChars,
    totalDialogueSec: Number(totalDialogueSec.toFixed(1)),
    avgCps,
    maxCps,
    maxCpsCueId,
    longLineCount,
    whitespaceIssueCount,
    duplicateTextCount,
    topCharacter: byCharacter[0] && byCharacter[0].cues > 0 ? byCharacter[0] : null,
    byCharacter,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Exports full project script as UTF-8 CSV (with BOM for Excel / Google Sheets compatibility). */
export function exportToCsv(project: DubbingProject): string {
  const charMap = new Map<string, DubCharacter>(project.characters.map((c) => [c.id, c]));
  const sorted = [...project.cues].sort((a, b) => a.startSec - b.startSec);
  const header = [
    '#',
    'Start',
    'Koniec',
    'Czas (s)',
    'Postać',
    'Aktor',
    'Status',
    'Emocja',
    'CPS',
    'Tekst PL',
    `Tekst ${project.altLanguageCode.toUpperCase()}`,
    'Wskazówka',
    'Uwagi reżysera',
  ];

  const rows = sorted.map((cue, idx) => {
    const ch = charMap.get(cue.characterId);
    const dur = getCueEffectiveDuration(cue);
    const status =
      cue.reviewStatus === 'approved'
        ? 'OK'
        : cue.reviewStatus === 'retake'
        ? 'POPRAWKA'
        : cue.takes.length > 0
        ? 'NAGRANE'
        : 'BRAK';
    return [
      idx + 1,
      formatClock(cue.startSec),
      formatClock(cue.startSec + dur),
      dur.toFixed(2).replace('.', ','),
      ch?.name ?? '?',
      ch?.actorName ?? '',
      status,
      EMOTION_LABELS[cue.emotion] || '',
      computeCps(cue.text, dur).toFixed(1).replace('.', ','),
      cue.text,
      cue.textAlt ?? '',
      cue.voiceNote ?? '',
      cue.collabNote ?? '',
    ]
      .map(escapeCsvCell)
      .join(';');
  });

  return '\uFEFF' + [header.map(escapeCsvCell).join(';'), ...rows].join('\r\n') + '\r\n';
}

export function formatScriptForDiscord(
  project: DubbingProject,
  opts: { maxChars?: number; characterId?: string } = {}
): string {
  const maxChars = opts.maxChars ?? 1900;
  const charMap = new Map(project.characters.map((c) => [c.id, c]));
  const sorted = [...project.cues]
    .filter((c) => !opts.characterId || c.characterId === opts.characterId)
    .sort((a, b) => a.startSec - b.startSec);

  const lines: string[] = [
    `**📜 Scenariusz — ${project.title}** (${sorted.length} kwestii)`,
  ];

  let totalLen = lines[0].length;
  let truncated = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    const cue = sorted[i];
    const ch = charMap.get(cue.characterId);
    const status =
      cue.reviewStatus === 'approved'
        ? '✅'
        : cue.reviewStatus === 'retake'
        ? '🔁'
        : cue.takes.length > 0
        ? '🎙️'
        : '⬜';
    const emo = EMOTION_LABELS[cue.emotion];
    const emoTag = emo ? ` *(${emo})*` : '';
    const line = `${status} \`${formatClock(cue.startSec)}\` **${ch?.name ?? '?'}**${emoTag}: ${cue.text.trim()}`;
    if (totalLen + line.length + 60 > maxChars) {
      truncated = sorted.length - i;
      break;
    }
    lines.push(line);
    totalLen += line.length + 1;
  }

  if (truncated > 0) {
    lines.push(`*…i jeszcze ${truncated} kwestii (pełny eksport w CSV / Paczce roli).*`);
  }

  return lines.join('\n');
}

export function buildCastDiscordSummary(project: DubbingProject): string {
  const stats = computeScriptStats(project);
  const lines: string[] = [
    `**🎭 Obsada — ${project.title} (Haraka Studio)**`,
    `• Łącznie: **${stats.totalCues}** kwestii · **${stats.recordedCues}/${stats.totalCues}** nagranych (**${stats.totalCues > 0 ? Math.round((stats.recordedCues / stats.totalCues) * 100) : 0}%**)`,
    '',
  ];

  for (const ch of stats.byCharacter) {
    const actor = ch.actorName?.trim() ? ` → **${ch.actorName.trim()}**` : ' → *wolna rola*';
    lines.push(`• **${ch.name}**${actor} — ${ch.recorded}/${ch.cues} nagranych (${ch.pctRecorded}%) · ${ch.words} słów`);
  }

  return lines.join('\n');
}

export function formatQaReportText(project: DubbingProject, issues: readonly QaIssue[]): string {
  const errors = issues.filter((i) => i.severity === 'error');
  const warns = issues.filter((i) => i.severity === 'warn');
  const infos = issues.filter((i) => i.severity === 'info');

  const lines: string[] = [
    `RAPORT QA — HARAKA STUDIO`,
    `Projekt: ${project.title}`,
    `Podsumowanie: ${errors.length} błędów | ${warns.length} ostrzeżeń | ${infos.length} informacji`,
    '='.repeat(60),
    '',
  ];

  if (issues.length === 0) {
    lines.push('Brak wykrytych problemów! Projekt jest gotowy do nagrań lub eksportu.');
    return lines.join('\n') + '\n';
  }

  for (const issue of issues) {
    const tag = issue.severity === 'error' ? '[BŁĄD]' : issue.severity === 'warn' ? '[UWAGA]' : '[INFO]';
    const time = typeof issue.timeSec === 'number' ? ` @ ${formatClock(issue.timeSec)}` : '';
    lines.push(`${tag} ${issue.code}${time}: ${issue.message}`);
  }

  return lines.join('\n') + '\n';
}
