import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Crosshair,
  Film,
  Flag,
  Lock,
  Magnet,
  Maximize,
  Mic,
  Music,
  Plus,
  Scissors,
  Sparkles,
  Subtitles,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DubCharacter, DubCue, DubbingProject, SfxClip } from '../types/dubbing';
import { buildDuckCurve } from '../lib/ducking';
import { formatClock, getCueEffectiveDuration, snapTime } from '../lib/timecode';

interface MultiTrackTimelineProps {
  project: DubbingProject;
  totalDurationSec: number;
  playheadSec: number;
  selectedCueId: string | null;
  selectedSfxId: string | null;
  onScrub: (timeSec: number) => void;
  onSelectCue: (cueId: string) => void;
  onSelectSfx: (sfxId: string | null) => void;
  onUpdateCue: (cueId: string, patch: Partial<DubCue>) => void;
  onMoveCueCommit: (cueId: string, newStartSec: number) => void;
  onTrimCue: (cueId: string, edge: 'left' | 'right', deltaSec: number) => void;
  onSplitCueAtPlayhead: () => void;
  onAddCueAtPlayhead: () => void;
  onDuplicateCue: (cueId: string) => void;
  onDeleteCue: (cueId: string) => void;
  onToggleLockCue: (cueId: string) => void;
  onAddMarkerAtPlayhead: () => void;
  onDeleteMarker: (markerId: string) => void;
  onUpdateCharacter: (charId: string, patch: Partial<DubCharacter>) => void;
  onMoveSfx: (sfxId: string, newStartSec: number) => void;
  onDeleteSfx: (sfxId: string) => void;
  onUpdateOrig: (patch: Partial<DubbingProject['originalAudio']>) => void;
  onUpdateMusic: (patch: Partial<DubbingProject['music']>) => void;
  onRecordCue: (cueId: string) => void;
  recordingCueByPeer?: Record<string, string>;
}

const HEADER_W = 190;

