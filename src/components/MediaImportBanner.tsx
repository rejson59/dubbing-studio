import React from 'react';
import { Film, Loader2 } from 'lucide-react';
import type { VideoUploadJob } from '../lib/videoImport';

export const MediaImportBanner: React.FC<{ job: VideoUploadJob }> = ({ job }) => {
  const pct = job.percent;
  const batch = job.total > 1 ? `${job.done + 1} z ${job.total} · ` : '';
  return (
    <div
      role="status"
      className="studio-island shrink-0 px-4 py-2.5"
      title="Możesz dalej pracować w studiu — wgrywanie idzie w tle"
    >
      <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent-text)]" />
        <Film className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
        <span className="min-w-0 flex-1 truncate">
          {batch}
          {job.stage}
          {job.name ? ` · ${job.name}` : ''}
        </span>
        {pct != null && <span className="font-mono-tabular shrink-0 text-[12px] text-[var(--text-secondary)]">{pct}%</span>}
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-overlay/15">
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200"
          style={{ width: `${pct == null ? 15 : Math.max(2, Math.min(100, pct))}%` }}
        />
      </div>
      <p className="mt-1 text-[11px] text-[var(--text-muted)]">Możesz się swobodnie poruszać po studiu — to nie przerywa wgrywania.</p>
    </div>
  );
};
