/**
 * Built-in catalog of animated series, seasons, episodes, and empty dubbing templates
 * for Haruka studio. All templates start completely clean (no cues/video/SFX) and
 * optionally pre-seed the series' character cast.
 */

import type { DubCharacter, DubbingProject, VideoMediaMeta } from '../types/dubbing.ts';
import { projectPictures } from './projectPicture.ts';

export interface SeriesCharacterSeed {
  key: string;
  name: string;
  role: string;
  color: string;
  avatarEmoji: string;
  demoPitchHz: number;
}

export interface SeriesEpisodeEntry {
  code: string;
  number: number;
  title: string;
  airDate?: string;
  runtimeNote?: string;
  status?: 'released' | 'upcoming';
  youtubeId?: string;
  /** Official episode art (YouTube custom thumb / wiki poster) — used on project cards. */
  posterUrl?: string;
}

export interface SeriesSeasonEntry {
  seasonNumber: number; // 0 = Pilot/Specials, 99 = Shorts
  label: string;
  note?: string;
  episodes: SeriesEpisodeEntry[];
}

export interface SeriesCatalogEntry {
  id: string;
  title: string;
  tagline: string;
  accentColor: string;
  badge: string;
  defaultAltLang: string;
  characters: SeriesCharacterSeed[];
  seasons: SeriesSeasonEntry[];
}

const PAWS_CHARACTERS: SeriesCharacterSeed[] = [
  { key: 'mylo', name: 'Mylo Weathers', role: 'Uczestnik programu Czysta Karta', color: '#e35b64', avatarEmoji: '🐱', demoPitchHz: 195 },
  { key: 'sox', name: 'Sox', role: 'Uczestnik programu Czysta Karta', color: '#ffa94d', avatarEmoji: '🧦', demoPitchHz: 185 },
  { key: 'ivy', name: 'Ivy Evergreen', role: 'Uczestniczka programu Czysta Karta', color: '#63e6be', avatarEmoji: '🌿', demoPitchHz: 240 },
  { key: 'malachi', name: 'Malachi (Mal)', role: 'Jeden z pierwszych · Szuka Shiloh', color: '#74c0fc', avatarEmoji: '🐾', demoPitchHz: 165 },
  { key: 'shiloh', name: 'Shiloh', role: 'Zaginiony przyjaciel Malachiego', color: '#d0bfff', avatarEmoji: '✨', demoPitchHz: 210 },
  { key: 'sonya', name: 'Sonya', role: 'Postać w placówce', color: '#faa2c1', avatarEmoji: '🎀', demoPitchHz: 235 },
  { key: 'rico', name: 'Rico', role: 'Antagonista · Prawa ręka Pana Howla', color: '#ff6b6b', avatarEmoji: '🦝', demoPitchHz: 160 },
  { key: 'mr-howl', name: 'Pan Howl (Mr. Howl)', role: 'Nadzorca programu Czysta Karta', color: '#d8c0c3', avatarEmoji: '👁️', demoPitchHz: 115 },
];

