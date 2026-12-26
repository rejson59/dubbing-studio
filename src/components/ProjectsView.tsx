import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Download, Film, Folder, History, Loader2, Mic, MoreHorizontal, Pencil, Plus, Search, Share2, Trash2, Trophy, Upload, X } from 'lucide-react';
import { arrangeProjectList, auditionProjectId, entryMatchesQuery, type ProjectListEntry, type RankedAudition } from '../lib/auditionProjects';
import { arrangeFolders, FOLDER_OPEN_KEY, folderIsOpen, upsertFolderOpen, type FolderSlot, type VideoDropDest } from '../lib/projectFolders';
import { cleanupOrphanedMedia, formatBytes, inspectOrphanedMedia } from '../lib/audioStore';
import type { RoomProjectSummary } from '../lib/collabClient';
import { PLURAL, withCountPl } from '../lib/pluralizePl';
import { buildProjectRows, type ProjectRow } from '../lib/projectList';
import { picturesForEpisode } from '../lib/seriesCatalog';
import { canManageProject } from '../lib/studioAccess';
import type { VideoUploadJob } from '../lib/videoImport';
import type { DubbingProject, VoiceSampleRecord } from '../types/dubbing';
import { YouTubeImportCard, type YouTubeImportCardProps } from './YouTubeImportCard';

export type ProjectAction = 'open' | 'duplicate' | 'backup' | 'history' | 'share' | 'delete';

interface ProjectsViewProps {
  projects: DubbingProject[];
  roomProjects: RoomProjectSummary[];
  currentProject: DubbingProject;
  inRoom: boolean;
  loading: boolean;
  /** Videos being added right now. */
  upload: VideoUploadJob | null;
  youtube: Omit<YouTubeImportCardProps, 'busy'>;
  onUploadVideos: (files: File[], dest?: VideoDropDest) => void;
  onOpenFolderSlot: (slot: FolderSlot) => void;
  onCreate: () => void;
  onImportBackup: (file: File) => void;
  onAction: (action: ProjectAction, row: ProjectRow) => Promise<void>;
  onRename: (row: ProjectRow, title: string) => Promise<void>;
  onMediaCleaned: () => void;
  /** Pictures of a project that is only in the room. */
  loadPictures: (id: string) => Promise<string[]>;
  actorName: string;
  samples: VoiceSampleRecord[];
  onStartAudition: (row: ProjectRow) => Promise<void>;
  /** Dropdown under the film title — stay on Obsada/Kabina and just switch. */
  variant?: 'page' | 'panel';
  onClose?: () => void;
}

