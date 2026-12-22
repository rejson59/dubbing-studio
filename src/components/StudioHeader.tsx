import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  Clapperboard,
  Cloud,
  Download,
  FileText,
  FolderOpen,
  HelpCircle,
  Inbox,
  Library,
  Mic,
  MonitorPlay,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  Redo2,
  Search,
  SlidersHorizontal,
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
  inspectorOpen?: boolean;
  onToggleInspector?: () => void;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenCollab: () => void;
  onOpenProjects: () => void;
  onCopyProjectDiscord?: () => void;
  onOpenTeleprompter: () => void;
  onOpenScratchpad: () => void;
  onOpenInbox?: () => void;
  inboxNewCount?: number;
  onOpenPalette: () => void;
  onOpenHelp: () => void;
  onOpenQa?: () => void;
  onOpenGuide?: () => void;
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
  inspectorOpen = true,
  onToggleInspector,
  canInstallPwa = false,
  onInstallPwa,
  onUndo,
  onRedo,
  onOpenCollab,
  onOpenProjects,
  onCopyProjectDiscord,
  onOpenTeleprompter,
  onOpenScratchpad,
  onOpenInbox,
  inboxNewCount = 0,
  onOpenPalette,
  onOpenHelp,
  onOpenQa,
  onOpenGuide,
  onOpenExport,
  onRenameProject,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const navItems: Array<{ id: StudioView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'studio', label: 'Studio', icon: MonitorPlay },
    { id: 'series', label: 'Seriale', icon: Clapperboard },
    { id: 'booth', label: 'Kabina', icon: Mic },
    { id: 'script', label: 'Scenariusz', icon: FileText },
    { id: 'cast', label: 'Obsada', icon: Users },
    { id: 'casting', label: 'Casting', icon: Wand2 },
  ];

  const recorded = project.cues.filter((c) => c.takes.length > 0).length;
  const approved = project.cues.filter((c) => c.reviewStatus === 'approved').length;
  const onlineCount = Math.max(collabPeers.length, collabSession ? 1 : 0);
  const qaTotal = qaErrorCount + qaWarnCount;

  return (
    <header className="surface-chrome relative z-40 flex h-14 shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4">
      {/* Zone 1: Brand + Project Switcher + Room pill */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          onClick={() => onViewChange('studio')}
          className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-white/20 shadow-[0_0_20px_-4px_rgba(201,59,68,0.65)] transition hover:scale-105 hover:ring-[#e35b64]/70"
          title="Haraka Studio"
        >
          <img src="./haraka-logo.jpg" alt="Haraka Studio" className="h-full w-full object-cover" />
        </button>

        <div className="min-w-0">
          {editingTitle ? (
            <input
              autoFocus
              value={project.title}
              onChange={(e) => onRenameProject(e.target.value)}
              onBlur={() => setEditingTitle(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') setEditingTitle(false);
              }}
              aria-label="Nazwa projektu"
              className="w-36 rounded-md border border-[#e35b64]/60 bg-white/[0.06] px-1.5 py-0.5 text-xs font-semibold text-[#f6eeee] focus:outline-none sm:w-48"
            />
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                onClick={onOpenProjects}
                onDoubleClick={(e) => {
                  e.preventDefault();
                  setEditingTitle(true);
                }}
                className="group flex max-w-[125px] items-center gap-1 truncate rounded-lg px-1.5 py-0.5 text-left transition hover:bg-white/[0.05] sm:max-w-[165px]"
                title="Kliknij: Projekty · Podwójne kliknięcie: zmień nazwę"
              >
                <span className="font-display truncate text-[13px] font-bold text-[#f6eeee]">
                  {project.title}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0 text-[#9c7e83] transition group-hover:text-[#f6eeee]" />
              </button>
              <button
                type="button"
                onClick={onOpenProjects}
                className="hidden shrink-0 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2 py-1 text-[11px] font-semibold text-[#f0dcdc] transition hover:border-[#e35b64]/60 hover:bg-[#c93b44]/20 hover:text-white lg:inline-flex"
                title="Otwórz listę projektów, odcinków w chmurze i historii wersji"
              >
                <FolderOpen className="h-3.5 w-3.5 text-[#e35b64]" />
                <span>Projekty</span>
              </button>
              {onCopyProjectDiscord && (
                <button
                  type="button"
                  onClick={onCopyProjectDiscord}
                  className="hidden shrink-0 items-center gap-1 rounded-lg bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-[#cbb0b5] ring-1 ring-white/[0.07] transition hover:bg-white/[0.09] hover:text-white xl:inline-flex"
                  title="Kopiuj status projektu, % nagrań i obsady na Discorda"
                >
                  <span>Status Discord</span>
                </button>
              )}
            </div>
          )}
          <div className="font-mono-tabular hidden items-center gap-1.5 px-1.5 text-[10px] text-[#9c7e83] sm:flex">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                saveStatus === 'saved'
                  ? 'bg-emerald-400'
                  : saveStatus === 'saving'
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-rose-400'
              }`}
              title={
                saveStatus === 'saved'
                  ? `${collabSession ? 'Zapisano w chmurze' : 'Zapisano lokalnie'} (${new Date(project.updatedAt).toLocaleTimeString('pl-PL')})`
                  : saveStatus === 'saving'
                  ? 'Zapisuję…'
                  : 'Błąd zapisu'
              }
            />
            <span>
              {recorded}/{project.cues.length}
              {approved > 0 ? ` · ${approved} OK` : ''}
            </span>
          </div>
          {qaTotal > 0 && onOpenQa && (
            <button
              type="button"
              onClick={onOpenQa}
              className={`hidden items-center gap-1 rounded-full px-2 py-0.5 font-mono-tabular text-[10px] font-bold transition hover:brightness-110 md:flex ${
                qaErrorCount > 0
                  ? 'border border-rose-500/45 bg-rose-500/18 text-rose-200'
                  : 'border border-amber-400/35 bg-amber-500/15 text-amber-200'
              }`}
              title="Otwórz bezpośrednio listę zgłoszeń kontroli jakości (QA)"
            >
              QA: {qaTotal}
            </button>
          )}
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              className="hidden items-center gap-1 rounded-full border border-[#63e6be]/35 bg-[#63e6be]/10 px-2.5 py-1 text-[11px] font-semibold text-[#b8f7e3] transition hover:bg-[#63e6be]/20 lg:flex"
              title="Otwórz interaktywny przewodnik i listę nowości (Co nowego?)"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Przewodnik</span>
            </button>
          )}
        </div>

        {/* Minimal Room Status Pill */}
        <button
          onClick={onOpenCollab}
          className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
            collabSession
              ? collabStatus === 'connected'
                ? 'bg-emerald-500/12 text-emerald-200 ring-1 ring-emerald-500/30 hover:bg-emerald-500/20'
                : collabStatus === 'error'
                ? 'bg-rose-500/15 text-rose-200 ring-1 ring-rose-500/30'
                : 'bg-amber-500/12 text-amber-200 ring-1 ring-amber-500/30'
              : 'bg-white/[0.045] text-[#e8d5d8] ring-1 ring-white/[0.08] hover:bg-[#c93b44]/20 hover:ring-[#e35b64]/45'
          }`}
          title={
            collabSession
              ? `Pokój ${collabSession.roomId} · ${onlineCount} online${followDirector ? ' · śledzisz reżysera' : ''}`
              : 'Otwórz lub utwórz pokój współpracy (link + PIN)'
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
              <span className="font-mono-tabular hidden xl:inline">{collabSession.roomId}</span>
              <span className="font-mono-tabular font-semibold">{onlineCount}</span>
              {collabSession.isDirector && (
                <span className="hidden rounded bg-[#f6eeee] px-1 text-[9px] font-bold text-[#14070a] lg:inline">
                  LIVE
                </span>
              )}
              {!collabSession.isDirector && followDirector && (
                <span className="hidden rounded bg-[#c93b44] px-1 text-[9px] font-bold text-white lg:inline">
                  SYNC
                </span>
              )}
            </>
          ) : (
            <>
              <Cloud className="h-3.5 w-3.5 text-[#e35b64]" />
              <span className="hidden md:inline">Pokój</span>
            </>
          )}
        </button>
      </div>

      {/* Zone 2: Floating View Capsule */}
      <nav
        className="flex items-center gap-0.5 rounded-xl bg-white/[0.04] p-0.5 ring-1 ring-white/[0.07]"
        aria-label="Widoki studia"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onViewChange(item.id)}
              className={`flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-medium transition sm:px-3 ${
                active
                  ? item.id === 'casting'
                    ? 'bg-gradient-to-r from-[#a8323c] to-[#d9505a] text-white shadow-[0_2px_14px_-2px_rgba(201,59,68,0.6)]'
                    : item.id === 'booth'
                    ? 'bg-[#c93b44] text-white shadow-[0_2px_14px_-2px_rgba(201,59,68,0.6)]'
                    : 'bg-[#f6eeee] font-semibold text-[#14070a] shadow-sm'
                  : 'text-[#c3a8ad] hover:bg-white/[0.06] hover:text-[#f6eeee]'
              }`}
              title={item.label}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Command Palette + Tools Popover + Primary Export CTA */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          onClick={onOpenPalette}
          className="hidden items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-xs text-[#bfa4a9] ring-1 ring-white/[0.07] transition hover:bg-white/[0.08] hover:text-[#f6eeee] sm:flex"
          title="Paleta poleceń (Ctrl+K)"
        >
          <Search className="h-3.5 w-3.5" />
          <kbd className="font-mono-tabular hidden text-[10px] text-[#8f7278] xl:inline">Ctrl+K</kbd>
        </button>

        {/* Compact Tools Menu */}
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ring-1 transition ${
              menuOpen
                ? 'bg-white/[0.1] text-[#f6eeee] ring-white/20'
                : 'bg-white/[0.04] text-[#d6bcc0] ring-white/[0.07] hover:bg-white/[0.08] hover:text-[#f6eeee]'
            }`}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            title="Narzędzia, historia zmian i kontrola jakości"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#e35b64]" />
            <span className="hidden xl:inline">Narzędzia</span>
            {qaTotal > 0 && (
              <span
                className={`flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${
                  qaErrorCount > 0 ? 'bg-rose-500 text-white' : 'bg-amber-400 text-[#14070a]'
                }`}
              >
                {qaTotal}
              </span>
            )}
            {inboxNewCount > 0 && (
              <span
                className="h-2 w-2 rounded-full bg-[#63e6be] shadow-[0_0_8px_#63e6be]"
                title={`Nowe zgłoszenia w skrzynce: ${inboxNewCount}`}
                aria-label={`Nowe zgłoszenia: ${inboxNewCount}`}
              />
            )}
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="surface-glass animate-fade-up absolute top-full right-0 mt-2 w-60 overflow-hidden rounded-2xl p-1.5 text-xs shadow-[0_20px_50px_rgba(0,0,0,0.65)]"
            >
              <div className="mb-1 grid grid-cols-2 gap-1 border-b border-white/[0.06] pb-1.5">
                <button
                  onClick={() => {
                    onUndo();
                    setMenuOpen(false);
                  }}
                  disabled={!canUndo}
                  className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[#e7d4d7] hover:bg-white/[0.07] disabled:opacity-30"
                >
                  <Undo2 className="h-3.5 w-3.5" /> Cofnij
                </button>
                <button
                  onClick={() => {
                    onRedo();
                    setMenuOpen(false);
                  }}
                  disabled={!canRedo}
                  className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[#e7d4d7] hover:bg-white/[0.07] disabled:opacity-30"
                >
                  <Redo2 className="h-3.5 w-3.5" /> Ponów
                </button>
              </div>

              <button
                onClick={() => {
                  onOpenTeleprompter();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#f0e0e2] hover:bg-white/[0.07]"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-[#e35b64]" /> Teleprompter
                </span>
                <kbd className="font-mono-tabular text-[10px] text-[#8f7278]">T</kbd>
              </button>

              <button
                onClick={() => {
                  onOpenScratchpad();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#f0e0e2] hover:bg-white/[0.07]"
              >
                <span className="flex items-center gap-2">
                  <Library className="h-3.5 w-3.5 text-[#e35b64]" /> Bank nagrań
                </span>
                <kbd className="font-mono-tabular text-[10px] text-[#8f7278]">B</kbd>
              </button>

              {onOpenInbox && (
                <button
                  onClick={() => {
                    onOpenInbox();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#f0e0e2] hover:bg-white/[0.07]"
                >
                  <span className="flex items-center gap-2">
                    <Inbox className="h-3.5 w-3.5 text-[#63e6be]" /> Skrzynka zgłoszeń
                  </span>
                  {inboxNewCount > 0 && (
                    <span className="rounded-full bg-[#e35b64] px-1.5 py-0.5 font-mono-tabular text-[9px] font-bold text-white">
                      {inboxNewCount}
                    </span>
                  )}
                </button>
              )}

              {view === 'studio' && onToggleInspector && (
                <button
                  onClick={() => {
                    onToggleInspector();
                    setMenuOpen(false);
                  }}
                  className="hidden w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#f0e0e2] hover:bg-white/[0.07] lg:flex"
                >
                  <span className="flex items-center gap-2">
                    {inspectorOpen ? (
                      <PanelRightClose className="h-3.5 w-3.5 text-[#d9a0a4]" />
                    ) : (
                      <PanelRightOpen className="h-3.5 w-3.5 text-[#d9a0a4]" />
                    )}
                    {inspectorOpen ? 'Ukryj Inspektor' : 'Pokaż Inspektor'}
                  </span>
                </button>
              )}

              <button
                onClick={() => {
                  onOpenPalette();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#f0e0e2] hover:bg-white/[0.07] sm:hidden"
              >
                <span className="flex items-center gap-2">
                  <Search className="h-3.5 w-3.5 text-[#d9a0a4]" /> Paleta poleceń
                </span>
              </button>

              {canInstallPwa && onInstallPwa && (
                <button
                  onClick={() => {
                    onInstallPwa();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg bg-[#c93b44]/16 px-2.5 py-2 text-left font-medium text-[#ffd9dc] hover:bg-[#c93b44]/28"
                >
                  <span className="flex items-center gap-2">
                    <Download className="h-3.5 w-3.5 text-[#e35b64]" /> Zainstaluj aplikację
                  </span>
                  <span className="text-[9px] font-bold uppercase text-[#e35b64]">PWA</span>
                </button>
              )}

              <div className="my-1 border-t border-white/[0.06]" />

              {onOpenGuide && (
                <button
                  onClick={() => {
                    onOpenGuide();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg bg-[#63e6be]/10 px-2.5 py-2 text-left font-medium text-[#c9ffec] hover:bg-[#63e6be]/18"
                >
                  <span className="flex items-center gap-2">
                    <BookOpen className="h-3.5 w-3.5 text-[#63e6be]" /> Przewodnik & Co nowego?
                  </span>
                  <span className="text-[9px] font-bold uppercase text-[#63e6be]">Tour</span>
                </button>
              )}

              <button
                onClick={() => {
                  onOpenHelp();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#f0e0e2] hover:bg-white/[0.07]"
              >
                <span className="flex items-center gap-2">
                  {qaErrorCount > 0 ? (
                    <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <HelpCircle className="h-3.5 w-3.5 text-[#d9a0a4]" />
                  )}
                  Kontrola jakości & Skróty
                </span>
                {qaTotal > 0 ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                      qaErrorCount > 0 ? 'bg-rose-500 text-white' : 'bg-amber-400 text-[#14070a]'
                    }`}
                  >
                    {qaTotal}
                  </span>
                ) : (
                  <kbd className="font-mono-tabular text-[10px] text-[#8f7278]">?</kbd>
                )}
              </button>
            </div>
          )}
        </div>

        <button
          onClick={onOpenExport}
          className="comic-badge flex items-center gap-1.5 rounded-lg bg-[#f6eeee] px-3 py-1.5 text-xs font-semibold text-[#14070a] hover:bg-white"
          title="Eksportuj WAV / Stems / MP4 / WebM / SRT (Ctrl+E)"
        >
          <Download className="h-3.5 w-3.5 stroke-[2.25]" />
          <span className="hidden sm:inline">Eksport</span>
        </button>
      </div>
    </header>
  );
};
