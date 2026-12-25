import type { DubCue } from '../types/dubbing.ts';

export interface HeardLine {
  start: number;
  end: number;
  text: string;
}

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const round = (sec: number) => Number(sec.toFixed(2));

type ScriptWord = { word: string; line: number };
type FilmWord = { word: string; start: number; end: number };

function filmWords(heard: readonly HeardLine[]): FilmWord[] {
  return heard.flatMap((h) => {
    const words = wordsOf(h.text);
    const letters = words.reduce((n, w) => n + w.length + 1, 0);
    let at = 0;
    return words.map((word) => {
      const start = h.start + ((h.end - h.start) * at) / letters;
      at += word.length + 1;
      return { word, start, end: h.start + ((h.end - h.start) * at) / letters };
    });
  });
}

function matchScript(
  script: readonly ScriptWord[],
  film: readonly FilmWord[],
  lineCount: number
): { score: number; spans: Array<{ start: number; end: number } | undefined> } | null {
  if (script.length === 0 || film.length === 0) return null;

  const best = Array.from({ length: script.length + 1 }, () => new Uint32Array(film.length + 1));
  for (let i = script.length - 1; i >= 0; i -= 1)
    for (let j = film.length - 1; j >= 0; j -= 1)
      best[i]![j] = script[i]!.word === film[j]!.word ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  if (best[0]![0]! < script.length * 0.6) return null;

  const spans: Array<{ start: number; end: number } | undefined> = Array.from({ length: lineCount });
  for (let i = 0, j = 0; i < script.length && j < film.length; ) {
    if (script[i]!.word === film[j]!.word && best[i]![j] === best[i + 1]![j + 1]! + 1) {
      const span = spans[script[i]!.line];
      spans[script[i]!.line] = { start: span?.start ?? film[j]!.start, end: film[j]!.end };
      i += 1;
      j += 1;
    } else if (best[i + 1]![j]! >= best[i]![j + 1]!) i += 1;
    else j += 1;
  }
  return { score: best[0]![0]! / script.length, spans };
}

function applySpans(
  cues: readonly DubCue[],
  spans: Array<{ start: number; end: number } | undefined>
): DubCue[] {
  let free = 0;
  return cues.map((cue, i) => {
    const next = spans.slice(i + 1).find(Boolean)?.start ?? Infinity;
    const start = Math.max(free, spans[i]?.start ?? free + 0.1);
    const end = Math.min(spans[i]?.end ?? start + cue.durationSec, next);
    const durationSec = Math.max(0.45, end - start);
    free = start + durationSec;
    return { ...cue, startSec: round(start), durationSec: round(durationSec) };
  });
}

/**
 * Moves known lines to where they are heard in the film. Words of the original English or the
 * Polish text are matched in order, so a local MP4 with Polish subs still lines up.
 * Texts, characters and takes stay. Returns null when what was heard is not this script.
 */
export function timeLinesByFilm(cues: readonly DubCue[], heard: readonly HeardLine[]): DubCue[] | null {
  const film = filmWords(heard);
  const en = matchScript(
    cues.flatMap((cue, line) => wordsOf(cue.textAlt ?? '').map((word) => ({ word, line }))),
    film,
    cues.length
  );
  const pl = matchScript(
    cues.flatMap((cue, line) => wordsOf(cue.text).map((word) => ({ word, line }))),
    film,
    cues.length
  );
  const used = [en, pl].filter((m): m is NonNullable<typeof m> => Boolean(m)).sort((a, b) => b.score - a.score)[0];
  return used ? applySpans(cues, used.spans) : null;
}
