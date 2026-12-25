import React from 'react';
import { ChevronDown, Lock, MessageSquare, Mic, Play, Star, Trash2, Unlock } from 'lucide-react';
import type { CueReviewStatus, DubCharacter, DubCue } from '../types/dubbing';
import { CUE_STATUS_META, getCueStatus } from '../lib/cueStatus';
import { computeCps, formatClock, getCueEffectiveDuration, HIGH_CPS_THRESHOLD } from '../lib/timecode';
import { CharacterThumb } from './CharacterAvatar';
import { StudioSelect } from './StudioSelect';

interface ScriptRowProps {
  cue: DubCue;
  number: number;
  character: DubCharacter | undefined;
  characters: DubCharacter[];
  selected: boolean;
  expanded: boolean;
  showAlt: boolean;
  altLanguageCode: string;
  onToggle: () => void;
  onSelectAndJump: (cueId: string) => void;
  onRecordCue: (cueId: string) => void;
  onUpdateCue: (cueId: string, patch: Partial<DubCue>) => void;
  onDeleteCue: (cueId: string) => void;
}

const iconButton =
  'h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-overlay/[0.08] hover:text-[var(--text-primary)] disabled:opacity-35';
const field =
  'rounded-lg border border-overlay/[0.12] bg-[var(--bg-panel)] px-2.5 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] disabled:opacity-50';

