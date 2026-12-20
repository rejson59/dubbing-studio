import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BuiltinSfxId,
  DubCharacter,
  DubCue,
  DubbingProject,
  InspectorTab,
  ProjectSnapshot,
  SfxClip,
  StudioView,
  VoiceEffectSettings,
  VoicePresetId,
} from './types/dubbing';
import { createBlankProject } from './lib/demoProject';
import {
  deleteMediaBlob,
  deleteProjectById,
  loadAllProjects,
  loadMediaBlob,
  saveMediaBlob,
  saveProject,
  saveSnapshot,
} from './lib/audioStore';
import {
  AUTO_TRIM_KEY,
  clearVoiceCache,
  computeWaveformBars,
  decodeBlobToAudioBuffer,
  detectSpeechBounds,
  evictDecodedMedia,
  getAudioContext,
  mixProjectAudio,
  resolveCueAudio,
  synthesizeSfx,
} from './lib/audioEngine';
import { startMicSession, type ActiveMicSession } from './lib/micRecorder';
import { extractVideoMetadataAndThumbnails } from './lib/videoThumbnails';
import { runProjectQa } from './lib/qa';
import { cloneVoicePreset } from './lib/voicePresets';
import { clamp, estimatePolishDuration, getCueEffectiveDuration, uid } from './lib/timecode';
import type { TranscriptCue } from './lib/transcript';
import { STUDIO_COMMANDS } from './lib/commandPalette';

import { StudioHeader } from './components/StudioHeader';
import { StageMonitor } from './components/StageMonitor';
import { MultiTrackTimeline } from './components/MultiTrackTimeline';
import { InspectorPanel } from './components/InspectorPanel';
import { ScriptView } from './components/ScriptView';
import { CastView } from './components/CastView';
import { ProjectsModal } from './components/ProjectsModal';
import { TeleprompterModal } from './components/TeleprompterModal';
import { ScratchpadModal } from './components/ScratchpadModal';
import { ExportModal } from './components/ExportModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { HelpQaModal } from './components/HelpQaModal';
import { AutoDubModal, type AutoDubApplyPayload } from './components/AutoDubModal';
import { ToastBar, type ToastItem } from './components/ToastBar';
import { detectEmbeddedSubtitles, type EmbeddedSubtitleResult } from './lib/embeddedSubtitles';

const ACTIVE_PROJECT_KEY = 'dubbing_studio_active_project_v1';
const MAX_HISTORY = 45;

const CHAR_PALETTE = ['#ffe600', '#00d8ff', '#ff5b7f', '#38d9a9', '#b197fc', '#ffa94d', '#74c0fc', '#f783ac'];

function calcTotalDuration(p: DubbingProject): number {
  return Math.max(
    8,
    p.durationSec || 0,
    p.video.durationSec || 0,
    ...p.cues.map((c) => c.startSec + getCueEffectiveDuration(c) + 1.0),
    ...p.sfxClips.map((s) => s.startSec + s.durationSec + 0.5)
  );
}

