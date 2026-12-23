/**
 * Chmurowy silnik Auto-Napisy & adaptacja PL oparty o Google Gemini API (BYOK).
 *
 * Przeglądarka nie pobiera Whispera ani NLLB-200 i nie obciąża CPU/RAM laptopa:
 * - małe pliki audio (< 13 MB) wysyłane są bezpośrednio bez dekodowania,
 * - klipy wideo / większe pliki zamieniane są na lekkie mono PCM16 WAV (16 kHz / 8 kHz),
 * - pliki przekraczające bezpieczny limit inline (13 MB) trafiają tymczasowo do Files API
 *   i są usuwane zaraz po otrzymaniu odpowiedzi,
 * - klucz API użytkownika (BYOK) jest wysyłany wyłącznie w nagłówku `x-goog-api-key`
 *   prosto do `generativelanguage.googleapis.com`.
 */

import type { DetectedSpeakerProfile } from './speakerDiarization.ts';
import {
  adaptPolishForDubbing,
  cleanSubtitleArtifacts,
  resolveOverlappingDubbingCues,
} from './dubbingAdapter.ts';
import { computeCps } from './timecode.ts';

export const GEMINI_KEY_STORAGE = 'haraka_gemini_api_key_v1';
export const GEMINI_MODEL_STORAGE = 'haraka_gemini_model_v1';

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const INLINE_SAFE_MAX_BYTES = 13 * 1024 * 1024; // ~17.3 MB after base64 (< 20 MB total limit)

export interface GeminiModelOption {
  id: string;
  label: string;
  note: string;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const GEMINI_FALLBACK_ORDER: readonly string[] = [
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-3.6-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-2.5-flash',
];

export const GEMINI_MODELS: GeminiModelOption[] = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', note: 'Domyślny · szybki, darmowy tier' },
  { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview', note: 'Często dostępny przy 503 · darmowy tier' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', note: 'Szybki zamiennik · darmowy tier' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', note: 'Stabilny · bardzo lekki, darmowy tier' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', note: 'Wyższa jakość · darmowy tier' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', note: 'Najnowszy model · darmowy tier' },
];

export function isGeminiOverloadedStatus(status: number): boolean {
  return status === 503 || status === 500 || status === 502 || status === 504;
}

export function buildGeminiFallbackModels(requestedModel: string, maxModels = 5): string[] {
  const clean = requestedModel.trim() || DEFAULT_GEMINI_MODEL;
  return [clean, ...GEMINI_FALLBACK_ORDER]
    .filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx)
    .slice(0, Math.max(1, maxModels));
}

export interface GeminiPreparedCue {
  start: number;
  end: number;
  text: string;
  textAlt?: string;
  speakerIndex: number;
  pitchHz?: number;
  shortened?: boolean;
  tooFast?: boolean;
}

export interface GeminiAutoDubResult {
  sourceLang: string;
  cues: GeminiPreparedCue[];
  speakers: DetectedSpeakerProfile[];
  modelUsed: string;
}

const SPEAKER_COLORS = ['#e35b64', '#f6eeee', '#d9a0a4', '#b197fc', '#ffa94d', '#38d9a9', '#f06595', '#74c0fc'];
const SPEAKER_EMOJIS = ['🎙️', '🎭', '✨', '🎬', '🔥', '🎧', '⭐', '🎤'];

export function loadSavedGeminiKey(): string {
  try {
    return localStorage.getItem(GEMINI_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveGeminiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) localStorage.setItem(GEMINI_KEY_STORAGE, trimmed);
    else localStorage.removeItem(GEMINI_KEY_STORAGE);
  } catch {
    /* ignore quota/privacy errors */
  }
}

export function loadSavedGeminiModel(): string {
  try {
    return localStorage.getItem(GEMINI_MODEL_STORAGE) || DEFAULT_GEMINI_MODEL;
  } catch {
    return DEFAULT_GEMINI_MODEL;
  }
}

export function saveGeminiModel(modelId: string): void {
  try {
    const clean = modelId.trim();
    if (clean) localStorage.setItem(GEMINI_MODEL_STORAGE, clean);
  } catch {
    /* ignore */
  }
}

