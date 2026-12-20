/**
 * Pomocniki rozpoznawania mowy, tłumaczenia i adaptacji tekstu pod polski dubbing:
 * - czyszczenie tagów/artefaktów napisów
 * - filtrowanie halucynacji Whispera (outro, pętle powtórzeń, cisza) i deduplikacja okien
 * - detekcja języka (16 języków: stopwordy + znaki diakrytyczne)
 * - dobór publicznego modelu tłumaczenia (NLLB-200 / M2M-100 pod Transformers.js)
 * - czyszczenie artefaktów tłumaczenia (prefiksy kodów, pętle, interpunkcja ?/!)
 * - naturalna kompresja polskich dialogów pod tempo mówienia (CPS <= 21 zn./s)
 * - usuwanie kolizji czasowych między kolejnymi kwestiami
 */

export type TranslationEngineChoice = 'nllb' | 'm2m100';

export interface TranslationModelSpec {
  id: string;
  family: TranslationEngineChoice;
  srcLang: string;
  tgtLang: string;
  label: string;
  approxMb: number;
}

export interface DubbingAdaptResult {
  text: string;
  originalCps: number;
  adaptedCps: number;
  tooFast: boolean;
  shortened: boolean;
}

export interface TimedTextSegment {
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export const SUPPORTED_SOURCE_LANGS: Array<{ code: string; label: string; whisperName?: string }> = [
  { code: 'auto', label: 'Auto (wykryj z mowy)' },
  { code: 'en', label: 'Angielski (EN)', whisperName: 'english' },
  { code: 'de', label: 'Niemiecki (DE)', whisperName: 'german' },
  { code: 'fr', label: 'Francuski (FR)', whisperName: 'french' },
  { code: 'es', label: 'Hiszpański (ES)', whisperName: 'spanish' },
  { code: 'it', label: 'Włoski (IT)', whisperName: 'italian' },
  { code: 'uk', label: 'Ukraiński (UK)', whisperName: 'ukrainian' },
  { code: 'ru', label: 'Rosyjski (RU)', whisperName: 'russian' },
  { code: 'cs', label: 'Czeski (CS)', whisperName: 'czech' },
  { code: 'sk', label: 'Słowacki (SK)', whisperName: 'slovak' },
  { code: 'pt', label: 'Portugalski (PT)', whisperName: 'portuguese' },
  { code: 'nl', label: 'Niderlandzki (NL)', whisperName: 'dutch' },
  { code: 'sv', label: 'Szwedzki (SV)', whisperName: 'swedish' },
  { code: 'tr', label: 'Turecki (TR)', whisperName: 'turkish' },
  { code: 'ja', label: 'Japoński (JA)', whisperName: 'japanese' },
  { code: 'ko', label: 'Koreański (KO)', whisperName: 'korean' },
  { code: 'zh', label: 'Chiński (ZH)', whisperName: 'chinese' },
  { code: 'pl', label: 'Polski (PL — bez tłumaczenia)', whisperName: 'polish' },
];

const NLLB_CODES: Record<string, string> = {
  en: 'eng_Latn',
  de: 'deu_Latn',
  fr: 'fra_Latn',
  es: 'spa_Latn',
  it: 'ita_Latn',
  pt: 'por_Latn',
  nl: 'nld_Latn',
  uk: 'ukr_Cyrl',
  ru: 'rus_Cyrl',
  cs: 'ces_Latn',
  sk: 'slk_Latn',
  ja: 'jpn_Jpan',
  ko: 'kor_Hang',
  zh: 'zho_Hans',
  tr: 'tur_Latn',
  sv: 'swe_Latn',
  pl: 'pol_Latn',
};

const M2M_SUPPORTED = new Set([
  'en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'uk', 'ru', 'cs', 'sk', 'ja', 'ko', 'zh', 'tr', 'sv', 'pl',
]);

/**
 * Wybiera publiczny model tłumaczenia ONNX kompatybilny z Transformers.js.
 * Repozytoria `Xenova/opus-mt-*-pl` nie istnieją na Hugging Face (zwracają 401),
 * dlatego używamy zweryfikowanych modeli wielojęzycznych `Xenova/nllb-200-distilled-600M`
 * oraz lżejszego `Xenova/m2m100_418M`.
 */
export function pickTranslationModel(
  sourceLang: string,
  engine: TranslationEngineChoice = 'nllb'
): TranslationModelSpec | null {
  const code = (sourceLang || 'en').toLowerCase().slice(0, 2);
  if (code === 'pl') return null;

  if (engine === 'm2m100') {
    const src = M2M_SUPPORTED.has(code) ? code : 'en';
    return {
      id: 'Xenova/m2m100_418M',
      family: 'm2m100',
      srcLang: src,
      tgtLang: 'pl',
      label: `M2M-100 (${src.toUpperCase()} → PL)`,
      approxMb: 632,
    };
  }

  const nllbSrc = NLLB_CODES[code] ?? 'eng_Latn';
  return {
    id: 'Xenova/nllb-200-distilled-600M',
    family: 'nllb',
    srcLang: nllbSrc,
    tgtLang: 'pol_Latn',
    label: `NLLB-200 (${code.toUpperCase()} → PL)`,
    approxMb: 895,
  };
}

export function cleanSubtitleArtifacts(raw: string): string {
  return (raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{\\[^}]*\}/g, ' ')
    .replace(/\[[^\]]*(music|muzyka|applause|brawa|laughter|śmiech|sfx|sound|dźwięk|sigh|gasp|cheering|oklaski)[^\]]*\]/gi, ' ')
    .replace(/\([^)]*(music|muzyka|applause|brawa|laughter|śmiech|sigh|gasp|groan|crying|płacze|oklaski)[^)]*\)/gi, ' ')
    .replace(/[♪♫]+/g, ' ')
    .replace(/^\s*[-–—]\s*/, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .trim();
}

