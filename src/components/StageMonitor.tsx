import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Flag,
  Hand,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  Repeat,
  Scissors,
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
import { computeFittedStageSize } from '../lib/stageLayout';
import { EMOTION_LABELS_PL } from '../lib/rolePack';
import {
  PREVIEW_QUALITY_CONFIGS,
  shouldResyncVideoElement,
  videoRateForDrift,
  stepAutoPreviewQuality,
  type AutoQualityState,
  type PreviewQualityMode,
  type ResolvedPreviewQuality,
} from '../lib/previewQuality';
import {
  drawProceduralStage,
  drawSafeZones,
  drawSubtitleOverlay,
  findActiveCue,
} from '../lib/stageRenderer';
import { formatTimecode } from '../lib/timecode';
import {
  STUDIO_YOUTUBE_PRESETS,
  buildYouTubeEmbedUrl,
  createTappedCue,
  extractYouTubeVideoId,
  parseYouTubeInfoMessage,
  sendYouTubeCommand,
  subscribeYouTubeEvents,
} from '../lib/youtube';
import { uid } from '../lib/timecode';
import { clampMenuPosition, detectVideoMismatch, isSupportedMediaFile, normalizeSharedSourceUrl } from '../lib/timelineActions';

interface StageMonitorProps {
  project: DubbingProject;
  videoUrl: string | null;
  onVideoError: () => void;
  playheadSec: number;
  totalDurationSec: number;
  isPlaying: boolean;
  isBuffering?: boolean;
  isRecording: boolean;
  /** The picture runs without the original sound. */
  silent?: boolean;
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
  /** Several files dropped at once: each becomes its own project. */
  onImportVideos: (files: File[]) => void;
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
  onOpenMobileInspector?: () => void;
  adrCountInEnabled?: boolean;
  onToggleAdrCountIn?: () => void;
  adrCountdown?: number | null;
  pendingSubtitleCount?: number;
  onAddCueHere?: (atSec: number) => void;
  onSplitCueAtPlayhead?: () => void;
  onAddMarkerHere?: (atSec: number) => void;
  isNativePlayback?: boolean;
  onPreviewQualityChange?: (tier: ResolvedPreviewQuality) => void;
  onNativeVideoTime?: (timeSec: number) => void;
}

const SUB_STYLES: Array<{ id: SubtitleStyle; label: string }> = [
  { id: 'classic', label: 'Klasyczne' },
  { id: 'shorts-pop', label: 'Shorts Pop' },
  { id: 'bubble', label: 'Dymek' },
  { id: 'cinema', label: 'Kino' },
  { id: 'none', label: 'Wyłączone' },
];

