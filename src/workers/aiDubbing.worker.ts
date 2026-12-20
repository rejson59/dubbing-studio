/// <reference lib="webworker" />

/**
 * Web Worker do 100% lokalnej w przeglądarce:
 * - transkrypcji mowy na napisy (Whisper: tiny / base / small)
 * - tłumaczenia napisów na język polski (NLLB-200 / M2M-100)
 *
 * Uwagi wydajnościowe:
 * - Domyślnie ładuje wagi `q8` (`_quantized.onnx`) przez `wasm`, bo w repozytoriach Xenova
 *   `whisper-base` q8 waży ~77 MB (vs ~142 MB dla q4) i unika długiej kompilacji shaderów WebGPU
 *   oraz zawieszeń na części przeglądarek (np. Opera / starsze sterowniki GPU).
 * - Gdy użytkownik włączy `useWebGpu`, worker sprawdza `navigator.gpu.requestAdapter()` i używa
 *   `q4f16` z bezpiecznym fallbackiem do `wasm q8`.
 * - Transkrypcja przetwarza audio okno po oknie (np. aktywne okna mowy <= 24 s),
 *   raportując żywy postęp, ETA i pomijając długą ciszę.
 */

export type WhisperModelChoice = 'Xenova/whisper-tiny' | 'Xenova/whisper-base' | 'Xenova/whisper-small';

export interface SpeechWindow {
  start: number;
  end: number;
}

export interface WorkerRequestTranscribe {
  type: 'transcribe';
  requestId: string;
  audio: Float32Array;
  model: WhisperModelChoice;
  language?: string;
  windows?: SpeechWindow[];
  useWebGpu?: boolean;
}

export interface WorkerRequestTranslate {
  type: 'translate';
  requestId: string;
  texts: string[];
  modelId: string;
  family: 'nllb' | 'm2m100';
  srcLang: string;
  tgtLang: string;
}

export interface WorkerRequestCancel {
  type: 'cancel';
  requestId: string;
}

export type WorkerRequest = WorkerRequestTranscribe | WorkerRequestTranslate | WorkerRequestCancel;

export interface RawWhisperChunk {
  start: number;
  end: number;
  text: string;
}

export type WorkerResponse =
  | { type: 'progress'; requestId: string; stage: string; pct: number; detail?: string }
  | { type: 'transcribe_done'; requestId: string; text: string; chunks: RawWhisperChunk[]; backend?: string }
  | { type: 'translate_done'; requestId: string; translations: string[] }
  | { type: 'error'; requestId: string; message: string };

