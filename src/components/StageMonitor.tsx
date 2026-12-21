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
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { DubCharacter, DubCue, DubbingProject, SubtitleStyle } from '../types/dubbing';
import {
  drawAdrStreamerBar,
  drawProceduralStage,
  drawSafeZones,
  drawSubtitleOverlay,
  findActiveCue,
  findUpcomingCue,
} from '../lib/stageRenderer';
import { formatTimecode } from '../lib/timecode';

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
  inspectorOpen = true,
  onToggleInspector,
  adrCountInEnabled = true,
  onToggleAdrCountIn,
  adrCountdown = null,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);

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
    } else {
      drawProceduralStage(ctx, targetW, targetH, playheadSec, project, activeCue, activeChar);
    }

    if (project.showSafeZones) drawSafeZones(ctx, targetW, targetH);

    if (project.showAdrStreamer && (isPlaying || isRecording)) {
      const upcoming = findUpcomingCue(project.cues, playheadSec, 2.0);
      if (upcoming) drawAdrStreamerBar(ctx, targetW, targetH, upcoming, charMap.get(upcoming.cue.characterId));
    }

    drawSubtitleOverlay(ctx, targetW, targetH, activeCue, activeChar, project.subtitleStyle, project.showSpeakerInSubs);
  }, [playheadSec, project, videoUrl, isPlaying, isRecording, mediaVersion]);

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
            {project.video.fileName || 'Brak pliku wideo'}
          </span>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="shrink-0 rounded-md bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#f0dede] ring-1 ring-white/[0.08] transition hover:bg-white/[0.1] hover:text-white"
          >
            <Upload className="mr-1 inline h-3 w-3 text-[#e35b64]" />
            Wgraj
          </button>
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
        <canvas
          ref={canvasRef}
          onClick={onTogglePlay}
          className={`max-h-full max-w-full cursor-pointer rounded-2xl bg-[#070405] shadow-[0_24px_70px_-16px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.08] ${
            project.aspectRatio === '9:16' ? 'aspect-[9/16] h-full w-auto' : 'aspect-video w-auto'
          }`}
        />

        {/* Sleek Empty-State Dropzone Card when no video is loaded and paused */}
        {!videoUrl && !isPlaying && !isRecording && !dragOver && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div className="surface-glass pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-3xl p-6 text-center shadow-[0_24px_70px_-12px_rgba(0,0,0,0.8)]">
              <img
                src="./haraka-logo.jpg"
                alt="Haraka Studio"
                className="h-14 w-14 rounded-full object-cover ring-1 ring-white/20 shadow-[0_0_32px_rgba(201,59,68,0.5)]"
              />
              <div>
                <h2 className="font-display text-base font-bold text-[#f6eeee]">Wrzuć wideo lub audio</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#bda0a5]">
                  Upuść plik MP4, WebM, MOV lub MP3 albo zacznij od razu od Auto-napisów PL.
                </p>
              </div>
              <div className="flex w-full flex-wrap justify-center gap-2 pt-1">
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
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#28131a] hover:text-white"
            title="Poprzednia kwestia (←)"
            aria-label="Poprzednia kwestia"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            onClick={() => onStepFrame(-1)}
            className="hidden rounded-lg p-1.5 text-slate-400 hover:bg-[#28131a] hover:text-white sm:inline-flex"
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
            className="hidden rounded-lg p-1.5 text-slate-400 hover:bg-[#28131a] hover:text-white sm:inline-flex"
            title="+1 klatka (Shift+→)"
            aria-label="Następna klatka"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => onJumpCue(1)}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#28131a] hover:text-white"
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
                : 'border-transparent text-slate-400 hover:bg-[#28131a] hover:text-white'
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
            <span className="mx-1.5 text-slate-600">/</span>
            <span className="text-slate-400">{formatTimecode(totalDurationSec, project.fps)}</span>
          </div>

          <select
            value={playbackRate}
            onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
            className="hidden rounded-lg border border-white/[0.06] bg-[#161b24] px-1.5 py-1 text-[11px] font-medium text-slate-200 focus:border-[#e35b64] focus:outline-none sm:block"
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
                : 'border-white/[0.06] text-slate-300 hover:bg-[#28131a]'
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
