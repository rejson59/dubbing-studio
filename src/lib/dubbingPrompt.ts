/** What a translation for dubbing needs beyond the words. Shared by Gemini and Groq. */

export interface DubLine {
  start: number;
  end: number;
  text: string;
  /** Who speaks, e.g. "Postać 2 (wysoki głos)". */
  speaker?: string;
}

export interface TranslatedLine {
  source: string;
  polish: string;
}

/** Comfortable speed of Polish acting. Faster lines are mumbled. */
const CHARS_PER_SEC = 15;
const BATCH = 40;
const CONTEXT_LINES = 8;

export function buildDubbingRules(sourceLang: string, adaptLength: boolean): string {
  return [
    `You write the Polish dubbing script of an animated film. Source language: "${sourceLang || 'auto'}".`,
    'Read the whole scene first, then translate line by line. The result is read aloud by actors, not shown as subtitles.',
    '- Natural spoken Polish, the way such a character would really talk. No word-for-word calques.',
    '- Keep jokes, sarcasm, swearing, emotion and the tone of each character. Replace a pun that does not work with one that does.',
    '- Keep each character consistent: the same names, the same way of addressing others, the same catchphrases.',
    '- Polish verbs and adjectives show gender. Take it from the names and the dialogue; the pitch in "speaker" is only a hint. When unsure, phrase the line without gender.',
    '- Automatic transcripts contain misheard words and miss punctuation. Work out what was really said and translate that.',
    '- A sentence may continue in the next line. Keep the break in the same place, so the picture still matches.',
    '- Write numbers and abbreviations the way they are spoken.',
    adaptLength
      ? '- "maxChars" is what an actor can say in the time of that line. Do not exceed it: shorten the thought, keep the meaning. Do not pad short lines either.'
      : '- Translate everything, even if a line gets longer.',
    'One item in, one item out, in the same order. Never merge, split or skip items.',
  ].join('\n');
}

/** The shared key pool has a prompt of its own; this goes along with the glossary. */
export const POOL_DUBBING_HINT =
  'This is a dubbing script read aloud by actors: natural spoken Polish, keep jokes, swearing and the tone of each character, correct grammatical gender, consistent names. Automatic transcripts contain misheard words: translate what was really said.';

export function buildDubbingItems(lines: readonly DubLine[], adaptLength: boolean): string {
  return JSON.stringify(
    lines.map((line, id) => {
      const durSec = Number(Math.max(0.4, line.end - line.start).toFixed(2));
      return {
        id,
        ...(line.speaker ? { speaker: line.speaker } : {}),
        durSec,
        ...(adaptLength ? { maxChars: Math.max(6, Math.round(durSec * CHARS_PER_SEC)) } : {}),
        text: line.text,
      };
    }),
  );
}

export function buildDubbingContext(previous: readonly TranslatedLine[]): string {
  if (previous.length === 0) return '';
  return `Already translated just before (context only, do not return it):\n${previous.map((p) => `${p.source} => ${p.polish}`).join('\n')}`;
}

/**
 * Long scripts go in parts: a model that gets 400 lines at once loses some of them.
 * When the count does not match, the part is halved and tried again.
 */
export async function translateInParts<T extends DubLine>(
  lines: readonly T[],
  translate: (part: T[], previous: TranslatedLine[]) => Promise<string[]>,
  onProgress?: (done: number, total: number) => void,
): Promise<string[]> {
  const polish: string[] = [];
  const run = async (part: T[]): Promise<void> => {
    const from = Math.max(0, polish.length - CONTEXT_LINES);
    const previous = polish.slice(from).map((p, i) => ({ source: lines[from + i].text, polish: p }));
    let result: string[] | null = null;
    try {
      result = await translate(part, previous);
    } catch (e) {
      if (part.length === 1 || !(e instanceof Error) || !/tłumaczeń zamiast/.test(e.message)) throw e;
    }
    if (result?.length === part.length) {
      polish.push(...result);
      onProgress?.(polish.length, lines.length);
      return;
    }
    if (part.length === 1) throw new Error('Tłumaczenie wróciło niepełne. Spróbuj ponownie.');
    const half = Math.ceil(part.length / 2);
    await run(part.slice(0, half));
    await run(part.slice(half));
  };
  for (let i = 0; i < lines.length; i += BATCH) await run(lines.slice(i, i + BATCH));
  return polish;
}
