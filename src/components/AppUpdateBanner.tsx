import React from 'react';
import { useAppUpdatePrompt } from '../hooks/useAppUpdatePrompt';

/** Tells the crew a newer deploy is live, even if they kept this tab open. */
export const AppUpdateBanner: React.FC = () => {
  const { updateAvailable, applyUpdate, dismiss } = useAppUpdatePrompt();
  if (!updateAvailable) return null;
  return (
    <div className="fixed bottom-4 left-4 z-[80] flex items-center gap-3 rounded-2xl border border-emerald-400/45 bg-[var(--bg-elevated)]/95 px-4 py-2.5 text-xs text-[var(--text-secondary)] shadow-2xl backdrop-blur">
      <span>
        Jest nowsza wersja <strong className="text-[var(--text-primary)]">Haraka Studio</strong> — odśwież, żeby ją
        wczytać.
      </span>
      <button
        type="button"
        onClick={applyUpdate}
        className="rounded-lg bg-emerald-500 px-2.5 py-1 font-bold text-[#081611] hover:brightness-105"
      >
        Odśwież
      </button>
      <button
        type="button"
        onClick={dismiss}
        className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        aria-label="Zamknij"
      >
        ×
      </button>
    </div>
  );
};