export default function App() {
  const [projects, setProjects] = useState<DubbingProject[]>([]);
  const [project, setProject] = useState<DubbingProject>(() => createBlankProject('Nowy projekt'));
  const [hydrated, setHydrated] = useState(false);

  const [view, setView] = useState<StudioView>('studio');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('cue');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');

  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [selectedSfxId, setSelectedSfxId] = useState<string | null>(null);

  // Undo / Redo stacks
  const [past, setPast] = useState<DubbingProject[]>([]);
  const [future, setFuture] = useState<DubbingProject[]>([]);

  // Transport & Playback
  const [playheadSec, setPlayheadSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [loopCue, setLoopCue] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  // Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const activeMicRef = useRef<ActiveMicSession | null>(null);
  const recCueIdRef = useRef<string | null>(null);
  const recTimerRef = useRef<number | null>(null);

  // Video object URL
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const videoUrlRef = useRef<string | null>(null);

  // Loudness meter
  const [loudnessReading, setLoudnessReading] = useState<{ lufs: number; peakDb: number } | null>(null);
  const [measuringLoudness, setMeasuringLoudness] = useState(false);

  // Modals
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<'shortcuts' | 'qa'>('shortcuts');
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [autoDubOpen, setAutoDubOpen] = useState(false);
  const [autoDubFile, setAutoDubFile] = useState<File | null>(null);
  const [autoDubScan, setAutoDubScan] = useState<EmbeddedSubtitleResult | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Audio playback nodes & race-condition / caching refs
  const playSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const previewSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playTokenRef = useRef(0);
  const mixCacheRef = useRef<{ key: string; buffer: AudioBuffer; durationSec: number } | null>(null);
  const scrubTimerRef = useRef<number | null>(null);
  const playStartCtxTimeRef = useRef(0);
  const playStartPosRef = useRef(0);
  const playheadRef = useRef(playheadSec);
  playheadRef.current = playheadSec;
  const playbackRateRef = useRef(playbackRate);
  const rafRef = useRef(0);
  const projectRef = useRef(project);
  projectRef.current = project;

  const notify = useCallback((text: string, tone: 'ok' | 'warn' | 'info' = 'info') => {
    const id = uid('t');
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 4200);
  }, []);

  // Load projects from IndexedDB on boot
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await loadAllProjects();
        if (!alive) return;
        if (list.length > 0) {
          const isUntouchedOldDemo =
            list.length === 1 &&
            list[0].id === 'demo-krakow-dub' &&
            !list[0].video.videoId &&
            list[0].cues.every((c) => c.takes.length === 0);
          if (isUntouchedOldDemo) {
            await deleteProjectById('demo-krakow-dub').catch(() => {});
            const blank = createBlankProject('Nowy projekt');
            await saveProject(blank);
            if (!alive) return;
            setProjects([blank]);
            setProject(blank);
            setSelectedCueId(null);
          } else {
            const savedId = (() => {
              try {
                return localStorage.getItem(ACTIVE_PROJECT_KEY);
              } catch {
                return null;
              }
            })();
            const active = list.find((p) => p.id === savedId) ?? list[0];
            setProjects(list);
            setProject(active);
            setSelectedCueId(active.cues[0]?.id ?? null);
          }
        } else {
          const blank = createBlankProject('Nowy projekt');
          await saveProject(blank);
          if (!alive) return;
          setProjects([blank]);
          setProject(blank);
          setSelectedCueId(null);
        }
      } catch {
        const blank = createBlankProject('Nowy projekt');
        setProjects([blank]);
        setProject(blank);
        setSelectedCueId(null);
      } finally {
        if (alive) setHydrated(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Sync video blob URL from IndexedDB when videoId changes
  useEffect(() => {
    let cancelled = false;
    const vidId = project.video.videoId;
    if (!vidId) {
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }
      setVideoUrl(null);
      return;
    }
    loadMediaBlob(vidId)
      .then((blob) => {
        if (cancelled) return;
        if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
        if (blob) {
          const url = URL.createObjectURL(blob);
          videoUrlRef.current = url;
          setVideoUrl(url);
        } else {
          setVideoUrl(null);
        }
      })
      .catch(() => {
        if (!cancelled) setVideoUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [project.video.videoId]);

  // Debounced autosave to IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    setSaveStatus('saving');
    const timer = window.setTimeout(async () => {
      try {
        await saveProject(project);
        try {
          localStorage.setItem(ACTIVE_PROJECT_KEY, project.id);
        } catch {
          /* ignore */
        }
        setProjects((prev) => {
          const exists = prev.some((p) => p.id === project.id);
          return exists ? prev.map((p) => (p.id === project.id ? project : p)) : [project, ...prev];
        });
        setSaveStatus('saved');
      } catch {
        setSaveStatus('error');
      }
    }, 380);
    return () => window.clearTimeout(timer);
  }, [project, hydrated]);

  // Mutation helper with Undo/Redo
  const commitProject = useCallback(
    (updater: (prev: DubbingProject) => DubbingProject, recordUndo = true) => {
      setProject((prev) => {
        const next = { ...updater(prev), updatedAt: Date.now() };
        if (recordUndo) {
          setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), prev]);
          setFuture([]);
        }
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setPast((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [projectRef.current, ...f.slice(0, MAX_HISTORY - 1)]);
      setProject(previous);
      notify('Cofnięto ostatnią zmianę.', 'info');
      return h.slice(0, -1);
    });
  }, [notify]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), projectRef.current]);
      setProject(next);
      notify('Ponowiono zmianę.', 'info');
      return f.slice(1);
    });
  }, [notify]);

  // Stop playback helper (always invalidates any in-flight async mix!)
  const stopPlayback = useCallback((keepPlayingFlag = false) => {
    playTokenRef.current += 1;
    if (scrubTimerRef.current) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const oldSrc = playSourceRef.current;
    playSourceRef.current = null;
    if (oldSrc) {
      oldSrc.onended = null;
      try {
        oldSrc.stop();
      } catch {
        /* ignore */
      }
      try {
        oldSrc.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (!keepPlayingFlag) {
      setIsPlaying(false);
      setIsBuffering(false);
    }
  }, []);

  const stopPreview = useCallback(() => {
    try {
      previewSourceRef.current?.stop();
    } catch {
      /* ignore */
    }
    previewSourceRef.current = null;
  }, []);

  const totalDurationSec = useMemo(() => calcTotalDuration(project), [project]);

  const selectedCue = useMemo(
    () => project.cues.find((c) => c.id === selectedCueId) ?? null,
    [project.cues, selectedCueId]
  );

  const qaIssues = useMemo(() => runProjectQa(project), [project]);
  const qaErrorCount = qaIssues.filter((i) => i.severity === 'error').length;
  const qaWarnCount = qaIssues.filter((i) => i.severity === 'warn').length;

  // Real-time synchronized audio playback with mix caching & race-condition guard
  const startPlaybackFrom = useCallback(
    async (fromSec: number) => {
      stopPreview();
      stopPlayback(true);
      const token = playTokenRef.current;

      const proj = projectRef.current;
      const total = calcTotalDuration(proj);
      const activeCue = loopCue ? proj.cues.find((c) => c.id === selectedCueId) : null;
      const cueStart = activeCue?.startSec ?? 0;
      const cueEnd = activeCue ? activeCue.startSec + getCueEffectiveDuration(activeCue) : total;

      // Jeśli kursor jest na samym końcu nagrania — wystartuj od początku.
      // W trybie ADR Loop, jeśli kursor leży poza zaznaczoną kwestią — skocz na jej początek.
      let startAt = fromSec;
      if (activeCue && loopCue && (fromSec < cueStart - 0.05 || fromSec >= cueEnd - 0.08)) {
        startAt = cueStart;
      } else if (fromSec >= total - 0.12) {
        startAt = 0;
      }
      startAt = clamp(startAt, 0, Math.max(0, total - 0.05));
      setPlayheadSec(startAt);
      setIsPlaying(true);

      try {
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') {
          await ctx.resume();
          if (token !== playTokenRef.current) return;
        }

        const cacheKey = `${proj.id}|${proj.updatedAt}|${ctx.sampleRate}`;
        let buffer: AudioBuffer;
        let durationSec: number;

        if (mixCacheRef.current && mixCacheRef.current.key === cacheKey) {
          buffer = mixCacheRef.current.buffer;
          durationSec = mixCacheRef.current.durationSec;
          setIsBuffering(false);
        } else {
          setIsBuffering(true);
          const mix = await mixProjectAudio(proj, { kind: 'master' }, ctx.sampleRate);
          if (token !== playTokenRef.current) return;
          mixCacheRef.current = { key: cacheKey, buffer: mix.buffer, durationSec: mix.durationSec };
          buffer = mix.buffer;
          durationSec = mix.durationSec;
          setIsBuffering(false);
          if (mix.warnings && mix.warnings.length > 0) {
            notify(mix.warnings[0], 'warn');
          }
        }

        if (token !== playTokenRef.current) return;

        const safeOffset = clamp(startAt, 0, Math.max(0, buffer.duration - 0.02));

        const launchBuffer = (offsetSec: number) => {
          if (token !== playTokenRef.current) return;
          const prev = playSourceRef.current;
          if (prev) {
            prev.onended = null;
            try {
              prev.stop();
            } catch {
              /* ignore */
            }
          }

          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.playbackRate.value = playbackRateRef.current;
          src.connect(ctx.destination);

          playStartCtxTimeRef.current = ctx.currentTime;
          playStartPosRef.current = offsetSec;
          playSourceRef.current = src;
          setPlayheadSec(offsetSec);

          src.onended = () => {
            if (token !== playTokenRef.current || playSourceRef.current !== src) return;
            if (activeCue && loopCue) {
              launchBuffer(clamp(activeCue.startSec, 0, Math.max(0, buffer.duration - 0.02)));
              return;
            }
            setPlayheadSec(0);
            stopPlayback();
          };

          src.start(0, offsetSec);
        };

        // W trybie ADR Loop przekazujemy dokładny koniec pętli
        const tick = () => {
          if (token !== playTokenRef.current) return;
          const r = playbackRateRef.current;
          const elapsed = (ctx.currentTime - playStartCtxTimeRef.current) * r;
          const pos = playStartPosRef.current + elapsed;
          if (activeCue && loopCue && pos >= cueEnd) {
            launchBuffer(clamp(activeCue.startSec, 0, Math.max(0, buffer.duration - 0.02)));
            rafRef.current = requestAnimationFrame(tick);
            return;
          }
          if (pos >= Math.min(durationSec, total)) {
            setPlayheadSec(0);
            stopPlayback();
            return;
          }
          setPlayheadSec(pos);
          rafRef.current = requestAnimationFrame(tick);
        };

        launchBuffer(safeOffset);
        rafRef.current = requestAnimationFrame(tick);
      } catch (e) {
        if (token !== playTokenRef.current) return;
        stopPlayback();
        notify(e instanceof Error ? e.message : 'Nie udało się uruchomić odtwarzania.', 'warn');
      }
    },
    [loopCue, selectedCueId, stopPlayback, stopPreview, notify]
  );

  // Zmiana prędkości odtwarzania w locie — bez skoku czasu!
  useEffect(() => {
    const oldRate = playbackRateRef.current;
    playbackRateRef.current = playbackRate;
    const src = playSourceRef.current;
    if (!src) return;
    try {
      const ctx = getAudioContext();
      const now = ctx.currentTime;
      const curPos = playStartPosRef.current + (now - playStartCtxTimeRef.current) * oldRate;
      playStartPosRef.current = curPos;
      playStartCtxTimeRef.current = now;
      src.playbackRate.setValueAtTime(playbackRate, now);
    } catch {
      /* ignore */
    }
  }, [playbackRate]);

  // Zmiana wyciszenia/solo/głośności w trakcie odtwarzania natychmiast odświeża miks (z cache'u zdekodowanych plików!)
  const mixerSig = useMemo(
    () =>
      [
        project.originalAudio.muted ? 1 : 0,
        project.originalAudio.solo ? 1 : 0,
        project.originalAudio.volume,
        project.originalAudio.vocalCut ? 1 : 0,
        project.music.id,
        project.music.muted ? 1 : 0,
        project.music.solo ? 1 : 0,
        project.music.volume,
        project.masterGain,
        project.characters.map((c) => `${c.id}:${c.muted ? 1 : 0}:${c.solo ? 1 : 0}:${c.volume}`).join(','),
      ].join('|'),
    [
      project.originalAudio.muted,
      project.originalAudio.solo,
      project.originalAudio.volume,
      project.originalAudio.vocalCut,
      project.music.id,
      project.music.muted,
      project.music.solo,
      project.music.volume,
      project.masterGain,
      project.characters,
    ]
  );
  const prevMixerSigRef = useRef(mixerSig);
  useEffect(() => {
    if (prevMixerSigRef.current === mixerSig) return;
    prevMixerSigRef.current = mixerSig;
    if (isPlaying) {
      if (scrubTimerRef.current) window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = window.setTimeout(() => {
        scrubTimerRef.current = null;
        startPlaybackFrom(playheadRef.current);
      }, 90);
    }
  }, [mixerSig, isPlaying, startPlaybackFrom]);

  // Czyszczenie timerów / źródeł audio przy odmontowaniu komponentu
  useEffect(() => {
    return () => {
      stopPlayback();
      stopPreview();
    };
  }, [stopPlayback, stopPreview]);

  const togglePlay = useCallback(() => {
    if (isPlaying || isBuffering) {
      stopPlayback();
    } else {
      startPlaybackFrom(playheadRef.current);
    }
  }, [isPlaying, isBuffering, startPlaybackFrom, stopPlayback]);

  // Scrub — natychmiast przesuwa głowicę i klatkę wideo, a audio przeładowuje z lekkim debounce
  const handleScrub = useCallback(
    (timeSec: number) => {
      const t = clamp(timeSec, 0, totalDurationSec);
      setPlayheadSec(t);
      if (isPlaying) {
        if (scrubTimerRef.current) window.clearTimeout(scrubTimerRef.current);
        const prev = playSourceRef.current;
        if (prev) {
          prev.onended = null;
          try {
            prev.stop();
          } catch {
            /* ignore */
          }
          playSourceRef.current = null;
        }
        scrubTimerRef.current = window.setTimeout(() => {
          scrubTimerRef.current = null;
          startPlaybackFrom(t);
        }, 45);
      }
    },
    [isPlaying, startPlaybackFrom, totalDurationSec]
  );

  // Cue Navigation
  const sortedCues = useMemo(() => [...project.cues].sort((a, b) => a.startSec - b.startSec), [project.cues]);

  const jumpCue = useCallback(
    (dir: -1 | 1) => {
      if (sortedCues.length === 0) return;
      const curIdx = sortedCues.findIndex((c) => c.id === selectedCueId);
      const nextIdx =
        curIdx === -1 ? 0 : clamp(curIdx + dir, 0, sortedCues.length - 1);
      const target = sortedCues[nextIdx];
      setSelectedCueId(target.id);
      setSelectedSfxId(null);
      handleScrub(target.startSec);
    },
    [sortedCues, selectedCueId, handleScrub]
  );

  const jumpNextUnrecorded = useCallback(
    (charId?: string) => {
      const pool = sortedCues.filter((c) => !c.locked && c.takes.length === 0 && (!charId || c.characterId === charId));
      if (pool.length === 0) {
        notify('Wszystkie kwestie mają już nagrany dubel!', 'ok');
        return;
      }
      setView('studio');
      setSelectedCueId(pool[0].id);
      handleScrub(pool[0].startSec);
      notify(`Skoczono do nienagranej kwestii: „${pool[0].text.slice(0, 42)}…”`, 'info');
    },
    [sortedCues, handleScrub, notify]
  );

  // Append Take helper
  const attachTakeToCue = useCallback(
    async (
      cueId: string,
      blob: Blob,
      source: 'mic' | 'upload' | 'continuous' | 'scratchpad',
      customLabel?: string,
      autoTrim = false
    ) => {
      const decoded = await decodeBlobToAudioBuffer(blob);
      const audioId = uid('take-aud');
      await saveMediaBlob(audioId, blob);

      let trimStart = 0;
      let trimEnd = 0;
      if (autoTrim) {
        const b = detectSpeechBounds(decoded);
        trimStart = b.trimStart;
        trimEnd = b.trimEnd;
      }

      const waveform = computeWaveformBars(decoded, 64);
      let peak = 0;
      const ch = decoded.getChannelData(0);
      for (let i = 0; i < ch.length; i += 4) {
        const a = Math.abs(ch[i]);
        if (a > peak) peak = a;
      }
      const peakDb = peak > 1e-5 ? 20 * Math.log10(peak) : -60;

      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => {
          if (c.id !== cueId) return c;
          const takeId = uid('take');
          const take = {
            id: takeId,
            label: customLabel || `Dubel ${c.takes.length + 1}`,
            audioId,
            durationSec: Number(decoded.duration.toFixed(3)),
            waveform,
            createdAt: Date.now(),
            source,
            peakDb: Number(peakDb.toFixed(1)),
          };
          return {
            ...c,
            takes: [...c.takes, take],
            activeTakeId: takeId,
            trimStart,
            trimEnd,
          };
        }),
      }));
      clearVoiceCache();
    },
    [commitProject]
  );

  // Record Toggle
  const toggleRecordForCue = useCallback(
    async (cueId?: string) => {
      if (isRecording) {
        const session = activeMicRef.current;
        const targetId = recCueIdRef.current;
        if (recTimerRef.current) window.clearInterval(recTimerRef.current);
        setIsRecording(false);
        setMicLevel(0);
        activeMicRef.current = null;
        recCueIdRef.current = null;
        if (!session || !targetId) return;
        try {
          const blob = await session.stop();
          const autoTrim = (() => {
            try {
              return localStorage.getItem(AUTO_TRIM_KEY) !== '0';
            } catch {
              return true;
            }
          })();
          await attachTakeToCue(targetId, blob, 'mic', undefined, autoTrim);
          notify('Zapisano nowy dubel i dopasowano ciszę!', 'ok');
        } catch (e) {
          notify(e instanceof Error ? e.message : 'Błąd zapisu nagrania.', 'warn');
        }
        return;
      }

      const id = cueId ?? selectedCueId ?? projectRef.current.cues[0]?.id;
      if (!id) {
        notify('Najpierw dodaj kwestię na oś czasu.', 'warn');
        return;
      }
      const cue = projectRef.current.cues.find((c) => c.id === id);
      if (!cue || cue.locked) {
        notify('Ta kwestia jest zablokowana.', 'warn');
        return;
      }

      stopPlayback();
      setSelectedCueId(id);
      setPlayheadSec(cue.startSec);

      try {
        const session = await startMicSession((lv) => setMicLevel(lv));
        activeMicRef.current = session;
        recCueIdRef.current = id;
        setIsRecording(true);
        setRecSec(0);
        const t0 = performance.now();
        recTimerRef.current = window.setInterval(() => {
          setRecSec((performance.now() - t0) / 1000);
        }, 80);
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Brak dostępu do mikrofonu.', 'warn');
      }
    },
    [isRecording, selectedCueId, stopPlayback, attachTakeToCue, notify]
  );

  // Cue CRUD
  const updateCue = useCallback(
    (cueId: string, patch: Partial<DubCue>) => {
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => (c.id === cueId ? { ...c, ...patch } : c)),
      }));
    },
    [commitProject]
  );

  const updateCueFx = useCallback(
    (cueId: string, patch: Partial<VoiceEffectSettings>) => {
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) =>
          c.id === cueId ? { ...c, voiceEffects: { ...c.voiceEffects, ...patch } } : c
        ),
      }));
      clearVoiceCache();
    },
    [commitProject]
  );

  const addCueAt = useCallback(
    (atSec?: number) => {
      const start = Number((atSec ?? playheadSec).toFixed(2));
      const existingChar = projectRef.current.characters[0];
      const char: DubCharacter = existingChar ?? {
        id: uid('char'),
        name: 'Narrator',
        role: 'Głos główny',
        color: CHAR_PALETTE[0],
        avatarEmoji: '🎙️',
        defaultVoicePreset: 'clean',
        demoPitchHz: 165,
        muted: false,
        solo: false,
        volume: 1,
        pan: 0,
        armed: true,
      };
      const newCue: DubCue = {
        id: uid('cue'),
        characterId: char.id,
        text: 'Nowa kwestia dubbingowa…',
        startSec: start,
        durationSec: 2.5,
        pauseAfterSec: 0.25,
        emotion: 'neutral',
        takes: [],
        trimStart: 0,
        trimEnd: 0,
        fadeInSec: 0.03,
        fadeOutSec: 0.05,
        clipGain: 1,
        voiceEffects: cloneVoicePreset(char.defaultVoicePreset),
      };
      commitProject((prev) => ({
        ...prev,
        characters: existingChar ? prev.characters : [...prev.characters, char],
        cues: [...prev.cues, newCue],
      }));
      setSelectedCueId(newCue.id);
      setInspectorTab('cue');
    },
    [playheadSec, commitProject]
  );

  const duplicateCue = useCallback(
    (cueId: string) => {
      const orig = projectRef.current.cues.find((c) => c.id === cueId);
      if (!orig) return;
      const copy: DubCue = {
        ...orig,
        id: uid('cue'),
        startSec: Number((orig.startSec + getCueEffectiveDuration(orig) + 0.25).toFixed(2)),
        takes: [],
        activeTakeId: undefined,
        locked: false,
        voiceEffects: { ...orig.voiceEffects },
      };
      commitProject((prev) => ({ ...prev, cues: [...prev.cues, copy] }));
      setSelectedCueId(copy.id);
      notify('Zduplikowano kwestię.', 'ok');
    },
    [commitProject, notify]
  );

  const deleteCue = useCallback(
    (cueId: string) => {
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.filter((c) => c.id !== cueId),
      }));
      if (selectedCueId === cueId) setSelectedCueId(null);
      notify('Usunięto kwestię.', 'info');
    },
    [commitProject, selectedCueId, notify]
  );

  const splitCueAtPlayhead = useCallback(() => {
    const cue = projectRef.current.cues.find(
      (c) =>
        (c.id === selectedCueId || true) &&
        playheadSec > c.startSec + 0.25 &&
        playheadSec < c.startSec + getCueEffectiveDuration(c) - 0.25
    );
    if (!cue || cue.locked) {
      notify('Ustaw kursor wewnątrz odblokowanej kwestii, aby ją podzielić.', 'warn');
      return;
    }
    const splitRel = playheadSec - cue.startSec;
    const words = cue.text.trim().split(/\s+/);
    const ratio = splitRel / getCueEffectiveDuration(cue);
    const cutWord = clamp(Math.round(words.length * ratio), 1, Math.max(1, words.length - 1));
    const leftText = words.slice(0, cutWord).join(' ') || cue.text;
    const rightText = words.slice(cutWord).join(' ') || '…';

    const left: DubCue = { ...cue, text: leftText, durationSec: Number(splitRel.toFixed(2)), trimEnd: cue.takes.length ? cue.trimStart + splitRel : 0 };
    const right: DubCue = {
      ...cue,
      id: uid('cue'),
      text: rightText,
      startSec: Number(playheadSec.toFixed(2)),
      durationSec: Number((getCueEffectiveDuration(cue) - splitRel).toFixed(2)),
      trimStart: cue.takes.length ? cue.trimStart + splitRel : 0,
      voiceEffects: { ...cue.voiceEffects },
    };

    commitProject((prev) => ({
      ...prev,
      cues: prev.cues.flatMap((c) => (c.id === cue.id ? [left, right] : [c])),
    }));
    setSelectedCueId(right.id);
    notify('Podzielono kwestię na kursorze (Split).', 'ok');
  }, [playheadSec, selectedCueId, commitProject, notify]);

  const trimCue = useCallback(
    (cueId: string, edge: 'left' | 'right', deltaSec: number) => {
      commitProject((prev) => ({
        ...prev,
        cues: prev.cues.map((c) => {
          if (c.id !== cueId || c.locked) return c;
          if (edge === 'left') {
            const newStart = Math.max(0, Number((c.startSec + deltaSec).toFixed(2)));
            const realDelta = newStart - c.startSec;
            return {
              ...c,
              startSec: newStart,
              durationSec: Math.max(0.3, Number((c.durationSec - realDelta).toFixed(2))),
              trimStart: c.takes.length ? Math.max(0, Number((c.trimStart + realDelta).toFixed(2))) : c.trimStart,
            };
          }
          return {
            ...c,
            durationSec: Math.max(0.3, Number((c.durationSec + deltaSec).toFixed(2))),
          };
        }),
      }), false);
    },
    [commitProject]
  );

  // Preview single cue with DSP
  const previewCue = useCallback(
    async (cueId: string) => {
      const proj = projectRef.current;
      const cue = proj.cues.find((c) => c.id === cueId);
      if (!cue) return;
      const ch = proj.characters.find((x) => x.id === cue.characterId);
      stopPreview();
      try {
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') await ctx.resume();
        const buf = await resolveCueAudio(cue, ch, proj.demoAudioEnabled, ctx.sampleRate);
        if (!buf) {
          notify('Ta kwestia nie ma jeszcze nagrania (włącz podgląd demo lub nagraj mikrofonem).', 'info');
          return;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        previewSourceRef.current = src;
        src.start();
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Błąd odsłuchu kwestii.', 'warn');
      }
    },
    [stopPreview, notify]
  );

  // Auto-trim active take on cue
  const autoTrimCue = useCallback(
    async (cueId: string) => {
      const cue = projectRef.current.cues.find((c) => c.id === cueId);
      const take = cue?.takes.find((t) => t.id === cue.activeTakeId) ?? cue?.takes[cue.takes.length - 1];
      if (!cue || !take) return;
      const blob = await loadMediaBlob(take.audioId);
      if (!blob) return;
      const buf = await decodeBlobToAudioBuffer(blob);
      const bounds = detectSpeechBounds(buf);
      updateCue(cueId, {
        trimStart: bounds.trimStart,
        trimEnd: bounds.trimEnd,
      });
      notify(
        bounds.savedSec > 0
          ? `Przycięto ciszę (−${bounds.savedSec.toFixed(2)}s)`
          : 'Nagranie nie zawiera zbędnej ciszy na brzegach.',
        'ok'
      );
    },
    [updateCue, notify]
  );

  // Import Video or Audio file
  const handleImportVideo = useCallback(
    async (file: File) => {
      try {
        const isAudioOnly =
          file.type.startsWith('audio/') ||
          (/\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(file.name) && !file.type.startsWith('video/'));

        if (isAudioOnly) {
          notify(`Wczytuję plik audio: ${file.name}…`, 'info');
          const id = uid('aud-src');
          await saveMediaBlob(id, file);
          const decoded = await decodeBlobToAudioBuffer(file);
          const origWaveform = computeWaveformBars(decoded, 160);
          commitProject((prev) => ({
            ...prev,
            durationSec: Math.max(prev.durationSec, decoded.duration),
            video: {
              ...prev.video,
              fileName: file.name,
              durationSec: decoded.duration,
              hasAudioTrack: true,
            },
            originalAudio: {
              ...prev.originalAudio,
              audioId: id,
              waveform: origWaveform,
              durationSec: decoded.duration,
            },
          }));
          clearVoiceCache();
          setAutoDubFile(file);
          setAutoDubScan({
            container: 'unknown',
            tracks: [],
            selectedTrackId: null,
            cues: [],
            note: 'Wczytano plik audio — możesz wygenerować napisy z głosów postaci i przetłumaczyć je na polski.',
          });
          setAutoDubOpen(true);
          notify(`Załadowano audio ${file.name} (${decoded.duration.toFixed(1)}s).`, 'ok');
          return;
        }

        notify('Wczytuję plik wideo, generuję miniatury i sprawdzam napisy…', 'info');
        const id = uid('vid');
        await saveMediaBlob(id, file);
        const meta = await extractVideoMetadataAndThumbnails(file, 10);

        let origWaveform: number[] | undefined;
        let hasAudio = false;
        let audioFallback = false;
        try {
          const decoded = await decodeBlobToAudioBuffer(file);
          origWaveform = computeWaveformBars(decoded, 160);
          hasAudio = decoded.numberOfChannels > 0 && decoded.duration > 0.1;
        } catch {
          // Nietypowy kodek audio / duży plik: użyjemy natywnego dźwięku elementu <video> w StageMonitor
          audioFallback = true;
        }

        stopPlayback();
        mixCacheRef.current = null;
        if (projectRef.current.video.videoId) evictDecodedMedia(projectRef.current.video.videoId);

        commitProject((prev) => ({
          ...prev,
          aspectRatio: meta.height > meta.width ? '9:16' : '16:9',
          durationSec: Math.max(prev.durationSec, meta.durationSec),
          video: {
            videoId: id,
            fileName: file.name,
            durationSec: meta.durationSec,
            width: meta.width,
            height: meta.height,
            thumbnails: meta.thumbnails,
            hasAudioTrack: hasAudio,
          },
          originalAudio: {
            ...prev.originalAudio,
            audioId: hasAudio ? id : undefined,
            waveform: hasAudio ? origWaveform : undefined,
            durationSec: meta.durationSec,
          },
        }));
        clearVoiceCache();
        notify(
          audioFallback
            ? `Załadowano ${file.name} (${meta.durationSec.toFixed(1)}s). Audio odtwarzane natywnie z wideo.`
            : `Załadowano ${file.name} (${meta.width}×${meta.height}, ${meta.durationSec.toFixed(1)}s).`,
          'ok'
        );

        // Automatyczne wykrywanie osadzonych napisów w kontenerze
        const scanResult = await detectEmbeddedSubtitles(file, file.name).catch(() => null);
        setAutoDubFile(file);
        setAutoDubScan(scanResult);
        setAutoDubOpen(true);
        if (scanResult && scanResult.cues.length > 0) {
          notify(`Wykryto ${scanResult.cues.length} osadzonych napisów — gotowe do tłumaczenia na PL!`, 'ok');
        }
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się wczytać pliku wideo.', 'warn');
      }
    },
    [commitProject, notify, stopPlayback]
  );

  const handleRemoveVideo = useCallback(async () => {
    stopPlayback();
    mixCacheRef.current = null;
    const oldId = projectRef.current.video.videoId;
    const oldAudId = projectRef.current.originalAudio.audioId;
    commitProject((prev) => ({
      ...prev,
      video: {},
      originalAudio: { ...prev.originalAudio, audioId: undefined, waveform: undefined, durationSec: undefined },
    }));
    clearVoiceCache();
    if (oldId) {
      evictDecodedMedia(oldId);
      await deleteMediaBlob(oldId).catch(() => {});
    }
    if (oldAudId && oldAudId !== oldId) {
      evictDecodedMedia(oldAudId);
      await deleteMediaBlob(oldAudId).catch(() => {});
    }
    notify('Usunięto wideo z projektu.', 'info');
  }, [commitProject, notify, stopPlayback]);

  // Measure BS.1770 LUFS loudness
  const handleMeasureLoudness = useCallback(async () => {
    setMeasuringLoudness(true);
    try {
      const mix = await mixProjectAudio(projectRef.current, { kind: 'master' });
      setLoudnessReading({ lufs: mix.loudness.after, peakDb: mix.peakDb });
      notify(`Pomiar głośności: ${mix.loudness.after.toFixed(1)} LUFS (peak ${mix.peakDb.toFixed(1)} dBFS).`, 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Błąd pomiaru LUFS.', 'warn');
    } finally {
      setMeasuringLoudness(false);
    }
  }, [notify]);

  // Add built-in or custom SFX
  const handleAddBuiltinSfx = useCallback(
    (builtinId: BuiltinSfxId, label: string) => {
      const buf = synthesizeSfx(builtinId);
      const clip: SfxClip = {
        id: uid('sfx'),
        label,
        startSec: Number(playheadSec.toFixed(2)),
        durationSec: Number(buf.duration.toFixed(2)),
        volume: 0.9,
        sourceType: 'builtin',
        builtinId,
        waveform: computeWaveformBars(buf, 48),
      };
      commitProject((prev) => ({ ...prev, sfxClips: [...prev.sfxClips, clip] }));
      setSelectedSfxId(clip.id);
      notify(`Dodano SFX „${label}” w ${playheadSec.toFixed(1)}s.`, 'ok');
    },
    [playheadSec, commitProject, notify]
  );

  const handlePreviewSfx = useCallback((builtinId: BuiltinSfxId) => {
    try {
      const ctx = getAudioContext();
      const buf = synthesizeSfx(builtinId, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
    } catch {
      /* ignore */
    }
  }, []);

  const handleUploadSfx = useCallback(
    async (file: File) => {
      try {
        const audioId = uid('sfx-aud');
        await saveMediaBlob(audioId, file);
        const decoded = await decodeBlobToAudioBuffer(file);
        const clip: SfxClip = {
          id: uid('sfx'),
          label: file.name.replace(/\.[^.]+$/, ''),
          startSec: Number(playheadSec.toFixed(2)),
          durationSec: Number(decoded.duration.toFixed(2)),
          volume: 0.9,
          sourceType: 'custom',
          audioId,
          waveform: computeWaveformBars(decoded, 48),
        };
        commitProject((prev) => ({ ...prev, sfxClips: [...prev.sfxClips, clip] }));
        setSelectedSfxId(clip.id);
        notify(`Dodano własny SFX „${clip.label}”.`, 'ok');
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się wczytać pliku SFX.', 'warn');
      }
    },
    [playheadSec, commitProject, notify]
  );

  const handleUploadMusic = useCallback(
    async (file: File) => {
      try {
        const audioId = uid('bgm');
        await saveMediaBlob(audioId, file);
        commitProject((prev) => ({
          ...prev,
          music: { ...prev.music, id: 'custom', customAudioId: audioId, customFileName: file.name, muted: false },
        }));
        clearVoiceCache();
        notify(`Załadowano podkład muzyczny: ${file.name}`, 'ok');
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Błąd ładowania muzyki.', 'warn');
      }
    },
    [commitProject, notify]
  );

  // Import transcript (SRT/VTT/TXT)
  const handleImportTranscript = useCallback(
    (imported: TranscriptCue[], mode: 'replace' | 'append') => {
      const charMapByName = new Map(projectRef.current.characters.map((c) => [c.name.toLowerCase(), c]));
      const chars = [...projectRef.current.characters];
      const baseTime =
        mode === 'append'
          ? Math.max(0, ...projectRef.current.cues.map((c) => c.startSec + getCueEffectiveDuration(c) + 0.35))
          : 0;

      const newCues: DubCue[] = imported.map((it) => {
        let ch: DubCharacter | undefined;
        if (it.speaker) {
          ch = charMapByName.get(it.speaker.toLowerCase());
          if (!ch) {
            ch = {
              id: uid('char'),
              name: it.speaker,
              role: 'Postać z importu',
              color: CHAR_PALETTE[chars.length % CHAR_PALETTE.length],
              avatarEmoji: '🎙️',
              defaultVoicePreset: 'clean',
              demoPitchHz: 140 + (chars.length % 5) * 35,
              muted: false,
              solo: false,
              volume: 1,
              pan: 0,
              armed: false,
            };
            chars.push(ch);
            charMapByName.set(ch.name.toLowerCase(), ch);
          }
        }
        if (!ch && chars.length === 0) {
          ch = {
            id: uid('char'),
            name: 'Narrator',
            role: 'Głos główny',
            color: CHAR_PALETTE[0],
            avatarEmoji: '🎙️',
            defaultVoicePreset: 'clean',
            demoPitchHz: 165,
            muted: false,
            solo: false,
            volume: 1,
            pan: 0,
            armed: true,
          };
          chars.push(ch);
          charMapByName.set(ch.name.toLowerCase(), ch);
        }
        ch = ch ?? chars[0];
        return {
          id: uid('cue'),
          characterId: ch.id,
          text: it.text,
          startSec: Number((it.start + baseTime).toFixed(2)),
          durationSec: Number(Math.max(0.5, it.end - it.start || estimatePolishDuration(it.text)).toFixed(2)),
          pauseAfterSec: 0.2,
          emotion: 'neutral',
          takes: [],
          trimStart: 0,
          trimEnd: 0,
          fadeInSec: 0.03,
          fadeOutSec: 0.05,
          clipGain: 1,
          voiceEffects: cloneVoicePreset(ch.defaultVoicePreset),
        };
      });

      commitProject((prev) => ({
        ...prev,
        characters: chars,
        cues: mode === 'replace' ? newCues : [...prev.cues, ...newCues],
      }));
      if (newCues[0]) setSelectedCueId(newCues[0].id);
      notify(`Zaimportowano ${newCues.length} kwestii (${mode === 'replace' ? 'zastąpiono' : 'dopisano'}).`, 'ok');
    },
    [commitProject, notify]
  );

  // Apply AI / Auto-Subtitle Dubbing cues
  const handleApplyAutoDub = useCallback(
    (payload: AutoDubApplyPayload) => {
      const existingChars = [...projectRef.current.characters];
      const baseTime =
        payload.mode === 'append'
          ? Math.max(0, ...projectRef.current.cues.map((c) => c.startSec + getCueEffectiveDuration(c) + 0.3))
          : 0;

      const spkToCharId = new Map<number, string>();
      const nextChars: DubCharacter[] = payload.mode === 'replace' ? [] : [...existingChars];

      for (const spk of payload.speakers) {
        const matched =
          payload.mode === 'append'
            ? nextChars.find((c) => c.name.toLowerCase() === spk.label.toLowerCase())
            : undefined;
        if (matched) {
          spkToCharId.set(spk.speakerIndex, matched.id);
        } else {
          const ch: DubCharacter = {
            id: uid('char'),
            name: spk.label,
            role: spk.avgPitchHz ? `Głos ~${spk.avgPitchHz} Hz` : 'Rola dubbingowa',
            color: spk.color,
            avatarEmoji: spk.avatarEmoji,
            defaultVoicePreset: spk.recommendedPreset,
            demoPitchHz: spk.avgPitchHz || 165,
            muted: false,
            solo: false,
            volume: 1,
            pan: 0,
            armed: spk.speakerIndex === 0,
          };
          nextChars.push(ch);
          spkToCharId.set(spk.speakerIndex, ch.id);
        }
      }

      if (nextChars.length === 0) {
        const fallback: DubCharacter = {
          id: uid('char'),
          name: 'Narrator',
          role: 'Głos główny',
          color: CHAR_PALETTE[0],
          avatarEmoji: '🎙️',
          defaultVoicePreset: 'clean',
          demoPitchHz: 165,
          muted: false,
          solo: false,
          volume: 1,
          pan: 0,
          armed: true,
        };
        nextChars.push(fallback);
      }

      const newCues: DubCue[] = payload.cues.map((item) => {
        const charId = spkToCharId.get(item.speakerIndex) ?? nextChars[0].id;
        const ch = nextChars.find((c) => c.id === charId) ?? nextChars[0];
        return {
          id: uid('cue'),
          characterId: ch.id,
          text: item.text,
          textAlt: item.textAlt,
          startSec: Number((item.start + baseTime).toFixed(2)),
          durationSec: Number(Math.max(0.45, item.end - item.start).toFixed(2)),
          pauseAfterSec: 0.12,
          emotion: 'neutral',
          voiceNote: item.shortened ? 'Auto-skrócono pod tempo dubbingu' : undefined,
          takes: [],
          trimStart: 0,
          trimEnd: 0,
          fadeInSec: 0.02,
          fadeOutSec: 0.04,
          clipGain: 1,
          voiceEffects: cloneVoicePreset(ch.defaultVoicePreset),
        };
      });

      const lastEnd = newCues.reduce((m, c) => Math.max(m, c.startSec + c.durationSec + 1), 0);
      commitProject((prev) => ({
        ...prev,
        altLanguageCode: payload.sourceLang !== 'pl' ? payload.sourceLang : prev.altLanguageCode,
        durationSec: Math.max(prev.durationSec, prev.video.durationSec ?? 0, lastEnd),
        characters: nextChars,
        cues: payload.mode === 'replace' ? newCues : [...prev.cues, ...newCues],
      }));
      if (newCues[0]) {
        setSelectedCueId(newCues[0].id);
        setPlayheadSec(newCues[0].startSec);
      }
      setView('studio');
      notify(`Dodano ${newCues.length} kwestii (${nextChars.length} ${nextChars.length === 1 ? 'rola' : 'role'}) gotowych pod dubbing!`, 'ok');
    },
    [commitProject, notify]
  );

  // Command Palette Dispatcher
  const handlePaletteCommand = useCallback(
    (cmdId: string) => {
      switch (cmdId) {
        case 'playback.toggle':
          togglePlay();
          break;
        case 'playback.loop':
          setLoopCue((v) => !v);
          break;
        case 'record.toggle':
          toggleRecordForCue();
          break;
        case 'record.teleprompter':
          setTeleprompterOpen(true);
          break;
        case 'record.scratchpad':
          setScratchpadOpen(true);
          break;
        case 'cue.nextUnrecorded':
          jumpNextUnrecorded();
          break;
        case 'cue.add':
          addCueAt();
          break;
        case 'cue.split':
          splitCueAtPlayhead();
          break;
        case 'cue.duplicate':
          if (selectedCueId) duplicateCue(selectedCueId);
          break;
        case 'cue.delete':
          if (selectedCueId) deleteCue(selectedCueId);
          break;
        case 'cue.lock':
          if (selectedCueId) {
            const c = projectRef.current.cues.find((x) => x.id === selectedCueId);
            if (c) updateCue(c.id, { locked: !c.locked });
          }
          break;
        case 'ai.autoDub':
          setAutoDubFile(null);
          setAutoDubScan(null);
          setAutoDubOpen(true);
          break;
        case 'marker.add':
          commitProject((p) => ({
            ...p,
            markers: [
              ...p.markers,
              { id: uid('m'), timeSec: Number(playheadSec.toFixed(2)), label: `Marker ${p.markers.length + 1}`, color: '#ffe600' },
            ],
          }));
          break;
        case 'edit.undo':
          handleUndo();
          break;
        case 'edit.redo':
          handleRedo();
          break;
        case 'view.studio':
          setView('studio');
          break;
        case 'view.script':
          setView('script');
          break;
        case 'view.cast':
          setView('cast');
          break;
        case 'inspector.cue':
          setView('studio');
          setInspectorTab('cue');
          break;
        case 'inspector.fx':
          setView('studio');
          setInspectorTab('fx');
          break;
        case 'inspector.mixer':
          setView('studio');
          setInspectorTab('mixer');
          break;
        case 'inspector.sfx':
          setView('studio');
          setInspectorTab('sfx');
          break;
        case 'project.projects':
          setProjectsOpen(true);
          break;
        case 'project.export':
          setExportOpen(true);
          break;
        case 'project.qa':
          setHelpTab('qa');
          setHelpOpen(true);
          break;
        default:
          break;
      }
    },
    [
      togglePlay,
      toggleRecordForCue,
      jumpNextUnrecorded,
      addCueAt,
      splitCueAtPlayhead,
      selectedCueId,
      duplicateCue,
      deleteCue,
      updateCue,
      commitProject,
      playheadSec,
      handleUndo,
      handleRedo,
    ]
  );

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setExportOpen(true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (inInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        toggleRecordForCue();
      } else if (e.key === 't' || e.key === 'T') {
        setTeleprompterOpen(true);
      } else if (e.key === 'b' || e.key === 'B') {
        setScratchpadOpen(true);
      } else if (e.key === 'l' || e.key === 'L') {
        setLoopCue((v) => !v);
      } else if (e.key === 's' || e.key === 'S') {
        splitCueAtPlayhead();
      } else if (e.key === 'n' && !e.shiftKey) {
        addCueAt();
      } else if (e.key === 'N' && e.shiftKey) {
        jumpNextUnrecorded();
      } else if ((e.key === 'd' || e.key === 'D') && selectedCueId) {
        duplicateCue(selectedCueId);
      } else if (e.key === 'm' || e.key === 'M') {
        commitProject((p) => ({
          ...p,
          markers: [...p.markers, { id: uid('m'), timeSec: Number(playheadSec.toFixed(2)), label: `Marker ${p.markers.length + 1}`, color: '#ffe600' }],
        }));
      } else if (e.key === 'ArrowLeft') {
        if (e.shiftKey) handleScrub(playheadSec - 1 / projectRef.current.fps);
        else jumpCue(-1);
      } else if (e.key === 'ArrowRight') {
        if (e.shiftKey) handleScrub(playheadSec + 1 / projectRef.current.fps);
        else jumpCue(1);
      } else if (e.key === 'Home') {
        handleScrub(0);
      } else if (e.key === 'End') {
        handleScrub(totalDurationSec);
      } else if (e.key === '?') {
        setHelpTab('shortcuts');
        setHelpOpen(true);
      } else if (e.key === 'Delete' && e.shiftKey && selectedCueId) {
        deleteCue(selectedCueId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePlay,
    toggleRecordForCue,
    splitCueAtPlayhead,
    addCueAt,
    jumpNextUnrecorded,
    duplicateCue,
    deleteCue,
    selectedCueId,
    playheadSec,
    totalDurationSec,
    handleScrub,
    jumpCue,
    handleUndo,
    handleRedo,
    commitProject,
  ]);

  if (!hydrated) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0d0f13] text-sm text-slate-300">
        Ładowanie Dubbing Studio…
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0d0f13] text-slate-100">
      <StudioHeader
        project={project}
        view={view}
        onViewChange={setView}
        saveStatus={saveStatus}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        qaErrorCount={qaErrorCount}
        qaWarnCount={qaWarnCount}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenProjects={() => setProjectsOpen(true)}
        onOpenTeleprompter={() => setTeleprompterOpen(true)}
        onOpenScratchpad={() => setScratchpadOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenHelp={() => {
          setHelpTab(qaErrorCount > 0 ? 'qa' : 'shortcuts');
          setHelpOpen(true);
        }}
        onOpenExport={() => setExportOpen(true)}
        onRenameProject={(title) => commitProject((p) => ({ ...p, title }))}
      />

      {/* MAIN WORKBENCH */}
      {view === 'studio' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Upper split: Stage Monitor + Inspector */}
          <div className="relative grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_360px]">
            <StageMonitor
              project={project}
              videoUrl={videoUrl}
              playheadSec={playheadSec}
              totalDurationSec={totalDurationSec}
              isPlaying={isPlaying}
              isBuffering={isBuffering}
              isRecording={isRecording}
              recSec={recSec}
              micLevel={micLevel}
              loopCue={loopCue}
              playbackRate={playbackRate}
              selectedCue={selectedCue}
              onTogglePlay={togglePlay}
              onStepFrame={(frames) => handleScrub(playheadSec + frames / project.fps)}
              onJumpCue={jumpCue}
              onToggleLoop={() => setLoopCue((v) => !v)}
              onPlaybackRateChange={setPlaybackRate}
              onToggleRecord={() => toggleRecordForCue()}
              onImportVideo={handleImportVideo}
              onRemoveVideo={handleRemoveVideo}
              onOpenAutoDub={() => {
                setAutoDubFile(null);
                setAutoDubScan(null);
                setAutoDubOpen(true);
              }}
              onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
              onToggleOrigMute={() =>
                commitProject((p) => ({
                  ...p,
                  originalAudio: { ...p.originalAudio, muted: !p.originalAudio.muted },
                }))
              }
            />

            <button
              type="button"
              onClick={() => setMobileInspectorOpen((v) => !v)}
              className="absolute right-3 bottom-3 z-30 rounded-full border border-[#ffe600]/60 bg-[#181c26]/95 px-3 py-1.5 text-xs font-bold text-[#ffe600] shadow-lg backdrop-blur lg:hidden"
            >
              {mobileInspectorOpen ? 'Ukryj panel' : 'Inspektor / DSP'}
            </button>

            <div
              className={`min-h-0 overflow-hidden border-l border-[#242b3b] bg-[#121620] lg:block ${
                mobileInspectorOpen ? 'fixed inset-x-0 top-13 bottom-0 z-40 flex flex-col' : 'hidden'
              }`}
            >
              {mobileInspectorOpen && (
                <div className="flex shrink-0 items-center justify-between border-b border-[#242b3b] bg-[#0e1118] px-3 py-2 lg:hidden">
                  <span className="text-xs font-bold text-[#ffe600]">Inspektor / DSP</span>
                  <button
                    type="button"
                    onClick={() => setMobileInspectorOpen(false)}
                    className="rounded-lg bg-[#1d2331] px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Zamknij
                  </button>
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-hidden">
              <InspectorPanel
                project={project}
                selectedCue={selectedCue}
                tab={inspectorTab}
                onTabChange={setInspectorTab}
                isRecording={isRecording}
                loudnessReading={loudnessReading}
                measuringLoudness={measuringLoudness}
                onMeasureLoudness={handleMeasureLoudness}
                onUpdateCue={updateCue}
                onUpdateCueFx={updateCueFx}
                onApplyFxToCharacter={(charId, fx) => {
                  commitProject((prev) => ({
                    ...prev,
                    cues: prev.cues.map((c) => (c.characterId === charId ? { ...c, voiceEffects: { ...fx } } : c)),
                  }));
                  clearVoiceCache();
                  notify('Zastosowano preset DSP do wszystkich kwestii tej postaci.', 'ok');
                }}
                onRecordCue={(cueId) => toggleRecordForCue(cueId)}
                onUploadCueAudio={async (cueId, file) => {
                  try {
                    await attachTakeToCue(cueId, file, 'upload', file.name.replace(/\.[^.]+$/, ''), false);
                    notify(`Wgrano audio do kwestii: ${file.name}`, 'ok');
                  } catch (e) {
                    notify(e instanceof Error ? e.message : 'Błąd wgrywania audio.', 'warn');
                  }
                }}
                onAutoTrimCue={autoTrimCue}
                onSelectTake={(cueId, takeId) => {
                  updateCue(cueId, { activeTakeId: takeId, trimStart: 0, trimEnd: 0 });
                  clearVoiceCache();
                }}
                onDeleteTake={async (cueId, takeId) => {
                  const cue = projectRef.current.cues.find((c) => c.id === cueId);
                  const take = cue?.takes.find((t) => t.id === takeId);
                  commitProject((prev) => ({
                    ...prev,
                    cues: prev.cues.map((c) => {
                      if (c.id !== cueId) return c;
                      const rest = c.takes.filter((t) => t.id !== takeId);
                      return {
                        ...c,
                        takes: rest,
                        activeTakeId: c.activeTakeId === takeId ? rest[rest.length - 1]?.id : c.activeTakeId,
                      };
                    }),
                  }));
                  if (take) await deleteMediaBlob(take.audioId).catch(() => {});
                  clearVoiceCache();
                }}
                onPreviewCue={previewCue}
                onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
                onUpdateMusic={(patch) => {
                  commitProject((p) => ({ ...p, music: { ...p.music, ...patch } }));
                  clearVoiceCache();
                }}
                onUpdateOrig={(patch) => commitProject((p) => ({ ...p, originalAudio: { ...p.originalAudio, ...patch } }))}
                onUploadMusic={handleUploadMusic}
                onAddBuiltinSfx={handleAddBuiltinSfx}
                onPreviewSfx={handlePreviewSfx}
                onUploadSfx={handleUploadSfx}
              />
              </div>
            </div>
          </div>

          {/* Bottom dock: Multi-Track Timeline */}
          <div className="h-[290px] shrink-0 overflow-hidden border-t border-[#262d3d] sm:h-[315px]">
            <MultiTrackTimeline
              project={project}
              totalDurationSec={totalDurationSec}
              playheadSec={playheadSec}
              selectedCueId={selectedCueId}
              selectedSfxId={selectedSfxId}
              onScrub={handleScrub}
              onSelectCue={(id) => {
                setSelectedCueId(id);
                setSelectedSfxId(null);
              }}
              onSelectSfx={(id) => setSelectedSfxId(id)}
              onUpdateCue={updateCue}
              onMoveCueCommit={(cueId, newStartSec) => updateCue(cueId, { startSec: Number(Math.max(0, newStartSec).toFixed(2)) })}
              onTrimCue={trimCue}
              onSplitCueAtPlayhead={splitCueAtPlayhead}
              onAddCueAtPlayhead={() => addCueAt(playheadSec)}
              onDuplicateCue={duplicateCue}
              onDeleteCue={deleteCue}
              onToggleLockCue={(cueId) => {
                const c = projectRef.current.cues.find((x) => x.id === cueId);
                if (c) updateCue(cueId, { locked: !c.locked });
              }}
              onAddMarkerAtPlayhead={() =>
                commitProject((p) => ({
                  ...p,
                  markers: [
                    ...p.markers,
                    { id: uid('m'), timeSec: Number(playheadSec.toFixed(2)), label: `Marker ${p.markers.length + 1}`, color: '#ffe600' },
                  ],
                }))
              }
              onDeleteMarker={(id) => commitProject((p) => ({ ...p, markers: p.markers.filter((m) => m.id !== id) }))}
              onUpdateCharacter={(charId, patch) =>
                commitProject((p) => ({
                  ...p,
                  characters: p.characters.map((ch) => (ch.id === charId ? { ...ch, ...patch } : ch)),
                }))
              }
              onMoveSfx={(sfxId, newStartSec) =>
                commitProject((p) => ({
                  ...p,
                  sfxClips: p.sfxClips.map((s) => (s.id === sfxId ? { ...s, startSec: Number(Math.max(0, newStartSec).toFixed(2)) } : s)),
                }))
              }
              onDeleteSfx={(sfxId) =>
                commitProject((p) => ({ ...p, sfxClips: p.sfxClips.filter((s) => s.id !== sfxId) }))
              }
              onUpdateOrig={(patch) => commitProject((p) => ({ ...p, originalAudio: { ...p.originalAudio, ...patch } }))}
              onUpdateMusic={(patch) => commitProject((p) => ({ ...p, music: { ...p.music, ...patch } }))}
              onRecordCue={(cueId) => toggleRecordForCue(cueId)}
            />
          </div>
        </div>
      )}

      {view === 'script' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ScriptView
            project={project}
            selectedCueId={selectedCueId}
            onSelectAndJump={(cueId) => {
              const c = project.cues.find((x) => x.id === cueId);
              setSelectedCueId(cueId);
              setView('studio');
              if (c) handleScrub(c.startSec);
            }}
            onRecordCue={(cueId) => {
              setSelectedCueId(cueId);
              setView('studio');
              toggleRecordForCue(cueId);
            }}
            onUpdateCue={updateCue}
            onDeleteCue={deleteCue}
            onAddCue={() => addCueAt()}
            onImportTranscript={handleImportTranscript}
            onOpenAutoDub={() => {
              setAutoDubFile(null);
              setAutoDubScan(null);
              setAutoDubOpen(true);
            }}
            onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
          />
        </div>
      )}

      {view === 'cast' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <CastView
            project={project}
            onAddCharacter={() => {
              const idx = project.characters.length;
              const newChar: DubCharacter = {
                id: uid('char'),
                name: `Postać ${idx + 1}`,
                role: 'Rola epizodyczna',
                color: CHAR_PALETTE[idx % CHAR_PALETTE.length],
                avatarEmoji: '🎭',
                defaultVoicePreset: 'clean',
                demoPitchHz: 130 + (idx % 5) * 40,
                muted: false,
                solo: false,
                volume: 1,
                pan: 0,
                armed: false,
              };
              commitProject((p) => ({ ...p, characters: [...p.characters, newChar] }));
            }}
            onUpdateCharacter={(charId, patch) =>
              commitProject((p) => ({
                ...p,
                characters: p.characters.map((ch) => (ch.id === charId ? { ...ch, ...patch } : ch)),
              }))
            }
            onDeleteCharacter={(charId) => {
              const fallback = project.characters.find((c) => c.id !== charId);
              if (!fallback) return;
              commitProject((p) => ({
                ...p,
                characters: p.characters.filter((c) => c.id !== charId),
                cues: p.cues.map((q) => (q.characterId === charId ? { ...q, characterId: fallback.id } : q)),
              }));
              notify('Usunięto postać i przeniesiono jej kwestie.', 'info');
            }}
            onApplyPresetToCharCues={(charId: string, presetId: VoicePresetId) => {
              commitProject((p) => ({
                ...p,
                cues: p.cues.map((q) => (q.characterId === charId ? { ...q, voiceEffects: cloneVoicePreset(presetId) } : q)),
              }));
              clearVoiceCache();
              notify('Zastosowano preset do wszystkich kwestii postaci.', 'ok');
            }}
            onJumpToNextUnrecorded={(charId) => jumpNextUnrecorded(charId)}
          />
        </div>
      )}

      {/* MODALS */}
      <ProjectsModal
        open={projectsOpen}
        projects={projects}
        currentProject={project}
        onClose={() => setProjectsOpen(false)}
        onSelectProject={(id) => {
          const found = projects.find((p) => p.id === id);
          if (found) {
            stopPlayback();
            setProject(found);
            setSelectedCueId(found.cues[0]?.id ?? null);
            setPast([]);
            setFuture([]);
            setPlayheadSec(0);
          }
        }}
        onCreateProject={async (title) => {
          const p = createBlankProject(title);
          await saveProject(p);
          setProjects((prev) => [p, ...prev]);
          setProject(p);
          setSelectedCueId(p.cues[0]?.id ?? null);
          setPast([]);
          setFuture([]);
          setPlayheadSec(0);
          setProjectsOpen(false);
          notify(`Utworzono nowy projekt „${title}”.`, 'ok');
        }}
        onDuplicateProject={async (p) => {
          const copy: DubbingProject = {
            ...JSON.parse(JSON.stringify(p)),
            id: uid('proj'),
            title: `${p.title} (kopia)`,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          await saveProject(copy);
          setProjects((prev) => [copy, ...prev]);
          notify('Zduplikowano projekt.', 'ok');
        }}
        onDeleteProject={async (id) => {
          await deleteProjectById(id);
          setProjects((prev) => {
            const rest = prev.filter((p) => p.id !== id);
            if (project.id === id && rest[0]) {
              setProject(rest[0]);
              setSelectedCueId(rest[0].cues[0]?.id ?? null);
            }
            return rest;
          });
          notify('Usunięto projekt.', 'info');
        }}
        onCreateSnapshot={async (label) => {
          const snap: ProjectSnapshot = {
            id: uid('snap'),
            projectId: project.id,
            label,
            createdAt: Date.now(),
            project: JSON.parse(JSON.stringify(project)),
          };
          await saveSnapshot(snap);
          notify(`Zapisano migawkę „${label}”.`, 'ok');
        }}
        onRestoreSnapshot={(snap) => {
          setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), project]);
          setProject({ ...snap.project, updatedAt: Date.now() });
          notify(`Przywrócono migawkę „${snap.label}”.`, 'ok');
        }}
        onImportProjectJson={async (imported) => {
          const clean: DubbingProject = { ...imported, id: uid('proj'), updatedAt: Date.now() };
          await saveProject(clean);
          setProjects((prev) => [clean, ...prev]);
          setProject(clean);
          setSelectedCueId(clean.cues[0]?.id ?? null);
          setProjectsOpen(false);
          notify(`Zaimportowano projekt „${clean.title}”.`, 'ok');
        }}
      />

      <TeleprompterModal
        open={teleprompterOpen}
        project={project}
        onClose={() => setTeleprompterOpen(false)}
        onApplySegments={async (segments) => {
          for (const seg of segments) {
            await attachTakeToCue(seg.cueId, seg.blob, 'continuous', seg.name, false);
          }
          notify(`Przypisano ${segments.length} dubli z nagrania ciągłego!`, 'ok');
        }}
      />

      <ScratchpadModal
        open={scratchpadOpen}
        onClose={() => setScratchpadOpen(false)}
        onAssignToSelectedCue={async (blob, _dur, label) => {
          const targetId = selectedCueId ?? project.cues[0]?.id;
          if (!targetId) {
            notify('Najpierw wybierz kwestię na osi czasu.', 'warn');
            return;
          }
          await attachTakeToCue(targetId, blob, 'scratchpad', label, false);
          notify(`Przypisano nagranie „${label}” do kwestii.`, 'ok');
        }}
      />

      <ExportModal
        open={exportOpen}
        project={project}
        onClose={() => setExportOpen(false)}
        onNotify={notify}
      />

      <AutoDubModal
        open={autoDubOpen}
        project={project}
        initialFile={autoDubFile}
        initialScan={autoDubScan}
        onClose={() => setAutoDubOpen(false)}
        onApply={handleApplyAutoDub}
        onNotify={notify}
      />

      <CommandPaletteModal
        open={paletteOpen}
        commands={STUDIO_COMMANDS}
        onExecute={handlePaletteCommand}
        onClose={() => setPaletteOpen(false)}
      />

      <HelpQaModal
        open={helpOpen}
        initialTab={helpTab}
        project={project}
        onClose={() => setHelpOpen(false)}
        onJumpToCue={(cueId) => {
          const c = project.cues.find((x) => x.id === cueId);
          setView('studio');
          setSelectedCueId(cueId);
          if (c) handleScrub(c.startSec);
        }}
      />

      <ToastBar toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))} />
    </div>
  );
}
