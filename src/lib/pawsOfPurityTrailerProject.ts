import { buildMeetCues } from './meetScripts.ts';
import type { DubbingProject } from '../types/dubbing.ts';
import { createEpisodeTemplateProject, SERIES_CATALOG } from './seriesCatalog.ts';

export const PAWS_TRAILER_PROJECT_ID = 'paws-of-purity-trailer-pl';
export const PAWS_TRAILER_YOUTUBE_ID = 'utFLIzgzaZo';
export const PAWS_TRAILER_TITLE = 'Łapy Oczyszczenia — Zwiastun (PL)';

export type PawsShortCode = 'MEET-IVY' | 'MEET-MAL' | 'MEET-SOX' | 'MEET-RICO' | 'BROADCAST' | 'INTERROGATION';

export interface PawsWarmupShortMeta {
  projectId: string;
  episodeCode: PawsShortCode;
  youtubeId: string;
  shortLabel: string;
  title: string;
  castHint: string;
  runtimeLabel: string;
  hasStarterScript: boolean;
}

/** Official short SleepyKats character-intro & teaser clips ideal for testing dubbing before the 25-min Pilot. */
export const PAWS_WARMUP_SHORTS: readonly PawsWarmupShortMeta[] = [
  {
    projectId: 'paws-of-purity-meet-ivy-pl',
    episodeCode: 'MEET-IVY',
    youtubeId: 'CoR7eEG5EUg',
    shortLabel: 'Meet Ivy',
    title: 'Łapy Oczyszczenia — Meet Ivy... (PL)',
    castHint: 'Ivy Evergreen + Pan Howl',
    runtimeLabel: '~1 min',
    hasStarterScript: true,
  },
  {
    projectId: 'paws-of-purity-meet-mal-pl',
    episodeCode: 'MEET-MAL',
    youtubeId: 'cB9ZIQB3QNs',
    shortLabel: 'Meet Mal',
    title: 'Łapy Oczyszczenia — Meet Mal... (PL)',
    castHint: 'Malachi (Mal)',
    runtimeLabel: '~1 min',
    hasStarterScript: false,
  },
  {
    projectId: 'paws-of-purity-meet-sox-pl',
    episodeCode: 'MEET-SOX',
    youtubeId: 'U6z_6Totfps',
    shortLabel: 'Meet Sox',
    title: 'Łapy Oczyszczenia — Meet Sox! (PL)',
    castHint: 'Sox',
    runtimeLabel: '~1 min',
    hasStarterScript: true,
  },
  {
    projectId: 'paws-of-purity-meet-rico-pl',
    episodeCode: 'MEET-RICO',
    youtubeId: 'RPJgTE521w0',
    shortLabel: 'Meet Rico',
    title: 'Łapy Oczyszczenia — Meet Rico (PL)',
    castHint: 'Rico + Mylo Weathers',
    runtimeLabel: '~1 min',
    hasStarterScript: true,
  },
];

/**
 * Creates a dedicated, lightweight standalone project for dubbing one of the
 * ~1-minute SleepyKats "Meet ..." / teaser clips before tackling the full Pilot.
 */
export function createPawsShortProject(code: PawsShortCode): DubbingProject {
  const series = SERIES_CATALOG.find((s) => s.id === 'paws-of-purity')!;
  const shortsSeason = series.seasons.find((s) => s.seasonNumber === 99)!;
  const ep = shortsSeason.episodes.find((e) => e.code === code);
  if (!ep || !ep.youtubeId) {
    throw new Error(`Unknown Paws of Purity short code: ${code}`);
  }

  const meta = PAWS_WARMUP_SHORTS.find((m) => m.episodeCode === code);
  const base = createEpisodeTemplateProject(series, shortsSeason, ep);
  const starterCues = buildMeetCues(code, base.characters);
  const maxCueEnd = starterCues.reduce((max, c) => Math.max(max, c.startSec + c.durationSec), 0);

  return {
    ...base,
    id: meta?.projectId ?? `paws-of-purity-${code.toLowerCase()}-pl`,
    title: meta?.title ?? `Łapy Oczyszczenia — ${ep.title}`,
    description: starterCues.length > 0
      ? `Krótki klip testowy SleepyKats (${ep.code}) z gotowymi kwestiami PL/EN, ustawionymi według filmu.`
      : `Krótki klip testowy SleepyKats (${ep.code}) do rozgrzewki przed pełnym pilotem. Wyciszony podgląd YouTube jest już podpięty — wgraj SRT, użyj Auto-napisów albo stukaj kwestie klawiszem T.`,
    durationSec: Math.max(65, Math.ceil(maxCueEnd + 8)),
    cues: starterCues,
    video: {
      youtubeId: ep.youtubeId,
      youtubeTitle: ep.title,
      youtubeMuted: true,
    },
  };
}

/**
 * Creates a dedicated, lightweight standalone project for dubbing the
 * "Łapy Oczyszczenia" (Paws of Purity) Final Trailer using the embedded
 * muted YouTube preview — ideal for starting fast without 4K MP4 stutter.
 */
export function createPawsTrailerProject(): DubbingProject {
  const series = SERIES_CATALOG.find((s) => s.id === 'paws-of-purity')!;
  const trailerSeason = series.seasons.find((s) => s.seasonNumber === 0)!;
  const trailerEp = trailerSeason.episodes.find((e) => e.code === 'TRAILER')!;
  const base = createEpisodeTemplateProject(series, trailerSeason, trailerEp);

  return {
    ...base,
    id: PAWS_TRAILER_PROJECT_ID,
    title: PAWS_TRAILER_TITLE,
    description:
      'Osobny projekt na finałowy zwiastun serii Łapy Oczyszczenia (Paws of Purity). Wyciszony podgląd YouTube jest już podpięty — wgraj SRT, użyj Auto-napisów albo stukaj kwestie na żywo klawiszem T.',
    durationSec: 120,
    video: {
      youtubeId: PAWS_TRAILER_YOUTUBE_ID,
      youtubeTitle: 'Łapy Oczyszczenia — Finałowy zwiastun',
      youtubeMuted: true,
    },
  };
}
