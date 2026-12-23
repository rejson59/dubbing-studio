import { useCallback, useEffect, useRef, useState } from 'react';
import { readableError } from '../lib/networkError';
import { extractYouTubeVideoId } from '../lib/youtube';
import { downloadFromYouTube, HelperMissingError, type HelperProgress, type YouTubeDownload } from '../lib/youtubeHelper';

export interface YouTubeImportState {
  progress: HelperProgress | null;
  error: string | null;
  /** The helper must be started first (or the browser must be allowed to reach it). */
  helper: 'missing' | 'blocked' | null;
}

const IDLE: YouTubeImportState = { progress: null, error: null, helper: null };

/** A link becomes a film with subtitles; `addToStudio` turns it into a project. */
export function useYouTubeImport(addToStudio: (videoId: string, film: YouTubeDownload) => Promise<void>) {
  const [state, setState] = useState<YouTubeImportState>(IDLE);
  const running = useRef<AbortController | null>(null);
  const addRef = useRef(addToStudio);
  addRef.current = addToStudio;
  useEffect(() => () => running.current?.abort(), []);

  const start = useCallback(async (link: string, maxHeight?: number): Promise<boolean> => {
    if (running.current) return false;
    const videoId = extractYouTubeVideoId(link);
    if (!videoId) {
      setState({ ...IDLE, error: 'To nie wygląda na link do filmu na YouTube.' });
      return false;
    }
    const abort = new AbortController();
    running.current = abort;
    try {
      const film = await downloadFromYouTube(videoId, {
        maxHeight,
        signal: abort.signal,
        onProgress: (progress) => setState({ ...IDLE, progress }),
      });
      setState({ ...IDLE, progress: { label: 'Dodaję film do Projektów', percent: null } });
      await addRef.current(videoId, film);
      setState(IDLE);
      return true;
    } catch (e) {
      if (abort.signal.aborted) setState(IDLE);
      else if (e instanceof HelperMissingError) setState({ ...IDLE, helper: e.blocked ? 'blocked' : 'missing' });
      else setState({ ...IDLE, error: e instanceof Error ? readableError(e.message) : 'Nie udało się dodać filmu.' });
      return false;
    } finally {
      running.current = null;
    }
  }, []);

  const cancel = useCallback(() => running.current?.abort(), []);
  return { ...state, start, cancel };
}
