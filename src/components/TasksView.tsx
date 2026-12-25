import React, { useMemo, useState } from 'react';
import { CalendarClock, Check, History, Mic, Play, RotateCcw, Volume2 } from 'lucide-react';
import type { CueReviewStatus, DubCharacter, DubCue, DubbingProject } from '../types/dubbing';
import { countByStatus, CUE_STATUS_META, daysUntil, getCueStatus, isSamePerson } from '../lib/cueStatus';
import { formatClock, uid } from '../lib/timecode';
import { CharacterThumb } from './CharacterAvatar';
import { StudioSelect } from './StudioSelect';

interface TasksViewProps {
  project: DubbingProject;
  nickname: string;
  selectedCueId: string | null;
  onSelectCue: (cueId: string) => void;
  onOpenInBooth: (cueId: string) => void;
  onPreviewTake: (cueId: string, takeId?: string) => void;
  onPlayOriginal: (startSec: number, endSec: number) => void;
  onUpdateCue: (cueId: string, patch: Partial<DubCue>) => void;
  onUpdateCharacter: (charId: string, patch: Partial<DubCharacter>) => void;
  onOpenHistory: () => void;
}

const primary =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-40';
const secondary =
  'inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-overlay/15 bg-[var(--bg-card)] px-3 text-sm font-semibold text-[var(--text-primary)] hover:border-overlay/30 disabled:opacity-40';

const Deadline: React.FC<{ date?: string; done: boolean }> = ({ date, done }) => {
  const days = daysUntil(date);
  if (days === null || !date) return null;
  const [y, m, d] = date.split('-');
  const text = `${d}.${m}.${y}`;
  if (done) return <span>Termin: {text}</span>;
  const tone = days < 0 ? 'text-rose-300' : days <= 2 ? 'text-amber-300' : 'text-[var(--text-secondary)]';
  const when = days < 0 ? 'po terminie' : days === 0 ? 'dzisiaj' : days === 1 ? 'jutro' : `za ${days} dni`;
  return (
    <span className={`font-semibold ${tone}`}>
      Termin: {text} ({when})
    </span>
  );
};

const Progress: React.FC<{ cues: DubCue[] }> = ({ cues }) => {
  const counts = countByStatus(cues);
  const total = Math.max(1, cues.length);
  return (
    <div
      role="img"
      aria-label={`Zatwierdzone ${counts.approved}, do sprawdzenia ${counts.review}, do poprawki ${counts.retake}, do nagrania ${counts.todo}`}
      className="flex h-2 overflow-hidden rounded-full bg-overlay/10"
    >
      {(['approved', 'review', 'retake'] as const).map((st) => (
        <span key={st} className={CUE_STATUS_META[st].dot} style={{ width: `${(counts[st] / total) * 100}%` }} />
      ))}
    </div>
  );
};

const TaskGroup: React.FC<{
  title: string;
  cues: DubCue[];
  names: Map<string, DubCharacter>;
  action: string;
  onOpen: (cueId: string) => void;
}> = ({ title, cues, names, action, onOpen }) => {
  const [limit, setLimit] = useState(20);
  if (cues.length === 0) return null;
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-bold text-[var(--text-primary)]">
        {title} <span className="font-normal text-[var(--text-muted)]">{cues.length}</span>
      </h3>
      <ul className="overflow-hidden rounded-xl border border-overlay/10 bg-[var(--bg-panel)]">
        {cues.slice(0, limit).map((cue) => {
          const note = (cue.comments ?? []).filter((c) => !c.resolved).slice(-1)[0];
          return (
            <li key={cue.id} className="flex items-center gap-3 border-b border-l-[3px] border-b-overlay/[0.08] px-3 py-2.5 last:border-b-0" style={{ borderLeftColor: names.get(cue.characterId)?.color }}>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-[var(--text-primary)]">{cue.text}</p>
                <p className="text-[12px] text-[var(--text-muted)]">
                  {names.get(cue.characterId)?.name} · {formatClock(cue.startSec)}
                </p>
                {note && (
                  <p className="mt-1 text-[12px] text-amber-200">
                    {note.author}: {note.text}
                  </p>
                )}
              </div>
              <button type="button" className={secondary} onClick={() => onOpen(cue.id)}>
                <Mic className="h-4 w-4" /> {action}
              </button>
            </li>
          );
        })}
      </ul>
      {cues.length > limit && (
        <button type="button" onClick={() => setLimit((n) => n + 50)} className="justify-self-start text-sm font-semibold text-[var(--accent-text)]">
          Pokaż więcej ({cues.length - limit})
        </button>
      )}
    </section>
  );
};

