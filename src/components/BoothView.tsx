import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Film,
  Gauge,
  Maximize2,
  Mic,
  Minimize2,
  Play,
  RotateCcw,
  Search,
  Square,
  Star,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  CollabPeer,
  CueReviewStatus,
  DubCue,
  DubbingProject,
} from '../types/dubbing';
import { calcAutoFitSpeed, formatClock, getCueEffectiveDuration } from '../lib/timecode';
import { downloadRolePack, EMOTION_LABELS_PL } from '../lib/rolePack';
import { calcRemainingBoothTime } from '../lib/studioGuide';
import { CueCommentsSection } from './CueCommentsSection';
import { buildYouTubeEmbedUrl, sendYouTubeCommand } from '../lib/youtube';

interface BoothViewProps {
  project: DubbingProject;
  videoUrl: string | null;
  selectedCueId: string | null;
  isRecording: boolean;
  recSec: number;
  micLevel: number;
  peers: CollabPeer[];
  commentAuthor?: string;
  adrCountInEnabled?: boolean;
  onToggleAdrCountIn?: () => void;
  adrCountdown?: number | null;
  onSelectCue: (cueId: string) => void;
  onToggleRecord: (cueId: string) => void;
  onPreviewCue: (cueId: string) => void;
  onPlayOriginalWindow: (startSec: number, endSec: number) => void;
  onUpdateCue: (cueId: string, patch: Partial<DubCue>) => void;
  onAutoFitSpeed: (cueId: string) => void;
  onSelectTake: (cueId: string, takeId: string) => void;
  onDeleteTake: (cueId: string, takeId: string) => void;
  onImportVideo: (file: File) => void;
}

