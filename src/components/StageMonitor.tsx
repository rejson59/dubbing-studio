import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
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
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);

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
    <div ref={wrapRef} className="flex h-full min-h-0 flex-col bg-[#0b0d12]">
      {/* Monitor top strip */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#1f2533] bg-[#101319] px-3 py-1.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-2">
          <Film className="h-3.5 w-3.5 shrink-0 text-[#00d8ff]" />
          <span className="truncate font-medium text-slate-300">
            {project.video.fileName || 'Brak pliku wideo'}
          </span>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="shrink-0 rounded-md border border-[#2a3142] bg-[#181d27] px-2 py-0.5 text-[10px] font-semibold text-[#00d8ff] hover:border-[#00d8ff]/60"
          >
            <Upload className="mr-1 inline h-3 w-3" />
            Wgraj wideo / audio
          </button>
          <button
            onClick={onOpenAutoDub}
            className="shrink-0 rounded-md border border-[#ffe600]/45 bg-[#ffe600]/12 px-2 py-0.5 text-[10px] font-bold text-[#ffe600] hover:bg-[#ffe600]/22"
            title="Wykryj napisy lub wygeneruj je z głosów postaci i przetłumacz na polski"
          >
            <Sparkles className="mr-1 inline h-3 w-3" />
            Auto-napisy PL
          </button>
          {videoUrl && (
            <button
              onClick={onRemoveVideo}
              className="rounded p-0.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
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
          {/* Aspect ratio */}
          <div className="flex rounded-md border border-[#252c3b] bg-[#0b0d12] p-0.5">
            {(['16:9', '9:16'] as const).map((r) => (
              <button
                key={r}
                onClick={() => onUpdateProject({ aspectRatio: r })}
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  project.aspectRatio === r ? 'bg-[#ffe600] text-[#0e1014]' : 'text-slate-400 hover:text-white'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          {/* Subtitle style */}
          <div className="hidden items-center gap-1 md:flex">
            <Subtitles className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={project.subtitleStyle}
              onChange={(e) => onUpdateProject({ subtitleStyle: e.target.value as SubtitleStyle })}
              className="rounded-md border border-[#252c3b] bg-[#161a24] px-1.5 py-0.5 text-[10px] text-slate-200 focus:border-[#ffe600] focus:outline-none"
              aria-label="Styl napisów"
            >
              {SUB_STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={() => onUpdateProject({ showAdrStreamer: !project.showAdrStreamer })}
            className={`hidden rounded-md border px-1.5 py-0.5 text-[10px] font-semibold lg:inline-flex ${
              project.showAdrStreamer
                ? 'border-[#ffe600]/50 bg-[#ffe600]/12 text-[#ffe600]'
                : 'border-[#252c3b] text-slate-400 hover:text-white'
            }`}
            title="Pasek odliczania ADR przed wejściem kwestii"
          >
            ADR
          </button>

          <button
            onClick={() => onUpdateProject({ showSafeZones: !project.showSafeZones })}
            className={`hidden rounded-md border px-1.5 py-0.5 text-[10px] font-semibold lg:inline-flex ${
              project.showSafeZones
                ? 'border-[#00d8ff]/50 bg-[#00d8ff]/12 text-[#00d8ff]'
                : 'border-[#252c3b] text-slate-400 hover:text-white'
            }`}
            title="Bezpieczne strefy kadru"
          >
            Strefy
          </button>

          <button
            onClick={toggleFullscreen}
            className="rounded p-1 text-slate-400 hover:bg-[#1a1f2b] hover:text-white"
            title="Pełny ekran (F)"
            aria-label="Pełny ekran"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Canvas Stage */}
      <div
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2 sm:p-3 ${
          dragOver ? 'ring-2 ring-inset ring-[#00d8ff] bg-[#00d8ff]/5' : 'bg-studio-dots'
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
          className={`max-h-full max-w-full cursor-pointer rounded-xl border border-[#2a3142] bg-[#090b10] shadow-2xl ${
            project.aspectRatio === '9:16' ? 'aspect-[9/16] h-full w-auto' : 'aspect-video w-auto'
          }`}
        />

        {/* Active Recording Overlay HUD */}
        {isRecording && (
          <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2 rounded-full border border-[#ff3d1f] bg-[#1a0a08]/90 px-3 py-1 text-xs font-bold text-[#ff8672] shadow-lg backdrop-blur">
            <span className="animate-rec h-2.5 w-2.5 rounded-full bg-[#ff3d1f]" />
            <span>REC {recSec.toFixed(1)}s</span>
            {activeCharForRec && <span className="text-slate-300">· {activeCharForRec.name}</span>}
            <div className="ml-1 h-2 w-16 overflow-hidden rounded-full bg-black/50">
              <div
                className="h-full rounded-full transition-all duration-75"
                style={{
                  width: `${Math.min(100, Math.round(micLevel * 140))}%`,
                  backgroundColor: micLevel > 0.85 ? '#ff3d1f' : '#22c55e',
                }}
              />
            </div>
          </div>
        )}

        {dragOver && (
          <div className="pointer-events-none absolute inset-4 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#00d8ff] bg-[#0b1520]/85 text-center">
            <div>
              <Upload className="mx-auto mb-2 h-8 w-8 text-[#00d8ff]" />
              <div className="text-sm font-bold text-white">Upuść plik wideo tutaj</div>
              <div className="text-xs text-slate-400">MP4, WebM, MOV — ścieżka audio wyodrębni się automatycznie</div>
            </div>
          </div>
        )}
      </div>

      {/* Transport Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#222938] bg-[#11151d] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onJumpCue(-1)}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#1e2433] hover:text-white"
            title="Poprzednia kwestia (←)"
            aria-label="Poprzednia kwestia"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            onClick={() => onStepFrame(-1)}
            className="hidden rounded-lg p-1.5 text-slate-400 hover:bg-[#1e2433] hover:text-white sm:inline-flex"
            title="−1 klatka (Shift+←)"
            aria-label="Poprzednia klatka"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            onClick={onTogglePlay}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ffe600] text-[#0e1014] shadow hover:brightness-105 active:scale-95"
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
            className="hidden rounded-lg p-1.5 text-slate-400 hover:bg-[#1e2433] hover:text-white sm:inline-flex"
            title="+1 klatka (Shift+→)"
            aria-label="Następna klatka"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => onJumpCue(1)}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#1e2433] hover:text-white"
            title="Następna kwestia (→)"
            aria-label="Następna kwestia"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          <button
            onClick={onToggleLoop}
            className={`ml-1 rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
              loopCue
                ? 'border-[#00d8ff]/60 bg-[#00d8ff]/15 text-[#00d8ff]'
                : 'border-transparent text-slate-400 hover:bg-[#1e2433] hover:text-white'
            }`}
            title="Zapętlaj aktywną kwestię (ADR Loop — L)"
          >
            <Repeat className="h-3.5 w-3.5" />
          </button>

          <div className="h-5 w-px bg-[#262d3d] mx-1" />

          <button
            onClick={onToggleRecord}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
              isRecording
                ? 'bg-[#ff3d1f] text-white shadow-[0_0_20px_rgba(255,61,31,0.45)]'
                : 'border border-[#ff3d1f]/50 bg-[#ff3d1f]/12 text-[#ff9381] hover:bg-[#ff3d1f]/22'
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
          <div className="font-mono-tabular rounded-lg border border-[#242c3c] bg-[#0a0c11] px-2.5 py-1 text-xs font-semibold">
            <span className="text-[#ffe600]">{formatTimecode(playheadSec, project.fps)}</span>
            <span className="mx-1.5 text-slate-600">/</span>
            <span className="text-slate-400">{formatTimecode(totalDurationSec, project.fps)}</span>
          </div>

          <select
            value={playbackRate}
            onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
            className="hidden rounded-lg border border-[#242c3c] bg-[#161b24] px-1.5 py-1 text-[11px] font-medium text-slate-200 focus:border-[#ffe600] focus:outline-none sm:block"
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
                : 'border-[#242c3c] text-slate-300 hover:bg-[#1e2433]'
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
