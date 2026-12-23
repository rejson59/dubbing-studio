import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, CornerDownLeft, Search } from 'lucide-react';
import { searchCommands, type CommandDef } from '../lib/commandPalette';
import { RECENT_COMMANDS_KEY, recordRecentCommand } from '../lib/studioGuide';

interface CommandPaletteModalProps {
  open: boolean;
  commands: CommandDef[];
  onExecute: (commandId: string) => void;
  onClose: () => void;
}

const QUICK_CHIPS = [
  { id: 'help.guide', label: 'Przewodnik' },
  { id: 'project.openTrailer', label: 'Zwiastun' },
  { id: 'project.qa', label: 'QA' },
  { id: 'project.export', label: 'Eksport' },
  { id: 'script.cleanTypography', label: 'Wyczyść spacje' },
] as const;

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  commands,
  onExecute,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(RECENT_COMMANDS_KEY) ?? '[]');
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const res = searchCommands(commands, query);
    if (query.trim()) return res;
    const recentSet = new Set(recentIds);
    const recents = recentIds
      .map((id) => commands.find((c) => c.id === id))
      .filter((c): c is CommandDef => Boolean(c));
    return [...recents, ...res.filter((c) => !recentSet.has(c.id))];
  }, [commands, query, recentIds]);

  useEffect(() => {
    if (activeIdx >= filtered.length) setActiveIdx(0);
  }, [filtered.length, activeIdx]);

  if (!open) return null;

  const runItem = (it: CommandDef | undefined) => {
    if (!it) return;
    const nextRecent = recordRecentCommand(recentIds, it.id, 5);
    setRecentIds(nextRecent);
    try {
      localStorage.setItem(RECENT_COMMANDS_KEY, JSON.stringify(nextRecent));
    } catch {
      /* ignore */
    }
    onClose();
    onExecute(it.id);
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center bg-black/70 p-4 pt-20 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="surface-glass animate-fade-up w-full max-w-xl overflow-hidden rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-overlay/[0.06] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runItem(filtered[activeIdx]);
              }
            }}
            placeholder="Wpisz polecenie (np. przewodnik, zwiastun, eksport, srt, dsp)…"
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="rounded border border-overlay/[0.1] bg-overlay/[0.05] px-1.5 py-0.5 text-[12px] text-[var(--text-secondary)]">
            Esc
          </kbd>
        </div>

        {/* Quick-access chips */}
        {!query.trim() && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-overlay/[0.05] bg-overlay/[0.06] px-4 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_CHIPS.map((chip) => {
                const cmd = commands.find((c) => c.id === chip.id);
                if (!cmd) return null;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => runItem(cmd)}
                    className="rounded-full border border-overlay/[0.09] bg-overlay/[0.04] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--accent-ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]"
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
            <span className="font-mono-tabular text-[12px] text-[var(--text-muted)]">
              {filtered.length} akcji
            </span>
          </div>
        )}

        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-secondary)]">Brak pasujących poleceń.</div>
          ) : (
            filtered.map((it, idx) => {
              const isRecent = !query.trim() && recentIds.includes(it.id);
              return (
                <button
                  key={it.id}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => runItem(it)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                    idx === activeIdx ? 'bg-[var(--accent)]/24 text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-overlay/[0.05]'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded bg-overlay/[0.06] px-1.5 py-0.5 text-[12px] font-semibold uppercase text-[var(--text-secondary)]">
                      {isRecent && <Clock className="h-2.5 w-2.5 text-emerald-400" />}
                      {it.group}
                    </span>
                    <span className="truncate font-semibold">{it.label}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {it.shortcut && (
                      <kbd className="font-mono-tabular rounded border border-overlay/[0.1] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[12px] text-[var(--text-primary)]">
                        {it.shortcut}
                      </kbd>
                    )}
                    {idx === activeIdx && <CornerDownLeft className="h-3.5 w-3.5 text-[var(--text-primary)]" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
