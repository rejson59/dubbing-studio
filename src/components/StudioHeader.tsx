import React from 'react';
import {
  AlertCircle,
  Cloud,
  Download,
  FileText,
  FolderOpen,
  HelpCircle,
  Library,
  Mic,
  MonitorPlay,
  Radio,
  Redo2,
  Search,
  Sparkles,
  Undo2,
  Users,
  Wand2,
} from 'lucide-react';
import type { CollabPeer, CollabSession, DubbingProject, StudioView } from '../types/dubbing';

interface StudioHeaderProps {
  project: DubbingProject;
  view: StudioView;
  onViewChange: (view: StudioView) => void;
  saveStatus: 'saved' | 'saving' | 'error';
  collabSession: CollabSession | null;
  collabStatus: 'offline' | 'connecting' | 'connected' | 'error';
  collabPeers: CollabPeer[];
  followDirector: boolean;
  canUndo: boolean;
  canRedo: boolean;
  qaErrorCount: number;
  qaWarnCount: number;
  onUndo: () => void;
  onRedo: () => void;
  onOpenCollab: () => void;
  onOpenProjects: () => void;
  onOpenTeleprompter: () => void;
  onOpenScratchpad: () => void;
  onOpenPalette: () => void;
  onOpenHelp: () => void;
  onOpenExport: () => void;
  onRenameProject: (title: string) => void;
}

