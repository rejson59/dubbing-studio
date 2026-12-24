import React from 'react';
import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import type { ToastItem } from '../lib/toastQueue';

export const ToastBar: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  onDismissAll: () => void;
}> = ({ toasts, onDismiss, onDismissAll }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed right-4 bottom-36 z-[120] md:bottom-4 flex max-h-[60vh] max-w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 overflow-y-auto">
      {toasts.length > 1 && (
        <button
          onClick={onDismissAll}
          className="pointer-events-auto self-end rounded-lg border border-[var(--accent)]/40 bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
        >
          Zamknij wszystkie
        </button>
      )}
      {toasts.map((t) => {
        const tone = t.tone;
        const styles =
          tone === 'ok'
            ? 'border-emerald-500/50 bg-[var(--bg-elevated)] text-emerald-100'
            : tone === 'warn'
            ? 'border-amber-500/50 bg-[var(--bg-elevated)] text-amber-100'
            : 'border-[var(--accent)]/40 bg-[var(--bg-card)]/95 text-[var(--text-primary)]';
        const Icon = tone === 'ok' ? CheckCircle2 : tone === 'warn' ? AlertTriangle : Info;
        return (
          <div
            key={t.id}
            role={tone === 'warn' ? 'alert' : 'status'}
            className={`animate-fade-up pointer-events-auto flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm shadow-xl backdrop-blur ${styles}`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 leading-snug break-words">{t.text}</span>
            <button
              onClick={() => onDismiss(t.id)}
              className="rounded p-0.5 opacity-60 hover:opacity-100"
              aria-label="Zamknij komunikat"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
