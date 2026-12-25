import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Crosshair,
  Download,
  Film,
  Maximize2,
  Mic,
  Minimize2,
  Play,
  Search,
  Square,
  Star,
  Trash2,
  Users,
  Volume2,
} from 'lucide-react';
import type {
  CollabPeer,
  CueReviewStatus,
  DubCue,
  DubbingProject,
} from '../types/dubbing';
import { nudgeCueEnd, setCueEndAt, setCueStartAt, slideCue } from '../lib/cueTiming';
import { wakeFilm } from '../lib/film';
import { canStartLocked, waitForSeek, type ArmedPreview } from '../lib/syncPreview';
import { formatClock, getCueEffectiveDuration } from '../lib/timecode';
import { downloadRolePack, EMOTION_LABELS_PL } from '../lib/rolePack';
import { boothLineClock, calcRemainingBoothTime } from '../lib/studioGuide';
import { BoothSlotClock } from './BoothSlotClock';
import { countCharacterTakes } from '../lib/takes';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { BoothMobile } from './BoothMobile';
import { CharacterAvatar, CharacterThumb } from './CharacterAvatar';
import { CueCommentsSection } from './CueCommentsSection';
import { StudioSelect } from './StudioSelect';
import { buildYouTubeEmbedUrl, sendYouTubeCommand } from '../lib/youtube';

interface BoothViewProps {
  project: DubbingProject;
  videoUrl: string | null;
  onVideoError: () => void;
  selectedCueId: string | null;
  isRecording: boolean;
  /** The picture runs without sound: the count-in and the recording. */
  isRolling: boolean;
  playheadSec: number;
  recSec: number;
  micLevel: number;
  peers: CollabPeer[];
  commentAuthor?: string;
  adrCountInEnabled?: boolean;
  onToggleAdrCountIn?: () => void;
  adrCountdown?: number | null;
  onSelectCue: (cueId: string) => void;
  onToggleRecord: (cueId: string) => void;
  onPrepareCuePreview: (cueId: string) => Promise<ArmedPreview | null>;
  onStopPreview: () => void;
  onPrepareOriginalWindow: (startSec: number, endSec: number) => Promise<ArmedPreview | null>;
  onUpdateCue: (cueId: string, patch: Partial<DubCue>) => void;
  onSelectTake: (cueId: string, takeId: string) => void;
  onDeleteTake: (cueId: string, takeId: string) => void;
  onClearCharacterTakes: (characterId: string) => void;
  onImportVideo: (file: File) => void;
  onExit: () => void;
  onPlayhead?: (sec: number) => void;
}

