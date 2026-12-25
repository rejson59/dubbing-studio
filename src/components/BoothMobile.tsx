import React from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Mic, Play, SlidersHorizontal, Square, Users, Volume2 } from 'lucide-react';
import type { DubCharacter, DubCue, DubbingProject } from '../types/dubbing';
import { CUE_STATUS_META, getCueStatus } from '../lib/cueStatus';
import { boothLineClock } from '../lib/studioGuide';
import { CharacterThumb } from './CharacterAvatar';
import { BoothSlotClock } from './BoothSlotClock';
import { StudioSelect } from './StudioSelect';

interface BoothMobileProps {
  project: DubbingProject;
  cues: DubCue[];
  cue: DubCue | null;
  cueIndex: number;
  character: DubCharacter | undefined;
  previousCue: DubCue | null;
  previousName: string;
  picture: React.ReactNode;
  roleFilter: string;
  onRoleFilter: (id: string) => void;
  onlyPending: boolean;
  onOnlyPending: (on: boolean) => void;
  countIn: boolean;
  onToggleCountIn?: () => void;
  autoAdvance: boolean;
  onToggleAutoAdvance: () => void;
  countdown: number | null;
  isRecording: boolean;
  recSec: number;
  micLevel: number;
  busyWith?: string;
  onStep: (delta: number) => void;
  onToggleRecord: () => void;
  onPlayOriginal: () => void;
  onPlayTake: () => void;
  onClearCharacterTakes?: () => void;
  roleTakeCount?: number;
  onExit: () => void;
}

