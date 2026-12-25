import type { DubCue } from '../types/dubbing.ts';

export interface YouTubePreset {
  id: string;
  label: string;
  shortLabel: string;
  episodeCode: string;
}

export const PAWS_OF_PURITY_YOUTUBE_PRESETS: YouTubePreset[] = [
  {
    id: 'CoR7eEG5EUg',
    label: 'Meet Ivy... — Test dubbingu (~1 min)',
    shortLabel: 'Meet Ivy',
    episodeCode: 'MEET-IVY',
  },
  {
    id: 'cB9ZIQB3QNs',
    label: 'Meet Mal... — Test dubbingu (~1 min)',
    shortLabel: 'Meet Mal',
    episodeCode: 'MEET-MAL',
  },
  {
    id: 'U6z_6Totfps',
    label: 'Meet Sox! — Test dubbingu (~1 min)',
    shortLabel: 'Meet Sox',
    episodeCode: 'MEET-SOX',
  },
  {
    id: 'RPJgTE521w0',
    label: 'Meet Rico — Test dubbingu (~1 min)',
    shortLabel: 'Meet Rico',
    episodeCode: 'MEET-RICO',
  },
  {
    id: 'RM95fUuOVic',
    label: 'Broadcast of November 2nd, 2014',
    shortLabel: 'Broadcast',
    episodeCode: 'BROADCAST',
  },
  {
    id: 'P3NqwaP9l-0',
    label: 'The Interrogation (kontynuacja Meet Rico)',
    shortLabel: 'Interrogation',
    episodeCode: 'INTERROGATION',
  },
  {
    id: 'utFLIzgzaZo',
    label: 'Łapy Oczyszczenia — Finałowy zwiastun',
    shortLabel: 'Zwiastun YT',
    episodeCode: 'TRAILER',
  },
  {
    id: 'Wc7kwrCIfRs',
    label: 'Łapy Oczyszczenia — Oficjalna czołówka (Intro)',
    shortLabel: 'Czołówka YT',
    episodeCode: 'INTRO',
  },
  {
    id: 'isk2kWKeQBA',
    label: 'Łapy Oczyszczenia — Rozdział 1: Pilot (25:38)',
    shortLabel: 'Pilot YT',
    episodeCode: 'S01E01',
  },
];

export const CAV_YOUTUBE_PRESETS: YouTubePreset[] = [
  {
    id: '3AFJtcP2cp0',
    label: 'Wzywam wszystkich złoczyńców — Pilot (~31 min)',
    shortLabel: 'CAV Pilot',
    episodeCode: 'S01E01',
  },
];

export const GAMEOVERSE_YOUTUBE_PRESETS: YouTubePreset[] = [
  {
    id: 'V2Gx9icNQiA',
    label: 'Gameoverse — Oficjalny zwiastun',
    shortLabel: 'Gameoverse YT',
    episodeCode: 'TRAILER',
  },
];

/** Presets shown when attaching a muted YouTube preview in the studio. */
export const STUDIO_YOUTUBE_PRESETS: YouTubePreset[] = [
  ...PAWS_OF_PURITY_YOUTUBE_PRESETS,
  ...CAV_YOUTUBE_PRESETS,
  ...GAMEOVERSE_YOUTUBE_PRESETS,
];

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Official YouTube custom thumbnail first (maxres), then smaller fallbacks.
 * `maxresdefault` 404s when the uploader never set a HD thumb — the UI tries the next URL.
 */
export function youtubeThumbnailUrls(videoId: string): string[] {
  const id = videoId.trim();
  if (!VIDEO_ID_RE.test(id)) return [];
  return [
    `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${id}/sddefault.jpg`,
    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  ];
}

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

/**
 * Subscribe to YouTube iframe `infoDelivery` postMessage events so the studio
 * receives real video duration and playback time without loading any third-party SDK.
 */
export function subscribeYouTubeEvents(iframe: HTMLIFrameElement | null): void {
  const win = iframe?.contentWindow;
  if (!win) return;
  try {
    win.postMessage(
      JSON.stringify({
        event: 'listening',
        id: 'haraka-yt',
      }),
      '*',
    );
  } catch {
    /* ignore */
  }
}

export interface YouTubeInfoEvent {
  durationSec?: number;
  currentTimeSec?: number;
  playerState?: number;
}

export function parseYouTubeInfoMessage(data: unknown): YouTubeInfoEvent | null {
  let obj: unknown = data;
  if (typeof data === 'string') {
    if (!data.startsWith('{')) return null;
    try {
      obj = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const rec = obj as { event?: string; info?: Record<string, unknown> };
  if (rec.event !== 'infoDelivery' && rec.event !== 'onReady' && rec.event !== 'initialDelivery') {
    return null;
  }
  const info = rec.info;
  if (!info || typeof info !== 'object') return null;
  const out: YouTubeInfoEvent = {};
  if (typeof info.duration === 'number' && Number.isFinite(info.duration) && info.duration > 0) {
    out.durationSec = info.duration;
  }
  if (typeof info.currentTime === 'number' && Number.isFinite(info.currentTime) && info.currentTime >= 0) {
    out.currentTimeSec = info.currentTime;
  }
  if (typeof info.playerState === 'number' && Number.isFinite(info.playerState)) {
    out.playerState = info.playerState;
  }
  return out.durationSec !== undefined || out.currentTimeSec !== undefined || out.playerState !== undefined
    ? out
    : null;
}

/**
 * Creates a clean empty dubbing cue from a live tap gesture (start → end) while watching a trailer/video.
 */
export function createTappedCue(params: {
  id: string;
  characterId: string;
  startSec: number;
  endSec: number;
  text?: string;
}): DubCue {
  const safeStart = Math.max(0, Number(params.startSec.toFixed(2)));
  const rawDur = params.endSec - safeStart;
  const durationSec = Math.max(0.8, Number((rawDur > 0.15 ? rawDur : 2.2).toFixed(2)));
  return {
    id: params.id,
    characterId: params.characterId,
    text: (params.text ?? '').trim() || '[Nowa kwestia — wpisz tekst]',
    startSec: safeStart,
    durationSec,
    pauseAfterSec: 0,
    emotion: 'neutral',
    takes: [],
    trimStart: 0,
    trimEnd: 0,
    fadeInSec: 0.02,
    fadeOutSec: 0.02,
    clipGain: 1,
    reviewStatus: 'todo',
    comments: [],
    updatedAt: Date.now(),
  };
}