const STATUS_META: Record<CueReviewStatus, { label: string; cls: string }> = {
  todo: { label: 'Do nagrania', cls: 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]' },
  review: { label: 'Do sprawdzenia', cls: 'border-amber-500/45 bg-amber-500/15 text-amber-200' },
  retake: { label: 'Do poprawki', cls: 'border-rose-500/55 bg-rose-500/18 text-rose-200' },
  approved: { label: 'Zatwierdzone', cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200' },
};

export const BoothView: React.FC<BoothViewProps> = ({
  project,
  videoUrl,
  onVideoError,
  selectedCueId,
  isRecording,
  isRolling,
  playheadSec,
  recSec,
  micLevel,
  peers,
  commentAuthor = 'Aktor',
  adrCountInEnabled = true,
  onToggleAdrCountIn,
  adrCountdown = null,
  onSelectCue,
  onToggleRecord,
  onPrepareCuePreview,
  onStopPreview,
  onPrepareOriginalWindow,
  onUpdateCue,
  onSelectTake,
  onDeleteTake,
  onClearCharacterTakes,
  onImportVideo,
  onExit,
  onPlayhead,
}) => {
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'todo' | 'retake' | 'review' | 'approved' | 'comments'>('all');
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
  const isPhone = useMediaQuery('(max-width: 767px)');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const origTimerRef = useRef<number | undefined>(undefined);
  /** Grows with every new use of the picture, so an older one knows it is over. */
  const pictureUseRef = useRef(0);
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
        // The open cue stays in the list right after recording, until the actor moves on.
        if (statusFilter === 'pending') return st === 'todo' || st === 'retake' || c.id === selectedCueId;
        return st === statusFilter;
      })
      .filter((c) => {
        if (!q) return true;
        const chName = charMap.get(c.characterId)?.name ?? '';
        return `${c.text} ${c.textAlt ?? ''} ${c.voiceNote ?? ''} ${chName}`.toLocaleLowerCase('pl-PL').includes(q);
      });
  }, [project.cues, roleFilter, statusFilter, queueQuery, charMap, selectedCueId]);

  const timeEstimate = useMemo(() => calcRemainingBoothTime(filteredCues), [filteredCues]);

  const activeCue =
    filteredCues.find((c) => c.id === selectedCueId) ??
    filteredCues[0] ??
    project.cues.find((c) => c.id === selectedCueId) ??
    project.cues[0] ??
    null;

  const roleTakeStats = useMemo(
    () => (activeCue ? countCharacterTakes(project.cues, activeCue.characterId) : { cues: 0, takes: 0 }),
    [project.cues, activeCue]
  );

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

  const effDur = activeCue ? getCueEffectiveDuration(activeCue) : 0;
  const diffSec = activeCue ? effDur - activeCue.durationSec : 0;
  const lineClock = activeCue ? boothLineClock(isRecording ? recSec : 0, activeCue.durationSec) : null;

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

  const playheadRef = useRef(playheadSec);
  playheadRef.current = playheadSec;
  const cueStartRef = useRef(0);
  cueStartRef.current = Math.max(0, activeCue?.startSec ?? 0);

  // Sync embedded YouTube iframe in Booth when switching cues or starting recording
  useEffect(() => {
    if (videoUrl || !project.video.youtubeId || !activeCue) return;
    sendYouTubeCommand(ytRef.current, ytMuted ? 'mute' : 'unMute');
    sendYouTubeCommand(ytRef.current, 'seekTo', [activeCue.startSec, true]);
    sendYouTubeCommand(ytRef.current, 'pauseVideo');
  }, [videoUrl, project.video.youtubeId, activeCue?.id, activeCue?.startSec, ytMuted]);

  // Seek preview video gently when active cue changes
  React.useEffect(() => {
    const v = videoRef.current;
    pictureUseRef.current += 1;
    window.clearTimeout(origTimerRef.current);
    if (!v || !activeCue || !videoUrl) return;
    const start = activeCue.startSec;
    const end = start + activeCue.durationSec;
    const head = playheadRef.current;
    const at = head >= start - 0.2 && head <= end + 0.6 ? head : start;
    try {
      v.pause();
      v.currentTime = Math.max(0, at);
    } catch {
      /* ignore */
    }
  }, [activeCue?.id, activeCue?.startSec, videoUrl]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !onPlayhead) return;
    const report = () => {
      if (isRecording || isRolling || v.paused) return;
      onPlayhead(v.currentTime);
    };
    v.addEventListener('timeupdate', report);
    return () => v.removeEventListener('timeupdate', report);
  }, [videoUrl, isRecording, isRolling, onPlayhead]);
  useEffect(() => {
    if (!isRolling) return;
    pictureUseRef.current += 1;
    window.clearTimeout(origTimerRef.current);
    const v = videoRef.current;
    const yt = ytRef.current;
    if (v) {
      v.muted = true;
      v.currentTime = playheadRef.current;
      void v.play().catch(() => {});
    } else if (yt) {
      sendYouTubeCommand(yt, 'mute');
      sendYouTubeCommand(yt, 'seekTo', [playheadRef.current, true]);
      sendYouTubeCommand(yt, 'playVideo');
    }
    return () => {
      if (v) {
        v.pause();
        v.currentTime = cueStartRef.current;
      } else if (yt) {
        sendYouTubeCommand(yt, 'pauseVideo');
        sendYouTubeCommand(yt, 'seekTo', [cueStartRef.current, true]);
      }
    };
  }, [isRolling]);

  const jumpStep = (delta: number) => {
    if (filteredCues.length === 0) return;
    const nextIdx = Math.max(0, Math.min(filteredCues.length - 1, (activeIdx < 0 ? 0 : activeIdx) + delta));
    onSelectCue(filteredCues[nextIdx].id);
  };

  const jumpNextPending = () => {
    const nextId = findNextPendingCueId(activeCue?.id);
    if (nextId) onSelectCue(nextId);
  };

  const frameSec = () => {
    const v = videoRef.current;
    if (v && Number.isFinite(v.currentTime)) return v.currentTime;
    return playheadSec;
  };

  const applyLineTiming = (next: { startSec: number; durationSec: number }) => {
    if (!activeCue) return;
    onUpdateCue(activeCue.id, next);
    onPlayhead?.(next.startSec);
    const v = videoRef.current;
    if (v) {
      try {
        v.pause();
        v.currentTime = Math.max(0, next.startSec);
      } catch {
        /* ignore */
      }
    }
  };

  const stopPicture = () => {
    window.clearTimeout(origTimerRef.current);
    origTimerRef.current = undefined;
    const v = videoRef.current;
    if (v) {
      try {
        v.pause();
      } catch {
        /* ignore */
      }
    } else if (ytRef.current) {
      sendYouTubeCommand(ytRef.current, 'pauseVideo');
    }
  };

  const beginLockedPreview = async (armFn: () => Promise<ArmedPreview | null>) => {
    if (!activeCue || isRecording || isRolling || adrCountdown) return;
    const use = (pictureUseRef.current += 1);
    const at = Math.max(0, activeCue.startSec);
    const v = videoUrl ? videoRef.current : null;
    const yt = ytRef.current;
    stopPicture();
    wakeFilm();
    if (v) {
      v.muted = true;
      try {
        v.pause();
      } catch {
        /* ignore */
      }
    }
    const pictureP: Promise<boolean | 'none'> = v
      ? waitForSeek(v, at)
      : Promise.resolve(yt ? true : 'none');
    const [sound, picture] = await Promise.all([armFn(), pictureP]);
    // A newer click owns the booth now — do not kill its sound.
    if (use !== pictureUseRef.current) return;
    if (!canStartLocked(Boolean(sound), picture)) {
      onStopPreview();
      stopPicture();
      return;
    }
    const started = sound!.start();
    if (!started) {
      stopPicture();
      return;
    }
    if (v) {
      void v.play().catch(() => {
        if (use !== pictureUseRef.current) return;
        onStopPreview();
        stopPicture();
      });
    } else if (yt) {
      sendYouTubeCommand(yt, 'mute');
      sendYouTubeCommand(yt, 'seekTo', [at, true]);
      sendYouTubeCommand(yt, 'playVideo');
    }
    origTimerRef.current = window.setTimeout(() => {
      if (use !== pictureUseRef.current) return;
      stopPicture();
      onStopPreview();
    }, sound!.duration * 1000);
  };

  const handlePlayOrig = () => {
    if (!activeCue) return;
    const cue = activeCue;
    void beginLockedPreview(() => onPrepareOriginalWindow(cue.startSec, cue.startSec + cue.durationSec));
  };

  /** The actor's own take together with the picture. The film is silent, so only the new voice is heard. */
  const handlePlayTake = async () => {
    if (!activeCue) return;
    const id = activeCue.id;
    await beginLockedPreview(() => onPrepareCuePreview(id));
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
        void handlePlayTake();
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

  const picture = videoUrl ? (
                  <video
                    ref={videoRef}
                    src={videoUrl}
                    playsInline
                    preload="auto"
                    data-picture
                    onError={onVideoError}
                    onClick={() => {
                      const v = videoRef.current;
                      if (!v || isRecording || isRolling) return;
                      if (v.paused) void v.play().catch(() => {});
                      else v.pause();
                    }}
                    className="h-full w-full max-h-full cursor-pointer bg-black object-contain"
                  />
                ) : project.video.youtubeId ? (
                  <div className="relative h-full min-h-0 w-full bg-black">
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
                      className="absolute inset-0 h-full w-full border-0"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = !ytMuted;
                        setYtMuted(next);
                        sendYouTubeCommand(ytRef.current, next ? 'mute' : 'unMute');
                      }}
                      className={`absolute top-2.5 right-2.5 rounded-full px-2.5 py-1 text-[12px] font-bold backdrop-blur ring-1 transition ${
                        ytMuted
                          ? 'bg-black/75 text-white ring-emerald-400/45'
                          : 'bg-amber-500 text-[#080405] ring-amber-200'
                      }`}
                    >
                      {ytMuted ? 'YT wyciszony' : 'YT gra'}
                    </button>
                  </div>
  ) : null;

  if (isPhone) {
    return (
      <BoothMobile
        project={project}
        cues={filteredCues}
        cue={activeCue}
        cueIndex={activeIdx}
        character={activeChar}
        previousCue={prevContextCue}
        previousName={(prevContextCue && charMap.get(prevContextCue.characterId)?.name) || 'Wcześniej'}
        picture={picture}
        roleFilter={roleFilter}
        onRoleFilter={setRoleFilter}
        onlyPending={statusFilter === 'pending'}
        onOnlyPending={(on) => setStatusFilter(on ? 'pending' : 'all')}
        countIn={adrCountInEnabled}
        onToggleCountIn={onToggleAdrCountIn}
        autoAdvance={autoAdvance}
        onToggleAutoAdvance={toggleAutoAdvance}
        countdown={adrCountdown}
        isRecording={isRecording}
        recSec={recSec}
        micLevel={micLevel}
        busyWith={recordingPeer?.nickname}
        onStep={jumpStep}
        onToggleRecord={() => activeCue && onToggleRecord(activeCue.id)}
        onPlayOriginal={handlePlayOrig}
        onPlayTake={() => void handlePlayTake()}
        onClearCharacterTakes={
          activeChar && roleTakeStats.takes > 0
            ? () => {
                const ok = window.confirm(
                  `Usunąć ${roleTakeStats.takes} ${roleTakeStats.takes === 1 ? 'dubel' : 'dubli'} roli ${activeChar.name}? Tekst zostaje, nagrania znikają.`
                );
                if (ok) onClearCharacterTakes(activeChar.id);
              }
            : undefined
        }
        roleTakeCount={roleTakeStats.takes}
        onExit={onExit}
      />
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto bg-[var(--bg-root)] p-3 lg:overflow-hidden lg:p-4">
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

      <div className="flex min-h-0 w-full flex-1 flex-col gap-3 overflow-hidden">
        {/* Top role selector bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-overlay/[0.065] bg-[var(--bg-panel)]/95 px-3 py-2 shadow-lg">
          <div className="flex flex-wrap items-center gap-2.5">
            <img
              src="./haraka-logo.jpg"
              alt="Haraka Studio"
              className="h-9 w-9 rounded-full border border-overlay/30 object-cover shadow-[0_0_16px_rgba(0,0,0,0.55)]"
            />
            <div>
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">Kabina Aktora</h2>
              <p className="hidden text-[12px] text-[var(--text-secondary)] xl:block">
                Twoja kwestia, odsłuch i Nagraj — bez przewijania
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StudioSelect
              aria-label="Rola"
              value={roleFilter}
              onChange={setRoleFilter}
              options={[
                {
                  value: 'all',
                  label: 'Wszystkie role',
                  hint: String(project.cues.length),
                  icon: <Users className="h-4 w-4 text-[var(--accent-text)]" />,
                },
                ...project.characters.map((ch) => ({
                  value: ch.id,
                  label: ch.name,
                  hint: String(project.cues.filter((c) => c.characterId === ch.id).length),
                  icon: <CharacterThumb name={ch.name} color={ch.color} avatarUrl={ch.avatarUrl} />,
                })),
              ]}
            />

            <StudioSelect
              aria-label="Status kwestii"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as typeof statusFilter)}
              options={[
                { value: 'all', label: 'Wszystkie statusy' },
                { value: 'pending', label: 'Do nagrania i poprawki' },
                { value: 'todo', label: 'Do nagrania' },
                { value: 'retake', label: 'Do poprawki' },
                { value: 'review', label: 'Do sprawdzenia' },
                { value: 'approved', label: 'Zatwierdzone' },
                { value: 'comments', label: 'Z uwagami' },
              ]}
            />

            {onToggleAdrCountIn && (
              <button
                type="button"
                onClick={onToggleAdrCountIn}
                className={`rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition ${
                  adrCountInEnabled
                    ? 'border-[var(--accent)]/50 bg-[var(--accent)]/20 text-[var(--accent-ink)]'
                    : 'border-overlay/[0.075] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Odliczanie 3-2-1 przed startem mikrofonu"
              >
                3-2-1: {adrCountInEnabled ? 'WŁ.' : 'WYŁ.'}
              </button>
            )}

            <button
              type="button"
              onClick={toggleAutoAdvance}
              className={`rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition ${
                autoAdvance
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-overlay/[0.075] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Automatycznie przeskakuj do kolejnej kwestii do nagrania lub poprawki po zapisie/zatwierdzeniu"
            >
              Auto-dalej: {autoAdvance ? 'WŁ.' : 'WYŁ.'}
            </button>

            {pendingQueueCount > 0 && (
              <button
                type="button"
                onClick={jumpNextPending}
                className="flex items-center gap-1 rounded-xl border border-[var(--accent)]/50 bg-[var(--accent)]/22 px-3 py-1.5 text-[12px] font-bold text-[var(--accent-ink)] hover:bg-[var(--accent)]/35"
                title="Skocz do następnej kwestii do nagrania lub poprawki"
              >
                Następna ({pendingQueueCount}) <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}

            <div className="rounded-xl border border-overlay/[0.065] bg-[var(--bg-panel)] px-3 py-1.5 font-mono-tabular text-[12px] text-[var(--text-secondary)]">
              <strong className="text-[var(--text-primary)]">{doneCount}</strong>/{filteredCues.length} nagr.
              {timeEstimate.estimatedSessionMin > 0 ? ` · ~${timeEstimate.estimatedSessionMin} min` : ' · gotowe!'} ·{' '}
              <span className="text-emerald-300">{approvedCount} zatw.</span>
            </div>
          </div>
        </div>

        {!activeCue ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)]/80 p-12 text-center">
            <Mic className="mb-3 h-10 w-10 text-[var(--accent-text)]" />
            <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">Brak kwestii do wyświetlenia</h3>
            <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
              Zmień filtr roli powyżej albo przejdź do zakładki <strong>Scenariusz</strong>, aby zaimportować napisy
              lub uruchomić Auto-Dub AI.
            </p>
          </div>
        ) : (
          <div className={`grid min-h-0 flex-1 gap-3 overflow-hidden ${focusMode ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(240px,20rem)]'}`}>
            {/* Main booth stage */}
            <div className="flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden">
              {/* Video preview or atmospheric Haraka rose card */}
              <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl border border-overlay/[0.065] bg-[var(--bg-root)] shadow-2xl">
                {picture ?? (
                  <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 bg-gradient-to-b from-[var(--bg-elevated)] to-[var(--bg-root)] px-4 text-center">
                    <img
                      src="./haraka-logo.jpg"
                      alt=""
                      className="h-16 w-16 rounded-full border border-overlay/25 object-cover opacity-85 shadow-[0_0_28px_rgba(0,0,0,0.55)]"
                    />
                    <div className="text-xs text-[var(--text-secondary)]">
                      {project.video.fileName ? (
                        <>
                          Reżyser używa pliku <strong className="text-[var(--text-primary)]">{project.video.fileName}</strong>
                          {project.video.durationSec ? ` (${formatClock(project.video.durationSec)})` : ''} — wskaż go
                          lokalnie, aby widzieć obraz.
                        </>
                      ) : (
                        'Możesz nagrywać bez obrazu lub wczytać swój plik wideo dla synchronizacji ust.'
                      )}
                    </div>
                    <button
                      onClick={() => fileRef.current?.click()}
                      className="mt-1 flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                    >
                      <Film className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Wskaż plik wideo z dysku
                    </button>
                  </div>
                )}

                {adrCountdown !== null && adrCountdown > 0 && (
                  <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
                    <div className="flex flex-col items-center gap-2">
                      <div className="font-display flex h-24 w-24 items-center justify-center rounded-full bg-[var(--accent)] text-5xl font-extrabold text-white shadow-[0_0_50px_rgba(0,0,0,0.55)] ring-4 ring-overlay/50">
                        {adrCountdown}
                      </div>
                      <span className="rounded-full bg-black/75 px-3 py-1 text-[12px] font-bold uppercase tracking-wider text-white">
                        Wchodzisz…
                      </span>
                    </div>
                  </div>
                )}

                {recordingPeer && (
                  <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full border border-rose-400/60 bg-[var(--bg-elevated)]/95 px-3 py-1 text-xs font-bold text-rose-100 shadow-lg">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
                    {recordingPeer.nickname} właśnie nagrywa tę kwestię…
                  </div>
                )}

                {lineClock && isRecording && (
                  <div
                    className={`absolute top-3 right-3 rounded-2xl px-3.5 py-2 text-center shadow-lg backdrop-blur ${
                      lineClock.over ? 'bg-rose-600/90' : 'bg-black/80'
                    }`}
                  >
                    <div className="text-[11px] font-bold uppercase tracking-wider text-white/70">
                      {lineClock.over ? 'Poza oknem' : 'Zostało'}
                    </div>
                    <div className="font-mono-tabular text-3xl font-black text-white">
                      {lineClock.over
                        ? `+${(-lineClock.remainingSec).toFixed(1)}`
                        : Math.max(0, lineClock.remainingSec).toFixed(1)}
                      <span className="ml-1 text-base font-semibold text-white/70">s</span>
                    </div>
                    <div className="font-mono-tabular text-[11px] text-white/65">
                      z {lineClock.slotSec.toFixed(1)} s
                    </div>
                  </div>
                )}

                <div className="absolute right-3 bottom-3 rounded-lg bg-black/75 px-2.5 py-1 font-mono-tabular text-[12px] text-white backdrop-blur">
                  {formatClock(activeCue.startSec)} → {formatClock(activeCue.startSec + activeCue.durationSec)} (
                  {activeCue.durationSec.toFixed(1)}s na kwestię)
                </div>
              </div>

              <div className="shrink-0 rounded-2xl border border-overlay/[0.075] bg-[var(--bg-panel)] px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    Czas w filmie
                  </p>
                  <p className="font-mono-tabular text-[12px] text-[var(--text-muted)]">
                    {activeCue.startSec.toFixed(2)}s → {(activeCue.startSec + activeCue.durationSec).toFixed(2)}s
                  </p>
                  {project.episodeCode === 'MEET-MAL' && activeIdx === 0 && (
                    <p className="text-[12px] text-[var(--text-muted)]">Usta: „Where are we?”, nie „Shiloh”.</p>
                  )}
                  <div className="flex flex-wrap gap-1">
                    {([-0.2, -0.05, 0.05, 0.2] as const).map((delta) => (
                      <button
                        key={`slide${delta}`}
                        type="button"
                        disabled={Boolean(activeCue.locked) || isRecording}
                        onClick={() => applyLineTiming(slideCue(activeCue.startSec, activeCue.durationSec, delta))}
                        className="rounded-lg border border-overlay/[0.1] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono-tabular text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] disabled:opacity-40"
                      >
                        {delta > 0 ? `start +${delta}` : `start ${delta}`}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={Boolean(activeCue.locked) || isRecording}
                      onClick={() => applyLineTiming(setCueStartAt(activeCue.startSec, activeCue.durationSec, frameSec()))}
                      className="inline-flex items-center gap-1 rounded-lg border border-overlay/[0.1] bg-[var(--bg-card)] px-2 py-0.5 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                    >
                      <Crosshair className="h-3 w-3 text-[var(--accent-text)]" />
                      Start
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(activeCue.locked) || isRecording}
                      onClick={() => applyLineTiming(setCueEndAt(activeCue.startSec, activeCue.durationSec, frameSec()))}
                      className="inline-flex items-center gap-1 rounded-lg border border-overlay/[0.1] bg-[var(--bg-card)] px-2 py-0.5 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                    >
                      <Crosshair className="h-3 w-3 text-[var(--accent-text)]" />
                      Koniec
                    </button>
                    {([-0.2, -0.05, 0.05, 0.2] as const).map((delta) => (
                      <button
                        key={`end${delta}`}
                        type="button"
                        disabled={Boolean(activeCue.locked) || isRecording}
                        onClick={() => applyLineTiming(nudgeCueEnd(activeCue.startSec, activeCue.durationSec, delta))}
                        className="rounded-lg border border-overlay/[0.1] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono-tabular text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] disabled:opacity-40"
                      >
                        {delta > 0 ? `koniec +${delta}` : `koniec ${delta}`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Big Script Prompt Card */}
              <div
                className="shrink-0 rounded-2xl border border-overlay/[0.075] bg-[var(--bg-panel)] p-3 shadow-xl"
                style={{ borderTop: `4px solid ${activeChar?.color ?? '#e11d48'}` }}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {activeChar ? (
                      <CharacterAvatar
                        name={activeChar.name}
                        color={activeChar.color}
                        avatarUrl={activeChar.avatarUrl}
                        size="sm"
                        rounded="xl"
                      />
                    ) : (
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--bg-elevated)]">
                        <Mic className="h-4 w-4 text-[var(--accent-text)]" />
                      </span>
                    )}
                    <div>
                      <div className="font-display text-sm font-bold text-[var(--text-primary)]">
                        {activeChar?.name ?? 'Postać'}
                      </div>
                      <div className="text-[12px] text-[var(--text-secondary)]">
                        Kwestia #{activeIdx >= 0 ? activeIdx + 1 : 1} z {filteredCues.length} ·{' '}
                        <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                          {activeCue.durationSec.toFixed(1)} s
                        </span>{' '}
                        na nagranie · emocja:{' '}
                        <span className="font-semibold text-[var(--text-primary)]">
                          {EMOTION_LABELS_PL[activeCue.emotion] || 'NEUTRALNA'}
                        </span>
                      </div>
                    </div>
                    {activeChar && (
                      <button
                        type="button"
                        onClick={() => downloadRolePack(project, activeChar)}
                        className="ml-1 inline-flex items-center gap-1 rounded-lg border border-overlay/[0.1] bg-overlay/[0.04] px-2 py-1 text-[12px] font-semibold text-[var(--text-secondary)] transition hover:border-emerald-400/45 hover:text-[var(--text-primary)]"
                        title={`Pobierz paczkę roli (.txt) dla ${activeChar.name}`}
                      >
                        <Download className="h-3 w-3 text-emerald-400" /> Role Pack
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
                      className="inline-flex items-center gap-1 rounded-lg border border-overlay/[0.1] bg-overlay/[0.04] px-2 py-1 text-[12px] font-semibold text-[var(--text-secondary)] transition hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]"
                      title="Skopiuj tę kwestię do schowka (np. dla reżysera na Discordzie)"
                    >
                      {copiedLine ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3 text-indigo-300" />}
                      {copiedLine ? 'Skopiowano' : 'Kopiuj'}
                    </button>
                    <div className="flex items-center overflow-hidden rounded-lg border border-overlay/[0.1] bg-overlay/[0.03] text-[12px] font-bold">
                      <button
                        type="button"
                        onClick={() => setPromptSizePx((v) => Math.max(16, v - 3))}
                        className="px-2 py-1 text-[var(--text-secondary)] hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]"
                        title="Zmniejsz czcionkę"
                      >
                        A−
                      </button>
                      <button
                        type="button"
                        onClick={() => setPromptSizePx((v) => Math.min(44, v + 3))}
                        className="border-l border-overlay/[0.08] px-2 py-1 text-[var(--text-secondary)] hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]"
                        title="Powiększ czcionkę"
                      >
                        A+
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFocusMode((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[12px] font-semibold transition ${
                        focusMode
                          ? 'border-[var(--accent)]/55 bg-[var(--accent)]/20 text-[var(--text-primary)]'
                          : 'border-overlay/[0.1] bg-overlay/[0.04] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
                        className={`rounded-full border px-2.5 py-0.5 text-[12px] font-bold transition ${
                          activeStatus === st
                            ? STATUS_META[st].cls + ' ring-1 ring-overlay/40'
                            : 'border-[var(--border-strong)] bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {STATUS_META[st].label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Previous Line Context for Actor */}
                {prevContextCue && (
                  <div className="mb-3 rounded-xl border border-overlay/[0.06] bg-overlay/[0.025] px-3 py-1.5 text-[12px] text-[var(--text-secondary)]">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      Tuż przed Tobą ({charMap.get(prevContextCue.characterId)?.name ?? 'Inna postać'}):
                    </span>{' '}
                    <span className="italic">„{prevContextCue.text}”</span>
                  </div>
                )}

                {/* Main Polish Line */}
                <p
                  className="leading-snug font-semibold text-[var(--text-primary)] transition-all"
                  style={{ fontSize: `${promptSizePx}px` }}
                >
                  „{activeCue.text}”
                </p>

                {activeCue.textAlt && (
                  <p className="mt-2 text-xs italic text-[var(--text-secondary)]">Oryginał: {activeCue.textAlt}</p>
                )}

                {(activeCue.voiceNote || activeCue.collabNote) && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {activeCue.voiceNote && (
                      <div className="rounded-xl border border-overlay/[0.07] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--accent-ink)]">
                        <span className="font-bold text-[var(--accent-text)]">Wskazówka aktorska: </span>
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

                <div className="mt-3">
                  <BoothSlotClock
                    slotSec={activeCue.durationSec}
                    recSec={recSec}
                    recording={isRecording}
                  />
                </div>

                {/* Live VU meter while recording */}
                {isRecording && (
                  <div className="mt-3 space-y-1">
                    <div className="flex justify-between text-[12px] font-bold text-[var(--accent-text)]">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent-hover)]" /> NAGRYWANIE…
                      </span>
                      <span className="font-mono-tabular">
                        {lineClock && lineClock.over
                          ? `+${(-lineClock.remainingSec).toFixed(1)} s`
                          : `${Math.max(0, lineClock?.remainingSec ?? 0).toFixed(1)} s zostało`}
                      </span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[var(--accent)] via-[var(--accent-hover)] to-[var(--text-primary)] transition-all"
                        style={{ width: `${Math.min(100, Math.round(micLevel * 185))}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Big Tactile Icon-First Actions */}
                <div className="mt-3 flex items-center justify-center gap-4">
                  <button
                    onClick={handlePlayOrig}
                    title="Odsłuchaj oryginał (O)"
                    aria-label="Odsłuchaj oryginał"
                    className="flex h-12 w-12 items-center justify-center rounded-full border border-overlay/[0.1] bg-[var(--bg-card)] text-[var(--text-secondary)] transition hover:border-[var(--accent)]/60 hover:bg-overlay/[0.08] hover:text-[var(--text-primary)] active:scale-95"
                  >
                    <Volume2 className="h-5 w-5" />
                  </button>

                  <button
                    onClick={() => onToggleRecord(activeCue.id)}
                    title={isRecording ? 'Zatrzymaj nagrywanie (R)' : 'Nagraj kwestię (R)'}
                    aria-label={isRecording ? 'Zatrzymaj nagrywanie' : 'Nagraj kwestię'}
                    className={`flex h-16 items-center justify-center rounded-full text-base font-bold transition active:scale-95 ${
                      isRecording
                        ? 'gap-2.5 bg-[var(--accent-hover)] px-6 text-white shadow-[0_0_32px_rgba(244,63,94,0.6)]'
                        : 'w-16 bg-gradient-to-br from-[var(--accent-hover)] to-[var(--accent)] text-white shadow-[0_14px_34px_-10px_rgba(244,63,94,0.85)] hover:scale-105'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="h-5 w-5 fill-current" />
                        <span className="font-mono-tabular">
                          {lineClock && !lineClock.over
                            ? `${Math.max(0, lineClock.remainingSec).toFixed(1)}s`
                            : `${recSec.toFixed(1)}s`}
                        </span>
                      </>
                    ) : (
                      <Mic className="h-7 w-7" />
                    )}
                  </button>

                  <button
                    onClick={() => void handlePlayTake()}
                    disabled={activeCue.takes.length === 0 || isRecording}
                    title="Odsłuchaj swój dubel"
                    aria-label="Odsłuchaj dubel"
                    className="flex h-12 w-12 items-center justify-center rounded-full border border-overlay/[0.1] bg-[var(--bg-card)] text-[var(--accent-text)] transition hover:border-[var(--accent)] hover:bg-[var(--accent)]/15 hover:text-[var(--text-primary)] active:scale-95 disabled:opacity-35"
                  >
                    <Play className="ml-0.5 h-5 w-5 fill-current" />
                  </button>
                </div>

                {/* Length of the take next to the length of the line */}
                {activeCue.takes.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3.5 py-2 text-xs">
                    <div className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span className="font-mono-tabular text-[var(--text-primary)]">
                        Dubel: <strong>{effDur.toFixed(2)}s</strong> / okno: <strong>{activeCue.durationSec.toFixed(2)}s</strong>
                      </span>
                      {Math.abs(activeCue.clipGain - 1) > 0.05 && (
                        <span
                          className="rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[12px] font-bold text-[var(--accent-text)]"
                          title="Głośność dubla jest ustawiana do kwestii w filmie"
                        >
                          głośność jak oryginał {Math.round(activeCue.clipGain * 100)}%
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[12px] font-bold ${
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
                  </div>
                )}

                {/* Navigation bar */}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-strong)] pt-2">
                  <button
                    onClick={() => jumpStep(-1)}
                    disabled={activeIdx <= 0}
                    className="flex items-center gap-1 rounded-xl border border-overlay/[0.07] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-35"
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
                    className="flex items-center gap-1 rounded-xl border border-overlay/[0.07] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-35"
                  >
                    Następna <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Right sidebar: Takes & Line Queue */}
            {!focusMode && <aside className="flex min-h-0 flex-col gap-2 overflow-hidden">
              {/* Takes for active cue */}
              <div className="shrink-0 rounded-2xl border border-overlay/[0.065] bg-[var(--bg-panel)] p-3">
                <div className="mb-2 flex items-center justify-between gap-2 text-xs font-bold text-[var(--text-primary)]">
                  <span>Duble tej kwestii ({activeCue.takes.length})</span>
                  {roleTakeStats.takes > 0 && activeChar && (
                    <button
                      type="button"
                      disabled={isRecording}
                      onClick={() => {
                        const ok = window.confirm(
                          `Usunąć ${roleTakeStats.takes} ${roleTakeStats.takes === 1 ? 'dubel' : 'dubli'} roli ${activeChar.name} (${roleTakeStats.cues} ${roleTakeStats.cues === 1 ? 'kwestia' : 'kwestii'})? Tekst zostaje, nagrania znikają.`
                        );
                        if (ok) onClearCharacterTakes(activeChar.id);
                      }}
                      className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-40"
                      title={`Usuń wszystkie duble ${activeChar.name} w tym odcinku`}
                    >
                      Usuń duble {activeChar.name}
                    </button>
                  )}
                </div>
                {activeCue.takes.length === 0 ? (
                  <p className="py-3 text-center text-[12px] text-[var(--text-muted)]">
                    Jeszcze brak nagrania. Kliknij „Nagraj (R)”.
                  </p>
                ) : (
                  <div className="max-h-36 space-y-2 overflow-y-auto">
                    {activeCue.takes.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-overlay/[0.03] p-1 text-[12px]">
                        <button
                          type="button"
                          onClick={handlePlayOrig}
                          className="rounded-lg px-2 py-1 font-semibold text-[var(--text-secondary)] hover:bg-overlay/[0.07] hover:text-[var(--text-primary)]"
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
                                window.setTimeout(() => void handlePlayTake(), 40);
                              }}
                              className={`rounded-lg px-2 py-1 font-bold transition ${
                                isAct
                                  ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                                  : 'text-[var(--text-secondary)] hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]'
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
                              ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                              : 'border-overlay/[0.07] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:border-overlay/[0.16]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold">{t.label}</div>
                            <div className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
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
                              t.starred ? 'text-amber-300' : 'text-[var(--text-muted)] hover:text-amber-200'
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
                            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-rose-500/20 hover:text-rose-300"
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

              <div className="shrink-0">
                <CueCommentsSection
                  cue={activeCue}
                  authorName={commentAuthor}
                  onUpdateCue={onUpdateCue}
                  compact
                />
              </div>

              {/* Compact Cue Queue */}
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-overlay/[0.06] bg-[var(--bg-panel)] p-2.5">
                <div className="mb-2 flex shrink-0 items-center justify-between gap-2 px-1">
                  <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Kolejka kwestii ({filteredCues.length})
                  </span>
                </div>
                <div className="relative mb-2 shrink-0">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    value={queueQuery}
                    onChange={(e) => setQueueQuery(e.target.value)}
                    placeholder="Szukaj kwestii w kolejce…"
                    className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] py-1 pr-2.5 pl-7 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                  {filteredCues.map((c, idx) => {
                    const ch = charMap.get(c.characterId);
                    const sel = c.id === activeCue.id;
                    const st: CueReviewStatus = c.reviewStatus ?? (c.takes.length > 0 ? 'review' : 'todo');
                    const recBy = peers.find((p) => p.recordingCueId === c.id);
                    return (
                      <button
                        key={c.id}
                        onClick={() => onSelectCue(c.id)}
                        className={`flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-left text-[12px] transition ${
                          sel
                            ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                            : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-card)]'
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
                            <span className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
                              {formatClock(c.startSec)}
                            </span>
                          </div>
                          <div className="truncate text-[12px] opacity-80">{c.text}</div>
                          {recBy && (
                            <div className="mt-0.5 text-[12px] font-bold text-rose-300">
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
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-overlay/[0.05] text-[var(--text-primary)] ring-1 ring-overlay/[0.08] disabled:opacity-30"
            aria-label="Poprzednia kwestia"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => onToggleRecord(activeCue.id)}
            className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-xl text-xs font-bold transition ${
              isRecording
                ? 'bg-[var(--accent-hover)] text-white shadow-[0_0_24px_rgba(255,71,87,0.5)]'
                : 'bg-[var(--accent)] text-white shadow-[0_0_20px_rgba(0,0,0,0.55)]'
            }`}
          >
            {isRecording ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-4 w-4" />}
            {isRecording
              ? lineClock && !lineClock.over
                ? `Stop · ${Math.max(0, lineClock.remainingSec).toFixed(1)}s`
                : `Stop (${recSec.toFixed(1)}s)`
              : `Nagraj · ${activeCue.durationSec.toFixed(1)}s`}
          </button>
          <button
            onClick={() => jumpStep(1)}
            disabled={activeIdx < 0 || activeIdx >= filteredCues.length - 1}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-overlay/[0.05] text-[var(--text-primary)] ring-1 ring-overlay/[0.08] disabled:opacity-30"
            aria-label="Następna kwestia"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