/** Encode mono Float32 PCM samples into a compact 16-bit PCM WAV byte array. */
export function encodePcm16MonoWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff), true);
    offset += 2;
  }

  return new Uint8Array(buf);
}

/** Chunked base64 encoder safe for multi-megabyte Uint8Arrays without stack overflow. */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/** Parses seconds given as number, numeric string, `MM:SS`, `MM:SS.mmm`, or `HH:MM:SS.mmm`. */
export function parseGeminiTimestamp(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value !== 'string') return null;
  const s = value.trim().replace(',', '.');
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  const parts = s.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

/** Extracts a JSON object from model output, tolerating Markdown code fences. */
export function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(unfenced);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
  } catch {
    /* fallback to outer braces slice */
  }
  const firstBrace = unfenced.indexOf('{');
  const lastBrace = unfenced.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const parsed = JSON.parse(unfenced.slice(firstBrace, lastBrace + 1));
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
  }
  throw new Error('Odpowiedź Gemini nie zawiera poprawnego obiektu JSON.');
}

function normalizeMimeType(rawType: string, fileName?: string): string {
  const clean = rawType.split(';')[0].trim().toLowerCase();
  if (clean.startsWith('audio/')) {
    if (clean === 'audio/x-wav' || clean === 'audio/wave') return 'audio/wav';
    if (clean === 'audio/x-m4a') return 'audio/m4a';
    return clean;
  }
  const ext = (fileName ?? '').split('.').pop()?.toLowerCase() ?? '';
  const byExt: Record<string, string> = {
    mp3: 'audio/mp3',
    mpeg: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    opus: 'audio/opus',
    m4a: 'audio/m4a',
    aac: 'audio/aac',
    flac: 'audio/flac',
    webm: 'audio/webm',
  };
  return byExt[ext] ?? 'audio/wav';
}

