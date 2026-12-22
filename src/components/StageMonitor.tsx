import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
  Upload,
  Link2,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import type { DubCharacter, DubCue, DubbingProject, SubtitleStyle } from '../types/dubbing';
import { CharacterAvatar } from './CharacterAvatar';
import {
  drawAdrStreamerBar,
  drawProceduralStage,
  drawSafeZones,
  drawSubtitleOverlay,
  findActiveCue,
  findUpcomingCue,
} from '../lib/stageRenderer';
import { formatTimecode } from '../lib/timecode';
import {
  PAWS_OF_PURITY_YOUTUBE_PRESETS,
  buildYouTubeEmbedUrl,
  createTappedCue,
  extractYouTubeVideoId,
  parseYouTubeInfoMessage,
  sendYouTubeCommand,
  subscribeYouTubeEvents,
} from '../lib/youtube';
import { uid } from '../lib/timecode';

interface StageMonitorProps {
  project: DubbingProject;
  videoUrl: string | null;
  playheadSec: number;
  totalDurationSec: number;
  isPlaying: boolean;
  isBuffering?: boolean;
  isRecording: boolean;
  recSec: number;
  micLevel: number;
  loopCue: boolean;
  playbackRate: number;
  selectedCue: DubCue | null;
  onTogglePlay: () => void;
  onStepFrame: (deltaFrames: number) => void;
  onJumpCue: (dir: -1 | 1) => void;
  onToggleLoop: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onToggleRecord: () => void;
  onImportVideo: (file: File) => void;
  onRemoveVideo: () => void;
  onOpenAutoDub: () => void;
  onUpdateProject: (patch: Partial<DubbingProject>) => void;
  onToggleOrigMute: () => void;
  onAddTappedCue?: (cue: DubCue) => void;
  abOriginalMode?: boolean;
  onToggleAbOriginal?: () => void;
  syncedAvatars?: Record<string, string>;
  inspectorOpen?: boolean;
  onToggleInspector?: () => void;
  adrCountInEnabled?: boolean;
  onToggleAdrCountIn?: () => void;
  adrCountdown?: number | null;
}

const SUB_STYLES: Array<{ id: SubtitleStyle; label: string }> = [
  { id: 'classic', label: 'Klasyczne' },
  { id: 'shorts-pop', label: 'Shorts Pop' },
  { id: 'bubble', label: 'Dymek' },
  { id: 'cinema', label: 'Kino' },
  { id: 'none', label: 'Wyłączone' },
];

