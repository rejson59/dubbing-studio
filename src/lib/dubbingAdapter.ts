/**
 * Pomocniki tłumaczenia i adaptacji tekstu pod polski dubbing:
 * - czyszczenie tagów/artefaktów napisów
 * - lekka detekcja języka (backup dla trybu Auto w Whisperze)
 * - dobór publicznego modelu tłumaczenia (NLLB-200 / M2M-100 pod Transformers.js)
 * - kompresja zbyt długich kwestii pod tempo mówienia (CPS <= 21 zn./s)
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
  { code: 'pt', label: 'Portugalski (PT)', whisperName: 'portuguese' },
  { code: 'nl', label: 'Niderlandzki (NL)', whisperName: 'dutch' },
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
    .replace(/\[[^\]]*(music|muzyka|applause|brawa|laughter|śmiech|sfx|sound|dźwięk|sigh|gasp)[^\]]*\]/gi, ' ')
    .replace(/\([^)]*(music|muzyka|applause|brawa|laughter|śmiech|sigh|gasp|groan|crying|płacze)[^)]*\)/gi, ' ')
    .replace(/[♪♫]+/g, ' ')
    .replace(/^\s*[-–—]\s*/, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .trim();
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
  if (/[ěščřžůďťň]/.test(sample)) return 'cs';
  if (/[äöüß]/.test(sample)) return 'de';
  if (/[¿¡ñ]/.test(sample)) return 'es';
  if (/[àâçéèêëîïôùûüÿœ]/.test(sample)) return 'fr';

  const words = new Set(sample.match(/[a-z']+/g) ?? []);
  const score = (list: string[]) => list.reduce((acc, w) => acc + (words.has(w) ? 1 : 0), 0);

  const scores: Array<[string, number]> = [
    ['en', score(['the', 'and', 'you', 'that', 'is', 'are', 'what', 'this', 'have', 'with', 'not', 'but', 'it', 'i', 'we'])],
    ['de', score(['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'du', 'ein', 'wir', 'sie', 'mit', 'auf'])],
    ['fr', score(['le', 'la', 'les', 'et', 'est', 'pas', 'je', 'tu', 'nous', 'vous', 'dans', 'pour', 'que', 'une'])],
    ['es', score(['el', 'la', 'los', 'las', 'y', 'es', 'no', 'yo', 'que', 'en', 'un', 'una', 'para', 'con', 'por'])],
    ['it', score(['il', 'la', 'che', 'di', 'non', 'un', 'una', 'per', 'sono', 'con', 'come', 'ma', 'si'])],
    ['pl', score(['nie', 'jest', 'sie', 'to', 'jak', 'ale', 'czy', 'juz', 'tylko', 'bardzo', 'tutaj', 'moze'])],
  ];

  scores.sort((a, b) => b[1] - a[1]);
  return scores[0][1] > 0 ? scores[0][0] : 'en';
}

const DUBBING_SHORTHANDS: Array<[RegExp, string]> = [
  [/\b(?:no więc|no tak|w zasadzie|tak naprawdę|po prostu|jakby nie patrzeć|szczerze mówiąc)\s+/gi, ''],
  [/\bw tym momencie\b/gi, 'teraz'],
  [/\bw tej chwili\b/gi, 'teraz'],
  [/\bdlatego,\s*że\b/gi, 'bo'],
  [/\bdlatego że\b/gi, 'bo'],
  [/\bponieważ\b/gi, 'bo'],
  [/\baczkolwiek\b/gi, 'choć'],
  [/\bwydaje mi się,\s*że\b/gi, 'chyba'],
  [/\bzdecydowanie\b/gi, ''],
  [/\boczywiście,\s*że\b/gi, 'pewnie'],
  [/\bna pewno\b/gi, 'pewnie'],
  [/\bczy możesz\b/gi, 'możesz'],
  [/\bczy mógłbyś\b/gi, 'mógłbyś'],
  [/\bczy mogłabyś\b/gi, 'mogłabyś'],
  [/\bnie mam pojęcia\b/gi, 'nie wiem'],
  [/\bwszystko w porządku\b/gi, 'okej'],
  [/\b(\w+)\s+\1\b/gi, '$1'],
];

function computeLocalCps(text: string, durationSec: number): number {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 0;
  return Math.round((clean.length / Math.max(0.25, durationSec)) * 10) / 10;
}

/**
 * Dopasowuje polskie tłumaczenie do slotu czasowego dubbingu:
 * czyści podwójne spacje/znaki i przy CPS > 21 skraca rozwlekłe zwroty bez zmiany sensu.
 */
export function adaptPolishForDubbing(rawPl: string, durationSec: number, maxCps = 21): DubbingAdaptResult {
  let text = cleanSubtitleArtifacts(rawPl)
    .replace(/\s*\.\.\.\s*/g, '… ')
    .replace(/\.{2,}/g, '…')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:…])/g, '$1')
    .trim();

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
    // Zachowaj wielką literę na początku, jeśli oryginał zaczynał się wielką literą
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
