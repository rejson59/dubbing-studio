import { useCallback, useEffect, useRef, useState } from 'react';
import { audioBufferToWavBlob, createPcmAudioBuffer } from '../lib/audioEngine';
import { loadMediaBlob, saveMediaBlob } from '../lib/audioStore';
import { backgroundIdOf } from '../lib/backgroundTrack';
import { REMOVER_RATE, type Stereo } from '../lib/voiceRemover';
import type { RemoverJob, RemoverReply } from '../lib/voiceRemoverWorker';

type Notify = (text: string, tone?: 'ok' | 'warn' | 'info') => void;

/** `off`: this device will not do it by itself, e.g. a phone or a long film. */
export type BackgroundState = { status: 'none' | 'off' | 'ready' | 'failed' } | { status: 'working'; progress: number };

interface Options {
  audioId: string | undefined;
  durationSec: number;
  label: string;
  /** Changes when a file arrives from the room. */
  mediaRevision: number;
  /** Downloads the file if the room has it. */
  getFromRoom: (id: string) => Promise<'absent' | 'got' | 'failed'>;
  onReady: (id: string, blob: Blob, label: string, durationSec: number) => void;
  notify: Notify;
}

/** A longer film is done only when asked: a minute of film takes about two minutes. */
const MAX_AUTO_SEC = 4 * 60;
/** Longer sound does not fit in the memory of a browser tab. */
export const MAX_SEC = 40 * 60;
const START_DELAY_MS = 4000;

const isPhone = () => matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 4) < 4;

async function makeBackground(film: Blob, signal: AbortSignal, onProgress: (share: number) => void): Promise<Blob> {
  const ctx = new OfflineAudioContext(2, 1, REMOVER_RATE);
  const decoded = await ctx.decodeAudioData(await film.arrayBuffer());
  signal.throwIfAborted();
  const sound: Stereo = [decoded.getChannelData(0).slice(), decoded.getChannelData(decoded.numberOfChannels > 1 ? 1 : 0).slice()];
  const worker = new Worker(new URL('../lib/voiceRemoverWorker.ts', import.meta.url), { type: 'module' });
  try {
    const background = await new Promise<Stereo>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      worker.onerror = (e) => reject(new Error(e.message || 'Nie udało się uruchomić modelu do usuwania głosu.'));
      worker.onmessage = ({ data }: MessageEvent<RemoverReply>) => {
        if ('progress' in data) onProgress(data.progress);
        else if ('error' in data) reject(new Error(data.error));
        else resolve(data.background);
      };
      const modelUrl = new URL('voice-remover.bin', document.baseURI).href;
      worker.postMessage({ modelUrl, sound } satisfies RemoverJob, sound.map((ch) => ch.buffer));
    });
    const out = createPcmAudioBuffer(2, background[0].length, REMOVER_RATE);
    background.forEach((ch, c) => out.copyToChannel(ch as Float32Array<ArrayBuffer>, c));
    return audioBufferToWavBlob(out);
  } finally {
    worker.terminate();
  }
}

/** Prepares the film sound without voices once for every film; the room shares it. */
export function useBackgroundTrack({ audioId, durationSec, label, mediaRevision, getFromRoom, onReady, notify }: Options) {
  const [state, setState] = useState<BackgroundState>({ status: 'none' });
  const [asked, setAsked] = useState<string | null>(null);
  const callbacks = useRef({ getFromRoom, onReady, notify, label });
  callbacks.current = { getFromRoom, onReady, notify, label };
  const failedRef = useRef(new Set<string>());
  const runningRef = useRef<{ audioId: string; abort: AbortController } | null>(null);

  useEffect(() => {
    if (runningRef.current && runningRef.current.audioId !== audioId) {
      runningRef.current.abort.abort();
      runningRef.current = null;
    }
    if (!audioId || runningRef.current) {
      if (!audioId) setState({ status: 'none' });
      return;
    }
    let cancelled = false;
    let timer = 0;
    const id = backgroundIdOf(audioId);
    const run = async () => {
      if (await loadMediaBlob(id)) return !cancelled && setState({ status: 'ready' });
      const film = await loadMediaBlob(audioId);
      if (cancelled) return;
      if (!film || durationSec > MAX_SEC) return setState({ status: 'none' });
      if (failedRef.current.has(audioId) && asked !== audioId) return setState({ status: 'failed' });
      if (asked !== audioId && (isPhone() || durationSec > MAX_AUTO_SEC)) return setState({ status: 'off' });
      // Somebody may have already done it.
      const shared = await callbacks.current.getFromRoom(id);
      if (cancelled) return;
      if (shared === 'got') return setState({ status: 'ready' });
      if (shared === 'failed' && asked !== audioId) return setState({ status: 'none' });
      timer = window.setTimeout(async () => {
        const abort = new AbortController();
        runningRef.current = { audioId, abort };
        setState({ status: 'working', progress: 0 });
        try {
          const blob = await makeBackground(film, abort.signal, (progress) => {
            if (!abort.signal.aborted) setState({ status: 'working', progress });
          });
          await saveMediaBlob(id, blob);
          callbacks.current.onReady(id, blob, `${callbacks.current.label} (bez głosów)`, durationSec);
          if (!abort.signal.aborted) {
            setState({ status: 'ready' });
            callbacks.current.notify('Efekty i muzyka z filmu są gotowe. Pod dubbingiem znika już tylko oryginalny głos.', 'ok');
          }
        } catch (e) {
          if (abort.signal.aborted) return;
          failedRef.current.add(audioId);
          setAsked(null);
          setState({ status: 'failed' });
          console.warn('Background track', e);
          callbacks.current.notify('Nie udało się oddzielić głosu od efektów. Pod dubbingiem oryginał będzie tylko ściszony.', 'warn');
        } finally {
          if (runningRef.current?.abort === abort) runningRef.current = null;
        }
      }, asked === audioId ? 0 : START_DELAY_MS);
    };
    void run().catch(() => {});
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [audioId, durationSec, mediaRevision, asked]);

  useEffect(() => () => runningRef.current?.abort.abort(), []);

  const start = useCallback(() => setAsked(audioId ?? null), [audioId]);
  return { background: state, makeBackgroundNow: start };
}