const StageMonitorInner: React.FC<StageMonitorProps> = ({
  project,
  videoUrl,
  onVideoError,
  playheadSec,
  totalDurationSec,
  isPlaying,
  isBuffering = false,
  isRecording,
  silent = false,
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
  onImportVideos,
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
  onOpenMobileInspector,
  adrCountInEnabled = true,
  onToggleAdrCountIn,
  adrCountdown = null,
  pendingSubtitleCount = 0,
  onAddCueHere,
  onSplitCueAtPlayhead,
  onAddMarkerHere,
  isNativePlayback = false,
  onPreviewQualityChange,
  onNativeVideoTime,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastVideoSeekRef = useRef<number>(0);
  const prevVideoTargetRef = useRef<number | null>(null);
  const wasPlayingRef = useRef(false);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const ytLastSeekRef = useRef<number>(-1);
  const ytReadyRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const [qualityMode, setQualityMode] = useState<PreviewQualityMode>(() => {
    try {
      const saved = window.localStorage.getItem('haraka_preview_quality_mode_v1');
      if (saved === 'auto' || saved === 'full' || saved === 'balanced' || saved === 'smooth') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });
  const autoQualityRef = useRef<AutoQualityState>({ tier: 'full', healthyStreak: 0, lagStreak: 0 });
  const [autoTier, setAutoTier] = useState<ResolvedPreviewQuality>('full');
  const [liveFps, setLiveFps] = useState<number | null>(null);
  const resolvedQuality: ResolvedPreviewQuality = qualityMode === 'auto' ? autoTier : qualityMode;
  const qualityCfg = PREVIEW_QUALITY_CONFIGS[resolvedQuality];
  const cycleQualityMode = () => {
    const order: PreviewQualityMode[] = ['auto', 'full', 'balanced', 'smooth'];
    const next = order[(order.indexOf(qualityMode) + 1) % order.length];
    setQualityMode(next);
    if (next === 'auto') {
      autoQualityRef.current = { tier: 'full', healthyStreak: 0, lagStreak: 0 };
      setAutoTier('full');
    }
    try {
      window.localStorage.setItem('haraka_preview_quality_mode_v1', next);
    } catch {
      // ignore storage errors
    }
  };
  useEffect(() => {
    onPreviewQualityChange?.(resolvedQuality);
  }, [resolvedQuality, onPreviewQualityChange]);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>(() =>
    project.aspectRatio === '9:16' ? { width: 270, height: 480 } : { width: 640, height: 360 }
  );
  const [showEnSubtitle, setShowEnSubtitle] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('haraka_preview_show_en_v1') === '1';
    } catch {
      return false;
    }
  });
  const [dragOver, setDragOver] = useState(false);
  const [stageCtxMenu, setStageCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);
  const [localVideoDuration, setLocalVideoDuration] = useState<number | undefined>(undefined);
  const [ytInput, setYtInput] = useState('');
  const [sharedLinkDraft, setSharedLinkDraft] = useState(project.video.sharedSourceUrl ?? '');
  useEffect(() => {
    setSharedLinkDraft(project.video.sharedSourceUrl ?? '');
  }, [project.video.sharedSourceUrl]);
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
    sendYouTubeCommand(iframe, activeYtMuted || silent ? 'mute' : 'unMute');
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
  }, [activeYtId, activeYtMuted, silent, isPlaying, isBuffering, playheadSec, playbackRate]);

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

  // Live cue tapper gesture (start → end) + keyboard shortcuts O (dubbing / original) and T (tap cue)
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
      if (k === 'o' && onToggleAbOriginal) {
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

  // Global file drag detector so dropping an MP4 directly over a YouTube iframe works seamlessly!
  useEffect(() => {
    let dragDepth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth += 1;
      setDragOver(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onLeave = () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setDragOver(false);
    };
    const onDrop = () => {
      dragDepth = 0;
      setDragOver(false);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  useEffect(() => {
    if (!stageCtxMenu) return;
    const close = () => setStageCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStageCtxMenu(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [stageCtxMenu]);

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
    if (!v || !videoUrl) {
      setLocalVideoDuration(undefined);
      return;
    }
    const bump = () => {
      if (Number.isFinite(v.duration) && v.duration > 0) setLocalVideoDuration(v.duration);
      setMediaVersion((n) => n + 1);
    };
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
  const mismatchReport = videoUrl && localVideoDuration ? detectVideoMismatch(project.video, project.video.fileName, localVideoDuration) : { hasMismatch: false, reasons: [] };

  // Monitor actual decoded video FPS & dropped frames during playback to auto-adapt preview quality
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoUrl || !isPlaying) {
      setLiveFps(null);
      return;
    }
    let lastTotal = 0;
    let lastDropped = 0;
    let lastTs = performance.now();

    const readQuality = () => {
      const q = (v as HTMLVideoElement & {
        getVideoPlaybackQuality?: () => { totalVideoFrames: number; droppedVideoFrames: number };
      }).getVideoPlaybackQuality?.();
      if (!q) return null;
      return q;
    };

    const initial = readQuality();
    if (initial) {
      lastTotal = initial.totalVideoFrames;
      lastDropped = initial.droppedVideoFrames;
    }

    const timer = window.setInterval(() => {
      if (v.paused || v.seeking || v.readyState < 2) return;
      const now = performance.now();
      const dt = (now - lastTs) / 1000;
      if (dt < 0.5) return;
      const q = readQuality();
      if (!q) return;
      const dTotal = Math.max(0, q.totalVideoFrames - lastTotal);
      const dDropped = Math.max(0, q.droppedVideoFrames - lastDropped);
      lastTotal = q.totalVideoFrames;
      lastDropped = q.droppedVideoFrames;
      lastTs = now;
      if (dTotal === 0) return;

      const dRendered = Math.max(0, dTotal - dDropped);
      const fps = dRendered / dt;
      const droppedRatio = dDropped / dTotal;
      setLiveFps(Math.round(fps));

      if (qualityMode === 'auto') {
        const nextState = stepAutoPreviewQuality(autoQualityRef.current, { fps, droppedRatio });
        autoQualityRef.current = nextState;
        setAutoTier((prev) => (prev === nextState.tier ? prev : nextState.tier));
      }
    }, 1200);

    return () => window.clearInterval(timer);
  }, [videoUrl, isPlaying, qualityMode]);

  // Report native decoder clock smoothly so fastTick never races ahead of 4K decoding
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoUrl || !isPlaying || !isNativePlayback || !onNativeVideoTime) return;
    const onTimeUpdate = () => {
      if (!v.paused && !v.seeking && Number.isFinite(v.currentTime)) {
        onNativeVideoTime(v.currentTime);
      }
    };
    v.addEventListener('timeupdate', onTimeUpdate);
    return () => v.removeEventListener('timeupdate', onTimeUpdate);
  }, [videoUrl, isPlaying, isNativePlayback, onNativeVideoTime]);

  // A recording starts before the line: the film must go there at once, also right after another seek.
  useEffect(() => {
    if (silent) lastVideoSeekRef.current = -Infinity;
  }, [silent]);

  // Hitting Play again must seek even if the last seek was a moment ago.
  useEffect(() => {
    if (isPlaying && !wasPlayingRef.current) {
      lastVideoSeekRef.current = -Infinity;
      ytLastSeekRef.current = -1;
    }
    wasPlayingRef.current = isPlaying;
  }, [isPlaying]);

  // Keep <video> element smoothly synced to playheadSec without 4K keyframe seek-thrashing
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoUrl) return;

    if (abOriginalMode && !silent) {
      // Personal A/B: the film's own sound, without our mix (which stays silent).
      v.muted = false;
      v.volume = 1;
    } else if (useNativeVideoAudio && !silent) {
      const shouldMute = project.originalAudio.muted || (anySolo && !project.originalAudio.solo);
      v.muted = shouldMute;
      v.volume = Math.max(0, Math.min(1, project.originalAudio.volume * project.masterGain));
    } else {
      v.muted = true; // Audio comes from Web Audio master mix!
    }

    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const clampedTarget = dur > 0 ? Math.min(Math.max(0, dur - 0.04), Math.max(0, playheadSec)) : Math.max(0, playheadSec);
    const nowMs = performance.now();
    const prevTarget = prevVideoTargetRef.current;
    prevVideoTargetRef.current = clampedTarget;

    if (isPlaying && !isBuffering) {
      const baseRate = playbackRate;
      const nativeMaster = isNativePlayback && useNativeVideoAudio;
      if (Math.abs(v.playbackRate - baseRate) > 0.01 && nativeMaster) {
        v.playbackRate = baseRate;
      }
      // Jeśli playhead wykracza poza długość pliku wideo, zatrzymaj na ostatniej klatce
      if (dur > 0 && playheadSec >= dur - 0.05) {
        if (!v.paused) v.pause();
        return;
      }
      if (
        !v.seeking &&
        shouldResyncVideoElement({
          videoTimeSec: v.currentTime,
          targetTimeSec: clampedTarget,
          prevTargetTimeSec: prevTarget ?? undefined,
          nowMs,
          lastSeekMs: lastVideoSeekRef.current,
          isPlaying: true,
          isNativeMaster: nativeMaster,
          tier: resolvedQuality,
        })
      ) {
        lastVideoSeekRef.current = nowMs;
        v.playbackRate = baseRate;
        try {
          v.currentTime = clampedTarget;
        } catch {
          /* ignore */
        }
      } else if (!nativeMaster) {
        // The voice (Web Audio) is the clock: trim the picture's speed to keep lips on the words.
        const canTrim = !v.seeking && !v.paused && v.readyState >= 2;
        const want = canTrim ? videoRateForDrift(baseRate, v.currentTime - clampedTarget) : baseRate;
        if (Math.abs(v.playbackRate - want) > 0.002) v.playbackRate = want;
      }
      // iPhones load a film only after play(), so waiting here for its data would leave the picture black.
      if (v.paused) {
        v.play().catch(() => {});
      }
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.playbackRate - playbackRate) > 0.001) v.playbackRate = playbackRate;
      if (
        dur > 0 &&
        !v.seeking &&
        // Without any seek, phones show nothing until the film starts.
        (v.currentTime === 0 ||
          shouldResyncVideoElement({
            videoTimeSec: v.currentTime,
            targetTimeSec: clampedTarget,
            prevTargetTimeSec: prevTarget ?? undefined,
            nowMs,
            lastSeekMs: lastVideoSeekRef.current,
            isPlaying: false,
            isNativeMaster: true,
            tier: resolvedQuality,
          }))
      ) {
        lastVideoSeekRef.current = nowMs;
        try {
          v.currentTime = Math.max(0.001, clampedTarget);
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
    localVideoDuration, // the frame can be set only after the film has loaded
    useNativeVideoAudio,
    silent,
    isNativePlayback,
    resolvedQuality,
    anySolo,
    abOriginalMode,
    project.originalAudio.muted,
    project.originalAudio.solo,
    project.originalAudio.volume,
    project.masterGain,
  ]);

  // Measure stage container so the video frame and overlay ALWAYS keep exact aspect ratio (never stretched).
  useEffect(() => {
    const el = stageBoxRef.current;
    if (!el) return;
    const recompute = () => {
      const style = window.getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft || '0') + parseFloat(style.paddingRight || '0');
      const padY = parseFloat(style.paddingTop || '0') + parseFloat(style.paddingBottom || '0');
      const next = computeFittedStageSize(
        Math.max(0, el.clientWidth - padX),
        Math.max(0, el.clientHeight - padY),
        project.aspectRatio
      );
      setStageSize((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next
      );
    };
    recompute();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', recompute);
      return () => window.removeEventListener('resize', recompute);
    }
    const ro = new ResizeObserver(recompute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [project.aspectRatio]);

  const hasCanvasOverlay = Boolean(project.showSafeZones);
  const showOverlayCanvas =
    !(videoUrl || activeYtId) || (qualityCfg.allowOverlayCanvas && hasCanvasOverlay);

  // Draw composite frame (procedural stage OR optional lightweight safe-zone overlay)
  useEffect(() => {
    if ((videoUrl || activeYtId) && !showOverlayCanvas) return;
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

    if (videoUrl || activeYtId) {
      ctx.clearRect(0, 0, targetW, targetH);
    } else {
      drawProceduralStage(ctx, targetW, targetH, playheadSec, project, activeCue, activeChar);
    }

    if (project.showSafeZones) drawSafeZones(ctx, targetW, targetH);

    if (!videoUrl && !activeYtId) {
      drawSubtitleOverlay(ctx, targetW, targetH, activeCue, activeChar, project.subtitleStyle, project.showSpeakerInSubs);
    }
  }, [playheadSec, project, videoUrl, activeYtId, mediaVersion, showOverlayCanvas]);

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
    if (e.dataTransfer.files.length > 1) {
      onImportVideos([...e.dataTransfer.files]);
      return;
    }
    const file = e.dataTransfer.files?.[0];
    if (file && isSupportedMediaFile(file)) {
      onImportVideo(file);
    }
  };

  const activeCharForRec = selectedCue ? charMap.get(selectedCue.characterId) : undefined;
  const activeCueForSub = findActiveCue(project.cues, playheadSec);
  const activeCharForSub = activeCueForSub ? charMap.get(activeCueForSub.characterId) : undefined;
  const hasAnyAltText = project.cues.some((c) => Boolean(c.textAlt?.trim()));
  const subFontPx = Math.max(12, Math.min(24, Math.round(stageSize.height * 0.042)));
  const toggleShowEnSubtitle = () => {
    setShowEnSubtitle((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('haraka_preview_show_en_v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const renderCrispSubtitleOverlay = () => {
    if (project.subtitleStyle === 'none' || !activeCueForSub) return null;
    const text = (activeCueForSub.text || '').trim();
    if (!text) return null;
    const speaker = project.showSpeakerInSubs && activeCharForSub ? activeCharForSub.name : '';
    const alt = showEnSubtitle ? (activeCueForSub.textAlt || '').trim() : '';
    const accent = activeCharForSub?.color || '#f43f5e';

    // No backdrop-blur directly over 4K GPU-decoded <video> — prevents expensive compositor readbacks!
    const shadowCls = qualityCfg.allowShadows ? 'shadow-[0_8px_24px_rgba(0,0,0,0.6)]' : '';
    const styleBoxClass =
      project.subtitleStyle === 'shorts-pop'
        ? `rounded-xl border border-black/60 bg-[var(--bg-root)]/88 px-3.5 py-1.5 ${shadowCls}`
        : project.subtitleStyle === 'bubble'
        ? `rounded-2xl border border-overlay/25 bg-[var(--text-primary)] px-4 py-1.5 text-[var(--bg-canvas)] ${shadowCls}`
        : project.subtitleStyle === 'cinema'
        ? 'px-3 py-1 [text-shadow:0_2px_6px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,1)]'
        : `rounded-lg bg-black/84 px-3.5 py-1.5 ${shadowCls}`;

    const isBubble = project.subtitleStyle === 'bubble';
    const emotionTag = EMOTION_LABELS_PL[activeCueForSub.emotion] || '';
    const directionNote = (activeCueForSub.voiceNote || '').trim();
    const cueBadge = [emotionTag, directionNote].filter(Boolean).join(' · ');
    return (
      <div
        className="pointer-events-none absolute inset-x-0 bottom-[5.5%] flex flex-col items-center gap-1 px-[6%] text-center"
        aria-live="off"
      >
        {cueBadge && (
          <div className="max-w-[88%] truncate rounded-full border border-[var(--accent)]/45 bg-[var(--bg-root)]/92 px-2.5 py-0.5 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--accent-ink)]">
            {cueBadge}
          </div>
        )}
        <div className={`max-w-[92%] leading-snug ${styleBoxClass}`}>
          <p
            className={`font-semibold tracking-[-0.01em] ${
              isBubble ? 'text-[#080405]' : 'text-[var(--text-primary)]'
            }`}
            style={{ fontSize: `${subFontPx}px` }}
          >
            {speaker && (
              <span
                className="mr-1.5 font-extrabold uppercase tracking-[0.04em]"
                style={{
                  color: isBubble ? '#be123c' : accent,
                  fontSize: `${Math.max(10, Math.round(subFontPx * 0.84))}px`,
                }}
              >
                {speaker}:
              </span>
            )}
            <span>{text}</span>
          </p>
          {alt && (
            <p
              className={`mt-0.5 font-normal ${isBubble ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'}`}
              style={{ fontSize: `${Math.max(10, Math.round(subFontPx * 0.7))}px` }}
            >
              {alt}
            </p>
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={wrapRef} className="flex h-full min-h-0 flex-col bg-[var(--bg-root)]">
      {/* Minimalist Monitor Top Strip */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-overlay/[0.05] bg-[var(--bg-panel)]/80 px-3.5 text-[12px] backdrop-blur-xl">
        <div className="flex min-w-0 items-center gap-2">
          <Film className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          <span className="truncate font-medium text-[var(--text-primary)]">
            {project.video.fileName || (activeYtId ? project.video.youtubeTitle || `YouTube · ${activeYtId}` : 'Brak pliku wideo')}
          </span>
          <button
            onClick={() => fileInputRef.current?.click()}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${
              activeYtId
                ? 'bg-white text-[#080405] hover:brightness-95'
                : 'text-[var(--text-secondary)] hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]'
            }`}
            title={
              videoUrl
                ? 'Podmień lokalny plik wideo MP4 / WebM / MOV / MKV'
                : activeYtId
                ? 'Wgraj własny plik MP4 zamiast iframe z YouTube'
                : 'Wgraj lokalny plik wideo MP4 / WebM / MOV / MKV'
            }
            aria-label={videoUrl ? 'Zmień plik wideo' : 'Wgraj plik wideo'}
          >
            <Upload className={`h-3.5 w-3.5 ${activeYtId ? 'text-[#080405]' : ''}`} />
          </button>
          {!videoUrl && (
            <button
              onClick={() => setYtPickerOpen((o) => !o)}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-1 transition ${
                activeYtId
                  ? 'bg-emerald-400/15 text-emerald-300 ring-emerald-400/40'
                  : 'bg-overlay/[0.05] text-[var(--text-primary)] ring-overlay/[0.08] hover:bg-overlay/[0.1]'
              }`}
              title={activeYtId ? 'Zmień osadzony film z YouTube' : 'Osadź wyciszony film/zwiastun z YouTube'}
              aria-label={activeYtId ? 'Zmień film z YouTube' : 'Osadź film z YouTube'}
            >
              <Youtube className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            </button>
          )}
          {activeYtId && (
            <button
              onClick={handleToggleYtMute}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-1 transition ${
                activeYtMuted
                  ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/40'
                  : 'bg-amber-500/20 text-amber-200 ring-amber-400/45'
              }`}
              title={activeYtMuted ? 'YouTube wyciszony — kliknij, aby włączyć dźwięk' : 'YouTube gra — kliknij, aby wyciszyć'}
              aria-label="Przełącz wyciszenie dźwięku YouTube"
            >
              {activeYtMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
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
          {onAddTappedCue && (
            <button
              onClick={() => setTapperOpen((v) => !v)}
              className={`hidden h-7 shrink-0 items-center justify-center gap-1 rounded-full px-2 text-[12px] font-semibold ring-1 transition sm:inline-flex ${
                tapperOpen
                  ? 'bg-[var(--accent)] text-white ring-[var(--accent)]'
                  : 'bg-overlay/[0.05] text-[var(--text-primary)] ring-overlay/[0.08] hover:bg-overlay/[0.1]'
              }`}
              title="Ręcznie stukaj kwestie (klawisz T) w trakcie oglądania wideo"
              aria-label="Ręczne stukanie kwestii"
            >
              <Hand className="h-3.5 w-3.5" />
              {tapCount > 0 && <span className="font-mono-tabular">{tapCount}</span>}
            </button>
          )}
          <button
            onClick={onOpenAutoDub}
            className={`flex h-7 shrink-0 items-center justify-center gap-1 rounded-full px-2 text-[12px] font-semibold ring-1 transition ${
              pendingSubtitleCount > 0
                ? 'bg-emerald-500/20 text-emerald-200 ring-emerald-400/50 hover:bg-emerald-500/30'
                : 'bg-[var(--accent)]/18 text-[var(--accent-ink)] ring-[var(--accent)]/40 hover:bg-[var(--accent)]/30'
            }`}
            title="Auto-napisy PL: wykryj napisy lub wygeneruj z głosów postaci"
            aria-label="Auto-napisy PL"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {pendingSubtitleCount > 0 && <span className="font-mono-tabular">+{pendingSubtitleCount}</span>}
          </button>

          {/* Compact View Options Popover (EN, quality, YT A/B, remove video, aspect, subtitles, ADR, safe zones) */}
          <div className="relative" ref={viewMenuRef}>
            <button
              onClick={() => setViewMenuOpen((o) => !o)}
              className={`flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium ring-1 transition ${
                viewMenuOpen
                  ? 'bg-overlay/[0.1] text-[var(--text-primary)] ring-overlay/20'
                  : 'bg-overlay/[0.04] text-[var(--text-secondary)] ring-overlay/[0.07] hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]'
              }`}
              title="Opcje podglądu: proporcje, styl napisów, ADR, strefy"
              aria-label="Opcje podglądu"
            >
              <SlidersHorizontal className="h-3 w-3 text-[var(--accent-text)]" />
              <span className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">{project.aspectRatio}</span>
            </button>

            {viewMenuOpen && (
              <div className="surface-glass animate-fade-up absolute top-full right-0 z-30 mt-2 w-60 space-y-3 rounded-2xl p-3 text-xs shadow-[0_20px_50px_rgba(0,0,0,0.65)]">
                <div>
                  <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Proporcje kadru
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-black/35 p-0.5 ring-1 ring-overlay/[0.06]">
                    {(['16:9', '9:16'] as const).map((r) => (
                      <button
                        key={r}
                        onClick={() => onUpdateProject({ aspectRatio: r })}
                        className={`rounded-md py-1 text-[12px] font-semibold transition ${
                          project.aspectRatio === r ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Dopasowanie wideo
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-black/35 p-0.5 ring-1 ring-overlay/[0.06]">
                    {([
                      { id: 'contain', label: 'Dopasuj (cały)' },
                      { id: 'cover', label: 'Wypełnij kadr' },
                    ] as const).map((m) => {
                      const active = (project.video.fitMode ?? 'contain') === m.id;
                      return (
                        <button
                          key={m.id}
                          onClick={() =>
                            onUpdateProject({ video: { ...project.video, fitMode: m.id } })
                          }
                          className={`rounded-md py-1 text-[12px] font-semibold transition ${
                            active ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center gap-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    <Subtitles className="h-3 w-3" /> Styl napisów
                  </div>
                  <select
                    value={project.subtitleStyle}
                    onChange={(e) => onUpdateProject({ subtitleStyle: e.target.value as SubtitleStyle })}
                    className="w-full rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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
                    onClick={() => onUpdateProject({ showSafeZones: !project.showSafeZones })}
                    className={`rounded-lg py-1.5 text-[12px] font-medium ring-1 transition ${
                      project.showSafeZones
                        ? 'bg-[var(--accent)]/22 text-[var(--accent-ink)] ring-[var(--accent)]/45'
                        : 'bg-overlay/[0.03] text-[var(--text-secondary)] ring-overlay/[0.07] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Strefy kadru
                  </button>
                </div>
                {onToggleAdrCountIn && (
                  <button
                    onClick={onToggleAdrCountIn}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[12px] font-medium ring-1 transition ${
                      adrCountInEnabled
                        ? 'bg-[var(--accent)]/22 text-[var(--accent-ink)] ring-[var(--accent)]/45'
                        : 'bg-overlay/[0.03] text-[var(--text-secondary)] ring-overlay/[0.07] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>Odliczanie ADR (3-2-1)</span>
                    <span className="text-[12px] font-bold">{adrCountInEnabled ? 'WŁ.' : 'WYŁ.'}</span>
                  </button>
                )}
                {(hasAnyAltText || videoUrl || activeYtId) && (
                  <div className="space-y-1.5 border-t border-overlay/[0.08] pt-2.5">
                    <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Źródło & Jakość
                    </div>
                    {hasAnyAltText && (
                      <button
                        type="button"
                        onClick={toggleShowEnSubtitle}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[12px] font-medium ring-1 transition ${
                          showEnSubtitle
                            ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)] ring-white'
                            : 'bg-overlay/[0.03] text-[var(--text-secondary)] ring-overlay/[0.07] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span>Napisy dwujęzyczne (PL + EN)</span>
                        <span className="text-[12px] font-bold">{showEnSubtitle ? 'WŁ.' : 'WYŁ.'}</span>
                      </button>
                    )}
                    {videoUrl && (
                      <button
                        type="button"
                        onClick={cycleQualityMode}
                        className="flex w-full items-center justify-between rounded-lg bg-overlay/[0.04] px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-primary)] ring-1 ring-overlay/[0.08] hover:bg-overlay/[0.09]"
                      >
                        <span>Jakość podglądu</span>
                        <span className="text-[12px] font-bold text-emerald-400">
                          {qualityMode === 'auto' ? `Auto · ${qualityCfg.label}` : qualityCfg.label}
                          {liveFps !== null ? ` (${liveFps})` : ''}
                        </span>
                      </button>
                    )}
                    {onToggleAbOriginal && (videoUrl || activeYtId) && (
                      <button
                        type="button"
                        onClick={onToggleAbOriginal}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[12px] font-medium ring-1 transition ${
                          abOriginalMode
                            ? 'bg-amber-500 text-[#080405] ring-amber-300'
                            : 'bg-overlay/[0.03] text-[var(--text-secondary)] ring-overlay/[0.07] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span>Odsłuch (O)</span>
                        <span className="text-[12px] font-bold">{abOriginalMode ? 'Oryginał' : 'Dubbing'}</span>
                      </button>
                    )}
                    {(videoUrl || activeYtId) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (videoUrl) onRemoveVideo();
                          else handleRemoveYouTube();
                          setViewMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-rose-300 ring-1 ring-rose-500/25 hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{videoUrl ? 'Usuń lokalny plik MP4' : 'Odłącz film YouTube'}</span>
                      </button>
                    )}
                  </div>
                )}
                <div className="border-t border-overlay/[0.08] pt-2.5">
                  <div className="mb-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Link do MP4 dla ekipy
                  </div>
                  <form
                    className="flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = normalizeSharedSourceUrl(sharedLinkDraft);
                      onUpdateProject({
                        video: { ...project.video, sharedSourceUrl: clean },
                      });
                    }}
                  >
                    <input
                      value={sharedLinkDraft}
                      onChange={(e) => setSharedLinkDraft(e.target.value)}
                      placeholder="https://drive.google.com/…"
                      className="min-w-0 flex-1 rounded-lg border border-overlay/[0.08] bg-[var(--bg-panel)] px-2 py-1 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-overlay/[0.1] px-2 py-1 text-[12px] font-bold text-[var(--text-primary)] hover:bg-overlay/[0.2]"
                      title="Zapisz link w projekcie (synchronizuje się w pokoju)"
                    >
                      OK
                    </button>
                  </form>
                  {project.video.sharedSourceUrl && (
                    <a
                      href={project.video.sharedSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-300 hover:underline"
                    >
                      <Link2 className="h-3 w-3" /> Otwórz plik ekipy ↗
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          {onToggleInspector && (
            <button
              onClick={onToggleInspector}
              className="hidden rounded-md p-1 text-[var(--text-secondary)] transition hover:bg-overlay/[0.08] hover:text-[var(--text-primary)] lg:inline-flex"
              title={inspectorOpen ? 'Zwiń prawy Inspektor (tryb Focus)' : 'Rozwiń prawy Inspektor'}
              aria-label={inspectorOpen ? 'Zwiń Inspektor' : 'Rozwiń Inspektor'}
            >
              {inspectorOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
            </button>
          )}

          {onOpenMobileInspector && (
            <button
              type="button"
              onClick={onOpenMobileInspector}
              className="flex h-7 items-center rounded-full bg-overlay/[0.08] px-2.5 text-[12px] font-semibold text-[var(--text-primary)] lg:hidden"
            >
              Kwestia
            </button>
          )}

          <button
            onClick={toggleFullscreen}
            className="rounded-md p-1 text-[var(--text-secondary)] transition hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]"
            title="Pełny ekran (F)"
            aria-label="Pełny ekran"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Canvas Stage */}
      <div
        ref={stageBoxRef}
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-1.5 sm:p-2 ${
          dragOver ? 'ring-2 ring-inset ring-[var(--accent)] bg-[var(--accent)]/10' : 'bg-studio-dots'
        }`}
        onContextMenu={(e) => {
          e.preventDefault();
          setStageCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        {mismatchReport.hasMismatch && (
          <div className="pointer-events-auto absolute top-11 left-3 right-3 z-40 rounded-lg border border-amber-400/55 bg-amber-950/90 px-3 py-1.5 text-[12px] font-medium text-amber-100 shadow-lg backdrop-blur-sm">
            <strong className="mr-1.5 text-amber-300">Uwaga (rozjazd MP4):</strong>
            {mismatchReport.reasons.join(' ')}
          </div>
        )}

        {activeYtId ? (
          <div
            style={{ width: `${stageSize.width}px`, height: `${stageSize.height}px` }}
            className="relative shrink-0 overflow-hidden rounded-xl bg-[var(--bg-root)] shadow-[0_24px_70px_-16px_rgba(0,0,0,0.85)] ring-1 ring-emerald-400/30"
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
            {showOverlayCanvas && (
              <canvas
                ref={canvasRef}
                onClick={onTogglePlay}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
            )}
            {renderCrispSubtitleOverlay()}
            {abOriginalMode && !isRecording && (
              <div className="pointer-events-none absolute top-3 right-3 rounded-full bg-amber-500/90 px-2.5 py-1 text-[12px] font-bold text-[#080405] ring-1 ring-amber-200/70">
                Odsłuch oryginału
              </div>
            )}
            {activeYtMuted && !isPlaying && !isRecording && (
              <div className="pointer-events-none absolute top-3 right-3 rounded-full bg-black/82 px-2.5 py-1 text-[12px] font-bold text-emerald-300 ring-1 ring-emerald-400/40">
                Wyciszony pod dubbing · kliknij Play lub Nagraj
              </div>
            )}
          </div>
        ) : videoUrl ? (
          <div
            onClick={onTogglePlay}
            style={{ width: `${stageSize.width}px`, height: `${stageSize.height}px` }}
            className="relative shrink-0 cursor-pointer overflow-hidden rounded-xl bg-[var(--bg-root)] shadow-[0_24px_70px_-16px_rgba(0,0,0,0.85)] ring-1 ring-overlay/[0.1]"
          >
            <video
              ref={videoRef}
              src={videoUrl}
              playsInline
              preload="auto"
              data-picture
              onError={onVideoError}
              className={`block h-full w-full will-change-transform ${(project.video.fitMode ?? 'contain') === 'cover' ? 'object-cover' : 'object-contain'}`}
            />
            {showOverlayCanvas && (
              <canvas
                ref={canvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
            )}
            {renderCrispSubtitleOverlay()}
            {abOriginalMode && !isRecording && (
              <div className="pointer-events-none absolute top-3 right-3 rounded-full bg-amber-500/90 px-2.5 py-1 text-[12px] font-bold text-[#080405] ring-1 ring-amber-200/70">
                Odsłuch oryginału
              </div>
            )}
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            onClick={onTogglePlay}
            style={{ width: `${stageSize.width}px`, height: `${stageSize.height}px` }}
            className="shrink-0 cursor-pointer rounded-xl bg-[var(--bg-root)] shadow-[0_24px_70px_-16px_rgba(0,0,0,0.85)] ring-1 ring-overlay/[0.1]"
          />
        )}

        {/* Quick YouTube Link Popover from Top Strip */}
        {ytPickerOpen && (
          <div className="surface-glass absolute top-3 left-3 z-30 w-[min(92vw,360px)] rounded-2xl p-3.5 shadow-2xl">
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-[var(--text-primary)]">
              <span className="flex items-center gap-1.5">
                <Youtube className="h-4 w-4 text-[var(--accent-text)]" /> Podgląd YouTube (wyciszony)
              </span>
              <button
                onClick={() => setYtPickerOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                ×
              </button>
            </div>
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {STUDIO_YOUTUBE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleAttachYouTube(preset.id, preset.label)}
                  className="rounded-lg border border-emerald-400/35 bg-emerald-400/10 px-2 py-1 text-[12px] font-bold text-emerald-200 hover:bg-emerald-400/20"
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
                className="min-w-0 flex-1 rounded-lg border border-overlay/[0.1] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!extractYouTubeVideoId(ytInput)}
                className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[12px] font-bold text-[#091512] disabled:opacity-40"
              >
                Osadź
              </button>
            </form>
          </div>
        )}

        {!videoUrl && !activeYtId && !isPlaying && !isRecording && !dragOver && (
          <div className="absolute inset-0 overflow-y-auto bg-black/55 p-3">
            <div className="flex min-h-full items-center justify-center">
              <div className="flex w-full max-w-sm flex-col items-stretch gap-3 rounded-2xl bg-[var(--bg-panel)] p-5 text-center">
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">Dodaj wideo do odcinka</h2>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-base font-semibold text-white hover:bg-[var(--accent-hover)]"
                >
                  <Upload className="h-5 w-5" /> Wgraj wideo
                </button>
                {project.video.sharedSourceUrl && (
                  <a href={project.video.sharedSourceUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 text-sm font-semibold text-[var(--accent-text)] underline">
                    <Link2 className="h-4 w-4" /> Pobierz wspólny plik ekipy
                  </a>
                )}
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleAttachYouTube(ytInput);
                  }}
                >
                  <input
                    value={ytInput}
                    onChange={(e) => setYtInput(e.target.value)}
                    placeholder="Wklej YouTube"
                    aria-label="Link do filmu na YouTube"
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-overlay/15 bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <button type="submit" disabled={!extractYouTubeVideoId(ytInput)} className="rounded-xl border border-overlay/20 px-4 text-sm font-semibold text-[var(--text-primary)] disabled:opacity-40">
                    Otwórz
                  </button>
                </form>
                <details className="text-sm">
                  <summary className="cursor-pointer py-1 font-medium text-[var(--text-secondary)]">Przykłady</summary>
                  <div className="flex flex-wrap justify-center gap-2 pt-2">
                    {STUDIO_YOUTUBE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleAttachYouTube(preset.id, preset.label)}
                        className="rounded-full border border-overlay/15 px-3 py-1.5 text-[12px] text-[var(--text-primary)] hover:bg-overlay/10"
                      >
                        {preset.shortLabel}
                      </button>
                    ))}
                  </div>
                </details>
              </div>
            </div>
          </div>
        )}

        {/* ADR Count-in Overlay (3 · 2 · 1) */}
        {adrCountdown !== null && adrCountdown > 0 && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/35 backdrop-blur-[2px]">
            <div className="flex flex-col items-center gap-2">
              <div className="font-display flex h-28 w-28 items-center justify-center rounded-full bg-[var(--accent)]/90 text-6xl font-extrabold text-[var(--text-primary)] shadow-[0_0_60px_rgba(0,0,0,0.55)] ring-4 ring-overlay/50">
                {adrCountdown}
              </div>
              <span className="rounded-full bg-black/75 px-3 py-1 text-xs font-bold tracking-wider uppercase text-[var(--accent-ink)]">
                Przygotuj się…
              </span>
            </div>
          </div>
        )}

        {/* Active Recording Overlay HUD */}
        {isRecording && (
          <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2 rounded-full bg-[var(--bg-elevated)]/90 px-3 py-1 text-xs font-bold text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/60 shadow-lg backdrop-blur">
            <span className="animate-rec h-2.5 w-2.5 rounded-full bg-[var(--accent-hover)]" />
            <span>REC {recSec.toFixed(1)}s</span>
            {activeCharForRec && <span className="text-[var(--text-primary)]">· {activeCharForRec.name}</span>}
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
              <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--accent-ink)]">Postać:</span>
              {project.characters.length === 0 ? (
                <span className="text-[12px] text-[var(--text-secondary)]">Dodaj postać w Obsadzie lub wybierz serial z obsadą.</span>
              ) : (
                project.characters.slice(0, 8).map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setTapCharId(ch.id)}
                    className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-bold transition ${
                      tapCharId === ch.id
                        ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)] ring-1 ring-white'
                        : 'bg-overlay/[0.06] text-[var(--text-primary)] hover:bg-overlay/[0.12]'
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
                    ? 'animate-pulse bg-emerald-500 text-[#08150f]'
                    : 'bg-[var(--accent)] text-white hover:brightness-110'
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
                  className="rounded-lg bg-overlay/[0.08] px-2 py-1 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-overlay/[0.14]"
                >
                  Anuluj
                </button>
              )}
            </div>
          </div>
        )}

        {dragOver && (
          <div
            className="absolute inset-3 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-panel)]/92 text-center backdrop-blur"
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
          >
            <div className="pointer-events-none px-4">
              <Upload className="mx-auto mb-2 h-9 w-9 text-[var(--accent-text)]" />
              <div className="text-base font-bold text-[var(--text-primary)]">
                {activeYtId ? 'Upuść MP4, aby zastąpić YouTube' : 'Upuść plik wideo tutaj'}
              </div>
              <div className="mt-1 text-xs text-[var(--text-secondary)]">
                MP4, WebM, MOV, MKV — od razu załaduje się na podgląd i oś czasu
              </div>
            </div>
          </div>
        )}

        {/* Stage Right-Click Context Menu */}
        {stageCtxMenu && (() => {
          const pos = clampMenuPosition(
            stageCtxMenu.x,
            stageCtxMenu.y,
            230,
            340,
            typeof window !== 'undefined' ? window.innerWidth : 1280,
            typeof window !== 'undefined' ? window.innerHeight : 720,
          );
          const fitMode = project.video.fitMode ?? 'contain';
          return (
            <div
              className="fixed z-[95] w-[230px] rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)]/98 p-1 text-xs shadow-2xl backdrop-blur"
              style={{ left: pos.left, top: pos.top }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => {
                  onTogglePlay();
                  setStageCtxMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <span className="flex items-center gap-2">
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {isPlaying ? 'Pauza' : 'Odtwórz'}
                </span>
                <span className="text-[12px] text-[var(--text-muted)]">Spacja</span>
              </button>
              <button
                onClick={() => {
                  onToggleRecord();
                  setStageCtxMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--accent-ink)] hover:bg-[var(--accent)]/20"
              >
                <span className="flex items-center gap-2">
                  <Mic className="h-3.5 w-3.5" />
                  {isRecording ? 'Zatrzymaj nagrywanie' : 'Nagraj dubel'}
                </span>
                <span className="text-[12px] text-[var(--text-muted)]">R</span>
              </button>
              <div className="my-1 h-px bg-overlay/[0.07]" />
              {onAddCueHere && (
                <button
                  onClick={() => {
                    onAddCueHere(playheadSec);
                    setStageCtxMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <span className="flex items-center gap-2">
                    <Plus className="h-3.5 w-3.5 text-[var(--text-primary)]" /> Dodaj kwestię tutaj
                  </span>
                  <span className="text-[12px] text-[var(--text-muted)]">N</span>
                </button>
              )}
              {onSplitCueAtPlayhead && (
                <button
                  onClick={() => {
                    onSplitCueAtPlayhead();
                    setStageCtxMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <span className="flex items-center gap-2">
                    <Scissors className="h-3.5 w-3.5" /> Podziel na kursorze
                  </span>
                  <span className="text-[12px] text-[var(--text-muted)]">Ctrl+B</span>
                </button>
              )}
              {onAddMarkerHere && (
                <button
                  onClick={() => {
                    onAddMarkerHere(playheadSec);
                    setStageCtxMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <span className="flex items-center gap-2">
                    <Flag className="h-3.5 w-3.5 text-[var(--text-primary)]" /> Dodaj znacznik
                  </span>
                  <span className="text-[12px] text-[var(--text-muted)]">M</span>
                </button>
              )}
              <div className="my-1 h-px bg-overlay/[0.07]" />
              <button
                onClick={() => {
                  fileInputRef.current?.click();
                  setStageCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Upload className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                {videoUrl ? 'Zmień plik MP4…' : 'Wgraj plik MP4…'}
              </button>
              <button
                onClick={() => {
                  onUpdateProject({
                    video: { ...project.video, fitMode: fitMode === 'contain' ? 'cover' : 'contain' },
                  });
                  setStageCtxMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <span>Kadr: {fitMode === 'contain' ? 'Dopasuj (cały)' : 'Wypełnij'}</span>
                <span className="text-[12px] text-[var(--accent-text)]">Zmień</span>
              </button>
              {onToggleAbOriginal && (
                <button
                  onClick={() => {
                    onToggleAbOriginal();
                    setStageCtxMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <span className="flex items-center gap-2">
                    {abOriginalMode ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                    {abOriginalMode ? 'Słuchaj dubbingu' : 'Słuchaj oryginału'}
                  </span>
                  <span className="text-[12px] text-[var(--text-muted)]">O</span>
                </button>
              )}
              <button
                onClick={() => {
                  onToggleOrigMute();
                  setStageCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {project.originalAudio.muted ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                {project.originalAudio.muted ? 'Odcisz oryginał w miksie' : 'Wycisz oryginał w miksie'}
              </button>
              <button
                onClick={() => {
                  toggleFullscreen();
                  setStageCtxMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <span className="flex items-center gap-2">
                  {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  {isFullscreen ? 'Wyjdź z pełnego ekranu' : 'Pełny ekran'}
                </span>
                <span className="text-[12px] text-[var(--text-muted)]">F</span>
              </button>
            </div>
          );
        })()}
      </div>

      {/* Minimal Transport Bar */}
      {/* Floating Glass Pill Transport Dock (VisionOS / Frame.io style) */}
      <div className="flex shrink-0 items-center justify-center bg-[var(--bg-root)] px-3 py-2">
        <div className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-overlay/[0.09] bg-[var(--bg-panel)]/90 px-2.5 py-1.5 shadow-[0_16px_42px_-12px_rgba(0,0,0,0.85)] backdrop-blur-2xl sm:gap-1.5 sm:px-3.5">
          {/* Timecode inside pill */}
          <div className="font-mono-tabular mr-1 hidden whitespace-nowrap rounded-full bg-overlay/[0.04] px-2.5 py-1 text-[12px] font-medium sm:block">
            <span className="text-[var(--text-primary)]">{formatTimecode(playheadSec, project.fps)}</span>
            <span className="mx-1 text-white/20">/</span>
            <span className="text-[var(--text-muted)]">{formatTimecode(totalDurationSec, project.fps)}</span>
          </div>

          <button
            onClick={() => onJumpCue(-1)}
            className="rounded-full p-1.5 text-[var(--text-secondary)] transition hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]"
            title="Poprzednia kwestia (←)"
            aria-label="Poprzednia kwestia"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onStepFrame(-1)}
            className="hidden rounded-full p-1.5 text-[var(--text-muted)] transition hover:bg-overlay/[0.08] hover:text-[var(--text-primary)] sm:inline-flex"
            title="−1 klatka (Shift+←)"
            aria-label="Poprzednia klatka"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={onTogglePlay}
            className="mx-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-[0_8px_24px_-6px_rgba(182,67,76,0.85)] transition hover:scale-105 hover:bg-[var(--accent)] active:scale-95"
            title={isBuffering ? 'Przygotowywanie audio…' : 'Odtwórz / pauza (Spacja)'}
            aria-label={isBuffering ? 'Ładowanie audio' : isPlaying ? 'Pauza' : 'Odtwórz'}
          >
            {isBuffering ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </button>

          <button
            onClick={() => onStepFrame(1)}
            className="hidden rounded-full p-1.5 text-[var(--text-muted)] transition hover:bg-overlay/[0.08] hover:text-[var(--text-primary)] sm:inline-flex"
            title="+1 klatka (Shift+→)"
            aria-label="Następna klatka"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onJumpCue(1)}
            className="rounded-full p-1.5 text-[var(--text-secondary)] transition hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]"
            title="Następna kwestia (→)"
            aria-label="Następna kwestia"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={onToggleLoop}
            className={`rounded-full p-1.5 transition ${
              loopCue
                ? 'bg-[var(--accent)]/20 text-[var(--accent-text)]'
                : 'text-[var(--text-muted)] hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]'
            }`}
            title="Zapętlaj aktywną kwestię (ADR Loop — L)"
            aria-label="Zapętlaj kwestię"
          >
            <Repeat className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-overlay/[0.1]" />

          <button
            onClick={onToggleRecord}
            className={`flex h-8 items-center justify-center rounded-full text-[12px] font-semibold transition ${
              isRecording
                ? 'gap-1.5 bg-[var(--accent-hover)] px-3 text-white shadow-[0_0_22px_rgba(244,63,94,0.55)]'
                : 'w-8 bg-[var(--accent-hover)]/15 text-[var(--accent-text)] hover:bg-[var(--accent-hover)]/28'
            }`}
            title={isRecording ? 'Zatrzymaj nagrywanie (R)' : 'Nagraj dubel do aktywnej kwestii (R)'}
            aria-label={isRecording ? 'Zatrzymaj nagrywanie' : 'Nagraj dubel'}
          >
            {isRecording ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                <span className="font-mono-tabular">{recSec.toFixed(1)}s</span>
              </>
            ) : (
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent-hover)]" />
            )}
          </button>

          <select
            value={playbackRate}
            onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
            className="hidden rounded-full bg-overlay/[0.05] px-2 py-1 text-[12px] font-medium text-[var(--text-primary)] transition hover:bg-overlay/[0.1] focus:outline-none sm:block"
            aria-label="Prędkość odtwarzania"
          >
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
              <option key={r} value={r} className="bg-[var(--bg-panel)]">
                {r}×
              </option>
            ))}
          </select>

          {onToggleAbOriginal && (
            <div className="mx-0.5 flex rounded-full bg-overlay/[0.06] p-0.5" role="group" aria-label="Odsłuch">
              <button
                type="button"
                onClick={() => {
                  if (abOriginalMode) onToggleAbOriginal();
                }}
                aria-pressed={!abOriginalMode}
                aria-label="Odsłuch: dubbing"
                title="Słuchaj dubbingu (O)"
                className={`rounded-full px-2 py-1 text-[12px] font-bold transition ${
                  abOriginalMode
                    ? 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    : 'bg-[var(--accent)] text-white shadow-[0_6px_16px_-8px_rgba(182,67,76,0.9)]'
                }`}
              >
                Dubbing
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!abOriginalMode) onToggleAbOriginal();
                }}
                aria-pressed={abOriginalMode}
                aria-label="Odsłuch: oryginał"
                title="Słuchaj oryginału filmu (O)"
                className={`rounded-full px-2 py-1 text-[12px] font-bold transition ${
                  abOriginalMode
                    ? 'bg-amber-500 text-[#080405] shadow-[0_6px_16px_-8px_rgba(245,158,11,0.85)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Oryginał
              </button>
            </div>
          )}
          <button
            onClick={onToggleOrigMute}
            className={`rounded-full p-1.5 transition ${
              project.originalAudio.muted
                ? 'bg-rose-500/18 text-rose-300'
                : 'text-[var(--text-secondary)] hover:bg-overlay/[0.08] hover:text-[var(--text-primary)]'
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

export const StageMonitor = React.memo(StageMonitorInner);

