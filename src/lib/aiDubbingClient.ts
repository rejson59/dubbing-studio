import type {
  RawWhisperChunk,
  SpeechWindow,
  WhisperModelChoice,
  WorkerRequest,
  WorkerResponse,
} from '../workers/aiDubbing.worker';

export type { RawWhisperChunk, SpeechWindow, WhisperModelChoice };

export interface AiProgressInfo {
  stage: string;
  pct: number;
  detail?: string;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

class AiDubbingClient {
  private worker: Worker | null = null;
  private counter = 0;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/aiDubbing.worker.ts', import.meta.url), {
        type: 'module',
      });
    }
    return this.worker;
  }

  private run<T>(
    payload: DistributiveOmit<WorkerRequest, 'requestId'>,
    onProgress?: (info: AiProgressInfo) => void,
    doneType?: 'transcribe_done' | 'translate_done'
  ): { promise: Promise<T>; cancel: () => void } {
    const worker = this.ensureWorker();
    this.counter += 1;
    const requestId = `ai-${this.counter}-${Date.now()}`;

    let settled = false;
    let cancelFn = () => {};

    const promise = new Promise<T>((resolve, reject) => {
      const cleanup = () => {
        worker.removeEventListener('message', onMsg);
        worker.removeEventListener('error', onErr);
      };

      const onMsg = (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        if (!msg || msg.requestId !== requestId) return;
        if (msg.type === 'progress') {
          onProgress?.({ stage: msg.stage, pct: msg.pct, detail: msg.detail });
          return;
        }
        if (msg.type === 'error') {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error(msg.message));
          return;
        }
        if (msg.type === doneType) {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(msg as unknown as T);
        }
      };

      const onErr = (ev: ErrorEvent) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(ev.message || 'Błąd Web Workera AI.'));
      };

      cancelFn = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          worker.postMessage({ type: 'cancel', requestId });
          worker.terminate();
        } catch {
          /* ignore */
        }
        this.worker = null;
        reject(new DOMException('Anulowano przez użytkownika.', 'AbortError'));
      };

      worker.addEventListener('message', onMsg);
      worker.addEventListener('error', onErr);
      worker.postMessage({ ...payload, requestId } as WorkerRequest);
    });

    return { promise, cancel: cancelFn };
  }

  transcribe(
    audio16k: Float32Array,
    model: WhisperModelChoice,
    language: string | undefined,
    onProgress?: (info: AiProgressInfo) => void,
    opts?: { windows?: SpeechWindow[]; useWebGpu?: boolean }
  ): { promise: Promise<{ text: string; chunks: RawWhisperChunk[]; backend?: string }>; cancel: () => void } {
    return this.run<{ text: string; chunks: RawWhisperChunk[]; backend?: string }>(
      {
        type: 'transcribe',
        audio: audio16k,
        model,
        language,
        windows: opts?.windows,
        useWebGpu: opts?.useWebGpu,
      },
      onProgress,
      'transcribe_done'
    );
  }

  translate(
    texts: string[],
    spec: { id: string; family: 'nllb' | 'm2m100'; srcLang: string; tgtLang: string },
    onProgress?: (info: AiProgressInfo) => void
  ): { promise: Promise<{ translations: string[] }>; cancel: () => void } {
    return this.run<{ translations: string[] }>(
      {
        type: 'translate',
        texts,
        modelId: spec.id,
        family: spec.family,
        srcLang: spec.srcLang,
        tgtLang: spec.tgtLang,
      },
      onProgress,
      'translate_done'
    );
  }
}

export const aiDubbingClient = new AiDubbingClient();