interface TransformersProgressEvent {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

interface TransformersModule {
  env: {
    allowLocalModels: boolean;
    useBrowserCache: boolean;
  };
  pipeline: (
    task: string,
    model: string,
    opts?: Record<string, unknown>
  ) => Promise<(...args: unknown[]) => Promise<unknown>>;
}

interface PipelineEntry {
  fn: (...args: unknown[]) => Promise<unknown>;
  backend: string;
}

const TRANSFORMERS_CDNS = [
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1',
  'https://unpkg.com/@huggingface/transformers@3.8.1/dist/transformers.min.js',
];

let cachedLib: TransformersModule | null = null;
const pipelineCache = new Map<string, PipelineEntry>();
const translationCache = new Map<string, string>();
const cancelledIds = new Set<string>();

function post(msg: WorkerResponse) {
  self.postMessage(msg);
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

async function hasWorkingWebGpu(): Promise<boolean> {
  try {
    const gpu = (typeof navigator !== 'undefined' ? (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu : undefined);
    if (!gpu || typeof gpu.requestAdapter !== 'function') return false;
    const adapter = await gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function loadTransformers(): Promise<TransformersModule> {
  if (cachedLib) return cachedLib;
  let lastErr: unknown;
  for (const url of TRANSFORMERS_CDNS) {
    try {
      const mod = (await import(/* @vite-ignore */ url)) as TransformersModule;
      if (typeof mod?.pipeline === 'function' && mod?.env) {
        mod.env.allowLocalModels = false;
        mod.env.useBrowserCache = true;
        cachedLib = mod;
        return mod;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Nie udało się załadować silnika AI (@huggingface/transformers) w przeglądarce: ${
      lastErr instanceof Error ? lastErr.message : String(lastErr)
    }`
  );
}

async function getPipeline(
  task: string,
  modelId: string,
  requestId: string,
  stageLabel: string,
  preferWebGpu = false
): Promise<PipelineEntry> {
  const wantGpu = preferWebGpu && (await hasWorkingWebGpu());
  const key = `${task}:${modelId}:${wantGpu ? 'webgpu' : 'wasm'}`;
  const existing = pipelineCache.get(key);
  if (existing) return existing;

  // Jeśli wcześniej załadowano już wersję WASM, reużyj ją gdy użytkownik nie wymaga GPU
  const wasmKey = `${task}:${modelId}:wasm`;
  if (!wantGpu && pipelineCache.has(wasmKey)) return pipelineCache.get(wasmKey)!;

  const lib = await loadTransformers();

  const makeProgressCb = (backendLabel: string) => (ev: TransformersProgressEvent) => {
    if (ev.status === 'progress' && typeof ev.progress === 'number') {
      post({
        type: 'progress',
        requestId,
        stage: `${stageLabel} (${backendLabel})`,
        pct: Math.round(Math.min(99, Math.max(0, ev.progress))),
        detail: ev.file ? `Pobieranie: ${ev.file}` : 'Pobieranie modelu AI…',
      });
    } else if (ev.status === 'ready') {
      post({
        type: 'progress',
        requestId,
        stage: stageLabel,
        pct: 100,
        detail: `Model gotowy (${backendLabel})`,
      });
    }
  };

  let entry: PipelineEntry;
  if (wantGpu) {
    try {
      const fn = await lib.pipeline(task, modelId, {
        device: 'webgpu',
        dtype: 'q4f16',
        progress_callback: makeProgressCb('WebGPU'),
      });
      entry = { fn, backend: 'WebGPU q4f16' };
      pipelineCache.set(key, entry);
      return entry;
    } catch {
      // Natychmiastowy fallback do lekkiego WASM q8
      if (pipelineCache.has(wasmKey)) return pipelineCache.get(wasmKey)!;
    }
  }

  const fn = await lib.pipeline(task, modelId, {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: makeProgressCb('WASM q8'),
  });
  entry = { fn, backend: 'WASM q8' };
  pipelineCache.set(wasmKey, entry);
  return entry;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (!req) return;

  if (req.type === 'cancel') {
    cancelledIds.add(req.requestId);
    return;
  }

  try {
    if (req.type === 'transcribe') {
      const sr = 16000;
      const totalSec = req.audio.length / sr;
      const wantGpu = Boolean(req.useWebGpu);

      post({
        type: 'progress',
        requestId: req.requestId,
        stage: 'Ładowanie modelu Whisper…',
        pct: 2,
        detail: `${req.model} · ${wantGpu ? 'próba WebGPU…' : 'WASM q8 (stabilny)'}`,
      });

      const asrEntry = await getPipeline(
        'automatic-speech-recognition',
        req.model,
        req.requestId,
        'Pobieranie modelu Whisper…',
        wantGpu
      );
      if (cancelledIds.has(req.requestId)) {
        cancelledIds.delete(req.requestId);
        return;
      }

      // Przygotuj listę okien (<= 24 s każde) — jeśli caller przekazał okna VAD, pomijamy ciszę
      const windows: SpeechWindow[] =
        req.windows && req.windows.length > 0
          ? req.windows
          : (() => {
              const list: SpeechWindow[] = [];
              const maxWin = 24;
              const stride = 22.5;
              for (let t = 0; t < totalSec; t += stride) {
                const end = Math.min(totalSec, t + maxWin);
                list.push({ start: Number(t.toFixed(2)), end: Number(end.toFixed(2)) });
                if (end >= totalSec) break;
              }
              return list.length > 0 ? list : [{ start: 0, end: Math.max(0.5, totalSec) }];
            })();

      const allChunks: RawWhisperChunk[] = [];
      const textParts: string[] = [];
      const totalWindows = windows.length;
      const sumWindowSec = windows.reduce((s, w) => s + Math.max(0, w.end - w.start), 0);
      const startedAt = Date.now();

      for (let wIdx = 0; wIdx < totalWindows; wIdx += 1) {
        if (cancelledIds.has(req.requestId)) {
          cancelledIds.delete(req.requestId);
          return;
        }

        const win = windows[wIdx];
        const s0 = Math.max(0, Math.floor(win.start * sr));
        const s1 = Math.min(req.audio.length, Math.ceil(win.end * sr));
        if (s1 <= s0 + 400) continue;

        const slice = req.audio.subarray(s0, s1);
        const winDur = Math.max(0.4, (s1 - s0) / sr);
        const pctStart = 15 + Math.round((wIdx / totalWindows) * 78);

        const elapsedSec = (Date.now() - startedAt) / 1000;
        const doneSec = windows.slice(0, wIdx).reduce((s, w) => s + Math.max(0, w.end - w.start), 0);
        const etaSec = doneSec > 1 ? Math.round(((sumWindowSec - doneSec) / doneSec) * elapsedSec) : null;

        post({
          type: 'progress',
          requestId: req.requestId,
          stage: `Rozpoznawanie mowy… (${wIdx + 1}/${totalWindows})`,
          pct: pctStart,
          detail: [
            `Fragment ${fmtSec(win.start)}–${fmtSec(win.end)}`,
            asrEntry.backend,
            allChunks.length > 0 ? `wykryto: ${allChunks.length}` : '',
            etaSec !== null && etaSec > 0 ? `zostało ~${etaSec}s` : '',
          ]
            .filter(Boolean)
            .join(' · '),
        });

        const options: Record<string, unknown> = {
          return_timestamps: true,
          chunk_length_s: Math.min(30, Math.max(5, Math.ceil(winDur) + 1)),
          task: 'transcribe',
        };
        if (req.language && req.language !== 'auto') {
          options.language = req.language;
        }

        const rawResult = (await asrEntry.fn(slice, options)) as {
          text?: string;
          chunks?: Array<{ timestamp?: [number | null, number | null]; text?: string }>;
        };

        if (cancelledIds.has(req.requestId)) {
          cancelledIds.delete(req.requestId);
          return;
        }

        const winText = (rawResult.text ?? '').trim();
        if (winText) textParts.push(winText);

        const rawChunks = rawResult.chunks ?? [];
        if (rawChunks.length > 0) {
          for (let i = 0; i < rawChunks.length; i += 1) {
            const ch = rawChunks[i];
            const localT0 = typeof ch.timestamp?.[0] === 'number' && Number.isFinite(ch.timestamp[0]) ? ch.timestamp[0] : 0;
            const nextLocal =
              i + 1 < rawChunks.length && typeof rawChunks[i + 1].timestamp?.[0] === 'number'
                ? (rawChunks[i + 1].timestamp![0] as number)
                : winDur;
            const localT1 =
              typeof ch.timestamp?.[1] === 'number' && Number.isFinite(ch.timestamp[1])
                ? ch.timestamp[1]
                : Math.min(winDur, Math.max(localT0 + 0.8, nextLocal));

            const text = (ch.text ?? '').trim();
            if (!text) continue;
            const absStart = Math.max(0, win.start + localT0);
            const absEnd = Math.min(totalSec, Math.max(absStart + 0.4, win.start + localT1));
            allChunks.push({
              start: Number(absStart.toFixed(2)),
              end: Number(absEnd.toFixed(2)),
              text,
            });
          }
        } else if (winText) {
          allChunks.push({
            start: Number(win.start.toFixed(2)),
            end: Number(Math.min(totalSec, win.start + Math.max(0.8, winDur)).toFixed(2)),
            text: winText,
          });
        }

        const pctEnd = 15 + Math.round(((wIdx + 1) / totalWindows) * 78);
        post({
          type: 'progress',
          requestId: req.requestId,
          stage: `Rozpoznawanie mowy… (${wIdx + 1}/${totalWindows})`,
          pct: pctEnd,
          detail: `Ukończono ${fmtSec(win.end)} · ${asrEntry.backend} · wykryto: ${allChunks.length} kwestii`,
        });
      }

      post({
        type: 'transcribe_done',
        requestId: req.requestId,
        text: textParts.join(' ').trim(),
        chunks: allChunks,
        backend: asrEntry.backend,
      });
      return;
    }

    if (req.type === 'translate') {
      post({
        type: 'progress',
        requestId: req.requestId,
        stage: 'Ładowanie modelu tłumaczenia…',
        pct: 2,
        detail: `${req.modelId} · WASM q8`,
      });

      const translatorEntry = await getPipeline(
        'translation',
        req.modelId,
        req.requestId,
        'Pobieranie modelu tłumaczenia…',
        false
      );
      if (cancelledIds.has(req.requestId)) {
        cancelledIds.delete(req.requestId);
        return;
      }

      const translations: string[] = [];
      const total = Math.max(1, req.texts.length);
      let cacheHits = 0;

      for (let i = 0; i < req.texts.length; i += 1) {
        if (cancelledIds.has(req.requestId)) {
          cancelledIds.delete(req.requestId);
          return;
        }
        const sourceText = req.texts[i].trim();
        if (!sourceText) {
          translations.push('');
          continue;
        }

        const cacheKey = `${req.modelId}|${req.srcLang}|${req.tgtLang}|${sourceText.toLowerCase()}`;
        const cached = translationCache.get(cacheKey);
        if (cached) {
          translations.push(cached);
          cacheHits += 1;
        } else {
          const opts: Record<string, unknown> = {
            max_new_tokens: 180,
            src_lang: req.srcLang,
            tgt_lang: req.tgtLang,
            repetition_penalty: 1.1,
          };

          const res = (await translatorEntry.fn(sourceText, opts)) as Array<{ translation_text?: string }>;
          const outText = (res?.[0]?.translation_text ?? sourceText).trim();
          if (outText) translationCache.set(cacheKey, outText);
          translations.push(outText);
        }

        post({
          type: 'progress',
          requestId: req.requestId,
          stage: 'Tłumaczenie na polski…',
          pct: Math.round(((i + 1) / total) * 100),
          detail: cacheHits > 0 ? `${i + 1} / ${req.texts.length} (${cacheHits} z cache)` : `${i + 1} / ${req.texts.length}`,
        });
      }

      post({
        type: 'translate_done',
        requestId: req.requestId,
        translations,
      });
    }
  } catch (err) {
    post({
      type: 'error',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : 'Nieznany błąd silnika AI.',
    });
  }
};