export function normalizeGeminiAutoDubPayload(
  payload: Record<string, unknown>,
  opts: {
    autoTranslate: boolean;
    adaptLength: boolean;
    keepOriginalAlt: boolean;
    fallbackSourceLang?: string;
    maxDurationSec?: number;
  }
): Omit<GeminiAutoDubResult, 'modelUsed'> {
  const sourceLangRaw = typeof payload.sourceLang === 'string' ? payload.sourceLang : opts.fallbackSourceLang ?? 'en';
  const sourceLang = sourceLangRaw.trim().toLowerCase().slice(0, 2) || 'en';

  const rawSpeakers = Array.isArray(payload.speakers) ? payload.speakers : [];
  const speakerLabelByIdx = new Map<number, string>();
  for (const s of rawSpeakers) {
    if (!s || typeof s !== 'object') continue;
    const obj = s as Record<string, unknown>;
    const idx = Number(obj.index ?? obj.speakerIndex);
    const label = typeof obj.label === 'string' ? obj.label.trim() : typeof obj.name === 'string' ? obj.name.trim() : '';
    if (Number.isInteger(idx) && idx >= 0 && label) {
      speakerLabelByIdx.set(idx, label);
    }
  }

  const rawCues = Array.isArray(payload.cues) ? payload.cues : [];
  const parsedSegments: Array<{
    start: number;
    end: number;
    text: string;
    textAlt?: string;
    speakerIndex: number;
  }> = [];

  for (const item of rawCues) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const start = parseGeminiTimestamp(obj.startSec ?? obj.start);
    const rawEnd = parseGeminiTimestamp(obj.endSec ?? obj.end);
    if (start === null) continue;
    const end =
      rawEnd !== null && rawEnd > start + 0.12
        ? rawEnd
        : start + Math.max(1.2, Math.min(4.5, String(obj.text ?? '').length / 15));

    const clampedStart = opts.maxDurationSec ? Math.min(start, Math.max(0, opts.maxDurationSec - 0.25)) : start;
    const clampedEnd = opts.maxDurationSec
      ? Math.min(Math.max(end, clampedStart + 0.3), opts.maxDurationSec + 0.5)
      : Math.max(end, clampedStart + 0.3);

    const rawOrig = cleanSubtitleArtifacts(String(obj.textAlt ?? obj.originalText ?? obj.sourceText ?? ''));
    const rawPl = cleanSubtitleArtifacts(String(obj.text ?? obj.polishText ?? obj.translatedText ?? rawOrig));
    const finalText = opts.autoTranslate ? rawPl || rawOrig : rawOrig || rawPl;
    if (!finalText) continue;

    const spk = Number(obj.speakerIndex ?? obj.speaker ?? 0);
    const speakerIndex = Number.isInteger(spk) && spk >= 0 ? spk : 0;

    parsedSegments.push({
      start: Number(clampedStart.toFixed(2)),
      end: Number(clampedEnd.toFixed(2)),
      text: finalText,
      textAlt: rawOrig && rawOrig !== finalText ? rawOrig : undefined,
      speakerIndex,
    });
  }

  parsedSegments.sort((a, b) => a.start - b.start);
  const resolved = resolveOverlappingDubbingCues(parsedSegments, 0.45, 0.04);

  if (resolved.length === 0) {
    throw new Error('Gemini nie wykryło żadnych wypowiedzi w tym pliku.');
  }

  // Remap speaker indices densely (0, 1, 2, ...) preserving first-appearance order
  const denseMap = new Map<number, number>();
  const speakerCounts = new Map<number, number>();
  for (const r of resolved) {
    if (!denseMap.has(r.speakerIndex)) denseMap.set(r.speakerIndex, denseMap.size);
    const mapped = denseMap.get(r.speakerIndex)!;
    speakerCounts.set(mapped, (speakerCounts.get(mapped) ?? 0) + 1);
  }

  const speakers: DetectedSpeakerProfile[] = [];
  for (const [origIdx, mappedIdx] of denseMap.entries()) {
    const label = speakerLabelByIdx.get(origIdx) || (denseMap.size === 1 ? 'Narrator' : `Postać ${mappedIdx + 1}`);
    speakers.push({
      speakerIndex: mappedIdx,
      label,
      color: SPEAKER_COLORS[mappedIdx % SPEAKER_COLORS.length],
      avatarEmoji: SPEAKER_EMOJIS[mappedIdx % SPEAKER_EMOJIS.length],
      avgPitchHz: 180,
      cueCount: speakerCounts.get(mappedIdx) ?? 0,
      recommendedPreset: 'clean',
    });
  }

  const cues: GeminiPreparedCue[] = resolved.map((seg) => {
    const origSeg = parsedSegments.find(
      (p) => Math.abs(p.start - seg.start) < 0.08 && (p.text === seg.text || p.textAlt === seg.text)
    );
    const dur = Math.max(0.4, seg.end - seg.start);
    let text = seg.text;
    let shortened = false;
    let tooFast = computeCps(text, dur) > 21;

    if (opts.autoTranslate && opts.adaptLength) {
      const adapted = adaptPolishForDubbing(text, dur, 21, origSeg?.textAlt ?? '');
      text = adapted.text;
      shortened = adapted.shortened;
      tooFast = adapted.tooFast;
    }

    return {
      start: seg.start,
      end: seg.end,
      text,
      textAlt: opts.keepOriginalAlt && origSeg?.textAlt ? origSeg.textAlt : undefined,
      speakerIndex: denseMap.get(seg.speakerIndex) ?? 0,
      shortened,
      tooFast,
    };
  });

  return { sourceLang, cues, speakers };
}

function buildGeminiHttpError(status: number, bodyText: string, model: string): Error {
  let apiMessage: string;
  try {
    const json = JSON.parse(bodyText) as { error?: { message?: string } };
    apiMessage = json.error?.message ?? '';
  } catch {
    apiMessage = bodyText.slice(0, 220);
  }
  if (status === 400 && /api key/i.test(apiMessage)) {
    return new Error('Nieprawidłowy klucz Gemini API. Sprawdź klucz z Google AI Studio.');
  }
  if (status === 401 || status === 403) {
    return new Error(`Brak dostępu do Gemini API (HTTP ${status}). Sprawdź klucz i uprawnienia projektu.`);
  }
  if (status === 404) {
    return new Error(`Model „${model}” nie jest dostępny dla tego klucza. Kliknij „Odśwież modele” lub wybierz inny model.`);
  }
  if (status === 429) {
    return new Error('Przekroczono limit zapytań darmowego tieru Gemini (HTTP 429). Odczekaj chwilę lub zmień model.');
  }
  return new Error(`Błąd Gemini API (HTTP ${status}): ${apiMessage || 'nieznany błąd'}`);
}

