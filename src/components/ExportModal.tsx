import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  Film,
  Layers,
  Loader2,
  ShieldCheck,
  Subtitles,
  User,
  X,
} from 'lucide-react';
import type { DubbingProject } from '../types/dubbing';
import { exportToAss, exportToRecordingScriptTxt, exportToSrt, exportToVtt } from '../lib/transcript';
import { exportToCsv, formatQaReportText } from '../lib/scriptStats';
import { buildProjectDiscordSummary } from '../lib/discordSummary';
import { formatBytes, loadMediaBlob } from '../lib/audioStore';
import type { BackgroundState } from '../hooks/useBackgroundTrack';
import {
  audioBufferToWavBlob,
  mixProjectAudio,
  triggerBlobDownload,
  type MixStemMode,
} from '../lib/audioEngine';
import { CharacterThumb } from './CharacterAvatar';
import { FilmExportCard } from './FilmExportCard';
import { StudioSelect } from './StudioSelect';
import { runProjectQa } from '../lib/qa';
import { exportDubbedVideo, probeBrowserCapabilities } from '../lib/videoExporter';
import { calcProjectTotalDuration, estimateWavSizeBytes, formatClock, slugifyPl } from '../lib/timecode';
import { buildZip } from '../lib/projectArchive';

interface ExportModalProps {
  open: boolean;
  project: DubbingProject;
  onClose: () => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
  onJumpToCue?: (cueId: string) => void;
  background: BackgroundState;
  onMakeBackground: () => void;
  /** Grows when a file arrives from the room. */
  mediaRevision: number;
}

