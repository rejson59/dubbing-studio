import React from 'react';
import {
  AlertCircle,
  Cloud,
  Download,
  FileText,
  FolderOpen,
  HelpCircle,
  Library,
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
    { id: 'script', label: 'Scenariusz', icon: FileText },
    { id: 'cast', label: 'Obsada', icon: Users },
    { id: 'casting', label: 'Casting', icon: Wand2 },
  ];

  const recorded = project.cues.filter((c) => c.takes.length > 0).length;
  const onlineCount = Math.max(collabPeers.length, collabSession ? 1 : 0);

  return (
    <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-[#262d3c] bg-[#101319] px-3">
      {/* Brand + Project title */}
      <div className="flex min-w-0 items-center gap-2">
        <div className="comic-badge flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0f1219] text-[#ffe600] ring-1 ring-[#ffe600]/60">
          <span className="font-display text-sm font-bold leading-none">H</span>
        </div>
        <div className="hidden leading-none sm:block">
          <div className="font-display text-sm font-bold tracking-tight text-white">
            Haraka<span className="text-[#ffe600]">Studio</span>
          </div>
          <div className="font-mono-tabular mt-0.5 text-[10px] text-slate-400">
            {recorded}/{project.cues.length} nagranych
          </div>
        </div>

        <div className="hidden h-5 w-px bg-[#262d3c] sm:block" />

        <button
          onClick={onOpenProjects}
          className="flex items-center gap-1.5 rounded-lg border border-[#2a3142] bg-[#181c25] px-2 py-1 text-xs font-medium text-slate-200 hover:border-[#ffe600]/60 hover:text-white"
          title="Zarządzaj projektami i historią wersji"
        >
          <FolderOpen className="h-3.5 w-3.5 text-[#ffe600]" />
          <span className="hidden md:inline">Projekty</span>
        </button>

        <input
          value={project.title}
          onChange={(e) => onRenameProject(e.target.value)}
          aria-label="Nazwa projektu"
          className="hidden w-36 truncate rounded-lg border border-transparent bg-transparent px-2 py-1 text-xs font-semibold text-white hover:border-[#2a3142] hover:bg-[#171b24] focus:border-[#ffe600] focus:bg-[#171b24] focus:outline-none xl:block xl:w-48"
        />

        {/* Collaboration Room Status Pill */}
        <button
          onClick={onOpenCollab}
          className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
            collabSession
              ? collabStatus === 'connected'
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : collabStatus === 'error'
                ? 'border-red-500/45 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
              : 'border-[#00d8ff]/40 bg-[#00d8ff]/10 text-[#8ae9ff] hover:bg-[#00d8ff]/20'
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
                    ? 'bg-red-400'
                    : 'bg-amber-400 animate-pulse'
                }`}
              />
              <Radio className="h-3 w-3 shrink-0" />
              <span className="font-mono-tabular hidden md:inline">{collabSession.roomId}</span>
              <span className="rounded bg-black/30 px-1 text-[10px] font-bold">{onlineCount}</span>
              {collabSession.isDirector && (
                <span className="hidden rounded bg-[#ffe600] px-1 text-[9px] font-bold text-[#0e1014] lg:inline">
                  LIVE
                </span>
              )}
              {!collabSession.isDirector && followDirector && (
                <span className="hidden rounded bg-[#00d8ff] px-1 text-[9px] font-bold text-[#0e1014] lg:inline">
                  SYNC
                </span>
              )}
            </>
          ) : (
            <>
              <Cloud className="h-3.5 w-3.5" />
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
              : 'bg-red-500/15 text-red-300'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              saveStatus === 'saved' ? 'bg-emerald-400' : saveStatus === 'saving' ? 'bg-amber-400 animate-pulse' : 'bg-red-400'
            }`}
          />
          {saveStatus === 'saved' ? (collabSession ? 'Zapisano w pokoju' : 'Lokalnie zapisano') : saveStatus === 'saving' ? 'Zapisuję…' : 'Błąd zapisu'}
        </span>
      </div>

      {/* Main View Switcher */}
      <nav className="flex items-center gap-1 rounded-xl border border-[#242b3a] bg-[#0c0e13] p-0.5" aria-label="Widoki studia">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onViewChange(item.id)}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? item.id === 'casting'
                    ? 'bg-gradient-to-r from-[#ff3366] to-[#ffe600] text-[#0e1014] shadow'
                    : 'bg-[#ffe600] text-[#0e1014] shadow'
                  : 'text-slate-300 hover:bg-[#1a1f2b] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right actions */}
      <div className="flex items-center gap-1.5">
        <div className="hidden items-center gap-0.5 md:flex">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#1b202c] hover:text-white disabled:opacity-30"
            title="Cofnij (Ctrl+Z)"
            aria-label="Cofnij"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#1b202c] hover:text-white disabled:opacity-30"
            title="Ponów (Ctrl+Shift+Z)"
            aria-label="Ponów"
          >
            <Redo2 className="h-4 w-4" />
          </button>
        </div>

        <button
          onClick={onOpenTeleprompter}
          className="hidden items-center gap-1.5 rounded-lg border border-[#ff3d1f]/40 bg-[#ff3d1f]/12 px-2.5 py-1.5 text-xs font-semibold text-[#ff9b8b] hover:bg-[#ff3d1f]/22 md:flex"
          title="Teleprompter — szybkie nagrywanie i cięcie ciągłe (T)"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Prompter</span>
        </button>

        <button
          onClick={onOpenScratchpad}
          className="hidden rounded-lg border border-[#2a3142] bg-[#181c25] p-1.5 text-slate-300 hover:border-[#00d8ff]/60 hover:text-white lg:flex"
          title="Bank nagrań ogólnych (B)"
          aria-label="Bank nagrań ogólnych"
        >
          <Library className="h-4 w-4" />
        </button>

        <button
          onClick={onOpenPalette}
          className="hidden items-center gap-1.5 rounded-lg border border-[#2a3142] bg-[#181c25] px-2 py-1.5 text-xs text-slate-300 hover:border-[#ffe600]/60 hover:text-white sm:flex"
          title="Paleta poleceń (Ctrl+K)"
        >
          <Search className="h-3.5 w-3.5" />
          <kbd className="font-mono-tabular hidden text-[10px] text-slate-500 xl:inline">Ctrl+K</kbd>
        </button>

        <button
          onClick={onOpenHelp}
          className="relative rounded-lg border border-[#2a3142] bg-[#181c25] p-1.5 text-slate-300 hover:border-[#ffe600]/60 hover:text-white"
          title="Kontrola jakości (QA), skróty i diagnostyka (?)"
          aria-label="Pomoc i kontrola jakości"
        >
          {qaErrorCount > 0 ? (
            <AlertCircle className="h-4 w-4 text-red-400" />
          ) : (
            <HelpCircle className="h-4 w-4" />
          )}
          {(qaErrorCount > 0 || qaWarnCount > 0) && (
            <span
              className={`absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${
                qaErrorCount > 0 ? 'bg-red-500 text-white' : 'bg-amber-400 text-[#0e1014]'
              }`}
            >
              {qaErrorCount + qaWarnCount}
            </span>
          )}
        </button>

        <button
          onClick={onOpenExport}
          className="comic-badge flex items-center gap-1.5 rounded-lg bg-[#ffe600] px-3 py-1.5 text-xs font-bold text-[#0e1014] hover:brightness-105"
          title="Eksportuj WAV / Stems / MP4 / WebM / SRT (Ctrl+E)"
        >
          <Download className="h-3.5 w-3.5 stroke-[2.5]" />
          <span className="hidden sm:inline">Eksport</span>
        </button>
      </div>
    </header>
  );
};
