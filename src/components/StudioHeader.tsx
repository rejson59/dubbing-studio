import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Bot,
  ChevronDown,
  Cloud,
  Download,
  FileText,
  HelpCircle,
  Inbox,
  Library,
  ListChecks,
  Mic,
  MonitorPlay,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  Redo2,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
  Users,
  Wand2,
} from 'lucide-react';
import type { CollabPeer, CollabSession, DubbingProject, StudioView } from '../types/dubbing';
import { APP_BUILD_ID, APP_RELEASE, formatAppBuildLabel } from '../lib/appBuild';
import type { RoomSyncStatus } from '../lib/roomSyncQueue';

/** One short label for both the local save and the room save; the more urgent state wins. */
function describeSave(props: Pick<StudioShellProps, 'saveStatus' | 'syncStatus' | 'syncError' | 'collabSession'>) {
  const { saveStatus, syncStatus, syncError, collabSession } = props;
  if (saveStatus === 'error') {
    return { tone: 'bg-rose-400', label: 'Błąd zapisu', hint: 'Nie udało się zapisać na tym urządzeniu. Sprawdź wolne miejsce.' };
  }
  if (collabSession && syncStatus === 'error') {
    return {
      tone: 'bg-rose-400',
      label: 'Czeka na wysłanie',
      hint: `Zapisane na tym urządzeniu. Pokój nie odpowiada, ponawiam wysyłanie. ${syncError ?? ''}`.trim(),
    };
  }
  if (saveStatus === 'saving') return { tone: 'bg-amber-400 animate-pulse', label: 'Zapisuję…', hint: 'Zapisuję na tym urządzeniu' };
  if (collabSession && syncStatus === 'syncing') {
    return { tone: 'bg-amber-400 animate-pulse', label: 'Wysyłam…', hint: 'Zapisane na tym urządzeniu, wysyłam do pokoju' };
  }
  if (collabSession && syncStatus === 'synced') return { tone: 'bg-emerald-400', label: 'Zapisane w pokoju', hint: 'Zapisane na tym urządzeniu i w pokoju' };
  if (collabSession) {
    return { tone: 'bg-sky-400', label: 'Tylko na tym urządzeniu', hint: 'Zapisane na tym urządzeniu. Do pokoju trafi samo, a najpóźniej po pierwszej zmianie.' };
  }
  return { tone: 'bg-emerald-400', label: 'Zapisane', hint: 'Zapisane na tym urządzeniu' };
}

export interface StudioShellProps {
  project: DubbingProject;
  view: StudioView;
  onViewChange: (view: StudioView) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  saveStatus: 'saved' | 'saving' | 'error';
  /** Has the open project reached the room? */
  syncStatus: RoomSyncStatus;
  syncError: string | null;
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
  projectsOpen?: boolean;
  onCopyProjectDiscord?: () => void;
  onOpenTeleprompter: () => void;
  onOpenScratchpad: () => void;
  onOpenDiscordBot: () => void;
  onOpenInbox?: () => void;
  inboxNewCount?: number;
  onOpenPalette: () => void;
  onOpenHelp: () => void;
  onOpenQa?: () => void;
  onOpenGuide?: () => void;
  onOpenExport: () => void;
  onRenameProject: (title: string) => void;
}

const NAV_ITEMS: Array<{ id: StudioView; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'studio', label: 'Studio', shortLabel: 'Studio', icon: MonitorPlay },
  { id: 'booth', label: 'Kabina', shortLabel: 'Kabina', icon: Mic },
  { id: 'tasks', label: 'Zadania', shortLabel: 'Zadania', icon: ListChecks },
  { id: 'script', label: 'Scenariusz', shortLabel: 'Skrypt', icon: FileText },
  { id: 'cast', label: 'Obsada', shortLabel: 'Obsada', icon: Users },
  { id: 'casting', label: 'Casting', shortLabel: 'Casting', icon: Wand2 },
  { id: 'discord', label: 'Discord', shortLabel: 'Discord', icon: Bot },
];

/**
 * Floating Left Vertical App Rail (Haraka Studio)
 * Replaces the legacy full-width horizontal tab header.
 */
