import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Archive,
  Camera,
  Check,
  Clapperboard,
  Cloud,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  History,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { CollabSession, DubbingProject, ProjectSnapshot } from '../types/dubbing';
import {
  deleteRoomProject,
  fetchRoomProject,
  listRoomProjects,
  saveRoomProjectToLibrary,
  type RoomProjectSummary,
} from '../lib/collabClient';
import {
  createBlankSeriesTemplateProject,
  createEpisodeTemplateProject,
  findExistingProjectForEpisode,
  SERIES_CATALOG,
} from '../lib/seriesCatalog';
import {
  createPawsShortProject,
  createPawsTrailerProject,
  PAWS_TRAILER_PROJECT_ID,
  PAWS_WARMUP_SHORTS,
} from '../lib/pawsOfPurityTrailerProject';
import { DiscordBotModal } from './DiscordBotModal';
import {
  cleanupOrphanedMedia,
  deleteSnapshotById,
  formatBytes,
  inspectOrphanedMedia,
  loadSnapshots,
} from '../lib/audioStore';
import { exportProjectArchive, importProjectArchive } from '../lib/projectArchive';
import { triggerBlobDownload } from '../lib/audioEngine';
import { PLURAL, withCountPl } from '../lib/pluralizePl';
import { ProjectProgressBar } from './ProjectProgressBar';

