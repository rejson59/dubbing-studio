import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Info,
  Keyboard,
  Search,
  ShieldCheck,
  Wand2,
  X,
} from 'lucide-react';
import type { DubbingProject, QaIssue } from '../types/dubbing';
import { filterShortcuts, SHORTCUT_GROUPS, SHORTCUTS } from '../lib/shortcuts';
import { runProjectQa } from '../lib/qa';
import { formatQaReportText } from '../lib/scriptStats';
import { HIGH_CPS_THRESHOLD } from '../lib/timecode';

interface HelpQaModalProps {
  open: boolean;
  initialTab?: 'shortcuts' | 'qa';
  project: DubbingProject;
  onClose: () => void;
  onJumpToCue: (cueId: string) => void;
  onFixIssue?: (issue: QaIssue) => void;
  onFixAllSafe?: (issues: QaIssue[]) => void;
}

const SAFE_AUTO_FIX_CODES = new Set([
  'LIPSYNC_DRIFT',
  'CLIPPING',
  'OVERLAP_SPEAKER',
  'WHITESPACE_ISSUE',
  'TOO_LONG_LINE',
]);

const FIX_LABELS: Record<string, string> = {
  LIPSYNC_DRIFT: 'Auto-Fit',
  CLIPPING: 'Normalizuj',
  OVERLAP_SPEAKER: 'Rozsuń',
  WHITESPACE_ISSUE: 'Wyczyść spacje',
  TOO_LONG_LINE: 'Podziel linię',
  RETAKE_NEEDED: 'W Kabinie',
  OPEN_COMMENTS: 'Otwórz uwagi',
};

