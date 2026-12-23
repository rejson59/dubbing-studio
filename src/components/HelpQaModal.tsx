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
      <div className="animate-fade-up flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-overlay/[0.085] bg-[var(--bg-panel)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-overlay/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setTab('shortcuts')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'shortcuts' ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Keyboard className="h-4 w-4" /> Skróty klawiszowe
            </button>
            <button
              onClick={() => setTab('qa')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'qa' ? 'text-[var(--accent-text)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" /> Kontrola jakości (QA: {issues.length})
            </button>
          </div>
          <button
            onClick={onClose}
            aria-label="Zamknij"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-overlay/[0.06] hover:text-[var(--text-primary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {tab === 'shortcuts' ? (
            <div className="space-y-4">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  value={shortcutQuery}
                  onChange={(e) => setShortcutQuery(e.target.value)}
                  placeholder="Szukaj skrótu lub akcji (np. nagraj, split, loop, Ctrl)…"
                  className="w-full rounded-xl border border-overlay/[0.08] bg-[var(--bg-panel)] py-2 pr-8 pl-9 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                {shortcutQuery && (
                  <button
                    onClick={() => setShortcutQuery('')}
                    aria-label="Wyczyść wyszukiwanie"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {filteredShortcuts.length === 0 ? (
                <div className="rounded-xl border border-overlay/[0.06] bg-overlay/[0.02] p-6 text-center text-[var(--text-secondary)]">
                  Brak skrótów pasujących do „{shortcutQuery}”.
                </div>
              ) : (
                SHORTCUT_GROUPS.map((group) => {
                  const entries = filteredShortcuts.filter((s) => s.group === group.id);
                  if (entries.length === 0) return null;
                  return (
                    <div key={group.id} className="space-y-2">
                      <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                        {group.label}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {entries.map((s) => (
                          <div
                            key={s.keys + s.description}
                            className="flex items-center justify-between gap-2 rounded-xl border border-overlay/[0.06] bg-overlay/[0.025] px-3 py-2"
                          >
                            <span className="text-[var(--text-primary)]">{s.description}</span>
                            <kbd className="font-mono-tabular shrink-0 rounded border border-overlay/[0.1] bg-[var(--bg-panel)] px-2 py-0.5 text-[12px] font-bold text-[var(--text-primary)]">
                              {s.keys}
                            </kbd>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}

              <div className="rounded-xl border border-overlay/[0.06] bg-overlay/[0.02] p-3">
                <div className="mb-1.5 text-[12px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                  Skróty w Kabinie Aktora
                </div>
                <div className="flex flex-wrap gap-3 text-[12px] text-[var(--text-secondary)]">
                  <span><kbd className="rounded bg-overlay/[0.06] px-1.5 py-0.5 font-mono-tabular text-[var(--text-primary)]">O</kbd> oryginał</span>
                  <span><kbd className="rounded bg-overlay/[0.06] px-1.5 py-0.5 font-mono-tabular text-[var(--text-primary)]">P</kbd> odsłuchaj dubel</span>
                  <span><kbd className="rounded bg-overlay/[0.06] px-1.5 py-0.5 font-mono-tabular text-[var(--text-primary)]">A</kbd> zatwierdź OK</span>
                  <span><kbd className="rounded bg-overlay/[0.06] px-1.5 py-0.5 font-mono-tabular text-[var(--text-primary)]">X</kbd> powtórka</span>
                  <span><kbd className="rounded bg-overlay/[0.06] px-1.5 py-0.5 font-mono-tabular text-[var(--text-primary)]">J/K</kbd> nast./poprz.</span>
                </div>
              </div>
            </div>
          ) : issues.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-10 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-400" />
              <div className="text-sm font-bold text-emerald-200">Projekt wygląda świetnie!</div>
              <p className="text-[var(--text-secondary)]">Brak kolizji czasowych, pustych kwestii ani problemów z głośnością / napisami.</p>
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
                      className={`rounded-full px-2.5 py-1 text-[12px] font-semibold transition ${
                        qaSeverity === pill.id
                          ? 'bg-[var(--accent)] text-white'
                          : 'border border-overlay/[0.08] bg-overlay/[0.03] text-[var(--text-secondary)] hover:bg-overlay/[0.07]'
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
                      className="flex items-center gap-1 rounded-lg border border-[var(--accent)]/45 bg-[var(--accent)]/18 px-2.5 py-1 text-[12px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent)]/30"
                      title="Skocz do kolejnego problemu z listy"
                    >
                      <ArrowRight className="h-3.5 w-3.5" /> Następny problem
                    </button>
                  )}
                  <button
                    onClick={handleCopyReport}
                    className="flex items-center gap-1.5 rounded-lg border border-overlay/[0.1] bg-overlay/[0.04] px-2.5 py-1 text-[12px] font-semibold text-[var(--accent-ink)] hover:bg-overlay/[0.08]"
                  >
                    {copiedReport ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedReport ? 'Skopiowano raport!' : 'Kopiuj raport QA'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
                <span>Jednolity próg tempa napisów: ≤ <strong className="text-[var(--accent-ink)]">{HIGH_CPS_THRESHOLD} zn./s</strong> · maks. 2 linie</span>
                {safeIssues.length > 0 && <span>{safeIssues.length} gotowych do auto-naprawy</span>}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  value={qaQuery}
                  onChange={(e) => setQaQuery(e.target.value)}
                  placeholder="Filtruj po kodzie lub treści (np. CPS, OVERLAP, Mylo)…"
                  className="w-full rounded-xl border border-overlay/[0.08] bg-[var(--bg-panel)] py-1.5 pr-3 pl-9 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              {safeIssues.length > 0 && onFixAllSafe && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent)]/12 px-3 py-2.5">
                  <div className="text-[12px] text-[var(--accent-ink)]">
                    <strong>{safeIssues.length}</strong>{' '}
                    {safeIssues.length === 1
                      ? 'problem można naprawić automatycznie'
                      : 'problemów można naprawić automatycznie'}{' '}
                    (Auto-Fit, normalizacja, rozsunięcie, spacje, podział długich linii — 1 krok Cofnij).
                  </div>
                  <button
                    onClick={() => onFixAllSafe(safeIssues)}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12px] font-bold text-white transition hover:brightness-110"
                  >
                    <Wand2 className="h-3.5 w-3.5" /> Napraw wszystkie ({safeIssues.length})
                  </button>
                </div>
              )}

              {filteredIssues.length === 0 ? (
                <div className="rounded-xl border border-overlay/[0.06] bg-overlay/[0.02] p-6 text-center text-[var(--text-secondary)]">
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
                      : 'border-overlay/[0.08] bg-overlay/[0.03] text-[var(--text-primary)]';
                  const fixLabel = FIX_LABELS[it.code];
                  return (
                    <div key={it.id} className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-3 ${tone}`}>
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold">{it.code}</div>
                          <div className="text-[12px] opacity-85">{it.message}</div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {fixLabel && onFixIssue && it.cueId && (
                          <button
                            onClick={() => {
                              onFixIssue(it);
                              if (it.code === 'RETAKE_NEEDED' || it.code === 'OPEN_COMMENTS') onClose();
                            }}
                            className="flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[12px] font-bold text-white transition hover:brightness-110"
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
                            className="rounded-lg bg-overlay/[0.06] px-2.5 py-1 text-[12px] font-semibold hover:bg-overlay/[0.12]"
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
