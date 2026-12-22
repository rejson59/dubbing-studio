import type { DubbingProject } from '../types/dubbing.ts';
import { createEpisodeTemplateProject, SERIES_CATALOG } from './seriesCatalog.ts';

export const PAWS_TRAILER_PROJECT_ID = 'paws-of-purity-trailer-pl';
export const PAWS_TRAILER_YOUTUBE_ID = 'utFLIzgzaZo';
export const PAWS_TRAILER_TITLE = 'Łapy Oczyszczenia — Zwiastun (PL)';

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
