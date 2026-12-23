import type { DubbingProject } from '../types/dubbing.ts';
import { inferCharacterKey } from './avatarStore.ts';
import { createPawsShortProject, PAWS_WARMUP_SHORTS } from './pawsOfPurityTrailerProject.ts';
import {
  applyCastBindingsToCharacters,
  createBlankSeriesTemplateProject,
  SERIES_CATALOG,
  type SeriesCastBinding,
} from './seriesCatalog.ts';

const PAWS = SERIES_CATALOG.find((s) => s.id === 'paws-of-purity')!;
const CHARACTERS = new Set(['ivy', 'mal', 'sox', 'rico', 'mylo', 'shiloh', 'sonya', 'howl']);
const ALIASES: Record<string, string> = { malachi: 'mal', evergreen: 'ivy' };

export interface MeetClip {
  /** The same for the whole crew, so two people cannot create the clip twice. */
  projectId: string;
  episodeCode: string;
  title: string;
  /** Key of the character in the casting roster. */
  characterKey: string;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Recognises "Meet Ivy....mp4", "meet_sox-1080p.mp4", "MeetRico (1).mov" and the other characters. */
export function matchMeetClip(fileName: string): MeetClip | null {
  const words = plain(fileName.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2')).replace(/[^a-z0-9]+/g, ' ');
  const found = /(?:^| )meet ([a-z]{2,20})(?= |$)/.exec(words)?.[1];
  const name = found && (ALIASES[found] ?? found);
  if (!name || !CHARACTERS.has(name)) return null;
  const episodeCode = `MEET-${name.toUpperCase()}`;
  const known = PAWS_WARMUP_SHORTS.find((s) => s.episodeCode === episodeCode);
  return {
    projectId: known?.projectId ?? `paws-of-purity-meet-${name}-pl`,
    episodeCode,
    title: known?.title ?? `Łapy Oczyszczenia — Meet ${name[0].toUpperCase()}${name.slice(1)} (PL)`,
    characterKey: inferCharacterKey(name),
  };
}

/** The same clip, found from a project made earlier. */
export function meetClipOfProject(project: Pick<DubbingProject, 'episodeCode' | 'video'>): MeetClip | null {
  return matchMeetClip((project.episodeCode ?? '').replace('-', ' ')) ?? matchMeetClip(project.video.fileName ?? '');
}

export function meetProjectIdOfYouTube(youtubeId: string): string | undefined {
  return PAWS_WARMUP_SHORTS.find((s) => s.youtubeId === youtubeId)?.projectId;
}

export function createMeetProject(clip: MeetClip, bindings: Record<string, SeriesCastBinding> = {}): DubbingProject {
  const known = PAWS_WARMUP_SHORTS.find((s) => s.episodeCode === clip.episodeCode);
  const base = known
    ? createPawsShortProject(known.episodeCode)
    : { ...createBlankSeriesTemplateProject(PAWS, clip.title), description: '', episodeCode: clip.episodeCode, seasonNumber: 99 };
  return {
    ...base,
    id: clip.projectId,
    title: clip.title,
    characters: applyCastBindingsToCharacters(base.characters, PAWS.characters, bindings),
  };
}

/** "Mój film_final.mp4" -> "Mój film final" */
export function titleFromFileName(fileName: string): string {
  return fileName.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_\s]+/g, ' ').trim() || 'Nowy film';
}

export function isVideoFile(file: { name: string; type: string }): boolean {
  return file.type.startsWith('video/') || (!file.type.startsWith('audio/') && /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(file.name));
}
