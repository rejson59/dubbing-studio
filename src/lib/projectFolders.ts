import type { ProjectListEntry } from './auditionProjects.ts';
import { createCavPilotProject, createCavTrailerProject, CAV_PILOT_PROJECT_ID, CAV_PILOT_YOUTUBE_ID, CAV_SERIES_ID, CAV_TRAILER_PROJECT_ID } from './callingAllVillains.ts';
import {
  createGameoversePilotProject,
  createGameoverseTrailerProject,
  GAMEOVERSE_PILOT_PROJECT_ID,
  GAMEOVERSE_SERIES_ID,
  GAMEOVERSE_TRAILER_PROJECT_ID,
  GAMEOVERSE_TRAILER_YOUTUBE_ID,
} from './gameoverse.ts';
import { createPawsPilotProject, createPawsTrailerProject, PAWS_PILOT_PROJECT_ID, PAWS_PILOT_YOUTUBE_ID, PAWS_TRAILER_PROJECT_ID, PAWS_TRAILER_YOUTUBE_ID } from './pawsOfPurityTrailerProject.ts';
import type { ProjectRow } from './projectList.ts';
import type { DubbingProject } from '../types/dubbing.ts';

export type VideoDropDest = { seriesId?: string; episodeCode?: string };

export interface FolderSlot {
  projectId: string;
  episodeCode: string;
  title: string;
  hint: string;
  /** Official YouTube thumb while the slot is still empty. */
  youtubeId?: string;
  create: () => DubbingProject;
}

export interface ProjectFolderDef {
  id: string;
  title: string;
  englishTitle: string;
  accentColor: string;
  slots: readonly FolderSlot[];
}

export const PROJECT_FOLDERS: readonly ProjectFolderDef[] = [
  {
    id: 'paws-of-purity',
    title: 'Łapy Oczyszczenia',
    englishTitle: 'Paws of Purity',
    accentColor: '#63e6be',
    slots: [
      { projectId: PAWS_TRAILER_PROJECT_ID, episodeCode: 'TRAILER', title: 'Zwiastun', hint: 'Wgraj MP4 zwiastuna', youtubeId: PAWS_TRAILER_YOUTUBE_ID, create: createPawsTrailerProject },
      { projectId: PAWS_PILOT_PROJECT_ID, episodeCode: 'S01E01', title: 'Pilot', hint: 'Wgraj MP4 pilota', youtubeId: PAWS_PILOT_YOUTUBE_ID, create: createPawsPilotProject },
    ],
  },
  {
    id: CAV_SERIES_ID,
    title: 'Wzywam wszystkich złoczyńców',
    englishTitle: 'Calling All Villains',
    accentColor: '#c084fc',
    slots: [
      { projectId: CAV_TRAILER_PROJECT_ID, episodeCode: 'TRAILER', title: 'Zwiastun', hint: 'Wgraj tutaj swój MP4 zwiastuna', create: createCavTrailerProject },
      { projectId: CAV_PILOT_PROJECT_ID, episodeCode: 'S01E01', title: 'Pilot', hint: 'Wgraj tutaj swój MP4 pilota', youtubeId: CAV_PILOT_YOUTUBE_ID, create: createCavPilotProject },
    ],
  },
  {
    id: GAMEOVERSE_SERIES_ID,
    title: 'Gameoverse',
    englishTitle: 'GAMEOVERSE',
    accentColor: '#22d3ee',
    slots: [
      { projectId: GAMEOVERSE_TRAILER_PROJECT_ID, episodeCode: 'TRAILER', title: 'Zwiastun', hint: 'Wgraj tutaj swój MP4 zwiastuna', youtubeId: GAMEOVERSE_TRAILER_YOUTUBE_ID, create: createGameoverseTrailerProject },
      { projectId: GAMEOVERSE_PILOT_PROJECT_ID, episodeCode: 'S01E01', title: 'Pilot', hint: 'Wgraj tutaj swój MP4 pilota', create: createGameoversePilotProject },
    ],
  },
];

export function seriesIdOfRow(row: ProjectRow): string | undefined {
  return row.local?.seriesId || row.seriesId || undefined;
}

export function seriesIdOfEntry(entry: ProjectListEntry): string | undefined {
  return entry.type === 'single' ? seriesIdOfRow(entry.row) : seriesIdOfRow(entry.board.parent);
}

export function entryIds(entry: ProjectListEntry): string[] {
  if (entry.type === 'single') return [entry.row.id];
  return [entry.board.parent.id, ...entry.board.attempts.map((a) => a.row.id)];
}

export interface FolderBundle {
  folder: ProjectFolderDef;
  entries: ProjectListEntry[];
  missingSlots: FolderSlot[];
}

export function arrangeFolders(entries: readonly ProjectListEntry[]): {
  folders: FolderBundle[];
  loose: ProjectListEntry[];
} {
  const used = new Set<ProjectListEntry>();
  const folders = PROJECT_FOLDERS.map((folder) => {
    const mine = entries.filter((e) => seriesIdOfEntry(e) === folder.id);
    mine.forEach((e) => used.add(e));
    const have = new Set(mine.flatMap(entryIds));
    return {
      folder,
      entries: mine,
      missingSlots: folder.slots.filter((s) => !have.has(s.projectId)),
    };
  });
  return { folders, loose: entries.filter((e) => !used.has(e)) };
}

export const FOLDER_OPEN_KEY = 'haraka_project_folders_open_v1';

type FolderOpenMap = Record<string, boolean>;

export function parseFolderOpenMap(raw: string | null): FolderOpenMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: FolderOpenMap = {};
    for (const [id, open] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof open === 'boolean') out[id] = open;
    }
    return out;
  } catch {
    return {};
  }
}

/** Folders start open unless the user closed them last time. */
export function folderIsOpen(raw: string | null, folderId: string): boolean {
  if (!folderId) return true;
  return parseFolderOpenMap(raw)[folderId] !== false;
}

export function upsertFolderOpen(raw: string | null, folderId: string, open: boolean): string {
  const map = parseFolderOpenMap(raw);
  if (folderId) map[folderId] = open;
  return JSON.stringify(map);
}
