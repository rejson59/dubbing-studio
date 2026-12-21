import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Keyboard, ShieldCheck, X } from 'lucide-react';
import type { DubbingProject } from '../types/dubbing';
import { SHORTCUTS } from '../lib/shortcuts';
import { runProjectQa } from '../lib/qa';

interface HelpQaModalProps {
  open: boolean;
  initialTab?: 'shortcuts' | 'qa';
  project: DubbingProject;
  onClose: () => void;
  onJumpToCue: (cueId: string) => void;
}

export const HelpQaModal: React.FC<HelpQaModalProps> = ({
  open,
  initialTab = 'shortcuts',
  project,
  onClose,
  onJumpToCue,
}) => {
  const [tab, setTab] = useState<'shortcuts' | 'qa'>(initialTab);
  const issues = useMemo(() => (open ? runProjectQa(project) : []), [open, project]);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="animate-fade-up flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.085] bg-[#11080b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setTab('shortcuts')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'shortcuts' ? 'text-[#f6eeee]' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Keyboard className="h-4 w-4" /> Skróty klawiszowe
            </button>
            <button
              onClick={() => setTab('qa')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'qa' ? 'text-[#e35b64]' : 'text-slate-400 hover:text-white'
              }`}
            >
              <ShieldCheck className="h-4 w-4" /> Kontrola jakości (QA: {issues.length})
            </button>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {tab === 'shortcuts' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {SHORTCUTS.map((s) => (
                <div
                  key={s.keys + s.description}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#1b0c11] px-3 py-2"
                >
                  <span className="text-slate-200">{s.description}</span>
                  <kbd className="font-mono-tabular shrink-0 rounded border border-[#303b52] bg-[#0c0508] px-2 py-0.5 text-[10px] font-bold text-[#f6eeee]">
                    {s.keys}
                  </kbd>
                </div>
              ))}
            </div>
          ) : issues.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-10 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-400" />
              <div className="text-sm font-bold text-emerald-200">Projekt wygląda świetnie!</div>
              <p className="text-slate-400">Brak kolizji czasowych, pustych kwestii ani problemów z głośnością / napisami.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {issues.map((it) => {
                const Icon = it.severity === 'error' ? AlertTriangle : it.severity === 'warn' ? AlertTriangle : Info;
                const tone =
                  it.severity === 'error'
                    ? 'border-red-500/45 bg-red-950/30 text-red-200'
                    : it.severity === 'warn'
                      ? 'border-amber-500/40 bg-amber-950/25 text-amber-100'
                      : 'border-cyan-500/35 bg-cyan-950/20 text-cyan-100';
                return (
                  <div key={it.id} className={`flex items-start justify-between gap-3 rounded-xl border p-3 ${tone}`}>
                    <div className="flex items-start gap-2.5">
                      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <div className="font-bold">{it.code}</div>
                        <div className="text-[11px] opacity-85">{it.message}</div>
                      </div>
                    </div>
                    {it.cueId && (
                      <button
                        onClick={() => {
                          onJumpToCue(it.cueId!);
                          onClose();
                        }}
                        className="shrink-0 rounded-lg bg-black/30 px-2.5 py-1 text-[11px] font-bold hover:bg-black/50"
                      >
                        Pokaż
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
