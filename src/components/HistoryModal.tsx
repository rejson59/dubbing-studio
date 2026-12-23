import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, RotateCcw, X } from 'lucide-react';
import type { CollabSession, DubbingProject } from '../types/dubbing';
import { loadSnapshots } from '../lib/audioStore';
import { fetchRoomProjectVersion, listRoomProjectVersions } from '../lib/collabClient';
import { diffProjects } from '../lib/projectDiff';

interface Entry {
  key: string;
  title: string;
  detail: string;
  at: number;
  load: () => Promise<DubbingProject>;
}

interface HistoryModalProps {
  project: DubbingProject;
  session: CollabSession | null;
  onClose: () => void;
  onRestore: (version: DubbingProject, label: string) => Promise<void>;
}

const formatWhen = (ms: number) =>
  new Date(ms).toLocaleString('pl-PL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Earlier versions of the open episode: who saved them, what differs, and restoring. */
export const HistoryModal: React.FC<HistoryModalProps> = ({ project, session, onClose, onRestore }) => {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{ key: string; project?: DubbingProject; error?: string } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const projectId = project.id;

  useEffect(() => {
    let alive = true;
    void (async () => {
      const list: Entry[] = [];
      const snapshots = await loadSnapshots(projectId).catch(() => []);
      for (const s of snapshots) {
        list.push({ key: `s:${s.id}`, title: s.label, detail: 'Zapisana na tym urządzeniu', at: s.createdAt, load: async () => s.project });
      }
      if (session) {
        const res = await listRoomProjectVersions(session, projectId).catch(() => ({
          ok: false as const,
          error: 'brak połączenia.',
        }));
        if (!alive) return;
        if (res.ok) {
          for (const v of res.versions) {
            list.push({
              key: `r:${v.id}`,
              title: v.updated_by || 'Ktoś z ekipy',
              detail: `Nagrane ${v.progress_recorded} z ${v.progress_total}, zatwierdzone ${v.progress_approved}`,
              at: Date.parse(v.updated_at),
              load: () => fetchRoomProjectVersion(session, projectId, v.id),
            });
          }
        } else setCloudError(res.error);
      }
      if (alive) setEntries(list.sort((a, b) => b.at - a.at));
    })();
    return () => {
      alive = false;
    };
  }, [projectId, session]);

  const toggle = async (entry: Entry) => {
    if (openKey === entry.key) {
      setOpenKey(null);
      return;
    }
    setOpenKey(entry.key);
    setLoaded(null);
    try {
      setLoaded({ key: entry.key, project: await entry.load() });
    } catch (e) {
      setLoaded({ key: entry.key, error: e instanceof Error ? e.message : 'Nie udało się pobrać wersji.' });
    }
  };

  const current = loaded && loaded.key === openKey ? loaded : null;
  const version = current?.project;
  const diff = useMemo(() => (version ? diffProjects(version, project) : null), [version, project]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-[var(--bg-panel)] text-[var(--text-primary)] shadow-2xl sm:rounded-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-overlay/10 px-5 py-4">
          <div>
            <h2 id="history-title" className="text-lg font-bold">
              Starsze wersje
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">{project.title}</p>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Zamknij" className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-overlay/10">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto p-3">
          {cloudError && (
            <p className="mx-2 mb-3 rounded-xl bg-amber-500/15 px-3 py-2 text-sm text-amber-200">Nie widać wersji z pokoju: {cloudError}</p>
          )}
          {!entries ? (
            <Loader2 aria-label="Ładowanie" className="mx-auto my-10 h-6 w-6 animate-spin" />
          ) : entries.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-[var(--text-secondary)]">
              Nie ma jeszcze starszych wersji. Ctrl+S zapisuje bieżącą.
            </p>
          ) : (
            <ol>
              {entries.map((entry) => {
                const open = openKey === entry.key;
                return (
                  <li key={entry.key} className={`rounded-xl ${open ? 'bg-[var(--bg-elevated)]' : ''}`}>
                    <button type="button" aria-expanded={open} onClick={() => void toggle(entry)} className="flex w-full items-center justify-between gap-4 rounded-xl px-3 py-3 text-left hover:bg-overlay/[0.06]">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{entry.title}</span>
                        <span className="text-[12px] text-[var(--text-secondary)]">{entry.detail}</span>
                      </span>
                      <time className="shrink-0 text-[12px] text-[var(--text-secondary)]">{formatWhen(entry.at)}</time>
                    </button>
                    {open && (
                      <div className="grid gap-3 px-3 pb-4 text-sm">
                        {!current ? (
                          <Loader2 aria-label="Ładowanie" className="h-5 w-5 animate-spin" />
                        ) : current.error ? (
                          <p className="text-rose-300">{current.error}</p>
                        ) : diff && version ? (
                          <>
                            <p className="font-semibold">
                              {diff.lines.length > 0 ? `Zmiany od tej wersji: ${diff.lines.length}` : 'Kwestie są takie same jak teraz.'}
                            </p>
                            {diff.lines.length > 0 && (
                              <ul className="max-h-56 list-disc space-y-1 overflow-y-auto pl-5 text-[var(--text-secondary)]">
                                {diff.lines.slice(0, 200).map((line, i) => (
                                  <li key={i}>{line}</li>
                                ))}
                              </ul>
                            )}
                            {diff.addedTakes > 0 && (
                              <p className="text-amber-200">Nowsze duble ({diff.addedTakes}) znikną z odcinka. Możesz to cofnąć przez Ctrl+Z.</p>
                            )}
                            <button
                              type="button"
                              disabled={restoring}
                              onClick={() => {
                                setRestoring(true);
                                void onRestore(version, formatWhen(entry.at)).finally(() => setRestoring(false));
                              }}
                              className="inline-flex min-h-10 items-center gap-2 justify-self-start rounded-xl bg-[var(--accent)] px-4 font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                            >
                              <RotateCcw className="h-4 w-4" /> Przywróć tę wersję
                            </button>
                          </>
                        ) : null}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
};
