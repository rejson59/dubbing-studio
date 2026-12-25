import type { DubbingProject } from '../types/dubbing.ts';
import type { RoomProjectSummary } from './collabClient.ts';
import { isUntouchedProject } from './projectChanges.ts';

export interface ProjectRow {
  id: string;
  title: string;
  recorded: number;
  approved: number;
  total: number;
  updatedAt: number;
  episodeCode?: string | null;
  seriesId?: string | null;
  /** Copy stored in this browser. */
  local?: DubbingProject;
  /** The crew has it too. */
  shared: boolean;
}

/** Older app versions saved projects to the room without a name. */
export const UNNAMED = 'Projekt bez nazwy';

/** One list of projects, wherever they are stored. */
export function buildProjectRows(local: DubbingProject[], room: RoomProjectSummary[], current: DubbingProject): ProjectRow[] {
  const rows = new Map<string, ProjectRow>();
  for (const stored of local) {
    const p = stored.id === current.id ? current : stored;
    // The empty project the app starts with is not something the user made.
    if (p.title === 'Nowy projekt' && isUntouchedProject(p)) continue;
    rows.set(p.id, {
      id: p.id,
      title: p.title,
      recorded: p.cues.filter((c) => c.takes.length > 0).length,
      approved: p.cues.filter((c) => c.reviewStatus === 'approved').length,
      total: p.cues.length,
      updatedAt: p.updatedAt || p.createdAt || 0,
      episodeCode: p.episodeCode,
      seriesId: p.seriesId,
      local: p,
      shared: false,
    });
  }
  for (const r of room) {
    const mine = rows.get(r.project_id);
    const at = Date.parse(r.updated_at) || 0;
    if (mine && mine.updatedAt >= at) {
      mine.shared = true;
      continue;
    }
    const episode = [r.series_title, r.episode_title].filter(Boolean).join(' — ');
    rows.set(r.project_id, {
      id: r.project_id,
      title: r.name && r.name !== UNNAMED ? r.name : mine?.title || episode || UNNAMED,
      recorded: r.progress_recorded,
      approved: r.progress_approved,
      total: r.progress_total,
      updatedAt: at,
      episodeCode: r.episode_code ?? mine?.episodeCode,
      seriesId: r.series_id ?? mine?.seriesId,
      local: mine?.local,
      shared: true,
    });
  }
  return [...rows.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}