export const HelpQaModal: React.FC<HelpQaModalProps> = ({
  open,
  initialTab = 'shortcuts',
  project,
  onClose,
  onJumpToCue,
  onFixIssue,
  onFixAllSafe,
}) => {
  const [tab, setTab] = useState<'shortcuts' | 'qa'>(initialTab);
  const [shortcutQuery, setShortcutQuery] = useState('');
  const [qaQuery, setQaQuery] = useState('');
  const [qaSeverity, setQaSeverity] = useState<'all' | 'error' | 'warn' | 'info'>('all');
  const [copiedReport, setCopiedReport] = useState(false);
  const [qaCursor, setQaCursor] = useState(0);

  const issues = useMemo(() => (open ? runProjectQa(project) : []), [open, project]);
  const safeIssues = useMemo(
    () => issues.filter((it) => it.cueId && SAFE_AUTO_FIX_CODES.has(it.code)),
    [issues]
  );

  const errorCount = useMemo(() => issues.filter((i) => i.severity === 'error').length, [issues]);
  const warnCount = useMemo(() => issues.filter((i) => i.severity === 'warn').length, [issues]);
  const infoCount = useMemo(() => issues.filter((i) => i.severity === 'info').length, [issues]);

  const filteredShortcuts = useMemo(
    () => filterShortcuts(SHORTCUTS, shortcutQuery),
    [shortcutQuery]
  );

  const filteredIssues = useMemo(() => {
    const q = qaQuery.trim().toLocaleLowerCase('pl-PL');
    return issues.filter((it) => {
      if (qaSeverity !== 'all' && it.severity !== qaSeverity) return false;
      if (q) {
        return `${it.code} ${it.message}`.toLocaleLowerCase('pl-PL').includes(q);
      }
      return true;
    });
  }, [issues, qaQuery, qaSeverity]);

  React.useEffect(() => {
    if (open) {
      setTab(initialTab);
      setCopiedReport(false);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const handleCopyReport = async () => {
    const text = formatQaReportText(project, issues);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 1800);
    } catch {
      /* ignore clipboard denial */
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="animate-fade-up flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.085] bg-[#11080b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setTab('shortcuts')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'shortcuts' ? 'text-[#f6eeee]' : 'text-[#a8898e] hover:text-white'
              }`}
            >
              <Keyboard className="h-4 w-4" /> Skróty klawiszowe
            </button>
            <button
              onClick={() => setTab('qa')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'qa' ? 'text-[#e35b64]' : 'text-[#a8898e] hover:text-white'
              }`}
            >
              <ShieldCheck className="h-4 w-4" /> Kontrola jakości (QA: {issues.length})
            </button>
          </div>
          <button
            onClick={onClose}
            aria-label="Zamknij"
            className="rounded-lg p-1 text-[#a8898e] hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {tab === 'shortcuts' ? (
            <div className="space-y-4">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#96777c]" />
                <input
                  value={shortcutQuery}
                  onChange={(e) => setShortcutQuery(e.target.value)}
                  placeholder="Szukaj skrótu lub akcji (np. nagraj, split, loop, Ctrl)…"
                  className="w-full rounded-xl border border-white/[0.08] bg-[#0c0508] py-2 pr-8 pl-9 text-xs text-white placeholder-[#7d6065] focus:border-[#e35b64] focus:outline-none"
                />
                {shortcutQuery && (
                  <button
                    onClick={() => setShortcutQuery('')}
                    aria-label="Wyczyść wyszukiwanie"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#96777c] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {filteredShortcuts.length === 0 ? (
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-6 text-center text-[#b89a9e]">
                  Brak skrótów pasujących do „{shortcutQuery}”.
                </div>
              ) : (
                SHORTCUT_GROUPS.map((group) => {
                  const entries = filteredShortcuts.filter((s) => s.group === group.id);
                  if (entries.length === 0) return null;
                  return (
                    <div key={group.id} className="space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#e35b64]">
                        {group.label}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {entries.map((s) => (
                          <div
                            key={s.keys + s.description}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2"
                          >
                            <span className="text-[#eadada]">{s.description}</span>
                            <kbd className="font-mono-tabular shrink-0 rounded border border-white/[0.1] bg-[#0c0508] px-2 py-0.5 text-[10px] font-bold text-[#f6eeee]">
                              {s.keys}
                            </kbd>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}

              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#e35b64]">
                  Skróty w Kabinie Aktora
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-[#d6bcc0]">
                  <span><kbd className="rounded bg-black/45 px-1.5 py-0.5 font-mono-tabular text-[#f6eeee]">O</kbd> oryginał</span>
                  <span><kbd className="rounded bg-black/45 px-1.5 py-0.5 font-mono-tabular text-[#f6eeee]">P</kbd> odsłuchaj dubel</span>
                  <span><kbd className="rounded bg-black/45 px-1.5 py-0.5 font-mono-tabular text-[#f6eeee]">A</kbd> zatwierdź OK</span>
                  <span><kbd className="rounded bg-black/45 px-1.5 py-0.5 font-mono-tabular text-[#f6eeee]">X</kbd> powtórka</span>
                  <span><kbd className="rounded bg-black/45 px-1.5 py-0.5 font-mono-tabular text-[#f6eeee]">J/K</kbd> nast./poprz.</span>
                </div>
              </div>
            </div>
          ) : issues.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-10 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-400" />
              <div className="text-sm font-bold text-emerald-200">Projekt wygląda świetnie!</div>
              <p className="text-[#b89a9e]">Brak kolizji czasowych, pustych kwestii ani problemów z głośnością / napisami.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {([
                    { id: 'all', label: `Wszystkie (${issues.length})` },
                    { id: 'error', label: `Błędy (${errorCount})` },
                    { id: 'warn', label: `Uwagi (${warnCount})` },
                    { id: 'info', label: `Info (${infoCount})` },
                  ] as const).map((pill) => (
                    <button
                      key={pill.id}
                      onClick={() => setQaSeverity(pill.id)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        qaSeverity === pill.id
                          ? 'bg-[#c93b44] text-[#fff7f7]'
                          : 'border border-white/[0.08] bg-white/[0.03] text-[#c7a7ac] hover:bg-white/[0.07]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {filteredIssues.some((it) => it.cueId) && (
                    <button
                      onClick={() => {
                        const jumpable = filteredIssues.filter((it) => Boolean(it.cueId));
                        if (jumpable.length === 0) return;
                        const target = jumpable[qaCursor % jumpable.length];
                        setQaCursor((prev) => (prev + 1) % jumpable.length);
                        onJumpToCue(target.cueId!);
                        onClose();
                      }}
                      className="flex items-center gap-1 rounded-lg border border-[#e35b64]/45 bg-[#c93b44]/18 px-2.5 py-1 text-[11px] font-semibold text-[#ffd6d9] hover:bg-[#c93b44]/30"
                      title="Skocz do kolejnego problemu z listy"
                    >
                      <ArrowRight className="h-3.5 w-3.5" /> Następny problem
                    </button>
                  )}
                  <button
                    onClick={handleCopyReport}
                    className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-[#f2dede] hover:bg-white/[0.08]"
                  >
                    {copiedReport ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedReport ? 'Skopiowano raport!' : 'Kopiuj raport QA'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#9f8286]">
                <span>Jednolity próg tempa napisów: ≤ <strong className="text-[#f2dede]">{HIGH_CPS_THRESHOLD} zn./s</strong> · maks. 2 linie</span>
                {safeIssues.length > 0 && <span>{safeIssues.length} gotowych do auto-naprawy</span>}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#96777c]" />
                <input
                  value={qaQuery}
                  onChange={(e) => setQaQuery(e.target.value)}
                  placeholder="Filtruj po kodzie lub treści (np. CPS, OVERLAP, Mylo)…"
                  className="w-full rounded-xl border border-white/[0.08] bg-[#0c0508] py-1.5 pr-3 pl-9 text-xs text-white placeholder-[#7d6065] focus:border-[#e35b64] focus:outline-none"
                />
              </div>

              {safeIssues.length > 0 && onFixAllSafe && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e35b64]/35 bg-[#c93b44]/12 px-3 py-2.5">
                  <div className="text-[11px] text-[#f2dede]">
                    <strong>{safeIssues.length}</strong>{' '}
                    {safeIssues.length === 1
                      ? 'problem można naprawić automatycznie'
                      : 'problemów można naprawić automatycznie'}{' '}
                    (Auto-Fit, normalizacja, rozsunięcie, spacje, podział długich linii — 1 krok Cofnij).
                  </div>
                  <button
                    onClick={() => onFixAllSafe(safeIssues)}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[#c93b44] px-3 py-1.5 text-[11px] font-bold text-[#fff7f7] transition hover:brightness-110"
                  >
                    <Wand2 className="h-3.5 w-3.5" /> Napraw wszystkie ({safeIssues.length})
                  </button>
                </div>
              )}

              {filteredIssues.length === 0 ? (
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-6 text-center text-[#b89a9e]">
                  Brak zgłoszeń dla wybranego filtra.
                </div>
              ) : (
                filteredIssues.map((it) => {
                  const Icon = it.severity === 'error' ? AlertTriangle : it.severity === 'warn' ? AlertTriangle : Info;
                  const tone =
                    it.severity === 'error'
                      ? 'border-rose-500/40 bg-rose-950/30 text-rose-100'
                      : it.severity === 'warn'
                      ? 'border-amber-500/35 bg-amber-950/25 text-amber-100'
                      : 'border-white/[0.08] bg-white/[0.03] text-[#eadada]';
                  const fixLabel = FIX_LABELS[it.code];
                  return (
                    <div key={it.id} className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-3 ${tone}`}>
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold">{it.code}</div>
                          <div className="text-[11px] opacity-85">{it.message}</div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {fixLabel && onFixIssue && it.cueId && (
                          <button
                            onClick={() => {
                              onFixIssue(it);
                              if (it.code === 'RETAKE_NEEDED' || it.code === 'OPEN_COMMENTS') onClose();
                            }}
                            className="flex items-center gap-1 rounded-lg bg-[#c93b44] px-2.5 py-1 text-[11px] font-bold text-[#fff7f7] transition hover:brightness-110"
                          >
                            <Wand2 className="h-3 w-3" /> {fixLabel}
                          </button>
                        )}
                        {it.cueId && (
                          <button
                            onClick={() => {
                              onJumpToCue(it.cueId!);
                              onClose();
                            }}
                            className="rounded-lg bg-black/35 px-2.5 py-1 text-[11px] font-semibold hover:bg-black/55"
                          >
                            Pokaż
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
