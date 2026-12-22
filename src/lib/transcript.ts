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

function hexToAssColor(hex: string | undefined, fallback = '&H00FFFFFF'): string {
  if (!hex) return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  return `&H00${b}${g}${r}`;
}

function formatAssTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.min(99, Math.floor((safe - Math.floor(safe)) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function sanitizeAssStyleName(name: string): string {
  return name.replace(/[,{}[\]\\]/g, ' ').replace(/\s+/g, ' ').trim() || 'Default';
}

/** Export styled SubStation Alpha (.ASS) subtitles with unique per-character colors. */
export function exportToAss(
  cues: DubCue[],
  characters: DubCharacter[],
  opts: { title?: string; useAlt?: boolean; includeSpeaker?: boolean; resX?: number; resY?: number } = {}
): string {
  const resX = opts.resX ?? 1920;
  const resY = opts.resY ?? 1080;
  const title = (opts.title ?? 'Haruka Studio').replace(/\r?\n/g, ' ');
  const charMap = new Map(characters.map((c) => [c.id, c]));
  const styleRows: string[] = [
    `Style: Default,Inter,54,&H00FFFFFF,&H000000FF,&H0012080A,&H90000000,1,0,0,0,100,100,0,0,1,3,1.5,2,60,60,52,1`,
  ];

  const styleByCharId = new Map<string, string>();
  const usedNames = new Set<string>(['Default']);
  for (const ch of characters) {
    let styleName = sanitizeAssStyleName(ch.name);
    if (usedNames.has(styleName)) {
      let n = 2;
      while (usedNames.has(`${styleName}_${n}`)) n += 1;
      styleName = `${styleName}_${n}`;
    }
    usedNames.add(styleName);
    styleByCharId.set(ch.id, styleName);
    styleRows.push(
      `Style: ${styleName},Inter,54,${hexToAssColor(ch.color)},&H000000FF,&H0012080A,&H96000000,1,0,0,0,100,100,0,0,1,3.2,1.6,2,60,60,52,1`
    );
  }

  const sorted = [...cues].sort((a, b) => a.startSec - b.startSec);
  const events = sorted.map((cue) => {
    const dur = getCueEffectiveDuration(cue);
    const ch = charMap.get(cue.characterId);
    const styleName = styleByCharId.get(cue.characterId) ?? 'Default';
    const rawText = (opts.useAlt && cue.textAlt?.trim() ? cue.textAlt : cue.text).trim();
    const safeText = rawText.replace(/\\/g, '').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\r?\n/g, '\\N');
    const line = opts.includeSpeaker && ch ? `{\\b1}${sanitizeAssStyleName(ch.name)}:{\\b0} ${safeText}` : safeText;
    return `Dialogue: 0,${formatAssTime(cue.startSec)},${formatAssTime(cue.startSec + dur)},${styleName},,0,0,0,,${line}`;
  });

  return [
    '[Script Info]',
    `Title: ${title}`,
    'ScriptType: v4.00+',
    `PlayResX: ${resX}`,
    `PlayResY: ${resY}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styleRows,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    '',
  ].join('\n');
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