const MyLines: React.FC<TasksViewProps> = ({ project, nickname, onOpenInBooth, onUpdateCharacter }) => {
  const names = useMemo(() => new Map(project.characters.map((c) => [c.id, c])), [project.characters]);
  const myRoles = project.characters.filter((c) => isSamePerson(c.actorName, nickname));
  const myIds = new Set(myRoles.map((c) => c.id));
  const mine = project.cues.filter((c) => myIds.has(c.characterId)).sort((a, b) => a.startSec - b.startSec);
  const by = (st: CueReviewStatus) => mine.filter((c) => getCueStatus(c) === st);
  const next = by('retake')[0] ?? by('todo')[0];
  const counts = countByStatus(mine);

  return (
    <div className="grid gap-6">
      {myRoles.length === 0 ? (
        <p className="rounded-xl bg-[var(--bg-panel)] p-4 text-sm text-[var(--text-secondary)]">
          {nickname
            ? `Nie masz jeszcze roli jako „${nickname}”. Wybierz ją z listy poniżej.`
            : 'Dołącz do pokoju i podaj nick, aby zobaczyć przypisane role.'}
        </p>
      ) : (
        <>
          <section className="grid gap-3 rounded-2xl bg-[var(--bg-panel)] p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6">
            <div className="grid gap-2">
              <h2 className="text-lg font-bold text-[var(--text-primary)]">{myRoles.map((r) => r.name).join(', ')}</h2>
              <Progress cues={mine} />
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--text-secondary)]">
                <span>
                  Zatwierdzone: {counts.approved} z {mine.length}
                </span>
                <span>Czekają na reżysera: {counts.review}</span>
                {myRoles
                  .filter((r) => r.dueDate)
                  .map((r) => (
                    <span key={r.id}>
                      {myRoles.length > 1 ? `${r.name} — ` : ''}
                      <Deadline date={r.dueDate} done={mine.filter((c) => c.characterId === r.id).every((c) => ['review', 'approved'].includes(getCueStatus(c)))} />
                    </span>
                  ))}
              </p>
            </div>
            {next && (
              <button type="button" className={primary} onClick={() => onOpenInBooth(next.id)}>
                <Mic className="h-4 w-4" /> Nagrywaj
              </button>
            )}
          </section>
          {mine.length > 0 && !next && <p className="text-sm text-emerald-300">Masz wszystko nagrane. Reszta należy do reżysera.</p>}
          {mine.length === 0 && <p className="text-sm text-[var(--text-secondary)]">Twoja rola nie ma jeszcze kwestii w tym odcinku.</p>}
          <TaskGroup title="Do poprawki" cues={by('retake')} names={names} action="Popraw" onOpen={onOpenInBooth} />
          <TaskGroup title="Do nagrania" cues={by('todo')} names={names} action="Nagraj" onOpen={onOpenInBooth} />
        </>
      )}

      <section className="grid gap-2">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">Role w odcinku</h3>
        {project.characters.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">Ten odcinek nie ma jeszcze postaci. Dodasz je w Obsadzie.</p>
        ) : (
          <ul className="overflow-hidden rounded-xl border border-overlay/10 bg-[var(--bg-panel)]">
            {project.characters.map((ch) => {
              const cues = project.cues.filter((c) => c.characterId === ch.id);
              const free = !ch.actorName?.trim();
              return (
                <li key={ch.id} className="grid gap-x-4 gap-y-2 border-b border-overlay/[0.08] px-3 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_9rem_13rem_9rem] sm:items-center">
                  <div className="min-w-0 text-sm">
                    <span className="font-semibold text-[var(--text-primary)]">{ch.name}</span>{' '}
                    <span className={free ? 'text-amber-300' : 'text-[var(--text-secondary)]'}>{free ? 'wolna rola' : ch.actorName}</span>
                  </div>
                  <div className="grid gap-1 text-[12px] text-[var(--text-secondary)]">
                    <Progress cues={cues} />
                    Zatwierdzone: {countByStatus(cues).approved} z {cues.length}
                  </div>
                  <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                    <CalendarClock className="h-4 w-4 shrink-0" /> Termin
                    <input
                      type="date"
                      aria-label={`Termin dla roli ${ch.name}`}
                      value={ch.dueDate ?? ''}
                      onChange={(e) => onUpdateCharacter(ch.id, { dueDate: e.target.value || undefined })}
                      className="h-9 min-w-0 rounded-lg border border-overlay/15 bg-[var(--bg-elevated)] px-2 text-[var(--text-primary)]"
                    />
                  </label>
                  {free && nickname && (
                    <button type="button" className={secondary} onClick={() => onUpdateCharacter(ch.id, { actorName: nickname })}>
                      Biorę tę rolę
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

const ReviewQueue: React.FC<TasksViewProps> = ({ project, nickname, selectedCueId, onSelectCue, onPreviewTake, onPlayOriginal, onUpdateCue }) => {
  const [charId, setCharId] = useState('all');
  const [draft, setDraft] = useState<{ cueId: string; text: string }>({ cueId: '', text: '' });
  const names = useMemo(() => new Map(project.characters.map((c) => [c.id, c])), [project.characters]);
  const queue = useMemo(
    () =>
      project.cues
        .filter((c) => c.takes.length > 0 && getCueStatus(c) === 'review' && (charId === 'all' || c.characterId === charId))
        .sort((a, b) => a.startSec - b.startSec),
    [project.cues, charId]
  );
  const cue = queue.find((c) => c.id === selectedCueId) ?? queue[0];
  const note = cue && draft.cueId === cue.id ? draft.text : '';
  const openComments = (cue?.comments ?? []).filter((c) => !c.resolved);

  const decide = (status: 'approved' | 'retake') => {
    if (!cue) return;
    const now = Date.now();
    const text = note.trim();
    const comments = (cue.comments ?? []).map((c) => (status === 'approved' && !c.resolved ? { ...c, resolved: true, updatedAt: now } : c));
    if (text) {
      comments.push({ id: uid('cm'), author: nickname || 'Reżyser', text, createdAt: now, updatedAt: now, resolved: status === 'approved' });
    }
    onUpdateCue(cue.id, { reviewStatus: status, ...(comments.length > 0 ? { comments } : {}) });
    setDraft({ cueId: '', text: '' });
    const next = queue[queue.indexOf(cue) + 1] ?? queue.find((c) => c.id !== cue.id);
    if (next) onSelectCue(next.id);
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-secondary)]">
          Czekają na decyzję: <strong className="text-[var(--text-primary)]">{queue.length}</strong>
        </p>
        <StudioSelect
          aria-label="Pokaż rolę"
          value={charId}
          onChange={setCharId}
          options={[
            { value: 'all', label: 'Wszystkie role' },
            ...project.characters.map((c) => ({
              value: c.id,
              label: c.name,
              icon: <CharacterThumb name={c.name} color={c.color} avatarUrl={c.avatarUrl} />,
            })),
          ]}
        />
      </div>

      {!cue ? (
        <p className="rounded-xl bg-[var(--bg-panel)] p-8 text-center text-sm text-[var(--text-secondary)]">Nie ma nagrań do sprawdzenia.</p>
      ) : (
        <article className="grid gap-5 rounded-2xl bg-[var(--bg-panel)] p-4 sm:p-6">
          <div className="grid gap-2">
            <p className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <span className="h-3 w-3 rounded-full" style={{ backgroundColor: names.get(cue.characterId)?.color }} />
              <strong className="text-[var(--text-primary)]">{names.get(cue.characterId)?.name}</strong>
              {names.get(cue.characterId)?.actorName} {formatClock(cue.startSec)}
            </p>
            <p className="text-2xl leading-snug font-semibold text-[var(--text-primary)]">{cue.text}</p>
            {cue.textAlt && <p className="text-sm text-[var(--text-secondary)]">{cue.textAlt}</p>}
            {cue.voiceNote && <p className="text-sm text-[var(--accent-text)]">{cue.voiceNote}</p>}
          </div>

          <div className="grid gap-2">
            <button type="button" className={`${secondary} justify-self-start`} onClick={() => onPlayOriginal(cue.startSec, cue.startSec + cue.durationSec)}>
              <Volume2 className="h-4 w-4" /> Oryginał
            </button>
            <ul className="grid gap-2">
              {cue.takes.map((take) => {
                const active = take.id === cue.activeTakeId;
                return (
                  <li key={take.id} className={`flex flex-wrap items-center gap-3 rounded-xl border p-2 ${active ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-overlay/10'}`}>
                    <button type="button" aria-label={`Odtwórz: ${take.label}`} onClick={() => onPreviewTake(cue.id, take.id)} className="flex h-10 w-10 items-center justify-center rounded-full bg-overlay/10 text-[var(--text-primary)]">
                      <Play className="h-4 w-4 fill-current" />
                    </button>
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block truncate font-semibold text-[var(--text-primary)]">{take.label}</span>
                      <span className="text-[12px] text-[var(--text-secondary)]">
                        {take.durationSec.toFixed(1)} s, miejsce na {cue.durationSec.toFixed(1)} s
                      </span>
                    </span>
                    {active ? (
                      <span className="px-2 text-sm font-semibold text-[var(--accent-text)]">Wybrany</span>
                    ) : (
                      <button type="button" className={secondary} onClick={() => onUpdateCue(cue.id, { activeTakeId: take.id, trimStart: 0, trimEnd: 0 })}>
                        Wybierz
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {openComments.length > 0 && (
            <ul className="grid gap-1 text-sm text-[var(--text-secondary)]">
              {openComments.map((c) => (
                <li key={c.id}>
                  <strong className="text-[var(--text-primary)]">{c.author}:</strong> {c.text}
                </li>
              ))}
            </ul>
          )}

          <label className="grid gap-1 text-sm text-[var(--text-secondary)]">
            Uwaga dla aktora
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setDraft({ cueId: cue.id, text: e.target.value })}
              placeholder="Na przykład: ciszej na końcu"
              className="rounded-xl border border-overlay/15 bg-[var(--bg-elevated)] px-3 py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} onClick={() => decide('approved')}>
              <Check className="h-4 w-4" /> Zatwierdź
            </button>
            <button type="button" className={secondary} onClick={() => decide('retake')}>
              <RotateCcw className="h-4 w-4" /> Do poprawki
            </button>
          </div>
        </article>
      )}
    </div>
  );
};

/** What each person has to do in this episode: the actor's lines and the director's review queue. */
export const TasksView: React.FC<TasksViewProps> = (props) => {
  const [tab, setTab] = useState<'mine' | 'review'>('mine');
  const waiting = props.project.cues.filter((c) => c.takes.length > 0 && getCueStatus(c) === 'review').length;
  const tabs = [
    ['mine', 'Moje kwestie'],
    ['review', waiting > 0 ? `Recenzja (${waiting})` : 'Recenzja'],
  ] as const;
  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-root)] p-4 sm:p-6">
      <div className="mx-auto grid max-w-4xl gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Zadania" className="flex rounded-xl bg-overlay/[0.07] p-1">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                onClick={() => setTab(id)}
                className={`min-h-9 rounded-lg px-4 text-sm font-semibold ${tab === id ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow' : 'text-[var(--text-secondary)]'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <button type="button" className={`${secondary} ml-auto`} onClick={props.onOpenHistory}>
            <History className="h-4 w-4" /> Starsze wersje
          </button>
        </div>
        {tab === 'mine' ? <MyLines {...props} /> : <ReviewQueue {...props} />}
      </div>
    </div>
  );
};
