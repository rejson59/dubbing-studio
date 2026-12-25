import { buildMeetCues } from './meetScripts.ts';
import { applyPawsOfPurityPilotScript } from './pawsOfPurityPilotScript.ts';
import { buildTrailerCues } from './trailerScript.ts';
import type { DubbingProject } from '../types/dubbing.ts';
import { createEpisodeTemplateProject, SERIES_CATALOG } from './seriesCatalog.ts';

export const PAWS_TRAILER_PROJECT_ID = 'paws-of-purity-trailer-pl';
export const PAWS_TRAILER_YOUTUBE_ID = 'utFLIzgzaZo';
export const PAWS_TRAILER_TITLE = 'Zwiastun';
export const PAWS_PILOT_PROJECT_ID = 'paws-of-purity-pilot-pl';
export const PAWS_PILOT_YOUTUBE_ID = 'isk2kWKeQBA';
export const PAWS_PILOT_TITLE = 'Pilot';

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

/** The trailer (2:10) with its lines; see `trailerScript.ts` about their times. */
export function createPawsTrailerProject(): DubbingProject {
  const base = createPawsEpisode(0, 'TRAILER');
  return {
    ...base,
    id: PAWS_TRAILER_PROJECT_ID,
    title: PAWS_TRAILER_TITLE,
    description: 'Finałowy zwiastun serii. Kwestie ustawią się same według filmu po jego dodaniu.',
    durationSec: 130,
    cues: buildTrailerCues(base.characters),
  };
}

/** The whole Pilot (25:38) with the script set by the original subtitles. */
export function createPawsPilotProject(): DubbingProject {
  return { ...applyPawsOfPurityPilotScript(createPawsEpisode(1, 'S01E01')), id: PAWS_PILOT_PROJECT_ID, title: PAWS_PILOT_TITLE };
}

function createPawsEpisode(seasonNumber: number, code: string): DubbingProject {
  const series = SERIES_CATALOG.find((s) => s.id === 'paws-of-purity')!;
  const season = series.seasons.find((s) => s.seasonNumber === seasonNumber)!;
  return createEpisodeTemplateProject(series, season, season.episodes.find((e) => e.code === code)!);
}

export interface PawsFilm {
  projectId: string;
  episodeCode: string;
  youtubeId: string;
  shareLabel: string;
  create: () => DubbingProject;
}

const PAWS_FILMS: readonly PawsFilm[] = [
  { projectId: PAWS_TRAILER_PROJECT_ID, episodeCode: 'TRAILER', youtubeId: PAWS_TRAILER_YOUTUBE_ID, shareLabel: PAWS_TRAILER_TITLE, create: createPawsTrailerProject },
  { projectId: PAWS_PILOT_PROJECT_ID, episodeCode: 'S01E01', youtubeId: PAWS_PILOT_YOUTUBE_ID, shareLabel: PAWS_PILOT_TITLE, create: createPawsPilotProject },
];

/** Recognises "Paws of Purity | Trailer.mp4" and "Paws of Purity - Pilot_2160p.mp4", so they join their projects. */
export function matchPawsFilm(fileName: string): PawsFilm | null {
  const name = fileName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
  if (!/paws of purity|łapy oczyszczenia/.test(name) || /kickstarter/.test(name)) return null;
  if (/trailer|zwiastun/.test(name)) return PAWS_FILMS[0];
  return /\bpilot\b/.test(name) ? PAWS_FILMS[1] : null;
}

export function pawsProjectIdOfYouTube(youtubeId: string): string | undefined {
  return [...PAWS_WARMUP_SHORTS, ...PAWS_FILMS].find((f) => f.youtubeId === youtubeId)?.projectId;
}

/** Crew without the 4K file still see the episode: keep / add the YouTube preview. */
export function withKnownBroadcast(project: DubbingProject, fileName: string): DubbingProject {
  const known = matchPawsFilm(fileName);
  if (!known) return project;
  return {
    ...project,
    seriesId: project.seriesId ?? 'paws-of-purity',
    episodeCode: project.episodeCode ?? known.episodeCode,
    video: {
      ...project.video,
      youtubeId: project.video.youtubeId ?? known.youtubeId,
      youtubeTitle: project.video.youtubeTitle ?? known.shareLabel,
      youtubeMuted: project.video.youtubeMuted ?? true,
    },
  };
}