export const StudioRail: React.FC<StudioShellProps> = ({
  view,
  onViewChange,
  theme,
  onToggleTheme,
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
  onCopyProjectDiscord,
  onOpenTeleprompter,
  onOpenScratchpad,
  onOpenDiscordBot,
  onOpenInbox,
  inboxNewCount = 0,
  onOpenPalette,
  onOpenHelp,
  onOpenQa,
  onOpenGuide,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const qaTotal = qaErrorCount + qaWarnCount;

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

  return (
    <aside
      aria-label="Nawigacja główna"
      className="studio-island relative z-50 hidden w-[84px] shrink-0 flex-col items-center justify-between gap-2 py-3 md:flex"
    >
      {/* Top: Brand + Icon-Only Primary Navigation (with hover pill tooltips) */}
      <div className="flex min-h-0 w-full flex-col items-center gap-3">
        <button
          onClick={() => onViewChange('studio')}
          className="group relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-2xl ring-1 ring-overlay/15 shadow-[0_8px_24px_-8px_rgba(182,67,76,0.7)] transition hover:scale-105"
          title="Haraka Studio"
          aria-label="Haraka Studio"
        >
          <img src="./haraka-logo.jpg" alt="Haraka Studio" className="h-full w-full object-cover" />
        </button>

        <div className="h-px w-6 bg-[var(--border-island)]" />

        <nav className="flex min-h-0 w-full flex-col items-stretch gap-1 overflow-y-auto px-1.5" aria-label="Widoki studia">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onViewChange(item.id)}
                className={`flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl py-2 text-[12px] font-medium transition ${
                  active
                    ? item.id === 'booth'
                      ? 'bg-[var(--accent-hover)] text-white shadow-[0_10px_24px_-8px_rgba(244,63,94,0.75)]'
                      : 'bg-[var(--accent)] text-white shadow-[0_10px_24px_-8px_rgba(182,67,76,0.8)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="h-[19px] w-[19px]" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom: build id, search, theme, tools */}
      <div className="flex w-full shrink-0 flex-col items-center gap-1.5 px-1.5">
        <span
          className="font-mono-tabular w-full truncate rounded-lg bg-[var(--bg-subtle)] px-1 py-1 text-center text-[11px] font-bold tracking-wide text-[var(--accent-text)]"
          title={`Wersja v${APP_RELEASE} · ${APP_BUILD_ID}`}
          aria-label={`Wersja v${APP_RELEASE}`}
        >
          {formatAppBuildLabel(APP_BUILD_ID)}
        </span>
        <button
          onClick={onOpenPalette}
          className="group relative flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          title="Paleta poleceń (Ctrl+K)"
          aria-label="Paleta poleceń"
        >
          <Search className="h-[18px] w-[18px]" />
          <span className="surface-glass pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold text-[var(--text-primary)] opacity-0 shadow-xl transition duration-150 group-hover:translate-x-0.5 group-hover:opacity-100">
            Szukaj · Ctrl+K
          </span>
        </button>

        <button
          onClick={onToggleTheme}
          className="group relative flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          title={theme === 'dark' ? 'Przełącz na jasny motyw (Alabaster Rose)' : 'Przełącz na ciemny motyw (Crimson Eclipse)'}
          aria-label="Zmień motyw jasny lub ciemny"
        >
          {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          <span className="surface-glass pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold text-[var(--text-primary)] opacity-0 shadow-xl transition duration-150 group-hover:translate-x-0.5 group-hover:opacity-100">
            {theme === 'dark' ? 'Jasny motyw' : 'Ciemny motyw'}
          </span>
        </button>

        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className={`group relative flex h-9 w-9 items-center justify-center rounded-xl transition ${
              menuOpen
                ? 'bg-[var(--accent)]/20 text-[var(--accent-text)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
            }`}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            title="Narzędzia, QA, Przewodnik"
            aria-label="Narzędzia studia"
          >
            <SlidersHorizontal className="h-[18px] w-[18px]" />
            {(qaTotal > 0 || inboxNewCount > 0) && (
              <span
                className={`absolute top-1.5 right-1.5 h-2 w-2 rounded-full ${
                  qaErrorCount > 0 ? 'bg-rose-500' : inboxNewCount > 0 ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            )}
            {!menuOpen && (
              <span className="surface-glass pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold text-[var(--text-primary)] opacity-0 shadow-xl transition duration-150 group-hover:translate-x-0.5 group-hover:opacity-100">
                Narzędzia
              </span>
            )}
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="surface-glass animate-fade-up absolute bottom-0 left-full ml-3 w-64 overflow-hidden rounded-2xl p-2 text-xs"
            >
              <div className="mb-1.5 grid grid-cols-2 gap-1 border-b border-[var(--border-island)] pb-1.5">
                <button
                  onClick={() => {
                    onUndo();
                    setMenuOpen(false);
                  }}
                  disabled={!canUndo}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] py-1.5 font-medium transition hover:brightness-110 disabled:opacity-30"
                >
                  <Undo2 className="h-3.5 w-3.5" /> Cofnij
                </button>
                <button
                  onClick={() => {
                    onRedo();
                    setMenuOpen(false);
                  }}
                  disabled={!canRedo}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] py-1.5 font-medium transition hover:brightness-110 disabled:opacity-30"
                >
                  <Redo2 className="h-3.5 w-3.5" /> Ponów
                </button>
              </div>

              <button
                onClick={() => {
                  onOpenTeleprompter();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--bg-subtle)]"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Teleprompter
                </span>
                <kbd className="font-mono-tabular text-[12px] text-[var(--text-muted)]">T</kbd>
              </button>

              <button
                onClick={() => {
                  onOpenScratchpad();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--bg-subtle)]"
              >
                <span className="flex items-center gap-2">
                  <Library className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Bank nagrań
                </span>
                <kbd className="font-mono-tabular text-[12px] text-[var(--text-muted)]">B</kbd>
              </button>

              {onOpenInbox && (
                <button
                  onClick={() => {
                    onOpenInbox();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--bg-subtle)]"
                >
                  <span className="flex items-center gap-2">
                    <Inbox className="h-3.5 w-3.5 text-emerald-400" /> Skrzynka zgłoszeń
                  </span>
                  {inboxNewCount > 0 && (
                    <span className="rounded-full bg-emerald-500 px-1.5 py-0.5 font-mono-tabular text-[12px] font-bold text-white">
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
                  className="hidden w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--bg-subtle)] lg:flex"
                >
                  {inspectorOpen ? (
                    <PanelRightClose className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  ) : (
                    <PanelRightOpen className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  )}
                  <span>{inspectorOpen ? 'Ukryj Inspektor' : 'Pokaż Inspektor'}</span>
                </button>
              )}

              {onCopyProjectDiscord && (
                <button
                  onClick={() => {
                    onCopyProjectDiscord();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--bg-subtle)]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Kopiuj status na Discorda
                </button>
              )}

              <button
                onClick={() => {
                  onOpenDiscordBot();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--bg-subtle)]"
              >
                <Bot className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Discord
              </button>

              {canInstallPwa && onInstallPwa && (
                <button
                  onClick={() => {
                    onInstallPwa();
                    setMenuOpen(false);
                  }}
                  className="mt-1 flex w-full items-center justify-between rounded-xl bg-[var(--accent)]/15 px-2.5 py-2 text-left font-medium text-[var(--accent-text)] hover:bg-[var(--accent)]/25"
                >
                  <span className="flex items-center gap-2">
                    <Download className="h-3.5 w-3.5" /> Zainstaluj aplikację
                  </span>
                  <span className="text-[12px] font-bold uppercase">PWA</span>
                </button>
              )}

              <div className="my-1 border-t border-[var(--border-island)]" />

              {onOpenGuide && (
                <button
                  onClick={() => {
                    onOpenGuide();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--bg-subtle)]"
                >
                  <BookOpen className="h-3.5 w-3.5 text-emerald-400" /> Przewodnik & Co nowego
                </button>
              )}

              <button
                onClick={() => {
                  if (onOpenQa) onOpenQa();
                  else onOpenHelp();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--bg-subtle)]"
              >
                <span className="flex items-center gap-2">
                  {qaErrorCount > 0 ? (
                    <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <HelpCircle className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  )}
                  Kontrola jakości & Skróty
                </span>
                {qaTotal > 0 ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[12px] font-bold ${
                      qaErrorCount > 0 ? 'bg-rose-500 text-white' : 'bg-amber-500 text-[#09090b]'
                    }`}
                  >
                    {qaTotal}
                  </span>
                ) : (
                  <kbd className="font-mono-tabular text-[12px] text-[var(--text-muted)]">?</kbd>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};

/**
 * Ultra-Clean Floating Top Context Bar (project title + progress + room + Export)
 */
export const StudioTopBar: React.FC<StudioShellProps> = ({
  project,
  onViewChange,
  theme,
  onToggleTheme,
  saveStatus,
  syncStatus,
  syncError,
  collabSession,
  collabStatus,
  collabPeers,
  followDirector,
  onOpenCollab,
  onOpenProjects,
  projectsOpen = false,
  onOpenExport,
  onRenameProject,
}) => {
  const save = describeSave({ saveStatus, syncStatus, syncError, collabSession });
  const [editingTitle, setEditingTitle] = useState(false);
  const recorded = project.cues.filter((c) => c.takes.length > 0).length;
  const total = project.cues.length;
  const pct = total > 0 ? Math.round((recorded / total) * 100) : 0;
  const onlineCount = Math.max(1, collabPeers.length);

  return (
    <header className="studio-island relative z-40 flex h-12 shrink-0 items-center justify-between gap-3 px-3.5 sm:px-4">
      {/* Left: Project title + live save status + minimal progress pill */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          onClick={() => onViewChange('studio')}
          className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-xl ring-1 ring-overlay/15 md:hidden"
          title="Haraka Studio"
        >
          <img src="./haraka-logo.jpg" alt="Haraka Studio" className="h-full w-full object-cover" />
        </button>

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
            className="w-44 rounded-xl border border-[var(--accent)]/60 bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] focus:outline-none sm:w-64"
          />
        ) : (
          <button
            onClick={onOpenProjects}
            onDoubleClick={(e) => {
              e.preventDefault();
              setEditingTitle(true);
            }}
            aria-expanded={projectsOpen}
            aria-haspopup="dialog"
            className="group flex min-w-0 max-w-[210px] items-center gap-2 rounded-xl px-1.5 py-1 text-left transition hover:bg-[var(--bg-subtle)] sm:max-w-[340px]"
            title="Kliknij: lista filmów · Dwuklik: zmień nazwę"
          >
            <span className="font-display truncate text-[14px] font-bold text-[var(--text-primary)]">
              {project.title}
            </span>
            <span className="flex shrink-0 items-center gap-1.5" title={save.hint} role="status">
              <span className={`h-2 w-2 shrink-0 rounded-full ${save.tone}`} />
              <span className="hidden text-[12px] font-medium text-[var(--text-secondary)] lg:inline">{save.label}</span>
              <span className="sr-only lg:hidden">{save.label}</span>
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition group-hover:text-[var(--text-primary)] ${projectsOpen ? 'rotate-180' : ''}`}
            />
          </button>
        )}

        <div className="hidden items-center gap-2 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 sm:flex">
          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-overlay/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[var(--accent)] to-[var(--text-muted)] transition-all duration-300"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
          <span className="font-mono-tabular text-[12px] font-medium text-[var(--text-secondary)]">
            {recorded}/{total}
          </span>
        </div>
        <span
          className="font-mono-tabular hidden rounded-full bg-[var(--bg-subtle)] px-2 py-1 text-[11px] font-bold tracking-wide text-[var(--accent-text)] sm:inline"
          title={`Wersja v${APP_RELEASE} · ${APP_BUILD_ID}`}
        >
          {formatAppBuildLabel(APP_BUILD_ID)}
        </span>
      </div>

      {/* Right: Mobile theme toggle, Room icon, Primary Indigo Export icon */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          onClick={onToggleTheme}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] md:hidden"
          title={theme === 'dark' ? 'Jasny motyw' : 'Ciemny motyw'}
          aria-label="Zmień motyw"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          onClick={onOpenCollab}
          className={`flex h-8 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition ${
            collabSession
              ? collabStatus === 'connected'
                ? 'bg-emerald-500/12 px-2.5 text-emerald-400 hover:bg-emerald-500/20'
                : collabStatus === 'error'
                ? 'bg-rose-500/15 px-2.5 text-rose-400'
                : 'bg-amber-500/12 px-2.5 text-amber-400'
              : 'w-8 bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
          title={
            collabSession
              ? `Pokój ${collabSession.roomId} · ${onlineCount} online${followDirector ? ' · śledzisz reżysera' : ''}`
              : 'Otwórz lub utwórz pokój współpracy'
          }
          aria-label="Pokój współpracy"
        >
          {collabSession ? (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <Radio className="h-3.5 w-3.5" />
              <span className="font-mono-tabular">{onlineCount}</span>
            </>
          ) : (
            <Cloud className="h-4 w-4" />
          )}
        </button>

        <button
          onClick={onOpenExport}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-[0_8px_24px_-8px_rgba(182,67,76,0.8)] transition hover:bg-[var(--accent)] active:scale-[0.96]"
          title="Eksportuj WAV / Stems / MP4 / WebM / SRT (Ctrl+E)"
          aria-label="Eksportuj projekt"
        >
          <Download className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
};

/**
 * Mobile bottom navigation dock (< md)
 */
export const StudioMobileNav: React.FC<{ view: StudioView; onViewChange: (view: StudioView) => void }> = ({
  view,
  onViewChange,
}) => (
  <nav
    className="studio-island flex shrink-0 items-center justify-around px-0.5 py-1 md:hidden"
    aria-label="Nawigacja mobilna"
  >
    {/* Seven tabs fit on a phone; Discord is in the menu at the top. */}
    {NAV_ITEMS.filter((item) => item.id !== 'discord').map((item) => {
      const Icon = item.icon;
      const active = view === item.id;
      return (
        <button
          key={item.id}
          onClick={() => onViewChange(item.id)}
          aria-current={active ? 'page' : undefined}
          className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[12px] leading-tight transition ${
            active
              ? item.id === 'booth'
                ? 'bg-[var(--accent-hover)] text-white'
                : 'bg-[var(--accent)] text-white'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <Icon className="h-[18px] w-[18px]" />
          <span className="max-w-full truncate">{item.shortLabel}</span>
        </button>
      );
    })}
  </nav>
);

export const StudioHeader: React.FC<StudioShellProps> = (props) => <StudioTopBar {...props} />;
