import type { EmbeddedCue } from './embeddedSubtitles';
import { extractSpeakerPrefix } from './transcript.ts';

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  aAppend?: number;
  segs?: Array<{ utf8?: string; tOffsetMs?: number }>;
}

interface Word {
  text: string;
  start: number;
  /** The line it came from is gone by then. */
  limit: number;
  newSpeaker: boolean;
}

/** A silence this long between words starts a new line. */
const PAUSE_SEC = 0.9;
const MAX_LINE_SEC = 7;
const MAX_LINE_CHARS = 110;

const round = (sec: number) => Number(sec.toFixed(3));

/** [Music], (laughs), ♪: sounds, not speech. */
function speechOnly(raw: string): string {
  return raw
    .replace(/♪[^♪]*♪/g, ' ')
    .replace(/\[[^\]]*\]|\([^)]*\)|♪/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function writtenLines(events: Json3Event[]): EmbeddedCue[] {
  return events.flatMap((e) => {
    const start = (e.tStartMs ?? 0) / 1000;
    const end = start + (e.dDurationMs ?? 0) / 1000;
    if (end <= start) return [];
    const raw = (e.segs ?? []).map((s) => s.utf8 ?? '').join('').replace(/[\u200b\ufeff]/g, '').trim();
    // "- Hi.\n- Hello." is two people in one subtitle.
    const rows = raw.split('\n').map((r) => r.trim()).filter(Boolean);
    const turns = rows.length > 1 && rows.every((r) => /^[-–—]/.test(r)) ? rows : [rows.join(' ')];
    const parts = turns.flatMap((t) => {
      const named = extractSpeakerPrefix(t.replace(/^(>>|[-–—])\s*/, ''));
      // A bracket at the start is a sound here, unlike in scripts written by hand.
      const { speaker, text } = t.trimStart().startsWith('[') ? { speaker: undefined, text: t } : named;
      const clean = speechOnly(text);
      return clean ? [{ speaker, text: clean }] : [];
    });
    const total = parts.reduce((n, p) => n + p.text.length, 0);
    let at = start;
    return parts.map((p) => {
      const from = at;
      at += ((end - start) * p.text.length) / total;
      return { start: round(from), end: round(at), text: p.text, ...(p.speaker ? { speaker: p.speaker } : {}) };
    });
  });
}

/** Automatic captions come word by word, two rows at a time, so the lines are put together again. */
function heardLines(events: Json3Event[]): EmbeddedCue[] {
  const words: Word[] = [];
  for (const e of events) {
    if (e.aAppend || !e.segs) continue;
    const start = (e.tStartMs ?? 0) / 1000;
    const limit = start + (e.dDurationMs ?? 0) / 1000;
    for (const seg of e.segs) {
      const raw = (seg.utf8 ?? '').trim();
      const text = speechOnly(raw.replace(/^>>\s*/, ''));
      const newSpeaker = raw.startsWith('>>');
      if (!text) {
        if (newSpeaker) words.push({ text: '', start: start + (seg.tOffsetMs ?? 0) / 1000, limit, newSpeaker });
        continue;
      }
      words.push({ text, start: start + (seg.tOffsetMs ?? 0) / 1000, limit, newSpeaker });
    }
  }
  words.sort((a, b) => a.start - b.start);

  const cues: EmbeddedCue[] = [];
  let line: Word[] = [];
  // YouTube gives only the start of a word; its end is guessed from the length.
  const endOf = (w: Word, next?: Word) =>
    Math.min(w.start + 0.25 + w.text.length * 0.06, w.limit > w.start ? w.limit : Infinity, next?.start ?? Infinity);
  const close = (next?: Word) => {
    const text = line.map((w) => w.text).filter(Boolean).join(' ');
    if (text) cues.push({ start: round(line[0].start), end: round(Math.max(line[0].start + 0.4, endOf(line[line.length - 1], next))), text });
    line = [];
  };
  for (const word of words) {
    const last = line[line.length - 1];
    if (last) {
      const chars = line.reduce((n, w) => n + w.text.length + 1, 0);
      const sentenceEnd = /[.!?…]["”']?$/.test(last.text);
      const tooLong = word.start - line[0].start >= MAX_LINE_SEC || chars + word.text.length > MAX_LINE_CHARS;
      if (word.newSpeaker || sentenceEnd || tooLong || word.start - endOf(last) >= PAUSE_SEC) close(word);
    }
    line.push(word);
  }
  close();
  return cues;
}

/** Reads YouTube subtitles (json3) into lines with exact times. */
export function parseYouTubeCaptions(json3: unknown, automatic: boolean): EmbeddedCue[] {
  const events = (json3 as { events?: Json3Event[] } | null)?.events;
  if (!Array.isArray(events)) return [];
  return (automatic ? heardLines(events) : writtenLines(events)).sort((a, b) => a.start - b.start);
}
