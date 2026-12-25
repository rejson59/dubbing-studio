import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { DubbingProject } from '../types/dubbing';
import {
  decodeMediaCached,
  getAudioContext,
  mixProjectAudio,
  origLineRms,
  resolveCueAudio,
} from '../lib/audioEngine';
import { loadMediaBlob } from '../lib/audioStore';
import { wakeFilm } from '../lib/film';
import { PREVIEW_QUALITY_CONFIGS, type ResolvedPreviewQuality } from '../lib/previewQuality';
import { calcProjectTotalDuration, clamp, getCueEffectiveDuration, withTake } from '../lib/timecode';
import { computeAudioMixSignature, hasWebAudioContent } from '../lib/timelineActions';
import type { ArmedPreview } from '../lib/syncPreview';

type Notify = (text: string, tone?: 'ok' | 'warn' | 'info') => void;

interface Options {
  project: DubbingProject;
  projectRef: MutableRefObject<DubbingProject>;
  selectedCueId: string | null;
  notify: Notify;
}

/** Playhead, mix playback, scrubbing and single-cue preview. */
export function usePlayback({ project, projectRef, selectedCueId, notify }: Options) {
  // Transport & Playback
  const [playheadSec, setPlayheadSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [loopCue, setLoopCue] = useState(false);
  const [loopRange, setLoopRange] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  const [abOriginalMode, setAbOriginalMode] = useState(false);
  const abOriginalModeRef = useRef(false);
  const abGainNodeRef = useRef<GainNode | null>(null);
  useEffect(() => {
    abOriginalModeRef.current = abOriginalMode;
    if (abGainNodeRef.current) {
      abGainNodeRef.current.gain.value = abOriginalMode ? 0 : 1;
    }
  }, [abOriginalMode]);
  // Audio playback nodes & race-condition / caching refs
  const playSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const previewSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playTokenRef = useRef(0);
  const mixCacheRef = useRef<{ key: string; buffer: AudioBuffer; durationSec: number } | null>(null);
  /** Changes when a file used by the mix arrives; the project itself says nothing about files. */
  const mixRevisionRef = useRef(0);
  const [mixRevision, setMixRevision] = useState(0);
  const mixFilesChanged = useCallback(() => {
    mixRevisionRef.current += 1;
    setMixRevision(mixRevisionRef.current);
  }, []);
  const pendingMixRef = useRef<{ key: string; mix: ReturnType<typeof mixProjectAudio> } | null>(null);
  const mixKey = useCallback((proj: DubbingProject, sampleRate: number) => `${computeAudioMixSignature(proj)}|${sampleRate}|${mixRevisionRef.current}`, []);
  /** The mix of this state of the project, made only once also when two places ask for it. */
  const loadMix = useCallback(async (proj: DubbingProject, sampleRate: number) => {
    const key = mixKey(proj, sampleRate);
    if (mixCacheRef.current?.key === key) return { ...mixCacheRef.current, warnings: [] as string[] };
    if (pendingMixRef.current?.key !== key) pendingMixRef.current = { key, mix: mixProjectAudio(proj, { kind: 'master' }, sampleRate) };
    const pending = pendingMixRef.current;
    try {
      const mix = await pending.mix;
      if (pendingMixRef.current === pending) mixCacheRef.current = { key, buffer: mix.buffer, durationSec: mix.durationSec };
      return mix;
    } finally {
      if (pendingMixRef.current === pending) pendingMixRef.current = null;
    }
  }, [mixKey]);
  /** Puts a fresh mix under the sound that plays now. Empty when nothing plays from a mix. */
  const swapMixRef = useRef<(() => Promise<void>) | null>(null);
  const scrubTimerRef = useRef<number | null>(null);
  const playStartCtxTimeRef = useRef(0);
  const playStartPosRef = useRef(0);
  const playheadRef = useRef(playheadSec);
  const uiCommitIntervalMsRef = useRef<number>(PREVIEW_QUALITY_CONFIGS.full.uiCommitIntervalMs);
  const nativeVideoClockRef = useRef<{ timeSec: number; wallMs: number } | null>(null);
  const handlePreviewQualityChange = useCallback((tier: ResolvedPreviewQuality) => {
    uiCommitIntervalMsRef.current = PREVIEW_QUALITY_CONFIGS[tier].uiCommitIntervalMs;
  }, []);
  const handleNativeVideoTime = useCallback((timeSec: number) => {
    nativeVideoClockRef.current = { timeSec, wallMs: performance.now() };
  }, []);
  playheadRef.current = playheadSec;
  const playbackRateRef = useRef(playbackRate);
  const rafRef = useRef(0);

  // Stop playback helper (always invalidates any in-flight async mix!)
  const stopPlayback = useCallback((keepPlayingFlag = false) => {
    playTokenRef.current += 1;
    nativeVideoClockRef.current = null;
    swapMixRef.current = null;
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

  const previewTokenRef = useRef(0);
  const stopPreview = useCallback(() => {
    // Sound that is still being prepared must not start later, e.g. in the middle of a recording.
    previewTokenRef.current += 1;
    const src = previewSourceRef.current;
    previewSourceRef.current = null;
    if (!src) return;
    src.onended = null;
    try {
      src.stop();
    } catch {
      /* ignore */
    }
    try {
      src.disconnect();
    } catch {
      /* ignore */
    }
  }, []);

  // While recording, the picture runs in silence so the actor can follow the lips.
  const [isRolling, setIsRolling] = useState(false);
  const rollRef = useRef(0);
  const stopRolling = useCallback(() => {
    cancelAnimationFrame(rollRef.current);
    rollRef.current = 0;
    setIsRolling(false);
  }, []);
  /** Starts at `fromSec`; a negative value holds the first frame until its time comes. */
  const rollPicture = useCallback(
    (fromSec: number) => {
      stopPreview();
      stopPlayback();
      cancelAnimationFrame(rollRef.current);
      const t0 = performance.now();
      const end = calcProjectTotalDuration(projectRef.current);
      let started = false;
      let committed = 0;
      setPlayheadSec(Math.max(0, fromSec));
      const tick = () => {
        const now = performance.now();
        const pos = fromSec + (now - t0) / 1000;
        if (pos >= end) return;
        if (pos >= 0) {
          if (!started) {
            started = true;
            setIsRolling(true);
          }
          if (now - committed >= 50) {
            committed = now;
            playheadRef.current = pos;
            setPlayheadSec(pos);
          }
        }
        rollRef.current = requestAnimationFrame(tick);
      };
      tick();
    },
    [stopPreview, stopPlayback, projectRef]
  );
  useEffect(() => () => cancelAnimationFrame(rollRef.current), []);

  const armBuffer = useCallback(
    (token: number, ctx: AudioContext, buf: AudioBuffer, offsetSec: number, durationSec: number): ArmedPreview => ({
      duration: durationSec,
      start: () => {
        if (token !== previewTokenRef.current) return false;
        const prev = previewSourceRef.current;
        previewSourceRef.current = null;
        if (prev) {
          prev.onended = null;
          try {
            prev.stop();
          } catch {
            /* ignore */
          }
          try {
            prev.disconnect();
          } catch {
            /* ignore */
          }
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        previewSourceRef.current = src;
        src.onended = () => {
          if (previewSourceRef.current === src) previewSourceRef.current = null;
        };
        src.start(0, offsetSec, durationSec);
        return true;
      },
    }),
    []
  );

  /** Decode the original line, but do not start it — the booth starts picture and sound in one beat. */
  const prepareOriginalWindow = useCallback(
    async (startSec: number, endSec: number): Promise<ArmedPreview | null> => {
      const origId = projectRef.current.originalAudio.audioId ?? projectRef.current.video.videoId;
      if (!origId) {
        notify('Brak wgranej ścieżki oryginału — wskaż plik wideo lub audio, aby go odsłuchać.', 'info');
        return null;
      }
      stopPreview();
      const token = previewTokenRef.current;
      try {
        const blob = await loadMediaBlob(origId);
        if (!blob || token !== previewTokenRef.current) return null;
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') await ctx.resume();
        const buf = await decodeMediaCached(origId, blob);
        if (token !== previewTokenRef.current) return null;
        const offset = clamp(startSec, 0, Math.max(0, buf.duration - 0.1));
        return armBuffer(token, ctx, buf, offset, Math.max(0.4, endSec - startSec));
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Nie udało się odtworzyć oryginału.', 'warn');
        return null;
      }
    },
    [stopPreview, notify, projectRef, armBuffer]
  );

  const handlePlayOriginalWindow = useCallback(
    async (startSec: number, endSec: number) => {
      const armed = await prepareOriginalWindow(startSec, endSec);
      armed?.start();
    },
    [prepareOriginalWindow]
  );

  const totalDurationSec = useMemo(() => calcProjectTotalDuration(project), [project]);

  // Real-time synchronized audio playback with mix caching & race-condition guard
  const startPlaybackFrom = useCallback(
    async (fromSec: number) => {
      stopPreview();
      stopPlayback(true);
      nativeVideoClockRef.current = null;
      const token = playTokenRef.current;

      const proj = projectRef.current;
      const total = calcProjectTotalDuration(proj);
      const activeCue = loopCue ? proj.cues.find((c) => c.id === selectedCueId) : null;
      const hasSceneRange =
        loopRange &&
        typeof proj.rangeInSec === 'number' &&
        typeof proj.rangeOutSec === 'number' &&
        proj.rangeOutSec > proj.rangeInSec + 0.2;
      const loopActive = Boolean(activeCue && loopCue) || hasSceneRange;
      const cueStart = activeCue && loopCue ? activeCue.startSec : hasSceneRange ? proj.rangeInSec! : 0;
      const cueEnd =
        activeCue && loopCue
          ? activeCue.startSec + getCueEffectiveDuration(activeCue)
          : hasSceneRange
          ? proj.rangeOutSec!
          : total;

      // Jeśli kursor jest na samym końcu nagrania — wystartuj od początku.
      // W trybie ADR Loop lub pętli In–Out skocz na początek zakresu.
      let startAt = fromSec;
      if (loopActive && (fromSec < cueStart - 0.05 || fromSec >= cueEnd - 0.08)) {
        startAt = cueStart;
      } else if (fromSec >= total - 0.12) {
        startAt = 0;
      }
      startAt = clamp(startAt, 0, Math.max(0, total - 0.05));
      setPlayheadSec(startAt);
      setIsPlaying(true);

      // FAST PATH (0 ms, 0 MB RAM): when there are no takes, music, SFX or demo audio,
      // skip allocating a ~1.2 GB offline mix buffer on 25-min videos and clock directly off performance.now()
      // while the browser plays the MP4 natively on GPU!
      if (!hasWebAudioContent(proj)) {
        setIsBuffering(false);
        let wallStart = performance.now();
        let posBase = startAt;
        let lastUiCommit = 0;
        nativeVideoClockRef.current = null;
        const fastTick = (nowMs: number) => {
          if (token !== playTokenRef.current) return;
          const r = playbackRateRef.current;
          const nativeClock = nativeVideoClockRef.current;
          // Follow the GPU <video> decoder clock when active so slow 4K frames never cause seek-thrashing
          const pos =
            nativeClock && nowMs - nativeClock.wallMs < 1500
              ? nativeClock.timeSec + ((nowMs - nativeClock.wallMs) / 1000) * r
              : posBase + ((nowMs - wallStart) / 1000) * r;
          if (loopActive && pos >= cueEnd) {
            posBase = cueStart;
            wallStart = nowMs;
            nativeVideoClockRef.current = null;
            playheadRef.current = cueStart;
            setPlayheadSec(cueStart);
            lastUiCommit = nowMs;
            rafRef.current = requestAnimationFrame(fastTick);
            return;
          }
          if (pos >= total) {
            playheadRef.current = 0;
            nativeVideoClockRef.current = null;
            setPlayheadSec(0);
            stopPlayback();
            return;
          }
          playheadRef.current = pos;
          if (nowMs - lastUiCommit >= uiCommitIntervalMsRef.current) {
            lastUiCommit = nowMs;
            setPlayheadSec(pos);
          }
          rafRef.current = requestAnimationFrame(fastTick);
        };
        rafRef.current = requestAnimationFrame(fastTick);
        return;
      }

      try {
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') {
          await ctx.resume();
          if (token !== playTokenRef.current) return;
        }

        if (!mixCacheRef.current || mixCacheRef.current.key !== mixKey(proj, ctx.sampleRate)) setIsBuffering(true);
        const mix = await loadMix(proj, ctx.sampleRate);
        if (token !== playTokenRef.current) return;
        let { buffer, durationSec } = mix;
        setIsBuffering(false);
        if (mix.warnings?.length) notify(mix.warnings[0], 'warn');

        const safeOffset = clamp(startAt, 0, Math.max(0, buffer.duration - 0.02));
        let lastUiCommit = 0;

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
          const gain = ctx.createGain();
          gain.gain.value = abOriginalModeRef.current ? 0 : 1;
          abGainNodeRef.current = gain;
          src.connect(gain);
          gain.connect(ctx.destination);

          playStartCtxTimeRef.current = ctx.currentTime;
          playStartPosRef.current = offsetSec;
          playSourceRef.current = src;
          playheadRef.current = offsetSec;
          setPlayheadSec(offsetSec);

          src.onended = () => {
            if (token !== playTokenRef.current || playSourceRef.current !== src) return;
            if (loopActive) {
              launchBuffer(clamp(cueStart, 0, Math.max(0, buffer.duration - 0.02)));
              return;
            }
            playheadRef.current = 0;
            setPlayheadSec(0);
            stopPlayback();
          };

          src.start(0, offsetSec);
        };

        // Throttle React playhead state to ~20 Hz while Web Audio & GPU video run at full 60 fps / 48 kHz
        const tick = (nowMs: number) => {
          if (token !== playTokenRef.current) return;
          const r = playbackRateRef.current;
          const elapsed = (ctx.currentTime - playStartCtxTimeRef.current) * r;
          const pos = playStartPosRef.current + elapsed;
          if (loopActive && pos >= cueEnd) {
            launchBuffer(clamp(cueStart, 0, Math.max(0, buffer.duration - 0.02)));
            lastUiCommit = nowMs;
            rafRef.current = requestAnimationFrame(tick);
            return;
          }
          if (pos >= Math.min(durationSec, total)) {
            playheadRef.current = 0;
            setPlayheadSec(0);
            stopPlayback();
            return;
          }
          playheadRef.current = pos;
          if (nowMs - lastUiCommit >= uiCommitIntervalMsRef.current) {
            lastUiCommit = nowMs;
            setPlayheadSec(pos);
          }
          rafRef.current = requestAnimationFrame(tick);
        };

        launchBuffer(safeOffset);
        rafRef.current = requestAnimationFrame(tick);
        swapMixRef.current = async () => {
          const now = projectRef.current;
          if (now.id !== proj.id) return;
          const next = await loadMix(now, ctx.sampleRate).catch(() => null);
          if (!next || token !== playTokenRef.current || next.buffer === buffer) return;
          ({ buffer, durationSec } = next);
          const at = playStartPosRef.current + (ctx.currentTime - playStartCtxTimeRef.current) * playbackRateRef.current;
          launchBuffer(clamp(at, 0, Math.max(0, buffer.duration - 0.02)));
        };
      } catch (e) {
        if (token !== playTokenRef.current) return;
        stopPlayback();
        notify(e instanceof Error ? e.message : 'Nie udało się uruchomić odtwarzania.', 'warn');
      }
    },
    [loopCue, loopRange, selectedCueId, stopPlayback, stopPreview, loadMix, mixKey, notify, projectRef]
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

  // A change of the mix (a new take, mute, volume) while listening: the old sound plays on until the new one is ready.
  const mixSig = useMemo(() => computeAudioMixSignature(project), [project]);
  const heardRef = useRef({ mixSig, mixRevision });
  useEffect(() => {
    const before = heardRef.current;
    if (before.mixSig === mixSig && before.mixRevision === mixRevision) return;
    const timer = window.setTimeout(() => {
      // The sound is being prepared: this runs again as soon as it plays.
      if (isPlaying && isBuffering) return;
      heardRef.current = { mixSig, mixRevision };
      if (isPlaying) {
        if (swapMixRef.current) void swapMixRef.current();
        else void startPlaybackFrom(playheadRef.current);
        return;
      }
      // New files came while nothing plays: prepare the sound now, so Play starts at once.
      const proj = projectRef.current;
      const quiet = !rollRef.current && document.visibilityState === 'visible';
      if (before.mixRevision !== mixRevision && quiet && hasWebAudioContent(proj) && calcProjectTotalDuration(proj) <= 300) {
        void loadMix(proj, getAudioContext().sampleRate).catch(() => {});
      }
    }, isPlaying ? 90 : 500);
    return () => window.clearTimeout(timer);
  }, [mixSig, mixRevision, isPlaying, isBuffering, startPlaybackFrom, loadMix, projectRef]);

  // Czyszczenie timerów / źródeł audio przy odmontowaniu komponentu
  useEffect(() => {
    return () => {
      stopPlayback();
      stopPreview();
    };
  }, [stopPlayback, stopPreview]);

  const togglePlay = useCallback(() => {
    if (rollRef.current) return;
    if (isPlaying || isBuffering) {
      stopPlayback();
    } else {
      wakeFilm();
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

  /** Decode a take, but do not start it — the booth starts picture and voice in one beat. */
  const prepareCuePreview = useCallback(
    async (cueId: string, takeId?: string): Promise<ArmedPreview | null> => {
      const proj = projectRef.current;
      const found = proj.cues.find((c) => c.id === cueId);
      if (!found) return null;
      // Listening to another take must not change which take is active in the mix.
      const cue = takeId && takeId !== found.activeTakeId ? withTake(found, takeId) : found;
      const ch = proj.characters.find((x) => x.id === cue.characterId);
      stopPreview();
      const token = previewTokenRef.current;
      try {
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') await ctx.resume();
        const origRms = await origLineRms(proj.originalAudio.audioId ?? proj.video.videoId, cue.startSec, cue.durationSec);
        const buf = await resolveCueAudio(cue, ch, proj.demoAudioEnabled, ctx.sampleRate, origRms);
        if (token !== previewTokenRef.current) return null;
        if (!buf) {
          notify('Ta kwestia nie ma jeszcze nagrania (włącz podgląd demo lub nagraj mikrofonem).', 'info');
          return null;
        }
        return armBuffer(token, ctx, buf, 0, buf.duration);
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Błąd odsłuchu kwestii.', 'warn');
        return null;
      }
    },
    [stopPreview, notify, projectRef, armBuffer]
  );

  // Preview single cue. Gives back its length at the moment the sound starts, or 0.
  const previewCue = useCallback(
    async (cueId: string, takeId?: string): Promise<number> => {
      const armed = await prepareCuePreview(cueId, takeId);
      if (!armed?.start()) return 0;
      return armed.duration;
    },
    [prepareCuePreview]
  );


  return {
    playheadSec,
    setPlayheadSec,
    isPlaying,
    isBuffering,
    loopCue,
    setLoopCue,
    loopRange,
    setLoopRange,
    playbackRate,
    setPlaybackRate,
    abOriginalMode,
    setAbOriginalMode,
    totalDurationSec,
    playheadRef,
    mixCacheRef,
    mixFilesChanged,
    handlePreviewQualityChange,
    handleNativeVideoTime,
    stopPlayback,
    togglePlay,
    handleScrub,
    previewCue,
    prepareCuePreview,
    stopPreview,
    handlePlayOriginalWindow,
    prepareOriginalWindow,
    isRolling,
    rollPicture,
    stopRolling,
  };
}
