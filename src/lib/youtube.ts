export interface YouTubePreset {
  id: string;
  label: string;
  shortLabel: string;
  episodeCode: string;
}

export const PAWS_OF_PURITY_YOUTUBE_PRESETS: YouTubePreset[] = [
  {
    id: 'utFLIzgzaZo',
    label: 'Paws of Purity — Final Trailer (Zwiastun)',
    shortLabel: 'Zwiastun YT',
    episodeCode: 'TRAILER',
  },
  {
    id: 'Wc7kwrCIfRs',
    label: 'Paws of Purity — Official Intro',
    shortLabel: 'Intro YT',
    episodeCode: 'INTRO',
  },
  {
    id: 'isk2kWKeQBA',
    label: 'Paws of Purity — Chapter 1: Pilot (25:38)',
    shortLabel: 'Pilot YT',
    episodeCode: 'S01E01',
  },
];

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extracts an 11-character YouTube video ID from standard watch, youtu.be, shorts,
 * live, embed, youtube-nocookie URLs, or a bare 11-char ID.
 */
export function extractYouTubeVideoId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (VIDEO_ID_RE.test(trimmed)) return trimmed;

  let url: URL;
  try {
    url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '').toLowerCase();
  if (host === 'youtu.be') {
    const seg = url.pathname.split('/').filter(Boolean)[0] ?? '';
    return VIDEO_ID_RE.test(seg) ? seg : null;
  }

  if (
    host === 'youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'music.youtube.com'
  ) {
    const v = url.searchParams.get('v');
    if (v && VIDEO_ID_RE.test(v)) return v;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
      return VIDEO_ID_RE.test(parts[1]) ? parts[1] : null;
    }
  }

  return null;
}

export function buildYouTubeEmbedUrl(
  videoId: string,
  opts: { muted?: boolean; startSec?: number; origin?: string } = {},
): string {
  const muted = opts.muted !== false;
  const params = new URLSearchParams({
    enablejsapi: '1',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    controls: '0',
    disablekb: '1',
    iv_load_policy: '3',
    mute: muted ? '1' : '0',
  });
  if (opts.startSec && opts.startSec >= 1) {
    params.set('start', String(Math.floor(opts.startSec)));
  }
  if (opts.origin) {
    params.set('origin', opts.origin);
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
}

export function sendYouTubeCommand(
  iframe: HTMLIFrameElement | null,
  func: 'playVideo' | 'pauseVideo' | 'seekTo' | 'mute' | 'unMute' | 'setPlaybackRate' | 'setVolume',
  args: unknown[] = [],
): void {
  const win = iframe?.contentWindow;
  if (!win) return;
  try {
    win.postMessage(
      JSON.stringify({
        event: 'command',
        func,
        args,
      }),
      '*',
    );
  } catch {
    /* ignore cross-origin postMessage edge cases */
  }
}
