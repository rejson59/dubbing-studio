import { useCallback, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { DubbingProject } from '../types/dubbing';
import {
  AUTO_TRIM_KEY,
  clearVoiceCache,
  computeWaveformBars,
  decodeBlobToAudioBuffer,
  detectSpeechBounds,
} from '../lib/audioEngine';
import { loadAllProjects, saveMediaBlob, saveProject } from '../lib/audioStore';
import { startMicSession, type ActiveMicSession } from '../lib/micRecorder';
import { stampProjectChanges } from '../lib/projectChanges';
import { uid } from '../lib/timecode';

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
  stopPlayback: () => void;
  playOriginalWindow: (startSec: number, endSec: number) => Promise<void>;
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
  stopPlayback,
  playOriginalWindow,
  onTakeSaved,
  countIn: { adrCountInEnabled, isCountingDown, cancelCountIn, startCountIn },
  notify,
}: Options) {
  // Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const micStartingRef = useRef(false);
  const recTimerRef = useRef<number | null>(null);

  // Append Take helper
  const attachTakeToCue = useCallback(
    async (
      cueId: string,
      blob: Blob,
      source: 'mic' | 'upload' | 'continuous' | 'scratchpad',
      customLabel?: string,
      autoTrim = false
    ) => {
      const targetProjectId = projectRef.current.id;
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
      const resolvedLabel = customLabel || undefined;

      const addTake = (prev: DubbingProject): DubbingProject => ({
        ...prev,
        cues: prev.cues.map((c) => {
          if (c.id !== cueId) return c;
          const takeId = uid('take');
          const take = {
            id: takeId,
            label: resolvedLabel || `Dubel ${c.takes.length + 1}`,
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
      clearVoiceCache();
      void onTakeSaved(audioId, blob, 'take', resolvedLabel || 'Nowy dubel', decoded.duration);
    },
    [commitProject, onTakeSaved]
  );

  // Record Toggle (with optional ADR 3-2-1 count-in beeps & pre-roll)
  const toggleRecordForCue = useCallback(
    async (cueId?: string) => {
      // Cancel pending count-in if user presses Record again while counting down
      if (isCountingDown()) {
        cancelCountIn();
        notify('Anulowano odliczanie ADR.', 'info');
        return;
      }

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

      const beginCapture = async () => {
        // A second click while the browser asks for the microphone must not open a second session.
        if (micStartingRef.current || activeMicRef.current) return;
        micStartingRef.current = true;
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
        } finally {
          micStartingRef.current = false;
        }
      };

      if (adrCountInEnabled) {
        // Optional subtle pre-roll of original audio before cue entry
        if (projectRef.current.originalAudio.audioId && cue.startSec > 0.3) {
          const preStart = Math.max(0, cue.startSec - 1.6);
          void playOriginalWindow(preStart, cue.startSec);
        }
        startCountIn(() => {
          void beginCapture();
        });
        return;
      }

      await beginCapture();
    },
    [
      isRecording,
      selectedCueId,
      adrCountInEnabled,
      isCountingDown,
      cancelCountIn,
      startCountIn,
      stopPlayback,
      attachTakeToCue,
      playOriginalWindow,
      notify,
    ]
  );


  return { isRecording, recSec, micLevel, attachTakeToCue, toggleRecordForCue };
}
