/**
 * Built-in catalog of animated series, seasons, episodes, and empty dubbing templates
 * for Haruka studio. All templates start completely clean (no cues/video/SFX) and
 * optionally pre-seed the series' character cast.
 */

import type { DubCharacter, DubbingProject, VoicePresetId } from '../types/dubbing.ts';
import { HAZBIN_ROSTER } from './hazbinRoster.ts';

export interface SeriesCharacterSeed {
  key: string;
  name: string;
  role: string;
  color: string;
  avatarEmoji: string;
  defaultVoicePreset: VoicePresetId;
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

const HAZBIN_CHARACTERS: SeriesCharacterSeed[] = HAZBIN_ROSTER.map((t) => ({
  key: t.key,
  name: t.name,
  role: t.role,
  color: t.color,
  avatarEmoji: t.avatarEmoji,
  defaultVoicePreset: t.defaultVoicePreset,
  demoPitchHz: Math.round((t.expectedF0Hz[0] + t.expectedF0Hz[1]) / 2),
}));

const HELLUVA_CHARACTERS: SeriesCharacterSeed[] = [
  { key: 'blitzo', name: 'Blitzø', role: 'Szef I.M.P. · Główny bohater', color: '#e35b64', avatarEmoji: '🦎', defaultVoicePreset: 'buddy', demoPitchHz: 170 },
  { key: 'moxxie', name: 'Moxxie', role: 'Specjalista od broni · Analityk I.M.P.', color: '#f06595', avatarEmoji: '🎯', defaultVoicePreset: 'clean', demoPitchHz: 185 },
  { key: 'millie', name: 'Millie', role: 'Wojowniczka I.M.P. · Serce zespołu', color: '#ff8787', avatarEmoji: '🪓', defaultVoicePreset: 'studio_pro', demoPitchHz: 235 },
  { key: 'loona', name: 'Loona', role: 'Recepcjonistka I.M.P. · Hellhound', color: '#b197fc', avatarEmoji: '🐺', defaultVoicePreset: 'clean', demoPitchHz: 195 },
  { key: 'stolas', name: 'Stolas', role: 'Książę Goetia · Ojciec Octavii', color: '#74c0fc', avatarEmoji: '🦉', defaultVoicePreset: 'studio_pro', demoPitchHz: 150 },
  { key: 'octavia', name: 'Octavia', role: 'Córka Stolasa', color: '#d0bfff', avatarEmoji: '🌙', defaultVoicePreset: 'clean', demoPitchHz: 225 },
  { key: 'fizzarolli', name: 'Fizzarolli', role: 'Gwiazda estrady · Przyjaciel Blitzø', color: '#63e6be', avatarEmoji: '🤡', defaultVoicePreset: 'buddy', demoPitchHz: 195 },
  { key: 'verosika', name: 'Verosika Mayday', role: 'Gwiazda pop · Rywalka Blitzø', color: '#faa2c1', avatarEmoji: '💋', defaultVoicePreset: 'studio_pro', demoPitchHz: 230 },
  { key: 'striker', name: 'Striker', role: 'Najemnik · Kowboj', color: '#ffa94d', avatarEmoji: '🐍', defaultVoicePreset: 'boss', demoPitchHz: 120 },
  { key: 'stella', name: 'Stella', role: 'Żona Stolasa · Arystokratka Goetia', color: '#f8f0fc', avatarEmoji: '🦢', defaultVoicePreset: 'clean', demoPitchHz: 245 },
  { key: 'asmodeus', name: 'Asmodeus (Ozzie)', role: 'Władca Kręgu Pożądania', color: '#a5d8ff', avatarEmoji: '🔥', defaultVoicePreset: 'boss', demoPitchHz: 112 },
];

const PAWS_CHARACTERS: SeriesCharacterSeed[] = [
  { key: 'mylo', name: 'Mylo Weathers', role: 'Uczestnik programu Czysta Karta', color: '#e35b64', avatarEmoji: '🐱', defaultVoicePreset: 'clean', demoPitchHz: 195 },
  { key: 'sox', name: 'Sox', role: 'Uczestnik programu Czysta Karta', color: '#ffa94d', avatarEmoji: '🧦', defaultVoicePreset: 'buddy', demoPitchHz: 185 },
  { key: 'ivy', name: 'Ivy Evergreen', role: 'Uczestniczka programu Czysta Karta', color: '#63e6be', avatarEmoji: '🌿', defaultVoicePreset: 'clean', demoPitchHz: 240 },
  { key: 'malachi', name: 'Malachi (Mal)', role: 'Jeden z pierwszych · Szuka Shiloh', color: '#74c0fc', avatarEmoji: '🐾', defaultVoicePreset: 'studio_pro', demoPitchHz: 165 },
  { key: 'shiloh', name: 'Shiloh', role: 'Zaginiony przyjaciel Malachiego', color: '#d0bfff', avatarEmoji: '✨', defaultVoicePreset: 'clean', demoPitchHz: 210 },
  { key: 'sonya', name: 'Sonya', role: 'Postać w placówce', color: '#faa2c1', avatarEmoji: '🎀', defaultVoicePreset: 'clean', demoPitchHz: 235 },
  { key: 'rico', name: 'Rico', role: 'Antagonista · Prawa ręka Pana Howla', color: '#ff6b6b', avatarEmoji: '🦝', defaultVoicePreset: 'radio', demoPitchHz: 160 },
  { key: 'mr-howl', name: 'Pan Howl (Mr. Howl)', role: 'Nadzorca programu Czysta Karta', color: '#d8c0c3', avatarEmoji: '👁️', defaultVoicePreset: 'boss', demoPitchHz: 115 },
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
    id: 'hazbin-hotel',
    title: 'Hotel Hazbin',
    tagline: 'Hazbin Hotel · Sezon 1 (8 odcinków) + Pilot · gotowa obsada z bazy castingu',
    accentColor: '#e35b64',
    badge: 'Sezon 1 + Pilot',
    defaultAltLang: 'en',
    characters: HAZBIN_CHARACTERS,
    seasons: [
      {
        seasonNumber: 1,
        label: 'Sezon 1',
        note: '8 odcinków (Amazon Prime Video, 2024)',
        episodes: [
          { code: 'S01E01', number: 1, title: 'Overture', airDate: '2024-01-19', runtimeNote: '25 min', status: 'released' },
          { code: 'S01E02', number: 2, title: 'Radio Killed the Video Star', airDate: '2024-01-19', runtimeNote: '25 min', status: 'released' },
          { code: 'S01E03', number: 3, title: 'Scrambled Eggs', airDate: '2024-01-19', runtimeNote: '24 min', status: 'released' },
          { code: 'S01E04', number: 4, title: 'Masquerade', airDate: '2024-01-19', runtimeNote: '24 min', status: 'released' },
          { code: 'S01E05', number: 5, title: 'Dad Beat Dad', airDate: '2024-01-26', runtimeNote: '25 min', status: 'released' },
          { code: 'S01E06', number: 6, title: 'Welcome to Heaven', airDate: '2024-01-26', runtimeNote: '25 min', status: 'released' },
          { code: 'S01E07', number: 7, title: 'Hello Rosie!', airDate: '2024-02-02', runtimeNote: '25 min', status: 'released' },
          { code: 'S01E08', number: 8, title: 'The Show Must Go On', airDate: '2024-02-02', runtimeNote: '25 min', status: 'released' },
        ],
      },
      {
        seasonNumber: 0,
        label: 'Pilot',
        note: 'Odcinek pilotażowy YouTube (2019)',
        episodes: [
          { code: 'Pilot', number: 0, title: "That's Entertainment (Welcome to the Hazbin Hotel)", airDate: '2019-10-28', runtimeNote: '32 min', status: 'released' },
        ],
      },
    ],
  },
  {
    id: 'helluva-boss',
    title: 'Piekielny Szef',
    tagline: 'Helluva Boss · Piloty, Sezony 1–3 (Cz. 1) oraz 14 krótkich odcinków',
    accentColor: '#c93b44',
    badge: 'S1–S3 + Shorts',
    defaultAltLang: 'en',
    characters: HELLUVA_CHARACTERS,
    seasons: [
      {
        seasonNumber: 1,
        label: 'Sezon 1',
        note: '8 odcinków (2020–2023)',
        episodes: [
          { code: 'S01E01', number: 1, title: 'Murder Family', airDate: '2020-10-31', status: 'released' },
          { code: 'S01E02', number: 2, title: 'Loo Loo Land', airDate: '2020-12-09', status: 'released' },
          { code: 'S01E03', number: 3, title: 'Spring Broken', airDate: '2021-01-31', status: 'released' },
          { code: 'S01E04', number: 4, title: 'C.H.E.R.U.B', airDate: '2021-03-14', status: 'released' },
          { code: 'S01E05', number: 5, title: 'The Harvest Moon Festival', airDate: '2021-05-01', status: 'released' },
          { code: 'S01E06', number: 6, title: 'Truth Seekers', airDate: '2021-08-21', status: 'released' },
          { code: 'S01E07', number: 7, title: "OZZIE'S", airDate: '2021-10-31', status: 'released' },
          { code: 'S01E08', number: 8, title: 'QUEEN BEE', airDate: '2023-06-24', status: 'released' },
        ],
      },
      {
        seasonNumber: 2,
        label: 'Sezon 2',
        note: '12 odcinków (2022–2024)',
        episodes: [
          { code: 'S02E01', number: 1, title: 'The Circus', airDate: '2022-07-30', status: 'released' },
          { code: 'S02E02', number: 2, title: 'Seeing Stars', airDate: '2022-10-19', status: 'released' },
          { code: 'S02E03', number: 3, title: 'Exes and Oohs', airDate: '2023-03-11', status: 'released' },
          { code: 'S02E04', number: 4, title: 'Western Energy', airDate: '2023-05-20', status: 'released' },
          { code: 'S02E05', number: 5, title: 'Unhappy Campers', airDate: '2023-07-08', status: 'released' },
          { code: 'S02E06', number: 6, title: 'Oops', airDate: '2023-09-09', status: 'released' },
          { code: 'S02E07', number: 7, title: "Mammon's Magnificent Musical Mid-Season Special (ft. Fizzarolli)", airDate: '2023-10-29', status: 'released' },
          { code: 'S02E08', number: 8, title: 'The Full Moon', airDate: '2024-05-31', status: 'released' },
          { code: 'S02E09', number: 9, title: 'Apology Tour', airDate: '2024-06-22', status: 'released' },
          { code: 'S02E10', number: 10, title: 'Ghostfuckers', airDate: '2024-10-31', status: 'released' },
          { code: 'S02E11', number: 11, title: 'Mastermind', airDate: '2024-11-29', status: 'released' },
          { code: 'S02E12', number: 12, title: 'Sinsmas', airDate: '2024-12-21', status: 'released' },
        ],
      },
      {
        seasonNumber: 3,
        label: 'Sezon 3',
        note: 'Część 1 wydana (7 odcinków, paź 2026) · Cz. 2 zapowiedziana na 2027',
        episodes: [
          { code: 'S03E01', number: 1, title: 'Turtle Emoji', airDate: '2026-10-14', status: 'released' },
          { code: 'S03E02', number: 2, title: 'Bad Reputation', airDate: '2026-10-14', status: 'released' },
          { code: 'S03E03', number: 3, title: 'Gimpy Gimpy', airDate: '2026-10-14', status: 'released' },
          { code: 'S03E04', number: 4, title: 'A Trial of Errors', airDate: '2026-10-21', status: 'released' },
          { code: 'S03E05', number: 5, title: 'The Auction', airDate: '2026-10-21', status: 'released' },
          { code: 'S03E06', number: 6, title: 'Return to Loo Loo Land', airDate: '2026-10-28', status: 'released' },
          { code: 'S03E07', number: 7, title: 'YES/NO', airDate: '2026-10-28', status: 'released' },
          { code: 'S03E08', number: 8, title: 'Część 2 — Odcinek 8 (TBA 2027)', status: 'upcoming' },
        ],
      },
      {
        seasonNumber: 0,
        label: 'Piloty',
        note: 'Oryginalny pilot (2019) i odnowiony Mission: Zero (2025)',
        episodes: [
          { code: 'Pilot', number: 0, title: 'Pilot', airDate: '2019-11-25', status: 'released' },
          { code: 'S00E02', number: 1, title: 'Mission: Zero', airDate: '2025-09-10', status: 'released' },
        ],
      },
      {
        seasonNumber: 99,
        label: 'Shorts',
        note: '14 krótkometrażowych Helluva Shorts (2024–2026)',
        episodes: [
          { code: 'SH01', number: 1, title: "Hell's Belles", status: 'released' },
          { code: 'SH02', number: 2, title: 'Mission: Antarctica', status: 'released' },
          { code: 'SH03', number: 3, title: 'Mission: Weeaboo-boo', status: 'released' },
          { code: 'SH04', number: 4, title: 'Mission: Chupacabras', airDate: '2024-09-29', status: 'released' },
          { code: 'SH05', number: 5, title: 'Mission: Orphan Time', airDate: '2025-06-28', status: 'released' },
          { code: 'SH06', number: 6, title: 'Mission: Bad Drivezo', airDate: '2025-08-02', status: 'released' },
          { code: 'SH07', number: 7, title: 'Mission: Whacked Off', airDate: '2025-09-06', status: 'released' },
          { code: 'SH08', number: 8, title: 'Mission: Big Boss', airDate: '2026-02-07', status: 'released' },
          { code: 'SH09', number: 9, title: 'Mission: Bigfoot', airDate: '2026-03-07', status: 'released' },
          { code: 'SH10', number: 10, title: "Mission: It's Chaz Funeral", airDate: '2026-04-01', status: 'released' },
          { code: 'SH11', number: 11, title: "Barbie's Bad Day", airDate: '2026-04-25', status: 'released' },
          { code: 'SH12', number: 12, title: 'IMP Training Video', airDate: '2026-06-13', status: 'released' },
          { code: 'SH13', number: 13, title: 'Mission: Book Report', airDate: '2026-07-11', status: 'released' },
          { code: 'SH14', number: 14, title: 'The Princess & the Pupper', airDate: '2026-10-03', status: 'released' },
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
    defaultVoicePreset: c.defaultVoicePreset,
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
    showAdrStreamer: true,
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

/** Finds an already created project matching a catalog episode (prevents duplicate clicks). */
export function findExistingProjectForEpisode(
  projects: readonly DubbingProject[],
  seriesId: string,
  episodeCode: string
): DubbingProject | null {
  const cleanSeries = seriesId.toLowerCase();
  const cleanCode = episodeCode.toUpperCase();
  return (
    projects.find(
      (p) => (p.seriesId ?? '').toLowerCase() === cleanSeries && (p.episodeCode ?? '').toUpperCase() === cleanCode
    ) ?? null
  );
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
  defaultVoicePreset?: VoicePresetId;
  avatarUrl?: string;
}

export interface CatalogTeamState {
  customSeries: SeriesCatalogEntry[];
  castBindings: Record<string, Record<string, SeriesCastBinding>>;
  episodeMeta: Record<string, EpisodeTeamMeta>;
}

export const EPISODE_STAGE_META: Record<EpisodeProductionStage, { label: string; cls: string }> = {
  empty: { label: 'Pusty', cls: 'border-white/[0.1] bg-white/[0.04] text-[#cbb0b5]' },
  translate: { label: 'Tłumaczenie', cls: 'border-sky-500/45 bg-sky-500/15 text-sky-200' },
  record: { label: 'Nagrania', cls: 'border-amber-500/45 bg-amber-500/15 text-amber-200' },
  mix: { label: 'Miks', cls: 'border-violet-500/45 bg-violet-500/15 text-violet-200' },
  done: { label: 'Gotowe', cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200' },
};

const CATALOG_STATE_STORAGE_KEY = 'haraka_catalog_team_state_v1';

export function makeEpisodeMetaKey(seriesId: string, episodeCode: string): string {
  return `${seriesId.trim().toLowerCase()}:${episodeCode.trim().toUpperCase()}`;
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
      ...(binding.defaultVoicePreset ? { defaultVoicePreset: binding.defaultVoicePreset } : {}),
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