/** One line of the script. Closed: a compact row for reading. Open: all editing controls. */
export const ScriptRow: React.FC<ScriptRowProps> = ({
  cue,
  number,
  character,
  characters,
  selected,
  expanded,
  showAlt,
  altLanguageCode,
  onToggle,
  onSelectAndJump,
  onRecordCue,
  onUpdateCue,
  onDeleteCue,
}) => {
  const status = getCueStatus(cue);
  const meta = CUE_STATUS_META[status];
  const duration = getCueEffectiveDuration(cue);
  const cps = computeCps(cue.text, duration);
  const openComments = (cue.comments ?? []).filter((c) => !c.resolved).length;
  const starred = cue.takes.find((t) => t.starred);

  return (
    <div
      className={`border-b border-l-[3px] border-b-overlay/[0.08] ${
        expanded ? 'bg-[var(--bg-elevated)]' : selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
      }`}
      style={{ borderLeftColor: character?.color ?? 'transparent' }}
    >
      <div className="flex items-center gap-1 pr-1.5 md:gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="grid min-w-0 flex-1 grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-2 py-2 pl-2 text-left md:grid-cols-[2.5rem_3.5rem_9rem_minmax(0,1fr)]"
        >
          <span className="font-mono-tabular text-right text-[12px] text-[var(--text-muted)]">{number}</span>
          <span className="font-mono-tabular hidden text-[12px] text-[var(--text-muted)] md:block">{formatClock(cue.startSec)}</span>
          <span className="truncate text-[12px] font-semibold text-[var(--text-secondary)]">
            {character?.name ?? 'Postać'}
            <span className="font-mono-tabular ml-2 font-normal text-[var(--text-muted)] md:hidden">{formatClock(cue.startSec)}</span>
          </span>
          <span className="col-start-2 min-w-0 md:col-start-auto">
            <span className="block truncate text-sm text-[var(--text-primary)]">
              {cue.text || <em className="text-[var(--text-muted)]">Pusta kwestia</em>}
            </span>
            {showAlt && <span className="block truncate text-[12px] text-[var(--text-secondary)]">{cue.textAlt || '—'}</span>}
          </span>
        </button>

        {cps > HIGH_CPS_THRESHOLD && (
          <span className="hidden shrink-0 text-[12px] font-semibold text-amber-300 lg:inline" title={`${cps} znaków na sekundę — trudno zmieścić w czasie`}>
            Za długa
          </span>
        )}
        {openComments > 0 && (
          <span className="hidden shrink-0 items-center gap-1 text-[12px] font-semibold text-[var(--accent-text)] sm:flex" title={`Otwarte uwagi: ${openComments}`}>
            <MessageSquare className="h-3.5 w-3.5" /> {openComments}
          </span>
        )}
        {cue.locked && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-label="Zablokowana" />}
        <span className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] font-semibold ${meta.chip}`} title={meta.label}>
          <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
          <span className="hidden md:inline">{meta.label}</span>
          <span className="sr-only md:hidden">{meta.label}</span>
          {cue.takes.length > 0 && <span className="font-mono-tabular">· {cue.takes.length}</span>}
        </span>
        <button type="button" className={`${iconButton} hidden sm:flex`} onClick={() => onSelectAndJump(cue.id)} title="Pokaż w studiu" aria-label="Pokaż w studiu">
          <Play className="h-4 w-4" />
        </button>
        <button type="button" className={`${iconButton} flex`} disabled={cue.locked} onClick={() => onRecordCue(cue.id)} title="Nagraj dubel" aria-label="Nagraj dubel">
          <Mic className="h-4 w-4 text-[var(--accent-text)]" />
        </button>
        <button type="button" className={`${iconButton} flex`} onClick={onToggle} aria-label={expanded ? 'Zwiń kwestię' : 'Edytuj kwestię'} title={expanded ? 'Zwiń' : 'Edytuj'}>
          <ChevronDown className={`h-4 w-4 transition ${expanded ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {expanded && (
        <div className="grid gap-2 px-3 pb-3 md:pl-[3.25rem]">
          <textarea
            autoFocus
            rows={2}
            aria-label="Tekst kwestii"
            value={cue.text}
            disabled={cue.locked}
            onChange={(e) => onUpdateCue(cue.id, { text: e.target.value })}
            className={`${field} w-full resize-y text-base`}
          />
          {showAlt && (
            <input
              aria-label={`Drugi język (${altLanguageCode.toUpperCase()})`}
              value={cue.textAlt ?? ''}
              disabled={cue.locked}
              placeholder={`Tłumaczenie (${altLanguageCode.toUpperCase()})…`}
              onChange={(e) => onUpdateCue(cue.id, { textAlt: e.target.value })}
              className={`${field} w-full text-sm`}
            />
          )}
          <input
            aria-label="Wskazówka aktorska"
            value={cue.voiceNote ?? ''}
            placeholder="Wskazówka aktorska…"
            onChange={(e) => onUpdateCue(cue.id, { voiceNote: e.target.value })}
            className={`${field} w-full text-sm`}
          />
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <StudioSelect
              aria-label="Postać"
              size="sm"
              disabled={cue.locked}
              value={cue.characterId}
              onChange={(v) => onUpdateCue(cue.id, { characterId: v })}
              options={characters.map((c) => ({
                value: c.id,
                label: c.name,
                icon: <CharacterThumb name={c.name} color={c.color} avatarUrl={c.avatarUrl} />,
              }))}
            />
            <StudioSelect
              aria-label="Status kwestii"
              size="sm"
              value={status}
              onChange={(v) => onUpdateCue(cue.id, { reviewStatus: v as CueReviewStatus })}
              options={(Object.keys(CUE_STATUS_META) as CueReviewStatus[]).map((st) => ({
                value: st,
                label: CUE_STATUS_META[st].label,
              }))}
            />
            <span className="font-mono-tabular text-[var(--text-secondary)]">
              {formatClock(cue.startSec)}–{formatClock(cue.startSec + duration)} ·{' '}
              <span className={cps > HIGH_CPS_THRESHOLD ? 'font-bold text-amber-300' : ''}>{cps} zn./s</span>
            </span>
            <span className="ml-auto flex items-center gap-1">
              {starred && starred.id !== cue.activeTakeId && (
                <button
                  type="button"
                  onClick={() => onUpdateCue(cue.id, { activeTakeId: starred.id, trimStart: 0, trimEnd: 0 })}
                  className="flex items-center gap-1 rounded-lg px-2 py-1.5 font-semibold text-amber-300 hover:bg-overlay/[0.08]"
                >
                  <Star className="h-3.5 w-3.5 fill-current" /> Użyj najlepszego
                </button>
              )}
              <button type="button" className={`${iconButton} flex`} onClick={() => onUpdateCue(cue.id, { locked: !cue.locked })} title={cue.locked ? 'Odblokuj' : 'Zablokuj'} aria-label={cue.locked ? 'Odblokuj' : 'Zablokuj'}>
                {cue.locked ? <Lock className="h-4 w-4 text-amber-300" /> : <Unlock className="h-4 w-4" />}
              </button>
              <button type="button" className={`${iconButton} flex`} onClick={() => onDeleteCue(cue.id)} title="Usuń kwestię" aria-label="Usuń kwestię">
                <Trash2 className="h-4 w-4" />
              </button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
