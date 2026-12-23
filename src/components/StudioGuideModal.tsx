import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Keyboard,
  Sparkles,
  X,
} from 'lucide-react';
import {
  GUIDE_TOUR_STEPS,
  TOP_SHORTCUTS_CHEATSHEET,
  WHATS_NEW_GROUPS,
  type GuideActionTarget,
} from '../lib/studioGuide';

interface StudioGuideModalProps {
  open: boolean;
  initialTab?: 'tour' | 'changelog' | 'cheatsheet';
  onClose: (dontShowAgain?: boolean) => void;
  onAction: (target: GuideActionTarget) => void;
}

export const StudioGuideModal: React.FC<StudioGuideModalProps> = ({
  open,
  initialTab = 'tour',
  onClose,
  onAction,
}) => {
  const [tab, setTab] = useState<'tour' | 'changelog' | 'cheatsheet'>(initialTab);
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const step = GUIDE_TOUR_STEPS[stepIdx] ?? GUIDE_TOUR_STEPS[0];
  const progressPct = Math.round(((stepIdx + 1) / GUIDE_TOUR_STEPS.length) * 100);

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/78 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Przewodnik po Haraka Studio"
      onClick={() => onClose(false)}
    >
      <div
        className="animate-fade-up flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-overlay/[0.09] bg-[var(--bg-panel)] shadow-[0_30px_90px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-overlay/[0.065] bg-[var(--bg-panel)] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <img
              src="./haraka-logo.jpg"
              alt="Haraka Studio"
              className="h-8 w-8 rounded-full border border-overlay/25 object-cover"
            />
            <div>
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                Przewodnik po Haraka Studio
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Krótkie wyjaśnienia, interaktywny tour i podsumowanie nowości — bez czytania długiej listy
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose(false)}
            aria-label="Zamknij przewodnik"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-overlay/[0.07] hover:text-[var(--text-primary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-overlay/[0.06] bg-[var(--bg-panel)] px-5 py-2.5 text-xs">
          {(
            [
              { id: 'tour', label: 'Tour krok po kroku', icon: Compass },
              { id: 'changelog', label: 'Co nowego? (TL;DR)', icon: Sparkles },
              { id: 'cheatsheet', label: '10 najważniejszych skrótów', icon: Keyboard },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-semibold transition ${
                tab === id
                  ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                  : 'bg-overlay/[0.04] text-[var(--text-secondary)] hover:bg-overlay/[0.09] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'tour' && (
            <div className="space-y-4">
              {/* Step progress bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--text-primary)]">{step.badge}</span>
                  <span className="font-mono-tabular">
                    {stepIdx + 1} / {GUIDE_TOUR_STEPS.length} ({progressPct}%)
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-overlay/[0.07]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${progressPct}%`, backgroundColor: step.accent }}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {GUIDE_TOUR_STEPS.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStepIdx(idx)}
                      className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold transition ${
                        idx === stepIdx
                          ? 'bg-overlay/[0.16] text-[var(--text-primary)] ring-1 ring-overlay/25'
                          : idx < stepIdx
                          ? 'bg-emerald-400/12 text-[#a7f3db]'
                          : 'bg-overlay/[0.04] text-[var(--text-muted)] hover:bg-overlay/[0.08]'
                      }`}
                    >
                      {idx + 1}. {s.title.split('(')[0].trim().slice(0, 22)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Active step card */}
              <div
                className="rounded-2xl border border-overlay/[0.08] bg-[var(--bg-panel)] p-5"
                style={{ borderTop: `4px solid ${step.accent}` }}
              >
                <h3 className="font-display text-xl font-bold text-[var(--text-primary)]">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">{step.summary}</p>

                <ul className="mt-4 space-y-2 text-xs text-[var(--text-primary)]">
                  {step.tips.map((tip) => (
                    <li
                      key={tip}
                      className="flex items-start gap-2 rounded-xl border border-overlay/[0.05] bg-black/25 px-3 py-2"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        style={{ color: step.accent }}
                      />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onAction(step.actionTarget);
                      onClose(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-[#09090b] transition hover:brightness-105"
                    style={{ backgroundColor: step.accent }}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    {step.actionLabel}
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={stepIdx === 0}
                      onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                      className="inline-flex items-center gap-1 rounded-xl border border-overlay/[0.1] bg-overlay/[0.04] px-3 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-overlay/[0.09] disabled:opacity-35"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" /> Wstecz
                    </button>
                    {stepIdx < GUIDE_TOUR_STEPS.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => setStepIdx((i) => Math.min(GUIDE_TOUR_STEPS.length - 1, i + 1))}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--text-primary)] px-3.5 py-2 text-xs font-bold text-[var(--bg-canvas)] hover:brightness-95"
                      >
                        Dalej <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onClose(true)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-bold text-white hover:brightness-110"
                      >
                        Gotowe, zaczynam!
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'changelog' && (
            <div className="grid gap-3 md:grid-cols-2">
              {WHATS_NEW_GROUPS.map((group) => (
                <div
                  key={group.id}
                  className="rounded-2xl border border-overlay/[0.075] bg-[var(--bg-panel)] p-4"
                  style={{ borderTop: `3px solid ${group.accent}` }}
                >
                  <div className="font-display text-sm font-bold text-[var(--text-primary)]">{group.title}</div>
                  <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">{group.subtitle}</div>
                  <ul className="mt-3 space-y-1.5 text-xs text-[var(--accent-ink)]">
                    {group.items.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: group.accent }}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {tab === 'cheatsheet' && (
            <div className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-2">
                {TOP_SHORTCUTS_CHEATSHEET.map((s) => (
                  <div
                    key={s.keys}
                    className="flex items-center justify-between gap-2 rounded-xl border border-overlay/[0.07] bg-[var(--bg-panel)] px-3.5 py-2.5 text-xs"
                  >
                    <span className="text-[var(--text-primary)]">{s.desc}</span>
                    <kbd className="font-mono-tabular shrink-0 rounded border border-overlay/[0.12] bg-[var(--bg-root)] px-2 py-0.5 text-[12px] font-bold text-[var(--text-primary)]">
                      {s.keys}
                    </kbd>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 p-3 text-xs text-[var(--accent-ink)]">
                <strong>Wskazówka:</strong> Pełną listę skrótów z wyszukiwarką oraz kontrolę jakości QA
                otworzysz zawsze klawiszem <kbd className="rounded bg-black/45 px-1.5 py-0.5 font-mono-tabular">?</kbd>,
                a dowolną funkcję znajdziesz pod{' '}
                <kbd className="rounded bg-black/45 px-1.5 py-0.5 font-mono-tabular">Ctrl + K</kbd>.
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-overlay/[0.06] bg-[var(--bg-panel)] px-5 py-3 text-[12px] text-[var(--text-secondary)]">
          <span>Zawsze możesz wrócić tu z górnego paska (ikona Przewodnik / Narzędzia).</span>
          <button
            type="button"
            onClick={() => onClose(true)}
            className="rounded-lg border border-overlay/[0.1] bg-overlay/[0.04] px-3 py-1 font-semibold text-[var(--text-primary)] hover:bg-overlay/[0.09]"
          >
            Rozumiem, nie pokazuj automatycznie
          </button>
        </div>
      </div>
    </div>
  );
};

export default StudioGuideModal;
