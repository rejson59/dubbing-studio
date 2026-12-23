import type { EmbeddedCue } from './embeddedSubtitles';
import { parseYouTubeCaptions } from './youtubeCaptions.ts';

/** The helper program on this computer, see public/pomocnik. YouTube refuses downloads from servers. */
const HELPER = 'http://127.0.0.1:47811';

/** The helper did not answer: it is not running, or the browser may not talk to it. */
export class HelperMissingError extends Error {
  readonly blocked: boolean;
  constructor(blocked: boolean) {
    super(blocked ? 'Przeglądarka blokuje połączenie z pomocnikiem.' : 'Pomocnik nie jest uruchomiony.');
    this.name = 'HelperMissingError';
    this.blocked = blocked;
  }
}

export interface HelperProgress {
  label: string;
  percent: number | null;
}

export interface YouTubeDownload {
  title: string;
  author: string;
  language: string | null;
  video: File;
  /** Smaller copy for the crew, when the film itself is too big for the room. */
  roomCopy: Blob | null;
  /** Sound alone, for films too big to decode whole. */
  audio: Blob | null;
  captions: { cues: EmbeddedCue[]; language: string; automatic: boolean } | null;
}

interface HelperJob {
  id: string;
  stage: 'info' | 'subtitles' | 'video' | 'room' | 'done';
  percent: number | null;
  error: string | null;
  info: { title: string; author: string; language: string | null } | null;
  subtitles?: { language: string; automatic: boolean; json3: unknown } | null;
  files: Partial<Record<'video' | 'room' | 'audio', number>>;
}

const STAGES: Record<HelperJob['stage'], string> = {
  info: 'Sprawdzam film',
  subtitles: 'Pobieram transkrypcję',
  video: 'Pobieram film',
  room: 'Przygotowuję mniejszą kopię dla ekipy',
  done: 'Przenoszę film do studia',
};

async function isBlocked(): Promise<boolean> {
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      if ((await navigator.permissions.query({ name: name as PermissionName })).state === 'denied') return true;
    } catch {
      /* this browser does not know the permission */
    }
  }
  return false;
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    // `targetAddressSpace` lets an https page ask Chrome for access to this computer.
    res = await fetch(`${HELPER}${path}`, { ...init, targetAddressSpace: 'loopback' } as RequestInit);
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new HelperMissingError(await isBlocked());
  }
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(error ?? 'Pomocnik nie odpowiedział poprawnie. Uruchom go ponownie.');
  }
  return res;
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const stop = () => {
      window.clearTimeout(timer);
      reject(signal.reason as Error);
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });

const safeName = (title: string) => title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'film';

/** Downloads a film through the helper. Call it after a click: the browser may ask for permission. */
export async function downloadFromYouTube(
  videoId: string,
  options: { maxHeight?: number; signal: AbortSignal; onProgress: (p: HelperProgress) => void },
): Promise<YouTubeDownload> {
  const { signal, onProgress } = options;
  onProgress({ label: 'Łączę się z pomocnikiem', percent: null });
  let job = (await (
    await call('/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId, maxHeight: options.maxHeight }),
      signal,
    })
  ).json()) as HelperJob;
  try {
    while (job.stage !== 'done') {
      if (job.error) throw new Error(job.error);
      onProgress({ label: STAGES[job.stage], percent: job.percent });
      await wait(700, signal);
      job = (await (await call(`/jobs/${job.id}`, { signal })).json()) as HelperJob;
    }
    onProgress({ label: STAGES.done, percent: null });
    const read = async (name: 'video' | 'room' | 'audio') =>
      job.files[name] ? await (await call(`/jobs/${job.id}/${name}`, { signal })).blob() : null;
    const film = await read('video');
    if (!film) throw new Error('Pomocnik nie oddał filmu. Spróbuj ponownie.');
    const title = job.info?.title.trim() || 'Film z YouTube';
    const cues = job.subtitles ? parseYouTubeCaptions(job.subtitles.json3, job.subtitles.automatic) : [];
    return {
      title,
      author: job.info?.author ?? '',
      language: job.info?.language ?? null,
      video: new File([film], `${safeName(title)}.mp4`, { type: 'video/mp4' }),
      roomCopy: await read('room'),
      audio: await read('audio'),
      captions: job.subtitles && cues.length > 0 ? { cues, language: job.subtitles.language, automatic: job.subtitles.automatic } : null,
    };
  } finally {
    // The files on this computer are no longer needed.
    void call(`/jobs/${job.id}`, { method: 'DELETE' }).catch(() => {});
  }
}
