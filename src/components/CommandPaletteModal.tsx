import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search } from 'lucide-react';
import { searchCommands, type CommandDef } from '../lib/commandPalette';

interface CommandPaletteModalProps {
  open: boolean;
  commands: CommandDef[];
  onExecute: (commandId: string) => void;
  onClose: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  commands,
  onExecute,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => searchCommands(commands, query), [commands, query]);

  useEffect(() => {
    if (activeIdx >= filtered.length) setActiveIdx(0);
  }, [filtered.length, activeIdx]);

  if (!open) return null;

  const runItem = (it: CommandDef | undefined) => {
    if (!it) return;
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
        className="animate-fade-up w-full max-w-xl overflow-hidden rounded-2xl border border-[#2f394f] bg-[#11080b] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-white/[0.06] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#f6eeee]" />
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
            placeholder="Wpisz polecenie (np. nagraj, eksport, srt, dsp, marker)…"
            className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="rounded border border-[#2b3448] bg-[#1a202d] px-1.5 py-0.5 text-[10px] text-slate-400">Esc</kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">Brak pasujących poleceń.</div>
          ) : (
            filtered.map((it, idx) => (
              <button
                key={it.id}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => runItem(it)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                  idx === activeIdx ? 'bg-[#c93b44]/20 text-white' : 'text-slate-300 hover:bg-[#1b2231]'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="rounded bg-[#1e2636] px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-400">
                    {it.group}
                  </span>
                  <span className="truncate font-semibold">{it.label}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {it.shortcut && (
                    <kbd className="font-mono-tabular rounded border border-[#2d364b] bg-[#0f0609] px-1.5 py-0.5 text-[10px] text-[#f6eeee]">
                      {it.shortcut}
                    </kbd>
                  )}
                  {idx === activeIdx && <CornerDownLeft className="h-3.5 w-3.5 text-[#f6eeee]" />}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