export async function listAvailableGeminiModels(apiKey: string, signal?: AbortSignal): Promise<GeminiModelOption[]> {
  const key = apiKey.trim();
  if (!key) throw new Error('Wklej klucz Gemini API z Google AI Studio.');

  const res = await fetch(`${GEMINI_API_BASE}/models?pageSize=100`, {
    method: 'GET',
    headers: { 'x-goog-api-key': key },
    signal,
  });
  if (!res.ok) {
    throw buildGeminiHttpError(res.status, await res.text(), 'models');
  }
  const data = (await res.json()) as {
    models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
  };
  const models = (data.models ?? [])
    .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => {
      const id = (m.name ?? '').replace(/^models\//, '');
      return {
        id,
        label: m.displayName || id,
        note: id,
      };
    })
    .filter((m) => /gemini/i.test(m.id) && !/embedding|imagen|veo|tts|live|audio-only/i.test(m.id));

  if (models.length === 0) {
    throw new Error('Nie znaleziono kompatybilnych modeli Gemini dla tego klucza.');
  }

  models.sort((a, b) => {
    const score = (id: string) => {
      if (id === DEFAULT_GEMINI_MODEL) return 0;
      if (/flash-lite/.test(id)) return 1;
      if (/flash/.test(id)) return 2;
      if (/hydrogen|pro/.test(id)) return 3;
      return 4;
    };
    return score(a.id) - score(b.id) || b.id.localeCompare(a.id);
  });

  return models;
}

async function uploadToGeminiFilesApi(
  data: Uint8Array,
  mimeType: string,
  displayName: string,
  apiKey: string,
  signal?: AbortSignal
): Promise<{ uri: string; name: string }> {
  const startRes = await fetch('https://generativelanguage.googleapis.com/upload/v1beta/files', {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(data.byteLength),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: displayName } }),
    signal,
  });

  if (!startRes.ok) {
    throw buildGeminiHttpError(startRes.status, await startRes.text(), 'files-upload');
  }
  const uploadUrl = startRes.headers.get('X-Goog-Upload-URL');
  if (!uploadUrl) {
    throw new Error('Gemini Files API nie zwróciło adresu wysyłki pliku.');
  }

  const putRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(data.byteLength),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: data as unknown as BodyInit,
    signal,
  });

  if (!putRes.ok) {
    throw buildGeminiHttpError(putRes.status, await putRes.text(), 'files-upload');
  }
  const json = (await putRes.json()) as { file?: { uri?: string; name?: string } };
  const uri = json.file?.uri;
  const name = json.file?.name;
  if (!uri || !name) {
    throw new Error('Nie udało się odczytać URI przesłanego pliku audio w Gemini.');
  }
  return { uri, name };
}

async function deleteGeminiFile(fileName: string, apiKey: string): Promise<void> {
  try {
    await fetch(`${GEMINI_API_BASE}/${fileName}`, {
      method: 'DELETE',
      headers: { 'x-goog-api-key': apiKey },
    });
  } catch {
    /* best effort cleanup */
  }
}