const STATUS_META: Record<CueReviewStatus, { label: string; cls: string }> = {
  todo: { label: 'Do nagrania', cls: 'border-[#4a2630] bg-[#1f0e13] text-[#d9b4b8]' },
  review: { label: 'Do sprawdzenia', cls: 'border-amber-500/45 bg-amber-500/15 text-amber-200' },
  retake: { label: 'Do poprawki', cls: 'border-rose-500/55 bg-rose-500/18 text-rose-200' },
  approved: { label: 'Zatwierdzone', cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200' },
};

export const BoothView: React.FC<BoothViewProps> = ({
  project,
  videoUrl,
  selectedCueId,
  isRecording,
  recSec,
  micLevel,
  peers,
  commentAuthor = 'Aktor',
  adrCountInEnabled = true,
  onToggleAdrCountIn,
  adrCountdown = null,
  onSelectCue,
  onToggleRecord,
  onPreviewCue,
  onPlayOriginalWindow,
  onUpdateCue,
  onAutoFitSpeed,
  onSelectTake,
  onDeleteTake,
  onImportVideo,
}) => {
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'todo' | 'retake' | 'review' | 'approved' | 'comments'>('all');
  const [queueQuery, setQueueQuery] = useState('');
  const [focusMode, setFocusMode] = useState(false);
  const [promptSizePx, setPromptSizePx] = useState<number>(24);
  const [copiedLine, setCopiedLine] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState<boolean>(() => {
    try {
      return localStorage.getItem('haraka_booth_auto_advance_v1') !== '0';
    } catch {
      return true;
    }
  });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytRef = useRef<HTMLIFrameElement | null>(null);
  const [ytMuted, setYtMuted] = useState(true);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const prevRecordingRef = useRef<boolean>(false);
  const prevTakeCountRef = useRef<number>(0);

  const toggleAutoAdvance = () => {
    setAutoAdvance((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('haraka_booth_auto_advance_v1', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const charMap = useMemo(() => new Map(project.characters.map((c) => [c.id, c])), [project.characters]);

  const filteredCues = useMemo(() => {
    const q = queueQuery.trim().toLocaleLowerCase('pl-PL');
    return [...project.cues]
      .sort((a, b) => a.startSec - b.startSec)
      .filter((c) => (roleFilter === 'all' ? true : c.characterId === roleFilter))
      .filter((c) => {
        if (statusFilter === 'all') return true;
        if (statusFilter === 'comments') return c.comments?.some((cm) => !cm.resolved) ?? false;
        const st: CueReviewStatus = c.reviewStatus ?? (c.takes.length > 0 ? 'review' : 'todo');
        return st === statusFilter;
      })
      .filter((c) => {
        if (!q) return true;
        const chName = charMap.get(c.characterId)?.name ?? '';
        return `${c.text} ${c.textAlt ?? ''} ${c.voiceNote ?? ''} ${chName}`.toLocaleLowerCase('pl-PL').includes(q);
      });
  }, [project.cues, roleFilter, statusFilter, queueQuery, charMap]);

  const timeEstimate = useMemo(() => calcRemainingBoothTime(filteredCues), [filteredCues]);

  const activeCue =
    filteredCues.find((c) => c.id === selectedCueId) ??
    filteredCues[0] ??
    project.cues.find((c) => c.id === selectedCueId) ??
    project.cues[0] ??
    null;

  const activeIdx = activeCue ? filteredCues.findIndex((c) => c.id === activeCue.id) : -1;
  const activeChar = activeCue ? charMap.get(activeCue.characterId) : undefined;
  const prevContextCue = useMemo(() => {
    if (!activeCue) return null;
    const sorted = [...project.cues].sort((a, b) => a.startSec - b.startSec);
    const pos = sorted.findIndex((c) => c.id === activeCue.id);
    if (pos <= 0) return null;
    return sorted[pos - 1];
  }, [project.cues, activeCue]);
  const activeStatus: CueReviewStatus = activeCue
    ? activeCue.reviewStatus ?? (activeCue.takes.length > 0 ? 'review' : 'todo')
    : 'todo';

  const recordingPeer = activeCue
    ? peers.find((p) => p.recordingCueId === activeCue.id)
    : undefined;

  const fit = activeCue ? calcAutoFitSpeed(activeCue) : null;
  const effDur = activeCue ? getCueEffectiveDuration(activeCue) : 0;
  const diffSec = activeCue ? effDur - activeCue.durationSec : 0;

  const doneCount = filteredCues.filter((c) => c.takes.length > 0).length;
  const approvedCount = filteredCues.filter((c) => c.reviewStatus === 'approved').length;
  const pendingQueueCount = filteredCues.filter((c) => {
    const st: CueReviewStatus = c.reviewStatus ?? (c.takes.length > 0 ? 'review' : 'todo');
    return st === 'todo' || st === 'retake';
  }).length;

  const findNextPendingCueId = (fromCueId?: string | null): string | null => {
    if (filteredCues.length === 0) return null;
    const startIdx = fromCueId ? filteredCues.findIndex((c) => c.id === fromCueId) : activeIdx;
    for (let offset = 1; offset <= filteredCues.length; offset += 1) {
      const candidate = filteredCues[(Math.max(-1, startIdx) + offset) % filteredCues.length];
      if (candidate.id === fromCueId) continue;
      const st: CueReviewStatus = candidate.reviewStatus ?? (candidate.takes.length > 0 ? 'review' : 'todo');
      if (st === 'todo' || st === 'retake') return candidate.id;
    }
    return null;
  };

  // Auto-advance after recording stops with a newly added take
  useEffect(() => {
    const prevRec = prevRecordingRef.current;
    const curCount = activeCue?.takes.length ?? 0;
    const prevCount = prevTakeCountRef.current;
    prevRecordingRef.current = isRecording;
    prevTakeCountRef.current = curCount;

    if (autoAdvance && prevRec && !isRecording && curCount > prevCount && activeCue) {
      const nextId = findNextPendingCueId(activeCue.id);
      if (nextId) {
        const timer = window.setTimeout(() => onSelectCue(nextId), 450);
        return () => window.clearTimeout(timer);
      }
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecording, activeCue?.id, activeCue?.takes.length, autoAdvance]);

  // Sync embedded YouTube iframe in Booth when switching cues or starting recording
  useEffect(() => {
    if (videoUrl || !project.video.youtubeId || !activeCue) return;
    sendYouTubeCommand(ytRef.current, ytMuted ? 'mute' : 'unMute');
    sendYouTubeCommand(ytRef.current, 'seekTo', [activeCue.startSec, true]);
    if (isRecording) sendYouTubeCommand(ytRef.current, 'playVideo');
    else sendYouTubeCommand(ytRef.current, 'pauseVideo');
  }, [videoUrl, project.video.youtubeId, activeCue?.id, activeCue?.startSec, isRecording, ytMuted]);

  // Seek preview video gently when active cue changes
  React.useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeCue || !videoUrl) return;
    try {
      v.currentTime = Math.max(0, activeCue.startSec);
    } catch {
      /* ignore */
    }
  }, [activeCue?.id, activeCue?.startSec, videoUrl]);

  const jumpStep = (delta: number) => {
    if (filteredCues.length === 0) return;
    const nextIdx = Math.max(0, Math.min(filteredCues.length - 1, (activeIdx < 0 ? 0 : activeIdx) + delta));
    onSelectCue(filteredCues[nextIdx].id);
  };

  const jumpNextPending = () => {
    const nextId = findNextPendingCueId(activeCue?.id);
    if (nextId) onSelectCue(nextId);
  };

  const handlePlayOrig = () => {
    if (!activeCue) return;
    if (videoRef.current && videoUrl) {
      const v = videoRef.current;
      try {
        v.muted = false;
        v.currentTime = Math.max(0, activeCue.startSec);
        void v.play();
        const endMs = Math.max(600, activeCue.durationSec * 1000);
        window.setTimeout(() => {
          if (!v.paused) v.pause();
        }, endMs);
      } catch {
        /* fallback */
      }
      return;
    }
    onPlayOriginalWindow(activeCue.startSec, activeCue.startSec + activeCue.durationSec);
  };

  // Booth-specific quick shortcuts for fast actor & director workflow
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!activeCue || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (k === 'o') {
        e.preventDefault();
        handlePlayOrig();
      } else if (k === 'p') {
        e.preventDefault();
        onPreviewCue(activeCue.id);
      } else if (k === 'a') {
        e.preventDefault();
        onUpdateCue(activeCue.id, { reviewStatus: 'approved' });
      } else if (k === 'x') {
        e.preventDefault();
        onUpdateCue(activeCue.id, { reviewStatus: 'retake' });
      } else if (k === 'j') {
        e.preventDefault();
        jumpStep(1);
      } else if (k === 'k') {
        e.preventDefault();
        jumpStep(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[#080405] bg-studio-dots p-4 sm:p-6">
      <input
        ref={fileRef}
        type="file"
        accept="video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onImportVideo(f);
        }}
      />

      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4">
        {/* Top role selector bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.065] bg-[#120b0d]/95 px-4 py-3 shadow-lg">
          <div className="flex flex-wrap items-center gap-2.5">
            <img
              src="./haraka-logo.jpg"
              alt="Haraka Studio"
              className="h-9 w-9 rounded-full border border-[#f4f4f5]/30 object-cover shadow-[0_0_16px_rgba(0,0,0,0.55)]"
            />
            <div>
              <h2 className="font-display text-base font-bold text-[#f4f4f5]">Kabina Aktora</h2>
              <p className="text-[11px] text-[#b8979c]">
                Prosty tryb nagrywania — tylko Twoja kwestia, odsłuch i jeden duży przycisk Nagraj
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-xl border border-white/[0.075] bg-[#201418] px-3 py-1.5 font-semibold text-[#f4f4f5] focus:border-[#f43f5e] focus:outline-none"
            >
              <option value="all">Wszystkie role ({project.cues.length})</option>
              {project.characters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.avatarEmoji} {ch.name} ({project.cues.filter((c) => c.characterId === ch.id).length})
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="rounded-xl border border-white/[0.075] bg-[#201418] px-3 py-1.5 text-[#e4e4e7] focus:border-[#f43f5e] focus:outline-none"
            >
              <option value="all">Wszystkie statusy</option>
              <option value="todo">Do nagrania</option>
              <option value="retake">Do poprawki</option>
              <option value="review">Do sprawdzenia</option>
              <option value="approved">Zatwierdzone</option>
              <option value="comments">Z uwagami</option>
            </select>

            {onToggleAdrCountIn && (
              <button
                type="button"
                onClick={onToggleAdrCountIn}
                className={`rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition ${
                  adrCountInEnabled
                    ? 'border-[#f43f5e]/50 bg-[#e11d48]/20 text-[#ffe4e6]'
                    : 'border-white/[0.075] bg-[#201418] text-[#9ca3af] hover:text-white'
                }`}
                title="Odliczanie 3-2-1 przed startem mikrofonu"
              >
                3-2-1: {adrCountInEnabled ? 'WŁ.' : 'WYŁ.'}
              </button>
            )}

            <button
              type="button"
              onClick={toggleAutoAdvance}
              className={`rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition ${
                autoAdvance
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/[0.075] bg-[#201418] text-[#9ca3af] hover:text-white'
              }`}
              title="Automatycznie przeskakuj do kolejnej kwestii do nagrania lub poprawki po zapisie/zatwierdzeniu"
            >
              Auto-dalej: {autoAdvance ? 'WŁ.' : 'WYŁ.'}
            </button>

            {pendingQueueCount > 0 && (
              <button
                type="button"
                onClick={jumpNextPending}
                className="flex items-center gap-1 rounded-xl border border-[#f43f5e]/50 bg-[#e11d48]/22 px-3 py-1.5 text-[11px] font-bold text-[#ffe4e6] hover:bg-[#e11d48]/35"
                title="Skocz do następnej kwestii do nagrania lub poprawki"
              >
                Następna ({pendingQueueCount}) <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}

            <div className="rounded-xl border border-white/[0.065] bg-[#0e0608] px-3 py-1.5 font-mono-tabular text-[11px] text-[#a1a1aa]">
              <strong className="text-[#f4f4f5]">{doneCount}</strong>/{filteredCues.length} nagr.
              {timeEstimate.estimatedSessionMin > 0 ? ` · ~${timeEstimate.estimatedSessionMin} min` : ' · gotowe!'} ·{' '}
              <span className="text-emerald-300">{approvedCount} zatw.</span>
            </div>
          </div>
        </div>

        {!activeCue ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[#44212b] bg-[#120b0d]/80 p-12 text-center">
            <Mic className="mb-3 h-10 w-10 text-[#e11d48]" />
            <h3 className="font-display text-lg font-bold text-[#f4f4f5]">Brak kwestii do wyświetlenia</h3>
            <p className="mt-1 max-w-md text-xs text-[#b8979c]">
              Zmień filtr roli powyżej albo przejdź do zakładki <strong>Scenariusz</strong>, aby zaimportować napisy
              lub uruchomić Auto-Dub AI.
            </p>
          </div>
        ) : (
          <div className={`grid gap-4 ${focusMode ? 'grid-cols-1' : 'lg:grid-cols-[minmax(0,1fr)_320px]'}`}>
            {/* Main booth stage */}
            <div className="flex flex-col gap-4">
              {/* Video preview or atmospheric Haraka rose card */}
              <div className="relative overflow-hidden rounded-2xl border border-white/[0.065] bg-[#0c0507] shadow-2xl">
                {videoUrl ? (
                  <video
                    ref={videoRef}
                    src={videoUrl}
                    playsInline
                    className="max-h-60 w-full bg-black object-contain sm:max-h-72"
                  />
                ) : project.video.youtubeId ? (
                  <div className="relative aspect-video max-h-72 w-full bg-black">
                    <iframe
                      key={project.video.youtubeId}
                      ref={ytRef}
                      src={buildYouTubeEmbedUrl(project.video.youtubeId, {
                        muted: ytMuted,
                        startSec: activeCue?.startSec ?? 0,
                        origin: typeof window !== 'undefined' ? window.location.origin : undefined,
                      })}
                      title={project.video.youtubeTitle || 'YouTube preview'}
                      allow="autoplay; encrypted-media; picture-in-picture"
                      onLoad={() => {
                        sendYouTubeCommand(ytRef.current, ytMuted ? 'mute' : 'unMute');
                        if (activeCue) sendYouTubeCommand(ytRef.current, 'seekTo', [activeCue.startSec, true]);
                      }}
                      className="h-full w-full border-0"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = !ytMuted;
                        setYtMuted(next);
                        sendYouTubeCommand(ytRef.current, next ? 'mute' : 'unMute');
                      }}
                      className={`absolute top-2.5 right-2.5 rounded-full px-2.5 py-1 text-[10px] font-bold backdrop-blur ring-1 transition ${
                        ytMuted
                          ? 'bg-black/75 text-[#6ee7b7] ring-[#34d399]/45'
                          : 'bg-amber-400 text-[#080405] ring-amber-200'
                      }`}
                    >
                      {ytMuted ? 'YT wyciszony' : 'YT gra'}
                    </button>
                  </div>
                ) : (
                  <div className="flex h-44 flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#1f0c11] to-[#0c0507] px-4 text-center">
                    <img
                      src="./haraka-logo.jpg"
                      alt=""
                      className="h-16 w-16 rounded-full border border-[#f4f4f5]/25 object-cover opacity-85 shadow-[0_0_28px_rgba(0,0,0,0.55)]"
                    />
                    <div className="text-xs text-[#d9b4b8]">
                      {project.video.fileName ? (
                        <>
                          Reżyser używa pliku <strong className="text-[#f4f4f5]">{project.video.fileName}</strong>
                          {project.video.durationSec ? ` (${formatClock(project.video.durationSec)})` : ''} — wskaż go
                          lokalnie, aby widzieć obraz.
                        </>
                      ) : (
                        'Możesz nagrywać bez obrazu lub wczytać swój plik wideo dla synchronizacji ust.'
                      )}
                    </div>
                    <button
                      onClick={() => fileRef.current?.click()}
                      className="mt-1 flex items-center gap-1.5 rounded-lg border border-[#4c2430] bg-[#1e0d12] px-3 py-1.5 text-[11px] font-semibold text-[#f4f4f5] hover:border-[#f43f5e]"
                    >
                      <Film className="h-3.5 w-3.5 text-[#f43f5e]" /> Wskaż plik wideo z dysku
                    </button>
                  </div>
                )}

                {adrCountdown !== null && adrCountdown > 0 && (
                  <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
                    <div className="flex flex-col items-center gap-2">
                      <div className="font-display flex h-24 w-24 items-center justify-center rounded-full bg-[#e11d48] text-5xl font-extrabold text-[#ffffff] shadow-[0_0_50px_rgba(0,0,0,0.55)] ring-4 ring-[#f4f4f5]/50">
                        {adrCountdown}
                      </div>
                      <span className="rounded-full bg-black/75 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#ffe4e6]">
                        Wchodzisz…
                      </span>
                    </div>
                  </div>
                )}

                {recordingPeer && (
                  <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full border border-rose-400/60 bg-[#2b090f]/95 px-3 py-1 text-xs font-bold text-rose-100 shadow-lg">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
                    {recordingPeer.nickname} właśnie nagrywa tę kwestię…
                  </div>
                )}

                <div className="absolute right-3 bottom-3 rounded-lg bg-black/75 px-2.5 py-1 font-mono-tabular text-[11px] text-[#f4f4f5] backdrop-blur">
                  {formatClock(activeCue.startSec)} → {formatClock(activeCue.startSec + activeCue.durationSec)} (
                  {activeCue.durationSec.toFixed(1)}s)
                </div>
              </div>

              {/* Big Script Prompt Card */}
              <div
                className="rounded-2xl border border-white/[0.075] bg-[#120b0d] p-5 shadow-xl"
                style={{ borderTop: `4px solid ${activeChar?.color ?? '#e11d48'}` }}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-xl"
                      style={{ backgroundColor: `${activeChar?.color ?? '#e11d48'}26` }}
                    >
                      {activeChar?.avatarEmoji ?? '🎙️'}
                    </span>
                    <div>
                      <div className="font-display text-sm font-bold text-[#f4f4f5]">
                        {activeChar?.name ?? 'Postać'}
                      </div>
                      <div className="text-[11px] text-[#b8979c]">
                        Kwestia #{activeIdx >= 0 ? activeIdx + 1 : 1} z {filteredCues.length} · emocja:{' '}
                        <span className="font-semibold text-[#e4e4e7]">
                          {EMOTION_LABELS_PL[activeCue.emotion] || 'NEUTRALNA'}
                        </span>
                      </div>
                    </div>
                    {activeChar && (
                      <button
                        type="button"
                        onClick={() => downloadRolePack(project, activeChar)}
                        className="ml-1 inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[10px] font-semibold text-[#d4d4d8] transition hover:border-[#34d399]/45 hover:text-white"
                        title={`Pobierz paczkę roli (.txt) dla ${activeChar.name}`}
                      >
                        <Download className="h-3 w-3 text-[#34d399]" /> Role Pack
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const text = `[${formatClock(activeCue.startSec)}] ${activeChar?.name ?? 'Postać'}: „${activeCue.text}”`;
                        try {
                          await navigator.clipboard.writeText(text);
                          setCopiedLine(true);
                          window.setTimeout(() => setCopiedLine(false), 1600);
                        } catch {
                          /* ignore */
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[10px] font-semibold text-[#d4d4d8] transition hover:border-[#f43f5e]/50 hover:text-white"
                      title="Skopiuj tę kwestię do schowka (np. dla reżysera na Discordzie)"
                    >
                      {copiedLine ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3 text-[#a7b2ff]" />}
                      {copiedLine ? 'Skopiowano' : 'Kopiuj'}
                    </button>
                    <div className="flex items-center overflow-hidden rounded-lg border border-white/[0.1] bg-white/[0.03] text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() => setPromptSizePx((v) => Math.max(16, v - 3))}
                        className="px-2 py-1 text-[#d4d4d8] hover:bg-white/[0.08] hover:text-white"
                        title="Zmniejsz czcionkę"
                      >
                        A−
                      </button>
                      <button
                        type="button"
                        onClick={() => setPromptSizePx((v) => Math.min(44, v + 3))}
                        className="border-l border-white/[0.08] px-2 py-1 text-[#d4d4d8] hover:bg-white/[0.08] hover:text-white"
                        title="Powiększ czcionkę"
                      >
                        A+
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFocusMode((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                        focusMode
                          ? 'border-[#f43f5e]/55 bg-[#e11d48]/20 text-white'
                          : 'border-white/[0.1] bg-white/[0.04] text-[#d4d4d8] hover:text-white'
                      }`}
                      title="Tryb Fokus (ukryj/pokaż kolejkę kwestii obok)"
                    >
                      {focusMode ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                      {focusMode ? 'Pokaż kolejkę' : 'Fokus'}
                    </button>
                  </div>

                  {/* Review Status Pills */}
                  <div className="flex flex-wrap gap-1">
                    {(['todo', 'review', 'retake', 'approved'] as CueReviewStatus[]).map((st) => (
                      <button
                        key={st}
                        onClick={() => {
                          onUpdateCue(activeCue.id, { reviewStatus: st });
                          if (autoAdvance && st === 'approved') {
                            const nextId = findNextPendingCueId(activeCue.id);
                            if (nextId) window.setTimeout(() => onSelectCue(nextId), 260);
                          }
                        }}
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition ${
                          activeStatus === st
                            ? STATUS_META[st].cls + ' ring-1 ring-white/40'
                            : 'border-[#2e171d] bg-transparent text-[#8c6b70] hover:text-[#e4e4e7]'
                        }`}
                      >
                        {STATUS_META[st].label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Previous Line Context for Actor */}
                {prevContextCue && (
                  <div className="mb-3 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-1.5 text-[11px] text-[#9ca3af]">
                    <span className="font-semibold text-[#d9c0c4]">
                      Tuż przed Tobą ({charMap.get(prevContextCue.characterId)?.name ?? 'Inna postać'}):
                    </span>{' '}
                    <span className="italic">„{prevContextCue.text}”</span>
                  </div>
                )}

                {/* Main Polish Line */}
                <p
                  className="leading-snug font-semibold text-[#ffffff] transition-all"
                  style={{ fontSize: `${promptSizePx}px` }}
                >
                  „{activeCue.text}”
                </p>

                {activeCue.textAlt && (
                  <p className="mt-2 text-xs italic text-[#b8979c]">Oryginał: {activeCue.textAlt}</p>
                )}

                {(activeCue.voiceNote || activeCue.collabNote) && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {activeCue.voiceNote && (
                      <div className="rounded-xl border border-white/[0.07] bg-[#1c1215] px-3 py-2 text-xs text-[#e8c6c9]">
                        <span className="font-bold text-[#f43f5e]">Wskazówka aktorska: </span>
                        {activeCue.voiceNote}
                      </div>
                    )}
                    {activeCue.collabNote && (
                      <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                        <span className="font-bold text-amber-300">Uwaga reżysera: </span>
                        {activeCue.collabNote}
                      </div>
                    )}
                  </div>
                )}

                {/* Live VU meter while recording */}
                {isRecording && (
                  <div className="mt-4 space-y-1">
                    <div className="flex justify-between text-[11px] font-bold text-[#ff7b85]">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-[#ff4757]" /> NAGRYWANIE…
                      </span>
                      <span className="font-mono-tabular">{recSec.toFixed(1)} s</span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-[#241016]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#e11d48] via-[#f43f5e] to-[#f4f4f5] transition-all"
                        style={{ width: `${Math.min(100, Math.round(micLevel * 185))}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Big Tactile Icon-First Actions */}
                <div className="mt-5 flex items-center justify-center gap-4">
                  <button
                    onClick={handlePlayOrig}
                    title="Odsłuchaj oryginał (O)"
                    aria-label="Odsłuchaj oryginał"
                    className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.1] bg-[#1c1215] text-[#c4cbe0] transition hover:border-[#b6434c]/60 hover:bg-white/[0.08] hover:text-white active:scale-95"
                  >
                    <Volume2 className="h-5 w-5" />
                  </button>

                  <button
                    onClick={() => onToggleRecord(activeCue.id)}
                    title={isRecording ? 'Zatrzymaj nagrywanie (R)' : 'Nagraj kwestię (R)'}
                    aria-label={isRecording ? 'Zatrzymaj nagrywanie' : 'Nagraj kwestię'}
                    className={`flex h-16 items-center justify-center rounded-full text-base font-bold transition active:scale-95 ${
                      isRecording
                        ? 'gap-2.5 bg-[#f43f5e] px-6 text-white shadow-[0_0_32px_rgba(244,63,94,0.6)]'
                        : 'w-16 bg-gradient-to-br from-[#f43f5e] to-[#be123c] text-white shadow-[0_14px_34px_-10px_rgba(244,63,94,0.85)] hover:scale-105'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="h-5 w-5 fill-current" />
                        <span className="font-mono-tabular">{recSec.toFixed(1)}s</span>
                      </>
                    ) : (
                      <Mic className="h-7 w-7" />
                    )}
                  </button>

                  <button
                    onClick={() => onPreviewCue(activeCue.id)}
                    disabled={activeCue.takes.length === 0}
                    title="Odsłuchaj swój dubel"
                    aria-label="Odsłuchaj dubel"
                    className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.1] bg-[#1c1215] text-[#dc717a] transition hover:border-[#b6434c] hover:bg-[#b6434c]/15 hover:text-white active:scale-95 disabled:opacity-35"
                  >
                    <Play className="ml-0.5 h-5 w-5 fill-current" />
                  </button>
                </div>

                {/* Lip-sync timing helper + Auto-Fit */}
                {activeCue.takes.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#321920] bg-[#0e0608] px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 text-[#a1a1aa]" />
                      <span className="font-mono-tabular text-[#e4e4e7]">
                        Dubel: <strong>{effDur.toFixed(2)}s</strong> / okno: <strong>{activeCue.durationSec.toFixed(2)}s</strong>
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          Math.abs(diffSec) <= 0.28
                            ? 'bg-emerald-500/20 text-emerald-200'
                            : diffSec > 0
                            ? 'bg-rose-500/20 text-rose-200'
                            : 'bg-amber-500/20 text-amber-200'
                        }`}
                      >
                        {Math.abs(diffSec) <= 0.28
                          ? 'Idealnie pod usta'
                          : diffSec > 0
                          ? `+${diffSec.toFixed(2)}s za długie`
                          : `${diffSec.toFixed(2)}s za krótkie`}
                      </span>
                    </div>
                    {fit && Math.abs(fit.speed - activeCue.voiceEffects.speed) >= 0.03 && (
                      <button
                        onClick={() => onAutoFitSpeed(activeCue.id)}
                        className="flex items-center gap-1 rounded-lg bg-[#f4f4f5] px-2.5 py-1 text-[11px] font-bold text-[#080405] hover:brightness-95"
                        title="Dopasuj tempo dubla do długości oryginalnej kwestii bez zmiany wysokości głosu"
                      >
                        <Gauge className="h-3 w-3" /> Auto-Fit ({fit.speed.toFixed(2)}×)
                      </button>
                    )}
                  </div>
                )}

                {/* Navigation bar */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#2b141a] pt-3">
                  <button
                    onClick={() => jumpStep(-1)}
                    disabled={activeIdx <= 0}
                    className="flex items-center gap-1 rounded-xl border border-white/[0.07] bg-[#190b0f] px-3 py-1.5 text-xs font-semibold text-[#e4e4e7] hover:border-[#f43f5e] disabled:opacity-35"
                  >
                    <ChevronLeft className="h-4 w-4" /> Poprzednia
                  </button>

                  <button
                    onClick={() => {
                      onUpdateCue(activeCue.id, { reviewStatus: 'review' });
                      jumpStep(1);
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/14 px-3.5 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/24"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Gotowe → Następna
                  </button>

                  <button
                    onClick={() => jumpStep(1)}
                    disabled={activeIdx < 0 || activeIdx >= filteredCues.length - 1}
                    className="flex items-center gap-1 rounded-xl border border-white/[0.07] bg-[#190b0f] px-3 py-1.5 text-xs font-semibold text-[#e4e4e7] hover:border-[#f43f5e] disabled:opacity-35"
                  >
                    Następna <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Right sidebar: Takes & Line Queue */}
            {!focusMode && <aside className="flex flex-col gap-3">
              {/* Takes for active cue */}
              <div className="rounded-2xl border border-white/[0.065] bg-[#120b0d] p-3.5">
                <div className="mb-2 flex items-center justify-between text-xs font-bold text-[#f4f4f5]">
                  <span>Duble tej kwestii ({activeCue.takes.length})</span>
                  {activeCue.voiceEffects.speed !== 1 && (
                    <button
                      onClick={() =>
                        onUpdateCue(activeCue.id, {
                          voiceEffects: { ...activeCue.voiceEffects, speed: 1 },
                        })
                      }
                      className="flex items-center gap-1 text-[10px] font-normal text-[#a1a1aa] hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset {activeCue.voiceEffects.speed.toFixed(2)}×
                    </button>
                  )}
                </div>
                {activeCue.takes.length === 0 ? (
                  <p className="py-3 text-center text-[11px] text-[#8f6f74]">
                    Jeszcze brak nagrania. Kliknij „Nagraj (R)”.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeCue.takes.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-white/[0.03] p-1 text-[10px]">
                        <button
                          type="button"
                          onClick={handlePlayOrig}
                          className="rounded-lg px-2 py-1 font-semibold text-[#a1a1aa] hover:bg-white/[0.07] hover:text-white"
                          title="Odsłuchaj oryginał (O)"
                        >
                          Oryg.
                        </button>
                        {activeCue.takes.map((t, i) => {
                          const isAct = t.id === activeCue.activeTakeId;
                          return (
                            <button
                              key={`ab-${t.id}`}
                              type="button"
                              onClick={() => {
                                onSelectTake(activeCue.id, t.id);
                                window.setTimeout(() => onPreviewCue(activeCue.id), 40);
                              }}
                              className={`rounded-lg px-2 py-1 font-bold transition ${
                                isAct
                                  ? 'bg-[#f4f4f5] text-[#080405]'
                                  : 'text-[#d9b4b8] hover:bg-white/[0.08] hover:text-white'
                              }`}
                              title={`Porównaj A/B: ${t.label}`}
                            >
                              T{i + 1}
                              {t.starred ? '★' : ''}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {activeCue.takes.map((t) => {
                      const active = t.id === activeCue.activeTakeId;
                      return (
                        <div
                          key={t.id}
                          onClick={() => onSelectTake(activeCue.id, t.id)}
                          className={`flex cursor-pointer items-center justify-between gap-1 rounded-xl border px-2.5 py-2 text-xs transition ${
                            active
                              ? 'border-[#f43f5e] bg-[#2a1218] text-white'
                              : 'border-white/[0.07] bg-[#0e0608] text-[#cfb1b5] hover:border-white/[0.16]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold">{t.label}</div>
                            <div className="font-mono-tabular text-[10px] text-[#a6858a]">
                              {t.durationSec.toFixed(2)}s{typeof t.peakDb === 'number' ? ` · ${t.peakDb.toFixed(0)} dB` : ''}
                            </div>
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateCue(activeCue.id, {
                                takes: activeCue.takes.map((x) =>
                                  x.id === t.id ? { ...x, starred: !x.starred } : x
                                ),
                              });
                            }}
                            className={`rounded-lg p-1 transition ${
                              t.starred ? 'text-amber-300' : 'text-[#71717a] hover:text-amber-200'
                            }`}
                            title={t.starred ? 'Usuń gwiazdkę' : 'Oznacz jako najlepszy dubel'}
                          >
                            <Star className={`h-3.5 w-3.5 ${t.starred ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteTake(activeCue.id, t.id);
                            }}
                            className="rounded-lg p-1 text-[#8f6f74] hover:bg-rose-500/20 hover:text-rose-300"
                            title="Usuń dubel"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <CueCommentsSection
                cue={activeCue}
                authorName={commentAuthor}
                onUpdateCue={onUpdateCue}
                compact
              />

              {/* Compact Cue Queue */}
              <div className="max-h-80 overflow-y-auto rounded-2xl border border-white/[0.06] bg-[#121216] p-2.5 lg:max-h-[380px]">
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#b8979c]">
                    Kolejka kwestii ({filteredCues.length})
                  </span>
                </div>
                <div className="relative mb-2">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[#8d6f74]" />
                  <input
                    value={queueQuery}
                    onChange={(e) => setQueueQuery(e.target.value)}
                    placeholder="Szukaj kwestii w kolejce…"
                    className="w-full rounded-lg border border-white/[0.08] bg-[#0f080a] py-1 pr-2.5 pl-7 text-[11px] text-white placeholder:text-[#74575c] focus:border-[#f43f5e] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  {filteredCues.map((c, idx) => {
                    const ch = charMap.get(c.characterId);
                    const sel = c.id === activeCue.id;
                    const st: CueReviewStatus = c.reviewStatus ?? (c.takes.length > 0 ? 'review' : 'todo');
                    const recBy = peers.find((p) => p.recordingCueId === c.id);
                    return (
                      <button
                        key={c.id}
                        onClick={() => onSelectCue(c.id)}
                        className={`flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-left text-[11px] transition ${
                          sel
                            ? 'border-[#f43f5e] bg-[#2a1218] text-white'
                            : 'border-transparent bg-transparent text-[#ccb0b4] hover:bg-[#1c0d12]'
                        }`}
                      >
                        <span
                          className="mt-1 h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              st === 'approved'
                                ? '#34d399'
                                : st === 'retake'
                                ? '#ff4757'
                                : st === 'review'
                                ? '#f59e0b'
                                : ch?.color ?? '#7f5760',
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate font-bold">
                              #{idx + 1} {ch?.name ?? 'Postać'}
                            </span>
                            <span className="font-mono-tabular text-[10px] text-[#9e7d82]">
                              {formatClock(c.startSec)}
                            </span>
                          </div>
                          <div className="truncate text-[10px] opacity-80">{c.text}</div>
                          {recBy && (
                            <div className="mt-0.5 text-[10px] font-bold text-rose-300">
                              ● {recBy.nickname} nagrywa
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>}
          </div>
        )}
      </div>

      {/* Mobile one-thumb recording dock */}
      {activeCue && (
        <div className="surface-chrome sticky right-0 bottom-0 left-0 z-20 flex shrink-0 items-center gap-2 border-t px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] lg:hidden">
          <button
            onClick={() => jumpStep(-1)}
            disabled={activeIdx <= 0}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-[#e4e4e7] ring-1 ring-white/[0.08] disabled:opacity-30"
            aria-label="Poprzednia kwestia"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => onToggleRecord(activeCue.id)}
            className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-xl text-xs font-bold transition ${
              isRecording
                ? 'bg-[#ff4757] text-white shadow-[0_0_24px_rgba(255,71,87,0.5)]'
                : 'bg-[#e11d48] text-[#ffffff] shadow-[0_0_20px_rgba(0,0,0,0.55)]'
            }`}
          >
            {isRecording ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-4 w-4" />}
            {isRecording ? `Stop (${recSec.toFixed(1)}s)` : 'Nagraj kwestię'}
          </button>
          <button
            onClick={() => jumpStep(1)}
            disabled={activeIdx < 0 || activeIdx >= filteredCues.length - 1}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-[#e4e4e7] ring-1 ring-white/[0.08] disabled:opacity-30"
            aria-label="Następna kwestia"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
