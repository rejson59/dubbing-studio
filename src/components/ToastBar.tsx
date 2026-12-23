import React from 'react';
import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  text: string;
  tone?: 'ok' | 'warn' | 'info';
}

export const ToastBar: React.FC<{ toasts: ToastItem[]; onDismiss: (id: string) => void }> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[120] flex max-w-sm flex-col gap-2">
      {toasts.map((t) => {
        const tone = t.tone ?? 'info';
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
            className={`animate-fade-up pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm shadow-xl backdrop-blur ${styles}`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="flex-1 leading-snug">{t.text}</span>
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