export const StudioHeader: React.FC<StudioHeaderProps> = ({
  project,
  view,
  onViewChange,
  saveStatus,
  collabSession,
  collabStatus,
  collabPeers,
  followDirector,
  canUndo,
  canRedo,
  qaErrorCount,
  qaWarnCount,
  onUndo,
  onRedo,
  onOpenCollab,
  onOpenProjects,
  onOpenTeleprompter,
  onOpenScratchpad,
  onOpenPalette,
  onOpenHelp,
  onOpenExport,
  onRenameProject,
}) => {
  const navItems: Array<{ id: StudioView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'studio', label: 'Studio', icon: MonitorPlay },
    { id: 'booth', label: 'Kabina', icon: Mic },
    { id: 'script', label: 'Scenariusz', icon: FileText },
    { id: 'cast', label: 'Obsada', icon: Users },
    { id: 'casting', label: 'Casting', icon: Wand2 },
  ];

  const recorded = project.cues.filter((c) => c.takes.length > 0).length;
  const approved = project.cues.filter((c) => c.reviewStatus === 'approved').length;
  const onlineCount = Math.max(collabPeers.length, collabSession ? 1 : 0);

  return (
    <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-[#331820] bg-[#0e0609] px-3">
      {/* Brand + Project title */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          onClick={() => onViewChange('studio')}
          className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#f6eeee]/35 shadow-[0_0_16px_rgba(201,59,68,0.42)] transition hover:scale-105"
          title="Haraka Studio"
        >
          <img src="./haraka-logo.jpg" alt="Haraka Studio" className="h-full w-full object-cover" />
        </button>
        <div className="hidden leading-none sm:block">
          <div className="font-display text-sm font-bold tracking-tight text-[#f6eeee]">
            Haraka<span className="text-[#e35b64]">Studio</span>
          </div>
          <div className="font-mono-tabular mt-0.5 text-[10px] text-[#b8979c]">
            {recorded}/{project.cues.length} nagr.
            {approved > 0 ? ` · ${approved} zatw.` : ''}
          </div>
        </div>

        <div className="hidden h-5 w-px bg-[#331820] sm:block" />

        <button
          onClick={onOpenProjects}
          className="flex items-center gap-1.5 rounded-lg border border-[#3a1c24] bg-[#190c10] px-2 py-1 text-xs font-medium text-[#eedada] hover:border-[#e35b64]/70 hover:text-white"
          title="Zarządzaj projektami i historią wersji"
        >
          <FolderOpen className="h-3.5 w-3.5 text-[#e35b64]" />
          <span className="hidden md:inline">Projekty</span>
        </button>

        <input
          value={project.title}
          onChange={(e) => onRenameProject(e.target.value)}
          aria-label="Nazwa projektu"
          className="hidden w-32 truncate rounded-lg border border-transparent bg-transparent px-2 py-1 text-xs font-semibold text-[#f6eeee] hover:border-[#3a1c24] hover:bg-[#190c10] focus:border-[#e35b64] focus:bg-[#190c10] focus:outline-none 2xl:block 2xl:w-44"
        />

        {/* Collaboration Room Status Pill */}
        <button
          onClick={onOpenCollab}
          className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
            collabSession
              ? collabStatus === 'connected'
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : collabStatus === 'error'
                ? 'border-rose-500/45 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
              : 'border-[#c93b44]/55 bg-[#c93b44]/16 text-[#f6d9dc] hover:bg-[#c93b44]/28'
          }`}
          title={
            collabSession
              ? `Pokój ${collabSession.roomId} · ${onlineCount} online${followDirector ? ' · śledzisz wspólny ekran' : ''}`
              : 'Utwórz lub dołącz do wspólnego pokoju dubbingowego (link + PIN)'
          }
        >
          {collabSession ? (
            <>
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  collabStatus === 'connected'
                    ? 'bg-emerald-400 animate-pulse'
                    : collabStatus === 'error'
                    ? 'bg-rose-400'
                    : 'bg-amber-400 animate-pulse'
                }`}
              />
              <Radio className="h-3 w-3 shrink-0" />
              <span className="font-mono-tabular hidden md:inline">{collabSession.roomId}</span>
              <span className="rounded bg-black/35 px-1 text-[10px] font-bold">{onlineCount}</span>
              {collabSession.isDirector && (
                <span className="hidden rounded bg-[#f6eeee] px-1 text-[9px] font-bold text-[#14070a] lg:inline">
                  LIVE
                </span>
              )}
              {!collabSession.isDirector && followDirector && (
                <span className="hidden rounded bg-[#e35b64] px-1 text-[9px] font-bold text-white lg:inline">
                  SYNC
                </span>
              )}
            </>
          ) : (
            <>
              <Cloud className="h-3.5 w-3.5 text-[#f6eeee]" />
              <span className="hidden sm:inline">Pokój</span>
            </>
          )}
        </button>

        <span
          className={`hidden items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium 2xl:inline-flex ${
            saveStatus === 'saved'
              ? 'bg-emerald-500/12 text-emerald-300'
              : saveStatus === 'saving'
              ? 'bg-amber-500/15 text-amber-300'
              : 'bg-rose-500/15 text-rose-300'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              saveStatus === 'saved' ? 'bg-emerald-400' : saveStatus === 'saving' ? 'bg-amber-400 animate-pulse' : 'bg-rose-400'
            }`}
          />
          {saveStatus === 'saved' ? (collabSession ? 'Zapisano' : 'Lokalnie') : saveStatus === 'saving' ? 'Zapisuję…' : 'Błąd'}
        </span>
      </div>

      {/* Main View Switcher */}
      <nav
        className="flex items-center gap-0.5 rounded-xl border border-[#341921] bg-[#090406] p-0.5"
        aria-label="Widoki studia"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onViewChange(item.id)}
              className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition sm:px-2.5 ${
                active
                  ? item.id === 'casting'
                    ? 'bg-gradient-to-r from-[#a8323c] to-[#e05b64] text-white shadow-[0_2px_12px_rgba(201,59,68,0.45)]'
                    : item.id === 'booth'
                    ? 'bg-[#c93b44] text-white shadow-[0_2px_12px_rgba(201,59,68,0.45)]'
                    : 'bg-[#f6eeee] text-[#14070a] shadow'
                  : 'text-[#cdb1b5] hover:bg-[#1e0e13] hover:text-[#f6eeee]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right actions */}
      <div className="flex items-center gap-1.5">
        <div className="hidden items-center gap-0.5 lg:flex">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="rounded-lg p-1.5 text-[#cdb1b5] hover:bg-[#1f0e13] hover:text-[#f6eeee] disabled:opacity-30"
            title="Cofnij (Ctrl+Z)"
            aria-label="Cofnij"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="rounded-lg p-1.5 text-[#cdb1b5] hover:bg-[#1f0e13] hover:text-[#f6eeee] disabled:opacity-30"
            title="Ponów (Ctrl+Shift+Z)"
            aria-label="Ponów"
          >
            <Redo2 className="h-4 w-4" />
          </button>
        </div>

        <button
          onClick={onOpenTeleprompter}
          className="hidden items-center gap-1.5 rounded-lg border border-[#c93b44]/50 bg-[#c93b44]/16 px-2.5 py-1.5 text-xs font-semibold text-[#f7c8cc] hover:bg-[#c93b44]/28 xl:flex"
          title="Teleprompter — szybkie nagrywanie i cięcie ciągłe (T)"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Prompter</span>
        </button>

        <button
          onClick={onOpenScratchpad}
          className="hidden rounded-lg border border-[#3a1c24] bg-[#190c10] p-1.5 text-[#cdb1b5] hover:border-[#e35b64]/70 hover:text-white lg:flex"
          title="Bank nagrań ogólnych (B)"
          aria-label="Bank nagrań ogólnych"
        >
          <Library className="h-4 w-4" />
        </button>

        <button
          onClick={onOpenPalette}
          className="hidden items-center gap-1.5 rounded-lg border border-[#3a1c24] bg-[#190c10] px-2 py-1.5 text-xs text-[#cdb1b5] hover:border-[#f6eeee]/55 hover:text-white sm:flex"
          title="Paleta poleceń (Ctrl+K)"
        >
          <Search className="h-3.5 w-3.5" />
          <kbd className="font-mono-tabular hidden text-[10px] text-[#9b7b80] xl:inline">Ctrl+K</kbd>
        </button>

        <button
          onClick={onOpenHelp}
          className="relative rounded-lg border border-[#3a1c24] bg-[#190c10] p-1.5 text-[#cdb1b5] hover:border-[#f6eeee]/55 hover:text-white"
          title="Kontrola jakości (QA), skróty i diagnostyka (?)"
          aria-label="Pomoc i kontrola jakości"
        >
          {qaErrorCount > 0 ? (
            <AlertCircle className="h-4 w-4 text-rose-400" />
          ) : (
            <HelpCircle className="h-4 w-4" />
          )}
          {(qaErrorCount > 0 || qaWarnCount > 0) && (
            <span
              className={`absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${
                qaErrorCount > 0 ? 'bg-rose-500 text-white' : 'bg-amber-400 text-[#14070a]'
              }`}
            >
              {qaErrorCount + qaWarnCount}
            </span>
          )}
        </button>

        <button
          onClick={onOpenExport}
          className="comic-badge flex items-center gap-1.5 rounded-lg bg-[#f6eeee] px-3 py-1.5 text-xs font-bold text-[#14070a] hover:bg-white"
          title="Eksportuj WAV / Stems / MP4 / WebM / SRT (Ctrl+E)"
        >
          <Download className="h-3.5 w-3.5 stroke-[2.5]" />
          <span className="hidden sm:inline">Eksport</span>
        </button>
      </div>
    </header>
  );
};