export const MultiTrackTimeline: React.FC<MultiTrackTimelineProps> = ({
  project,
  totalDurationSec,
  playheadSec,
  selectedCueId,
  selectedSfxId,
  onScrub,
  onSelectCue,
  onSelectSfx,
  onMoveCueCommit,
  onTrimCue,
  onSplitCueAtPlayhead,
  onAddCueAtPlayhead,
  onDuplicateCue,
  onDeleteCue,
  onToggleLockCue,
  onAddMarkerAtPlayhead,
  onDeleteMarker,
  onUpdateCharacter,
  onMoveSfx,
  onDeleteSfx,
  onUpdateOrig,
  onUpdateMusic,
  onRecordCue,
  recordingCueByPeer,
}) => {
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [pxPerSec, setPxPerSec] = useState(56);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [autoFollow, setAutoFollow] = useState(true);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; cueId: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const scrubActiveRef = useRef(false);

  const trackWidth = Math.max(820, Math.ceil((totalDurationSec + 3) * pxPerSec));

  const snapTargets = useMemo(() => {
    const t: number[] = [0, playheadSec];
    for (const m of project.markers) t.push(m.timeSec);
    for (const c of project.cues) {
      t.push(c.startSec);
      t.push(c.startSec + getCueEffectiveDuration(c));
    }
    return t;
  }, [project.cues, project.markers, playheadSec]);

  const duckCurve = useMemo(() => {
    if (!project.music.duckingEnabled || project.music.id === 'none') return null;
    const intervals = project.cues.map((c) => ({ start: c.startSec, end: c.startSec + getCueEffectiveDuration(c) }));
    return buildDuckCurve(totalDurationSec, intervals, {
      amountDb: project.music.duckAmountDb,
      attackSec: project.music.duckAttackSec,
      releaseSec: project.music.duckReleaseSec,
      stepSec: Math.max(0.05, totalDurationSec / 400),
    });
  }, [project.cues, project.music, totalDurationSec]);

  const duckPath = useMemo(() => {
    if (!duckCurve || duckCurve.times.length === 0) return '';
    const h = 38;
    const pts = duckCurve.times.map((t, i) => {
      const x = (t * pxPerSec).toFixed(1);
      const y = (h - 6 - duckCurve.gains[i] * (h - 12)).toFixed(1);
      return `${i === 0 ? 'M' : 'L'}${x},${y}`;
    });
    return pts.join(' ');
  }, [duckCurve, pxPerSec]);

  const rulerStep = pxPerSec >= 100 ? 1 : pxPerSec >= 45 ? 2 : pxPerSec >= 24 ? 5 : 10;
  const rulerTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let s = 0; s <= totalDurationSec + 2; s += rulerStep) ticks.push(s);
    return ticks;
  }, [totalDurationSec, rulerStep]);

  const timeFromClientX = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    return Math.max(0, Math.min(totalDurationSec, x / pxPerSec));
  };

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    scrubActiveRef.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onScrub(snapTime(timeFromClientX(e.clientX), false));
  };

  const handleRulerPointerMove = (e: React.PointerEvent) => {
    if (!scrubActiveRef.current) return;
    onScrub(timeFromClientX(e.clientX));
  };

  const handleRulerPointerUp = () => {
    scrubActiveRef.current = false;
  };

  const startDragCue = (e: React.PointerEvent, cue: DubCue) => {
    if (cue.locked || e.button !== 0) return;
    e.stopPropagation();
    onSelectCue(cue.id);
    const startX = e.clientX;
    const origStart = cue.startSec;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const raw = Math.max(0, origStart + dx / pxPerSec);
      const snapped = snapTime(raw, snapEnabled, 0.1, snapTargets.filter((t) => t !== origStart));
      onMoveCueCommit(cue.id, snapped);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startTrimCue = (e: React.PointerEvent, cue: DubCue, edge: 'left' | 'right') => {
    if (cue.locked || e.button !== 0) return;
    e.stopPropagation();
    onSelectCue(cue.id);
    let lastX = e.clientX;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - lastX;
      if (Math.abs(dx) < 2) return;
      lastX = ev.clientX;
      onTrimCue(cue.id, edge, dx / pxPerSec);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startDragSfx = (e: React.PointerEvent, sfx: SfxClip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelectSfx(sfx.id);
    const startX = e.clientX;
    const origStart = sfx.startSec;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const raw = Math.max(0, origStart + dx / pxPerSec);
      onMoveSfx(sfx.id, snapTime(raw, snapEnabled, 0.1, snapTargets));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      setPxPerSec((prev) => Math.max(16, Math.min(200, prev + (e.deltaY < 0 ? 10 : -10))));
    }
  };

  const handleFit = () => {
    const w = scrollRef.current?.clientWidth ?? 800;
    const next = Math.max(16, Math.min(180, Math.floor((w - 32) / Math.max(5, totalDurationSec))));
    setPxPerSec(next);
  };

  // Keep playhead visible when autoFollow is active
  if (autoFollow && scrollRef.current) {
    const px = playheadSec * pxPerSec;
    const el = scrollRef.current;
    if (px > el.scrollLeft + el.clientWidth - 40 || px < el.scrollLeft) {
      el.scrollLeft = Math.max(0, px - el.clientWidth * 0.25);
    }
  }

  const visibleCharacters = useMemo(
    () => (roleFilter === 'all' ? project.characters : project.characters.filter((c) => c.id === roleFilter)),
    [project.characters, roleFilter]
  );

  return (
    <div
      className="relative flex h-full min-h-0 flex-col bg-[#0b0608]"
      onClick={() => setCtxMenu(null)}
    >
      {/* Timeline Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0e0709] px-3 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={onAddCueAtPlayhead}
            className="flex items-center gap-1 rounded-lg bg-[#f6eeee] px-2.5 py-1 font-bold text-[#14070a] hover:brightness-105"
            title="Dodaj nową kwestię na kursorze (N)"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Kwestia</span>
          </button>
          <select
            aria-label="Filtruj role na osi czasu"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className={`rounded-lg border px-2 py-1 text-[11px] font-medium focus:outline-none ${
              roleFilter === 'all'
                ? 'border-white/[0.08] bg-[#190d11] text-[#d6bcc0]'
                : 'border-[#e35b64]/55 bg-[#c93b44]/22 text-[#ffd9dc]'
            }`}
            title="Pokaż tylko ścieżkę wybranej roli"
          >
            <option value="all">Wszystkie role</option>
            {project.characters.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.avatarEmoji} {ch.name}
              </option>
            ))}
          </select>
          <button
            onClick={onSplitCueAtPlayhead}
            disabled={!selectedCueId}
            className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#190d11] px-2 py-1 text-[#efe3e3] hover:border-[#e35b64]/60 disabled:opacity-35"
            title="Podziel aktywną kwestię na kursorze (S)"
          >
            <Scissors className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Podziel</span>
          </button>
          <button
            onClick={onAddMarkerAtPlayhead}
            className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#190d11] px-2 py-1 text-[#efe3e3] hover:border-[#e35b64]/60"
            title="Dodaj znacznik na kursorze (M)"
          >
            <Flag className="h-3.5 w-3.5 text-[#f6eeee]" />
            <span className="hidden sm:inline">Znacznik</span>
          </button>

          <div className="h-4 w-px bg-[#341923] mx-0.5" />

          <button
            onClick={() => setSnapEnabled((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 font-medium ${
              snapEnabled
                ? 'border-[#e35b64]/50 bg-[#c93b44]/16 text-[#f6eeee]'
                : 'border-white/[0.065] text-[#b39498] hover:text-white'
            }`}
            title="Przyciąganie (Snap) do siatki i krawędzi"
          >
            <Magnet className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Snap</span>
          </button>
          <button
            onClick={() => setAutoFollow((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 font-medium ${
              autoFollow
                ? 'border-[#e35b64]/50 bg-[#e35b64]/12 text-[#e35b64]'
                : 'border-white/[0.065] text-[#b39498] hover:text-white'
            }`}
            title="Auto-przewijanie za kursorem"
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Śledź</span>
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setPxPerSec((z) => Math.max(16, z - 12))}
            className="rounded p-1 text-[#b39498] hover:bg-[#28131a] hover:text-white"
            aria-label="Oddal oś czasu"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <input
            type="range"
            min={16}
            max={200}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            className="studio-range w-24"
            aria-label="Zoom osi czasu"
          />
          <button
            onClick={() => setPxPerSec((z) => Math.min(200, z + 12))}
            className="rounded p-1 text-[#b39498] hover:bg-[#28131a] hover:text-white"
            aria-label="Przybliż oś czasu"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={handleFit}
            className="rounded-md border border-white/[0.08] bg-[#190d11] px-1.5 py-1 text-[#d8c0c3] hover:text-white"
            title="Dopasuj cały projekt"
            aria-label="Dopasuj cały projekt"
          >
            <Maximize className="h-3 w-3" />
          </button>
          <span className="font-mono-tabular hidden text-[10px] text-[#96777c] sm:inline">{pxPerSec} px/s</span>
        </div>
      </div>

      {/* Main Split: Fixed Track Headers + Scrollable Lanes */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Track Headers */}
        <div
          className="flex shrink-0 flex-col overflow-y-auto border-r border-[#2e151e] bg-[#10080b]"
          style={{ width: HEADER_W }}
        >
          {/* Ruler corner */}
          <div className="flex h-7 shrink-0 items-center justify-between border-b border-[#2c141c] px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#96777c]">
            <span>Ścieżki</span>
            <span className="font-mono-tabular text-[#f6eeee]">{formatClock(totalDurationSec)}</span>
          </div>

          {/* Video lane header */}
          <div className="flex h-10 shrink-0 items-center gap-2 border-b border-[#241017] px-2.5 text-[11px] font-semibold text-[#d8c0c3]">
            <Film className="h-3.5 w-3.5 text-[#e35b64]" />
            <span className="truncate">Wideo</span>
          </div>

          {/* Original Audio header */}
          <div className="flex h-11 shrink-0 items-center justify-between gap-1 border-b border-[#241017] px-2.5">
            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-cyan-200">
              {project.originalAudio.muted ? (
                <VolumeX className="h-3.5 w-3.5 shrink-0 text-red-400" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#e35b64]" />
              )}
              <span className="truncate">Oryginał</span>
            </div>
            <div className="flex shrink-0 gap-1">
              <button
                onClick={() => onUpdateOrig({ muted: !project.originalAudio.muted })}
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  project.originalAudio.muted ? 'bg-red-500 text-white' : 'bg-[#251218] text-[#b39498] hover:text-white'
                }`}
                title="Wycisz oryginał (M)"
              >
                M
              </button>
              <button
                onClick={() => onUpdateOrig({ solo: !project.originalAudio.solo })}
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  project.originalAudio.solo ? 'bg-[#f6eeee] text-[#14070a]' : 'bg-[#251218] text-[#b39498] hover:text-white'
                }`}
                title="Solo oryginał (S)"
              >
                S
              </button>
            </div>
          </div>

          {/* Character Dub Lanes */}
          {visibleCharacters.map((ch) => (
            <div
              key={ch.id}
              className="flex h-14 shrink-0 flex-col justify-center gap-1 border-b border-white/[0.05] px-2.5"
              style={{ borderLeft: `3px solid ${ch.color}` }}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="text-xs leading-none">{ch.avatarEmoji}</span>
                  <span className="truncate text-[11px] font-semibold text-white">{ch.name}</span>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    onClick={() => onUpdateCharacter(ch.id, { muted: !ch.muted })}
                    className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                      ch.muted ? 'bg-red-500 text-white' : 'bg-[#251218] text-[#b39498] hover:text-white'
                    }`}
                    title="Mute"
                  >
                    M
                  </button>
                  <button
                    onClick={() => onUpdateCharacter(ch.id, { solo: !ch.solo })}
                    className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                      ch.solo ? 'bg-[#f6eeee] text-[#14070a]' : 'bg-[#251218] text-[#b39498] hover:text-white'
                    }`}
                    title="Solo"
                  >
                    S
                  </button>
                  <button
                    onClick={() => onUpdateCharacter(ch.id, { armed: !ch.armed })}
                    className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                      ch.armed ? 'bg-[#c93b44] text-white' : 'bg-[#251218] text-[#b39498] hover:text-white'
                    }`}
                    title="Uzbrój do nagrywania"
                  >
                    R
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={ch.volume}
                onChange={(e) => onUpdateCharacter(ch.id, { volume: Number(e.target.value) })}
                className="studio-range w-full"
                aria-label={`Głośność: ${ch.name}`}
              />
            </div>
          ))}

          {/* Subtitles lane header */}
          <div className="flex h-9 shrink-0 items-center gap-2 border-b border-[#241017] px-2.5 text-[11px] font-semibold text-[#d8c0c3]">
            <Subtitles className="h-3.5 w-3.5 text-[#f6eeee]" />
            <span>Napisy</span>
          </div>

          {/* SFX lane header */}
          <div className="flex h-10 shrink-0 items-center gap-2 border-b border-[#241017] px-2.5 text-[11px] font-semibold text-purple-200">
            <Sparkles className="h-3.5 w-3.5 text-purple-400" />
            <span>Efekty SFX ({project.sfxClips.length})</span>
          </div>

          {/* Music lane header */}
          <div className="flex h-12 shrink-0 items-center justify-between gap-1 px-2.5">
            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-emerald-200">
              <Music className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="truncate">Muzyka</span>
            </div>
            <div className="flex shrink-0 gap-1">
              <button
                onClick={() => onUpdateMusic({ muted: !project.music.muted })}
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  project.music.muted ? 'bg-red-500 text-white' : 'bg-[#251218] text-[#b39498] hover:text-white'
                }`}
              >
                M
              </button>
              <button
                onClick={() => onUpdateMusic({ solo: !project.music.solo })}
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  project.music.solo ? 'bg-[#f6eeee] text-[#14070a]' : 'bg-[#251218] text-[#b39498] hover:text-white'
                }`}
              >
                S
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Tracks Area */}
        <div
          ref={scrollRef}
          onWheel={handleWheel}
          className="relative flex-1 overflow-x-auto overflow-y-auto bg-[#0b0e13]"
        >
          <div className="relative" style={{ width: trackWidth }}>
            {/* Time Ruler */}
            <div
              className="sticky top-0 z-20 flex h-7 cursor-ew-resize select-none items-end border-b border-white/[0.065] bg-[#11080b]"
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={handleRulerPointerUp}
            >
              {rulerTicks.map((s) => (
                <div
                  key={s}
                  className="pointer-events-none absolute bottom-0 border-l border-[#4a2531] pl-1 text-[10px] text-[#b39498] font-mono-tabular"
                  style={{ left: s * pxPerSec, height: s % (rulerStep * 2) === 0 ? 18 : 10 }}
                >
                  {formatClock(s)}
                </div>
              ))}

              {/* Marker Pins */}
              {project.markers.map((mk) => (
                <button
                  key={mk.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onScrub(mk.timeSec);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onDeleteMarker(mk.id);
                  }}
                  className="absolute top-0 z-30 flex items-center gap-1 rounded-b px-1.5 py-0.5 text-[9px] font-bold text-[#14070a] shadow"
                  style={{ left: mk.timeSec * pxPerSec, backgroundColor: mk.color }}
                  title={`${mk.label} (${formatClock(mk.timeSec)}) — kliknij aby skoczyć, dwuklik usuwa`}
                >
                  <Flag className="h-2.5 w-2.5" />
                  <span className="max-w-20 truncate">{mk.label}</span>
                </button>
              ))}
            </div>

            {/* Video / Filmstrip Track */}
            <div className="relative flex h-10 items-center overflow-hidden border-b border-[#200e14] bg-[#13080c]">
              {project.video.thumbnails && project.video.thumbnails.length > 0 ? (
                <div
                  className="flex h-full overflow-hidden rounded border border-[#e35b64]/30"
                  style={{ width: (project.video.durationSec ?? totalDurationSec) * pxPerSec }}
                >
                  {project.video.thumbnails.map((src, i) => (
                    <img
                      key={i}
                      src={src}
                      alt=""
                      className="h-full flex-1 object-cover opacity-85"
                      draggable={false}
                    />
                  ))}
                </div>
              ) : (
                <div
                  className="flex h-7 items-center rounded border border-dashed border-[#3c1d26] bg-[#180a0f] px-3 text-[10px] text-[#b39498]"
                  style={{ width: Math.max(160, (project.video.durationSec ?? totalDurationSec) * pxPerSec) }}
                >
                  {project.video.fileName || 'Wgraj wideo, aby zobaczyć klatki'}
                </div>
              )}
            </div>

            {/* Original Audio Track */}
            <div className="relative flex h-11 items-center border-b border-[#200e14] bg-[#10070a]">
              {project.originalAudio.waveform && project.originalAudio.waveform.length > 0 ? (
                <div
                  className={`flex h-8 items-center gap-[1px] overflow-hidden rounded border px-1 ${
                    project.originalAudio.muted
                      ? 'border-[#3f1f29] bg-[#241117]/65 opacity-35'
                      : 'border-[#e35b64]/40 bg-[#e35b64]/12'
                  }`}
                  style={{ width: Math.max(120, (project.originalAudio.durationSec ?? totalDurationSec) * pxPerSec) }}
                >
                  {project.originalAudio.waveform.map((v, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-full bg-[#e35b64]"
                      style={{ height: `${Math.max(10, Math.round(v * 90))}%` }}
                    />
                  ))}
                </div>
              ) : (
                <div className="px-3 text-[10px] text-[#7f6267]">
                  {project.video.videoId ? 'Brak ścieżki audio w wideo' : 'Audio wideo pojawi się po wgraniu pliku MP4/WebM'}
                </div>
              )}
            </div>

            {/* Character Dubbing Lanes */}
            {visibleCharacters.map((ch) => {
              const cues = project.cues.filter((c) => c.characterId === ch.id);
              return (
                <div
                  key={ch.id}
                  className={`relative h-14 border-b border-[#200e14] ${ch.muted ? 'opacity-40' : ''}`}
                  style={{ backgroundColor: '#0f0609' }}
                >
                  {cues.map((cue) => {
                    const dur = getCueEffectiveDuration(cue);
                    const isSelected = cue.id === selectedCueId;
                    const take = cue.takes.find((t) => t.id === cue.activeTakeId);
                    const w = Math.max(32, dur * pxPerSec);
                    const fxActive = cue.voiceEffects.presetId !== 'original' && !cue.voiceEffects.bypass;
                    const peerRecording = recordingCueByPeer?.[cue.id];
                    const reviewStripe =
                      cue.reviewStatus === 'approved'
                        ? '#34d399'
                        : cue.reviewStatus === 'retake'
                        ? '#e35b64'
                        : cue.reviewStatus === 'review'
                        ? '#fbbf24'
                        : null;
                    return (
                      <div
                        key={cue.id}
                        onPointerDown={(e) => startDragCue(e, cue)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          onSelectCue(cue.id);
                          setCtxMenu({ x: e.clientX, y: e.clientY, cueId: cue.id });
                        }}
                        className={`group absolute top-1.5 flex h-11 cursor-grab select-none flex-col justify-between overflow-hidden rounded-lg border px-2 py-1 transition-shadow active:cursor-grabbing ${
                          peerRecording
                            ? 'z-20 ring-2 ring-[#c93b44] shadow-[0_0_16px_rgba(201,59,68,0.65)]'
                            : isSelected
                            ? 'z-10 ring-2 ring-[#e35b64] shadow-lg'
                            : 'hover:brightness-110'
                        }`}
                        style={{
                          left: cue.startSec * pxPerSec,
                          width: w,
                          backgroundColor: take ? `${ch.color}30` : `${ch.color}16`,
                          borderColor: peerRecording
                            ? '#e35b64'
                            : isSelected
                            ? '#f6eeee'
                            : take
                            ? ch.color
                            : `${ch.color}66`,
                        }}
                      >
                        {reviewStripe && (
                          <div
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]"
                            style={{ backgroundColor: reviewStripe }}
                          />
                        )}
                        {/* Fade ramps */}
                        {cue.fadeInSec > 0.03 && (
                          <div
                            className="pointer-events-none absolute top-0 bottom-0 left-0 bg-gradient-to-r from-black/50 to-transparent"
                            style={{ width: Math.min(w / 2, cue.fadeInSec * pxPerSec) }}
                          />
                        )}
                        {cue.fadeOutSec > 0.03 && (
                          <div
                            className="pointer-events-none absolute top-0 right-0 bottom-0 bg-gradient-to-l from-black/50 to-transparent"
                            style={{ width: Math.min(w / 2, cue.fadeOutSec * pxPerSec) }}
                          />
                        )}

                        {/* Waveform background bars */}
                        {take?.waveform && (
                          <div className="pointer-events-none absolute inset-x-1 bottom-0.5 flex h-6 items-center gap-[1px] opacity-65">
                            {take.waveform.map((v, i) => (
                              <div
                                key={i}
                                className="flex-1 rounded-full"
                                style={{ height: `${Math.max(12, Math.round(v * 100))}%`, backgroundColor: ch.color }}
                              />
                            ))}
                          </div>
                        )}

                        {/* Top label line */}
                        <div className="relative z-10 flex items-center justify-between gap-1 text-[10px]">
                          <span className="truncate font-semibold text-white drop-shadow">{cue.text}</span>
                          <div className="flex shrink-0 items-center gap-0.5">
                            {peerRecording && (
                              <span className="animate-pulse rounded bg-[#c93b44] px-1 text-[8px] font-bold text-[#f6eeee]">
                                REC · {peerRecording.slice(0, 8)}
                              </span>
                            )}
                            {(cue.comments?.some((cm) => !cm.resolved) ?? false) && (
                              <span
                                className="rounded bg-white/15 px-1 text-[8px] font-bold text-[#f6eeee]"
                                title="Otwarte komentarze do kwestii"
                              >
                                {cue.comments!.filter((cm) => !cm.resolved).length} uw.
                              </span>
                            )}
                            {cue.locked && <Lock className="h-2.5 w-2.5 text-amber-300" />}
                            {fxActive && (
                              <span className="rounded bg-black/55 px-1 text-[8px] font-bold text-[#f6eeee]">FX</span>
                            )}
                            {cue.takes.length > 0 ? (
                              <span className="rounded bg-emerald-500/80 px-1 text-[8px] font-bold text-[#14070a]">
                                T{cue.takes.length}
                              </span>
                            ) : (
                              <span className="rounded bg-black/50 px-1 text-[8px] text-[#d8c0c3]">demo</span>
                            )}
                          </div>
                        </div>

                        {/* Edge Trim Handles */}
                        {!cue.locked && (
                          <>
                            <div
                              onPointerDown={(e) => startTrimCue(e, cue, 'left')}
                              className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize bg-white/0 hover:bg-[#f6eeee]/60"
                              title="Przytnij początek"
                            />
                            <div
                              onPointerDown={(e) => startTrimCue(e, cue, 'right')}
                              className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize bg-white/0 hover:bg-[#f6eeee]/60"
                              title="Przytnij koniec"
                            />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Subtitles Track */}
            <div className="relative h-9 border-b border-[#200e14] bg-[#0d1016]">
              {project.cues.map((cue) => {
                const dur = getCueEffectiveDuration(cue);
                return (
                  <button
                    key={cue.id}
                    onClick={() => {
                      onSelectCue(cue.id);
                      onScrub(cue.startSec);
                    }}
                    className={`absolute top-1 flex h-7 items-center truncate rounded border px-1.5 text-[10px] font-medium ${
                      cue.id === selectedCueId
                        ? 'border-[#e35b64] bg-[#c93b44]/24 text-[#f6eeee]'
                        : 'border-[#42202b] bg-[#1d0d13] text-[#d8c0c3] hover:border-[#6e3a46]'
                    }`}
                    style={{ left: cue.startSec * pxPerSec, width: Math.max(24, dur * pxPerSec) }}
                    title={cue.text}
                  >
                    {cue.text}
                  </button>
                );
              })}
            </div>

            {/* SFX Track */}
            <div className="relative h-10 border-b border-[#200e14] bg-[#100d18]">
              {project.sfxClips.map((sfx) => (
                <div
                  key={sfx.id}
                  onPointerDown={(e) => startDragSfx(e, sfx)}
                  onDoubleClick={() => onDeleteSfx(sfx.id)}
                  className={`absolute top-1.5 flex h-7 cursor-grab items-center justify-between gap-1 rounded-md border px-2 text-[10px] font-semibold text-white ${
                    sfx.id === selectedSfxId ? 'ring-2 ring-[#e35b64]' : ''
                  }`}
                  style={{
                    left: sfx.startSec * pxPerSec,
                    width: Math.max(44, sfx.durationSec * pxPerSec),
                    backgroundColor: `${sfx.color ?? '#a855f7'}36`,
                    borderColor: sfx.color ?? '#a855f7',
                  }}
                  title={`${sfx.label} — przeciągnij lub dwuklik aby usunąć`}
                >
                  <span className="truncate">{sfx.label}</span>
                </div>
              ))}
            </div>

            {/* Music Bed + Ducking Curve Track */}
            <div className="relative h-12 bg-[#0c1411]">
              {project.music.id !== 'none' ? (
                <div
                  className={`relative flex h-10 translate-y-1 items-center overflow-hidden rounded border ${
                    project.music.muted
                      ? 'border-[#3f1f29] bg-[#241117]/50 opacity-35'
                      : 'border-emerald-500/45 bg-emerald-500/12'
                  }`}
                  style={{ width: totalDurationSec * pxPerSec }}
                >
                  <span className="pointer-events-none relative z-10 px-2 text-[10px] font-semibold text-emerald-200">
                    ♪ {project.music.id === 'custom' ? project.music.customFileName || 'Własny podkład' : project.music.id.toUpperCase()}
                    {project.music.duckingEnabled ? ` · Duck −${project.music.duckAmountDb} dB` : ''}
                  </span>
                  {duckPath && (
                    <svg
                      className="pointer-events-none absolute inset-0 h-full w-full"
                      preserveAspectRatio="none"
                      viewBox={`0 0 ${totalDurationSec * pxPerSec} 38`}
                    >
                      <path d={duckPath} fill="none" stroke="#f6eeee" strokeWidth="1.8" opacity="0.88" />
                    </svg>
                  )}
                </div>
              ) : (
                <div className="flex h-full items-center px-3 text-[10px] text-[#7f6267]">
                  Brak podkładu — wybierz muzykę w zakładce „Mikser & Audio”
                </div>
              )}
            </div>

            {/* Playhead Vertical Line */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-[2px] bg-[#f6eeee] shadow-[0_0_10px_rgba(246,238,238,0.65)]"
              style={{ left: playheadSec * pxPerSec }}
            >
              <div className="h-3 w-3 -translate-x-[5px] rounded-b-sm bg-[#f6eeee]" />
            </div>
          </div>
        </div>
      </div>

      {/* Context Menu */}
      {ctxMenu && (() => {
        const cue = project.cues.find((c) => c.id === ctxMenu.cueId);
        if (!cue) return null;
        return (
          <div
            className="fixed z-[90] min-w-44 rounded-xl border border-white/[0.08] bg-[#150b0e] p-1 text-xs shadow-2xl"
            style={{ left: Math.min(window.innerWidth - 190, ctxMenu.x), top: Math.min(window.innerHeight - 210, ctxMenu.y) }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => {
                onRecordCue(cue.id);
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[#ff9583] hover:bg-[#c93b44]/15"
            >
              <Mic className="h-3.5 w-3.5" /> Nagraj dubel
            </button>
            <button
              onClick={() => {
                onSplitCueAtPlayhead();
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[#efe3e3] hover:bg-[#2e151e]"
            >
              <Scissors className="h-3.5 w-3.5" /> Podziel na kursorze
            </button>
            <button
              onClick={() => {
                onDuplicateCue(cue.id);
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[#efe3e3] hover:bg-[#2e151e]"
            >
              <Copy className="h-3.5 w-3.5" /> Duplikuj kwestię
            </button>
            <button
              onClick={() => {
                onToggleLockCue(cue.id);
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[#efe3e3] hover:bg-[#2e151e]"
            >
              {cue.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              {cue.locked ? 'Odblokuj' : 'Zablokuj'}
            </button>
            <div className="my-1 h-px bg-[#321821]" />
            <button
              onClick={() => {
                onDeleteCue(cue.id);
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-400 hover:bg-red-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" /> Usuń kwestię
            </button>
          </div>
        );
      })()}
    </div>
  );
};
