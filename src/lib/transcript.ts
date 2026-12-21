import type { DubCharacter, DubCue, DubbingProject } from '../types/dubbing';
import { estimatePolishDuration, formatSrtTime, getCueEffectiveDuration } from './timecode.ts';

export interface TranscriptCue {
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export function parseTimestamp(raw: string): number | null {
  const value = raw.trim().replace(',', '.');
  const parts = value.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  const sec = nums.length === 3 ? nums[0] * 3600 + nums[1] * 60 + nums[2] : nums[0] * 60 + nums[1];
  return Math.round(sec * 1000) / 1000;
}

function cleanText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{\\[^}]*\}/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Detect optional speaker prefix like "SZEF: Gdzie jest raport?" or "[Marek] Siema!" */
export function extractSpeakerPrefix(line: string): { speaker?: string; text: string } {
  const bracket = line.match(/^\[([^\]]{2,24})\]\s*:?\s*(.+)$/);
  if (bracket) return { speaker: bracket[1].trim(), text: bracket[2].trim() };
  const colon = line.match(/^([A-ZĄĆĘŁŃÓŚŹŻ][A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż0-9 ._-]{1,22}):\s+(.+)$/);
  if (colon) {
    const candidate = colon[1].trim();
    if (!/^(http|https|uwaga|notatka|czas|00|01|02)$/i.test(candidate)) {
      return { speaker: candidate, text: colon[2].trim() };
    }
  }
  return { text: line.trim() };
}

export function parseSrt(raw: string): TranscriptCue[] {
  const cues: TranscriptCue[] = [];
  const blocks = raw.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    const [from, to] = lines[timeIdx].split('-->');
    const start = parseTimestamp(from ?? '');
    const end = parseTimestamp((to ?? '').trim().split(/\s+/)[0] ?? '');
    if (start === null || end === null || end <= start) continue;
    const joined = cleanText(lines.slice(timeIdx + 1).join(' '));
    if (!joined) continue;
    const { speaker, text } = extractSpeakerPrefix(joined);
    cues.push({ start, end, text, speaker });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function parseVtt(raw: string): TranscriptCue[] {
  const body = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => !/^WEBVTT/i.test(l) && !/^NOTE\b/i.test(l) && !/^(Kind|Language):/i.test(l))
    .join('\n');
  return parseSrt(body);
}

/** Parse plain text script: one cue per non-empty line, auto-detect speaker & estimate Polish durations. */
export function parsePlainScript(raw: string, startAtSec = 0, gapSec = 0.25): TranscriptCue[] {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const cues: TranscriptCue[] = [];
  let cursor = startAtSec;
  for (const line of lines) {
    if (/^(--+|===+|#+)/.test(line)) continue;
    const { speaker, text } = extractSpeakerPrefix(line);
    if (!text) continue;
    const dur = estimatePolishDuration(text);
    cues.push({ start: Number(cursor.toFixed(2)), end: Number((cursor + dur).toFixed(2)), text, speaker });
    cursor += dur + gapSec;
  }
  return cues;
}

export function parseTranscriptAuto(raw: string): { format: 'srt' | 'vtt' | 'txt'; cues: TranscriptCue[] } {
  if (raw.includes('-->')) {
    const isVtt = /WEBVTT/i.test(raw) || /^\d{2}:\d{2}\.\d{3}\s*-->/m.test(raw);
    const cues = isVtt ? parseVtt(raw) : parseSrt(raw);
    if (cues.length > 0) return { format: isVtt ? 'vtt' : 'srt', cues };
    const alt = isVtt ? parseSrt(raw) : parseVtt(raw);
    if (alt.length > 0) return { format: isVtt ? 'srt' : 'vtt', cues: alt };
  }
  return { format: 'txt', cues: parsePlainScript(raw) };
}

export function rescaleCues(cues: TranscriptCue[], targetDurationSec: number): TranscriptCue[] {
  if (!cues.length || targetDurationSec <= 0) return cues;
  const last = cues[cues.length - 1].end;
  if (last <= 0.1) return cues;
  const factor = targetDurationSec / last;
  if (Math.abs(factor - 1) < 0.015) return cues;
  return cues.map((c) => ({
    ...c,
    start: Number((c.start * factor).toFixed(2)),
    end: Number((c.end * factor).toFixed(2)),
  }));
}

export function exportToSrt(
  cues: DubCue[],
  characters: DubCharacter[],
  opts: { useAlt?: boolean; includeSpeaker?: boolean } = {}
): string {
  const charMap = new Map(characters.map((c) => [c.id, c.name]));
  const sorted = [...cues].sort((a, b) => a.startSec - b.startSec);
  return sorted
    .map((cue, idx) => {
      const dur = getCueEffectiveDuration(cue);
      const body = (opts.useAlt && cue.textAlt?.trim() ? cue.textAlt : cue.text).trim();
      const speaker = opts.includeSpeaker ? charMap.get(cue.characterId) : undefined;
      const line = speaker ? `${speaker}: ${body}` : body;
      return `${idx + 1}\n${formatSrtTime(cue.startSec, ',')} --> ${formatSrtTime(cue.startSec + dur, ',')}\n${line}\n`;
    })
    .join('\n');
}

export function exportToVtt(
  cues: DubCue[],
  characters: DubCharacter[],
  opts: { useAlt?: boolean; includeSpeaker?: boolean } = {}
): string {
  const charMap = new Map(characters.map((c) => [c.id, c.name]));
  const sorted = [...cues].sort((a, b) => a.startSec - b.startSec);
  const body = sorted
    .map((cue) => {
      const dur = getCueEffectiveDuration(cue);
      const text = (opts.useAlt && cue.textAlt?.trim() ? cue.textAlt : cue.text).trim();
      const speaker = opts.includeSpeaker ? charMap.get(cue.characterId) : undefined;
      const line = speaker ? `<v ${speaker}>${text}` : text;
      return `${formatSrtTime(cue.startSec, '.')} --> ${formatSrtTime(cue.startSec + dur, '.')}\n${line}\n`;
    })
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export function exportToRecordingScriptTxt(project: DubbingProject): string {
  const charMap = new Map(project.characters.map((c) => [c.id, c]));
  const sorted = [...project.cues].sort((a, b) => a.startSec - b.startSec);
  const header = [
    `SCENARIUSZ DUBBINGOWY: ${project.title}`,
    project.description ? project.description : '',
    `FPS: ${project.fps} | Kwestii: ${sorted.length} | Postaci: ${project.characters.length}`,
    '='.repeat(60),
    '',
  ]
    .filter(Boolean)
    .join('\n');

  const lines = sorted.map((c, idx) => {
    const ch = charMap.get(c.characterId);
    const dur = getCueEffectiveDuration(c);
    const note = c.voiceNote ? `  [Wskazówka: ${c.voiceNote}]` : '';
    const status = c.takes.length > 0 ? '[✓ NAGRANE]' : '[ ]';
    const alt = c.textAlt?.trim() ? `\n    (${project.altLanguageCode.toUpperCase()}): ${c.textAlt}` : '';
    return `#${idx + 1}  ${formatSrtTime(c.startSec, ',').slice(0, 8)} → ${formatSrtTime(c.startSec + dur, ',').slice(0, 8)}  ${status}\n${(ch?.name ?? 'POSTAĆ').toUpperCase()}: ${c.text}${note}${alt}\n`;
  });

  return header + lines.join('\n');
}