export const SERIES_CATALOG: SeriesCatalogEntry[] = [
  {
    id: 'paws-of-purity',
    title: 'Łapy Oczyszczenia',
    tagline: 'Paws of Purity · Priorytet studia #1 · Indie serial 3D (SleepyKats / Noble) + wyciszony YT',
    accentColor: '#63e6be',
    badge: '#1 Priorytet',
    defaultAltLang: 'en',
    characters: PAWS_CHARACTERS,
    seasons: [
      {
        seasonNumber: 99,
        label: 'Krótkie klipy „Meet” & teasery (~1 min)',
        note: 'Oficjalne krótkie klipy z kanału SleepyKats — idealne na szybki test dubbingu i obsady przed całym 25-minutowym pilotem',
        episodes: [
          { code: 'MEET-IVY', number: 1, title: 'Meet Ivy... (test dubbingu)', airDate: '2026-03-21', runtimeNote: '~1 min', status: 'released', youtubeId: 'CoR7eEG5EUg' },
          { code: 'MEET-MAL', number: 2, title: 'Meet Mal... (test dubbingu)', airDate: '2026-04-11', runtimeNote: '~1 min', status: 'released', youtubeId: 'cB9ZIQB3QNs' },
          { code: 'MEET-SOX', number: 3, title: 'Meet Sox! (test dubbingu)', airDate: '2026-03-29', runtimeNote: '~1 min', status: 'released', youtubeId: 'U6z_6Totfps' },
          { code: 'MEET-RICO', number: 4, title: 'Meet Rico (test dubbingu)', airDate: '2026-03-21', runtimeNote: '~1 min', status: 'released', youtubeId: 'RPJgTE521w0' },
          { code: 'BROADCAST', number: 5, title: 'Broadcast of November 2nd, 2014', airDate: '2026-03-24', status: 'released', youtubeId: 'RM95fUuOVic' },
          { code: 'INTERROGATION', number: 6, title: 'The Interrogation (kontynuacja Meet Rico)', airDate: '2026-04-28', status: 'released', youtubeId: 'P3NqwaP9l-0' },
          { code: 'ORPHANAGE', number: 7, title: 'Welcome to the Orphanage', status: 'released', youtubeId: '_pvvQ8-JWGA' },
          { code: 'BETTER', number: 8, title: 'You Could Be Better', status: 'released', youtubeId: 'tpGdEMd5gCE' },
          { code: 'ATTITUDE', number: 9, title: 'Change Your Attitude', status: 'released', youtubeId: '2avx8PoWbSU' },
        ],
      },
      {
        seasonNumber: 0,
        label: 'Zwiastun & Czołówka (YT)',
        note: 'Wyciszony podgląd YouTube wbudowany prosto w studio — gotowy do podkładania głosów bez pobierania MP4',
        episodes: [
          { code: 'TRAILER', number: 0, title: 'Finałowy zwiastun (Final Trailer)', airDate: '2026-10-25', status: 'released', youtubeId: 'utFLIzgzaZo' },
          { code: 'INTRO', number: 1, title: 'Oficjalna czołówka (Intro)', airDate: '2026-11-08', status: 'released', youtubeId: 'Wc7kwrCIfRs' },
        ],
      },
      {
        seasonNumber: 1,
        label: 'Sezon 1',
        note: 'Planowane ~8 odcinków — dostępny Pilot, odc. 2 w produkcji',
        episodes: [
          { code: 'S01E01', number: 1, title: 'Rozdział 1: Pilot', airDate: '2026-11-08', runtimeNote: '25:38', status: 'released', youtubeId: 'isk2kWKeQBA' },
          { code: 'S01E02', number: 2, title: 'Odcinek 2 (w produkcji — TBA)', status: 'upcoming' },
        ],
      },
    ],
  },
  {
    id: 'calling-all-villains',
    title: 'Wzywam wszystkich złoczyńców',
    tagline: 'Calling All Villains · ZAMination / Glitch · zwiastun i pilot do wgrania MP4',
    accentColor: '#c084fc',
    badge: 'Nowy serial',
    defaultAltLang: 'en',
    characters: [
      { key: 'puzzles', name: 'Mr. Puzzles', role: 'Batch Z · szuka, kim ma być', color: '#fb7185', avatarEmoji: '📺', demoPitchHz: 190 },
      { key: 'wpnz', name: 'Mr. WPNZ', role: 'Batch Z · prawa ręka Puzzlesa', color: '#94a3b8', avatarEmoji: '🔫', demoPitchHz: 125 },
      { key: 'pink-thing', name: 'The Pink Thing', role: 'Batch Z', color: '#f9a8d4', avatarEmoji: '🩷', demoPitchHz: 250 },
      { key: 'lord-general', name: 'Lord General', role: 'Batch Z', color: '#86efac', avatarEmoji: '🪖', demoPitchHz: 140 },
      { key: 'lady-killer', name: 'Lady Killer', role: 'Batch Z', color: '#fda4af', avatarEmoji: '🗡️', demoPitchHz: 220 },
      { key: 'big-bad', name: 'The Big Bad', role: 'Gospodarz turnieju · szuka następcy', color: '#e7e5e4', avatarEmoji: '💀', demoPitchHz: 95 },
    ],
    seasons: [
      {
        seasonNumber: 0,
        label: 'Zwiastun',
        note: 'Wgraj własny MP4 — studio trzyma tu obsadę i pusty projekt',
        episodes: [{
          code: 'TRAILER',
          number: 0,
          title: 'Zwiastun',
          status: 'released',
          posterUrl: 'https://static.wikia.nocookie.net/calling-all-villains/images/7/7f/OfficialTrailer.webp/revision/latest/scale-to-width-down/512?cb=20261024152907',
        }],
      },
      {
        seasonNumber: 1,
        label: 'Sezon 1',
        note: 'Pilot (31 min). Wgraj MP4, gdy będziesz mieć plik.',
        episodes: [
          {
            code: 'S01E01',
            number: 1,
            title: 'Pilot',
            airDate: '2026-10-31',
            runtimeNote: '~31 min',
            status: 'released',
            youtubeId: '3AFJtcP2cp0',
            posterUrl: 'https://static.wikia.nocookie.net/calling-all-villains/images/b/bd/Thumbnail2_final_mar.png/revision/latest/scale-to-width-down/512?cb=20261031211116',
          },
        ],
      },
    ],
  },
  {
    id: 'gameoverse',
    title: 'Gameoverse',
    tagline: 'GAMEOVERSE · Glitch / RubberRoss · zwiastun i pilot do wgrania MP4',
    accentColor: '#22d3ee',
    badge: 'Glitch',
    defaultAltLang: 'en',
    characters: [
      { key: 'kit', name: 'Kit Bodega', role: 'Agentka Farcade · ratuje światy gier, zanim bohater wygra', color: '#fb7185', avatarEmoji: '🐱', demoPitchHz: 230 },
      { key: 'kaboodle', name: 'Kaboodle', role: 'Robot · kombinezon i partner Kit', color: '#94a3b8', avatarEmoji: '🤖', demoPitchHz: 130 },
      { key: 'gobbles', name: 'Gobbles', role: 'Learnosaurus · uratowany z własnej gry', color: '#4ade80', avatarEmoji: '🦖', demoPitchHz: 150 },
      { key: 'flappers', name: 'Flappers', role: 'Bohater gry · super delfin', color: '#38bdf8', avatarEmoji: '🐬', demoPitchHz: 200 },
      { key: 'snappers', name: 'Snappers', role: 'Czarny charakter świata Flappersa', color: '#f97316', avatarEmoji: '🦈', demoPitchHz: 110 },
      { key: 'fold', name: 'Fold', role: 'Agent Syntax', color: '#a78bfa', avatarEmoji: '📁', demoPitchHz: 175 },
    ],
    seasons: [
      {
        seasonNumber: 0,
        label: 'Zwiastun',
        note: 'Wgraj własny MP4 — studio trzyma tu obsadę i pusty projekt',
        episodes: [{
          code: 'TRAILER',
          number: 0,
          title: 'Zwiastun',
          status: 'released',
          youtubeId: 'V2Gx9icNQiA',
          posterUrl: 'https://static.wikia.nocookie.net/gameoverse/images/e/e0/TeaserThumbnail.jpg/revision/latest/scale-to-width-down/512?cb=20260315084345',
        }],
      },
      {
        seasonNumber: 1,
        label: 'Sezon 1',
        note: 'Pilot (~32 min). Wgraj MP4, gdy będziesz mieć plik.',
        episodes: [
          {
            code: 'S01E01',
            number: 1,
            title: 'Pilot',
            airDate: '2026-05-15',
            runtimeNote: '~32 min',
            status: 'released',
            posterUrl: 'https://static.wikia.nocookie.net/gameoverse/images/e/ee/Gameoverse_Pilot_thumbnail_with_Logo.jpg/revision/latest/scale-to-width-down/512?cb=20260515191809',
          },
        ],
      },
    ],
  },
];

