import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  FlipHorizontal2,
  Play,
  Scissors,
  Square,
  Timer,
  Users,
  X,
} from 'lucide-react';
import type { DubCue, DubbingProject } from '../types/dubbing';
import {
  audioBufferToWavBlob,
  computeWaveformBars,
  decodeBlobToAudioBuffer,
  getAudioContext,
  sliceAudioBuffer,
  splitContinuousNarration,
} from '../lib/audioEngine';
import { startMicSession, type ActiveMicSession } from '../lib/micRecorder';
import { EMOTION_LABELS_PL } from '../lib/rolePack';
import { formatClock } from '../lib/timecode';
import { CharacterThumb } from './CharacterAvatar';
import { StudioSelect } from './StudioSelect';

interface TeleprompterModalProps {
  open: boolean;
  project: DubbingProject;
  initialCharFilter?: string | 'all';
  onClose: () => void;
  onApplySegments: (
    segments: Array<{ cueId: string; blob: Blob; durationSec: number; peaks: number[]; name: string }>
  ) => Promise<void>;
}

export const TeleprompterModal: React.FC<TeleprompterModalProps> = ({
  open,
  project,
  initialCharFilter = 'all',
  onClose,
  onApplySegments,
}) => {
  const [charFilter, setCharFilter] = useState<string>(initialCharFilter);
  const [fontSize, setFontSize] = useState(28);
  const [onlyUnrecorded, setOnlyUnrecorded] = useState(false);
  const [showAltText, setShowAltText] = useState(false);
  const [mirrorMode, setMirrorMode] = useState(false);
  const [countdownEnabled, setCountdownEnabled] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);

  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [activeRec, setActiveRec] = useState<ActiveMicSession | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [rawBlob, setRawBlob] = useState<Blob | null>(null);
  const [decoded, setDecoded] = useState<AudioBuffer | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [cuts, setCuts] = useState<number[]>([]);
  const [applying, setApplying] = useState(false);

  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const previewSrcRef = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    if (open) setCharFilter(initialCharFilter);
  }, [open, initialCharFilter]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      try {
        previewSrcRef.current?.stop();
      } catch {
        /* ignore */
      }
    };
  }, []);

  const charMap = useMemo(() => new Map(project.characters.map((c) => [c.id, c])), [project.characters]);

  const targetCues = useMemo<DubCue[]>(() => {
    return [...project.cues]
      .sort((a, b) => a.startSec - b.startSec)
      .filter((c) => !c.locked)
      .filter((c) => charFilter === 'all' || c.characterId === charFilter)
      .filter((c) => !onlyUnrecorded || c.takes.length === 0);
  }, [project.cues, charFilter, onlyUnrecorded]);

  if (!open) return null;

  const stopPreview = () => {
    try {
      previewSrcRef.current?.stop();
    } catch {
      /* ignore */
    }
    previewSrcRef.current = null;
  };

  const beginRecordingNow = async () => {
    try {
      const rec = await startMicSession((lv) => setLevel(lv));
      setActiveRec(rec);
      setRecording(true);
      startedAtRef.current = performance.now();
      timerRef.current = window.setInterval(() => {
        setElapsed((performance.now() - startedAtRef.current) / 1000);
      }, 100);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Brak dostępu do mikrofonu.');
    }
  };

  const handleStart = async () => {
    setError(null);
    setRawBlob(null);
    setDecoded(null);
    setCuts([]);
    if (!countdownEnabled) {
      await beginRecordingNow();
      return;
    }
    for (const step of [3, 2, 1]) {
      setCountdown(step);
      await new Promise((r) => window.setTimeout(r, 850));
    }
    setCountdown(null);
    await beginRecordingNow();
  };

  const handleStop = async () => {
    if (!activeRec) return;
    if (timerRef.current) window.clearInterval(timerRef.current);
    setRecording(false);
    setLevel(0);
    try {
      const blob = await activeRec.stop();
      setActiveRec(null);
      setRawBlob(blob);
      const buf = await decodeBlobToAudioBuffer(blob);
      setDecoded(buf);
      setPeaks(computeWaveformBars(buf, 220));
      const texts = targetCues.map((c) => c.text);
      const segs = splitContinuousNarration(buf, texts);
      const bounds =
        segs.length === texts.length
          ? [segs[0].startSec, ...segs.slice(0, -1).map((s) => s.endSec), segs[segs.length - 1].endSec]
          : [0, buf.duration];
      setCuts(bounds);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się przetworzyć nagrania.');
    }
  };

  const handleRedetect = () => {
    if (!decoded) return;
    const texts = targetCues.map((c) => c.text);
    const segs = splitContinuousNarration(decoded, texts);
    if (segs.length === texts.length) {
      setCuts([segs[0].startSec, ...segs.slice(0, -1).map((s) => s.endSec), segs[segs.length - 1].endSec]);
    }
  };

  const playSegment = (idx: number) => {
    if (!decoded || cuts.length < idx + 2) return;
    stopPreview();
    const ctx = getAudioContext();
    const src = ctx.createBufferSource();
    src.buffer = decoded;
    src.connect(ctx.destination);
    const start = cuts[idx];
    const dur = Math.max(0.08, cuts[idx + 1] - start);
    src.start(0, start, dur);
    previewSrcRef.current = src;
  };

  const adjustCut = (boundaryIdx: number, deltaSec: number) => {
    setCuts((prev) => {
      const next = [...prev];
      const min = next[boundaryIdx - 1] + 0.15;
      const max = next[boundaryIdx + 1] - 0.15;
      next[boundaryIdx] = Math.max(min, Math.min(max, Number((next[boundaryIdx] + deltaSec).toFixed(3))));
      return next;
    });
  };

  const handleApply = async () => {
    if (!decoded || cuts.length !== targetCues.length + 1) return;
    setApplying(true);
    try {
      const out = targetCues.map((cue, i) => {
        const start = cuts[i];
        const end = cuts[i + 1];
        const sub = sliceAudioBuffer(decoded, start, Math.max(0, decoded.duration - end));
        const wav = audioBufferToWavBlob(sub);
        const pks = computeWaveformBars(sub, 64);
        return {
          cueId: cue.id,
          blob: wav,
          durationSec: Number(sub.duration.toFixed(3)),
          peaks: pks,
          name: `Teleprompter #${i + 1}`,
        };
      });
      await onApplySegments(out);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Błąd zapisu cięć.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="animate-fade-up flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-overlay/[0.06] bg-[var(--bg-card)] px-5 py-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">Teleprompter & Auto-Cięcie (1 Dubel)</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Przeczytaj zaznaczone kwestie w jednym nagraniu z krótką pauzą między nimi — algorytm DP potnie ciszę i przypisze duble.
            </p>
          </div>
          <button
            onClick={() => {
              stopPreview();
              activeRec?.cancel();
              onClose();
            }}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-strong)] bg-[var(--bg-panel)] px-5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <StudioSelect
              aria-label="Filtr postaci"
              value={charFilter}
              disabled={recording}
              onChange={setCharFilter}
              size="sm"
              options={[
                { value: 'all', label: 'Wszystkie postacie', icon: <Users className="h-3.5 w-3.5 text-[var(--accent-text)]" /> },
                ...project.characters.map((c) => ({
                  value: c.id,
                  label: c.name,
                  icon: <CharacterThumb name={c.name} color={c.color} avatarUrl={c.avatarUrl} />,
                })),
              ]}
            />
            <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={onlyUnrecorded}
                disabled={recording}
                onChange={(e) => setOnlyUnrecorded(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Tylko nienagrane ({targetCues.length})
            </label>
            <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              Czcionka
              <input
                type="range"
                min={18}
                max={42}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="studio-range w-20"
              />
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={showAltText}
                onChange={(e) => setShowAltText(e.target.checked)}
                className="accent-emerald-400"
              />
              Tekst {project.altLanguageCode.toUpperCase()}
            </label>
            <button
              type="button"
              onClick={() => setCountdownEnabled((v) => !v)}
              disabled={recording}
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[12px] font-semibold transition ${
                countdownEnabled
                  ? 'border-[var(--accent)]/60 bg-[var(--accent)]/20 text-[var(--text-primary)]'
                  : 'border-overlay/[0.08] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Odliczanie 3–2–1 przed startem nagrania"
            >
              <Timer className="h-3 w-3" /> 3-2-1
            </button>
            <button
              type="button"
              onClick={() => setMirrorMode((v) => !v)}
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[12px] font-semibold transition ${
                mirrorMode
                  ? 'border-emerald-400/60 bg-emerald-400/15 text-[var(--text-secondary)]'
                  : 'border-overlay/[0.08] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Odbicie lustrzane pod szkło telepromptera"
            >
              <FlipHorizontal2 className="h-3 w-3" /> Lustro
            </button>
          </div>

          <div className="flex items-center gap-2">
            {countdown !== null && (
              <div className="font-mono-tabular flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/20 px-3 py-1 text-sm font-bold text-amber-200">
                Start za {countdown}…
              </div>
            )}
            {recording && (
              <div className="font-mono-tabular flex items-center gap-2 rounded-full border border-[var(--accent)]/50 bg-[var(--accent)]/15 px-3 py-1 text-[var(--accent-text)]">
                <span className="h-2 w-2 rounded-full bg-[var(--accent)] animate-rec" />
                {formatClock(elapsed)}
                <div className="h-2 w-16 overflow-hidden rounded-full bg-black/50">
                  <div className="h-full bg-[var(--text-primary)]" style={{ width: `${Math.min(100, level * 120)}%` }} />
                </div>
              </div>
            )}
            {!recording ? (
              <button
                onClick={handleStart}
                disabled={targetCues.length === 0}
                className="flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-1.5 font-bold text-white hover:brightness-110 disabled:opacity-40"
              >
                <Circle className="h-3.5 w-3.5 fill-current" /> Nagraj ciągiem
              </button>
            ) : (
              <button
                onClick={handleStop}
                className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-1.5 font-bold text-[#09090b]"
              >
                <Square className="h-3.5 w-3.5 fill-current" /> Zakończ i potnij
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="border-b border-red-500/40 bg-red-950/60 px-5 py-2 text-xs text-red-200">{error}</div>
        )}

        <div className="flex-1 overflow-y-auto p-5">
          {!decoded ? (
            <div className={`mx-auto max-w-3xl space-y-5 ${mirrorMode ? '-scale-x-100' : ''}`}>
              {targetCues.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-strong)] p-12 text-center text-sm text-[var(--text-secondary)]">
                  Brak odblokowanych kwestii do nagrania dla wybranego filtra.
                </div>
              ) : (
                targetCues.map((cue, idx) => {
                  const ch = charMap.get(cue.characterId);
                  const emo = EMOTION_LABELS_PL[cue.emotion];
                  return (
                    <div
                      key={cue.id}
                      className="rounded-2xl border border-overlay/[0.06] bg-[var(--bg-elevated)] p-4"
                      style={{ borderLeft: `5px solid ${ch?.color ?? '#f4f4f5'}` }}
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs font-bold" style={{ color: ch?.color ?? '#f4f4f5' }}>
                        <span>#{idx + 1}</span>
                        <span className="inline-flex items-center gap-1.5">
                          {ch && <CharacterThumb name={ch.name} color={ch.color} avatarUrl={ch.avatarUrl} />}
                          {ch?.name}
                        </span>
                        <span className="font-mono-tabular text-[12px] font-normal text-[var(--text-muted)]">{formatClock(cue.startSec)}</span>
                        {emo && (
                          <span className="rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/18 px-1.5 py-0.5 text-[12px] font-bold tracking-wide text-[var(--accent-ink)]">
                            {emo}
                          </span>
                        )}
                        {cue.voiceNote && <span className="font-normal italic text-[var(--text-secondary)]">({cue.voiceNote})</span>}
                      </div>
                      <p className="font-semibold leading-snug text-[var(--text-primary)]" style={{ fontSize }}>
                        {cue.text}
                      </p>
                      {showAltText && cue.textAlt?.trim() && (
                        <p className="mt-1.5 border-t border-overlay/[0.05] pt-1.5 text-sm italic text-[var(--text-secondary)]">
                          {project.altLanguageCode.toUpperCase()}: {cue.textAlt}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Nagrano <strong className="text-[var(--text-primary)]">{decoded.duration.toFixed(2)}s</strong> · Wykryto cięć dla{' '}
                  <strong>{targetCues.length}</strong> kwestii ({rawBlob ? `${(rawBlob.size / 1024).toFixed(0)} KB` : ''})
                </span>
                <button
                  onClick={handleRedetect}
                  className="flex items-center gap-1 rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-hover)]/12 px-3 py-1 font-semibold text-[var(--accent-text)]"
                >
                  <Scissors className="h-3.5 w-3.5" /> Przelicz automatyczne cięcia
                </button>
              </div>

              <div className="relative h-24 overflow-hidden rounded-xl border border-overlay/[0.085] bg-[var(--bg-panel)]">
                <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="h-full w-full">
                  {peaks.map((p, i) => {
                    const x = (i / Math.max(1, peaks.length)) * 1000;
                    const h = Math.max(2, p * 90);
                    return (
                      <rect
                        key={i}
                        x={x}
                        y={50 - h / 2}
                        width={Math.max(1.5, 1000 / Math.max(1, peaks.length) - 1)}
                        height={h}
                        fill="#f43f5e"
                        opacity={0.75}
                      />
                    );
                  })}
                  {cuts.slice(1, -1).map((t, i) => {
                    const x = (t / decoded.duration) * 1000;
                    return <line key={i} x1={x} x2={x} y1={0} y2={100} stroke="#f4f4f5" strokeWidth={2.5} />;
                  })}
                </svg>
              </div>

              <div className="space-y-2 text-xs">
                {targetCues.map((cue, idx) => {
                  const s = cuts[idx] ?? 0;
                  const e = cuts[idx + 1] ?? decoded.duration;
                  const ch = charMap.get(cue.characterId);
                  return (
                    <div
                      key={cue.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-bold" style={{ color: ch?.color }}>
                          #{idx + 1} {ch?.name} ·{' '}
                          <span className="font-mono-tabular text-[var(--text-secondary)]">
                            {s.toFixed(2)}s → {e.toFixed(2)}s ({(e - s).toFixed(2)}s)
                          </span>
                        </div>
                        <div className="truncate text-[var(--text-primary)]">{cue.text}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {idx > 0 && (
                          <>
                            <button
                              onClick={() => adjustCut(idx, -0.15)}
                              className="rounded border border-[var(--border-strong)] px-1.5 py-1 text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent)]"
                            >
                              Start −0.15s
                            </button>
                            <button
                              onClick={() => adjustCut(idx, 0.15)}
                              className="rounded border border-[var(--border-strong)] px-1.5 py-1 text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent)]"
                            >
                              Start +0.15s
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => playSegment(idx)}
                          className="flex items-center gap-1 rounded-lg bg-[var(--accent-hover)]/15 px-2.5 py-1 font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]/25"
                        >
                          <Play className="h-3 w-3" /> Odsłuchaj
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {decoded && (
          <div className="flex items-center justify-between border-t border-overlay/[0.06] bg-[var(--bg-card)] px-5 py-3">
            <button
              onClick={() => {
                setDecoded(null);
                setRawBlob(null);
                setCuts([]);
              }}
              className="rounded-lg border border-overlay/[0.09] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Nagraj ponownie
            </button>
            <button
              onClick={handleApply}
              disabled={applying}
              className="flex items-center gap-2 rounded-xl bg-[var(--text-primary)] px-5 py-2 text-xs font-bold text-[var(--bg-canvas)] hover:brightness-105 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {applying ? 'Zapisywanie cięć…' : `Zapisz ${targetCues.length} dubli do kwestii`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
