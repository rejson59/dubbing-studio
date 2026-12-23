import React, { useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clapperboard,
  Cloud,
  Copy,
  ImagePlus,
  Link2,
  FolderOpen,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type { CollabSession, DubbingProject, VoicePresetId } from '../types/dubbing';
import { VOICE_PRESETS } from '../lib/voicePresets';
import { CharacterAvatar } from './CharacterAvatar';
import { compressAvatarFileToDataUrl, isValidAvatarUrl } from '../lib/avatarStore';
import { buildSeriesDiscordSummary } from '../lib/discordSummary';
import { DiscordBotModal } from './DiscordBotModal';
import type { RoomProjectSummary } from '../lib/collabClient';
import {
  EPISODE_STAGE_META,
  findExistingProjectForEpisode,
  makeEpisodeMetaKey,
  type CatalogTeamState,
  type EpisodeProductionStage,
  type EpisodeTeamMeta,
  type SeriesCatalogEntry,
  type SeriesCastBinding,
  type SeriesCharacterSeed,
  type SeriesEpisodeEntry,
  type SeriesSeasonEntry,
} from '../lib/seriesCatalog';

interface SeriesCatalogViewProps {
  catalog: SeriesCatalogEntry[];
  catalogState: CatalogTeamState;
  localProjects: DubbingProject[];
  cloudProjects: RoomProjectSummary[];
  collabSession: CollabSession | null;
  cloudSyncing?: boolean;
  onRefreshCloud: () => void;
  onUpdateCatalogState: (updater: (prev: CatalogTeamState) => CatalogTeamState) => void;
  onOpenLocalProject: (projectId: string) => void;
  onOpenCloudProject: (projectId: string) => void;
  onOpenStartEpisode: (series: SeriesCatalogEntry, season: SeriesSeasonEntry, episode: SeriesEpisodeEntry) => void;
  onCreateBlankSeasonTemplate: (series: SeriesCatalogEntry, season: SeriesSeasonEntry, castBindings: Record<string, SeriesCastBinding>) => void;
  onOpenProjectsModal: () => void;
  onNotify?: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
}

export const SeriesCatalogView: React.FC<SeriesCatalogViewProps> = ({
  catalog,
  catalogState,
  localProjects,
  cloudProjects,
  collabSession,
  cloudSyncing = false,
  onRefreshCloud,
  onUpdateCatalogState,
  onOpenLocalProject,
  onOpenCloudProject,
  onOpenStartEpisode,
  onCreateBlankSeasonTemplate,
  onOpenProjectsModal,
  onNotify,
}) => {
  const avatarFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const avatarTargetRef = React.useRef<{ seriesId: string; charKey: string } | null>(null);
  const [urlEditKey, setUrlEditKey] = useState<string | null>(null);
  const [urlDraft, setUrlDraft] = useState('');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(catalog[0]?.id ?? '');
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(catalog[0]?.seasons[0]?.seasonNumber ?? 1);
  const [subTab, setSubTab] = useState<'episodes' | 'cast'>('episodes');
  const [discordBotOpen, setDiscordBotOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | EpisodeProductionStage | 'mine'>('all');

  // Inline creation forms
  const [addingSeries, setAddingSeries] = useState(false);
  const [newSeriesTitle, setNewSeriesTitle] = useState('');
  const [newSeriesTagline, setNewSeriesTagline] = useState('');

  const [addingSeason, setAddingSeason] = useState(false);
  const [newSeasonLabel, setNewSeasonLabel] = useState('');

  const [addingEpisode, setAddingEpisode] = useState(false);
  const [newEpCode, setNewEpCode] = useState('');
  const [newEpTitle, setNewEpTitle] = useState('');
  const [newEpDate, setNewEpDate] = useState('');
  const [newEpRuntime, setNewEpRuntime] = useState('24 min');

  const [newCharName, setNewCharName] = useState('');
  const [castSearchQuery, setCastSearchQuery] = useState('');
  const [newCharEmoji, setNewCharEmoji] = useState('🎭');
  const [newCharRole, setNewCharRole] = useState('');

  const myNick = collabSession?.nickname?.trim() ?? '';
  const activeSeries = catalog.find((s) => s.id === selectedSeriesId) ?? catalog[0];
  const activeSeason =
    activeSeries?.seasons.find((s) => s.seasonNumber === selectedSeasonNum) ?? activeSeries?.seasons[0];

  const seriesBindings = activeSeries ? catalogState.castBindings[activeSeries.id] ?? {} : {};

  const filteredEpisodes = useMemo(() => {
    if (!activeSeries || !activeSeason) return [];
    const q = query.trim().toLowerCase();
    return activeSeason.episodes.filter((ep) => {
      if (q && !ep.title.toLowerCase().includes(q) && !ep.code.toLowerCase().includes(q)) return false;
      const metaKey = makeEpisodeMetaKey(activeSeries.id, ep.code);
      const meta = catalogState.episodeMeta[metaKey];
      const stage: EpisodeProductionStage = meta?.stage ?? 'empty';
      if (stageFilter === 'mine') {
        return Boolean(myNick) && (meta?.assignee ?? '').toLowerCase() === myNick.toLowerCase();
      }
      if (stageFilter !== 'all' && stage !== stageFilter) return false;
      return true;
    });
  }, [activeSeries, activeSeason, query, stageFilter, catalogState.episodeMeta, myNick]);

  const ensureCustomSeriesEntry = (prev: CatalogTeamState, target: SeriesCatalogEntry): SeriesCatalogEntry[] => {
    const exists = prev.customSeries.some((s) => s.id === target.id);
    if (exists) {
      return prev.customSeries.map((s) => ({
        ...s,
        characters: s.characters.map((c) => ({ ...c })),
        seasons: s.seasons.map((se) => ({ ...se, episodes: se.episodes.map((ep) => ({ ...ep })) })),
      }));
    }
    return [
      ...prev.customSeries,
      {
        id: target.id,
        title: target.title,
        tagline: target.tagline,
        accentColor: target.accentColor,
        badge: target.badge,
        defaultAltLang: target.defaultAltLang,
        characters: [],
        seasons: [],
      },
    ];
  };

  const handleAddSeries = () => {
    const title = newSeriesTitle.trim();
    if (!title) return;
    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `seria-${Date.now().toString(36)}`;
    const newEntry: SeriesCatalogEntry = {
      id: catalog.some((s) => s.id === slug) ? `${slug}-${Date.now().toString(36).slice(-4)}` : slug,
      title,
      tagline: newSeriesTagline.trim() || 'Własny serial ekipy Haraka Studio',
      accentColor: '#e35b64',
      badge: 'Własny',
      defaultAltLang: 'en',
      characters: [],
      seasons: [{ seasonNumber: 1, label: 'Sezon 1', episodes: [] }],
    };
    onUpdateCatalogState((prev) => ({
      ...prev,
      customSeries: [...prev.customSeries, newEntry],
    }));
    setSelectedSeriesId(newEntry.id);
    setSelectedSeasonNum(1);
    setNewSeriesTitle('');
    setNewSeriesTagline('');
    setAddingSeries(false);
  };

  const handleAddSeason = () => {
    if (!activeSeries) return;
    const label = newSeasonLabel.trim();
    if (!label) return;
    const maxNum = activeSeries.seasons.reduce(
      (m, s) => (s.seasonNumber < 90 && s.seasonNumber > m ? s.seasonNumber : m),
      0
    );
    const nextNum = maxNum + 1;
    onUpdateCatalogState((prev) => {
      const list = ensureCustomSeriesEntry(prev, activeSeries);
      const target = list.find((s) => s.id === activeSeries.id)!;
      target.seasons.push({ seasonNumber: nextNum, label, episodes: [] });
      return { ...prev, customSeries: list };
    });
    setSelectedSeasonNum(nextNum);
    setNewSeasonLabel('');
    setAddingSeason(false);
  };

  const handleAddEpisode = () => {
    if (!activeSeries || !activeSeason) return;
    const title = newEpTitle.trim();
    if (!title) return;
    const nextIdx = activeSeason.episodes.length + 1;
    const sPrefix =
      activeSeason.seasonNumber === 0
        ? 'P'
        : activeSeason.seasonNumber === 99
        ? 'SH'
        : `S${String(activeSeason.seasonNumber).padStart(2, '0')}E`;
    const code = (newEpCode.trim() || `${sPrefix}${String(nextIdx).padStart(2, '0')}`).toUpperCase();
    const ep: SeriesEpisodeEntry = {
      code,
      number: nextIdx,
      title,
      airDate: newEpDate.trim() || undefined,
      runtimeNote: newEpRuntime.trim() || undefined,
      status: 'released',
    };
    onUpdateCatalogState((prev) => {
      const list = ensureCustomSeriesEntry(prev, activeSeries);
      const target = list.find((s) => s.id === activeSeries.id)!;
      let targetSeason = target.seasons.find((s) => s.seasonNumber === activeSeason.seasonNumber);
      if (!targetSeason) {
        targetSeason = {
          seasonNumber: activeSeason.seasonNumber,
          label: activeSeason.label,
          episodes: [],
        };
        target.seasons.push(targetSeason);
      }
      targetSeason.episodes.push(ep);
      return { ...prev, customSeries: list };
    });
    setNewEpCode('');
    setNewEpTitle('');
    setNewEpDate('');
    setAddingEpisode(false);
  };

  const handleUpdateEpisodeMeta = (seriesId: string, episodeCode: string, patch: Partial<EpisodeTeamMeta>) => {
    const key = makeEpisodeMetaKey(seriesId, episodeCode);
    onUpdateCatalogState((prev) => {
      const current = prev.episodeMeta[key] ?? { stage: 'empty' };
      return {
        ...prev,
        episodeMeta: {
          ...prev.episodeMeta,
          [key]: {
            ...current,
            ...patch,
            updatedBy: myNick || current.updatedBy,
            updatedAt: Date.now(),
          },
        },
      };
    });
  };

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = avatarTargetRef.current;
    avatarTargetRef.current = null;
    if (!file || !target) return;
    try {
      const dataUrl = await compressAvatarFileToDataUrl(file, 160);
      handleUpdateCastBinding(target.seriesId, target.charKey, { avatarUrl: dataUrl });
      onNotify?.('Zapisano obrazek postaci i zsynchronizowano z pokojem.', 'ok');
    } catch {
      onNotify?.('Nie udało się odczytać obrazu.', 'warn');
    }
  };

  const handleCopySeriesDiscord = async () => {
    if (!activeSeries) return;
    const text = buildSeriesDiscordSummary(activeSeries, catalogState);
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.(`Skopiowano status ${activeSeries.title} dla Discorda!`, 'ok');
    } catch {
      onNotify?.('Nie udało się skopiować do schowka.', 'warn');
    }
  };

  const handleUpdateCastBinding = (seriesId: string, charKey: string, patch: Partial<SeriesCastBinding>) => {
    onUpdateCatalogState((prev) => {
      const seriesMap = { ...(prev.castBindings[seriesId] ?? {}) };
      const cur = seriesMap[charKey] ?? { actorName: '' };
      seriesMap[charKey] = { ...cur, ...patch };
      return {
        ...prev,
        castBindings: { ...prev.castBindings, [seriesId]: seriesMap },
      };
    });
  };

  const handleAddCharacterToSeries = () => {
    if (!activeSeries) return;
    const name = newCharName.trim();
    if (!name) return;
    const key = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `char-${Date.now().toString(36)}`;
    const newChar: SeriesCharacterSeed = {
      key: activeSeries.characters.some((c) => c.key === key) ? `${key}-${Date.now().toString(36).slice(-3)}` : key,
      name,
      role: newCharRole.trim() || 'Postać serialu',
      color: '#e35b64',
      avatarEmoji: newCharEmoji.trim() || '🎭',
      defaultVoicePreset: 'clean',
      demoPitchHz: 185,
    };
    onUpdateCatalogState((prev) => {
      const list = ensureCustomSeriesEntry(prev, activeSeries);
      const target = list.find((s) => s.id === activeSeries.id)!;
      target.characters.push(newChar);
      return { ...prev, customSeries: list };
    });
    setNewCharName('');
    setNewCharRole('');
  };

  const handleDeleteCustomSeries = (id: string) => {
    onUpdateCatalogState((prev) => ({
      ...prev,
      customSeries: prev.customSeries.filter((s) => s.id !== id),
    }));
    if (selectedSeriesId === id && catalog[0]?.id !== id) {
      setSelectedSeriesId(catalog[0]?.id ?? '');
    }
  };

  const countEpisodesForSeries = (s: SeriesCatalogEntry) =>
    s.seasons.reduce((acc, se) => acc + se.episodes.length, 0);

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0a0406]">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] bg-[#12080b]/90 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#c93b44]/20 ring-1 ring-[#e35b64]/40">
            <Clapperboard className="h-4.5 w-4.5 text-[#ff878f]" />
          </div>
          <div>
            <h1 className="font-display text-base font-bold text-[#f6eeee]">
              Seriale, Sezony &amp; Odcinki
            </h1>
            <p className="text-[11px] text-[#b39498]">
              Puste szablony odcinków, rezerwacje ekipy i stała obsada
              {collabSession ? ` · synchronizacja w pokoju ${collabSession.roomName || collabSession.roomId}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setDiscordBotOpen(true)}
            className="flex items-center gap-1.5 rounded-xl border border-[#5865F2]/40 bg-[#5865F2]/15 px-3 py-1.5 font-semibold text-[#dce0ff] hover:bg-[#5865F2]/25"
          >
            <Bot className="h-3.5 w-3.5" />
            Bot Discord
          </button>
          <button
            type="button"
            onClick={onOpenProjectsModal}
            className="flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#1b0d11] px-3 py-1.5 font-semibold text-[#f0dcdc] hover:border-[#e35b64]"
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#e35b64]" />
            Wszystkie projekty ({localProjects.length})
          </button>
          {collabSession && (
            <button
              type="button"
              onClick={onRefreshCloud}
              disabled={cloudSyncing}
              className="flex items-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-950/25 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-950/40 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${cloudSyncing ? 'animate-spin' : ''}`} />
              Chmura ({cloudProjects.length})
            </button>
          )}
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[270px_minmax(0,1fr)]">
        {/* Left Sidebar: Series List */}
        <aside className="flex min-h-0 flex-col gap-2 overflow-y-auto border-b border-white/[0.06] bg-[#0e0608] p-3 lg:border-r lg:border-b-0">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#9c7e83]">
              Seriale ({catalog.length})
            </span>
            <button
              type="button"
              onClick={() => setAddingSeries((v) => !v)}
              className="flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-1 text-[10px] font-bold text-[#f6eeee] hover:bg-[#c93b44]"
            >
              <Plus className="h-3 w-3" /> Nowy serial
            </button>
          </div>

          {addingSeries && (
            <div className="space-y-2 rounded-xl border border-[#e35b64]/40 bg-[#1a0b10] p-2.5 text-xs">
              <input
                value={newSeriesTitle}
                onChange={(e) => setNewSeriesTitle(e.target.value)}
                placeholder="Tytuł serialu…"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0c0508] px-2.5 py-1.5 text-white focus:border-[#e35b64] focus:outline-none"
              />
              <input
                value={newSeriesTagline}
                onChange={(e) => setNewSeriesTagline(e.target.value)}
                placeholder="Krótki opis (opcjonalny)…"
                className="w-full rounded-lg border border-white/[0.1] bg-[#0c0508] px-2.5 py-1.5 text-[11px] text-white focus:border-[#e35b64] focus:outline-none"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setAddingSeries(false)}
                  className="rounded-lg px-2 py-1 text-[10px] text-[#b39498] hover:text-white"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={handleAddSeries}
                  className="rounded-lg bg-[#f6eeee] px-2.5 py-1 text-[10px] font-bold text-[#14070a]"
                >
                  Dodaj
                </button>
              </div>
            </div>
          )}

          <div className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-x-visible">
            {catalog.map((s) => {
              const selected = s.id === activeSeries?.id;
              const isCustomOnly = s.badge === 'Własny';
              const cloudCount = cloudProjects.filter(
                (cp) => (cp.series_id ?? '').toLowerCase() === s.id.toLowerCase()
              ).length;
              return (
                <div
                  key={s.id}
                  onClick={() => {
                    setSelectedSeriesId(s.id);
                    setSelectedSeasonNum(s.seasons[0]?.seasonNumber ?? 1);
                  }}
                  className={`group min-w-[200px] cursor-pointer rounded-xl border p-3 transition lg:min-w-0 ${
                    selected
                      ? 'border-[#e35b64]/65 bg-[#200d13] shadow-[0_0_24px_-12px_rgba(227,91,100,0.65)]'
                      : 'border-white/[0.06] bg-[#14080c] hover:border-white/[0.15]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: s.accentColor }}
                        />
                        <span className="font-display truncate text-xs font-bold text-[#f6eeee]">
                          {s.title}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[10px] text-[#a88a8f]">{s.tagline}</p>
                    </div>
                    {isCustomOnly && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomSeries(s.id);
                        }}
                        className="rounded p-1 text-[#8f6f74] opacity-0 hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100"
                        title="Usuń własny serial"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-[#c4a6aa]">
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5">{s.seasons.length} sez.</span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5">{countEpisodesForSeries(s)} odc.</span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5">{s.characters.length} ról</span>
                    {cloudCount > 0 && (
                      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-semibold text-sky-200">
                        {cloudCount} w chmurze
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Area: Seasons + Episodes OR Fixed Series Cast */}
        <section className="flex min-h-0 flex-col overflow-hidden">
          {!activeSeries ? (
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-[#b39498]">
              Wybierz lub dodaj serial po lewej stronie.
            </div>
          ) : (
            <>
              {/* Series Banner + Sub-tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] bg-[#13080b] px-4 py-3 sm:px-6">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-lg font-bold text-[#f6eeee]">{activeSeries.title}</h2>
                    <span className="rounded-full border border-white/[0.1] bg-white/[0.05] px-2 py-0.5 text-[10px] font-semibold text-[#ffd2d6]">
                      {activeSeries.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#b39498]">{activeSeries.tagline}</p>
                </div>

                <input
                  ref={avatarFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleAvatarFileSelected}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopySeriesDiscord}
                    className="flex items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-[#f0dede] hover:border-[#e35b64]/60 hover:bg-white/[0.1]"
                    title="Kopiuj status serialu, obsady i rezerwacji odcinków na Discorda"
                  >
                    <Copy className="h-3.5 w-3.5 text-[#e35b64]" /> Discord
                  </button>
                  <div className="flex items-center gap-1 rounded-xl border border-white/[0.07] bg-[#0a0406] p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setSubTab('episodes')}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                      subTab === 'episodes' ? 'bg-[#f6eeee] text-[#14070a]' : 'text-[#b39498] hover:text-white'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" /> Sezony &amp; Odcinki
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab('cast')}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                      subTab === 'cast' ? 'bg-[#f6eeee] text-[#14070a]' : 'text-[#b39498] hover:text-white'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" /> Stała obsada ({activeSeries.characters.length})
                  </button>
                  </div>
                </div>
              </div>

              {subTab === 'episodes' ? (
                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-6">
                  {/* Seasons Pills + Add Season */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeSeries.seasons.map((se) => {
                      const active = se.seasonNumber === activeSeason?.seasonNumber;
                      return (
                        <button
                          key={se.seasonNumber}
                          type="button"
                          onClick={() => setSelectedSeasonNum(se.seasonNumber)}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                            active
                              ? 'border-[#e35b64] bg-[#c93b44]/25 text-[#fff7f7]'
                              : 'border-white/[0.08] bg-[#160a0d] text-[#cbb0b5] hover:border-white/[0.2] hover:text-white'
                          }`}
                        >
                          {se.label}{' '}
                          <span className="ml-1 font-mono text-[10px] opacity-75">({se.episodes.length})</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setAddingSeason((v) => !v)}
                      className="flex items-center gap-1 rounded-xl border border-dashed border-white/[0.2] px-2.5 py-1.5 text-[11px] font-semibold text-[#cbb0b5] hover:border-[#e35b64] hover:text-white"
                    >
                      <Plus className="h-3 w-3" /> Sezon
                    </button>
                    {activeSeason && (
                      <button
                        type="button"
                        onClick={() => onCreateBlankSeasonTemplate(activeSeries, activeSeason, seriesBindings)}
                        className="ml-auto flex items-center gap-1 rounded-xl border border-white/[0.1] bg-[#1c0c11] px-3 py-1.5 text-[11px] font-semibold text-[#f0dcdc] hover:border-[#e35b64]"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#e35b64]" /> Pusty szablon sezonu
                      </button>
                    )}
                  </div>

                  {addingSeason && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#e35b64]/35 bg-[#180a0f] p-3 text-xs">
                      <input
                        value={newSeasonLabel}
                        onChange={(e) => setNewSeasonLabel(e.target.value)}
                        placeholder="Nazwa sezonu (np. Sezon 2, Speciale)…"
                        className="min-w-[200px] flex-1 rounded-lg border border-white/[0.1] bg-[#0c0508] px-3 py-1.5 text-white focus:border-[#e35b64] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddSeason}
                        className="rounded-lg bg-[#f6eeee] px-3 py-1.5 font-bold text-[#14070a]"
                      >
                        Dodaj sezon
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingSeason(false)}
                        className="rounded-lg px-2 py-1.5 text-[#b39498] hover:text-white"
                      >
                        Anuluj
                      </button>
                    </div>
                  )}

                  {/* Search + Stage Filters + Add Episode */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px] flex-1">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#9c7e83]" />
                      <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Szukaj po kodzie (S01E01) lub tytule…"
                        className="w-full rounded-xl border border-white/[0.08] bg-[#14090c] py-1.5 pr-3 pl-8 text-xs text-white placeholder:text-[#7c6166] focus:border-[#e35b64] focus:outline-none"
                      />
                    </div>
                    <select
                      value={stageFilter}
                      onChange={(e) => setStageFilter(e.target.value as typeof stageFilter)}
                      className="rounded-xl border border-white/[0.08] bg-[#14090c] px-3 py-1.5 text-xs text-[#f0dcdc]"
                    >
                      <option value="all">Wszystkie etapy</option>
                      <option value="empty">Puste</option>
                      <option value="translate">Tłumaczenie</option>
                      <option value="record">Nagrania</option>
                      <option value="mix">Miks</option>
                      <option value="done">Gotowe</option>
                      {myNick && <option value="mine">Moje rezerwacje ({myNick})</option>}
                    </select>
                    <button
                      type="button"
                      onClick={() => setAddingEpisode((v) => !v)}
                      className="flex items-center gap-1 rounded-xl bg-[#c93b44] px-3 py-1.5 text-xs font-bold text-[#fff7f7] hover:brightness-110"
                    >
                      <Plus className="h-3.5 w-3.5" /> Dodaj odcinek
                    </button>
                  </div>

                  {addingEpisode && activeSeason && (
                    <div className="grid gap-2 rounded-xl border border-[#e35b64]/40 bg-[#180a0f] p-3 text-xs sm:grid-cols-5">
                      <input
                        value={newEpCode}
                        onChange={(e) => setNewEpCode(e.target.value)}
                        placeholder="Kod (np. S02E01)"
                        className="rounded-lg border border-white/[0.1] bg-[#0c0508] px-2.5 py-1.5 font-mono text-white focus:border-[#e35b64] focus:outline-none"
                      />
                      <input
                        value={newEpTitle}
                        onChange={(e) => setNewEpTitle(e.target.value)}
                        placeholder="Tytuł odcinka…"
                        className="rounded-lg border border-white/[0.1] bg-[#0c0508] px-2.5 py-1.5 text-white focus:border-[#e35b64] focus:outline-none sm:col-span-2"
                      />
                      <input
                        value={newEpDate}
                        onChange={(e) => setNewEpDate(e.target.value)}
                        placeholder="Data (opcj.)"
                        className="rounded-lg border border-white/[0.1] bg-[#0c0508] px-2.5 py-1.5 text-white focus:border-[#e35b64] focus:outline-none"
                      />
                      <div className="flex items-center gap-1.5">
                        <input
                          value={newEpRuntime}
                          onChange={(e) => setNewEpRuntime(e.target.value)}
                          placeholder="Czas"
                          className="w-16 rounded-lg border border-white/[0.1] bg-[#0c0508] px-2 py-1.5 text-white focus:border-[#e35b64] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleAddEpisode}
                          className="flex-1 rounded-lg bg-[#f6eeee] px-2.5 py-1.5 font-bold text-[#14070a]"
                        >
                          Zapisz
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Episodes List */}
                  {activeSeason?.note && (
                    <p className="text-[11px] text-[#a88a8f]">{activeSeason.note}</p>
                  )}

                  {filteredEpisodes.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#3c1d26] p-10 text-center text-xs text-[#b39498]">
                      Brak odcinków spełniających filtr. Kliknij <strong>+ Dodaj odcinek</strong>, aby utworzyć nowy pusty slot.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredEpisodes.map((ep) => {
                        const localMatch = findExistingProjectForEpisode(localProjects, activeSeries.id, ep.code);
                        const cloudMatch = cloudProjects.find(
                          (cp) =>
                            (cp.series_id ?? '').toLowerCase() === activeSeries.id.toLowerCase() &&
                            (cp.episode_code ?? '').toUpperCase() === ep.code.toUpperCase()
                        );
                        const metaKey = makeEpisodeMetaKey(activeSeries.id, ep.code);
                        const meta = catalogState.episodeMeta[metaKey] ?? { stage: 'empty' as EpisodeProductionStage };
                        const stageInfo = EPISODE_STAGE_META[meta.stage] ?? EPISODE_STAGE_META.empty;

                        const totalCues = localMatch?.cues.length ?? cloudMatch?.progress_total ?? 0;
                        const recCues = localMatch
                          ? localMatch.cues.filter((c) => c.takes.length > 0).length
                          : cloudMatch?.progress_recorded ?? 0;

                        return (
                          <div
                            key={ep.code}
                            className="flex flex-col gap-3 rounded-2xl border border-white/[0.065] bg-[#14090c] p-3.5 transition hover:border-white/[0.14] md:flex-row md:items-center md:justify-between"
                          >
                            {/* Left: Code, Title, Progress Badges */}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-md bg-[#c93b44]/25 px-2 py-0.5 font-mono text-[11px] font-bold text-[#ffd2d6]">
                                  {ep.code}
                                </span>
                                <span className="font-display text-sm font-bold text-[#f6eeee]">{ep.title}</span>
                                {ep.youtubeId && (
                                  <span className="rounded-full bg-[#63e6be]/15 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#9cf5d8]">
                                    YT
                                  </span>
                                )}
                                {(ep.code === 'MEET-IVY' || ep.code === 'MEET-RICO' || ep.code === 'INTERROGATION') && (
                                  <span className="rounded-full bg-amber-400/18 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                                    Szkic PL/EN
                                  </span>
                                )}
                                {cloudMatch && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                                    <Cloud className="h-3 w-3" /> W chmurze
                                  </span>
                                )}
                                {localMatch && (
                                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                                    Lokalny
                                  </span>
                                )}
                                {ep.status === 'upcoming' && (
                                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                                    Zapowiedziany
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-[#a88a8f]">
                                {ep.airDate && <span>Premiera: {ep.airDate}</span>}
                                {ep.runtimeNote && <span>Czas: {ep.runtimeNote}</span>}
                                <span>
                                  {totalCues > 0 ? `${recCues}/${totalCues} nagranych kwestii` : 'Pusty szablon (0 kwestii)'}
                                </span>
                              </div>
                            </div>

                            {/* Middle: Stage + Assignee reservation */}
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <select
                                value={meta.stage}
                                onChange={(e) =>
                                  handleUpdateEpisodeMeta(activeSeries.id, ep.code, {
                                    stage: e.target.value as EpisodeProductionStage,
                                  })
                                }
                                className={`rounded-lg border px-2 py-1 text-[11px] font-semibold focus:outline-none ${stageInfo.cls}`}
                                aria-label={`Etap produkcji ${ep.code}`}
                              >
                                {(Object.keys(EPISODE_STAGE_META) as EpisodeProductionStage[]).map((st) => (
                                  <option key={st} value={st} className="bg-[#12070a] text-[#f6eeee]">
                                    {EPISODE_STAGE_META[st].label}
                                  </option>
                                ))}
                              </select>

                              <input
                                value={meta.assignee ?? ''}
                                onChange={(e) =>
                                  handleUpdateEpisodeMeta(activeSeries.id, ep.code, {
                                    assignee: e.target.value,
                                  })
                                }
                                placeholder="Kto robi…"
                                className="w-24 rounded-lg border border-white/[0.08] bg-[#0c0508] px-2 py-1 text-[11px] text-[#f6eeee] placeholder:text-[#7c6166] focus:border-[#e35b64] focus:outline-none"
                              />

                              {myNick && (meta.assignee ?? '').toLowerCase() !== myNick.toLowerCase() && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateEpisodeMeta(activeSeries.id, ep.code, {
                                      assignee: myNick,
                                      stage: meta.stage === 'empty' ? 'translate' : meta.stage,
                                    })
                                  }
                                  className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[10px] font-semibold text-[#e6d1d4] hover:border-[#e35b64]"
                                  title={`Przypisz odcinek do siebie (${myNick})`}
                                >
                                  <UserCheck className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>

                            {/* Right: Actions */}
                            <div className="flex shrink-0 items-center gap-1.5">
                              {localMatch ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenLocalProject(localMatch.id)}
                                  className="flex items-center gap-1 rounded-xl bg-[#f6eeee] px-3.5 py-2 text-xs font-bold text-[#14070a] hover:bg-white"
                                >
                                  <FolderOpen className="h-3.5 w-3.5" /> Otwórz
                                </button>
                              ) : cloudMatch ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenCloudProject(cloudMatch.project_id)}
                                  className="flex items-center gap-1 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-[#07131d] hover:brightness-110"
                                >
                                  <Cloud className="h-3.5 w-3.5" /> Pobierz z chmury
                                </button>
                              ) : (
                                activeSeason && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenStartEpisode(activeSeries, activeSeason, ep)}
                                    className="flex items-center gap-1.5 rounded-xl bg-[#c93b44] px-3.5 py-2 text-xs font-bold text-[#fff7f7] hover:brightness-110"
                                  >
                                    <Sparkles className="h-3.5 w-3.5" /> Rozpocznij
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                /* Fixed Series Cast Tab */
                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-950/15 px-3.5 py-2.5 text-xs text-emerald-100">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                      <span>
                        Każdy nowy pusty odcinek <strong>{activeSeries.title}</strong> automatycznie odziedziczy
                        przypisanych aktorów oraz domyślny preset głosu.
                      </span>
                    </div>
                  </div>

                  {/* Add Character Form */}
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.07] bg-[#160a0e] p-3 text-xs">
                    <input
                      value={newCharEmoji}
                      onChange={(e) => setNewCharEmoji(e.target.value)}
                      className="w-12 rounded-lg border border-white/[0.1] bg-[#0c0508] px-2 py-1.5 text-center text-sm"
                      aria-label="Emoji postaci"
                    />
                    <input
                      value={newCharName}
                      onChange={(e) => setNewCharName(e.target.value)}
                      placeholder="Nowa postać (nazwa)…"
                      className="min-w-[160px] flex-1 rounded-lg border border-white/[0.1] bg-[#0c0508] px-3 py-1.5 text-white focus:border-[#e35b64] focus:outline-none"
                    />
                    <input
                      value={newCharRole}
                      onChange={(e) => setNewCharRole(e.target.value)}
                      placeholder="Rola / opis…"
                      className="min-w-[160px] flex-1 rounded-lg border border-white/[0.1] bg-[#0c0508] px-3 py-1.5 text-white focus:border-[#e35b64] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddCharacterToSeries}
                      className="flex items-center gap-1 rounded-lg bg-[#f6eeee] px-3 py-1.5 font-bold text-[#14070a]"
                    >
                      <Plus className="h-3.5 w-3.5" /> Dodaj postać
                    </button>
                  </div>

                  {/* Cast Search */}
                  {activeSeries.characters.length > 4 && (
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#96777c]" />
                      <input
                        value={castSearchQuery}
                        onChange={(e) => setCastSearchQuery(e.target.value)}
                        placeholder="Szukaj postaci lub aktora w obsadzie serii…"
                        className="w-full rounded-xl border border-white/[0.08] bg-[#0c0508] py-1.5 pr-3 pl-9 text-xs text-white focus:border-[#e35b64] focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Cast Grid */}
                  <div className="grid gap-2 sm:grid-cols-2">
                    {activeSeries.characters
                      .filter((ch) => {
                        const q = castSearchQuery.trim().toLocaleLowerCase('pl-PL');
                        if (!q) return true;
                        const actor = seriesBindings[ch.key]?.actorName ?? '';
                        return `${ch.name} ${ch.role} ${actor}`.toLocaleLowerCase('pl-PL').includes(q);
                      })
                      .map((ch) => {
                      const binding = seriesBindings[ch.key] ?? { actorName: '', defaultVoicePreset: ch.defaultVoicePreset };
                      return (
                        <div
                          key={ch.key}
                          className="flex flex-col gap-2.5 rounded-xl border border-white/[0.065] bg-[#14090c] p-3"
                          style={{ borderLeft: `3px solid ${ch.color}` }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  avatarTargetRef.current = { seriesId: activeSeries.id, charKey: ch.key };
                                  avatarFileInputRef.current?.click();
                                }}
                                title="Kliknij, aby wgrać obrazek postaci (sync z pokojem)"
                                className="group relative shrink-0 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#e35b64]"
                              >
                                <CharacterAvatar
                                  name={ch.name}
                                  characterKey={ch.key}
                                  color={ch.color}
                                  avatarUrl={binding.avatarUrl}
                                  size="sm"
                                  rounded="xl"
                                />
                                <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-black/60 opacity-0 transition group-hover:opacity-100">
                                  <ImagePlus className="h-3.5 w-3.5 text-white" />
                                </span>
                              </button>
                              <div>
                                <div className="flex items-center gap-1.5 font-display text-sm font-bold text-[#f6eeee]">
                                  <span>{ch.name}</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUrlEditKey(urlEditKey === ch.key ? null : ch.key);
                                      setUrlDraft(binding.avatarUrl?.startsWith('https://') ? binding.avatarUrl : '');
                                    }}
                                    title="Wklej link HTTPS do obrazka postaci (sync dla całej ekipy)"
                                    className="rounded p-0.5 text-[#8d6e74] hover:bg-white/[0.08] hover:text-[#63e6be]"
                                  >
                                    <Link2 className="h-3 w-3" />
                                  </button>
                                  {binding.avatarUrl && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateCastBinding(activeSeries.id, ch.key, { avatarUrl: undefined })
                                      }
                                      title="Usuń obrazek i przywróć monogram"
                                      className="rounded px-1 text-[10px] text-[#8d6e74] hover:bg-rose-500/20 hover:text-rose-200"
                                    >
                                      ×
                                    </button>
                                  )}
                                </div>
                                <div className="text-[10px] text-[#a88a8f]">{ch.role}</div>
                              </div>
                            </div>
                            {urlEditKey === ch.key && (
                              <form
                                className="flex w-full items-center gap-1.5 pt-1"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const cleaned = urlDraft.trim();
                                  if (!cleaned) {
                                    handleUpdateCastBinding(activeSeries.id, ch.key, { avatarUrl: undefined });
                                    setUrlEditKey(null);
                                  } else if (isValidAvatarUrl(cleaned)) {
                                    handleUpdateCastBinding(activeSeries.id, ch.key, { avatarUrl: cleaned });
                                    setUrlEditKey(null);
                                    onNotify?.('Zapisano link obrazka postaci w chmurze pokoju.', 'ok');
                                  } else {
                                    onNotify?.('Podaj poprawny link zaczynający się od https://', 'warn');
                                  }
                                }}
                              >
                                <input
                                  value={urlDraft}
                                  onChange={(e) => setUrlDraft(e.target.value)}
                                  placeholder="https://... (link PNG/JPG)"
                                  className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0b0406] px-2 py-1 text-[10px] text-white placeholder:text-[#7e6066] focus:border-[#63e6be] focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  className="rounded-lg bg-[#63e6be] px-2 py-1 text-[10px] font-bold text-[#091512]"
                                >
                                  OK
                                </button>
                              </form>
                            )}
                            {myNick && binding.actorName.toLowerCase() !== myNick.toLowerCase() && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateCastBinding(activeSeries.id, ch.key, { actorName: myNick })
                                }
                                className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[10px] font-semibold text-[#e6d1d4] hover:border-[#e35b64]"
                              >
                                Przypisz mnie
                              </button>
                            )}
                          </div>

                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              value={binding.actorName}
                              onChange={(e) =>
                                handleUpdateCastBinding(activeSeries.id, ch.key, { actorName: e.target.value })
                              }
                              placeholder="Stały aktor (nick)…"
                              className="rounded-lg border border-white/[0.08] bg-[#0c0508] px-2.5 py-1.5 text-xs text-white placeholder:text-[#7c6166] focus:border-[#e35b64] focus:outline-none"
                            />
                            <select
                              value={binding.defaultVoicePreset ?? ch.defaultVoicePreset}
                              onChange={(e) =>
                                handleUpdateCastBinding(activeSeries.id, ch.key, {
                                  defaultVoicePreset: e.target.value as VoicePresetId,
                                })
                              }
                              className="rounded-lg border border-white/[0.08] bg-[#0c0508] px-2 py-1.5 text-xs text-[#f0dcdc]"
                            >
                              {(Object.keys(VOICE_PRESETS) as VoicePresetId[]).map((presetId) => (
                                <option key={presetId} value={presetId}>
                                  {VOICE_PRESETS[presetId].label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
      <DiscordBotModal
        open={discordBotOpen}
        onClose={() => setDiscordBotOpen(false)}
        onNotify={onNotify}
      />
    </main>
  );
};
