/**
 * Solo BYOK client for Groq Cloud API:
 * - Speech-to-Text: `whisper-large-v3-turbo` (fast, accurate, up to 100 MB, free tier)
 * - Translation & Polish dubbing adaptation: `openai/gpt-oss-120b` (fallback `openai/gpt-oss-20b`)
 *   (Note: llama-3.3-70b-versatile / llama-3.1-8b-instant were retired for free tier in Aug 2026.)
 */

import type { DetectedSpeakerProfile } from './speakerDiarization.ts';
import {
  adaptPolishForDubbing,
  cleanSubtitleArtifacts,
  resolveOverlappingDubbingCues,
} from './dubbingAdapter.ts';
import { computeCps } from './timecode.ts';
import { extractJsonObject, type GeminiAutoDubResult, type GeminiPreparedCue } from './geminiAutoDub.ts';

export const GROQ_KEY_STORAGE = 'haraka_groq_api_key_v1';
export const GROQ_CHAT_MODEL_STORAGE = 'haraka_groq_chat_model_v1';
export const GROQ_API_BASE = 'https://api.groq.com/openai/v1';

export const DEFAULT_GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';
export const DEFAULT_GROQ_CHAT_MODEL = 'openai/gpt-oss-120b';

export const GROQ_CHAT_MODELS = [
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', note: 'Najlepsza jakość PL · ~500 tok/s' },
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', note: 'Ultra-szybki · ~1000 tok/s' },
  { id: 'qwen/qwen3.6-27b', label: 'Qwen 3.6 27B', note: 'Alternatywa wielojęzyczna' },
];

