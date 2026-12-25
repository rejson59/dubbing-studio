import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Crosshair,
  Download,
  Film,
  Flag,
  Lock,
  Magnet,
  Maximize,
  Mic,
  MoreHorizontal,
  Music,
  Play,
  Plus,
  Redo2,
  Scissors,
  SkipBack,
  SkipForward,
  Sparkles,
  Subtitles,
  Trash2,
  Undo2,
  Unlock,
  Upload,
  Volume2,
  Users,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CueReviewStatus, DubCharacter, DubCue, DubbingProject, SfxClip } from '../types/dubbing';
import { buildDuckCurve } from '../lib/ducking';
import { downloadRolePack } from '../lib/rolePack';
import {
  computeCps,
  formatClock,
  getCueEffectiveDuration,
  HIGH_CPS_THRESHOLD,
  snapTime,
} from '../lib/timecode';
import { copyScrollTop, laneBox, TIMELINE_LANE_PX } from '../lib/timelineLanes';
import { CharacterThumb } from './CharacterAvatar';
import { StudioSelect } from './StudioSelect';
import {
  computeResponsiveTimelineZoom,
  computeWheelHorizontalDelta,
  shouldAutoFollowPlayhead,
  TIMELINE_ZOOM_KEY,
  upsertZoomMap,
  zoomFromMap,
} from '../lib/timelineScroll';
import {
  clampMenuPosition,
  computeVisibleVideoTiles,
  computeZoomBounds,
  findCueToSplit,
  findOverlappingCueIds,
  getCueClipLod,
  isRangeVisibleInWindow,
  layoutTimelineMarkers,
  selectCuesInBox,
} from '../lib/timelineActions';

interface MultiTrackTimelineProps {
  project: DubbingProject;
  totalDurationSec: number;
  playheadSec: number;
  isPlaying?: boolean;
  selectedCueId: string | null;
  selectedCueIds?: string[];
  selectedSfxId: string | null;
  razorMode?: boolean;
  onToggleRazorMode?: () => void;
  onToggleSelectCue?: (cueId: string, additive: boolean) => void;
  onClearSelection?: () => void;
  onBatchDeleteCues?: (cueIds: string[]) => void;
  onBatchSetStatus?: (cueIds: string[], status: CueReviewStatus) => void;
  onMoveCueToCharacter?: (cueId: string, characterId: string, newStartSec: number) => void;
  onMoveCuesBatch?: (cueIds: string[], deltaSec: number) => void;
  onSplitCueAtTime?: (cueId: string, timeSec: number) => void;
  onCompactTrack?: (characterId: string) => void;
  onSetRangeIn?: (timeSec: number) => void;
  onSetRangeOut?: (timeSec: number) => void;
  onClearRange?: () => void;
  loopRange?: boolean;
  onToggleLoopRange?: () => void;
  onBatchMoveToCharacter?: (cueIds: string[], characterId: string) => void;
  onBatchSelectCues?: (cueIds: string[]) => void;
  onResolveOverlaps?: (characterId?: string) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  hasClipboardCue?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onScrub: (timeSec: number) => void;
  onSelectCue: (cueId: string) => void;
  onSelectSfx: (sfxId: string | null) => void;
  onUpdateCue: (cueId: string, patch: Partial<DubCue>) => void;
  onMoveCueCommit: (cueId: string, newStartSec: number) => void;
  onTrimCue: (cueId: string, edge: 'left' | 'right', deltaSec: number) => void;
  onSplitCueAtPlayhead: () => void;
  onAddCueAtPlayhead: (atSec?: number, characterId?: string) => void;
  onCopyCue?: (cueId: string) => void;
  onPasteCueAt?: (atSec: number, characterId?: string) => void;
  onDuplicateCue: (cueId: string) => void;
  onDeleteCue: (cueId: string) => void;
  onRippleDeleteCue?: (cueId: string) => void;
  onToggleLockCue: (cueId: string) => void;
  onAddMarkerAtPlayhead: (atSec?: number) => void;
  onRenameMarker?: (markerId: string, label: string) => void;
  onDeleteMarker: (markerId: string) => void;
  onUpdateCharacter: (charId: string, patch: Partial<DubCharacter>) => void;
  onMoveSfx: (sfxId: string, newStartSec: number) => void;
  onDuplicateSfx?: (sfxId: string) => void;
  onDeleteSfx: (sfxId: string) => void;
  onUpdateOrig: (patch: Partial<DubbingProject['originalAudio']>) => void;
  onUpdateMusic: (patch: Partial<DubbingProject['music']>) => void;
  onRecordCue: (cueId: string) => void;
  onPlayCue?: (cueId: string) => void;
  onTriggerImportVideo?: () => void;
  onRemoveVideo?: () => void;
  onOpenAutoDub?: () => void;
  onLoadPilotScript?: () => void;
  recordingCueByPeer?: Record<string, string>;
}

type ContextMenuState =
  | { kind: 'cue'; x: number; y: number; cueId: string }
  | { kind: 'lane'; x: number; y: number; characterId: string; timeSec: number }
  | { kind: 'header'; x: number; y: number; characterId: string }
  | { kind: 'video'; x: number; y: number; timeSec: number }
  | { kind: 'orig'; x: number; y: number; timeSec: number }
  | { kind: 'music'; x: number; y: number; timeSec: number }
  | { kind: 'sfx'; x: number; y: number; sfxId: string }
  | { kind: 'marker'; x: number; y: number; markerId: string };


const REVIEW_OPTIONS: Array<{ id: CueReviewStatus; label: string; dot: string }> = [
  { id: 'todo', label: 'Do nagrania', dot: '#9ca3af' },
  { id: 'review', label: 'Do sprawdzenia', dot: '#fbbf24' },
  { id: 'retake', label: 'Do poprawki', dot: '#dc717a' },
  { id: 'approved', label: 'Zatwierdzona', dot: '#34d399' },
];