interface ProjectsModalProps {
  open: boolean;
  projects: DubbingProject[];
  currentProject: DubbingProject;
  collabSession?: CollabSession | null;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onCreateProject: (title: string) => void;
  onDuplicateProject: (project: DubbingProject) => void;
  onDeleteProject: (id: string) => void;
  onCreateSnapshot: (label: string) => void;
  onRestoreSnapshot: (snap: ProjectSnapshot) => void;
  onImportProjectJson: (project: DubbingProject) => void;
  onCreateFromTemplate?: (project: DubbingProject) => void;
  onOpenCloudProject?: (project: DubbingProject) => void;
  onNotify?: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  open,
  projects,
  currentProject,
  collabSession = null,
  onClose,
  onSelectProject,
  onCreateProject,
  onDuplicateProject,
  onDeleteProject,
  onCreateSnapshot,
  onRestoreSnapshot,
  onImportProjectJson,
  onCreateFromTemplate,
  onOpenCloudProject,
  onNotify,
}) => {
  const [tab, setTab] = useState<'projects' | 'cloud' | 'series' | 'snapshots'>('projects');
  const [discordBotOpen, setDiscordBotOpen] = useState(false);
  const [cloudProjects, setCloudProjects] = useState<RoomProjectSummary[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudBusyId, setCloudBusyId] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(SERIES_CATALOG[0].id);
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(SERIES_CATALOG[0].seasons[0].seasonNumber);
  const [includeCast, setIncludeCast] = useState(true);
  const [newTitle, setNewTitle] = useState('');
  const [projectQuery, setProjectQuery] = useState('');
  const [projectSort, setProjectSort] = useState<'recent' | 'title' | 'progress'>('recent');
  const [snapLabel, setSnapLabel] = useState('');
  const [snapshots, setSnapshots] = useState<ProjectSnapshot[]>([]);
  const [storageInfo, setStorageInfo] = useState<{
    totalCount: number;
    orphanCount: number;
    orphanBytes: number;
    totalBytes: number;
  } | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const refreshCloudProjects = async () => {
    if (!collabSession) return;
    setCloudLoading(true);
    setCloudError(null);
    try {
      const res = await listRoomProjects(collabSession);
      if (res.ok) setCloudProjects(res.projects);
      else setCloudError(res.error ?? 'Nie udało się odczytać biblioteki odcinków.');
    } finally {
      setCloudLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      inspectOrphanedMedia().then(setStorageInfo).catch(() => setStorageInfo(null));
      setArchiveNotice(null);
      if (collabSession) void refreshCloudProjects();
    }
    if (open && tab === 'snapshots') {
      loadSnapshots(currentProject.id).then(setSnapshots).catch(() => setSnapshots([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab, currentProject.id, collabSession?.roomId, collabSession?.token]);

  const handleCleanupStorage = async () => {
    setCleaning(true);
    try {
      await cleanupOrphanedMedia();
      setStorageInfo(await inspectOrphanedMedia());
    } finally {
      setCleaning(false);
    }
  };

  if (!open) return null;

  const handleExportJson = (p: DubbingProject) => {
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    triggerBlobDownload(blob, `${p.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.dubbing.json`);
  };

  const handleExportArchive = async (p: DubbingProject) => {
    setArchivingId(p.id);
    setArchiveNotice(null);
    try {
      const res = await exportProjectArchive(p);
      const slug = p.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'projekt';
      triggerBlobDownload(res.blob, `${slug}.haraka.zip`);
      setArchiveNotice(
        `Zapisano backup ZIP (${formatBytes(res.totalBytes)}, ${res.includedFiles} plików audio${
          res.skippedVideo ? ' · duże wideo pominięte' : ''
        }).`
      );
    } catch (err) {
      setArchiveNotice(`Nie udało się utworzyć archiwum: ${err instanceof Error ? err.message : 'błąd'}`);
    } finally {
      setArchivingId(null);
    }
  };

  const handleImportFile = async (file: File) => {
    setArchiveNotice(null);
    try {
      if (file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip') {
        const res = await importProjectArchive(file);
        onImportProjectJson(res.project);
        setArchiveNotice(`Zaimportowano projekt z backupu ZIP (przywrócono ${res.restoredMedia} plików audio).`);
        setStorageInfo(await inspectOrphanedMedia().catch(() => null));
        return;
      }
      const parsed = JSON.parse(await file.text()) as DubbingProject;
      if (parsed && parsed.id && Array.isArray(parsed.cues) && Array.isArray(parsed.characters)) {
        onImportProjectJson(parsed);
        setArchiveNotice('Zaimportowano metadane projektu z pliku JSON.');
      } else {
        setArchiveNotice('Nieprawidłowa struktura pliku projektu JSON.');
      }
    } catch (err) {
      setArchiveNotice(`Błąd importu: ${err instanceof Error ? err.message : 'nieprawidłowy plik'}`);
    }
  };

  const activeSeries = SERIES_CATALOG.find((s) => s.id === selectedSeriesId) ?? SERIES_CATALOG[0];
  const activeSeason =
    activeSeries.seasons.find((s) => s.seasonNumber === selectedSeasonNum) ?? activeSeries.seasons[0];

  const handleLaunchTemplate = (tpl: DubbingProject) => {
    if (onCreateFromTemplate) onCreateFromTemplate(tpl);
    else onImportProjectJson(tpl);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="animate-fade-up flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.085] bg-[#111114] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-4">
            <button
              onClick={() => setTab('projects')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'projects' ? 'text-[#f4f4f5]' : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              <FolderOpen className="h-4 w-4" /> Projekty ({projects.length})
            </button>
            <button
              onClick={() => setTab('cloud')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'cloud' ? 'text-sky-300' : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              <Cloud className="h-4 w-4" /> W chmurze ({cloudProjects.length})
            </button>
            <button
              onClick={() => setTab('series')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'series' ? 'text-[#f43f5e]' : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              <Clapperboard className="h-4 w-4" /> Seriale &amp; Szablony ({SERIES_CATALOG.length})
            </button>
            <button
              onClick={() => setTab('snapshots')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'snapshots' ? 'text-[#f43f5e]' : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              <History className="h-4 w-4" /> Historia wersji
            </button>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-[#a1a1aa] hover:bg-[#29141b] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
          {tab === 'projects' ? (
            <>
              <div className="flex flex-wrap gap-2">
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Nazwa nowego projektu…"
                  className="flex-1 rounded-xl border border-white/[0.08] bg-[#0c0c0f] px-3 py-2 text-white focus:border-[#f43f5e] focus:outline-none"
                />
                <button
                  onClick={() => {
                    onCreateProject(newTitle.trim() || `Projekt ${projects.length + 1}`);
                    setNewTitle('');
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-[#f4f4f5] px-4 py-2 font-bold text-[#09090b]"
                >
                  <Plus className="h-4 w-4" /> Nowy
                </button>
                <button
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-[#180c10] px-3 py-2 font-semibold text-[#eadada] hover:border-[#f43f5e]"
                >
                  <Upload className="h-4 w-4 text-[#f43f5e]" /> Import ZIP / JSON
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".zip,.json,application/zip,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportFile(f);
                    e.target.value = '';
                  }}
                />
              </div>

              {archiveNotice && (
                <div className="rounded-xl border border-[#f43f5e]/35 bg-[#e11d48]/12 px-3 py-2 text-[11px] text-[#f5dcdc]">
                  {archiveNotice}
                </div>
              )}

              <div className="space-y-2.5 rounded-xl border border-[#34d399]/30 bg-[#34d399]/8 px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#e6fff6]">
                      Rozgrzewka przed pilotem — krótkie klipy SleepyKats (~1 min)
                    </p>
                    <p className="text-[11px] text-[#a7d9c8]">
                      Przetestujcie dubbing i obsadę na krótkich klipach YouTube (wyciszony podgląd), zanim wejdziecie w 25-minutowego pilota.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDiscordBotOpen(true)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#5865F2]/45 bg-[#5865F2]/20 px-2.5 py-1.5 text-[11px] font-bold text-[#dce0ff] hover:bg-[#5865F2]/30"
                  >
                    <Bot className="h-3.5 w-3.5" /> Bot Discord
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {PAWS_WARMUP_SHORTS.map((short) => {
                    const existingShort = projects.find(
                      (p) =>
                        p.id === short.projectId ||
                        (p.seriesId === 'paws-of-purity' &&
                          (p.episodeCode ?? '').toUpperCase() === short.episodeCode)
                    );
                    return (
                      <button
                        key={short.episodeCode}
                        type="button"
                        onClick={() => {
                          if (existingShort) {
                            onSelectProject(existingShort.id);
                            onClose();
                            return;
                          }
                          const created = createPawsShortProject(short.episodeCode);
                          if (onCreateFromTemplate) {
                            onCreateFromTemplate(created);
                          } else {
                            onImportProjectJson(created);
                          }
                          onClose();
                        }}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#0e1915]/80 px-2.5 py-2 text-left transition hover:border-[#34d399]/60 hover:bg-[#132620]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[11px] font-bold text-[#e6fff6]">
                              {short.shortLabel}
                            </span>
                            <span className="rounded bg-[#34d399]/20 px-1 py-0.5 font-mono-tabular text-[9px] font-bold text-[#6ee7b7]">
                              {short.runtimeLabel}
                            </span>
                            {short.hasStarterScript && (
                              <span className="rounded bg-amber-400/20 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                                PL/EN
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[10px] text-[#9ec9bb]">{short.castHint}</p>
                        </div>
                        <span className="shrink-0 rounded bg-[#34d399] px-2 py-1 text-[10px] font-bold text-[#071f17]">
                          {existingShort ? 'Otwórz' : 'Start'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#34d399]/30 bg-[#34d399]/8 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#e6fff6]">
                    Łapy Oczyszczenia — Zwiastun (PL)
                  </p>
                  <p className="text-[11px] text-[#a7d9c8]">
                    Osobny lekki projekt z wyciszonym podglądem YouTube (zero zacinania 4K MP4) i obsadą 8 postaci.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const existing = projects.find(
                      (p) => p.id === PAWS_TRAILER_PROJECT_ID || (p.seriesId === 'paws-of-purity' && p.episodeCode === 'TRAILER')
                    );
                    if (existing) {
                      onSelectProject(existing.id);
                      onClose();
                      return;
                    }
                    const trailerProject = createPawsTrailerProject();
                    if (onCreateFromTemplate) {
                      onCreateFromTemplate(trailerProject);
                    } else {
                      onImportProjectJson(trailerProject);
                    }
                    onClose();
                  }}
                  className="shrink-0 rounded-lg bg-[#34d399] px-3 py-1.5 text-[11px] font-bold text-[#071f17] transition hover:brightness-105"
                >
                  {projects.some(
                    (p) => p.id === PAWS_TRAILER_PROJECT_ID || (p.seriesId === 'paws-of-purity' && p.episodeCode === 'TRAILER')
                  )
                    ? 'Otwórz projekt zwiastuna'
                    : 'Utwórz projekt zwiastuna'}
                </button>
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold tracking-wider uppercase text-[#c7a9ae]">
                  <span>Postęp bieżącego projektu</span>
                  <span className="font-mono-tabular normal-case text-[#9f8287]">
                    Projekty: {projects.length} · Łącznie kwestii:{' '}
                    {projects.reduce((sum, p) => sum + p.cues.length, 0)} · Nagranych:{' '}
                    {projects.reduce(
                      (sum, p) => sum + p.cues.filter((c) => c.takes.length > 0).length,
                      0
                    )}
                  </span>
                </div>
                <ProjectProgressBar project={currentProject} />
              </div>

              {projects.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#7a7a85]" />
                    <input
                      value={projectQuery}
                      onChange={(e) => setProjectQuery(e.target.value)}
                      placeholder="Szukaj projektu…"
                      className="w-full rounded-xl border border-white/[0.08] bg-[#0c0c0f] py-1.5 pr-3 pl-8 text-xs text-white focus:border-[#f43f5e] focus:outline-none"
                    />
                  </div>
                  <select
                    value={projectSort}
                    onChange={(e) => setProjectSort(e.target.value as typeof projectSort)}
                    className="rounded-xl border border-white/[0.08] bg-[#0c0c0f] px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="recent">Sortuj: Ostatnio edytowane</option>
                    <option value="title">Sortuj: Nazwa (A–Z)</option>
                    <option value="progress">Sortuj: Postęp nagrań ↓</option>
                  </select>
                </div>
              )}

              <div className="space-y-2">
                {projects
                  .filter((p) => {
                    const q = projectQuery.trim().toLocaleLowerCase('pl-PL');
                    if (!q) return true;
                    return `${p.title} ${p.seriesTitle ?? ''} ${p.episodeCode ?? ''}`
                      .toLocaleLowerCase('pl-PL')
                      .includes(q);
                  })
                  .sort((a, b) => {
                    if (projectSort === 'title') return a.title.localeCompare(b.title, 'pl');
                    if (projectSort === 'progress') {
                      const pctA = a.cues.length
                        ? a.cues.filter((c) => c.takes.length > 0).length / a.cues.length
                        : 0;
                      const pctB = b.cues.length
                        ? b.cues.filter((c) => c.takes.length > 0).length / b.cues.length
                        : 0;
                      return pctB - pctA || b.updatedAt - a.updatedAt;
                    }
                    return b.updatedAt - a.updatedAt;
                  })
                  .map((p) => {
                  const active = p.id === currentProject.id;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                        active
                          ? 'border-[#f43f5e]/50 bg-[#e11d48]/10'
                          : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        onClick={() => {
                          onSelectProject(p.id);
                          onClose();
                        }}
                        className="min-w-0 flex-1 space-y-1.5 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-bold text-[#f4f4f5]">{p.title}</span>
                          {p.episodeCode && (
                            <span className="font-mono-tabular rounded border border-white/[0.1] bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-bold text-[#ffe4e6]">
                              {p.episodeCode}
                            </span>
                          )}
                          {active && (
                            <span className="rounded bg-[#f4f4f5] px-1.5 py-0.5 text-[9px] font-bold text-[#09090b]">
                              Aktywny
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#aa8e93]">
                          {withCountPl(p.cues.length, PLURAL.kwestia)} · {withCountPl(p.characters.length, PLURAL.postac)} ·{' '}
                          {new Date(p.updatedAt).toLocaleString('pl-PL')}
                        </div>
                        <ProjectProgressBar project={p} compact />
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={archivingId === p.id}
                          onClick={() => void handleExportArchive(p)}
                          className="rounded-lg p-1.5 text-[#a1a1aa] hover:bg-[#251318] hover:text-[#f43f5e] disabled:opacity-40"
                          title="Pełny backup ZIP (projekt + nagrania audio)"
                        >
                          <Archive className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleExportJson(p)}
                          className="rounded-lg p-1.5 text-[#a1a1aa] hover:bg-[#251318] hover:text-[#f43f5e]"
                          title="Pobierz kopię JSON (same metadane)"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => onDuplicateProject(p)}
                          className="rounded-lg p-1.5 text-[#a1a1aa] hover:bg-[#251318] hover:text-white"
                          title="Duplikuj"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                        {projects.length > 1 && (
                          <button
                            onClick={() => onDeleteProject(p.id)}
                            className="rounded-lg p-1.5 text-[#7a7a85] hover:bg-red-500/15 hover:text-red-400"
                            title="Usuń projekt"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {storageInfo && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-[11px]">
                  <div className="flex items-center gap-2 text-[#a1a1aa]">
                    <HardDrive className="h-3.5 w-3.5 text-[#f43f5e]" />
                    <span>
                      Pamięć lokalna:{' '}
                      <strong className="font-mono-tabular text-[#f4f4f5]">
                        {formatBytes(storageInfo.totalBytes)}
                      </strong>{' '}
                      ({storageInfo.totalCount} plików
                      {storageInfo.orphanCount > 0
                        ? ` · ${storageInfo.orphanCount} nieużyw., ${formatBytes(storageInfo.orphanBytes)}`
                        : ' · wszystko w użyciu'})
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={cleaning || storageInfo.orphanCount === 0}
                    onClick={handleCleanupStorage}
                    className="rounded-lg border border-white/[0.08] bg-white/[0.05] px-2.5 py-1 font-semibold text-[#f4f4f5] transition hover:border-[#f43f5e] hover:bg-[#e11d48]/20 disabled:opacity-35"
                  >
                    {cleaning ? 'Czyszczenie…' : 'Wyczyść nieużywane'}
                  </button>
                </div>
              )}
            </>
          ) : tab === 'cloud' ? (
            <div className="space-y-3">
              {!collabSession ? (
                <div className="rounded-xl border border-dashed border-[#32323b] p-8 text-center text-[#a1a1aa]">
                  Połącz się z pokojem <strong>Haraka Studio</strong>, aby współdzielić wiele odcinków w chmurze.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-950/20 px-3.5 py-2.5">
                    <div>
                      <div className="font-bold text-sky-200">Biblioteka odcinków — {collabSession.roomName || collabSession.roomId}</div>
                      <div className="text-[11px] text-sky-100/75">
                        Każdy odcinek ma osobny wpis w chmurze — nie nadpiszesz pracy nad innym serialem.
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void refreshCloudProjects()}
                        disabled={cloudLoading}
                        className="flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#160a0d] px-2.5 py-1.5 font-semibold text-[#e4e4e7] hover:border-sky-400 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${cloudLoading ? 'animate-spin' : ''}`} /> Odśwież
                      </button>
                      <button
                        type="button"
                        disabled={cloudBusyId === 'save-active'}
                        onClick={async () => {
                          setCloudBusyId('save-active');
                          setCloudError(null);
                          try {
                            const res = await saveRoomProjectToLibrary(collabSession, currentProject, null);
                            if (res.ok) {
                              onNotify?.(`Zapisano „${currentProject.title}” w bibliotece pokoju (v${res.version ?? 1}).`, 'ok');
                              await refreshCloudProjects();
                            } else {
                              setCloudError(res.error ?? 'Nie udało się zapisać projektu.');
                            }
                          } finally {
                            setCloudBusyId(null);
                          }
                        }}
                        className="flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-1.5 font-bold text-[#07131d] hover:brightness-110 disabled:opacity-50"
                      >
                        {cloudBusyId === 'save-active' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Cloud className="h-3.5 w-3.5" />
                        )}
                        Zapisz aktywny
                      </button>
                    </div>
                  </div>

                  {cloudError && (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-200">
                      {cloudError}
                    </div>
                  )}

                  {cloudLoading && cloudProjects.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 py-10 text-[#a1a1aa]">
                      <Loader2 className="h-4 w-4 animate-spin" /> Pobieranie biblioteki odcinków…
                    </div>
                  ) : cloudProjects.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#32323b] p-8 text-center text-[#a1a1aa]">
                      Brak zapisanych odcinków w chmurze. Kliknij <strong>Zapisz aktywny</strong>, aby dodać pierwszy.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {cloudProjects.map((cp) => {
                        const isCurrent = cp.project_id === currentProject.id;
                        const pct = cp.progress_total > 0 ? Math.round((cp.progress_recorded / cp.progress_total) * 100) : 0;
                        return (
                          <div
                            key={cp.project_id}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 ${
                              isCurrent ? 'border-sky-400/50 bg-sky-950/20' : 'border-white/[0.065] bg-[#1a1a20]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {cp.episode_code && (
                                  <span className="rounded bg-[#e11d48]/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#ffe4e6]">
                                    {cp.episode_code}
                                  </span>
                                )}
                                <span className="truncate font-bold text-[#f4f4f5]">{cp.name}</span>
                                {isCurrent && (
                                  <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                                    Aktywny
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#a1a1aa]">
                                {cp.series_title && <span>{cp.series_title}</span>}
                                <span>
                                  {cp.progress_recorded}/{cp.progress_total} nagr. ({pct}%) · {cp.progress_approved} zatw.
                                </span>
                                <span>
                                  v{cp.version} · {cp.updated_by || 'Ekipa'} ·{' '}
                                  {new Date(cp.updated_at).toLocaleString('pl-PL')}
                                </span>
                              </div>
                              {cp.progress_total > 0 && (
                                <div className="mt-1.5 h-1.5 max-w-xs overflow-hidden rounded-full bg-white/[0.08]">
                                  <div className="h-full bg-sky-400" style={{ width: `${pct}%` }} />
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={cloudBusyId === cp.project_id}
                                onClick={async () => {
                                  setCloudBusyId(cp.project_id);
                                  setCloudError(null);
                                  try {
                                    const got = await fetchRoomProject(collabSession, cp.project_id);
                                    if (got.ok && got.project) {
                                      if (onOpenCloudProject) onOpenCloudProject(got.project);
                                      else onImportProjectJson(got.project);
                                      onClose();
                                    } else {
                                      setCloudError(got.error ?? 'Nie udało się otworzyć odcinka.');
                                    }
                                  } finally {
                                    setCloudBusyId(null);
                                  }
                                }}
                                className="flex items-center gap-1 rounded-lg bg-[#f4f4f5] px-3 py-1.5 text-[11px] font-bold text-[#09090b] hover:brightness-105 disabled:opacity-50"
                              >
                                {cloudBusyId === cp.project_id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Download className="h-3.5 w-3.5" />
                                )}
                                Otwórz
                              </button>
                              <button
                                type="button"
                                disabled={cloudBusyId === cp.project_id}
                                onClick={async () => {
                                  setCloudBusyId(cp.project_id);
                                  try {
                                    const del = await deleteRoomProject(collabSession, cp.project_id);
                                    if (del.ok) {
                                      setCloudProjects((prev) => prev.filter((x) => x.project_id !== cp.project_id));
                                      onNotify?.(`Usunięto „${cp.name}” z biblioteki chmury.`, 'info');
                                    } else {
                                      setCloudError(del.error ?? 'Nie udało się usunąć odcinka.');
                                    }
                                  } finally {
                                    setCloudBusyId(null);
                                  }
                                }}
                                title="Usuń z biblioteki pokoju"
                                className="rounded-lg p-1.5 text-[#7a7a85] hover:bg-red-500/15 hover:text-red-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : tab === 'series' ? (
            <div className="space-y-4">
              {/* Karty seriali */}
              <div className="grid gap-2 sm:grid-cols-3">
                {SERIES_CATALOG.map((series) => {
                  const selected = series.id === activeSeries.id;
                  const totalEp = series.seasons.reduce((sum, s) => sum + s.episodes.length, 0);
                  return (
                    <button
                      key={series.id}
                      type="button"
                      onClick={() => {
                        setSelectedSeriesId(series.id);
                        setSelectedSeasonNum(series.seasons[0].seasonNumber);
                      }}
                      className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition ${
                        selected
                          ? 'border-[#f43f5e]/70 bg-[#e11d48]/16 text-white'
                          : 'border-white/[0.07] bg-[#16161b] text-[#d4d4d8] hover:border-[#5a2b37] hover:text-white'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold">{series.title}</span>
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: series.accentColor }}
                        />
                      </div>
                      <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#ffe4e6]">
                        {series.badge}
                      </span>
                      <span className="text-[10px] text-[#a1a1aa]">
                        {totalEp} poz. · {series.characters.length} postaci w obsadzie
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Opcje szablonu + szybki pusty szablon serialu */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#16161b] px-3 py-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#e5cfd2]">
                  <input
                    type="checkbox"
                    checked={includeCast}
                    onChange={(e) => setIncludeCast(e.target.checked)}
                    className="accent-[#f43f5e]"
                  />
                  <Users className="h-3.5 w-3.5 text-[#f43f5e]" />
                  Dołącz gotową obsadę ({activeSeries.characters.length} postaci) do nowego szablonu
                </label>
                <button
                  type="button"
                  onClick={() =>
                    handleLaunchTemplate(
                      createBlankSeriesTemplateProject(activeSeries, 'Pusty szablon', { includeCast })
                    )
                  }
                  className="flex items-center gap-1.5 rounded-lg border border-[#f43f5e]/45 bg-[#e11d48]/15 px-3 py-1.5 text-[11px] font-bold text-[#ffe3e5] hover:bg-[#e11d48]/28"
                >
                  <Plus className="h-3.5 w-3.5" /> Pusty szablon {activeSeries.title}
                </button>
              </div>

              {/* Sezony wybranego serialu */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeSeries.seasons.map((season) => {
                    const selected = season.seasonNumber === activeSeason.seasonNumber;
                    return (
                      <button
                        key={season.seasonNumber}
                        type="button"
                        onClick={() => setSelectedSeasonNum(season.seasonNumber)}
                        className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold transition ${
                          selected
                            ? 'border-[#f43f5e] bg-[#f4f4f5] text-[#09090b]'
                            : 'border-white/[0.08] bg-[#16161b] text-[#d4d4d8] hover:text-white'
                        }`}
                      >
                        {season.label} ({season.episodes.length})
                      </button>
                    );
                  })}
                </div>
                {activeSeason.note && <p className="text-[11px] text-[#7a7a85]">{activeSeason.note}</p>}
              </div>

              {/* Lista odcinków */}
              <div className="space-y-1.5">
                {activeSeason.episodes.map((ep) => {
                  const existing = findExistingProjectForEpisode(projects, activeSeries.id, ep.code);
                  return (
                    <div
                      key={ep.code}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5 transition hover:border-white/[0.12] hover:bg-white/[0.04]"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-tabular rounded bg-[#2a1219] px-1.5 py-0.5 text-[10px] font-bold text-[#ffe4e6]">
                            {ep.code}
                          </span>
                          <span className="truncate text-xs font-bold text-white">{ep.title}</span>
                          {ep.status === 'upcoming' && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200">
                              W produkcji / TBA
                            </span>
                          )}
                          {existing && (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200">
                              <Check className="h-2.5 w-2.5" /> Utworzony
                            </span>
                          )}
                        </div>
                        {(ep.airDate || ep.runtimeNote) && (
                          <div className="text-[10px] text-[#7a7a85]">
                            {[ep.airDate ? `Premiera: ${ep.airDate}` : '', ep.runtimeNote ?? '']
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </div>

                      {existing ? (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectProject(existing.id);
                            onClose();
                          }}
                          className="shrink-0 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-bold text-emerald-100 hover:bg-emerald-500/25"
                        >
                          Otwórz
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            handleLaunchTemplate(
                              createEpisodeTemplateProject(activeSeries, activeSeason, ep, { includeCast })
                            )
                          }
                          className="flex shrink-0 items-center gap-1 rounded-lg bg-[#f4f4f5] px-3 py-1.5 text-[11px] font-bold text-[#09090b] hover:brightness-105"
                        >
                          <Plus className="h-3 w-3" /> Pusty szablon
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  value={snapLabel}
                  onChange={(e) => setSnapLabel(e.target.value)}
                  placeholder="Opis migawki (np. Po nagraniu Marka)…"
                  className="flex-1 rounded-xl border border-white/[0.08] bg-[#0c0c0f] px-3 py-2 text-white focus:border-[#f43f5e] focus:outline-none"
                />
                <button
                  onClick={() => {
                    onCreateSnapshot(snapLabel.trim() || `Migawka ${new Date().toLocaleTimeString('pl-PL')}`);
                    setSnapLabel('');
                    setTimeout(() => {
                      loadSnapshots(currentProject.id).then(setSnapshots).catch(() => {});
                    }, 120);
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-[#e11d48] px-4 py-2 font-bold text-[#ffffff]"
                >
                  <Camera className="h-4 w-4" /> Zapisz migawkę
                </button>
              </div>

              {snapshots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#32323b] p-8 text-center text-[#a1a1aa]">
                  Brak zapisanych migawek dla tego projektu. Zapisuj punkty przywracania przed większymi zmianami!
                </div>
              ) : (
                <div className="space-y-2">
                  {snapshots.map((snap) => (
                    <div
                      key={snap.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.065] bg-[#1a1a20] p-3"
                    >
                      <div>
                        <div className="font-bold text-white">{snap.label}</div>
                        <div className="text-[11px] text-[#a1a1aa]">
                          {new Date(snap.createdAt).toLocaleString('pl-PL')} · {withCountPl(snap.project.cues.length, PLURAL.kwestia)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            onRestoreSnapshot(snap);
                            onClose();
                          }}
                          className="flex items-center gap-1 rounded-lg bg-[#f43f5e]/15 px-3 py-1.5 font-semibold text-[#f43f5e] hover:bg-[#f43f5e]/25"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Przywróć
                        </button>
                        <button
                          onClick={async () => {
                            await deleteSnapshotById(snap.id);
                            setSnapshots((prev) => prev.filter((x) => x.id !== snap.id));
                          }}
                          className="rounded-lg p-1.5 text-[#7a7a85] hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <DiscordBotModal
        open={discordBotOpen}
        currentProject={currentProject}
        onClose={() => setDiscordBotOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
};