export const StageMonitor: React.FC<StageMonitorProps> = ({
  project,
  videoUrl,
  playheadSec,
  totalDurationSec,
  isPlaying,
  isBuffering = false,
  isRecording,
  recSec,
  micLevel,
  loopCue,
  playbackRate,
  selectedCue,
  onTogglePlay,
  onStepFrame,
  onJumpCue,
  onToggleLoop,
  onPlaybackRateChange,
  onToggleRecord,
  onImportVideo,
  onRemoveVideo,
  onOpenAutoDub,
  onUpdateProject,
  onToggleOrigMute,
  onAddTappedCue,
  abOriginalMode = false,
  onToggleAbOriginal,
  syncedAvatars,
  inspectorOpen = true,
  onToggleInspector,
  adrCountInEnabled = true,
  onToggleAdrCountIn,
  adrCountdown = null,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const ytLastSeekRef = useRef<number>(-1);
  const ytReadyRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);
  const [ytInput, setYtInput] = useState('');
  const [ytPickerOpen, setYtPickerOpen] = useState(false);
  const [tapperOpen, setTapperOpen] = useState(false);
  const [tapStartSec, setTapStartSec] = useState<number | null>(null);
  const [tapCharId, setTapCharId] = useState<string>(project.characters[0]?.id ?? '');
  const [tapCount, setTapCount] = useState(0);

  useEffect(() => {
    if (!project.characters.some((c) => c.id === tapCharId)) {
      setTapCharId(project.characters[0]?.id ?? '');
    }
  }, [project.characters, tapCharId]);

  const activeYtId = !videoUrl ? project.video.youtubeId : undefined;
  const activeYtMuted = abOriginalMode ? false : project.video.youtubeMuted !== false;
  const [ytEmbedSrc] = [
    activeYtId
      ? buildYouTubeEmbedUrl(activeYtId, {
          muted: activeYtMuted,
          origin: typeof window !== 'undefined' ? window.location.origin : undefined,
        })
      : '',
  ];

  const handleAttachYouTube = (rawOrId: string, label?: string) => {
    const id = extractYouTubeVideoId(rawOrId);
    if (!id) return;
    ytReadyRef.current = false;
    ytLastSeekRef.current = -1;
    onUpdateProject({
      video: {
        ...project.video,
        youtubeId: id,
        youtubeTitle: label || `YouTube (${id})`,
        youtubeMuted: true,
      },
    });
    setYtInput('');
    setYtPickerOpen(false);
  };

  const handleRemoveYouTube = () => {
    ytReadyRef.current = false;
    const { youtubeId: _a, youtubeTitle: _b, youtubeMuted: _c, ...rest } = project.video;
    onUpdateProject({ video: rest });
  };

  const handleToggleYtMute = () => {
    const nextMuted = !activeYtMuted;
    onUpdateProject({
      video: {
        ...project.video,
        youtubeMuted: nextMuted,
      },
    });
    sendYouTubeCommand(ytIframeRef.current, nextMuted ? 'mute' : 'unMute');
  };

  // Sync YouTube iframe playback & seek with the studio timeline
  useEffect(() => {
    if (!activeYtId) return;
    const iframe = ytIframeRef.current;
    if (!iframe) return;
    sendYouTubeCommand(iframe, activeYtMuted ? 'mute' : 'unMute');
    if (ytLastSeekRef.current < 0 || Math.abs(playheadSec - ytLastSeekRef.current) > 0.65) {
      sendYouTubeCommand(iframe, 'seekTo', [playheadSec, true]);
      ytLastSeekRef.current = playheadSec;
    }
    sendYouTubeCommand(iframe, 'setPlaybackRate', [playbackRate]);
    if (isPlaying && !isBuffering) {
      sendYouTubeCommand(iframe, 'playVideo');
    } else {
      sendYouTubeCommand(iframe, 'pauseVideo');
    }
  }, [activeYtId, activeYtMuted, isPlaying, isBuffering, playheadSec, playbackRate]);

  // Keep ytLastSeekRef updated loosely while playing so we don't spam seekTo every frame
  useEffect(() => {
    if (!activeYtId || !isPlaying) return;
    const id = window.setInterval(() => {
      ytLastSeekRef.current = playheadSec;
    }, 500);
    return () => window.clearInterval(id);
  }, [activeYtId, isPlaying, playheadSec]);

  // Listen to YouTube infoDelivery postMessages to auto-grow project duration to match full trailer/episode
  useEffect(() => {
    if (!activeYtId) return;
    const onMsg = (e: MessageEvent) => {
      if (typeof e.origin !== 'string' || !/youtube(-nocookie)?\.com$/i.test(new URL(e.origin).hostname)) {
        return;
      }
      const info = parseYouTubeInfoMessage(e.data);
      if (info?.durationSec && info.durationSec > 5 && info.durationSec > project.durationSec + 2) {
        onUpdateProject({ durationSec: Math.ceil(info.durationSec) });
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [activeYtId, project.durationSec, onUpdateProject]);

  // Live cue tapper gesture (start → end) + keyboard shortcuts O (A/B YT) and T (tap cue)
  const triggerTapCue = () => {
    if (!onAddTappedCue || project.characters.length === 0) return;
    const charId = tapCharId || project.characters[0].id;
    if (tapStartSec === null) {
      setTapStartSec(playheadSec);
    } else {
      const cue = createTappedCue({
        id: uid('cue'),
        characterId: charId,
        startSec: tapStartSec,
        endSec: playheadSec,
      });
      onAddTappedCue(cue);
      setTapStartSec(null);
      setTapCount((n) => n + 1);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'o' && activeYtId && onToggleAbOriginal) {
        e.preventDefault();
        onToggleAbOriginal();
      } else if (k === 't' && tapperOpen && onAddTappedCue) {
        e.preventDefault();
        triggerTapCue();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (!viewMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (viewMenuRef.current && !viewMenuRef.current.contains(e.target as Node)) {
        setViewMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [viewMenuOpen]);

  const charMap = new Map<string, DubCharacter>(project.characters.map((c) => [c.id, c]));

  // Fallback: jeśli Web Audio nie zdekodował ścieżki audio z dużego/nietypowego wideo,
  // odtwarzamy ją natywnie przez <video> zamiast zostawiać użytkownika w ciszy.
  const useNativeVideoAudio = Boolean(videoUrl && project.video.videoId && !project.originalAudio.audioId);
  const anySolo =
    project.characters.some((c) => c.solo) || project.music.solo || project.originalAudio.solo;

  // Odświeżaj klatkę canvasa po załadowaniu wideo lub zakończeniu seeka
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoUrl) return;
    const bump = () => setMediaVersion((n) => n + 1);
    v.addEventListener('loadedmetadata', bump);
    v.addEventListener('loadeddata', bump);
    v.addEventListener('seeked', bump);
    v.addEventListener('canplay', bump);
    return () => {
      v.removeEventListener('loadedmetadata', bump);
      v.removeEventListener('loadeddata', bump);
      v.removeEventListener('seeked', bump);
      v.removeEventListener('canplay', bump);
    };
  }, [videoUrl]);

  // Keep <video> element smoothly synced to playheadSec without thrashing `seeking`
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoUrl) return;

    if (useNativeVideoAudio) {
      const shouldMute = project.originalAudio.muted || (anySolo && !project.originalAudio.solo);
      v.muted = shouldMute;
      v.volume = Math.max(0, Math.min(1, project.originalAudio.volume * project.masterGain));
    } else {
      v.muted = true; // Audio comes from Web Audio master mix!
    }

    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const clampedTarget = dur > 0 ? Math.min(Math.max(0, dur - 0.04), Math.max(0, playheadSec)) : Math.max(0, playheadSec);

    if (isPlaying && !isBuffering) {
      if (Math.abs(v.playbackRate - playbackRate) > 0.01) {
        v.playbackRate = playbackRate;
      }
      // Jeśli playhead wykracza poza długość pliku wideo, zatrzymaj na ostatniej klatce
      if (dur > 0 && playheadSec >= dur - 0.05) {
        if (!v.paused) v.pause();
        return;
      }
      if (!v.seeking && Math.abs(v.currentTime - clampedTarget) > 0.38) {
        try {
          v.currentTime = clampedTarget;
        } catch {
          /* ignore */
        }
      }
      if (v.paused && v.readyState >= 2) {
        v.play().catch(() => {});
      }
    } else {
      if (!v.paused) v.pause();
      if (dur > 0 && !v.seeking && Math.abs(v.currentTime - clampedTarget) > 0.04) {
        try {
          v.currentTime = clampedTarget;
        } catch {
          /* ignore */
        }
      }
    }
  }, [
    playheadSec,
    isPlaying,
    isBuffering,
    playbackRate,
    videoUrl,
    useNativeVideoAudio,
    anySolo,
    project.originalAudio.muted,
    project.originalAudio.solo,
    project.originalAudio.volume,
    project.masterGain,
  ]);

  // Draw composite frame (procedural stage OR video + overlays + ADR streamer + subtitles)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const isVert = project.aspectRatio === '9:16';
    const targetW = isVert ? 540 : 960;
    const targetH = isVert ? 960 : 540;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const activeCue = findActiveCue(project.cues, playheadSec);
    const activeChar = activeCue ? charMap.get(activeCue.characterId) : undefined;
    const v = videoRef.current;

    if (videoUrl && v && v.readyState >= 2) {
      ctx.fillStyle = '#08090d';
      ctx.fillRect(0, 0, targetW, targetH);
      const vw = v.videoWidth || targetW;
      const vh = v.videoHeight || targetH;
      const scale = Math.max(targetW / vw, targetH / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      ctx.drawImage(v, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh);
    } else if (activeYtId) {
      // Transparent overlay canvas above muted YouTube iframe (renders subtitles, ADR streamer, safe zones only)
      ctx.clearRect(0, 0, targetW, targetH);
    } else {
      drawProceduralStage(ctx, targetW, targetH, playheadSec, project, activeCue, activeChar);
    }

    if (project.showSafeZones) drawSafeZones(ctx, targetW, targetH);

    if (project.showAdrStreamer && (isPlaying || isRecording)) {
      const upcoming = findUpcomingCue(project.cues, playheadSec, 2.0);
      if (upcoming) drawAdrStreamerBar(ctx, targetW, targetH, upcoming, charMap.get(upcoming.cue.characterId));
    }

    drawSubtitleOverlay(ctx, targetW, targetH, activeCue, activeChar, project.subtitleStyle, project.showSpeakerInSubs);
  }, [playheadSec, project, videoUrl, activeYtId, isPlaying, isRecording, mediaVersion]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = () => {
    if (!wrapRef.current) return;
    if (!document.fullscreenElement) wrapRef.current.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type.startsWith('video/') || file.type.startsWith('audio/') || /\.(mp4|mov|mkv|webm|m4v|mp3|wav|m4a|ogg|flac)$/i.test(file.name))) {
      onImportVideo(file);
    }
  };

  const activeCharForRec = selectedCue ? charMap.get(selectedCue.characterId) : undefined;

  return (
    <div ref={wrapRef} className="flex h-full min-h-0 flex-col bg-[#070405]">
      {/* Minimalist Monitor Top Strip */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0c0608]/90 px-3 py-1.5 text-[11px] backdrop-blur">
        <div className="flex min-w-0 items-center gap-2">
          <Film className="h-3.5 w-3.5 shrink-0 text-[#e35b64]" />
          <span className="truncate font-medium text-[#d9c5c8]">
            {project.video.fileName || (activeYtId ? project.video.youtubeTitle || `YouTube · ${activeYtId}` : 'Brak pliku wideo')}
          </span>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="shrink-0 rounded-md bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#f0dede] ring-1 ring-white/[0.08] transition hover:bg-white/[0.1] hover:text-white"
          >
            <Upload className="mr-1 inline h-3 w-3 text-[#e35b64]" />
            Wgraj
          </button>
          {!videoUrl && (
            <button
              onClick={() => setYtPickerOpen((o) => !o)}
              className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium ring-1 transition ${
                activeYtId
                  ? 'bg-[#63e6be]/15 text-[#9af2d7] ring-[#63e6be]/40'
                  : 'bg-white/[0.05] text-[#f0dede] ring-white/[0.08] hover:bg-white/[0.1]'
              }`}
              title="Osadź wyciszony film/zwiastun z YouTube jako podgląd do dubbingu"
            >
              <Youtube className="mr-1 inline h-3 w-3 text-[#ff5b7f]" />
              {activeYtId ? 'Zmień YT' : 'Link YT'}
            </button>
          )}
          {onAddTappedCue && (
            <button
              onClick={() => setTapperOpen((v) => !v)}
              className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ring-1 transition ${
                tapperOpen
                  ? 'bg-[#c93b44] text-white ring-[#e35b64]'
                  : 'bg-white/[0.05] text-[#f0dede] ring-white/[0.08] hover:bg-white/[0.1]'
              }`}
              title="Ręcznie stukaj kwestie (klawisz T) w trakcie oglądania zwiastuna"
            >
              Stukaj kwestie{tapCount > 0 ? ` (${tapCount})` : ''}
            </button>
          )}
          {activeYtId && (
            <>
              {onToggleAbOriginal && (
                <button
                  onClick={onToggleAbOriginal}
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ring-1 transition ${
                    abOriginalMode
                      ? 'bg-amber-400 text-[#14070a] ring-amber-300'
                      : 'bg-white/[0.05] text-[#f0dede] ring-white/[0.08] hover:bg-white/[0.1]'
                  }`}
                  title="Szybkie porównanie A/B (klawisz O): chwilowo odcisza oryginał YT i wycisza dubbing"
                >
                  {abOriginalMode ? 'A/B: Oryginał YT' : 'A/B (O)'}
                </button>
              )}
              <button
                onClick={handleToggleYtMute}
                className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ring-1 transition ${
                  activeYtMuted
                    ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/40'
                    : 'bg-amber-500/20 text-amber-200 ring-amber-400/45'
                }`}
                title="Przełącz wyciszenie oryginalnego dźwięku YouTube"
              >
                {activeYtMuted ? (
                  <>
                    <VolumeX className="mr-1 inline h-3 w-3" /> YT wyciszony
                  </>
                ) : (
                  <>
                    <Volume2 className="mr-1 inline h-3 w-3" /> YT gra
                  </>
                )}
              </button>
              <button
                onClick={handleRemoveYouTube}
                className="rounded p-0.5 text-[#8c6e74] hover:bg-rose-500/15 hover:text-rose-300"
                title="Odłącz film YouTube"
                aria-label="Odłącz film YouTube"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </>
          )}
          <button
            onClick={onOpenAutoDub}
            className="shrink-0 rounded-md bg-[#c93b44]/18 px-2 py-0.5 text-[10px] font-semibold text-[#ffd9dc] ring-1 ring-[#e35b64]/35 transition hover:bg-[#c93b44]/28"
            title="Wykryj napisy lub wygeneruj je z głosów postaci i przetłumacz na polski"
          >
            <Sparkles className="mr-1 inline h-3 w-3" />
            Auto-napisy PL
          </button>
          {videoUrl && (
            <button
              onClick={onRemoveVideo}
              className="rounded p-0.5 text-[#8c6e74] hover:bg-rose-500/15 hover:text-rose-300"
              title="Usuń plik wideo"
              aria-label="Usuń plik wideo"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,audio/*,.mkv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportVideo(f);
              e.target.value = '';
            }}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* Compact View Options Popover */}
          <div className="relative" ref={viewMenuRef}>
            <button
              onClick={() => setViewMenuOpen((o) => !o)}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium ring-1 transition ${
                viewMenuOpen
                  ? 'bg-white/[0.1] text-[#f6eeee] ring-white/20'
                  : 'bg-white/[0.04] text-[#cbb0b5] ring-white/[0.07] hover:bg-white/[0.08] hover:text-white'
              }`}
              title="Opcje podglądu: proporcje, styl napisów, ADR, strefy"
            >
              <SlidersHorizontal className="h-3 w-3 text-[#e35b64]" />
              <span className="hidden sm:inline">Widok</span>
              <span className="font-mono-tabular text-[9px] text-[#9b7f84]">{project.aspectRatio}</span>
            </button>

            {viewMenuOpen && (
              <div className="surface-glass animate-fade-up absolute top-full right-0 z-30 mt-2 w-60 space-y-3 rounded-2xl p-3 text-xs shadow-[0_20px_50px_rgba(0,0,0,0.65)]">
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#a8898e]">
                    Proporcje kadru
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-black/35 p-0.5 ring-1 ring-white/[0.06]">
                    {(['16:9', '9:16'] as const).map((r) => (
                      <button
                        key={r}
                        onClick={() => onUpdateProject({ aspectRatio: r })}
                        className={`rounded-md py-1 text-[11px] font-semibold transition ${
                          project.aspectRatio === r ? 'bg-[#f6eeee] text-[#14070a]' : 'text-[#bfa4a9] hover:text-white'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#a8898e]">
                    <Subtitles className="h-3 w-3" /> Styl napisów
                  </div>
                  <select
                    value={project.subtitleStyle}
                    onChange={(e) => onUpdateProject({ subtitleStyle: e.target.value as SubtitleStyle })}
                    className="w-full rounded-lg border border-white/[0.08] bg-[#0c0508] px-2.5 py-1.5 text-xs text-[#f6eeee] focus:border-[#e35b64] focus:outline-none"
                    aria-label="Styl napisów"
                  >
                    {SUB_STYLES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <button
                    onClick={() => onUpdateProject({ showAdrStreamer: !project.showAdrStreamer })}
                    className={`rounded-lg py-1.5 text-[11px] font-medium ring-1 transition ${
                      project.showAdrStreamer
                        ? 'bg-[#c93b44]/22 text-[#ffd9dc] ring-[#e35b64]/45'
                        : 'bg-white/[0.03] text-[#bfa4a9] ring-white/[0.07] hover:text-white'
                    }`}
                  >
                    Pasek ADR
                  </button>
                  <button
                    onClick={() => onUpdateProject({ showSafeZones: !project.showSafeZones })}
                    className={`rounded-lg py-1.5 text-[11px] font-medium ring-1 transition ${
                      project.showSafeZones
                        ? 'bg-[#c93b44]/22 text-[#ffd9dc] ring-[#e35b64]/45'
                        : 'bg-white/[0.03] text-[#bfa4a9] ring-white/[0.07] hover:text-white'
                    }`}
                  >
                    Strefy kadru
                  </button>
                </div>
                {onToggleAdrCountIn && (
                  <button
                    onClick={onToggleAdrCountIn}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] font-medium ring-1 transition ${
                      adrCountInEnabled
                        ? 'bg-[#c93b44]/22 text-[#ffd9dc] ring-[#e35b64]/45'
                        : 'bg-white/[0.03] text-[#bfa4a9] ring-white/[0.07] hover:text-white'
                    }`}
                  >
                    <span>Odliczanie ADR (3-2-1)</span>
                    <span className="text-[10px] font-bold">{adrCountInEnabled ? 'WŁ.' : 'WYŁ.'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {onToggleInspector && (
            <button
              onClick={onToggleInspector}
              className="hidden rounded-md p-1 text-[#b89a9e] transition hover:bg-white/[0.08] hover:text-[#f6eeee] lg:inline-flex"
              title={inspectorOpen ? 'Zwiń prawy Inspektor (tryb Focus)' : 'Rozwiń prawy Inspektor'}
              aria-label={inspectorOpen ? 'Zwiń Inspektor' : 'Rozwiń Inspektor'}
            >
              {inspectorOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
            </button>
          )}

          <button
            onClick={toggleFullscreen}
            className="rounded-md p-1 text-[#b89a9e] transition hover:bg-white/[0.08] hover:text-[#f6eeee]"
            title="Pełny ekran (F)"
            aria-label="Pełny ekran"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Canvas Stage */}
      <div
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2.5 sm:p-4 ${
          dragOver ? 'ring-2 ring-inset ring-[#e35b64] bg-[#c93b44]/10' : 'bg-studio-dots'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        {videoUrl && <video ref={videoRef} src={videoUrl} className="hidden" playsInline preload="auto" />}

        {activeYtId ? (
          <div
            className={`relative max-h-full max-w-full overflow-hidden rounded-2xl bg-[#070405] shadow-[0_24px_70px_-16px_rgba(0,0,0,0.85)] ring-1 ring-[#63e6be]/30 ${
              project.aspectRatio === '9:16' ? 'aspect-[9/16] h-full' : 'aspect-video w-full max-w-[960px]'
            }`}
          >
            <iframe
              key={activeYtId}
              ref={ytIframeRef}
              src={ytEmbedSrc}
              title={project.video.youtubeTitle || 'YouTube preview'}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              onLoad={() => {
                ytReadyRef.current = true;
                subscribeYouTubeEvents(ytIframeRef.current);
                sendYouTubeCommand(ytIframeRef.current, activeYtMuted ? 'mute' : 'unMute');
                sendYouTubeCommand(ytIframeRef.current, 'setPlaybackRate', [playbackRate]);
                if (playheadSec > 0.2) sendYouTubeCommand(ytIframeRef.current, 'seekTo', [playheadSec, true]);
                if (isPlaying) sendYouTubeCommand(ytIframeRef.current, 'playVideo');
              }}
              className="h-full w-full border-0"
            />
            <canvas
              ref={canvasRef}
              onClick={onTogglePlay}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
            {activeYtMuted && !isPlaying && !isRecording && (
              <div className="pointer-events-none absolute top-3 right-3 rounded-full bg-black/75 px-2.5 py-1 text-[10px] font-bold text-[#9af2d7] ring-1 ring-[#63e6be]/40 backdrop-blur">
                Wyciszony pod dubbing · kliknij Play lub Nagraj
              </div>
            )}
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            onClick={onTogglePlay}
            className={`max-h-full max-w-full cursor-pointer rounded-2xl bg-[#070405] shadow-[0_24px_70px_-16px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.08] ${
              project.aspectRatio === '9:16' ? 'aspect-[9/16] h-full w-auto' : 'aspect-video w-auto'
            }`}
          />
        )}

        {/* Quick YouTube Link Popover from Top Strip */}
        {ytPickerOpen && (
          <div className="surface-glass absolute top-3 left-3 z-30 w-[min(92vw,360px)] rounded-2xl p-3.5 shadow-2xl">
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-[#f6eeee]">
              <span className="flex items-center gap-1.5">
                <Youtube className="h-4 w-4 text-[#ff5b7f]" /> Podgląd YouTube (wyciszony)
              </span>
              <button
                onClick={() => setYtPickerOpen(false)}
                className="text-[#9e8086] hover:text-white"
              >
                ×
              </button>
            </div>
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {PAWS_OF_PURITY_YOUTUBE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleAttachYouTube(preset.id, preset.label)}
                  className="rounded-lg border border-[#63e6be]/35 bg-[#63e6be]/10 px-2 py-1 text-[10px] font-bold text-[#b8f7e3] hover:bg-[#63e6be]/20"
                >
                  {preset.shortLabel}
                </button>
              ))}
            </div>
            <form
              className="flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                handleAttachYouTube(ytInput);
              }}
            >
              <input
                value={ytInput}
                onChange={(e) => setYtInput(e.target.value)}
                placeholder="Wklej link YouTube lub ID…"
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0f0609] px-2.5 py-1.5 text-[11px] text-white placeholder:text-[#84666b] focus:border-[#63e6be] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!extractYouTubeVideoId(ytInput)}
                className="rounded-lg bg-[#63e6be] px-2.5 py-1.5 text-[11px] font-bold text-[#091512] disabled:opacity-40"
              >
                Osadź
              </button>
            </form>
          </div>
        )}

        {/* Sleek Empty-State Dropzone Card when no video & no YouTube is loaded and paused */}
        {!videoUrl && !activeYtId && !isPlaying && !isRecording && !dragOver && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div className="surface-glass pointer-events-auto flex w-full max-w-md flex-col items-center gap-3 rounded-3xl p-6 text-center shadow-[0_24px_70px_-12px_rgba(0,0,0,0.8)]">
              <img
                src="./haraka-logo.jpg"
                alt="Haraka Studio"
                className="h-14 w-14 rounded-full object-cover ring-1 ring-white/20 shadow-[0_0_32px_rgba(201,59,68,0.5)]"
              />
              <div>
                <h2 className="font-display text-base font-bold text-[#f6eeee]">Wrzuć wideo lub odpal zwiastun YT</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#bda0a5]">
                  Włącz wyciszony zwiastun <strong>Paws of Purity</strong> w iframe i podkładaj głosy bez pobierania MP4, albo upuść własny plik.
                </p>
              </div>
              <div className="flex w-full flex-wrap justify-center gap-2 pt-1">
                <button
                  onClick={() =>
                    handleAttachYouTube(
                      PAWS_OF_PURITY_YOUTUBE_PRESETS[0].id,
                      PAWS_OF_PURITY_YOUTUBE_PRESETS[0].label,
                    )
                  }
                  className="flex items-center gap-1.5 rounded-xl bg-[#63e6be] px-3.5 py-2 text-xs font-bold text-[#091512] shadow hover:brightness-105"
                >
                  <Youtube className="h-3.5 w-3.5" /> Zwiastun Paws of Purity (YT)
                </button>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="comic-badge flex items-center gap-1.5 rounded-xl bg-[#f6eeee] px-3.5 py-2 text-xs font-semibold text-[#14070a] hover:bg-white"
                >
                  <Upload className="h-3.5 w-3.5" /> Wgraj plik
                </button>
                <button
                  onClick={onOpenAutoDub}
                  className="flex items-center gap-1.5 rounded-xl bg-[#c93b44] px-3.5 py-2 text-xs font-semibold text-[#fff7f7] transition hover:brightness-110"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Auto-napisy PL
                </button>
              </div>
              <div className="flex flex-wrap justify-center gap-1.5 text-[10px]">
                {PAWS_OF_PURITY_YOUTUBE_PRESETS.slice(1).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleAttachYouTube(preset.id, preset.label)}
                    className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 text-[#d8c0c3] hover:border-[#63e6be]/50 hover:text-[#9af2d7]"
                  >
                    + {preset.shortLabel}
                  </button>
                ))}
              </div>
              <form
                className="flex w-full gap-1.5 pt-0.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAttachYouTube(ytInput);
                }}
              >
                <div className="relative flex-1">
                  <Link2 className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[#8d6e74]" />
                  <input
                    value={ytInput}
                    onChange={(e) => setYtInput(e.target.value)}
                    placeholder="Wklej inny link YouTube (np. youtu.be/…)"
                    className="w-full rounded-xl border border-white/[0.08] bg-black/40 py-1.5 pr-2.5 pl-7 text-[11px] text-white placeholder:text-[#84666b] focus:border-[#63e6be] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!extractYouTubeVideoId(ytInput)}
                  className="rounded-xl border border-[#63e6be]/45 bg-[#63e6be]/15 px-3 py-1.5 text-[11px] font-bold text-[#9af2d7] hover:bg-[#63e6be]/25 disabled:opacity-35"
                >
                  Osadź
                </button>
              </form>
            </div>
          </div>
        )}

        {/* ADR Count-in Overlay (3 · 2 · 1) */}
        {adrCountdown !== null && adrCountdown > 0 && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/35 backdrop-blur-[2px]">
            <div className="flex flex-col items-center gap-2">
              <div className="font-display flex h-28 w-28 items-center justify-center rounded-full bg-[#c93b44]/90 text-6xl font-extrabold text-[#fff7f7] shadow-[0_0_60px_rgba(201,59,68,0.75)] ring-4 ring-[#f6eeee]/50">
                {adrCountdown}
              </div>
              <span className="rounded-full bg-black/75 px-3 py-1 text-xs font-bold tracking-wider uppercase text-[#ffd9dc]">
                Przygotuj się…
              </span>
            </div>
          </div>
        )}

        {/* Active Recording Overlay HUD */}
        {isRecording && (
          <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2 rounded-full bg-[#240a0e]/90 px-3 py-1 text-xs font-bold text-[#ffd2d6] ring-1 ring-[#e35b64]/60 shadow-lg backdrop-blur">
            <span className="animate-rec h-2.5 w-2.5 rounded-full bg-[#ff4757]" />
            <span>REC {recSec.toFixed(1)}s</span>
            {activeCharForRec && <span className="text-[#f0dede]">· {activeCharForRec.name}</span>}
            <div className="ml-1 h-1.5 w-16 overflow-hidden rounded-full bg-black/50">
              <div
                className="h-full rounded-full transition-all duration-75"
                style={{
                  width: `${Math.min(100, Math.round(micLevel * 140))}%`,
                  backgroundColor: micLevel > 0.85 ? '#ff4757' : '#34d399',
                }}
              />
            </div>
          </div>
        )}

        {/* Live Cue Tapper Overlay Bar (T key or click Start→Koniec) */}
        {tapperOpen && onAddTappedCue && (
          <div className="surface-glass pointer-events-auto absolute right-3 bottom-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 shadow-2xl">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#e6c9cd]">Postać:</span>
              {project.characters.length === 0 ? (
                <span className="text-[11px] text-[#bda0a5]">Dodaj postać w Obsadzie lub wybierz serial z obsadą.</span>
              ) : (
                project.characters.slice(0, 8).map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setTapCharId(ch.id)}
                    className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                      tapCharId === ch.id
                        ? 'bg-[#f6eeee] text-[#14070a] ring-1 ring-white'
                        : 'bg-white/[0.06] text-[#e6d1d4] hover:bg-white/[0.12]'
                    }`}
                  >
                    <CharacterAvatar
                      name={ch.name}
                      color={ch.color}
                      avatarUrl={ch.avatarUrl}
                      customAvatars={syncedAvatars}
                      size="xs"
                      rounded="full"
                    />
                    <span className="max-w-20 truncate">{ch.name.split(' ')[0]}</span>
                  </button>
                ))
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={project.characters.length === 0}
                onClick={triggerTapCue}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition disabled:opacity-40 ${
                  tapStartSec !== null
                    ? 'animate-pulse bg-emerald-400 text-[#08150f]'
                    : 'bg-[#c93b44] text-white hover:brightness-110'
                }`}
              >
                {tapStartSec !== null
                  ? `Zakończ kwestię (T) · od ${tapStartSec.toFixed(1)}s`
                  : 'Oznacz start kwestii (T)'}
              </button>
              {tapStartSec !== null && (
                <button
                  type="button"
                  onClick={() => setTapStartSec(null)}
                  className="rounded-lg bg-white/[0.08] px-2 py-1 text-[10px] font-semibold text-[#e6d1d4] hover:bg-white/[0.14]"
                >
                  Anuluj
                </button>
              )}
            </div>
          </div>
        )}

        {dragOver && (
          <div className="pointer-events-none absolute inset-4 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#e35b64] bg-[#16070a]/90 text-center backdrop-blur">
            <div>
              <Upload className="mx-auto mb-2 h-8 w-8 text-[#e35b64]" />
              <div className="text-sm font-bold text-white">Upuść plik wideo tutaj</div>
              <div className="text-xs text-[#cbb0b5]">MP4, WebM, MOV — ścieżka audio wyodrębni się automatycznie</div>
            </div>
          </div>
        )}
      </div>

      {/* Minimal Transport Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-[#0c0608]/95 px-3 py-2 backdrop-blur">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onJumpCue(-1)}
            className="rounded-lg p-1.5 text-[#d8c0c3] hover:bg-[#28131a] hover:text-white"
            title="Poprzednia kwestia (←)"
            aria-label="Poprzednia kwestia"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            onClick={() => onStepFrame(-1)}
            className="hidden rounded-lg p-1.5 text-[#b39498] hover:bg-[#28131a] hover:text-white sm:inline-flex"
            title="−1 klatka (Shift+←)"
            aria-label="Poprzednia klatka"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            onClick={onTogglePlay}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f6eeee] text-[#14070a] shadow hover:brightness-105 active:scale-95"
            title={isBuffering ? 'Przygotowywanie audio…' : 'Odtwórz / pauza (Spacja)'}
            aria-label={isBuffering ? 'Ładowanie audio' : isPlaying ? 'Pauza' : 'Odtwórz'}
          >
            {isBuffering ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-4.5 w-4.5 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4.5 w-4.5 fill-current" />
            )}
          </button>

          <button
            onClick={() => onStepFrame(1)}
            className="hidden rounded-lg p-1.5 text-[#b39498] hover:bg-[#28131a] hover:text-white sm:inline-flex"
            title="+1 klatka (Shift+→)"
            aria-label="Następna klatka"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => onJumpCue(1)}
            className="rounded-lg p-1.5 text-[#d8c0c3] hover:bg-[#28131a] hover:text-white"
            title="Następna kwestia (→)"
            aria-label="Następna kwestia"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          <button
            onClick={onToggleLoop}
            className={`ml-1 rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
              loopCue
                ? 'border-[#e35b64]/60 bg-[#e35b64]/15 text-[#e35b64]'
                : 'border-transparent text-[#b39498] hover:bg-[#28131a] hover:text-white'
            }`}
            title="Zapętlaj aktywną kwestię (ADR Loop — L)"
          >
            <Repeat className="h-3.5 w-3.5" />
          </button>

          <div className="h-5 w-px bg-[#381b23] mx-1" />

          <button
            onClick={onToggleRecord}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
              isRecording
                ? 'bg-[#c93b44] text-white shadow-[0_0_20px_rgba(255,61,31,0.45)]'
                : 'border border-[#c93b44]/50 bg-[#c93b44]/12 text-[#f7c4c9] hover:bg-[#c93b44]/22'
            }`}
            title="Nagraj dubel do aktywnej kwestii (R)"
          >
            {isRecording ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop ({recSec.toFixed(1)}s)</span>
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5" />
                <span>Nagraj dubel</span>
              </>
            )}
          </button>
        </div>

        {/* Timecode + Speed + Orig mute */}
        <div className="flex items-center gap-2">
          <div className="font-mono-tabular rounded-lg border border-white/[0.06] bg-[#0b0507] px-2.5 py-1 text-xs font-semibold">
            <span className="text-[#f6eeee]">{formatTimecode(playheadSec, project.fps)}</span>
            <span className="mx-1.5 text-[#7f6267]">/</span>
            <span className="text-[#b39498]">{formatTimecode(totalDurationSec, project.fps)}</span>
          </div>

          <select
            value={playbackRate}
            onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
            className="hidden rounded-lg border border-white/[0.06] bg-[#1c0c11] px-1.5 py-1 text-[11px] font-medium text-[#efe3e3] focus:border-[#e35b64] focus:outline-none sm:block"
            aria-label="Prędkość odtwarzania"
          >
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
              <option key={r} value={r}>
                {r}×
              </option>
            ))}
          </select>

          <button
            onClick={onToggleOrigMute}
            className={`rounded-lg border p-1.5 ${
              project.originalAudio.muted
                ? 'border-red-500/40 bg-red-500/12 text-red-300'
                : 'border-white/[0.06] text-[#d8c0c3] hover:bg-[#28131a]'
            }`}
            title={project.originalAudio.muted ? 'Włącz oryginalne audio wideo' : 'Wycisz oryginalne audio wideo'}
            aria-label="Przełącz wyciszenie oryginalnego audio"
          >
            {project.originalAudio.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
};