const MultiTrackTimelineInner: React.FC<MultiTrackTimelineProps> = ({
  project,
  totalDurationSec,
  playheadSec,
  isPlaying = false,
  selectedCueId,
  selectedCueIds = [],
  selectedSfxId,
  razorMode = false,
  onToggleRazorMode,
  onToggleSelectCue,
  onClearSelection,
  onBatchDeleteCues,
  onBatchSetStatus,
  onMoveCueToCharacter,
  onMoveCuesBatch,
  onSplitCueAtTime,
  onCompactTrack,
  onSetRangeIn,
  onSetRangeOut,
  onClearRange,
  loopRange = false,
  onToggleLoopRange,
  onBatchMoveToCharacter,
  onBatchSelectCues,
  onResolveOverlaps,
  canUndo = false,
  canRedo = false,
  hasClipboardCue = false,
  onUndo,
  onRedo,
  onScrub,
  onSelectCue,
  onSelectSfx,
  onUpdateCue,
  onMoveCueCommit,
  onTrimCue,
  onSplitCueAtPlayhead,
  onAddCueAtPlayhead,
  onCopyCue,
  onPasteCueAt,
  onDuplicateCue,
  onDeleteCue,
  onRippleDeleteCue,
  onToggleLockCue,
  onAddMarkerAtPlayhead,
  onRenameMarker,
  onDeleteMarker,
  onUpdateCharacter,
  onMoveSfx,
  onDuplicateSfx,
  onDeleteSfx,
  onUpdateOrig,
  onUpdateMusic,
  onRecordCue,
  onPlayCue,
  onTriggerImportVideo,
  onRemoveVideo,
  onOpenAutoDub,
  onLoadPilotScript,
  recordingCueByPeer,
}) => {
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'todo' | 'recorded' | 'retake' | 'approved'>('all');
  const [pxPerSec, setPxPerSec] = useState(() => {
    try {
      return zoomFromMap(localStorage.getItem(TIMELINE_ZOOM_KEY), project.id) ?? 48;
    } catch {
      return 48;
    }
  });
  const autoFitLockedRef = useRef((() => {
    try {
      return zoomFromMap(localStorage.getItem(TIMELINE_ZOOM_KEY), project.id) != null;
    } catch {
      return false;
    }
  })());
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [autoFollow, setAutoFollow] = useState(true);
  const followScrollingRef = useRef(false);
  const stopFollow = () => setAutoFollow((on) => (on ? false : on));
  const [showExtraLanes, setShowExtraLanes] = useState(false);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const moreToolsRef = useRef<HTMLDivElement>(null);
  const [scrollWindow, setScrollWindow] = useState({ left: 0, width: 1200 });
  const [hoverLaneCharId, setHoverLaneCharId] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const markerLayout = useMemo(
    () => layoutTimelineMarkers(project.markers, pxPerSec),
    [project.markers, pxPerSec]
  );
  useEffect(() => {
    if (!moreToolsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreToolsRef.current && !moreToolsRef.current.contains(e.target as Node)) {
        setMoreToolsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [moreToolsOpen]);
  const activeSelectionSet = useMemo(() => {
    const s = new Set(selectedCueIds);
    if (selectedCueId) s.add(selectedCueId);
    return s;
  }, [selectedCueId, selectedCueIds]);
  const hasRange =
    typeof project.rangeInSec === 'number' &&
    typeof project.rangeOutSec === 'number' &&
    project.rangeOutSec > project.rangeInSec + 0.2;
  const overlappingIds = useMemo(() => findOverlappingCueIds(project.cues), [project.cues]);
  const cueCountByChar = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of project.cues) map.set(c.characterId, (map.get(c.characterId) ?? 0) + 1);
    return map;
  }, [project.cues]);
  const recordedCountByChar = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of project.cues) {
      if (c.takes.length > 0) map.set(c.characterId, (map.get(c.characterId) ?? 0) + 1);
    }
    return map;
  }, [project.cues]);
  const unrecordedCount = useMemo(
    () => project.cues.filter((c) => c.takes.length === 0).length,
    [project.cues]
  );
  const handleJumpUnrecorded = (dir: 1 | -1) => {
    const sorted = [...project.cues].sort((a, b) => a.startSec - b.startSec);
    const activeCharFilter = roleFilter !== 'all' ? roleFilter : null;
    const pool = activeCharFilter
      ? sorted.filter((c) => c.characterId === activeCharFilter && c.takes.length === 0)
      : sorted.filter((c) => c.takes.length === 0);
    const targetList = pool.length > 0 ? pool : sorted.filter((c) => c.takes.length === 0);
    if (targetList.length === 0) return;
    const next =
      dir === 1
        ? targetList.find((c) => c.startSec > playheadSec + 0.05) ?? targetList[0]
        : [...targetList].reverse().find((c) => c.startSec < playheadSec - 0.05) ??
          targetList[targetList.length - 1];
    onSelectCue(next.id);
    onScrub(next.startSec);
  };
  const showSfxAndMusic = showExtraLanes || project.sfxClips.length > 0 || project.music.id !== 'none';
  const showPilotScriptBtn = Boolean(
    onLoadPilotScript &&
      (project.cues.length === 0 ||
        /paws|purity|pilot/i.test(project.video.fileName ?? '') ||
        project.seriesId === 'paws-of-purity')
  );
  const [lassoBox, setLassoBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const charLaneOrderRef = useRef<string[]>([]);
  charLaneOrderRef.current = project.characters.map((c) => c.id);
  const lanesContainerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const headerScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef(false);
  const scrubActiveRef = useRef(false);

  const zoomBounds = useMemo(() => computeZoomBounds(totalDurationSec), [totalDurationSec]);

  // Keep pxPerSec within valid bounds when project duration changes (e.g. loading 25-min MP4)
  useEffect(() => {
    setPxPerSec((prev) => Math.max(zoomBounds.minPxPerSec, Math.min(zoomBounds.maxPxPerSec, prev)));
  }, [zoomBounds.minPxPerSec, zoomBounds.maxPxPerSec]);

  // Track scroll window for razor-sharp windowed video thumbnails (no stretching on 25-min MP4!)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let raf = 0;
    const sync = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setScrollWindow({ left: el.scrollLeft, width: el.clientWidth || 1200 });
      });
    };
    const onScroll = () => {
      if (!followScrollingRef.current) stopFollow();
      sync();
    };
    sync();
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, [totalDurationSec, pxPerSec]);

  // Close context menu on Escape or outside mousedown
  useEffect(() => {
    if (!ctxMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    const onDown = () => setCtxMenu(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [ctxMenu]);

  const trackWidth = Math.max(820, Math.ceil((totalDurationSec + 3) * pxPerSec));

  const snapTargets = useMemo(() => {
    const t: number[] = [0];
    for (const m of project.markers) t.push(m.timeSec);
    for (const c of project.cues) {
      t.push(c.startSec);
      t.push(c.startSec + getCueEffectiveDuration(c));
    }
    return t;
  }, [project.cues, project.markers]);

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

  const rulerStep =
    pxPerSec >= 100
      ? 1
      : pxPerSec >= 45
      ? 2
      : pxPerSec >= 20
      ? 5
      : pxPerSec >= 8
      ? 10
      : pxPerSec >= 3
      ? 30
      : pxPerSec >= 1.2
      ? 60
      : 120;

  const rulerTicks = useMemo(() => {
    const ticks: number[] = [];
    const visStartSec = Math.max(0, Math.floor(((scrollWindow.left - 240) / Math.max(0.1, pxPerSec)) / rulerStep) * rulerStep);
    const visEndSec = Math.min(totalDurationSec + 2, ((scrollWindow.left + scrollWindow.width + 240) / Math.max(0.1, pxPerSec)) + rulerStep);
    for (let s = visStartSec; s <= visEndSec; s += rulerStep) ticks.push(s);
    return ticks;
  }, [totalDurationSec, rulerStep, scrollWindow.left, scrollWindow.width, pxPerSec]);

  const timeFromClientX = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    return Math.max(0, Math.min(totalDurationSec, x / pxPerSec));
  };

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    stopFollow();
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

  // CapCut-style: clicking jumps playhead; dragging across empty lane draws lasso box-select
  const handleEmptyLanePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (e.target !== e.currentTarget) return;
    stopFollow();
    const container = lanesContainerRef.current;
    if (!container || !onBatchSelectCues) {
      onScrub(snapTime(timeFromClientX(e.clientX), snapEnabled, 0.08, snapTargets));
      return;
    }
    const rect = container.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    let dragged = false;

    const onMove = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY);
      if (!dragged && dist < 6) return;
      dragged = true;
      setLassoBox({
        startX: sx,
        startY: sy,
        curX: ev.clientX - rect.left,
        curY: ev.clientY - rect.top,
      });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setLassoBox(null);
      if (!dragged) {
        onScrub(snapTime(timeFromClientX(startClientX), snapEnabled, 0.08, snapTargets));
        return;
      }
      const t1 = timeFromClientX(startClientX);
      const t2 = timeFromClientX(ev.clientX);
      const minY = Math.min(startClientY, ev.clientY);
      const maxY = Math.max(startClientY, ev.clientY);
      const matchedRows: number[] = [];
      const order = charLaneOrderRef.current;
      container.querySelectorAll<HTMLElement>('[data-char-lane-id]').forEach((el) => {
        const id = el.getAttribute('data-char-lane-id');
        if (!id) return;
        const r = el.getBoundingClientRect();
        if (r.bottom >= minY && r.top <= maxY) {
          const idx = order.indexOf(id);
          if (idx >= 0) matchedRows.push(idx);
        }
      });
      if (matchedRows.length === 0) return;
      const picked = selectCuesInBox(project.cues, order, {
        startSec: t1,
        endSec: t2,
        minRow: Math.min(...matchedRows),
        maxRow: Math.max(...matchedRows),
      });
      onBatchSelectCues(picked);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startDragRangeHandle = (e: React.PointerEvent, edge: 'in' | 'out') => {
    e.stopPropagation();
    e.preventDefault();
    const onMove = (ev: PointerEvent) => {
      const t = Number(snapTime(timeFromClientX(ev.clientX), snapEnabled, 0.1, snapTargets).toFixed(2));
      if (edge === 'in' && onSetRangeIn) onSetRangeIn(t);
      if (edge === 'out' && onSetRangeOut) onSetRangeOut(t);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startDragCue = (e: React.PointerEvent, cue: DubCue) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    // CapCut Razor mode: clicking directly on a cue splits it right at the clicked timestamp!
    if (razorMode && onSplitCueAtTime && !cue.locked) {
      const cutSec = Number(timeFromClientX(e.clientX).toFixed(2));
      onSplitCueAtTime(cue.id, cutSec);
      return;
    }

    if (e.shiftKey && onToggleSelectCue) {
      onToggleSelectCue(cue.id, true);
      return;
    }

    const isPartOfMulti = activeSelectionSet.size > 1 && activeSelectionSet.has(cue.id);
    if (!isPartOfMulti) {
      onSelectCue(cue.id);
    }
    if (cue.locked) return;

    const startX = e.clientX;
    let lastDelta = 0;
    const origStart = cue.startSec;
    let hoveredCharId: string | null = cue.characterId;

    const findLaneAtPoint = (clientX: number, clientY: number): string | null => {
      const els = document.elementsFromPoint(clientX, clientY);
      for (const el of els) {
        const attr = (el as HTMLElement).getAttribute?.('data-char-lane-id');
        if (attr) return attr;
      }
      return null;
    };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const raw = Math.max(0, origStart + dx / pxPerSec);
      const snapped = snapTime(raw, snapEnabled, 0.1, snapTargets.filter((t) => t !== origStart));
      const totalDelta = snapped - origStart;

      if (isPartOfMulti && onMoveCuesBatch) {
        const inc = totalDelta - lastDelta;
        if (Math.abs(inc) >= 0.01) {
          onMoveCuesBatch(Array.from(activeSelectionSet), inc);
          lastDelta = totalDelta;
        }
        return;
      }

      const targetLane = findLaneAtPoint(ev.clientX, ev.clientY);
      if (targetLane && targetLane !== hoveredCharId) {
        hoveredCharId = targetLane;
        setHoverLaneCharId(targetLane);
      }

      if (targetLane && targetLane !== cue.characterId && onMoveCueToCharacter) {
        onMoveCueToCharacter(cue.id, targetLane, snapped);
      } else {
        onMoveCueCommit(cue.id, snapped);
      }
    };
    const onUp = () => {
      setHoverLaneCharId(null);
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

  const handleFit = () => {
    const w = scrollRef.current?.clientWidth ?? 800;
    autoFitLockedRef.current = true;
    setPxPerSec(computeResponsiveTimelineZoom(w, totalDurationSec));
  };

  // Restore the last zoom for this project; only auto-fit when none was saved.
  useEffect(() => {
    let saved: number | null = null;
    try {
      saved = zoomFromMap(localStorage.getItem(TIMELINE_ZOOM_KEY), project.id);
    } catch {
      saved = null;
    }
    if (saved != null) {
      autoFitLockedRef.current = true;
      setPxPerSec((prev) =>
        Math.max(zoomBounds.minPxPerSec, Math.min(zoomBounds.maxPxPerSec, saved ?? prev))
      );
    } else {
      autoFitLockedRef.current = false;
    }
  }, [project.id, zoomBounds.minPxPerSec, zoomBounds.maxPxPerSec]);

  useEffect(() => {
    if (!autoFitLockedRef.current) return;
    try {
      localStorage.setItem(
        TIMELINE_ZOOM_KEY,
        upsertZoomMap(localStorage.getItem(TIMELINE_ZOOM_KEY), project.id, pxPerSec)
      );
    } catch {
      /* ignore quota */
    }
  }, [project.id, pxPerSec]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const applyFit = () => {
      if (autoFitLockedRef.current) return;
      if (el.clientWidth < 120) return;
      setPxPerSec(computeResponsiveTimelineZoom(el.clientWidth, totalDurationSec));
    };
    applyFit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(applyFit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [project.id, totalDurationSec]);

  // Non-passive wheel handler: plain wheel scrolls HORIZONTALLY (CapCut-style), Ctrl/Cmd+wheel zooms
  const zoomStateRef = useRef({ pxPerSec, min: zoomBounds.minPxPerSec, max: zoomBounds.maxPxPerSec });
  zoomStateRef.current = { pxPerSec, min: zoomBounds.minPxPerSec, max: zoomBounds.maxPxPerSec };
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        autoFitLockedRef.current = true;
        const { pxPerSec: cur, min, max } = zoomStateRef.current;
        const step = cur < 8 ? (e.deltaY < 0 ? 1.5 : -1.5) : e.deltaY < 0 ? 10 : -10;
        setPxPerSec(Number(Math.max(min, Math.min(max, cur + step)).toFixed(2)));
        return;
      }
      const maxScrollX = Math.max(0, el.scrollWidth - el.clientWidth);
      if (maxScrollX <= 0) return;
      const horizDelta = computeWheelHorizontalDelta(e.deltaX, e.deltaY, e.deltaMode, el.clientWidth);
      if (horizDelta !== 0) {
        e.preventDefault();
        stopFollow();
        el.scrollLeft = Math.max(0, Math.min(maxScrollX, el.scrollLeft + horizDelta));
      }
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, []);

  // Names on the left and clips on the right must share one vertical pixel.
  useEffect(() => {
    const lanes = scrollRef.current;
    const names = headerScrollRef.current;
    if (!lanes || !names) return;
    const from = (src: HTMLDivElement, dst: HTMLDivElement) => {
      if (syncingScrollRef.current) return;
      syncingScrollRef.current = true;
      copyScrollTop(src, dst);
      syncingScrollRef.current = false;
    };
    const onLanes = () => from(lanes, names);
    const onNames = () => from(names, lanes);
    lanes.addEventListener('scroll', onLanes, { passive: true });
    names.addEventListener('scroll', onNames, { passive: true });
    copyScrollTop(lanes, names);
    return () => {
      lanes.removeEventListener('scroll', onLanes);
      names.removeEventListener('scroll', onNames);
    };
  }, []);

  const handleWheel = (_e: React.WheelEvent) => {
    // Handled via non-passive native listener on scrollRef so horizontal panning always wins cleanly.
  };

  // Follow the playhead only while audio is rolling. Dragging the timeline turns it off.
  useEffect(() => {
    if (isPlaying) setAutoFollow(true);
  }, [isPlaying]);

  useEffect(() => {
    if (!shouldAutoFollowPlayhead(autoFollow, isPlaying, scrubActiveRef.current)) return;
    const el = scrollRef.current;
    if (!el) return;
    const px = playheadSec * pxPerSec;
    if (px > el.scrollLeft + el.clientWidth - 40 || px < el.scrollLeft) {
      followScrollingRef.current = true;
      el.scrollLeft = Math.max(0, px - el.clientWidth * 0.25);
      requestAnimationFrame(() => {
        followScrollingRef.current = false;
      });
    }
  }, [autoFollow, isPlaying, playheadSec, pxPerSec]);

  const visibleCharacters = useMemo(
    () => (roleFilter === 'all' ? project.characters : project.characters.filter((c) => c.id === roleFilter)),
    [project.characters, roleFilter]
  );
  const colorByChar = useMemo(
    () => new Map(project.characters.map((c) => [c.id, c.color])),
    [project.characters]
  );

  const canSplitNow = Boolean(findCueToSplit(project.cues, selectedCueId, playheadSec));

  const formatZoom = (val: number) => (val < 10 ? `${val.toFixed(1)}` : `${Math.round(val)}`);

  return (
    <div
      className="relative flex h-full min-h-0 flex-col bg-[var(--bg-panel)]"
      onClick={() => setCtxMenu(null)}
    >
      {/* Clean Single-Line Timeline Toolbar (zero right-edge clipping) */}
      <div className="relative z-30 flex shrink-0 items-center justify-between gap-2 border-b border-overlay/[0.06] bg-[var(--bg-panel)] px-3 py-1.5 text-[12px]">
        <div className="flex min-w-0 items-center gap-1">
          {onUndo && (
            <button
              onClick={onUndo}
              disabled={!canUndo}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-30"
              title="Cofnij (Ctrl+Z)"
              aria-label="Cofnij"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
          )}
          {onRedo && (
            <button
              onClick={onRedo}
              disabled={!canRedo}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-30"
              title="Ponów (Ctrl+Shift+Z)"
              aria-label="Ponów"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          )}

          {(onUndo || onRedo) && <div className="mx-0.5 h-4 w-px bg-[var(--bg-elevated)]" />}

          <button
            onClick={() => onAddCueAtPlayhead()}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-[0_6px_16px_-6px_rgba(182,67,76,0.8)] transition hover:bg-[var(--accent)]"
            title="Dodaj nową kwestię na kursorze (N)"
            aria-label="Dodaj nową kwestię"
          >
            <Plus className="h-4 w-4" />
          </button>

          <button
            onClick={onSplitCueAtPlayhead}
            disabled={!canSplitNow}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-overlay/[0.08] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-[var(--accent)]/60 disabled:opacity-35"
            title="Podziel kwestię na kursorze (Ctrl+B / S)"
            aria-label="Podziel kwestię"
          >
            <Scissors className="h-3.5 w-3.5" />
          </button>

          {onToggleRazorMode && (
            <button
              onClick={onToggleRazorMode}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-semibold transition ${
                razorMode
                  ? 'border-amber-300 bg-amber-500 text-[#080405]'
                  : 'border-overlay/[0.08] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-amber-300/60 hover:text-[var(--text-primary)]'
              }`}
              title="Tryb Żyletki (C): kliknij bezpośrednio w dowolne miejsce kwestii, aby ją przeciąć"
              aria-label="Tryb Żyletki"
              aria-pressed={razorMode}
            >
              <Scissors className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            onClick={() => selectedCueId && onDeleteCue(selectedCueId)}
            disabled={!selectedCueId}
            className="shrink-0 rounded-lg border border-overlay/[0.08] bg-[var(--bg-card)] p-1.5 text-[var(--accent-text)] hover:border-red-400/60 hover:bg-red-500/15 disabled:opacity-30"
            title="Usuń zaznaczoną kwestię (Delete · Shift+Delete = Usuń i dosuń)"
            aria-label="Usuń kwestię"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={() => onAddMarkerAtPlayhead()}
            className="hidden shrink-0 items-center gap-1 rounded-lg border border-overlay/[0.08] bg-[var(--bg-card)] px-2 py-1 text-[var(--text-primary)] hover:border-[var(--accent)]/60 sm:flex"
            title="Dodaj znacznik na kursorze (M)"
            aria-label="Dodaj znacznik"
          >
            <Flag className="h-3.5 w-3.5 text-[var(--text-primary)]" />
          </button>

          <div className="mx-0.5 hidden h-4 w-px bg-[var(--bg-elevated)] sm:block" />

          <StudioSelect
            aria-label="Filtruj role na osi czasu"
            title="Pokaż tylko ścieżkę wybranej roli"
            size="sm"
            className="hidden max-w-[168px] sm:inline-flex"
            value={roleFilter}
            onChange={setRoleFilter}
            options={[
              { value: 'all', label: 'Role', icon: <Users className="h-3.5 w-3.5 text-[var(--accent-text)]" /> },
              ...project.characters.map((ch) => ({
                value: ch.id,
                label: ch.name,
                icon: <CharacterThumb name={ch.name} color={ch.color} avatarUrl={ch.avatarUrl} />,
              })),
            ]}
          />

          <select
            aria-label="Filtruj status kwestii na osi czasu"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'todo' | 'recorded' | 'retake' | 'approved')
            }
            className={`hidden max-w-[100px] rounded-md border px-2 py-1 text-[12px] font-medium focus:outline-none md:block ${
              statusFilter === 'all'
                ? 'border-overlay/[0.08] bg-[var(--bg-card)] text-[var(--text-secondary)]'
                : 'border-emerald-400/45 bg-emerald-400/14 text-emerald-200'
            }`}
            title="Wyróżnij kwestie według statusu"
          >
            <option value="all">Status</option>
            <option value="todo">○ Puste</option>
            <option value="recorded">● Nagrane</option>
            <option value="retake">↻ Poprawka</option>
            <option value="approved">✓ OK</option>
          </select>

          {unrecordedCount > 0 && (
            <div className="hidden shrink-0 items-center overflow-hidden rounded-md border border-overlay/[0.1] bg-overlay/[0.04] lg:inline-flex">
              <button
                type="button"
                onClick={() => handleJumpUnrecorded(-1)}
                className="px-1.5 py-1 text-[12px] font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--accent)]/22 hover:text-[var(--text-primary)]"
                title="Poprzednia nienagrana kwestia"
                aria-label="Poprzednia nienagrana kwestia"
              >
                <SkipBack className="h-3 w-3 text-[var(--accent-text)]" />
              </button>
              <button
                type="button"
                onClick={() => handleJumpUnrecorded(1)}
                className="flex items-center gap-1 border-l border-overlay/[0.08] px-1.5 py-1 text-[12px] font-semibold text-[var(--text-primary)] transition hover:bg-[var(--accent)]/22 hover:text-[var(--text-primary)]"
                title={`Następna nienagrana kwestia (Shift+N) · pozostało: ${unrecordedCount}`}
                aria-label={`Następna nienagrana kwestia (${unrecordedCount})`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                <span className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">{unrecordedCount}</span>
                <SkipForward className="h-3 w-3 text-[var(--accent-text)]" />
              </button>
            </div>
          )}

          {overlappingIds.size > 0 && onResolveOverlaps && (
            <button
              onClick={() => onResolveOverlaps()}
              className="flex shrink-0 items-center gap-1 rounded-lg border border-amber-400/55 bg-amber-500/20 px-2 py-1 text-[12px] font-bold text-amber-200 hover:bg-amber-500/30"
              title="Wykryto nakładające się kwestie tej samej postaci — kliknij, aby je rozsunąć"
            >
              ⚠ {overlappingIds.size}
            </button>
          )}

          {/* Overflow menu for secondary timeline tools */}
          <div className="relative" ref={moreToolsRef}>
            <button
              type="button"
              onClick={() => setMoreToolsOpen((o) => !o)}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-medium transition ${
                moreToolsOpen || showSfxAndMusic || hasRange
                  ? 'border-[var(--accent)]/50 bg-[var(--accent)]/22 text-[var(--text-primary)]'
                  : 'border-overlay/[0.08] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Więcej narzędzi osi czasu: Snap, Śledź, Kopiuj/Wklej, In/Out, SFX/Muzyka, Skrypt PL"
              aria-label="Więcej narzędzi osi czasu"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>

            {moreToolsOpen && (
              <div className="surface-glass animate-fade-up absolute top-full left-0 z-50 mt-2 w-60 space-y-1.5 rounded-2xl border border-overlay/[0.1] p-2 text-xs shadow-[0_20px_50px_rgba(0,0,0,0.75)]">
                <div className="grid grid-cols-2 gap-1">
                  <button
                    onClick={() => setSnapEnabled((v) => !v)}
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[12px] font-medium ${
                      snapEnabled
                        ? 'border-[var(--accent)]/50 bg-[var(--accent)]/20 text-[var(--text-primary)]'
                        : 'border-overlay/[0.08] bg-overlay/[0.03] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Magnet className="h-3.5 w-3.5" /> Snap
                  </button>
                  <button
                    onClick={() => setAutoFollow((v) => !v)}
                    title="Przy odtwarzaniu trzyma kursor w kadrze. Przesunięcie osi samo to wyłącza."
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[12px] font-medium ${
                      autoFollow
                        ? 'border-[var(--accent)]/50 bg-[var(--accent)]/20 text-[var(--text-primary)]'
                        : 'border-overlay/[0.08] bg-overlay/[0.03] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Crosshair className="h-3.5 w-3.5" /> Śledź kursor
                  </button>
                </div>

                {(onCopyCue || onPasteCueAt) && (
                  <div className="grid grid-cols-2 gap-1">
                    {onCopyCue && (
                      <button
                        onClick={() => {
                          if (selectedCueId) onCopyCue(selectedCueId);
                          setMoreToolsOpen(false);
                        }}
                        disabled={!selectedCueId}
                        className="flex items-center justify-center gap-1 rounded-lg border border-overlay/[0.08] bg-overlay/[0.03] px-2 py-1.5 text-[12px] text-[var(--text-primary)] hover:bg-overlay/[0.08] disabled:opacity-35"
                      >
                        <Copy className="h-3.5 w-3.5" /> Kopiuj
                      </button>
                    )}
                    {onPasteCueAt && (
                      <button
                        onClick={() => {
                          onPasteCueAt(playheadSec);
                          setMoreToolsOpen(false);
                        }}
                        disabled={!hasClipboardCue}
                        className="flex items-center justify-center gap-1 rounded-lg border border-overlay/[0.08] bg-overlay/[0.03] px-2 py-1.5 text-[12px] text-[var(--text-primary)] hover:bg-overlay/[0.08] disabled:opacity-35"
                      >
                        <ClipboardPaste className="h-3.5 w-3.5" /> Wklej
                      </button>
                    )}
                  </div>
                )}

                {onSetRangeIn && onSetRangeOut && (
                  <div className="border-t border-overlay/[0.07] pt-1.5">
                    <div className="mb-1 px-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Zakres sceny (In–Out)
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => onSetRangeIn(playheadSec)}
                        className={`flex-1 rounded-lg border px-2 py-1 font-mono-tabular text-[12px] font-bold ${
                          typeof project.rangeInSec === 'number'
                            ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                            : 'border-overlay/[0.08] bg-overlay/[0.03] text-[var(--text-secondary)]'
                        }`}
                      >
                        [ In
                      </button>
                      <button
                        onClick={() => onSetRangeOut(playheadSec)}
                        className={`flex-1 rounded-lg border px-2 py-1 font-mono-tabular text-[12px] font-bold ${
                          typeof project.rangeOutSec === 'number'
                            ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                            : 'border-overlay/[0.08] bg-overlay/[0.03] text-[var(--text-secondary)]'
                        }`}
                      >
                        Out ]
                      </button>
                      {hasRange && onToggleLoopRange && (
                        <button
                          onClick={onToggleLoopRange}
                          className={`rounded-lg border px-2 py-1 text-[12px] font-bold ${
                            loopRange
                              ? 'border-emerald-300 bg-emerald-500 text-emerald-950'
                              : 'border-overlay/[0.08] bg-overlay/[0.03] text-[var(--text-secondary)]'
                          }`}
                        >
                          ↻
                        </button>
                      )}
                      {(typeof project.rangeInSec === 'number' || typeof project.rangeOutSec === 'number') && onClearRange && (
                        <button
                          onClick={onClearRange}
                          className="rounded-lg border border-overlay/[0.08] px-2 py-1 text-[12px] text-rose-300 hover:bg-rose-500/15"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-1 border-t border-overlay/[0.07] pt-1.5">
                  <button
                    onClick={() => {
                      onAddMarkerAtPlayhead();
                      setMoreToolsOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-[var(--text-primary)] hover:bg-overlay/[0.07] sm:hidden"
                  >
                    <Flag className="h-3.5 w-3.5 text-[var(--text-primary)]" /> Dodaj znacznik (M)
                  </button>
                  <button
                    onClick={() => {
                      setShowExtraLanes((v) => !v);
                      setMoreToolsOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[12px] font-medium ${
                      showSfxAndMusic
                        ? 'bg-purple-500/20 text-purple-200'
                        : 'text-[var(--text-primary)] hover:bg-overlay/[0.07]'
                    }`}
                  >
                    <span>Ścieżki SFX i Muzyka</span>
                    <span className="text-[12px] font-bold">{showSfxAndMusic ? 'WŁ.' : 'WYŁ.'}</span>
                  </button>
                  {showPilotScriptBtn && onLoadPilotScript && (
                    <button
                      onClick={() => {
                        onLoadPilotScript();
                        setMoreToolsOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg border border-emerald-400/35 bg-emerald-400/12 px-2 py-1.5 text-left text-[12px] font-semibold text-emerald-200 hover:bg-emerald-400/22"
                    >
                      Skrypt PL (Pilot)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Zoom Controls */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={() => {
              autoFitLockedRef.current = true;
              setPxPerSec((z) =>
                Number(Math.max(zoomBounds.minPxPerSec, z * (z <= 12 ? 0.65 : 0.78)).toFixed(2))
              );
            }}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            aria-label="Oddal oś czasu"
            title="Oddal oś czasu (Ctrl+Scroll)"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <input
            type="range"
            min={zoomBounds.minPxPerSec}
            max={zoomBounds.maxPxPerSec}
            step={zoomBounds.minPxPerSec < 2 ? 0.5 : 1}
            value={pxPerSec}
            onChange={(e) => {
              autoFitLockedRef.current = true;
              setPxPerSec(Number(e.target.value));
            }}
            className="studio-range hidden w-24 md:block"
            aria-label="Zoom osi czasu"
          />
          <button
            onClick={() => {
              autoFitLockedRef.current = true;
              setPxPerSec((z) =>
                Number(Math.min(zoomBounds.maxPxPerSec, z < 4 ? z + 2 : z * 1.28).toFixed(2))
              );
            }}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            aria-label="Przybliż oś czasu"
            title="Przybliż oś czasu (Ctrl+Scroll)"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={handleFit}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-overlay/[0.08] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            title="Dopasuj cały film / odcinek do szerokości ekranu"
            aria-label="Dopasuj cały projekt"
          >
            <Maximize className="h-3.5 w-3.5" />
          </button>
          <span
            className="font-mono-tabular hidden text-[12px] text-[var(--text-muted)] sm:inline"
            title="Aktualna skala osi czasu (piksele na sekundę)"
          >
            {formatZoom(pxPerSec)}×
          </span>
        </div>
      </div>

      {/* Multi-select batch toolbar when 2+ cues selected via Shift+Click */}
      {activeSelectionSet.size > 1 && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--accent)]/40 bg-[var(--accent)]/16 px-3 py-1 text-[12px] text-[var(--accent-ink)]">
          <span className="font-bold">
            Zaznaczono {activeSelectionSet.size} kwestii (Shift+klik dodaje/odejmuje · przeciągnij, aby przesunąć razem)
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {onBatchMoveToCharacter && project.characters.length > 0 && (
              <select
                defaultValue=""
                onChange={(e) => {
                  const cid = e.target.value;
                  if (!cid) return;
                  onBatchMoveToCharacter(Array.from(activeSelectionSet), cid);
                  e.target.value = '';
                }}
                aria-label="Przenieś zaznaczone kwestie na postać"
                className="rounded-md border border-overlay/15 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[12px] font-semibold text-[var(--text-primary)]"
              >
                <option value="">Przenieś na…</option>
                {project.characters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </select>
            )}
            {onBatchSetStatus && (
              <>
                <button
                  onClick={() => onBatchSetStatus(Array.from(activeSelectionSet), 'approved')}
                  className="rounded-md bg-emerald-500/25 px-2 py-0.5 text-[12px] font-bold text-emerald-200 hover:bg-emerald-500/35"
                >
                  Oznacz OK
                </button>
                <button
                  onClick={() => onBatchSetStatus(Array.from(activeSelectionSet), 'retake')}
                  className="rounded-md bg-amber-500/25 px-2 py-0.5 text-[12px] font-bold text-amber-200 hover:bg-amber-500/35"
                >
                  Do powtórki
                </button>
              </>
            )}
            {onBatchDeleteCues && (
              <button
                onClick={() => onBatchDeleteCues(Array.from(activeSelectionSet))}
                className="rounded-md bg-red-500/30 px-2 py-0.5 text-[12px] font-bold text-red-100 hover:bg-red-500/45"
              >
                Usuń zaznaczone
              </button>
            )}
            {onClearSelection && (
              <button
                onClick={onClearSelection}
                className="rounded-md bg-black/35 px-2 py-0.5 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-black/55"
              >
                Odznacz
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Split: Fixed Track Headers + Scrollable Lanes */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Track Headers */}
        <div
          ref={headerScrollRef}
          className="flex w-[150px] shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r border-[var(--border-strong)] bg-[var(--bg-panel)] sm:w-[228px]"
        >
          {/* Ruler corner (matches 20px Chapters lane + 24px Time Ruler = 44px) */}
          <div
            className="flex shrink-0 flex-col justify-end border-b border-[var(--border-strong)] px-2.5 pb-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
            style={laneBox(TIMELINE_LANE_PX.ruler)}
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-[var(--text-muted)]">Rozdz.</span>
              <span className="font-mono-tabular text-[12px] text-[var(--text-primary)]">{formatClock(totalDurationSec)}</span>
            </div>
            <div className="text-[12px] text-[var(--text-muted)]">Ścieżki</div>
          </div>

          {/* Video lane header */}
          <div
            onContextMenu={(e) => {
              e.preventDefault();
              setCtxMenu({ kind: 'video', x: e.clientX, y: e.clientY, timeSec: playheadSec });
            }}
            className="flex shrink-0 items-center justify-between gap-1 border-b border-[var(--border-strong)] px-2.5 text-[12px] font-semibold text-[var(--text-secondary)]"
            style={laneBox(TIMELINE_LANE_PX.video)}
            title="Kliknij prawym, aby wgrać/zmienić MP4"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <Film className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
              <span className="truncate">Wideo</span>
            </div>
            {onTriggerImportVideo && (
              <button
                onClick={onTriggerImportVideo}
                className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[12px] font-bold text-[var(--accent-ink)] hover:bg-[var(--bg-elevated)]"
                title="Wgraj lub podmień plik MP4"
              >
                MP4
              </button>
            )}
          </div>

          {/* Original Audio — a real track, not a mute chip mixed into the list */}
          <div
            onContextMenu={(e) => {
              e.preventDefault();
              setCtxMenu({ kind: 'orig', x: e.clientX, y: e.clientY, timeSec: playheadSec });
            }}
            className="flex shrink-0 items-center justify-between gap-1 border-b border-[var(--border-strong)] bg-emerald-950/25 px-2.5"
            style={laneBox(TIMELINE_LANE_PX.original)}
          >
            <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-emerald-100">
              {project.originalAudio.muted ? (
                <VolumeX className="h-3.5 w-3.5 shrink-0 text-red-300" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              )}
              <span className="truncate">{project.originalAudio.muted ? 'Oryginał wyciszony' : 'Oryginał'}</span>
            </div>
            <button
              onClick={() => onUpdateOrig({ muted: !project.originalAudio.muted })}
              className={`rounded px-1.5 py-0.5 text-[12px] font-bold ${
                project.originalAudio.muted
                  ? 'bg-rose-500 text-white'
                  : 'bg-overlay/[0.06] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title={project.originalAudio.muted ? 'Odcisz oryginalny głos filmu' : 'Wycisz oryginalny głos filmu'}
            >
              M
            </button>
          </div>

          {/* Subtitles lane header right under Original Audio */}
          <div
            className="flex shrink-0 items-center gap-2 border-b border-[var(--border-strong)] bg-[var(--bg-elevated)]/80 px-2.5 text-[12px] font-semibold text-[var(--text-secondary)]"
            style={laneBox(TIMELINE_LANE_PX.subtitles)}
          >
            <Subtitles className="h-3 w-3 shrink-0 text-[var(--text-primary)]" />
            <span className="truncate">Napisy ({project.cues.length})</span>
          </div>

          {/* Character Dub Lanes */}
          {visibleCharacters.map((ch) => {
            const totalForChar = cueCountByChar.get(ch.id) ?? 0;
            const recForChar = recordedCountByChar.get(ch.id) ?? 0;
            const pctForChar = totalForChar > 0 ? Math.round((recForChar / totalForChar) * 100) : 0;
            return (
              <div
                key={ch.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setCtxMenu({ kind: 'header', x: e.clientX, y: e.clientY, characterId: ch.id });
                }}
                className="flex shrink-0 flex-col justify-center gap-0.5 overflow-hidden border-b border-[var(--border-strong)] px-2.5 transition-colors hover:bg-overlay/[0.02]"
                style={{ ...laneBox(TIMELINE_LANE_PX.character), borderLeft: `3px solid ${ch.color}` }}
                title={`${ch.name} — nagrano ${recForChar}/${totalForChar} kwestii (${pctForChar}%) · prawy klik: opcje`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <CharacterThumb name={ch.name} color={ch.color} avatarUrl={ch.avatarUrl} />
                    <span className="truncate text-[12px] font-semibold text-[var(--text-primary)]">{ch.name}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      onClick={() => onUpdateCharacter(ch.id, { muted: !ch.muted })}
                      className={`rounded px-1 py-0.5 text-[12px] font-bold transition ${
                        ch.muted ? 'bg-rose-500 text-white' : 'bg-overlay/[0.06] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      title="Wycisz (Mute)"
                    >
                      M
                    </button>
                    <button
                      onClick={() => onUpdateCharacter(ch.id, { solo: !ch.solo })}
                      className={`rounded px-1 py-0.5 text-[12px] font-bold transition ${
                        ch.solo ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]' : 'bg-overlay/[0.06] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      title="Solo"
                    >
                      S
                    </button>
                    <button
                      onClick={() => onUpdateCharacter(ch.id, { armed: !ch.armed })}
                      className={`rounded px-1 py-0.5 text-[12px] font-bold transition ${
                        ch.armed ? 'bg-[var(--accent)] text-white' : 'bg-overlay/[0.06] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      title="Uzbrój do nagrywania"
                    >
                      R
                    </button>
                    {totalForChar > 0 && (
                      <button
                        type="button"
                        onClick={() => downloadRolePack(project, ch)}
                        className="hidden rounded bg-overlay/[0.05] p-0.5 text-[var(--text-secondary)] sm:block transition hover:bg-overlay/[0.14] hover:text-[var(--text-primary)]"
                        title={`Pobierz paczkę roli (.txt) dla ${ch.name} — gotowa na telefon`}
                        aria-label={`Pobierz paczkę roli dla ${ch.name}`}
                      >
                        <Download className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={ch.volume}
                    onChange={(e) => onUpdateCharacter(ch.id, { volume: Number(e.target.value) })}
                    className="studio-range min-w-0 flex-1"
                    aria-label={`Głośność: ${ch.name}`}
                  />
                  {totalForChar > 0 && (
                    <span
                      className={`shrink-0 font-mono-tabular text-[12px] font-semibold ${
                        recForChar === totalForChar ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {recForChar}/{totalForChar}
                    </span>
                  )}
                </div>
                {totalForChar > 0 && (
                  <div className="h-[2px] w-full overflow-hidden rounded-full bg-overlay/[0.07]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pctForChar}%`,
                        backgroundColor: recForChar === totalForChar ? '#34d399' : ch.color,
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}

          {showSfxAndMusic && (
            <>
              {/* SFX lane header */}
              <div
                className="flex shrink-0 items-center gap-2 border-b border-[var(--border-strong)] px-2.5 text-[12px] font-semibold text-purple-200"
                style={laneBox(TIMELINE_LANE_PX.sfx)}
              >
                <Sparkles className="h-3.5 w-3.5 text-purple-400" />
                <span>SFX ({project.sfxClips.length})</span>
              </div>

              {/* Music lane header */}
              <div
                onContextMenu={(e) => {
                  e.preventDefault();
                  setCtxMenu({ kind: 'music', x: e.clientX, y: e.clientY, timeSec: playheadSec });
                }}
                className="flex shrink-0 items-center justify-between gap-1 px-2.5"
                style={laneBox(TIMELINE_LANE_PX.music)}
              >
                <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-emerald-200">
                  <Music className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate">Muzyka</span>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    onClick={() => onUpdateMusic({ muted: !project.music.muted })}
                    className={`rounded px-1.5 py-0.5 text-[12px] font-bold ${
                      project.music.muted ? 'bg-red-500 text-white' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    M
                  </button>
                  <button
                    onClick={() => onUpdateMusic({ solo: !project.music.solo })}
                    className={`rounded px-1.5 py-0.5 text-[12px] font-bold ${
                      project.music.solo ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    S
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Scrollable Tracks Area */}
        <div
          ref={scrollRef}
          onWheel={handleWheel}
          className="relative flex-1 overflow-x-auto overflow-y-auto bg-[var(--bg-root)]"
        >
          <div ref={lanesContainerRef} className="relative" style={{ width: trackWidth }}>
            {lassoBox && (
              <div
                className="pointer-events-none absolute z-40 rounded border border-[var(--accent)] bg-[var(--accent)]/20"
                style={{
                  left: Math.min(lassoBox.startX, lassoBox.curX),
                  top: Math.min(lassoBox.startY, lassoBox.curY),
                  width: Math.abs(lassoBox.curX - lassoBox.startX),
                  height: Math.abs(lassoBox.curY - lassoBox.startY),
                }}
              />
            )}
            {/* Sticky Chapters Lane + Clean Time Ruler (separated so labels NEVER collide) */}
            <div
              className="sticky top-0 z-20 select-none overflow-hidden border-b border-overlay/[0.065] bg-[var(--bg-panel)]"
              style={laneBox(TIMELINE_LANE_PX.ruler)}
            >
              {/* Row 1: Chapter / Marker Pins (20px) */}
              <div className="relative h-5 border-b border-overlay/[0.04] bg-[var(--bg-panel)]">
                {markerLayout.map(({ marker: mk, leftPx, showLabel }) => (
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
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setCtxMenu({ kind: 'marker', x: e.clientX, y: e.clientY, markerId: mk.id });
                    }}
                    className={`absolute top-0.5 z-30 flex items-center rounded shadow transition hover:z-40 hover:brightness-110 ${
                      showLabel ? 'h-4 gap-1 px-1.5 text-[12px] font-bold text-[#080405]' : 'h-3.5 w-3.5 justify-center'
                    }`}
                    style={{ left: leftPx, backgroundColor: mk.color }}
                    title={`${mk.label} (${formatClock(mk.timeSec)}) — klik = skocz, PPM = opcje, dwuklik = usuń`}
                  >
                    <Flag className="h-2.5 w-2.5 shrink-0 text-[#080405]" />
                    {showLabel && <span className="max-w-[92px] truncate">{mk.label}</span>}
                  </button>
                ))}
              </div>

              {/* Row 2: Pure Time Ruler (24px) */}
              <div
                className="relative flex h-6 cursor-ew-resize items-end"
                onPointerDown={handleRulerPointerDown}
                onPointerMove={handleRulerPointerMove}
                onPointerUp={handleRulerPointerUp}
              >
                {rulerTicks.map((s) => (
                  <div
                    key={s}
                    className="pointer-events-none absolute bottom-0 border-l border-[var(--border-strong)] pl-1 text-[12px] leading-none text-[var(--text-secondary)] font-mono-tabular"
                    style={{ left: s * pxPerSec, height: s % (rulerStep * 2) === 0 ? 17 : 9 }}
                  >
                    {formatClock(s)}
                  </div>
                ))}

                {/* Draggable In–Out Range Handles on Ruler */}
                {typeof project.rangeInSec === 'number' && onSetRangeIn && (
                  <div
                    onPointerDown={(e) => startDragRangeHandle(e, 'in')}
                    className="absolute top-0 bottom-0 z-30 flex w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-l bg-emerald-500 text-[12px] font-black text-emerald-950 shadow"
                    style={{ left: project.rangeInSec * pxPerSec }}
                    title={`Przeciągnij początek zakresu In (${formatClock(project.rangeInSec)})`}
                  >
                    [
                  </div>
                )}
                {typeof project.rangeOutSec === 'number' && onSetRangeOut && (
                  <div
                    onPointerDown={(e) => startDragRangeHandle(e, 'out')}
                    className="absolute top-0 bottom-0 z-30 flex w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-r bg-emerald-500 text-[12px] font-black text-emerald-950 shadow"
                    style={{ left: project.rangeOutSec * pxPerSec }}
                    title={`Przeciągnij koniec zakresu Out (${formatClock(project.rangeOutSec)})`}
                  >
                    ]
                  </div>
                )}
              </div>
            </div>

            {/* Video / Razor-Sharp Windowed Filmstrip Track */}
            <div
              onPointerDown={handleEmptyLanePointerDown}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtxMenu({
                  kind: 'video',
                  x: e.clientX,
                  y: e.clientY,
                  timeSec: timeFromClientX(e.clientX),
                });
              }}
              className="relative flex items-center overflow-hidden border-b border-[var(--border-strong)] bg-[var(--bg-panel)]"
              style={laneBox(TIMELINE_LANE_PX.video)}
            >
              {project.video.thumbnails && project.video.thumbnails.length > 0 ? (() => {
                const stripW = Math.max(86, (project.video.durationSec ?? totalDurationSec) * pxPerSec);
                const tiles = computeVisibleVideoTiles(
                  stripW,
                  project.video.thumbnails.length,
                  scrollWindow.left,
                  scrollWindow.width,
                  86
                );
                return (
                  <div
                    className="pointer-events-none relative h-full overflow-hidden rounded-sm border-y border-[var(--accent)]/35 bg-[var(--bg-root)]"
                    style={{ width: stripW }}
                  >
                    {tiles.map((tile) => (
                      <img
                        key={tile.index}
                        src={project.video.thumbnails![tile.thumbIndex]}
                        alt=""
                        className="absolute top-0 bottom-0 h-full border-r border-black/55 object-cover"
                        style={{ left: tile.leftPx, width: tile.widthPx }}
                        draggable={false}
                      />
                    ))}
                    {project.video.fileName && (
                      <span
                        className="sticky left-2 top-1 inline-flex items-center rounded bg-black/65 px-1.5 py-0.5 text-[12px] font-semibold text-white/90 backdrop-blur-sm"
                      >
                        {project.video.fileName}
                      </span>
                    )}
                  </div>
                );
              })() : (
                <div
                  onClick={() => onTriggerImportVideo?.()}
                  className="flex h-8 cursor-pointer items-center rounded border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
                  style={{ width: Math.max(220, (project.video.durationSec ?? totalDurationSec) * pxPerSec) }}
                >
                  {project.video.fileName ||
                    (project.video.youtubeId
                      ? `YT: ${project.video.youtubeTitle || project.video.youtubeId} — kliknij lub PPM, aby podmienić na MP4`
                      : 'Kliknij tutaj lub upuść MP4, aby wczytać film')}
                </div>
              )}
            </div>

            {/* Original Audio Track (1-click mute bar) */}
            <div
              onPointerDown={handleEmptyLanePointerDown}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtxMenu({
                  kind: 'orig',
                  x: e.clientX,
                  y: e.clientY,
                  timeSec: timeFromClientX(e.clientX),
                });
              }}
              className="relative flex items-center overflow-hidden border-b border-[var(--border-strong)] bg-emerald-950/20"
              style={laneBox(TIMELINE_LANE_PX.original)}
            >
              {project.originalAudio.waveform && project.originalAudio.waveform.length > 0 ? (
                <div
                  className={`pointer-events-none flex h-8 items-center gap-[1px] overflow-hidden rounded border px-1 ${
                    project.originalAudio.muted
                      ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)]/65 opacity-30'
                      : 'border-emerald-400/40 bg-emerald-400/10'
                  }`}
                  style={{ width: Math.max(120, (project.originalAudio.durationSec ?? totalDurationSec) * pxPerSec) }}
                >
                  {project.originalAudio.waveform.map((v, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-full bg-emerald-400"
                      style={{ height: `${Math.max(10, Math.round(v * 90))}%` }}
                    />
                  ))}
                </div>
              ) : (
                <div
                  className={`pointer-events-none flex h-7 items-center rounded border px-3 text-[12px] ${
                    project.originalAudio.muted
                      ? 'border-[var(--accent)]/35 bg-[var(--accent)]/12 text-[var(--accent-ink)]'
                      : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
                  }`}
                  style={{ width: Math.max(240, (project.video.durationSec ?? totalDurationSec) * pxPerSec) }}
                >
                  {project.video.videoId
                    ? project.originalAudio.muted
                      ? 'Oryginalny głos filmu wyciszony — słychać tylko nasze nagrywki'
                      : 'Oryginalny głos z pliku MP4 — wycisz przyciskiem M po lewej'
                    : 'Głos oryginalny pojawi się po wgraniu pliku MP4/WebM'}
                </div>
              )}
            </div>

            {/* Subtitles: a thin index, not a second copy of the dub clips */}
            <div
              onPointerDown={handleEmptyLanePointerDown}
              className="relative overflow-hidden border-b border-[var(--border-strong)] bg-[var(--bg-elevated)]/70"
              style={laneBox(TIMELINE_LANE_PX.subtitles)}
            >
              {project.cues
                .filter(
                  (cue) =>
                    cue.id === selectedCueId ||
                    isRangeVisibleInWindow(
                      cue.startSec,
                      cue.startSec + getCueEffectiveDuration(cue),
                      pxPerSec,
                      scrollWindow.left,
                      scrollWindow.width,
                      360
                    )
                )
                .map((cue) => {
                const dur = getCueEffectiveDuration(cue);
                const w = Math.max(2, dur * pxPerSec);
                const color = colorByChar.get(cue.characterId) ?? '#a1a1aa';
                return (
                  <button
                    key={cue.id}
                    onClick={() => {
                      onSelectCue(cue.id);
                      onScrub(cue.startSec);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onSelectCue(cue.id);
                      setCtxMenu({ kind: 'cue', x: e.clientX, y: e.clientY, cueId: cue.id });
                    }}
                    className={`absolute top-[5px] h-3 rounded-sm ${
                      cue.id === selectedCueId ? 'z-10 ring-1 ring-[var(--accent)]' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ left: cue.startSec * pxPerSec, width: w, backgroundColor: color }}
                    title={`${cue.text} (PPM = menu kontekstowe)`}
                  />
                );
              })}
            </div>

            {/* Character Dubbing Lanes */}
            {visibleCharacters.map((ch) => {
              const cues = project.cues.filter((c) => c.characterId === ch.id);
              return (
                <div
                  key={ch.id}
                  data-char-lane-id={ch.id}
                  onPointerDown={handleEmptyLanePointerDown}
                  onContextMenu={(e) => {
                    if (e.target !== e.currentTarget) return;
                    e.preventDefault();
                    setCtxMenu({
                      kind: 'lane',
                      x: e.clientX,
                      y: e.clientY,
                      characterId: ch.id,
                      timeSec: Number(timeFromClientX(e.clientX).toFixed(2)),
                    });
                  }}
                  className={`relative overflow-hidden border-b border-[var(--border-strong)] transition-colors ${ch.muted ? 'opacity-40' : ''} ${
                    hoverLaneCharId === ch.id && ch.id !== (project.cues.find((x) => x.id === selectedCueId)?.characterId)
                      ? 'ring-2 ring-inset ring-[var(--accent)]/70'
                      : ''
                  } ${razorMode ? 'cursor-crosshair' : ''}`}
                  style={{
                    ...laneBox(TIMELINE_LANE_PX.character),
                    backgroundColor: hoverLaneCharId === ch.id ? 'var(--bg-elevated)' : 'var(--bg-panel)',
                  }}
                >
                  {cues
                    .filter(
                      (cue) =>
                        activeSelectionSet.has(cue.id) ||
                        isRangeVisibleInWindow(
                          cue.startSec,
                          cue.startSec + getCueEffectiveDuration(cue),
                          pxPerSec,
                          scrollWindow.left,
                          scrollWindow.width,
                          360
                        )
                    )
                    .map((cue) => {
                    const dur = getCueEffectiveDuration(cue);
                    const cps = computeCps(cue.text, dur);
                    const highCps = cps > HIGH_CPS_THRESHOLD;
                    const matchesStatus =
                      statusFilter === 'all' ||
                      (statusFilter === 'todo' && cue.takes.length === 0) ||
                      (statusFilter === 'recorded' && cue.takes.length > 0) ||
                      (statusFilter === 'retake' && cue.reviewStatus === 'retake') ||
                      (statusFilter === 'approved' && cue.reviewStatus === 'approved');
                    const isSelected = activeSelectionSet.has(cue.id);
                    const isOverlapping = overlappingIds.has(cue.id);
                    const take = cue.takes.find((t) => t.id === cue.activeTakeId);
                    const rawW = dur * pxPerSec;
                    const lod = getCueClipLod(rawW);
                    const w = Math.max(pxPerSec < 2 ? 3 : 6, rawW);
                    const peerRecording = recordingCueByPeer?.[cue.id];
                    const reviewStripe =
                      cue.reviewStatus === 'approved'
                        ? '#34d399'
                        : cue.reviewStatus === 'retake'
                        ? '#dc717a'
                        : cue.reviewStatus === 'review'
                        ? '#fbbf24'
                        : null;
                    return (
                      <div
                        key={cue.id}
                        onPointerDown={(e) => startDragCue(e, cue)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onSelectCue(cue.id);
                          setCtxMenu({ kind: 'cue', x: e.clientX, y: e.clientY, cueId: cue.id });
                        }}
                        className={`group absolute top-2 flex h-10 cursor-grab select-none flex-col justify-between overflow-hidden transition-shadow active:cursor-grabbing ${
                          lod === 'dot' ? 'rounded-sm border-0' : 'rounded-lg border px-2 py-1'
                        } ${
                          !matchesStatus && !isSelected ? 'opacity-25 saturate-50' : ''
                        } ${
                          peerRecording
                            ? 'z-20 ring-2 ring-[var(--accent)] shadow-[0_0_16px_rgba(0,0,0,0.55)]'
                            : isSelected
                            ? 'z-10 ring-2 ring-overlay shadow-lg'
                            : isOverlapping && lod !== 'dot'
                            ? 'z-10 ring-2 ring-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.45)]'
                            : 'hover:brightness-125'
                        }`}
                        title={
                          highCps
                            ? `${cue.text} · Tempo: ${cps} zn./s (gęste — sprawdź czy zmieści się w czasie)`
                            : `${cue.text} · ${cps} zn./s`
                        }
                        style={{
                          left: cue.startSec * pxPerSec,
                          width: w,
                          backgroundColor:
                            lod === 'dot'
                              ? take
                                ? ch.color
                                : `${ch.color}99`
                              : take
                              ? `${ch.color}38`
                              : `${ch.color}1c`,
                          borderColor: peerRecording
                            ? '#dc717a'
                            : isSelected
                            ? '#f4f4f5'
                            : take
                            ? ch.color
                            : `${ch.color}66`,
                        }}
                      >
                        {lod !== 'dot' && highCps && (
                          <div
                            className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-amber-400/90"
                            aria-hidden="true"
                          />
                        )}
                        {reviewStripe && (
                          <div
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]"
                            style={{ backgroundColor: reviewStripe }}
                          />
                        )}
                        {lod === 'full' && cue.fadeInSec > 0.03 && (
                          <div
                            className="pointer-events-none absolute top-0 bottom-0 left-0 bg-gradient-to-r from-black/50 to-transparent"
                            style={{ width: Math.min(w / 2, cue.fadeInSec * pxPerSec) }}
                          />
                        )}
                        {lod === 'full' && cue.fadeOutSec > 0.03 && (
                          <div
                            className="pointer-events-none absolute top-0 right-0 bottom-0 bg-gradient-to-l from-black/50 to-transparent"
                            style={{ width: Math.min(w / 2, cue.fadeOutSec * pxPerSec) }}
                          />
                        )}

                        {lod !== 'dot' && take?.waveform && (
                          <div className="pointer-events-none absolute inset-x-1 bottom-0.5 flex h-5 items-center gap-[1px] opacity-65">
                            {take.waveform.map((v, i) => (
                              <div
                                key={i}
                                className="flex-1 rounded-full"
                                style={{ height: `${Math.max(12, Math.round(v * 100))}%`, backgroundColor: ch.color }}
                              />
                            ))}
                          </div>
                        )}

                        {lod !== 'dot' && (
                          <div className="relative z-10 flex items-center justify-between gap-1 text-[12px]">
                            <span className="truncate font-semibold text-[var(--text-primary)] drop-shadow">{cue.text}</span>
                            {lod === 'full' && (
                              <div className="flex shrink-0 items-center gap-0.5">
                                {isOverlapping && (
                                  <span
                                    className="rounded bg-amber-500 px-1 text-[12px] font-black text-[#1c1003]"
                                    title="Nakłada się z inną kwestią tej samej postaci — kliknij Rozsuń kolizje"
                                  >
                                    !
                                  </span>
                                )}
                                {peerRecording && (
                                  <span className="animate-pulse rounded bg-[var(--accent)] px-1 text-[12px] font-bold text-white">
                                    REC · {peerRecording.slice(0, 8)}
                                  </span>
                                )}
                                {(cue.comments?.some((cm) => !cm.resolved) ?? false) && (
                                  <span
                                    className="rounded bg-overlay/15 px-1 text-[12px] font-bold text-[var(--text-primary)]"
                                    title="Otwarte komentarze do kwestii"
                                  >
                                    {cue.comments!.filter((cm) => !cm.resolved).length} uw.
                                  </span>
                                )}
                                {cue.locked && <Lock className="h-2.5 w-2.5 text-amber-300" />}
                                {cue.takes.length > 0 ? (
                                  <span className="rounded bg-emerald-500/80 px-1 text-[12px] font-bold text-[#080405]">
                                    T{cue.takes.length}
                                  </span>
                                ) : (
                                  <span className="rounded bg-black/50 px-1 text-[12px] text-[var(--text-secondary)]">demo</span>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* CapCut-style Visible Edge Trim Handles (only on full-size clips) */}
                        {lod === 'full' && !cue.locked && (
                          <>
                            <div
                              onPointerDown={(e) => startTrimCue(e, cue, 'left')}
                              className={`absolute top-0 bottom-0 left-0 flex w-2.5 cursor-ew-resize items-center justify-center transition ${
                                isSelected ? 'bg-[var(--text-primary)]/85' : 'bg-overlay/0 group-hover:bg-[var(--text-primary)]/55'
                              }`}
                              title="Przytnij początek (przeciągnij)"
                            >
                              <div className={`h-4 w-0.5 rounded-full ${isSelected ? 'bg-[var(--bg-root)]/70' : 'bg-transparent group-hover:bg-[var(--bg-root)]/60'}`} />
                            </div>
                            <div
                              onPointerDown={(e) => startTrimCue(e, cue, 'right')}
                              className={`absolute top-0 right-0 bottom-0 flex w-2.5 cursor-ew-resize items-center justify-center transition ${
                                isSelected ? 'bg-[var(--text-primary)]/85' : 'bg-overlay/0 group-hover:bg-[var(--text-primary)]/55'
                              }`}
                              title="Przytnij koniec (przeciągnij)"
                            >
                              <div className={`h-4 w-0.5 rounded-full ${isSelected ? 'bg-[var(--bg-root)]/70' : 'bg-transparent group-hover:bg-[var(--bg-root)]/60'}`} />
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {showSfxAndMusic && (
              <>
                {/* SFX Track */}
                <div
                  onPointerDown={handleEmptyLanePointerDown}
                  className="relative overflow-hidden border-b border-[var(--border-strong)] bg-[var(--bg-panel)]"
                  style={laneBox(TIMELINE_LANE_PX.sfx)}
                >
                  {project.sfxClips.map((sfx) => (
                    <div
                      key={sfx.id}
                      onPointerDown={(e) => startDragSfx(e, sfx)}
                      onDoubleClick={() => onDeleteSfx(sfx.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onSelectSfx(sfx.id);
                        setCtxMenu({ kind: 'sfx', x: e.clientX, y: e.clientY, sfxId: sfx.id });
                      }}
                      className={`absolute top-1.5 flex h-7 cursor-grab items-center justify-between gap-1 rounded-md border px-2 text-[12px] font-semibold text-[var(--text-primary)] ${
                        sfx.id === selectedSfxId ? 'ring-2 ring-[var(--accent)]' : ''
                      }`}
                      style={{
                        left: sfx.startSec * pxPerSec,
                        width: Math.max(44, sfx.durationSec * pxPerSec),
                        backgroundColor: `${sfx.color ?? '#a855f7'}36`,
                        borderColor: sfx.color ?? '#a855f7',
                      }}
                      title={`${sfx.label} — przeciągnij, PPM = opcje, dwuklik = usuń`}
                    >
                      <span className="truncate">{sfx.label}</span>
                    </div>
                  ))}
                </div>

                {/* Music Bed + Ducking Curve Track */}
                <div
                  onPointerDown={handleEmptyLanePointerDown}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setCtxMenu({
                      kind: 'music',
                      x: e.clientX,
                      y: e.clientY,
                      timeSec: timeFromClientX(e.clientX),
                    });
                  }}
                  className="relative overflow-hidden bg-[var(--bg-panel)]"
                  style={laneBox(TIMELINE_LANE_PX.music)}
                >
                  {project.music.id !== 'none' ? (
                    <div
                      className={`pointer-events-none relative flex h-10 translate-y-1 items-center overflow-hidden rounded border ${
                        project.music.muted
                          ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)]/50 opacity-35'
                          : 'border-emerald-500/45 bg-emerald-500/12'
                      }`}
                      style={{ width: totalDurationSec * pxPerSec }}
                    >
                      <span className="relative z-10 px-2 text-[12px] font-semibold text-emerald-200">
                        ♪ {project.music.id === 'custom' ? project.music.customFileName || 'Własny podkład' : project.music.id.toUpperCase()}
                        {project.music.duckingEnabled ? ` · Duck −${project.music.duckAmountDb} dB` : ''}
                      </span>
                      {duckPath && (
                        <svg
                          className="absolute inset-0 h-full w-full"
                          preserveAspectRatio="none"
                          viewBox={`0 0 ${totalDurationSec * pxPerSec} 38`}
                        >
                          <path d={duckPath} fill="none" stroke="#f4f4f5" strokeWidth="1.8" opacity="0.88" />
                        </svg>
                      )}
                    </div>
                  ) : (
                    <div className="pointer-events-none flex h-full items-center px-3 text-[12px] text-[var(--text-muted)]">
                      Brak podkładu — wybierz muzykę w zakładce „Mikser & Audio”
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Range In–Out highlight band (CapCut scene export selection) */}
            {hasRange && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-[15] border-x-2 border-emerald-400/75 bg-emerald-400/[0.08]"
                style={{
                  left: project.rangeInSec! * pxPerSec,
                  width: Math.max(4, (project.rangeOutSec! - project.rangeInSec!) * pxPerSec),
                }}
              >
                <span className="sticky top-0 inline-block rounded-br bg-emerald-500 px-1.5 py-0.5 text-[12px] font-bold uppercase text-emerald-950">
                  In–Out · {(project.rangeOutSec! - project.rangeInSec!).toFixed(1)}s
                </span>
              </div>
            )}

            {/* Playhead Vertical Line */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-[2px] bg-[var(--text-primary)] shadow-[0_0_10px_rgba(246,238,238,0.65)]"
              style={{ left: playheadSec * pxPerSec }}
            >
              <div className="h-3 w-3 -translate-x-[5px] rounded-b-sm bg-[var(--text-primary)]" />
            </div>
          </div>
        </div>
      </div>

      {/* Universal CapCut-Style Context Menu (PPM) */}
      {ctxMenu && (() => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

        if (ctxMenu.kind === 'cue') {
          const cue = project.cues.find((c) => c.id === ctxMenu.cueId);
          if (!cue) return null;
          const pos = clampMenuPosition(ctxMenu.x, ctxMenu.y, 240, 420, vw, vh);
          return (
            <div
              className="fixed z-[95] w-[240px] rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)]/98 p-1.5 text-xs shadow-2xl backdrop-blur"
              style={{ left: pos.left, top: pos.top }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => {
                  onRecordCue(cue.id);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--accent-ink)] hover:bg-[var(--accent)]/20"
              >
                <span className="flex items-center gap-2"><Mic className="h-3.5 w-3.5" /> Nagraj dubel</span>
                <span className="text-[12px] text-[var(--text-muted)]">R</span>
              </button>
              {onPlayCue && (
                <button
                  onClick={() => {
                    onPlayCue(cue.id);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <Play className="h-3.5 w-3.5 text-[var(--text-primary)]" /> Odtwórz kwestię
                </button>
              )}
              <button
                onClick={() => {
                  onSplitCueAtPlayhead();
                  setCtxMenu(null);
                }}
                disabled={!canSplitNow}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
              >
                <span className="flex items-center gap-2"><Scissors className="h-3.5 w-3.5" /> Podziel na kursorze</span>
                <span className="text-[12px] text-[var(--text-muted)]">Ctrl+B</span>
              </button>
              {onCopyCue && (
                <button
                  onClick={() => {
                    onCopyCue(cue.id);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <span className="flex items-center gap-2"><Copy className="h-3.5 w-3.5" /> Kopiuj</span>
                  <span className="text-[12px] text-[var(--text-muted)]">Ctrl+C</span>
                </button>
              )}
              <button
                onClick={() => {
                  onDuplicateCue(cue.id);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <span className="flex items-center gap-2"><Plus className="h-3.5 w-3.5" /> Duplikuj</span>
                <span className="text-[12px] text-[var(--text-muted)]">Ctrl+D</span>
              </button>

              {/* Move to character quick switcher */}
              {project.characters.length > 1 && (
                <>
                  <div className="my-1 h-px bg-[var(--bg-elevated)]" />
                  <div className="px-2.5 pb-1 text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Przenieś na postać
                  </div>
                  <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto px-2 pb-1">
                    {project.characters.map((ch) => (
                      <button
                        key={ch.id}
                        onClick={() => {
                          onUpdateCue(cue.id, { characterId: ch.id });
                          setCtxMenu(null);
                        }}
                        className={`rounded-md px-1.5 py-0.5 text-[12px] font-semibold transition ${
                          ch.id === cue.characterId
                            ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                            : 'bg-[var(--bg-elevated)] text-[var(--accent-ink)] hover:bg-[var(--bg-elevated)]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1">
                          <CharacterThumb name={ch.name} color={ch.color} avatarUrl={ch.avatarUrl} />
                          {ch.name.split(' ')[0]}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {/* Quick Review Status */}
              <div className="my-1 h-px bg-[var(--bg-elevated)]" />
              <div className="flex gap-1 px-2 py-0.5">
                {REVIEW_OPTIONS.map((st) => (
                  <button
                    key={st.id}
                    onClick={() => {
                      onUpdateCue(cue.id, { reviewStatus: st.id });
                      setCtxMenu(null);
                    }}
                    className={`flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-[12px] font-bold transition ${
                      (cue.reviewStatus ?? 'todo') === st.id
                        ? 'bg-overlay/15 text-[var(--text-primary)] ring-1 ring-overlay/30'
                        : 'bg-black/30 text-[var(--text-secondary)] hover:text-white'
                    }`}
                    title={`Status: ${st.label}`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: st.dot }} />
                    {st.label}
                  </button>
                ))}
              </div>

              <div className="my-1 h-px bg-[var(--bg-elevated)]" />
              <button
                onClick={() => {
                  onToggleLockCue(cue.id);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {cue.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                {cue.locked ? 'Odblokuj' : 'Zablokuj'}
              </button>
              <button
                onClick={() => {
                  onDeleteCue(cue.id);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-red-400 hover:bg-red-500/15"
              >
                <span className="flex items-center gap-2"><Trash2 className="h-3.5 w-3.5" /> Usuń</span>
                <span className="text-[12px] text-[var(--text-muted)]">Del</span>
              </button>
              {onRippleDeleteCue && (
                <button
                  onClick={() => {
                    onRippleDeleteCue(cue.id);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-amber-300 hover:bg-amber-500/15"
                >
                  <span className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5" /> Usuń i dosuń</span>
                  <span className="text-[12px] text-[var(--text-muted)]">Shift+Del</span>
                </button>
              )}
            </div>
          );
        }

        if (ctxMenu.kind === 'lane') {
          const ch = project.characters.find((c) => c.id === ctxMenu.characterId);
          if (!ch) return null;
          const pos = clampMenuPosition(ctxMenu.x, ctxMenu.y, 235, 250, vw, vh);
          return (
            <div
              className="fixed z-[95] w-[235px] rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)]/98 p-1.5 text-xs shadow-2xl backdrop-blur"
              style={{ left: pos.left, top: pos.top }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-2.5 py-1 text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <CharacterThumb name={ch.name} color={ch.color} avatarUrl={ch.avatarUrl} />
                  {ch.name} · {formatClock(ctxMenu.timeSec)}
                </span>
              </div>
              <button
                onClick={() => {
                  onAddCueAtPlayhead(ctxMenu.timeSec, ch.id);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--text-primary)]" /> Dodaj kwestię tutaj
              </button>
              {onPasteCueAt && hasClipboardCue && (
                <button
                  onClick={() => {
                    onPasteCueAt(ctxMenu.timeSec, ch.id);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--accent-ink)] hover:bg-[var(--accent)]/20"
                >
                  <span className="flex items-center gap-2"><ClipboardPaste className="h-3.5 w-3.5" /> Wklej kwestię tutaj</span>
                  <span className="text-[12px] text-[var(--text-muted)]">Ctrl+V</span>
                </button>
              )}
              <button
                onClick={() => {
                  onAddMarkerAtPlayhead(ctxMenu.timeSec);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Flag className="h-3.5 w-3.5" /> Dodaj znacznik tutaj
              </button>
              <button
                onClick={() => {
                  onScrub(ctxMenu.timeSec);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Play className="h-3.5 w-3.5" /> Przesuń kursor tutaj
              </button>
              <div className="my-1 h-px bg-[var(--bg-elevated)]" />
              <button
                onClick={() => {
                  onUpdateCharacter(ch.id, { muted: !ch.muted });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {ch.muted ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                {ch.muted ? 'Odcisz ścieżkę' : 'Wycisz ścieżkę'}
              </button>
              <button
                onClick={() => {
                  onUpdateCharacter(ch.id, { solo: !ch.solo });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Crosshair className="h-3.5 w-3.5" /> {ch.solo ? 'Wyłącz Solo' : 'Solo ścieżka'}
              </button>
              {onCompactTrack && (
                <button
                  onClick={() => {
                    onCompactTrack(ch.id);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-200 hover:bg-amber-500/15"
                >
                  <AlignLeft className="h-3.5 w-3.5" /> Zamknij luki na ścieżce
                </button>
              )}
              {onResolveOverlaps && (
                <button
                  onClick={() => {
                    onResolveOverlaps(ch.id);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-300 hover:bg-amber-500/15"
                >
                  ⚠ Rozsuń kolizje na ścieżce
                </button>
              )}
            </div>
          );
        }

        if (ctxMenu.kind === 'header') {
          const ch = project.characters.find((c) => c.id === ctxMenu.characterId);
          if (!ch) return null;
          const pos = clampMenuPosition(ctxMenu.x, ctxMenu.y, 220, 180, vw, vh);
          return (
            <div
              className="fixed z-[95] w-[220px] rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)]/98 p-1.5 text-xs shadow-2xl backdrop-blur"
              style={{ left: pos.left, top: pos.top }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-2.5 py-1 text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <CharacterThumb name={ch.name} color={ch.color} avatarUrl={ch.avatarUrl} />
                  {ch.name}
                </span>
              </div>
              <button
                onClick={() => {
                  onAddCueAtPlayhead(playheadSec, ch.id);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Plus className="h-3.5 w-3.5" /> Dodaj kwestię na kursorze
              </button>
              <button
                onClick={() => {
                  onUpdateCharacter(ch.id, { muted: !ch.muted });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {ch.muted ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                {ch.muted ? 'Odcisz' : 'Wycisz'}
              </button>
              <button
                onClick={() => {
                  onUpdateCharacter(ch.id, { solo: !ch.solo });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Crosshair className="h-3.5 w-3.5" /> {ch.solo ? 'Wyłącz Solo' : 'Solo'}
              </button>
              <button
                onClick={() => {
                  onUpdateCharacter(ch.id, { armed: !ch.armed });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--accent-ink)] hover:bg-[var(--accent)]/20"
              >
                <Mic className="h-3.5 w-3.5" /> {ch.armed ? 'Rozbrój nagrywanie' : 'Uzbrój do nagrywania'}
              </button>
              {onCompactTrack && (
                <button
                  onClick={() => {
                    onCompactTrack(ch.id);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-amber-200 hover:bg-amber-500/15"
                >
                  <AlignLeft className="h-3.5 w-3.5" /> Zamknij luki na ścieżce
                </button>
              )}
            </div>
          );
        }

        if (ctxMenu.kind === 'video') {
          const pos = clampMenuPosition(ctxMenu.x, ctxMenu.y, 220, 175, vw, vh);
          return (
            <div
              className="fixed z-[95] w-[220px] rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)]/98 p-1.5 text-xs shadow-2xl backdrop-blur"
              style={{ left: pos.left, top: pos.top }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              {onTriggerImportVideo && (
                <button
                  onClick={() => {
                    onTriggerImportVideo();
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <Upload className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                  {project.video.videoId ? 'Zmień plik MP4…' : 'Wgraj plik MP4…'}
                </button>
              )}
              <button
                onClick={() => {
                  onScrub(ctxMenu.timeSec);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Play className="h-3.5 w-3.5" /> Przesuń kursor tutaj
              </button>
              <button
                onClick={() => {
                  onAddMarkerAtPlayhead(ctxMenu.timeSec);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Flag className="h-3.5 w-3.5" /> Dodaj znacznik tutaj
              </button>
              {onRemoveVideo && project.video.videoId && (
                <>
                  <div className="my-1 h-px bg-[var(--bg-elevated)]" />
                  <button
                    onClick={() => {
                      onRemoveVideo();
                      setCtxMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-400 hover:bg-red-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Usuń wideo
                  </button>
                </>
              )}
            </div>
          );
        }

        if (ctxMenu.kind === 'orig') {
          const pos = clampMenuPosition(ctxMenu.x, ctxMenu.y, 220, 140, vw, vh);
          return (
            <div
              className="fixed z-[95] w-[220px] rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)]/98 p-1.5 text-xs shadow-2xl backdrop-blur"
              style={{ left: pos.left, top: pos.top }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => {
                  onUpdateOrig({ muted: !project.originalAudio.muted });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {project.originalAudio.muted ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                {project.originalAudio.muted ? 'Odcisz oryginał' : 'Wycisz oryginał'}
              </button>
              <button
                onClick={() => {
                  onUpdateOrig({ solo: !project.originalAudio.solo });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Crosshair className="h-3.5 w-3.5" /> {project.originalAudio.solo ? 'Wyłącz Solo' : 'Solo oryginał'}
              </button>
              {onOpenAutoDub && (
                <button
                  onClick={() => {
                    onOpenAutoDub();
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--accent-ink)] hover:bg-[var(--accent)]/20"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Auto-napisy PL…
                </button>
              )}
            </div>
          );
        }

        if (ctxMenu.kind === 'music') {
          const pos = clampMenuPosition(ctxMenu.x, ctxMenu.y, 220, 140, vw, vh);
          return (
            <div
              className="fixed z-[95] w-[220px] rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)]/98 p-1.5 text-xs shadow-2xl backdrop-blur"
              style={{ left: pos.left, top: pos.top }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => {
                  onUpdateMusic({ muted: !project.music.muted });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {project.music.muted ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                {project.music.muted ? 'Odcisz muzykę' : 'Wycisz muzykę'}
              </button>
              <button
                onClick={() => {
                  onUpdateMusic({ solo: !project.music.solo });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Crosshair className="h-3.5 w-3.5" /> {project.music.solo ? 'Wyłącz Solo' : 'Solo muzyka'}
              </button>
              <button
                onClick={() => {
                  onUpdateMusic({ duckingEnabled: !project.music.duckingEnabled });
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-emerald-200 hover:bg-emerald-500/15"
              >
                <Music className="h-3.5 w-3.5" />
                {project.music.duckingEnabled ? 'Wyłącz Auto-Ducking' : 'Włącz Auto-Ducking'}
              </button>
            </div>
          );
        }

        if (ctxMenu.kind === 'sfx') {
          const sfx = project.sfxClips.find((s) => s.id === ctxMenu.sfxId);
          if (!sfx) return null;
          const pos = clampMenuPosition(ctxMenu.x, ctxMenu.y, 210, 140, vw, vh);
          return (
            <div
              className="fixed z-[95] w-[210px] rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)]/98 p-1.5 text-xs shadow-2xl backdrop-blur"
              style={{ left: pos.left, top: pos.top }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => {
                  onMoveSfx(sfx.id, Number(playheadSec.toFixed(2)));
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Play className="h-3.5 w-3.5" /> Przesuń do kursora
              </button>
              {onDuplicateSfx && (
                <button
                  onClick={() => {
                    onDuplicateSfx(sfx.id);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <Copy className="h-3.5 w-3.5" /> Duplikuj SFX
                </button>
              )}
              <button
                onClick={() => {
                  onDeleteSfx(sfx.id);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-400 hover:bg-red-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" /> Usuń SFX
              </button>
            </div>
          );
        }

        // marker
        const mk = project.markers.find((m) => m.id === ctxMenu.markerId);
        if (!mk) return null;
        const pos = clampMenuPosition(ctxMenu.x, ctxMenu.y, 200, 140, vw, vh);
        return (
          <div
            className="fixed z-[95] w-[200px] rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)]/98 p-1.5 text-xs shadow-2xl backdrop-blur"
            style={{ left: pos.left, top: pos.top }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => {
                onScrub(mk.timeSec);
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
            >
              <Play className="h-3.5 w-3.5" /> Skocz tutaj ({formatClock(mk.timeSec)})
            </button>
            {onRenameMarker && (
              <button
                onClick={() => {
                  const next = window.prompt('Nowa nazwa znacznika:', mk.label);
                  if (next && next.trim()) onRenameMarker(mk.id, next.trim());
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <Flag className="h-3.5 w-3.5" /> Zmień nazwę…
              </button>
            )}
            <button
              onClick={() => {
                onDeleteMarker(mk.id);
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-400 hover:bg-red-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" /> Usuń znacznik
            </button>
          </div>
        );
      })()}
    </div>
  );
};

export const MultiTrackTimeline = React.memo(MultiTrackTimelineInner);