export async function extractCompactMonoAudio(
  blob: Blob,
  fileName: string | undefined,
  decodeToBuffer: (b: Blob) => Promise<AudioBuffer>,
  onProgress?: (stage: string, pct: number, detail?: string) => void,
  maxDirectBytes = INLINE_SAFE_MAX_BYTES,
  requireGroqFormat = false
): Promise<{ bytes: Uint8Array; mimeType: string; durationSec?: number; directFile: boolean }> {
  const mime = normalizeMimeType(blob.type, fileName);
  const directRegex = requireGroqFormat
    ? /\.(mp3|mpeg|mpga|wav|ogg|opus|m4a|flac|webm)$/i
    : /\.(mp3|wav|ogg|opus|m4a|aac|flac)$/i;
  const groqAllowedMime = /^audio\/(mpeg|mp3|wav|x-wav|wave|ogg|opus|mp4|m4a|x-m4a|flac|x-flac|webm)$/i.test(mime);
  const isAudioFile =
    (blob.type.startsWith('audio/') || directRegex.test(fileName ?? '')) &&
    (!requireGroqFormat || (groqAllowedMime && !/\.aac$/i.test(fileName ?? '')));

  // Zero-CPU fast path: send compact audio files straight to cloud without decoding on the laptop
  if (isAudioFile && blob.size > 0 && blob.size <= maxDirectBytes) {
    onProgress?.('Przygotowanie pliku audio do wysyłki (bez obciążania CPU)…', 20, `${(blob.size / (1024 * 1024)).toFixed(1)} MB`);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { bytes, mimeType: mime, directFile: true };
  }

  onProgress?.('Wycinanie lekkiej ścieżki audio (mono WAV)…', 15, fileName ?? '');
  const decoded = await decodeToBuffer(blob);
  const durationSec = decoded.duration;
  // Choose 16 kHz for short clips or 8 kHz so PCM16 mono WAV stays within maxDirectBytes (12 MB for team pool)
  const wav16kEstimate = durationSec * 16000 * 2 + 44;
  const targetRate = wav16kEstimate > maxDirectBytes ? 8000 : 16000;

  let mono: Float32Array;
  if (typeof OfflineAudioContext !== 'undefined') {
    const outLen = Math.max(1, Math.ceil(durationSec * targetRate));
    const offline = new OfflineAudioContext(1, outLen, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    mono = rendered.getChannelData(0);
  } else {
    const ch0 = decoded.getChannelData(0);
    const ratio = decoded.sampleRate / targetRate;
    const outLen = Math.max(1, Math.floor(ch0.length / ratio));
    mono = new Float32Array(outLen);
    for (let i = 0; i < outLen; i += 1) mono[i] = ch0[Math.min(ch0.length - 1, Math.floor(i * ratio))];
  }

  const wavBytes = encodePcm16MonoWav(mono, targetRate);
  onProgress?.(
    'Gotowe lekkie audio do analizy w chmurze…',
    30,
    `${durationSec.toFixed(1)}s · ${(wavBytes.byteLength / (1024 * 1024)).toFixed(1)} MB WAV mono ${targetRate / 1000} kHz`
  );
  return { bytes: wavBytes, mimeType: 'audio/wav', durationSec, directFile: false };
}

function buildTranscribePrompt(opts: {
  sourceLang: string;
  speakerMode: 'auto' | 1 | 2 | 3 | 4;
  autoTranslate: boolean;
  adaptLength: boolean;
  glossaryPrompt?: string;
}): string {
  const langHint =
    opts.sourceLang && opts.sourceLang !== 'auto'
      ? `The spoken language is likely "${opts.sourceLang}".`
      : 'Detect the primary spoken language automatically and report its ISO 639-1 2-letter code in "sourceLang".';
  const spkHint =
    opts.speakerMode === 'auto'
      ? 'Identify distinct speakers consistently starting from speakerIndex 0 (e.g. "Postać 1", "Postać 2", or a clear role name like "Narrator").'
      : `There are at most ${opts.speakerMode} speaker(s). Assign speakerIndex values from 0 to ${opts.speakerMode - 1}.`;
  const glossaryBlock = opts.glossaryPrompt?.trim()
    ? `Follow this series glossary strictly for names and recurring terms:\n${opts.glossaryPrompt.trim().slice(0, 2200)}`
    : '';
  const transHint = opts.autoTranslate
    ? opts.adaptLength
      ? 'Translate and adapt every cue into natural spoken Polish dubbing dialogue ("text") that fits comfortably inside the time window (aim for <= 20 characters per second). Preserve the exact original utterance in "textAlt".'
      : 'Translate every cue faithfully into natural Polish ("text"). Preserve the exact original utterance in "textAlt".'
    : 'Keep the exact original transcript in "text" and set "textAlt" equal to "text".';

  return [
    'You are a professional Polish dubbing script supervisor and audio transcriber.',
    'Listen carefully to ALL spoken dialogue in the audio. Ignore pure background music, silence, sound effects, and never hallucinate outro credits.',
    langHint,
    spkHint,
    transHint,
    glossaryBlock,
    'Split long monologues into natural short dubbing cues (roughly 1–6 seconds each).',
    'Provide accurate timestamps in seconds (numbers, e.g. 1.25 and 3.80) relative to the start of the audio.',
    'Return ONLY valid JSON matching this exact shape:',
    '{"sourceLang":"en","speakers":[{"index":0,"label":"Postać 1"}],"cues":[{"startSec":0.5,"endSec":2.8,"speakerIndex":0,"text":"Polski tekst","textAlt":"Original text"}]}',
  ]
    .filter(Boolean)
    .join('\n');
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchGeminiGenerateWithFallback(params: {
  apiKey: string;
  requestedModel: string;
  body: Record<string, unknown>;
  signal?: AbortSignal;
  onProgress?: (stage: string, pct: number, detail?: string) => void;
  basePct?: number;
}): Promise<{ json: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }; modelUsed: string }> {
  const models = buildGeminiFallbackModels(params.requestedModel, 5);
  const tried: string[] = [];
  let lastStatus = 0;
  let lastBody = '';
  let lastModel = models[0];

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    tried.push(model);
    lastModel = model;
    const maxAttempts = 2; // 1 quick retry on transient 503 spike

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (i > 0 && attempt === 1) {
        params.onProgress?.(
          `Poprzedni model przeciążony — próbuję ${model}…`,
          Math.min(82, (params.basePct ?? 60) + i * 3),
          `Auto-fallback ${i + 1}/${models.length}`
        );
      }
      const res = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: JSON.stringify(params.body),
        signal: params.signal,
      });

      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        return { json, modelUsed: model };
      }

      lastStatus = res.status;
      lastBody = await res.text().catch(() => '');

      // Do NOT retry or cycle models for auth / quota / malformed request errors
      if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 400) {
        throw buildGeminiHttpError(res.status, lastBody, model);
      }

      if (isGeminiOverloadedStatus(res.status) && attempt < maxAttempts) {
        const delayMs = 850 + Math.floor(Math.random() * 550);
        params.onProgress?.(
          `Gemini ${model} przeciążony (${res.status}) — ponawiam za ${(delayMs / 1000).toFixed(1)}s…`,
          params.basePct ?? 60,
          'Chwilowy szczyt obciążenia Google'
        );
        await sleepAbortable(delayMs, params.signal);
        continue;
      }

      // 404 (unavailable/deprecated model) or persistent 503 → try next model
      break;
    }
  }

  if (isGeminiOverloadedStatus(lastStatus)) {
    throw new Error(
      `Serwery Google Gemini są chwilowo przeciążone (HTTP ${lastStatus} na wszystkich sprawdzonych modelach: ${tried.join(', ')}). Odczekaj chwilę albo przełącz dostawcę na Groq (Whisper v3 Turbo), który działa na osobnych serwerach.`
    );
  }
  throw buildGeminiHttpError(lastStatus || 503, lastBody, lastModel);
}

