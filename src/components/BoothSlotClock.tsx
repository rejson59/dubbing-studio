import React from 'react';
import { Clock } from 'lucide-react';
import { boothLineClock } from '../lib/studioGuide';

interface BoothSlotClockProps {
  slotSec: number;
  recSec: number;
  recording: boolean;
  compact?: boolean;
}

export const BoothSlotClock: React.FC<BoothSlotClockProps> = ({
  slotSec,
  recSec,
  recording,
  compact = false,
}) => {
  const clock = boothLineClock(recording ? recSec : 0, slotSec);
  const fill = Math.min(100, Math.max(0, clock.ratio * 100));
  const barCls = clock.over
    ? 'bg-rose-400'
    : fill > 80
      ? 'bg-amber-300'
      : 'bg-[var(--accent)]';
  const remainLabel = clock.over
    ? `+${(-clock.remainingSec).toFixed(1)} s poza oknem`
    : `${Math.max(0, clock.remainingSec).toFixed(1)} s`;

  return (
    <div className={`rounded-xl border border-overlay/[0.08] bg-[var(--bg-card)] ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}>
      <div className="flex items-center justify-between gap-2 text-[12px] font-semibold">
        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
          <Clock className="h-3.5 w-3.5 text-[var(--accent-text)]" />
          {recording ? (clock.over ? 'Koniec okna' : 'Zostało na kwestię') : 'Czas na tę kwestię'}
        </span>
        <span
          className={`font-mono-tabular text-sm font-bold ${
            recording
              ? clock.over
                ? 'text-rose-200'
                : fill > 80
                  ? 'text-amber-200'
                  : 'text-[var(--text-primary)]'
              : 'text-[var(--text-primary)]'
          }`}
        >
          {recording ? remainLabel : `${clock.slotSec.toFixed(1)} s`}
        </span>
      </div>
      <div className={`mt-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)] ${compact ? 'h-1.5' : 'h-2'}`}>
        <div
          className={`h-full rounded-full transition-[width] duration-100 ${recording ? barCls : 'bg-[var(--accent)]/35'}`}
          style={{ width: `${recording ? fill : 100}%` }}
        />
      </div>
      {recording && (
        <p className="mt-1 font-mono-tabular text-[11px] text-[var(--text-muted)]">
          {clock.elapsedSec.toFixed(1)} s z {clock.slotSec.toFixed(1)} s · dopasujemy tempo do ust, bez zmiany głosu
        </p>
      )}
    </div>
  );
};
