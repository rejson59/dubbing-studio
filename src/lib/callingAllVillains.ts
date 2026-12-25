import type { DubbingProject } from '../types/dubbing.ts';
import { createEpisodeTemplateProject, SERIES_CATALOG } from './seriesCatalog.ts';

export const CAV_SERIES_ID = 'calling-all-villains';
export const CAV_TRAILER_PROJECT_ID = 'calling-all-villains-trailer-pl';
export const CAV_PILOT_PROJECT_ID = 'calling-all-villains-pilot-pl';
export const CAV_PILOT_YOUTUBE_ID = '3AFJtcP2cp0';
export const CAV_TRAILER_TITLE = 'Zwiastun';
export const CAV_PILOT_TITLE = 'Pilot';

const series = () => SERIES_CATALOG.find((s) => s.id === CAV_SERIES_ID)!;

export function createCavTrailerProject(): DubbingProject {
  const s = series();
  const season = s.seasons.find((x) => x.seasonNumber === 0)!;
  const ep = season.episodes.find((e) => e.code === 'TRAILER')!;
  return {
    ...createEpisodeTemplateProject(s, season, ep),
    id: CAV_TRAILER_PROJECT_ID,
    title: CAV_TRAILER_TITLE,
    description: 'Wzywam wszystkich złoczyńców — zwiastun. Wgraj MP4, obsada już jest.',
  };
}

export function createCavPilotProject(): DubbingProject {
  const s = series();
  const season = s.seasons.find((x) => x.seasonNumber === 1)!;
  const ep = season.episodes.find((e) => e.code === 'S01E01')!;
  return {
    ...createEpisodeTemplateProject(s, season, ep),
    id: CAV_PILOT_PROJECT_ID,
    title: CAV_PILOT_TITLE,
    description: 'Wzywam wszystkich złoczyńców — Pilot. Wgraj MP4, obsada już jest.',
    durationSec: 1860,
  };
}

export interface CavFilm {
  projectId: string;
  episodeCode: string;
  create: () => DubbingProject;
}

const FILMS: readonly CavFilm[] = [
  { projectId: CAV_TRAILER_PROJECT_ID, episodeCode: 'TRAILER', create: createCavTrailerProject },
  { projectId: CAV_PILOT_PROJECT_ID, episodeCode: 'S01E01', create: createCavPilotProject },
];

/**
 * Recognises "Calling All Villains - Pilot.mp4", "Wzywam wszystkich złoczyńców zwiastun.mp4".
 * When `inFolder` is set, a bare "Pilot.mp4" / "Zwiastun.mp4" dropped on this series also matches.
 */
export function matchCavFilm(fileName: string, inFolder = false): CavFilm | null {
  const name = fileName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
  if (/paws of purity|łapy oczyszczenia|gameoverse/.test(name)) return null;
  const named = /calling all villains|wzywam wszystkich|złoczyńc|\bcav\b/.test(name);
  if (!named && !inFolder) return null;
  if (/trailer|zwiastun/.test(name)) return FILMS[0]!;
  if (/\bpilot\b/.test(name)) return FILMS[1]!;
  return named ? FILMS[1]! : null;
}