/** Recording on a phone: one line in large type, a counter and one record button. */
export const BoothMobile: React.FC<BoothMobileProps> = (props) => {
  const { cue, cues, cueIndex, character, isRecording, countdown } = props;
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const status = cue ? CUE_STATUS_META[getCueStatus(cue)] : null;
  const clock = cue ? boothLineClock(isRecording ? props.recSec : 0, cue.durationSec) : null;
  const directorNote = (cue?.comments ?? []).filter((c) => !c.resolved).slice(-1)[0];
  const length = cue?.text.length ?? 0;
  const size = length > 220 ? 'text-xl' : length > 110 ? 'text-2xl' : 'text-[2rem]';
  const side =
    'flex h-14 w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl text-[12px] text-[var(--text-secondary)] active:bg-overlay/10 disabled:opacity-30';
  const options: Array<[string, boolean, (() => void) | undefined]> = [
    ['Tylko do nagrania i poprawki', props.onlyPending, () => props.onOnlyPending(!props.onlyPending)],
    ['Odliczanie 3-2-1', props.countIn, props.onToggleCountIn],
    ['Po nagraniu przejdź dalej', props.autoAdvance, props.onToggleAutoAdvance],
  ];

  return createPortal(
    <section
      aria-label="Kabina"
      className="fixed inset-0 z-[49] flex flex-col bg-[var(--bg-canvas)] pt-[env(safe-area-inset-top)] text-[var(--text-primary)]"
    >
      <header className="flex shrink-0 items-center gap-2 px-2 py-2">
        <button type="button" onClick={props.onExit} disabled={isRecording} aria-label="Wyjdź z kabiny" className="flex h-11 w-11 items-center justify-center rounded-xl disabled:opacity-30">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <p className="font-mono-tabular flex-1 text-center text-base font-semibold" aria-live="polite">
          {cues.length > 0 ? `${Math.max(0, cueIndex) + 1} z ${cues.length}` : '0 z 0'}
        </p>
        <button type="button" onClick={() => setOptionsOpen((v) => !v)} aria-expanded={optionsOpen} aria-label="Opcje kabiny" className="flex h-11 w-11 items-center justify-center rounded-xl">
          <SlidersHorizontal className="h-5 w-5" />
        </button>
      </header>

      {optionsOpen && (
        <div className="grid shrink-0 gap-1 border-y border-overlay/10 bg-[var(--bg-panel)] px-4 py-3 text-sm">
          <label className="grid gap-1">
            <span className="text-[12px] text-[var(--text-secondary)]">Rola</span>
            <StudioSelect
              aria-label="Rola"
              value={props.roleFilter}
              onChange={props.onRoleFilter}
              className="min-h-11 w-full min-w-0"
              options={[
                { value: 'all', label: 'Wszystkie role', icon: <Users className="h-4 w-4 text-[var(--accent-text)]" /> },
                ...props.project.characters.map((ch) => ({
                  value: ch.id,
                  label: ch.name,
                  icon: <CharacterThumb name={ch.name} color={ch.color} avatarUrl={ch.avatarUrl} />,
                })),
              ]}
            />
          </label>
          {options.map(([label, on, toggle]) =>
            toggle ? (
              <label key={label} className="flex min-h-11 items-center justify-between gap-3">
                {label}
                <input type="checkbox" checked={on} onChange={toggle} className="h-5 w-5 accent-[var(--accent)]" />
              </label>
            ) : null
          )}
          {props.onClearCharacterTakes && (props.roleTakeCount ?? 0) > 0 && (
            <button
              type="button"
              onClick={props.onClearCharacterTakes}
              className="mt-1 min-h-11 rounded-xl border border-rose-500/40 bg-rose-500/12 px-3 text-left text-rose-100"
            >
              Usuń duble {character?.name ?? 'tej roli'} ({props.roleTakeCount})
            </button>
          )}
        </div>
      )}

      {props.picture && <div className="theme-dark shrink-0">{props.picture}</div>}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-4">
        {!cue ? (
          <p className="m-auto max-w-xs text-center text-[var(--text-secondary)]">
            Nie ma tu kwestii. Zmień rolę w opcjach albo dodaj scenariusz.
          </p>
        ) : (
          <div className="my-auto grid gap-4">
            <div className="flex items-center gap-2 text-sm">
              {character ? (
                <CharacterThumb name={character.name} color={character.color} avatarUrl={character.avatarUrl} size="sm" />
              ) : (
                <Mic className="h-4 w-4 text-[var(--accent-text)]" />
              )}
              <strong>{character?.name ?? 'Postać'}</strong>
              {status && <span className={`ml-auto rounded-full border px-2 py-0.5 text-[12px] font-semibold ${status.chip}`}>{status.label}</span>}
            </div>
            {props.previousCue && (
              <p className="text-sm text-[var(--text-muted)]">
                {props.previousName}: „{props.previousCue.text}”
              </p>
            )}
            <p className={`${size} leading-snug font-semibold text-balance`}>{cue.text}</p>
            {cue.textAlt && <p className="text-sm text-[var(--text-secondary)]">{cue.textAlt}</p>}
            {(cue.voiceNote || directorNote) && (
              <div className="grid gap-1 rounded-xl bg-[var(--bg-panel)] px-3 py-2 text-sm">
                {cue.voiceNote && <p>{cue.voiceNote}</p>}
                {directorNote && (
                  <p className="text-amber-200">
                    {directorNote.author}: {directorNote.text}
                  </p>
                )}
              </div>
            )}
            {props.busyWith && <p className="text-sm font-semibold text-rose-300">{props.busyWith} nagrywa teraz tę kwestię.</p>}
            <BoothSlotClock slotSec={cue.durationSec} recSec={props.recSec} recording={isRecording} />
          </div>
        )}
      </div>

      <footer className="shrink-0 border-t border-overlay/10 bg-[var(--bg-chrome)] px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-overlay/10" aria-hidden="true">
          <div className="h-full rounded-full bg-[var(--accent-rec)]" style={{ width: isRecording ? `${Math.min(100, props.micLevel * 185)}%` : 0 }} />
        </div>
        <div className="flex items-center justify-between">
          <button type="button" className={side} onClick={() => props.onStep(-1)} disabled={isRecording || cueIndex <= 0}>
            <ChevronLeft className="h-6 w-6" /> Wstecz
          </button>
          <button type="button" className={side} onClick={props.onPlayOriginal} disabled={!cue || isRecording}>
            <Volume2 className="h-6 w-6" /> Oryginał
          </button>
          <button
            type="button"
            onClick={props.onToggleRecord}
            disabled={!cue || cue.locked}
            aria-label={isRecording ? 'Zatrzymaj nagrywanie' : countdown ? 'Anuluj odliczanie' : 'Nagraj kwestię'}
            className={`flex h-20 w-20 shrink-0 items-center justify-center rounded-full text-white ring-4 transition active:scale-95 disabled:opacity-40 ${
              isRecording ? 'bg-[var(--accent-rec)] ring-[var(--accent-rec)]/35' : 'bg-[var(--accent)] ring-overlay/10'
            }`}
          >
            {isRecording ? (
              <span className="font-mono-tabular flex flex-col items-center text-sm font-bold">
                <Square className="mb-1 h-5 w-5 fill-current" />
                {clock?.over ? `+${(-clock.remainingSec).toFixed(1)}` : Math.max(0, clock?.remainingSec ?? 0).toFixed(1)} s
              </span>
            ) : countdown ? (
              <span className="text-4xl font-bold">{countdown}</span>
            ) : (
              <Mic className="h-8 w-8" />
            )}
          </button>
          <button type="button" className={side} onClick={props.onPlayTake} disabled={!cue || cue.takes.length === 0 || isRecording}>
            <Play className="h-6 w-6" /> Dubel
          </button>
          <button type="button" className={side} onClick={() => props.onStep(1)} disabled={isRecording || cueIndex < 0 || cueIndex >= cues.length - 1}>
            <ChevronRight className="h-6 w-6" /> Dalej
          </button>
        </div>
      </footer>
    </section>,
    document.body
  );
};