const primary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50';
const secondary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-overlay/15 bg-[var(--bg-card)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:border-overlay/30';

function scoreColor(pct: number): string {
  if (pct >= 70) return '#38d9a9';
  if (pct >= 55) return '#f4f4f5';
  if (pct >= 40) return '#ffa94d';
  return '#ff5b7f';
}

const Thumbnail: React.FC<{ row: ProjectRow; loadPictures: ProjectsViewProps['loadPictures'] }> = ({ row, loadPictures }) => {
  const [fromRoom, setFromRoom] = useState<string[]>([]);
  const [broken, setBroken] = useState<string[]>([]);
  const own = picturesForEpisode(row.seriesId || row.local?.seriesId, row.episodeCode || row.local?.episodeCode, row.local?.video);
  const ask = row.shared && own.length === 0;
  useEffect(() => {
    if (!ask) return;
    let alive = true;
    void loadPictures(row.id).then((found) => alive && setFromRoom(found));
    return () => {
      alive = false;
    };
  }, [ask, row.id, row.updatedAt, loadPictures]);
  const src = (ask ? fromRoom : own).find((s) => !broken.includes(s));
  return (
    <span className="flex aspect-video w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-overlay/[0.07] sm:w-36">
      {src ? (
        <img src={src} alt="" loading="lazy" onError={() => setBroken((b) => [...b, src])} className="h-full w-full object-cover" />
      ) : (
        <Film className="h-6 w-6 text-[var(--text-muted)]" />
      )}
    </span>
  );
};

const ProjectItem: React.FC<{
  row: ProjectRow;
  current: boolean;
  inRoom: boolean;
  nested?: boolean;
  actorName: string;
  onAction: ProjectsViewProps['onAction'];
  onRename: ProjectsViewProps['onRename'];
  loadPictures: ProjectsViewProps['loadPictures'];
}> = ({ row, current, inRoom, nested = false, actorName, onAction, onRename, loadPictures }) => {
  const [mode, setMode] = useState<'idle' | 'menu' | 'rename' | 'delete'>('idle');
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState(row.title);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (mode !== 'menu') return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setMode('idle');
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [mode]);

  const run = (work: () => Promise<void>) => {
    setMode('idle');
    setBusy(true);
    void work().finally(() => setBusy(false));
  };
  const pct = (n: number) => `${(n / Math.max(1, row.total)) * 100}%`;
  const mine = canManageProject(actorName, row.local ?? { id: row.id, auditionBy: undefined, createdBy: undefined }, inRoom && row.shared);
  const items: Array<[string, React.ComponentType<{ className?: string }>, () => void]> = [
    ...(mine ? [['Zmień nazwę', Pencil, () => { setTitle(row.title); setMode('rename'); }] as (typeof items)[number]] : []),
    ...(inRoom && !row.shared ? [['Udostępnij ekipie', Share2, () => run(() => onAction('share', row))] as (typeof items)[number]] : []),
    ['Duplikuj', Copy, () => run(() => onAction('duplicate', row))],
    ['Pobierz kopię', Download, () => run(() => onAction('backup', row))],
    ['Wróć do starszej wersji', History, () => run(() => onAction('history', row))],
    ...(mine ? [['Usuń', Trash2, () => setMode('delete')] as (typeof items)[number]] : []),
  ];

  const Frame = nested ? 'div' : 'li';
  return (
    <Frame className={`relative rounded-2xl border ${current ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : nested ? 'border-transparent' : 'border-transparent bg-[var(--bg-panel)]'}`}>
      {mode === 'rename' ? (
        <form
          className="flex flex-wrap items-center gap-2 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            const next = title.trim();
            if (next && next !== row.title) run(() => onRename(row, next));
            else setMode('idle');
          }}
        >
          <input
            autoFocus
            aria-label="Nazwa projektu"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setMode('idle')}
            className="min-h-11 min-w-0 flex-1 basis-60 rounded-xl border border-overlay/15 bg-[var(--bg-elevated)] px-3 text-base text-[var(--text-primary)]"
          />
          <button type="submit" className={primary}>Zapisz</button>
          <button type="button" className={secondary} onClick={() => setMode('idle')}>Anuluj</button>
        </form>
      ) : mode === 'delete' ? (
        <div role="alertdialog" aria-label={`Usuń ${row.title}`} className="flex flex-wrap items-center gap-3 p-4">
          <p className="min-w-0 flex-1 basis-60 text-sm text-[var(--text-primary)]">
            Usunąć <strong>{row.title}</strong>
            {row.shared && inRoom ? ' u całej ekipy? Kwestie i duble znikną z pokoju.' : '? Tego nie da się cofnąć.'}
          </p>
          <button type="button" autoFocus className={secondary} onClick={() => setMode('idle')}>Zostaw</button>
          <button type="button" className={primary} onClick={() => run(() => onAction('delete', row))}>Usuń projekt</button>
        </div>
      ) : (
        <div className="flex items-center gap-1 pr-2">
          <button type="button" disabled={busy} onClick={() => run(() => onAction('open', row))} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-3 sm:gap-4 text-left hover:bg-overlay/[0.05]">
            <Thumbnail row={row} loadPictures={loadPictures} />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-4 text-sm sm:line-clamp-2 sm:text-base font-semibold text-[var(--text-primary)]">{row.title}</span>
              <span className="mt-0.5 block text-[12px] text-[var(--text-secondary)]">
                {row.total === 0 ? 'Bez kwestii' : `Nagrane ${row.recorded} z ${row.total}`}
                {current && ' · otwarty'}
                {inRoom && !row.shared && ' · tylko u Ciebie'}
              </span>
              {row.total > 0 && (
                <span aria-hidden="true" className="relative mt-2 block h-1.5 max-w-xs overflow-hidden rounded-full bg-overlay/10">
                  <span className="absolute inset-y-0 left-0 bg-amber-500" style={{ width: pct(row.recorded) }} />
                  <span className="absolute inset-y-0 left-0 bg-emerald-500" style={{ width: pct(row.approved) }} />
                </span>
              )}
            </span>
            {busy && <Loader2 aria-label="Pracuję" className="h-5 w-5 shrink-0 animate-spin text-[var(--text-secondary)]" />}
          </button>
          <div ref={menuRef} className="relative shrink-0">
            <button
              type="button"
              disabled={busy}
              aria-label={`Więcej: ${row.title}`}
              aria-expanded={mode === 'menu'}
              onClick={() => setMode(mode === 'menu' ? 'idle' : 'menu')}
              className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-overlay/10"
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
            {mode === 'menu' && (
              <div className="absolute top-full right-0 z-30 mt-1 w-60 rounded-xl border border-overlay/15 bg-[var(--bg-elevated)] p-1 shadow-xl">
                {items.map(([label, Icon, act]) => (
                  <button key={label} type="button" onClick={act} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-[var(--text-primary)] hover:bg-overlay/10">
                    <Icon className="h-4 w-4 text-[var(--text-secondary)]" /> {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Frame>
  );
};

const AttemptRow: React.FC<{
  attempt: RankedAudition;
  current: boolean;
  mine: boolean;
  canDelete: boolean;
  onOpen: () => void;
  onDelete: () => void;
}> = ({ attempt, current, mine, canDelete, onOpen, onDelete }) => {
  const isMain = Boolean(attempt.isMain);
  const [confirm, setConfirm] = useState(false);
  return (
  <li>
    <div
      className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 ${
        current ? 'bg-[var(--accent-soft)]' : ''
      }`}
    >
    <button
      type="button"
      onClick={onOpen}
      className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-1.5 text-left hover:bg-overlay/[0.06]"
    >
      <span className="w-6 shrink-0 text-center text-sm font-bold text-[var(--text-secondary)]">
        {attempt.place === 1 ? <Trophy className="mx-auto h-4 w-4 text-amber-300" /> : attempt.place}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{attempt.actorName}</span>
          {mine && <span className="text-[11px] text-[var(--accent-text)]">Ty</span>}
          {isMain && <span className="text-[11px] text-[var(--text-secondary)]">główny projekt</span>}
        </span>
        <span className="mt-0.5 block text-[11px] text-[var(--text-secondary)]">
          {attempt.voicePct == null
            ? `Nagrane ${attempt.recorded} z ${attempt.total} · dodaj próbkę w Castingu, żeby porównać głos`
            : `Głos ${attempt.voicePct}% · nagrane ${attempt.recorded} z ${attempt.total}`}
        </span>
        <span aria-hidden="true" className="relative mt-1.5 block h-1.5 max-w-xs overflow-hidden rounded-full bg-overlay/10">
          <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${attempt.overall}%`, backgroundColor: scoreColor(attempt.overall) }} />
        </span>
      </span>
      <span className="shrink-0 text-sm font-bold tabular-nums" style={{ color: scoreColor(attempt.overall) }}>
        {attempt.overall}%
      </span>
    </button>
    {canDelete && !isMain && (
      confirm ? (
        <span className="flex shrink-0 items-center gap-1">
          <button type="button" className="rounded-lg bg-[var(--accent)] px-2 py-1 text-[11px] font-bold text-white" onClick={() => void onDelete()}>
            Usuń
          </button>
          <button type="button" className="rounded-lg px-2 py-1 text-[11px] text-[var(--text-secondary)]" onClick={() => setConfirm(false)}>
            Nie
          </button>
        </span>
      ) : (
        <button
          type="button"
          aria-label={`Usuń próbę ${attempt.actorName}`}
          title="Usuń swoją próbę"
          onClick={() => setConfirm(true)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-overlay/10 hover:text-rose-300"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )
    )}
    </div>
  </li>
  );
};

const AuditionBoardCard: React.FC<{
  parent: ProjectRow;
  attempts: RankedAudition[];
  currentId: string;
  actorName: string;
  inRoom: boolean;
  onAction: ProjectsViewProps['onAction'];
  onRename: ProjectsViewProps['onRename'];
  loadPictures: ProjectsViewProps['loadPictures'];
  onStartAudition: ProjectsViewProps['onStartAudition'];
}> = ({ parent, attempts, currentId, actorName, inRoom, onAction, onRename, loadPictures, onStartAudition }) => {
  const [busy, setBusy] = useState(false);
  const mineId = actorName.trim() ? auditionProjectId(parent.id, actorName) : '';
  const best = attempts[0];
  const start = () => {
    setBusy(true);
    void onStartAudition(parent).finally(() => setBusy(false));
  };
  return (
    <li className="rounded-2xl border border-overlay/10 bg-[var(--bg-panel)]">
      <ProjectItem nested row={parent} current={parent.id === currentId} inRoom={inRoom} actorName={actorName} onAction={onAction} onRename={onRename} loadPictures={loadPictures} />
      <div className="border-t border-overlay/10 px-3 pt-3 pb-3 sm:px-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <p className="mr-auto text-[12px] text-[var(--text-secondary)]">
            {attempts.some((a) => !a.isMain) ? withCountPl(attempts.filter((a) => !a.isMain).length, PLURAL.proba) : 'Próby dubbingu'}
            {best ? ` · najlepsza: ${best.actorName} ${best.overall}%` : ' · każda osoba nagrywa swoją wersję'}
          </p>
          <button type="button" className={secondary} disabled={busy} onClick={start}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
            {mineId && attempts.some((a) => a.row.id === mineId) ? 'Twoja próba' : 'Zrób swoją próbę'}
          </button>
        </div>
        {attempts.length > 0 ? (
          <ol className="grid gap-0.5">
            {attempts.map((attempt) => {
              const canDelete = attempt.row.id === mineId || canManageProject(
                actorName,
                attempt.row.local ?? { id: attempt.row.id, auditionBy: attempt.actorName },
                inRoom && attempt.row.shared,
              );
              return (
              <AttemptRow
                key={attempt.row.id}
                attempt={attempt}
                current={attempt.row.id === currentId}
                mine={attempt.row.id === mineId}
                canDelete={canDelete}
                onOpen={() => void onAction('open', attempt.row)}
                onDelete={() => void onAction('delete', attempt.row)}
              />
              );
            })}
          </ol>
        ) : (
          <p className="px-1 pb-1 text-[12px] text-[var(--text-muted)]">
            Wynik w procentach: jak blisko oryginału jest głos (Casting) i ile kwestii nagrano.
          </p>
        )}
      </div>
    </li>
  );
};

const SlotThumb: React.FC<{ seriesId?: string; episodeCode: string; youtubeId?: string }> = ({ seriesId, episodeCode, youtubeId }) => {
  const [broken, setBroken] = useState<string[]>([]);
  const src = picturesForEpisode(seriesId, episodeCode, youtubeId ? { youtubeId } : undefined).find((s) => !broken.includes(s));
  return (
    <span className="flex aspect-video w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-overlay/[0.07] sm:w-36">
      {src ? (
        <img src={src} alt="" loading="lazy" onError={() => setBroken((b) => [...b, src])} className="h-full w-full object-cover" />
      ) : (
        <Film className="h-6 w-6 text-[var(--text-muted)]" />
      )}
    </span>
  );
};

const SlotCard: React.FC<{
  slot: FolderSlot;
  dest: VideoDropDest;
  onOpen: () => void;
  onUpload: (files: File[], dest?: VideoDropDest) => void;
}> = ({ slot, dest, onOpen, onUpload }) => {
  const [over, setOver] = useState(false);
  return (
    <li>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          if (e.dataTransfer.files.length > 0) onUpload([...e.dataTransfer.files], dest);
        }}
        className={`flex items-center gap-3 rounded-xl border border-dashed px-3 py-2.5 ${
          over ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-overlay/20 bg-overlay/[0.03]'
        }`}
      >
        <SlotThumb seriesId={dest.seriesId} episodeCode={slot.episodeCode} youtubeId={slot.youtubeId} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-[var(--text-primary)]">{slot.title}</span>
          <span className="block text-[12px] text-[var(--text-secondary)]">{slot.hint}</span>
        </span>
        <button type="button" className={secondary} onClick={onOpen}>
          Otwórz
        </button>
      </div>
    </li>
  );
};

const FolderBlock: React.FC<{
  title: string;
  englishTitle?: string;
  accentColor: string;
  countLabel: string;
  currentId: string;
  actorName: string;
  inRoom: boolean;
  entries: ProjectListEntry[];
  slots: FolderSlot[];
  seriesId: string;
  onAction: ProjectsViewProps['onAction'];
  onRename: ProjectsViewProps['onRename'];
  loadPictures: ProjectsViewProps['loadPictures'];
  onStartAudition: ProjectsViewProps['onStartAudition'];
  onUploadVideos: ProjectsViewProps['onUploadVideos'];
  onOpenFolderSlot: ProjectsViewProps['onOpenFolderSlot'];
}> = ({
  title,
  englishTitle,
  accentColor,
  countLabel,
  currentId,
  actorName,
  inRoom,
  entries,
  slots,
  seriesId,
  onAction,
  onRename,
  loadPictures,
  onStartAudition,
  onUploadVideos,
  onOpenFolderSlot,
}) => {
  const [open, setOpen] = useState(() => {
    try {
      return folderIsOpen(localStorage.getItem(FOLDER_OPEN_KEY), seriesId);
    } catch {
      return true;
    }
  });
  const [over, setOver] = useState(false);
  const toggleOpen = () => {
    setOpen((v) => {
      const next = !v;
      try {
        localStorage.setItem(FOLDER_OPEN_KEY, upsertFolderOpen(localStorage.getItem(FOLDER_OPEN_KEY), seriesId, next));
      } catch {
        /* ignore quota */
      }
      return next;
    });
  };
  return (
    <li
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        if (e.dataTransfer.files.length > 0) onUploadVideos([...e.dataTransfer.files], { seriesId });
      }}
      className={`rounded-2xl border bg-[var(--bg-panel)] ${over ? 'border-[var(--accent)]' : 'border-overlay/10'}`}
    >
      <button
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left sm:px-4"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${accentColor}22`, color: accentColor }}>
          <Folder className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-[var(--text-primary)]">{title}</span>
          {englishTitle && <span className="block text-[12px] text-[var(--text-secondary)]">{englishTitle}</span>}
        </span>
        <span className="text-[12px] text-[var(--text-muted)]">{countLabel}</span>
        {open ? <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" /> : <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />}
      </button>
      {open && (
        <ul className="grid gap-2 border-t border-overlay/10 p-2 sm:p-3">
          {entries.map((entry) =>
            entry.type === 'auditions' ? (
              <AuditionBoardCard
                key={entry.board.parent.id}
                parent={entry.board.parent}
                attempts={entry.board.attempts}
                currentId={currentId}
                actorName={actorName}
                inRoom={inRoom}
                onAction={onAction}
                onRename={onRename}
                loadPictures={loadPictures}
                onStartAudition={onStartAudition}
              />
            ) : (
              <ProjectItem
                key={entry.row.id}
                row={entry.row}
                current={entry.row.id === currentId}
                inRoom={inRoom}
                actorName={actorName}
                onAction={onAction}
                onRename={onRename}
                loadPictures={loadPictures}
              />
            )
          )}
          {slots.map((slot) => (
            <SlotCard
              key={slot.projectId}
              slot={slot}
              dest={{ seriesId, episodeCode: slot.episodeCode }}
              onOpen={() => onOpenFolderSlot(slot)}
              onUpload={onUploadVideos}
            />
          ))}
        </ul>
      )}
    </li>
  );
};

/** Every project in one place, no matter whether it is stored here or in the room. */
export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  roomProjects,
  currentProject,
  inRoom,
  loading,
  upload,
  youtube,
  onUploadVideos,
  onCreate,
  onImportBackup,
  onAction,
  onRename,
  onMediaCleaned,
  loadPictures,
  actorName,
  samples,
  onStartAudition,
  onOpenFolderSlot,
  variant = 'page',
  onClose,
}) => {
  const panel = variant === 'panel';
  const [query, setQuery] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [unusedBytes, setUnusedBytes] = useState(0);
  const videoInput = useRef<HTMLInputElement | null>(null);
  const backupInput = useRef<HTMLInputElement | null>(null);
  const rows = useMemo(() => buildProjectRows(projects, roomProjects, currentProject), [projects, roomProjects, currentProject]);
  const entries = useMemo(() => arrangeProjectList(rows, samples), [rows, samples]);
  const grouped = useMemo(() => arrangeFolders(entries), [entries]);
  const needle = query.trim().toLocaleLowerCase('pl-PL');
  const has = (text: string) => text.toLocaleLowerCase('pl-PL').includes(needle);
  const folders = grouped.folders.map((bundle) => {
    const titleHit = !needle || has(bundle.folder.title) || has(bundle.folder.englishTitle);
    const visEntries = titleHit ? bundle.entries : bundle.entries.filter((e) => entryMatchesQuery(e, needle));
    const visSlots = titleHit ? bundle.missingSlots : bundle.missingSlots.filter((s) => has(s.title) || has(s.hint));
    return { ...bundle, entries: visEntries, missingSlots: visSlots, visible: titleHit || visEntries.length > 0 || visSlots.length > 0 };
  });
  const loose = needle ? grouped.loose.filter((e) => entryMatchesQuery(e, needle)) : grouped.loose;
  const visible = folders.some((f) => f.visible) || loose.length > 0;

  useEffect(() => {
    let alive = true;
    inspectOrphanedMedia()
      .then((info) => alive && setUnusedBytes(info.orphanBytes))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [projects.length]);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        if (!upload && e.dataTransfer.files.length > 0) onUploadVideos([...e.dataTransfer.files]);
      }}
      className={panel ? 'min-h-0 flex-1 overflow-y-auto p-3 sm:p-4' : 'h-full overflow-y-auto bg-[var(--bg-root)] p-4 sm:p-6'}
    >
      <div className={`mx-auto grid ${panel ? 'max-w-none gap-3' : 'max-w-4xl gap-6'}`}>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className={`font-display mr-auto font-bold text-[var(--text-primary)] ${panel ? 'text-base' : 'w-full text-2xl sm:w-auto'}`}>
            {panel ? 'Filmy' : 'Projekty'}
          </h1>
          <button type="button" className={secondary} onClick={() => backupInput.current?.click()}>Wczytaj kopię</button>
          <button type="button" className={secondary} onClick={onCreate}>
            <Plus className="h-4 w-4" /> Pusty
          </button>
          {panel && onClose && (
            <button type="button" className={secondary} aria-label="Zamknij listę filmów" onClick={onClose}>
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <input
          ref={backupInput}
          type="file"
          accept=".zip,.json"
          aria-label="Plik z kopią projektu"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onImportBackup(file);
          }}
        />

        {panel && (
          <label className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj i przeskakuj między filmami"
              aria-label="Szukaj projektu"
              autoFocus
              className="min-h-11 w-full rounded-xl border border-overlay/15 bg-[var(--bg-elevated)] pr-3 pl-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </label>
        )}

        {!panel && <YouTubeImportCard {...youtube} busy={Boolean(upload)} />}

        <section
          aria-label="Wgrywanie filmów"
          className={`${panel ? 'flex flex-wrap items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2.5' : 'grid justify-items-center gap-3 rounded-2xl border-2 border-dashed px-5 py-8 text-center'} ${
            dragOver ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-overlay/20'
          }`}
        >
          <input
            ref={videoInput}
            type="file"
            multiple
            accept="video/*,.mkv"
            aria-label="Pliki wideo"
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length > 0) onUploadVideos(files);
            }}
          />
          <button type="button" className={`${primary} min-h-12 text-base`} disabled={Boolean(upload)} onClick={() => videoInput.current?.click()}>
            {upload ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
            {upload ? `Dodaję ${upload.done + 1} z ${upload.total}` : 'Wgraj filmy'}
          </button>
          {upload && (
            <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-overlay/15" aria-hidden="true">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-[width]"
                style={{ width: `${upload.percent ?? 12}%` }}
              />
            </div>
          )}
          {(!panel || upload) && (
          <p role="status" className="max-w-md text-sm text-[var(--text-secondary)]">
            {upload
              ? `${upload.stage}${upload.percent != null ? ` (${upload.percent}%)` : ''} · ${upload.name}`
              : 'Zaznacz kilka plików naraz albo upuść je na folder serialu. „Meet Ivy” → Łapy Oczyszczenia; CAV i Gameoverse — zwiastun i pilot we własnych folderach.'}
          </p>
          )}
        </section>

        {!panel && rows.length > 5 && (
          <label className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj projektu"
              aria-label="Szukaj projektu"
              className="min-h-11 w-full rounded-xl border border-overlay/15 bg-[var(--bg-panel)] pr-3 pl-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </label>
        )}

        {visible ? (
          <ul aria-label="Lista projektów" className="grid gap-3">
            {folders.filter((f) => f.visible).map((bundle) => (
              <FolderBlock
                key={bundle.folder.id}
                title={bundle.folder.title}
                englishTitle={bundle.folder.englishTitle}
                accentColor={bundle.folder.accentColor}
                countLabel={withCountPl(bundle.entries.length + bundle.missingSlots.length, PLURAL.projekt)}
                currentId={currentProject.id}
                actorName={actorName}
                inRoom={inRoom}
                entries={bundle.entries}
                slots={bundle.missingSlots}
                seriesId={bundle.folder.id}
                onAction={onAction}
                onRename={onRename}
                loadPictures={loadPictures}
                onStartAudition={onStartAudition}
                onUploadVideos={onUploadVideos}
                onOpenFolderSlot={onOpenFolderSlot}
              />
            ))}
            {loose.map((entry) =>
              entry.type === 'auditions' ? (
                <AuditionBoardCard
                  key={entry.board.parent.id}
                  parent={entry.board.parent}
                  attempts={entry.board.attempts}
                  currentId={currentProject.id}
                  actorName={actorName}
                  inRoom={inRoom}
                  onAction={onAction}
                  onRename={onRename}
                  loadPictures={loadPictures}
                  onStartAudition={onStartAudition}
                />
              ) : (
                <ProjectItem
                  key={entry.row.id}
                  row={entry.row}
                  current={entry.row.id === currentProject.id}
                  inRoom={inRoom}
                  actorName={actorName}
                  onAction={onAction}
                  onRename={onRename}
                  loadPictures={loadPictures}
                />
              )
            )}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-[var(--text-secondary)]">
            {loading ? 'Wczytuję projekty…' : needle ? 'Nie ma projektu o takiej nazwie.' : 'Nie ma jeszcze projektów. Zacznij od wgrania filmu.'}
          </p>
        )}

        <p className="flex flex-wrap items-center gap-x-3 text-[12px] text-[var(--text-muted)]">
          {withCountPl(rows.length, PLURAL.projekt)}
          {unusedBytes > 1024 * 1024 && (
            <button
              type="button"
              className="min-h-8 font-semibold text-[var(--accent-text)]"
              onClick={() => {
                void cleanupOrphanedMedia().then(() => {
                  setUnusedBytes(0);
                  onMediaCleaned();
                });
              }}
            >
              Usuń nieużywane pliki ({formatBytes(unusedBytes)})
            </button>
          )}
        </p>
      </div>
    </div>
  );
};