const WHISPER_HALLUCINATION_PATTERNS: RegExp[] = [
  /^(?:thanks?|thank you) for watching[.!]*$/i,
  /^please (?:like and )?subscribe[.!]*$/i,
  /^subtitles? by\b/i,
  /amara\.org/i,
  /^transcribed by\b/i,
  /^caption(?:ed|s) by\b/i,
  /^www\.\S+$/i,
  /^dziękujemy za oglądanie[.!]*$/i,
  /^napisy (?:stworzone|opracowane) przez\b/i,
  /^subskrybuj(?:cie)? kanał[.!]*$/i,
  /^vielen dank fürs zuschauen[.!]*$/i,
  /^merci d'avoir regardé[.!]*$/i,
  /^gracias por ver[.!]*$/i,
  /^[.\s,…!?-]+$/,
];

/**
 * Wykrywa typowe halucynacje Whispera (napisy końcowe z ciszy, adresy stron, pętle słów).
 */
export function isWhisperHallucination(text: string): boolean {
  const clean = cleanSubtitleArtifacts(text);
  if (!clean) return true;
  if (WHISPER_HALLUCINATION_PATTERNS.some((re) => re.test(clean))) return true;

  // Wykryj nienaturalne zapętlenie tego samego słowa >= 4 razy z rzędu (np. "you you you you")
  if (/\b([\p{L}'-]+)(?:\s+\1){3,}\b/iu.test(clean)) return true;

  // Wykryj krótkie śmieci same symbole / pojedynczy znak niebędący literą/cyfrą
  if (!/[\p{L}\p{N}]/u.test(clean)) return true;

  return false;
}

/**
 * Usuwa halucynacje Whispera i fragmenty wypadające na kompletną ciszę w sygnale audio.
 */
export function filterWhisperHallucinations<T extends TimedTextSegment>(
  segments: T[],
  samples?: Float32Array,
  sampleRate = 16000
): { kept: T[]; removedCount: number } {
  const kept: T[] = [];
  let removedCount = 0;

  for (const seg of segments) {
    const clean = cleanSubtitleArtifacts(seg.text);
    if (isWhisperHallucination(clean)) {
      removedCount += 1;
      continue;
    }

    if (samples && samples.length > 0) {
      const s0 = Math.max(0, Math.floor(seg.start * sampleRate));
      const s1 = Math.min(samples.length, Math.floor(seg.end * sampleRate));
      if (s1 > s0 + 160) {
        let sumSq = 0;
        for (let i = s0; i < s1; i += 1) sumSq += samples[i] * samples[i];
        const rms = Math.sqrt(sumSq / (s1 - s0));
        if (rms < 0.0035) {
          removedCount += 1;
          continue;
        }
      }
    }

    kept.push({ ...seg, text: clean });
  }

  return { kept, removedCount };
}

/**
 * Usuwa zduplikowane fragmenty pojawiające się na styku okien (`stride_length_s`) Whispera.
 */
export function deduplicateOverlappingChunks<T extends TimedTextSegment>(segments: T[]): T[] {
  const out: T[] = [];
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  for (const seg of segments) {
    const curNorm = norm(seg.text);
    if (!curNorm) continue;

    if (out.length > 0) {
      const prev = out[out.length - 1];
      const prevNorm = norm(prev.text);
      const timeGap = seg.start - prev.end;
      if (timeGap < 1.2 && curNorm === prevNorm) {
        // Połącz zakres czasowy bez duplikowania tekstu
        prev.end = Math.max(prev.end, seg.end);
        continue;
      }
    }
    out.push({ ...seg });
  }
  return out;
}

export function detectTextLanguage(text: string): string {
  const sample = (text || '').toLowerCase();
  if (!sample.trim()) return 'en';

  if (/[\u3040-\u30ff]/.test(sample)) return 'ja';
  if (/[\uac00-\ud7af]/.test(sample)) return 'ko';
  if (/[\u4e00-\u9fff]/.test(sample)) return 'zh';
  if (/[іїєґ]/.test(sample)) return 'uk';
  if (/[\u0400-\u04ff]/.test(sample)) return 'ru';
  if (/[ąćęłńóśźż]/.test(sample)) return 'pl';
  if (/[ğşı]/.test(sample)) return 'tr';
  if (/[ěščřžůďťň]/.test(sample)) return 'cs';
  if (/[ľĺŕô]/.test(sample)) return 'sk';
  if (/[äöß]/.test(sample) && !/[å]/.test(sample)) return 'de';
  if (/[åäö]/.test(sample)) return 'sv';
  if (/[ãõç]/.test(sample) && !/[œ]/.test(sample)) return 'pt';
  if (/[¿¡ñ]/.test(sample)) return 'es';
  if (/[àâçéèêëîïôùûüÿœ]/.test(sample)) return 'fr';

  const words = new Set(sample.match(/[\p{L}']+/gu) ?? []);
  const score = (list: string[]) => list.reduce((acc, w) => acc + (words.has(w) ? 1 : 0), 0);

  const scores: Array<[string, number]> = [
    ['en', score(['the', 'and', 'you', 'that', 'is', 'are', 'what', 'this', 'have', 'with', 'not', 'but', 'it', 'we', 'your', 'just', 'don\'t'])],
    ['de', score(['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'du', 'ein', 'wir', 'sie', 'mit', 'auf', 'aber', 'was', 'hier'])],
    ['fr', score(['le', 'la', 'les', 'et', 'est', 'pas', 'je', 'tu', 'nous', 'vous', 'dans', 'pour', 'que', 'une', 'mais', 'avec'])],
    ['es', score(['el', 'la', 'los', 'las', 'y', 'es', 'no', 'yo', 'que', 'en', 'un', 'una', 'para', 'con', 'por', 'pero', 'como'])],
    ['it', score(['il', 'la', 'che', 'di', 'non', 'un', 'una', 'per', 'sono', 'con', 'come', 'ma', 'si', 'sei', 'questo'])],
    ['pt', score(['não', 'nao', 'que', 'para', 'com', 'uma', 'voce', 'você', 'isso', 'mas', 'está', 'esta', 'como', 'meu'])],
    ['nl', score(['het', 'een', 'van', 'niet', 'dat', 'voor', 'met', 'zijn', 'ik', 'je', 'maar', 'ook', 'dit', 'hier'])],
    ['sv', score(['och', 'att', 'det', 'som', 'är', 'ar', 'jag', 'inte', 'för', 'for', 'med', 'du', 'har', 'vi'])],
    ['tr', score(['ve', 'bir', 'bu', 'ne', 'ben', 'sen', 'için', 'değil', 'var', 'yok', 'ama', 'çok', 'gibi'])],
    ['cs', score(['že', 'ze', 'jsem', 'jsi', 'jsme', 'není', 'neni', 'ale', 'pro', 'tady', 'co', 'jak', 'být', 'tohle'])],
    ['pl', score(['nie', 'jest', 'sie', 'się', 'to', 'jak', 'ale', 'czy', 'juz', 'już', 'tylko', 'bardzo', 'tutaj', 'moze', 'może', 'jestem'])],
  ];

  scores.sort((a, b) => b[1] - a[1]);
  return scores[0][1] > 0 ? scores[0][0] : 'en';
}

/**
 * Czyści artefakty generowania NLLB-200 / M2M-100:
 * - usuwa wyciekłe prefiksy tokenów języka (np. `pol_Latn `, `>>pol<< `),
 * - usuwa zapętlone powtórzenia krótkich słów/fraz z dekodera,
 * - normalizuje interpunkcję i zachowuje znak `?` / `!` z oryginału.
 */
export function cleanTranslationOutput(rawPl: string, sourceText = ''): string {
  let text = cleanSubtitleArtifacts(rawPl)
    .replace(/^(?:(?:pol|eng|deu|fra|spa|ita|ukr|rus)_[A-Za-z]{4}|>>[a-z]{2,3}<<)\s*/i, '')
    .replace(/^["„»]+\s*|\s*["”«]+$/g, (m) => (sourceText.includes('"') || sourceText.includes('„') ? m : ''))
    .replace(/\s*\.\.\.\s*/g, '… ')
    .replace(/\.{2,}/g, '…')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:…])/g, '$1')
    .trim();

  // Redukcja pętli dekodera: "tak, tak, tak, tak" -> "tak, tak"
  text = text.replace(/\b([\p{L}'-]+)(?:,\s+\1){2,}\b/giu, '$1');
  text = text.replace(/\b([\p{L}'-]+)(?:\s+\1){2,}\b/giu, '$1');

  // Zachowaj wielką literę na początku, jeśli oryginał zaczyna się wielką literą
  const srcClean = sourceText.trim();
  if (text.length > 0 && /^[A-ZÀ-ŽА-ЯЁІЇЄҐ]/.test(srcClean)) {
    text = text[0].toUpperCase() + text.slice(1);
  }

  // Pilnuj zgodności interpunkcji pytającej / wykrzyknikowej na końcu
  if (text.length > 0 && !/[.!?…]$/.test(text)) {
    if (srcClean.endsWith('?')) text += '?';
    else if (srcClean.endsWith('!')) text += '!';
  } else if (text.endsWith('.') && srcClean.endsWith('?')) {
    text = `${text.slice(0, -1)}?`;
  }

  return text;
}

const DUBBING_SHORTHANDS: Array<[RegExp, string]> = [
  [/\b(?:no więc|no tak|w zasadzie|tak naprawdę|po prostu|jakby nie patrzeć|szczerze mówiąc|prawda jest taka,\s*że)\s+/gi, ''],
  [/\bw rzeczywistości\b/gi, 'naprawdę'],
  [/\bw każdym razie\b/gi, 'tak czy siak'],
  [/\bw tym momencie\b/gi, 'teraz'],
  [/\bw tej chwili\b/gi, 'teraz'],
  [/\bna chwilę obecną\b/gi, 'teraz'],
  [/\bdlatego,\s*że\b/gi, 'bo'],
  [/\bdlatego że\b/gi, 'bo'],
  [/\bponieważ\b/gi, 'bo'],
  [/\baczkolwiek\b/gi, 'choć'],
  [/\bjakkolwiek\b/gi, 'choć'],
  [/\bwydaje mi się,\s*że\b/gi, 'chyba'],
  [/\bjestem przekonany,\s*że\b/gi, 'wiem, że'],
  [/\bjestem przekonana,\s*że\b/gi, 'wiem, że'],
  [/\bzastanawiam się,\s*czy\b/gi, 'ciekawe, czy'],
  [/\bja myślę,\s*że\b/gi, 'myślę, że'],
  [/\bto jest naprawdę\b/gi, 'to naprawdę'],
  [/\bto nie ma żadnego sensu\b/gi, 'bez sensu'],
  [/\bz całą pewnością\b/gi, 'na pewno'],
  [/\bzdecydowanie\b/gi, ''],
  [/\boczywiście,\s*że\b/gi, 'pewnie'],
  [/\bna pewno\b/gi, 'pewnie'],
  [/\bczy nie możesz\b/gi, 'nie możesz'],
  [/\bczy możesz\b/gi, 'możesz'],
  [/\bczy mógłbyś\b/gi, 'mógłbyś'],
  [/\bczy mogłabyś\b/gi, 'mogłabyś'],
  [/\bpowiedziałem ci\b/gi, 'mówiłem ci'],
  [/\bpowiedziałam ci\b/gi, 'mówiłam ci'],
  [/\bnie mam pojęcia\b/gi, 'nie wiem'],
  [/\bwszystko w porządku\b/gi, 'okej'],
  [/\b([\p{L}'-]+)\s+\1\b/giu, '$1'],
];

function computeLocalCps(text: string, durationSec: number): number {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 0;
  return Math.round((clean.length / Math.max(0.25, durationSec)) * 10) / 10;
}

/**
 * Dopasowuje polskie tłumaczenie do slotu czasowego dubbingu:
 * czyści artefakty tłumacza i przy CPS > 21 skraca rozwlekłe zwroty bez zmiany sensu.
 */
export function adaptPolishForDubbing(
  rawPl: string,
  durationSec: number,
  maxCps = 21,
  sourceText = ''
): DubbingAdaptResult {
  let text = cleanTranslationOutput(rawPl, sourceText);

  const originalCps = computeLocalCps(text, durationSec);
  let shortened = false;

  if (originalCps > maxCps) {
    let candidate = text;
    for (const [pattern, replacement] of DUBBING_SHORTHANDS) {
      if (computeLocalCps(candidate, durationSec) <= maxCps) break;
      const next = candidate
        .replace(pattern, replacement)
        .replace(/\s+/g, ' ')
        .replace(/\s+([,.!?;:…])/g, '$1')
        .replace(/^,\s*/, '')
        .trim();
      if (next && next.length < candidate.length) {
        candidate = next;
        shortened = true;
      }
    }
    if (shortened && candidate.length > 0 && /^[A-ZĄĆĘŁŃÓŚŹŻ]/.test(text)) {
      candidate = candidate[0].toUpperCase() + candidate.slice(1);
    }
    text = candidate;
  }

  const adaptedCps = computeLocalCps(text, durationSec);
  return {
    text,
    originalCps,
    adaptedCps,
    tooFast: adaptedCps > maxCps + 2,
    shortened,
  };
}

/**
 * Usuwa nakładanie się kolejnych segmentów mowy i wymusza minimalną długość kwestii.
 */
export function resolveOverlappingDubbingCues<T extends TimedTextSegment>(
  segments: T[],
  minDurationSec = 0.5,
  gapSec = 0.05
): T[] {
  const sorted = [...segments]
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end))
    .map((s) => ({ ...s, start: Math.max(0, s.start), end: Math.max(s.start + minDurationSec, s.end) }))
    .sort((a, b) => a.start - b.start);

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const cur = sorted[i];
    const next = sorted[i + 1];
    if (cur.end > next.start - gapSec) {
      const clampedEnd = Math.max(cur.start + minDurationSec, next.start - gapSec);
      cur.end = Number(clampedEnd.toFixed(2));
      if (next.start < cur.end + gapSec) {
        next.start = Number((cur.end + gapSec).toFixed(2));
        if (next.end < next.start + minDurationSec) {
          next.end = Number((next.start + minDurationSec).toFixed(2));
        }
      }
    }
  }
  return sorted;
}
