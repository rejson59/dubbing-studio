/// <reference lib="webworker" />

/**
 * Web Worker do 100% lokalnej w przeglądarce:
 * - transkrypcji mowy na napisy (Whisper: tiny / base / small)
 * - tłumaczenia napisów na język polski (NLLB-200 / M2M-100)
 *
 * Ładuje `@huggingface/transformers@3.8.1` leniwie przez ESM import z CDN,
 * dzięki czemu nie powiększa startowego bundla aplikacji ani nie instaluje
 * ciężkich binariów `onnxruntime-node` w CI / GitHub Pages.
 */

export type WhisperModelChoice = 'Xenova/whisper-tiny' | 'Xenova/whisper-base' | 'Xenova/whisper-small';

export interface WorkerRequestTranscribe {
  type: 'transcribe';
  requestId: string;
  audio: Float32Array;
  model: WhisperModelChoice;
  language?: string; // e.g. 'english' | 'german' | undefined for auto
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
  | { type: 'transcribe_done'; requestId: string; text: string; chunks: RawWhisperChunk[] }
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

const TRANSFORMERS_CDNS = [
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1',
  'https://unpkg.com/@huggingface/transformers@3.8.1/dist/transformers.min.js',
];

let cachedLib: TransformersModule | null = null;
const pipelineCache = new Map<string, (...args: unknown[]) => Promise<unknown>>();
const translationCache = new Map<string, string>();
const cancelledIds = new Set<string>();

function post(msg: WorkerResponse) {
  self.postMessage(msg);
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
  preferWebGpu = true
) {
  const key = `${task}:${modelId}`;
  const existing = pipelineCache.get(key);
  if (existing) return existing;

  const lib = await loadTransformers();
  const hasWebGpu = preferWebGpu && typeof navigator !== 'undefined' && 'gpu' in navigator;

  const makeProgressCb = () => (ev: TransformersProgressEvent) => {
    if (ev.status === 'progress' && typeof ev.progress === 'number') {
      post({
        type: 'progress',
        requestId,
        stage: stageLabel,
        pct: Math.round(Math.min(99, Math.max(0, ev.progress))),
        detail: ev.file ? `Pobieranie: ${ev.file}` : 'Pobieranie modelu AI…',
      });
    } else if (ev.status === 'ready') {
      post({
        type: 'progress',
        requestId,
        stage: stageLabel,
        pct: 100,
        detail: 'Model gotowy',
      });
    }
  };

  let pipe: (...args: unknown[]) => Promise<unknown>;
  if (hasWebGpu) {
    try {
      pipe = await lib.pipeline(task, modelId, {
        device: 'webgpu',
        dtype: 'q4',
        progress_callback: makeProgressCb(),
      });
    } catch {
      // Fallback do WASM q8, jeśli WebGPU nie obsługuje danego modelu/dtype
      pipe = await lib.pipeline(task, modelId, {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: makeProgressCb(),
      });
    }
  } else {
    pipe = await lib.pipeline(task, modelId, {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: makeProgressCb(),
    });
  }

  pipelineCache.set(key, pipe);
  return pipe;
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
      post({
        type: 'progress',
        requestId: req.requestId,
        stage: 'Ładowanie modelu Whisper…',
        pct: 2,
        detail: req.model,
      });

      const asr = await getPipeline(
        'automatic-speech-recognition',
        req.model,
        req.requestId,
        'Pobieranie modelu Whisper…',
        true
      );
      if (cancelledIds.has(req.requestId)) {
        cancelledIds.delete(req.requestId);
        return;
      }

      post({
        type: 'progress',
        requestId: req.requestId,
        stage: 'Rozpoznawanie mowy…',
        pct: 15,
        detail: 'Analiza ścieżki audio (16 kHz mono)…',
      });

      const options: Record<string, unknown> = {
        return_timestamps: true,
        chunk_length_s: 30,
        stride_length_s: 5,
        task: 'transcribe',
      };
      if (req.language && req.language !== 'auto') {
        options.language = req.language;
      }

      const rawResult = (await asr(req.audio, options)) as {
        text?: string;
        chunks?: Array<{ timestamp?: [number | null, number | null]; text?: string }>;
      };

      if (cancelledIds.has(req.requestId)) {
        cancelledIds.delete(req.requestId);
        return;
      }

      const totalSec = req.audio.length / 16000;
      const chunks: RawWhisperChunk[] = (rawResult.chunks ?? [])
        .map((ch, idx, arr) => {
          const t0 = typeof ch.timestamp?.[0] === 'number' && Number.isFinite(ch.timestamp[0]) ? ch.timestamp[0] : 0;
          const nextStart =
            idx + 1 < arr.length && typeof arr[idx + 1].timestamp?.[0] === 'number'
              ? (arr[idx + 1].timestamp![0] as number)
              : totalSec;
          const t1 =
            typeof ch.timestamp?.[1] === 'number' && Number.isFinite(ch.timestamp[1])
              ? ch.timestamp[1]
              : Math.min(totalSec, Math.max(t0 + 0.8, nextStart));
          return {
            start: Number(Math.max(0, t0).toFixed(2)),
            end: Number(Math.max(t0 + 0.4, Math.min(totalSec, t1)).toFixed(2)),
            text: (ch.text ?? '').trim(),
          };
        })
        .filter((c) => c.text.length > 0);

      // Fallback, gdyby model zwrócił sam tekst bez chunków
      if (chunks.length === 0 && rawResult.text?.trim()) {
        chunks.push({
          start: 0,
          end: Number(Math.max(1.5, totalSec).toFixed(2)),
          text: rawResult.text.trim(),
        });
      }

      post({
        type: 'transcribe_done',
        requestId: req.requestId,
        text: (rawResult.text ?? '').trim(),
        chunks,
      });
      return;
    }

    if (req.type === 'translate') {
      post({
        type: 'progress',
        requestId: req.requestId,
        stage: 'Ładowanie modelu tłumaczenia…',
        pct: 2,
        detail: req.modelId,
      });

      const translator = await getPipeline(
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

        // Deduplikacja i cache tłumaczeń: powtarzające się kwestie (np. "Stop!", "No!") tłumaczymy raz i spójnie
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

          const res = (await translator(sourceText, opts)) as Array<{ translation_text?: string }>;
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