export const ExportModal: React.FC<ExportModalProps> = ({ open, project, onClose, onNotify, onJumpToCue, background, onMakeBackground, mediaRevision }) => {
  const [webCodecsOk, setWebCodecsOk] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pct, setPct] = useState(0);
  const [stage, setStage] = useState('');

  const [preferMp4, setPreferMp4] = useState(true);
  const [resolution, setResolution] = useState<'720p' | '1080p'>('720p');
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>(() => project.video.fitMode ?? 'contain');
  const [targetLufsChoice, setTargetLufsChoice] = useState<'project' | '-14' | '-16' | 'none'>(() =>
    project.targetLufs === -16 ? '-16' : project.targetLufs === -23 ? 'project' : '-14'
  );
  const resolvedTargetLufs: number | null =
    targetLufsChoice === 'none'
      ? null
      : targetLufsChoice === '-16'
      ? -16
      : targetLufsChoice === '-14'
      ? -14
      : project.targetLufs;
  const [burnSubtitles, setBurnSubtitles] = useState(false);
  const [exportAltSubs, setExportAltSubs] = useState(false);
  const [includeSpeaker, setIncludeSpeaker] = useState(true);

  const estDur = useMemo(() => calcProjectTotalDuration(project), [project]);
  const hasProjectRange =
    typeof project.rangeInSec === 'number' &&
    typeof project.rangeOutSec === 'number' &&
    project.rangeOutSec > project.rangeInSec + 0.3;
  const [useRange, setUseRange] = useState(hasProjectRange);
  const [rangeStart, setRangeStart] = useState(() =>
    hasProjectRange ? project.rangeInSec!.toFixed(1) : '0'
  );
  const [rangeEnd, setRangeEnd] = useState(() =>
    hasProjectRange ? project.rangeOutSec!.toFixed(1) : estDur.toFixed(1)
  );
  const [roleCharId, setRoleCharId] = useState<string>(() => project.characters[0]?.id ?? '');

  useEffect(() => {
    if (open) {
      setFitMode(project.video.fitMode ?? 'contain');
      setTargetLufsChoice(
        project.targetLufs === -16 ? '-16' : project.targetLufs === -23 ? 'project' : '-14'
      );
      if (hasProjectRange) {
        setUseRange(true);
        setRangeStart(project.rangeInSec!.toFixed(1));
        setRangeEnd(project.rangeOutSec!.toFixed(1));
      } else {
        setRangeEnd(estDur.toFixed(1));
      }
      if (!project.characters.some((c) => c.id === roleCharId)) {
        setRoleCharId(project.characters[0]?.id ?? '');
      }
      probeBrowserCapabilities()
        .then((c) => setWebCodecsOk(c.webCodecsMp4))
        .catch(() => {});
    }
  }, [open, estDur, project.characters, project.video.fitMode, project.rangeInSec, project.rangeOutSec, hasProjectRange, roleCharId]);

  const qaIssues = useMemo(() => (open ? runProjectQa(project) : []), [open, project]);
  const qaErrors = qaIssues.filter((i) => i.severity === 'error');
  const qaWarns = qaIssues.filter((i) => i.severity === 'warn');

  if (!open) return null;

  const slug = slugifyPl(project.title, 'dubbing-project');
  const activeExportRange = useRange
    ? Math.max(0.5, (Number.parseFloat(rangeEnd) || estDur) - Math.max(0, Number.parseFloat(rangeStart) || 0))
    : estDur;
  const estWavBytes = estimateWavSizeBytes(activeExportRange, 48000, 2, 16);
  const invalidRange =
    useRange && (Number.parseFloat(rangeEnd) || estDur) <= Math.max(0, Number.parseFloat(rangeStart) || 0) + 0.1;

  const getActiveRange = (): { startSec: number; endSec: number } | undefined => {
    if (!useRange) return undefined;
    const s = Math.max(0, Number.parseFloat(rangeStart) || 0);
    const e = Math.max(s + 0.5, Number.parseFloat(rangeEnd) || estDur);
    return { startSec: s, endSec: e };
  };

  const runMixWav = async (stem: MixStemMode, tag: string, label: string) => {
    setBusy(tag);
    try {
      const mixed = await mixProjectAudio(project, stem, 48000, getActiveRange(), resolvedTargetLufs);
      const blob = audioBufferToWavBlob(mixed.buffer);
      triggerBlobDownload(blob, `${slug}-${tag}.wav`);
      onNotify(
        `Wyeksportowano ${label} (${mixed.durationSec.toFixed(1)}s, ${mixed.loudness.after.toFixed(1)} LUFS).`,
        'ok'
      );
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd eksportu audio.', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const runAllStems = async () => {
    setBusy('stems');
    try {
      const range = getActiveRange();
      const stems: Array<{ mode: MixStemMode; name: string }> = [
        { mode: { kind: 'dub' }, name: 'dub' },
        { mode: { kind: 'music' }, name: 'music' },
        { mode: { kind: 'sfx' }, name: 'sfx' },
        { mode: { kind: 'original' }, name: 'original' },
      ];
      for (const st of stems) {
        const mixed = await mixProjectAudio(project, st.mode, 48000, range);
        triggerBlobDownload(audioBufferToWavBlob(mixed.buffer), `${slug}-stem-${st.name}.wav`);
        await new Promise((r) => setTimeout(r, 200));
      }
      onNotify('Pobrano 4 ścieżki WAV (dub, music, sfx, original).', 'ok');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd eksportu stemów.', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const runAllStemsZip = async () => {
    setBusy('stems-zip');
    try {
      const range = getActiveRange();
      const stems: Array<{ mode: MixStemMode; name: string }> = [
        { mode: { kind: 'dub' }, name: 'dub' },
        { mode: { kind: 'music' }, name: 'music' },
        { mode: { kind: 'sfx' }, name: 'sfx' },
        { mode: { kind: 'original' }, name: 'original' },
      ];
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      for (const st of stems) {
        const mixed = await mixProjectAudio(project, st.mode, 48000, range);
        const wavBlob = audioBufferToWavBlob(mixed.buffer);
        entries.push({
          name: `${slug}-stem-${st.name}.wav`,
          data: new Uint8Array(await wavBlob.arrayBuffer()),
        });
      }
      const zipBytes = buildZip(entries);
      triggerBlobDownload(
        new Blob([zipBytes as unknown as BlobPart], { type: 'application/zip' }),
        `${slug}-stems.zip`
      );
      onNotify('Spakowano i pobrano 4 stemy WAV w jednym archiwum .ZIP.', 'ok');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd pakowania stemów ZIP.', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const runCharacterStemsZip = async () => {
    setBusy('role-stems-zip');
    try {
      const range = getActiveRange();
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      let idx = 1;
      for (const ch of project.characters) {
        const hasAny = project.cues.some((c) => c.characterId === ch.id);
        if (!hasAny) continue;
        const mixed = await mixProjectAudio(project, { kind: 'character', characterId: ch.id }, 48000, range, null);
        const wavBlob = audioBufferToWavBlob(mixed.buffer);
        const safeName = ch.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || `rola-${idx}`;
        entries.push({
          name: `${slug}-${String(idx).padStart(2, '0')}-${safeName}.wav`,
          data: new Uint8Array(await wavBlob.arrayBuffer()),
        });
        idx += 1;
      }
      const extras: Array<{ mode: MixStemMode; name: string }> = [
        { mode: { kind: 'music' }, name: 'muzyka' },
        { mode: { kind: 'sfx' }, name: 'sfx' },
        { mode: { kind: 'original' }, name: 'oryginal' },
      ];
      for (const ex of extras) {
        const mixed = await mixProjectAudio(project, ex.mode, 48000, range, null);
        const wavBlob = audioBufferToWavBlob(mixed.buffer);
        entries.push({
          name: `${slug}-tlo-${ex.name}.wav`,
          data: new Uint8Array(await wavBlob.arrayBuffer()),
        });
      }
      const zipBytes = buildZip(entries);
      triggerBlobDownload(
        new Blob([zipBytes as unknown as BlobPart], { type: 'application/zip' }),
        `${slug}-stemy-postaci.zip`
      );
      onNotify(`Spakowano ${entries.length} plików WAV (osobne role + muzyka/SFX/oryginał) w .ZIP.`, 'ok');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd pakowania stemów postaci.', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const runVideoExport = async () => {
    setBusy('video');
    setPct(0);
    setStage('Przygotowanie renderu…');
    try {
      const range = getActiveRange();
      const res = await exportDubbedVideo(project, {
        resolution,
        fps,
        aspectRatio: project.aspectRatio,
        fitMode,
        targetLufs: resolvedTargetLufs,
        burnSubtitles,
        subtitleStyle: project.subtitleStyle,
        preferMp4,
        ...(range ? { startSec: range.startSec, endSec: range.endSec } : {}),
        onProgress: (p, st) => {
          setPct(Math.round(p));
          setStage(st);
        },
      });
      triggerBlobDownload(res.blob, `${slug}.${res.ext}`);
      onNotify(
        `Wyeksportowano ${res.ext.toUpperCase()} (${(res.blob.size / 1024 / 1024).toFixed(2)} MB, ${res.engine}).`,
        'ok'
      );
      setPct(100);
      setStage('Gotowe!');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Błąd eksportu wideo.', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const exportSubFile = (kind: 'srt' | 'vtt' | 'ass' | 'txt' | 'json') => {
    if (kind === 'srt') {
      const txt = exportToSrt(project.cues, project.characters, { useAlt: exportAltSubs, includeSpeaker });
      triggerBlobDownload(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `${slug}.srt`);
    } else if (kind === 'vtt') {
      const txt = exportToVtt(project.cues, project.characters, { useAlt: exportAltSubs, includeSpeaker });
      triggerBlobDownload(new Blob([txt], { type: 'text/vtt;charset=utf-8' }), `${slug}.vtt`);
    } else if (kind === 'ass') {
      const txt = exportToAss(project.cues, project.characters, {
        title: project.title,
        useAlt: exportAltSubs,
        includeSpeaker,
      });
      triggerBlobDownload(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `${slug}.ass`);
    } else if (kind === 'txt') {
      const txt = exportToRecordingScriptTxt(project);
      triggerBlobDownload(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `${slug}-scenariusz.txt`);
    } else {
      triggerBlobDownload(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), `${slug}.dubbing.json`);
    }
    onNotify(`Pobrano plik .${kind.toUpperCase()}.`, 'ok');
  };

  const selectedRole = project.characters.find((c) => c.id === roleCharId);
  const roleSlug = selectedRole ? slugifyPl(selectedRole.name, 'rola', 32) : 'rola';

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="animate-fade-up flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-overlay/[0.085] bg-[var(--bg-panel)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-overlay/[0.06] px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">Pobierz gotowy dubbing</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {project.title} · {project.aspectRatio} · {formatClock(estDur)} · {project.cues.length} kwestii
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={busy !== null}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-overlay/[0.08] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <FilmExportCard
            project={project}
            slug={slug}
            targetLufs={project.targetLufs}
            disabled={busy !== null && busy !== 'film'}
            onBusy={(on) => setBusy(on ? 'film' : null)}
            background={background}
            onMakeBackground={onMakeBackground}
            mediaRevision={mediaRevision}
            loadFile={loadMediaBlob}
            onNotify={onNotify}
            onJumpToCue={
              onJumpToCue &&
              ((cueId) => {
                onJumpToCue(cueId);
                onClose();
              })
            }
          />

          <details className="group">
            <summary className="cursor-pointer rounded-xl border border-overlay/[0.08] px-4 py-3 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              Inne pliki: sam dźwięk, napisy, wersja pionowa, fragment
            </summary>
            <div className="mt-4 space-y-4">
          {/* QA PRE-FLIGHT CHECKLIST & RANGE */}
          <div className="grid gap-3 md:grid-cols-2">
            <div
              className={`rounded-xl border p-3 text-xs ${
                qaErrors.length > 0
                  ? 'border-rose-500/45 bg-rose-500/10 text-rose-100'
                  : qaWarns.length > 0
                  ? 'border-amber-400/35 bg-amber-500/10 text-amber-100'
                  : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                {qaErrors.length > 0 || qaWarns.length > 0 ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {qaErrors.length > 0
                    ? `Kontrola QA: ${qaErrors.length} błęd., ${qaWarns.length} ostrz.`
                    : qaWarns.length > 0
                    ? `Kontrola QA: ${qaWarns.length} ostrz. przed eksportem`
                    : 'Kontrola QA: gotowe do eksportu!'}
                </span>
              </div>
              {(qaErrors.length > 0 || qaWarns.length > 0) && (
                <ul className="mt-1.5 space-y-1 text-[12px] opacity-95">
                  {[...qaErrors, ...qaWarns].slice(0, 4).map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate">• {item.message}</span>
                      {item.cueId && onJumpToCue && (
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToCue(item.cueId!);
                            onClose();
                          }}
                          className="shrink-0 rounded bg-overlay/15 px-1.5 py-0.5 text-[12px] font-bold hover:bg-overlay/25"
                        >
                          Skocz
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-overlay/[0.06] bg-overlay/[0.025] p-3 text-xs">
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={useRange}
                  onChange={(e) => setUseRange(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Eksportuj tylko wybrany zakres czasu (s)
              </label>
              {invalidRange && <p className="mt-1 text-[12px] font-semibold text-rose-300">Koniec zakresu musi być później niż początek.</p>}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                  Od
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    disabled={!useRange}
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    className="font-mono-tabular w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[var(--text-primary)] disabled:opacity-40"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                  Do
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    disabled={!useRange}
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    className="font-mono-tabular w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[var(--text-primary)] disabled:opacity-40"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* VIDEO */}
            <div className="space-y-3 rounded-2xl border border-overlay/[0.065] bg-[var(--bg-card)] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                  <Film className="h-4 w-4 text-[var(--text-primary)]" /> Film w innym formacie
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[12px] font-bold ${
                    webCodecsOk ? 'bg-emerald-500/20 text-emerald-300' : 'bg-[var(--accent)]/20 text-[var(--accent-ink)]'
                  }`}
                >
                  {webCodecsOk ? 'WebCodecs H.264/AAC' : 'MediaRecorder WebM'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="block">
                  <span className="mb-1 block text-[12px] uppercase text-[var(--text-secondary)]">Rozdzielczość</span>
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value as '720p' | '1080p')}
                    className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1.5 text-[var(--text-primary)]"
                  >
                    <option value="720p">720p (szybko)</option>
                    <option value="1080p">1080p Full HD</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[12px] uppercase text-[var(--text-secondary)]">Klatkaż (FPS)</span>
                  <select
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value) as 24 | 30 | 60)}
                    className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1.5 text-[var(--text-primary)]"
                  >
                    <option value={24}>24 fps (kino)</option>
                    <option value={30}>30 fps</option>
                    <option value={60}>60 fps</option>
                  </select>
                </label>
              </div>

              <label className="block text-xs">
                <span className="mb-1 block text-[12px] uppercase text-[var(--text-secondary)]">Dopasowanie kadru wideo</span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--bg-panel)] p-0.5 ring-1 ring-overlay/[0.08]">
                  {([
                    { id: 'contain', label: 'Dopasuj (cały kadr)' },
                    { id: 'cover', label: 'Wypełnij (przytnij)' },
                  ] as const).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setFitMode(m.id)}
                      className={`rounded-md py-1 text-[12px] font-semibold transition ${
                        fitMode === m.id ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </label>

              {hasProjectRange && (
                <div className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/14 px-2.5 py-1.5 text-[12px] text-[var(--accent-ink)]">
                  Wykryto zakres <strong>In–Out</strong> z osi czasu: {formatClock(project.rangeInSec!)} → {formatClock(project.rangeOutSec!)} ({(project.rangeOutSec! - project.rangeInSec!).toFixed(1)} s)
                </div>
              )}

              <div className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={preferMp4}
                    onChange={(e) => setPreferMp4(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Preferuj MP4 (H.264/AAC, inaczej fallback WebM)
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={burnSubtitles}
                    onChange={(e) => setBurnSubtitles(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Wpal napisy na obraz ({project.subtitleStyle})
                </label>
              </div>

              <button
                onClick={runVideoExport}
                disabled={busy !== null}
                className="comic-badge flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--text-primary)] py-2.5 text-xs font-bold text-[var(--bg-canvas)] hover:bg-white disabled:opacity-50"
              >
                {busy === 'video' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {busy === 'video' ? 'Renderowanie…' : 'Renderuj i pobierz wideo'}
              </button>

              {stage && (
                <div className="space-y-1 rounded-xl bg-overlay/[0.06] p-2.5 text-[12px]">
                  <div className="flex items-center justify-between text-[var(--text-primary)]">
                    <span className="flex items-center gap-1.5">
                      {pct >= 100 && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                      {stage}
                    </span>
                    <span className="font-mono-tabular font-bold text-[var(--text-primary)]">{pct}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-overlay/[0.1]">
                    <div className="h-full bg-[var(--text-primary)] transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}
            </div>

            {/* AUDIO */}
            <div className="space-y-3 rounded-2xl border border-overlay/[0.065] bg-[var(--bg-card)] p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <FileAudio className="h-4 w-4 text-[var(--accent-text)]" /> Audio Master & Stemy (WAV)
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Pełny miks stereo 48 kHz, ok. {formatBytes(estWavBytes)}.
              </p>
              <label className="block text-[12px]">
                <span className="mb-1 block text-[12px] uppercase text-[var(--text-secondary)]">Głośność ogólna (cały dubbing)</span>
                <select
                  value={targetLufsChoice}
                  onChange={(e) => setTargetLufsChoice(e.target.value as 'project' | '-14' | '-16' | 'none')}
                  className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1.5 text-[var(--text-primary)]"
                >
                  <option value="-14">−14 LUFS — YouTube (złoty środek)</option>
                  <option value="-16">−16 LUFS — podcast / łagodniej</option>
                  <option value="none">Bez normalizacji (surowy miks)</option>
                </select>
              </label>
              <button
                onClick={() => runMixWav({ kind: 'master' }, 'master', 'Master WAV')}
                disabled={busy !== null}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] py-2.5 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
              >
                {busy === 'master' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Eksportuj Master WAV (48 kHz)
              </button>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={runAllStemsZip}
                  disabled={busy !== null}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/45 bg-[var(--accent)]/18 py-2 text-[12px] font-bold text-[var(--accent-ink)] hover:bg-[var(--accent)]/30 disabled:opacity-50"
                >
                  {busy === 'stems-zip' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5 text-[var(--accent-text)]" />}
                  4 stemy (.ZIP)
                </button>
                <button
                  onClick={runCharacterStemsZip}
                  disabled={busy !== null || project.characters.length === 0}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/14 py-2 text-[12px] font-bold text-emerald-100 hover:bg-emerald-500/24 disabled:opacity-50"
                  title="Osobny plik WAV dla każdej postaci + muzyka, SFX i oryginał w jednym archiwum .ZIP"
                >
                  {busy === 'role-stems-zip' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5 text-emerald-300" />}
                  Role osobno (.ZIP)
                </button>
              </div>
              <button
                onClick={runAllStems}
                disabled={busy !== null}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-overlay/[0.07] bg-overlay/[0.03] py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-overlay/[0.07] disabled:opacity-50"
              >
                {busy === 'stems' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3 text-[var(--accent-text)]" />}
                Pobierz 4 stemy jako osobne pliki WAV
              </button>
              <div className="grid grid-cols-2 gap-1.5 text-[12px]">
                <button
                  onClick={() => runMixWav({ kind: 'dub' }, 'dub', 'Głos (dubbing)')}
                  disabled={busy !== null}
                  className="rounded-lg border border-overlay/[0.07] bg-overlay/[0.03] py-1.5 text-[var(--text-primary)] hover:border-[var(--accent)]"
                >
                  Tylko Dubbing
                </button>
                <button
                  onClick={() => runMixWav({ kind: 'original' }, 'original', 'Tło M&E')}
                  disabled={busy !== null}
                  className="rounded-lg border border-overlay/[0.07] bg-overlay/[0.03] py-1.5 text-[var(--text-primary)] hover:border-[var(--accent)]"
                >
                  Tylko Oryginał / M&E
                </button>
              </div>

              {/* Single-role export for sound editor */}
              {project.characters.length > 0 && (
                <div className="flex items-center gap-1.5 border-t border-overlay/[0.06] pt-2.5 text-[12px]">
                  <User className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                  <StudioSelect
                    value={roleCharId}
                    onChange={setRoleCharId}
                    aria-label="Wybierz rolę do eksportu WAV"
                    size="sm"
                    className="min-w-0 flex-1"
                    options={project.characters.map((ch) => ({
                      value: ch.id,
                      label: ch.name,
                      icon: <CharacterThumb name={ch.name} color={ch.color} avatarUrl={ch.avatarUrl} />,
                    }))}
                  />
                  <button
                    onClick={() =>
                      runMixWav(
                        { kind: 'character', characterId: roleCharId },
                        `role-${roleSlug}`,
                        `rolę ${selectedRole?.name ?? ''}`
                      )
                    }
                    disabled={busy !== null || !roleCharId}
                    className="shrink-0 rounded-lg bg-overlay/[0.08] px-2.5 py-1.5 font-semibold text-[var(--text-primary)] hover:bg-[var(--accent)] disabled:opacity-40"
                  >
                    {busy === `role-${roleSlug}` ? '…' : 'WAV roli'}
                  </button>
                </div>
              )}
            </div>

            {/* SUBTITLES & BACKUP */}
            <div className="space-y-3 rounded-2xl border border-overlay/[0.065] bg-[var(--bg-card)] p-4 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                  <Subtitles className="h-4 w-4 text-[var(--text-primary)]" /> Napisy, Scenariusz i Backup
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={includeSpeaker}
                      onChange={(e) => setIncludeSpeaker(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    Z nazwą postaci
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={exportAltSubs}
                      onChange={(e) => setExportAltSubs(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    Drugi język ({project.altLanguageCode.toUpperCase()})
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <button
                  onClick={() => exportSubFile('srt')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.07] bg-overlay/[0.03] py-2.5 font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                >
                  <Subtitles className="h-3.5 w-3.5 text-[var(--text-primary)]" /> Pobierz .SRT
                </button>
                <button
                  onClick={() => exportSubFile('vtt')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.07] bg-overlay/[0.03] py-2.5 font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                >
                  <Subtitles className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Pobierz .VTT
                </button>
                <button
                  onClick={() => exportSubFile('ass')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent)]/12 py-2.5 font-semibold text-[var(--accent-ink)] hover:border-[var(--accent)]"
                  title="Napisy SubStation Alpha (.ASS) z kolorami i stylami dla każdej postaci"
                >
                  <Subtitles className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Pobierz .ASS
                </button>
                <button
                  onClick={() => {
                    const csv = exportToCsv(project);
                    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${slug}-scenariusz.csv`);
                    onNotify('Pobrano scenariusz .CSV (Excel / Google Sheets).', 'ok');
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.07] bg-overlay/[0.03] py-2.5 font-semibold text-[var(--text-primary)] hover:border-emerald-400"
                  title="Arkusz kalkulacyjny CSV UTF-8 z BOM (Excel / Google Sheets)"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> Arkusz .CSV
                </button>
                <button
                  onClick={() => exportSubFile('txt')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.07] bg-overlay/[0.03] py-2.5 font-semibold text-[var(--text-primary)] hover:border-emerald-400"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-400" /> Scenariusz .TXT
                </button>
                <button
                  onClick={() => {
                    const report = formatQaReportText(project, qaIssues);
                    triggerBlobDownload(new Blob([report], { type: 'text/plain;charset=utf-8' }), `${slug}-raport-qa.txt`);
                    onNotify('Pobrano raport kontroli jakości (QA .TXT).', 'ok');
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.07] bg-overlay/[0.03] py-2.5 font-semibold text-[var(--text-primary)] hover:border-amber-400"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-300" /> Raport QA
                </button>
                <button
                  onClick={() => exportSubFile('json')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.07] bg-overlay/[0.03] py-2.5 font-semibold text-[var(--text-primary)] hover:border-violet-400"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-violet-400" /> Kopia .JSON
                </button>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(buildProjectDiscordSummary(project));
                      onNotify('Skopiowano podsumowanie projektu na Discorda!', 'ok');
                    } catch {
                      onNotify('Nie udało się skopiować do schowka.', 'warn');
                    }
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.07] bg-overlay/[0.03] py-2.5 font-semibold text-[var(--text-primary)] hover:border-indigo-300"
                >
                  <Copy className="h-3.5 w-3.5 text-indigo-300" /> Status Discord
                </button>
              </div>
            </div>
          </div>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
};
