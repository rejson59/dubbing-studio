import React, { useEffect, useRef, useState } from 'react';
import { Download, Film, Loader2 } from 'lucide-react';
import { MAX_SEC, type BackgroundState } from '../hooks/useBackgroundTrack';
import { triggerBlobDownload } from '../lib/audioEngine';
import { exportDubbedFilm, linesWithoutDub } from '../lib/dubbedFilm';
import { formatClock } from '../lib/timecode';
import type { DubCue, DubbingProject } from '../types/dubbing';

interface Props {
  project: DubbingProject;
  slug: string;
  targetLufs: number | null;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  background: BackgroundState;
  onMakeBackground: () => void;
  mediaRevision: number;
  loadFile: (id: string) => Promise<Blob | null>;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
  onJumpToCue?: (cueId: string) => void;
}

/** The uploaded film, untouched, with the sound of the crew. */
export const FilmExportCard: React.FC<Props> = (props) => {
  const { project, slug, targetLufs, disabled, onBusy, background, onMakeBackground, mediaRevision, loadFile, onNotify, onJumpToCue } = props;
  const [hasFilm, setHasFilm] = useState<boolean | null>(null);
  const [silent, setSilent] = useState<DubCue[]>([]);
  /** The film waits until the original voices are separated from the effects. */
  const [waiting, setWaiting] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; stage: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const filmId = project.video.videoId;

  useEffect(() => {
    let alive = true;
    const has = async (id: string) => Boolean(await loadFile(id).catch(() => null));
    void (async () => {
      const film = Boolean(filmId && (await has(filmId)));
      const lines = await linesWithoutDub(project, has);
      if (!alive) return;
      setHasFilm(film);
      setSilent(lines);
    })();
    return () => {
      alive = false;
    };
  }, [project, filmId, loadFile, mediaRevision]);

  const dubbed = project.cues.length - silent.length;
  const { audioId, duckUnderDub } = project.originalAudio;
  const needsBackground = Boolean(audioId) && duckUnderDub && dubbed > 0 && (project.video.durationSec ?? 0) <= MAX_SEC && background.status !== 'ready';

  const save = async () => {
    setWaiting(false);
    const abort = new AbortController();
    abortRef.current = abort;
    onBusy(true);
    setProgress({ pct: 0, stage: 'Przygotowuję film…' });
    try {
      const { blob, ext, warnings } = await exportDubbedFilm(project, {
        targetLufs: targetLufs ?? -14,
        signal: abort.signal,
        onProgress: (pct, stage) => setProgress({ pct, stage }),
      });
      triggerBlobDownload(blob, `${slug}.${ext}`);
      onNotify(warnings[0] ?? 'Pobrano zdubbingowany film. Obraz jest taki sam jak w wgranym pliku.', warnings.length > 0 ? 'warn' : 'ok');
    } catch (e) {
      if (!abort.signal.aborted) onNotify(e instanceof Error ? e.message : 'Nie udało się złożyć filmu.', 'warn');
    } finally {
      abortRef.current = null;
      setProgress(null);
      onBusy(false);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => () => abortRef.current?.abort(), []);

  const wasWorkingRef = useRef(false);
  useEffect(() => {
    const failedNow = wasWorkingRef.current && background.status === 'failed';
    wasWorkingRef.current = background.status === 'working';
    if (!waiting) return;
    if (background.status === 'ready') void saveRef.current();
    else if (failedNow) setWaiting(false);
  }, [waiting, background.status]);

  const start = () => {
    if (!needsBackground) return void save();
    if (background.status !== 'working') onMakeBackground();
    setWaiting(true);
  };

  const saving = progress !== null;
  const separated = background.status === 'working' ? Math.round(background.progress * 100) : 0;
  const pct = progress?.pct ?? separated;
  return (
    <section className="space-y-3 rounded-2xl border border-[var(--accent)]/40 bg-[var(--bg-card)] p-4">
      <div>
        <h3 className="flex items-center gap-2 text-base font-bold text-[var(--text-primary)]">
          <Film className="h-5 w-5 text-[var(--accent-text)]" /> Zdubbingowany film
        </h3>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Dokładnie ten sam obraz co w wgranym pliku, bez napisów. Zmienia się tylko dźwięk: Wasze głosy oraz efekty i muzyka z oryginału.
        </p>
      </div>

      {hasFilm === false && <p className="text-sm font-semibold text-amber-200">Na tym urządzeniu nie ma jeszcze filmu z tego projektu.</p>}
      {hasFilm && silent.length > 0 && (
        <details className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-100 ring-1 ring-amber-400/30">
          <summary className="cursor-pointer font-semibold">
            Bez dubbingu: {silent.length} z {project.cues.length} kwestii. Zostanie w nich oryginalny głos.
          </summary>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
            {silent.map((cue) => (
              <li key={cue.id}>
                <button type="button" onClick={() => onJumpToCue?.(cue.id)} className="w-full truncate rounded px-1 py-0.5 text-left hover:bg-overlay/10">
                  {formatClock(cue.startSec)} · {project.characters.find((c) => c.id === cue.characterId)?.name}: {cue.text}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {saving || waiting ? (
        <div className="space-y-2" role="status">
          <div className="flex items-center justify-between gap-3 text-sm text-[var(--text-primary)]">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              {progress?.stage ?? (background.status === 'working' ? 'Oddzielam oryginalne głosy od efektów i muzyki…' : 'Przygotowuję efekty i muzykę…')}
            </span>
            <span className="font-mono-tabular font-bold">{pct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-overlay/10">
            <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${pct}%` }} />
          </div>
          {!saving && (
            <p className="text-[13px] text-[var(--text-secondary)]">
              Robi się to raz dla każdego filmu, a minuta filmu zajmuje kilka minut. Film pobierze się sam, nie zamykaj tego okna.
            </p>
          )}
          <div className="flex flex-wrap gap-4 text-[13px] font-semibold">
            <button type="button" className="py-1 underline" onClick={() => (saving ? abortRef.current?.abort() : setWaiting(false))}>
              Anuluj
            </button>
            {!saving && (
              <button type="button" className="py-1 underline" onClick={() => void save()}>
                Pobierz bez czekania (pod dubbingiem oryginał będzie tylko ściszony)
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {background.status === 'failed' && needsBackground && (
            <p className="text-sm text-amber-200">
              Nie udało się oddzielić głosów od efektów.{' '}
              <button type="button" className="font-semibold underline" onClick={() => void save()}>
                Pobierz film z oryginałem ściszonym pod dubbingiem
              </button>
            </p>
          )}
          <button
            type="button"
            onClick={start}
            disabled={disabled || !hasFilm}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-base font-bold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <Download className="h-5 w-5" /> Pobierz zdubbingowany film
          </button>
        </>
      )}
    </section>
  );
};