export async function runGeminiAutoDub(params: {
  apiKey: string;
  model: string;
  audioBytes: Uint8Array;
  mimeType: string;
  fileName?: string;
  durationSec?: number;
  sourceLang: string;
  speakerMode: 'auto' | 1 | 2 | 3 | 4;
  autoTranslate: boolean;
  adaptLength: boolean;
  keepOriginalAlt: boolean;
  glossaryPrompt?: string;
  signal?: AbortSignal;
  onProgress?: (stage: string, pct: number, detail?: string) => void;
}): Promise<GeminiAutoDubResult> {
  const key = params.apiKey.trim();
  if (!key) throw new Error('Wklej własny klucz API Google Gemini (z Google AI Studio).');
  const model = params.model.trim() || DEFAULT_GEMINI_MODEL;

  let mediaPart: Record<string, unknown>;
  let uploadedName: string | null = null;

  try {
    if (params.audioBytes.byteLength > INLINE_SAFE_MAX_BYTES) {
      params.onProgress?.(
        'Wysyłanie większego pliku audio do Gemini Files API…',
        42,
        `${(params.audioBytes.byteLength / (1024 * 1024)).toFixed(1)} MB`
      );
      const uploaded = await uploadToGeminiFilesApi(
        params.audioBytes,
        params.mimeType,
        params.fileName || 'haraka-audio.wav',
        key,
        params.signal
      );
      uploadedName = uploaded.name;
      mediaPart = { fileData: { mimeType: params.mimeType, fileUri: uploaded.uri } };
    } else {
      params.onProgress?.('Kodowanie i wysyłanie audio do Gemini…', 42, model);
      mediaPart = {
        inlineData: {
          mimeType: params.mimeType,
          data: bytesToBase64(params.audioBytes),
        },
      };
    }

    params.onProgress?.('Gemini rozpoznaje mowę, mówców i tworzy kwestie…', 65, model);
    const prompt = buildTranscribePrompt({
      sourceLang: params.sourceLang,
      speakerMode: params.speakerMode,
      autoTranslate: params.autoTranslate,
      adaptLength: params.adaptLength,
      glossaryPrompt: params.glossaryPrompt,
    });

    const { json, modelUsed } = await fetchGeminiGenerateWithFallback({
      apiKey: key,
      requestedModel: model,
      body: {
        contents: [{ parts: [{ text: prompt }, mediaPart] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      },
      signal: params.signal,
      onProgress: params.onProgress,
      basePct: 65,
    });

    params.onProgress?.('Przetwarzanie gotowych kwestii PL…', 88, modelUsed);
    const textOut = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!textOut.trim()) {
      throw new Error('Gemini zwróciło pustą odpowiedź (być może zadziałał filtr bezpieczeństwa lub brak mowy).');
    }

    const parsed = extractJsonObject(textOut);
    const normalized = normalizeGeminiAutoDubPayload(parsed, {
      autoTranslate: params.autoTranslate,
      adaptLength: params.adaptLength,
      keepOriginalAlt: params.keepOriginalAlt,
      fallbackSourceLang: params.sourceLang !== 'auto' ? params.sourceLang : undefined,
      maxDurationSec: params.durationSec,
    });

    const usedLabel = modelUsed !== model ? `${modelUsed} (auto-fallback z ${model})` : modelUsed;
    return { ...normalized, modelUsed: usedLabel };
  } finally {
    if (uploadedName) {
      void deleteGeminiFile(uploadedName, key);
    }
  }
}

export async function runGeminiTranslateCues(params: {
  apiKey: string;
  model: string;
  cues: Array<{ start: number; end: number; text: string }>;
  sourceLang: string;
  adaptLength: boolean;
  glossaryPrompt?: string;
  signal?: AbortSignal;
}): Promise<string[]> {
  const key = params.apiKey.trim();
  if (!key) throw new Error('Wklej własny klucz API Google Gemini.');
  const model = params.model.trim() || DEFAULT_GEMINI_MODEL;

  const numbered = params.cues.map((c, idx) => ({
    id: idx,
    durSec: Number(Math.max(0.4, c.end - c.start).toFixed(2)),
    text: c.text,
  }));
  const glossaryBlock = params.glossaryPrompt?.trim()
    ? `Follow this series glossary strictly for names and recurring terms:\n${params.glossaryPrompt.trim().slice(0, 2200)}`
    : '';

  const prompt = [
    `Translate these dialogue subtitles from "${params.sourceLang || 'auto'}" into natural spoken Polish suitable for dubbing.`,
    params.adaptLength
      ? 'Keep each line concise so it fits naturally within its "durSec" duration (target <= 20 characters per second).'
      : 'Keep translations natural and faithful.',
    glossaryBlock,
    'Preserve the exact count and order of items.',
    'Return ONLY valid JSON: {"translations":["pierwsza kwestia","druga kwestia",...]}',
    JSON.stringify(numbered),
  ]
    .filter(Boolean)
    .join('\n');

  const { json } = await fetchGeminiGenerateWithFallback({
    apiKey: key,
    requestedModel: model,
    body: {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.25,
        responseMimeType: 'application/json',
      },
    },
    signal: params.signal,
  });
  const textOut = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  const parsed = extractJsonObject(textOut);
  const arr = Array.isArray(parsed.translations) ? parsed.translations.map((x) => cleanSubtitleArtifacts(String(x ?? ''))) : [];
  if (arr.length !== params.cues.length) {
    throw new Error(`Gemini zwróciło ${arr.length} tłumaczeń zamiast ${params.cues.length}. Spróbuj ponownie.`);
  }
  return arr;
}