export function loadSavedGroqKey(): string {
  try {
    return localStorage.getItem(GROQ_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveGroqKey(key: string): void {
  try {
    const clean = key.trim();
    if (clean) localStorage.setItem(GROQ_KEY_STORAGE, clean);
    else localStorage.removeItem(GROQ_KEY_STORAGE);
  } catch {
    /* ignore */
  }
}

export function loadSavedGroqChatModel(): string {
  try {
    return localStorage.getItem(GROQ_CHAT_MODEL_STORAGE) || DEFAULT_GROQ_CHAT_MODEL;
  } catch {
    return DEFAULT_GROQ_CHAT_MODEL;
  }
}

export function saveGroqChatModel(modelId: string): void {
  try {
    const clean = modelId.trim();
    if (clean) localStorage.setItem(GROQ_CHAT_MODEL_STORAGE, clean);
  } catch {
    /* ignore */
  }
}

function buildGroqHttpError(status: number, bodyText: string, stage: string): Error {
  let msg: string;
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    msg = parsed.error?.message ?? '';
  } catch {
    msg = bodyText.slice(0, 220);
  }
  if (status === 401 || status === 403) {
    return new Error(`Nieprawidłowy klucz Groq API (HTTP ${status}). Sprawdź klucz w console.groq.com.`);
  }
  if (status === 429) {
    return new Error('Przekroczono limit darmowego tieru Groq (HTTP 429). Odczekaj chwilę lub dołącz do puli pokoju.');
  }
  return new Error(`Błąd Groq (${stage}, HTTP ${status}): ${msg || 'nieznany błąd'}`);
}

export function normalizeGroqWhisperSegments(
  segments: ReadonlyArray<{ start?: number; end?: number; text?: string }>,
  translatedTexts: readonly string[] | null,
  opts: {
    sourceLang: string;
    autoTranslate: boolean;
    adaptLength: boolean;
    keepOriginalAlt: boolean;
  }
): Omit<GeminiAutoDubResult, 'modelUsed'> {
  const cleaned = segments
    .map((s, idx) => {
      const start = Math.max(0, Number(s.start ?? 0));
      const end = Math.max(start + 0.35, Number(s.end ?? start + 1.5));
      const orig = cleanSubtitleArtifacts(String(s.text ?? ''));
      const pl = translatedTexts && translatedTexts[idx] ? cleanSubtitleArtifacts(translatedTexts[idx]) : orig;
      return {
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
        text: opts.autoTranslate ? pl || orig : orig,
        textAlt: orig,
        speakerIndex: 0,
      };
    })
    .filter((s) => s.text.length > 0);

  const resolved = resolveOverlappingDubbingCues(cleaned, 0.45, 0.04);
  if (resolved.length === 0) {
    throw new Error('Groq Whisper nie wykrył mowy w tym pliku.');
  }

  const cues: GeminiPreparedCue[] = resolved.map((seg) => {
    const origMatch = cleaned.find((c) => Math.abs(c.start - seg.start) < 0.08);
    const dur = Math.max(0.4, seg.end - seg.start);
    let text = seg.text;
    let shortened = false;
    let tooFast = computeCps(text, dur) > 21;
    if (opts.autoTranslate && opts.adaptLength) {
      const adapted = adaptPolishForDubbing(text, dur, 21, origMatch?.textAlt ?? '');
      text = adapted.text;
      shortened = adapted.shortened;
      tooFast = adapted.tooFast;
    }
    const textAlt =
      opts.keepOriginalAlt && origMatch?.textAlt && origMatch.textAlt !== text ? origMatch.textAlt : undefined;
    return {
      start: seg.start,
      end: seg.end,
      text,
      textAlt,
      speakerIndex: 0,
      shortened,
      tooFast,
    };
  });

  const speakers: DetectedSpeakerProfile[] = [
    {
      speakerIndex: 0,
      label: 'Mówca 1',
      color: '#e35b64',
      avatarEmoji: '🎙️',
      avgPitchHz: 180,
      cueCount: cues.length,
      recommendedPreset: 'clean',
    },
  ];

  return {
    sourceLang: (opts.sourceLang || 'en').toLowerCase().slice(0, 2),
    cues,
    speakers,
  };
}

export async function runGroqTranslateCues(params: {
  apiKey: string;
  model: string;
  cues: Array<{ start: number; end: number; text: string }>;
  sourceLang: string;
  adaptLength: boolean;
  glossaryPrompt?: string;
  signal?: AbortSignal;
}): Promise<{ translations: string[]; modelUsed: string }> {
  const key = params.apiKey.trim();
  if (!key) throw new Error('Wklej własny klucz Groq API.');
  const models = [params.model.trim() || DEFAULT_GROQ_CHAT_MODEL, 'openai/gpt-oss-20b'].filter(
    (m, i, a) => m && a.indexOf(m) === i
  );
  const numbered = params.cues.map((c, idx) => ({
    id: idx,
    durSec: Number(Math.max(0.4, c.end - c.start).toFixed(2)),
    text: c.text,
  }));
  const glossaryBlock = params.glossaryPrompt?.trim()
    ? `Follow this series glossary strictly for names and recurring terms:\n${params.glossaryPrompt.trim().slice(0, 2200)}`
    : '';

  let lastErr: Error | null = null;
  for (const model of models) {
    const res = await fetch(`${GROQ_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.25,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are a Polish dubbing script translator. Return ONLY valid JSON: {"translations":["..."]}. Preserve exact item count and order.',
          },
          {
            role: 'user',
            content: [
              `Translate from "${params.sourceLang || 'auto'}" into natural spoken Polish for dubbing.`,
              params.adaptLength ? 'Fit each line into durSec (<= 20 chars/sec).' : 'Keep translations faithful.',
              glossaryBlock,
              JSON.stringify(numbered),
            ]
              .filter(Boolean)
              .join('\n'),
          },
        ],
      }),
      signal: params.signal,
    });
    if (!res.ok) {
      const err = buildGroqHttpError(res.status, await res.text(), `chat ${model}`);
      if (res.status === 401 || res.status === 403 || res.status === 429) throw err;
      lastErr = err;
      continue;
    }
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const parsed = extractJsonObject(json.choices?.[0]?.message?.content ?? '');
    const arr = Array.isArray(parsed.translations)
      ? parsed.translations.map((x) => cleanSubtitleArtifacts(String(x ?? '')))
      : [];
    if (arr.length === params.cues.length) {
      return { translations: arr, modelUsed: model };
    }
    lastErr = new Error(`Groq zwróciło ${arr.length} tłumaczeń zamiast ${params.cues.length}.`);
  }
  throw lastErr ?? new Error('Tłumaczenie Groq nie powiodło się.');
}

export function normalizeGroqMimeType(mimeType: string): string {
  const clean = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (clean === 'audio/mp3' || clean === 'audio/x-mpeg' || clean === 'audio/mpeg' || clean === 'audio/mpga') {
    return 'audio/mpeg';
  }
  if (clean === 'audio/x-wav' || clean === 'audio/wave' || clean === 'audio/vnd.wave' || clean === 'audio/wav') {
    return 'audio/wav';
  }
  if (clean === 'audio/x-flac' || clean === 'audio/flac') return 'audio/flac';
  if (clean === 'audio/x-m4a' || clean === 'audio/m4a' || clean === 'audio/mp4') return 'audio/mp4';
  if (clean === 'video/mp4') return 'video/mp4';
  if (clean === 'audio/ogg' || clean === 'application/ogg') return 'audio/ogg';
  if (clean === 'audio/opus') return 'audio/opus';
  if (clean === 'audio/webm' || clean === 'video/webm') return 'audio/webm';
  return 'audio/wav';
}

/**
 * Ensures the multipart filename extension always matches the ACTUAL audio payload
 * bytes and belongs to Groq Whisper's allowlist:
 * [flac, mp3, mp4, mpeg, mpga, m4a, ogg, opus, wav, webm].
 * Prevents HTTP 400 when a video file like `episode.mkv` or `clip.mov` was transcoded
 * to `audio/wav` locally before upload.
 */
export function buildGroqSafeAudioFilename(mimeType: string, originalFileName?: string): string {
  const normMime = normalizeGroqMimeType(mimeType);
  const extByMime: Record<string, string> = {
    'audio/flac': 'flac',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'video/mp4': 'mp4',
    'audio/ogg': 'ogg',
    'audio/opus': 'opus',
    'audio/wav': 'wav',
    'audio/webm': 'webm',
  };
  const ext = extByMime[normMime] ?? 'wav';
  const base = (originalFileName ?? 'audio')
    .replace(/^.*[\\/]/, '')
    .replace(/\.[a-z0-9]{1,8}$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${base || 'audio'}.${ext}`;
}

export async function runGroqAutoDub(params: {
  apiKey: string;
  chatModel: string;
  audioBytes: Uint8Array;
  mimeType: string;
  fileName?: string;
  sourceLang: string;
  autoTranslate: boolean;
  adaptLength: boolean;
  keepOriginalAlt: boolean;
  glossaryPrompt?: string;
  signal?: AbortSignal;
  onProgress?: (stage: string, pct: number, detail?: string) => void;
}): Promise<GeminiAutoDubResult> {
  const key = params.apiKey.trim();
  if (!key) throw new Error('Wklej własny klucz Groq API (z console.groq.com/keys).');

  params.onProgress?.('Groq Whisper v3 Turbo rozpoznaje mowę…', 45, DEFAULT_GROQ_WHISPER_MODEL);
  const safeMime = normalizeGroqMimeType(params.mimeType);
  const safeName = buildGroqSafeAudioFilename(safeMime, params.fileName);

  const form = new FormData();
  form.append('file', new Blob([params.audioBytes as unknown as BlobPart], { type: safeMime }), safeName);
  form.append('model', DEFAULT_GROQ_WHISPER_MODEL);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');
  if (params.sourceLang && params.sourceLang !== 'auto') {
    form.append('language', params.sourceLang.slice(0, 2));
  }

  const res = await fetch(`${GROQ_API_BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: params.signal,
  });
  if (!res.ok) {
    throw buildGroqHttpError(res.status, await res.text(), 'whisper');
  }
  const data = (await res.json()) as {
    language?: string;
    text?: string;
    segments?: Array<{ start?: number; end?: number; text?: string }>;
  };

  const detectedLang = (data.language || (params.sourceLang !== 'auto' ? params.sourceLang : 'en')).toLowerCase().slice(0, 2);
  const segs = (data.segments ?? []).filter((s) => String(s.text ?? '').trim().length > 0);
  if (segs.length === 0 && data.text?.trim()) {
    segs.push({ start: 0, end: 4, text: data.text.trim() });
  }

  let translations: string[] | null = null;
  let chatUsed = '';
  if (params.autoTranslate && detectedLang !== 'pl' && segs.length > 0) {
    params.onProgress?.(`Groq tłumaczy i adaptuje kwestie PL (${params.chatModel})…`, 75, `${segs.length} kwestii`);
    const tr = await runGroqTranslateCues({
      apiKey: key,
      model: params.chatModel,
      cues: segs.map((s) => ({
        start: Number(s.start ?? 0),
        end: Number(s.end ?? Number(s.start ?? 0) + 1.5),
        text: String(s.text ?? '').trim(),
      })),
      sourceLang: detectedLang,
      adaptLength: params.adaptLength,
      glossaryPrompt: params.glossaryPrompt,
      signal: params.signal,
    });
    translations = tr.translations;
    chatUsed = ` + ${tr.modelUsed}`;
  }

  const normalized = normalizeGroqWhisperSegments(segs, translations, {
    sourceLang: detectedLang,
    autoTranslate: params.autoTranslate,
    adaptLength: params.adaptLength,
    keepOriginalAlt: params.keepOriginalAlt,
  });

  return {
    ...normalized,
    modelUsed: `${DEFAULT_GROQ_WHISPER_MODEL}${chatUsed}`,
  };
}