function buildCharacters(seeds: readonly SeriesCharacterSeed[]): DubCharacter[] {
  return seeds.map((c, idx) => ({
    id: `${c.key}-${idx + 1}`,
    name: c.name,
    role: c.role,
    color: c.color,
    avatarEmoji: c.avatarEmoji,
    demoPitchHz: c.demoPitchHz,
    muted: false,
    solo: false,
    volume: 1.0,
    pan: 0,
    armed: idx === 0,
  }));
}

function makeEmptyProjectBase(params: {
  title: string;
  description: string;
  altLanguageCode: string;
  seriesId?: string;
  seriesTitle?: string;
  seasonNumber?: number;
  episodeCode?: string;
  episodeTitle?: string;
  youtubeId?: string;
  youtubeTitle?: string;
  characters: DubCharacter[];
}): DubbingProject {
  const now = Date.now();
  return {
    id: `tpl-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: params.title,
    description: params.description,
    seriesId: params.seriesId,
    seriesTitle: params.seriesTitle,
    seasonNumber: params.seasonNumber,
    episodeCode: params.episodeCode,
    episodeTitle: params.episodeTitle,
    fps: 30,
    aspectRatio: '16:9',
    durationSec: 30,
    subtitleStyle: 'classic',
    showSpeakerInSubs: true,
    showSafeZones: false,
    altLanguageCode: params.altLanguageCode,
    targetLufs: -14,
    demoAudioEnabled: false,
    masterGain: 1.0,
    video: params.youtubeId
      ? {
          youtubeId: params.youtubeId,
          youtubeTitle: params.youtubeTitle ?? params.title,
          youtubeMuted: true,
        }
      : {},
    originalAudio: {
      volume: 0.8,
      muted: false,
      solo: false,
      vocalCut: false,
      duckUnderDub: true,
      duckAmountDb: 14,
    },
    music: {
      id: 'none',
      volume: 0.3,
      muted: false,
      solo: false,
      duckingEnabled: true,
      duckAmountDb: 18,
      duckAttackSec: 0.12,
      duckReleaseSec: 0.4,
      loop: true,
      offsetSec: 0,
    },
    characters: params.characters,
    cues: [],
    sfxClips: [],
    markers: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** Creates an empty dubbing project template for a specific episode. */
export function createEpisodeTemplateProject(
  series: SeriesCatalogEntry,
  season: SeriesSeasonEntry,
  episode: SeriesEpisodeEntry,
  opts: { includeCast?: boolean; castBindings?: Record<string, SeriesCastBinding> } = {}
): DubbingProject {
  const includeCast = opts.includeCast !== false;
  const metaParts = [
    `${series.title} · ${season.label} · ${episode.code}`,
    episode.airDate ? `Premiera: ${episode.airDate}` : '',
    episode.runtimeNote ? `Czas: ${episode.runtimeNote}` : '',
  ].filter(Boolean);

  return makeEmptyProjectBase({
    title: `${series.title} — ${episode.code}: ${episode.title}`,
    description: metaParts.join(' · '),
    altLanguageCode: series.defaultAltLang,
    seriesId: series.id,
    seriesTitle: series.title,
    seasonNumber: season.seasonNumber,
    episodeCode: episode.code,
    episodeTitle: episode.title,
    youtubeId: episode.youtubeId,
    youtubeTitle: `${series.title} — ${episode.title}`,
    characters: includeCast ? applyCastBindingsToCharacters(buildCharacters(series.characters), series.characters, opts.castBindings) : [],
  });
}

/** Creates a blank scene/custom template scoped to a series (e.g. trailer, clip, upcoming episode). */
export function createBlankSeriesTemplateProject(
  series: SeriesCatalogEntry,
  customSubtitle = 'Pusty szablon',
  opts: { includeCast?: boolean; castBindings?: Record<string, SeriesCastBinding> } = {}
): DubbingProject {
  const includeCast = opts.includeCast !== false;
  return makeEmptyProjectBase({
    title: `${series.title} — ${customSubtitle}`,
    description: `Pusty szablon projektu dla serialu ${series.title}. Wgraj wideo i uruchom Auto-napisy.`,
    altLanguageCode: series.defaultAltLang,
    seriesId: series.id,
    seriesTitle: series.title,
    characters: includeCast ? applyCastBindingsToCharacters(buildCharacters(series.characters), series.characters, opts.castBindings) : [],
  });
}

// ─── Custom Series, Fixed Cast Bindings & Team Episode Reservations ──────────

export type EpisodeProductionStage = 'empty' | 'translate' | 'record' | 'mix' | 'done';

export interface EpisodeTeamMeta {
  stage: EpisodeProductionStage;
  assignee?: string;
  note?: string;
  updatedBy?: string;
  updatedAt?: number;
}

export interface SeriesCastBinding {
  actorName: string;
  avatarUrl?: string;
}

export interface CatalogTeamState {
  customSeries: SeriesCatalogEntry[];
  castBindings: Record<string, Record<string, SeriesCastBinding>>;
  episodeMeta: Record<string, EpisodeTeamMeta>;
}

export const EPISODE_STAGE_META: Record<EpisodeProductionStage, { label: string; cls: string }> = {
  empty: { label: 'Pusty', cls: 'border-overlay/[0.12] bg-overlay/[0.04] text-[var(--text-secondary)]' },
  translate: { label: 'Tłumaczenie', cls: 'border-sky-500/45 bg-sky-500/15 text-sky-200' },
  record: { label: 'Nagrania', cls: 'border-amber-500/45 bg-amber-500/15 text-amber-200' },
  mix: { label: 'Miks', cls: 'border-violet-500/45 bg-violet-500/15 text-violet-200' },
  done: { label: 'Gotowe', cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200' },
};

const CATALOG_STATE_STORAGE_KEY = 'haraka_catalog_team_state_v1';

export function makeEpisodeMetaKey(seriesId: string, episodeCode: string): string {
  return `${seriesId.trim().toLowerCase()}:${episodeCode.trim().toUpperCase()}`;
}

/** Built-in episode row for a series + code (TRAILER, S01E01, …). */
export function findCatalogEpisode(
  seriesId?: string | null,
  episodeCode?: string | null,
): SeriesEpisodeEntry | undefined {
  if (!seriesId || !episodeCode) return undefined;
  const series = SERIES_CATALOG.find((s) => s.id === seriesId);
  if (!series) return undefined;
  const code = episodeCode.trim().toUpperCase();
  for (const season of series.seasons) {
    const ep = season.episodes.find((e) => e.code.toUpperCase() === code);
    if (ep) return ep;
  }
  return undefined;
}

/** Card art for a project row or an empty folder slot — official cover first, never a random MP4 frame. */
export function picturesForEpisode(
  seriesId?: string | null,
  episodeCode?: string | null,
  video?: VideoMediaMeta,
): string[] {
  return projectPictures(video, findCatalogEpisode(seriesId, episodeCode));
}

export function applyCastBindingsToCharacters(
  chars: DubCharacter[],
  seeds: readonly SeriesCharacterSeed[],
  bindings?: Record<string, SeriesCastBinding>
): DubCharacter[] {
  if (!bindings) return chars;
  return chars.map((ch, idx) => {
    const key = seeds[idx]?.key;
    const binding = key ? bindings[key] : undefined;
    if (!binding) return ch;
    return {
      ...ch,
      ...(binding.actorName?.trim() ? { actorName: binding.actorName.trim() } : {}),
      ...(binding.avatarUrl ? { avatarUrl: binding.avatarUrl } : {}),
    };
  });
}

/**
 * Merges built-in catalog series with team-added custom series, extra seasons,
 * extra episodes, and extra characters stored in `haraka_room_catalog_state`.
 */
export function mergeSeriesCatalogs(
  builtIn: readonly SeriesCatalogEntry[],
  custom: readonly SeriesCatalogEntry[]
): SeriesCatalogEntry[] {
  const byId = new Map<string, SeriesCatalogEntry>();
  for (const s of builtIn) {
    byId.set(s.id, {
      ...s,
      characters: s.characters.map((c) => ({ ...c })),
      seasons: s.seasons.map((se) => ({
        ...se,
        episodes: se.episodes.map((ep) => ({ ...ep })),
      })),
    });
  }

  for (const cs of custom) {
    if (!cs || !cs.id) continue;
    const existing = byId.get(cs.id);
    if (!existing) {
      byId.set(cs.id, {
        ...cs,
        characters: (cs.characters ?? []).map((c) => ({ ...c })),
        seasons: (cs.seasons ?? []).map((se) => ({
          ...se,
          episodes: (se.episodes ?? []).map((ep) => ({ ...ep })),
        })),
      });
      continue;
    }

    // Merge extra characters by key
    const charKeys = new Set(existing.characters.map((c) => c.key));
    for (const c of cs.characters ?? []) {
      if (!charKeys.has(c.key)) {
        existing.characters.push({ ...c });
        charKeys.add(c.key);
      }
    }

    // Merge extra seasons and episodes by seasonNumber / episode code
    for (const cSeason of cs.seasons ?? []) {
      const targetSeason = existing.seasons.find((s) => s.seasonNumber === cSeason.seasonNumber);
      if (!targetSeason) {
        existing.seasons.push({
          ...cSeason,
          episodes: (cSeason.episodes ?? []).map((ep) => ({ ...ep })),
        });
      } else {
        const epCodes = new Set(targetSeason.episodes.map((e) => e.code.toUpperCase()));
        for (const ep of cSeason.episodes ?? []) {
          if (!epCodes.has(ep.code.toUpperCase())) {
            targetSeason.episodes.push({ ...ep });
            epCodes.add(ep.code.toUpperCase());
          }
        }
      }
    }
  }

  return Array.from(byId.values());
}

export function loadLocalCatalogState(): CatalogTeamState {
  try {
    const raw = localStorage.getItem(CATALOG_STATE_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<CatalogTeamState>;
      return {
        customSeries: Array.isArray(p.customSeries) ? p.customSeries : [],
        castBindings: p.castBindings && typeof p.castBindings === 'object' ? p.castBindings : {},
        episodeMeta: p.episodeMeta && typeof p.episodeMeta === 'object' ? p.episodeMeta : {},
      };
    }
  } catch {
    /* ignore */
  }
  return { customSeries: [], castBindings: {}, episodeMeta: {} };
}

export function saveLocalCatalogState(state: CatalogTeamState): void {
  try {
    localStorage.setItem(CATALOG_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}
