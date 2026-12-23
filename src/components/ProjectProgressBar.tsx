import React from 'react';
import { calcProjectProgress } from '../lib/timecode';
import type { DubbingProject } from '../types/dubbing';

interface ProjectProgressBarProps {
  project: DubbingProject;
  compact?: boolean;
}

export const ProjectProgressBar: React.FC<ProjectProgressBarProps> = ({ project, compact = false }) => {
  const s = calcProjectProgress(project);
  const wApproved = s.total > 0 ? (s.approved / s.total) * 100 : 0;
  const wReview = s.total > 0 ? (s.review / s.total) * 100 : 0;
  const wRetake = s.total > 0 ? (s.retake / s.total) * 100 : 0;

  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="font-medium text-[#a1a1aa]">
          {s.recorded}/{s.total} nagranych · {s.approved} zatw.
          {s.retake > 0 ? ` · ${s.retake} do poprawy` : ''}
        </span>
        <span className="font-mono-tabular font-semibold text-[#f4f4f5]">{s.pctApproved}% gotowe</span>
      </div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
        {wApproved > 0 && (
          <div className="h-full bg-emerald-400 transition-all duration-300" style={{ width: `${wApproved}%` }} />
        )}
        {wReview > 0 && (
          <div className="h-full bg-amber-400/90 transition-all duration-300" style={{ width: `${wReview}%` }} />
        )}
        {wRetake > 0 && (
          <div className="h-full bg-[#f43f5e] transition-all duration-300" style={{ width: `${wRetake}%` }} />
        )}
      </div>
      {!compact && (
        <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#858590]">
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Zatw. ({s.approved})
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400/90" /> Do oceny ({s.review})
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#f43f5e]" /> Powtórka ({s.retake})
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-white/20" /> Brak ({s.todo})
          </span>
          {s.openComments > 0 && (
            <span className="ml-auto font-semibold text-[#f6c9ce]">
              {s.openComments} otw. {s.openComments === 1 ? 'uwaga' : 'uwag'}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
