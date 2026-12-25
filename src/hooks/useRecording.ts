import { useCallback, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { DubbingProject } from '../types/dubbing';
import {
  audioBufferToWavBlob,
  AUTO_TRIM_KEY,
  computeWaveformBars,
  createPcmAudioBuffer,
  decodeBlobToAudioBuffer,
  decodeMediaCached,
} from '../lib/audioEngine';
import { loadAllProjects, loadMediaBlob, saveMediaBlob, saveProject } from '../lib/audioStore';
import { wakeFilm } from '../lib/film';
import { fitTake, speechEdges } from '../lib/fitTake';
import { matchClipGain, peakOf, rmsOf } from '../lib/matchLoudness';
import { startMicSession, type ActiveMicSession } from '../lib/micRecorder';
import { stampProjectChanges } from '../lib/projectChanges';
import { uid } from '../lib/timecode';
import { COUNT_IN_SEC } from './useAdrCountIn';

type Notify = (text: string, tone?: 'ok' | 'warn' | 'info') => void;

interface Options {
  activeMicRef: MutableRefObject<ActiveMicSession | null>;
  recCueIdRef: MutableRefObject<string | null>;
  projectRef: MutableRefObject<DubbingProject>;
  commitProject: (updater: (prev: DubbingProject) => DubbingProject) => void;
  setProjects: Dispatch<SetStateAction<DubbingProject[]>>;
  selectedCueId: string | null;
  setSelectedCueId: (id: string | null) => void;
  setPlayheadSec: (sec: number) => void;
  rollPicture: (fromSec: number) => void;
  stopRolling: () => void;
  onTakeSaved: (audioId: string, blob: Blob, kind: 'take', label: string, durationSec: number) => Promise<void>;
  countIn: {
    adrCountInEnabled: boolean;
    isCountingDown: () => boolean;
    cancelCountIn: () => void;
    startCountIn: (onDone: () => void) => void;
  };
  notify: Notify;
}

/** Microphone capture and saving takes to cues. */
export function useRecording({
  activeMicRef,
  recCueIdRef,
  projectRef,
  commitProject,
  setProjects,
  selectedCueId,
  setSelectedCueId,
  setPlayheadSec,
  rollPicture,
  stopRolling,
  onTakeSaved,
  countIn: { adrCountInEnabled, isCountingDown, cancelCountIn, startCountIn },
  notify,
}: Options) {
  // Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const micStartingRef = useRef(false);
  const cueAtRef = useRef<() => number>(() => 0);
  const recTimerRef = useRef<number | null>(null);

  // Append Take helper
  const attachTakeToCue = useCallback(
    async (
      cueId: string,
      blob: Blob,
      source: 'mic' | 'upload' | 'continuous' | 'scratchpad',
      customLabel?: string,
      autoTrim = false,
      /** Second of the recording at which the picture reached the start of the line. */
      cueAtSec = 0
    ) => {
      const targetProjectId = projectRef.current.id;
      const lineSec = projectRef.current.cues.find((c) => c.id === cueId)?.durationSec ?? 0;
      let decoded = await decodeBlobToAudioBuffer(blob);
      let rate = 1;

      let trimStart = Math.max(0, Math.min(cueAtSec, decoded.duration - 0.2));
      let trimEnd = 0;
      if (autoTrim) {
        // The count-in before the line is not searched, except for an actor who came in too early.
        const from = Math.max(0, trimStart - 0.8);
        const mono = new Float32Array(decoded.length);
        for (let c = 0; c < decoded.numberOfChannels; c += 1) {
          const ch = decoded.getChannelData(c);
          for (let i = 0; i < mono.length; i += 1) mono[i] += ch[i] / decoded.numberOfChannels;
        }
        const fitted = fitTake(mono, decoded.sampleRate, lineSec, from);
        if (fitted) {
          ({ trimStart, trimEnd, rate } = fitted);
          if (rate !== 1) {
            const buffer = createPcmAudioBuffer(1, fitted.samples.length, decoded.sampleRate);
            buffer.copyToChannel(fitted.samples as Float32Array<ArrayBuffer>, 0);
            decoded = buffer;
            blob = audioBufferToWavBlob(buffer);
          }
        }
      }
      const heard = !autoTrim || trimEnd > 0;
      const hadTake = (projectRef.current.cues.find((c) => c.id === cueId)?.takes.length ?? 0) > 0;
      // A dead microphone must not cost the actor the good take.
      if (!heard && hadTake) return { rate, spokenSec: 0, lineSec, saved: false, clipGain: 1 };
      const audioId = uid('take-aud');
      await saveMediaBlob(audioId, blob);
      trimStart = Number(trimStart.toFixed(3));
      trimEnd = Number(trimEnd.toFixed(3));

      const waveform = computeWaveformBars(decoded, 64);
      const ch = decoded.getChannelData(0);
      const spokenFrom = Math.floor(trimStart * decoded.sampleRate);
      const spokenTo = Math.floor((trimEnd > trimStart ? trimEnd : decoded.duration) * decoded.sampleRate);
      const peak = peakOf(ch, spokenFrom, spokenTo);
      const peakDb = peak > 1e-5 ? 20 * Math.log10(peak) : -60;
      let clipGain = 1;
      const origId = projectRef.current.originalAudio.audioId;
      const line = projectRef.current.cues.find((c) => c.id === cueId);
      if (origId && line) {
        try {
          const origBlob = await loadMediaBlob(origId);
          if (origBlob) {
            const orig = await decodeMediaCached(origId, origBlob);
            const origCh = orig.getChannelData(0);
            const from = Math.floor(line.startSec * orig.sampleRate);
            const to = Math.min(orig.length, Math.floor((line.startSec + line.durationSec) * orig.sampleRate));
            const window = origCh.subarray(from, to);
            const edges = speechEdges(window, orig.sampleRate);
            const origRms = edges
              ? rmsOf(window, edges.start * orig.sampleRate, edges.end * orig.sampleRate)
              : rmsOf(window);
            clipGain = matchClipGain(rmsOf(ch, spokenFrom, spokenTo), origRms, peak);
          }
        } catch {
          /* The take is kept even when the original cannot be read. */
        }
      }
      const resolvedLabel = customLabel || undefined;

      const addTake = (prev: DubbingProject): DubbingProject => ({
        ...prev,
        cues: prev.cues.map((c) => {
          if (c.id !== cueId) return c;
          const takeId = uid('take');
          const take = {
            id: takeId,
            label: resolvedLabel || 'Dubel',
            audioId,
            durationSec: Number(decoded.duration.toFixed(3)),
            waveform,
            createdAt: Date.now(),
            source,
            trimStart,
            trimEnd,
            peakDb: Number(peakDb.toFixed(1)),
          };
          return {
            ...c,
            // A line has one take: the new one replaces the old. Undo brings the old one back.
            takes: [take],
            activeTakeId: takeId,
            trimStart,
            trimEnd,
            clipGain,
            // A new recording always goes back to the director.
            reviewStatus: 'review' as const,
          };
        }),
      });
      if (projectRef.current.id === targetProjectId) {
        commitProject(addTake);
      } else {
        // Another project was opened while the recording was being decoded.
        const target = (await loadAllProjects()).find((p) => p.id === targetProjectId);
        if (target) {
          const updated = stampProjectChanges(target, addTake(target));
          await saveProject(updated);
          setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        }
      }
      void onTakeSaved(audioId, blob, 'take', resolvedLabel || 'Nowy dubel', decoded.duration);
      return { rate, spokenSec: trimEnd > 0 ? trimEnd - trimStart : 0, lineSec, saved: true, clipGain };
    },
    [commitProject, onTakeSaved]
  );

  // Record Toggle (with optional ADR 3-2-1 count-in beeps & pre-roll)
  const toggleRecordForCue = useCallback(
    async (cueId?: string) => {
      // Cancel pending count-in if user presses Record again while counting down
      if (isCountingDown()) {
        cancelCountIn();
        stopRolling();
        activeMicRef.current?.cancel();
        activeMicRef.current = null;
        notify('Anulowano odliczanie ADR.', 'info');
        return;
      }

      if (isRecording) {
        const session = activeMicRef.current;
        const targetId = recCueIdRef.current;
        if (recTimerRef.current) window.clearInterval(recTimerRef.current);
        const cueAtSec = cueAtRef.current();
        stopRolling();
        setIsRecording(false);
        setMicLevel(0);
        activeMicRef.current = null;
        recCueIdRef.current = null;
        const recorded = projectRef.current.cues.find((c) => c.id === targetId);
        if (recorded) setPlayheadSec(recorded.startSec);
        if (!session || !targetId) return;
        try {
          // People press Stop with the last word still in the air.
          await new Promise((resolve) => setTimeout(resolve, 300));
          const blob = await session.stop();
          const autoTrim = (() => {
            try {
              return localStorage.getItem(AUTO_TRIM_KEY) !== '0';
            } catch {
              return true;
            }
          })();
          const { rate, spokenSec, lineSec, saved, clipGain } = await attachTakeToCue(targetId, blob, 'mic', undefined, autoTrim, cueAtSec);
          const over = spokenSec - lineSec;
          const pace = rate === 1 ? '' : `, ${rate > 1 ? 'przyspieszony' : 'zwolniony'} o ${Math.round(Math.abs(rate - 1) * 100)}%`;
          const loud = clipGain > 1.05 ? ', głośność jak w oryginale' : '';
          if (!saved) notify('Nie słychać głosu, więc został poprzedni dubel. Sprawdź mikrofon.', 'warn');
          else if (autoTrim && spokenSec === 0) notify('Zapisano dubel, ale nie słychać w nim głosu. Sprawdź mikrofon.', 'warn');
          else if (spokenSec > 0 && over > 0.05) notify(`Zapisano dubel${pace}${loud}, ale nadal jest o ${over.toFixed(1)} s za długi. Powiedz tę kwestię szybciej.`, 'warn');
          else if (spokenSec > 0 && over < -0.05) notify(`Zapisano dubel${pace}${loud}. Jest o ${(-over).toFixed(1)} s krótszy od kwestii.`, 'info');
          else notify(`Zapisano dubel bez ciszy na brzegach${pace}${loud}, równo z kwestią.`, 'ok');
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

      // A second click while the browser asks for the microphone must not open a second session.
      if (micStartingRef.current || activeMicRef.current) return;
      micStartingRef.current = true;
      wakeFilm();
      setSelectedCueId(id);
      setPlayheadSec(cue.startSec);

      let session: ActiveMicSession;
      try {
        session = await startMicSession((lv) => setMicLevel(lv));
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Brak dostępu do mikrofonu.', 'warn');
        return;
      } finally {
        micStartingRef.current = false;
      }
      activeMicRef.current = session;
      recCueIdRef.current = id;

      // The picture starts during the count-in, so the actor sees the moment coming.
      const leadSec = adrCountInEnabled ? COUNT_IN_SEC : 0;
      const cueAtMs = performance.now() + leadSec * 1000;
      const seen: number[] = [];
      cueAtRef.current = () => {
        // The film starts with a small delay, so its own clock is better than ours.
        const sorted = [...seen].sort((a, b) => a - b);
        const at = sorted.length > 0 ? sorted[sorted.length >> 1] : cueAtMs;
        return Math.max(0.001, (at - session.startedAt()) / 1000);
      };
      rollPicture(cue.startSec - leadSec);

      const beginCapture = () => {
        setIsRecording(true);
        setRecSec(0);
        const t0 = performance.now();
        recTimerRef.current = window.setInterval(() => {
          const now = performance.now();
          setRecSec((now - t0) / 1000);
          const film = document.querySelector<HTMLVideoElement>('video[data-picture]');
          if (film && !film.paused && !film.seeking && !film.ended && film.readyState >= 3) {
            seen.push(now - (film.currentTime - cue.startSec) * 1000);
          }
        }, 80);
      };
      if (leadSec > 0) startCountIn(beginCapture);
      else beginCapture();
    },
    [
      isRecording,
      selectedCueId,
      adrCountInEnabled,
      isCountingDown,
      cancelCountIn,
      startCountIn,
      rollPicture,
      stopRolling,
      attachTakeToCue,
      notify,
    ]
  );


  return { isRecording, recSec, micLevel, attachTakeToCue, toggleRecordForCue };
}
