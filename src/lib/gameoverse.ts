import type { DubbingProject } from '../types/dubbing.ts';
import { createEpisodeTemplateProject, SERIES_CATALOG } from './seriesCatalog.ts';

export const GAMEOVERSE_SERIES_ID = 'gameoverse';
export const GAMEOVERSE_TRAILER_PROJECT_ID = 'gameoverse-trailer-pl';
export const GAMEOVERSE_PILOT_PROJECT_ID = 'gameoverse-pilot-pl';
export const GAMEOVERSE_TRAILER_YOUTUBE_ID = 'V2Gx9icNQiA';
export const GAMEOVERSE_TRAILER_TITLE = 'Zwiastun';
export const GAMEOVERSE_PILOT_TITLE = 'Pilot';

const series = () => SERIES_CATALOG.find((s) => s.id === GAMEOVERSE_SERIES_ID)!;

export function createGameoverseTrailerProject(): DubbingProject {
  const s = series();
  const season = s.seasons.find((x) => x.seasonNumber === 0)!;
  const ep = season.episodes.find((e) => e.code === 'TRAILER')!;
  return {
    ...createEpisodeTemplateProject(s, season, ep),
    id: GAMEOVERSE_TRAILER_PROJECT_ID,
    title: GAMEOVERSE_TRAILER_TITLE,
    description: 'Gameoverse — zwiastun. Wgraj MP4, obsada już jest.',
  };
}

export function createGameoversePilotProject(): DubbingProject {
  const s = series();
  const season = s.seasons.find((x) => x.seasonNumber === 1)!;
  const ep = season.episodes.find((e) => e.code === 'S01E01')!;
  return {
    ...createEpisodeTemplateProject(s, season, ep),
    id: GAMEOVERSE_PILOT_PROJECT_ID,
    title: GAMEOVERSE_PILOT_TITLE,
    description: 'Gameoverse — Pilot. Wgraj MP4, obsada już jest.',
    durationSec: 1920,
  };
}

export interface GameoverseFilm {
  projectId: string;
  episodeCode: string;
  create: () => DubbingProject;
}

const FILMS: readonly GameoverseFilm[] = [
  { projectId: GAMEOVERSE_TRAILER_PROJECT_ID, episodeCode: 'TRAILER', create: createGameoverseTrailerProject },
  { projectId: GAMEOVERSE_PILOT_PROJECT_ID, episodeCode: 'S01E01', create: createGameoversePilotProject },
];

/**
 * Recognises "GAMEOVERSE [OFFICIAL TRAILER].mp4", "Gameoverse - Pilot.mp4".
 * When `inFolder` is set, a bare "Pilot.mp4" / "Zwiastun.mp4" dropped on this series also matches.
 */
export function matchGameoverseFilm(fileName: string, inFolder = false): GameoverseFilm | null {
  const name = fileName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
  if (/paws of purity|łapy oczyszczenia|calling all villains|wzywam wszystkich|złoczyńc/.test(name)) return null;
  const named = /gameoverse/.test(name);
  if (!named && !inFolder) return null;
  if (/trailer|zwiastun/.test(name)) return FILMS[0]!;
  if (/\bpilot\b/.test(name)) return FILMS[1]!;
  return named ? FILMS[1]! : null;
}
