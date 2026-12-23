import React, { useEffect, useRef, useState } from 'react';
import { Mic, Play, RotateCcw, Square, Volume2 } from 'lucide-react';

interface MicTestResult {
  rmsDb: number;
  peak: number;
  clippedRatio: number;
  verdict: 'great' | 'ok' | 'microwave';
  headline: string;
  tip: string;
}

const TEST_DURATION_MS = 5000;

export const MicTestWidget: React.FC = () => {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [liveLevel, setLiveLevel] = useState(0);
  const [result, setResult] = useState<MicTestResult | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cleanupRef = useRef<() => void>(() => {});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stopEarlyRef = useRef<() => void>(() => {});

  useEffect(() => {
    return () => {
      cleanupRef.current();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const startTest = async () => {
    setErrorMsg(null);
    setResult(null);
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase('error');
      setErrorMsg('Twoja przeglądarka nie udostępnia mikrofonu (sprawdź uprawnienia lub HTTPS).');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      });

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);

      const recorder = typeof MediaRecorder !== 'undefined' ? new MediaRecorder(stream) : null;
      const chunks: BlobPart[] = [];
      if (recorder) {
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.start();
      }

      const data = new Float32Array(analyser.fftSize);
      const rmsSamples: number[] = [];
      let maxPeak = 0;
      let clippedSamples = 0;
      let totalSamples = 0;
      const startedAt = performance.now();
      let stopped = false;

      const finish = () => {
        if (stopped) return;
        stopped = true;
        cancelAnimationFrame(rafId);

        const finishAudio = () => {
          if (chunks.length > 0) {
            const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
            setAudioUrl(URL.createObjectURL(blob));
          }
        };

        if (recorder && recorder.state !== 'inactive') {
          recorder.onstop = () => {
            finishAudio();
            stream.getTracks().forEach((t) => t.stop());
            void ctx.close();
          };
          recorder.stop();
        } else {
          stream.getTracks().forEach((t) => t.stop());
          void ctx.close();
        }

        const avgRms =
          rmsSamples.length > 0
            ? rmsSamples.reduce((a, b) => a + b, 0) / rmsSamples.length
            : 0;
        const rmsDb = avgRms > 1e-5 ? Math.round(20 * Math.log10(avgRms)) : -60;
        const clippedRatio = totalSamples > 0 ? clippedSamples / totalSamples : 0;

        let nextResult: MicTestResult;
        if (rmsDb < -44) {
          nextResult = {
            rmsDb,
            peak: maxPeak,
            clippedRatio,
            verdict: 'microwave',
            headline: 'Bardzo cicho — albo nie mówiłeś, albo mikrofon ma zły poziom',
            tip: 'Podejdź bliżej mikrofonu albo podbij jego głośność w ustawieniach systemu i powtórz test.',
          };
        } else if (clippedRatio > 0.01 || maxPeak >= 0.99) {
          nextResult = {
            rmsDb,
            peak: maxPeak,
            clippedRatio,
            verdict: 'microwave',
            headline: 'Przester! Trochę za blisko jak do mikrofalówki',
            tip: 'Odsuń się o 10–15 cm albo zmniejsz czułość (gain) mikrofonu, żeby głośniejsze kwestie nie trzeszczały.',
          };
        } else if (rmsDb >= -28 && rmsDb <= -12) {
          nextResult = {
            rmsDb,
            peak: maxPeak,
            clippedRatio,
            verdict: 'great',
            headline: 'Zero mikrofalówki! Poziom brzmi bardzo dobrze',
            tip: 'Głośność jest w idealnym zakresie do nagrań dubbingowych — śmiało wbijaj na Discorda lub wyślij próbkę.',
          };
        } else {
          nextResult = {
            rmsDb,
            peak: maxPeak,
            clippedRatio,
            verdict: 'ok',
            headline: 'Całkiem spoko — nie brzmi jak mikrofalówka',
            tip: 'Odsłuchaj nagranie poniżej. Jeśli słychać echo albo szum tła, nagrywaj trochę bliżej mikrofonu w cichszym pokoju.',
          };
        }

        setResult(nextResult);
        setLiveLevel(0);
        setProgress(100);
        setPhase('done');
      };

      stopEarlyRef.current = finish;
      let rafId = 0;

      const tick = () => {
        if (stopped) return;
        analyser.getFloatTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const s = data[i];
          const abs = Math.abs(s);
          sumSq += s * s;
          if (abs > maxPeak) maxPeak = abs;
          if (abs >= 0.98) clippedSamples++;
        }
        totalSamples += data.length;
        const rms = Math.sqrt(sumSq / data.length);
        if (rms > 0.002) rmsSamples.push(rms);
        setLiveLevel(Math.min(100, Math.round(rms * 420)));

        const elapsed = performance.now() - startedAt;
        setProgress(Math.min(100, Math.round((elapsed / TEST_DURATION_MS) * 100)));
        if (elapsed >= TEST_DURATION_MS) {
          finish();
          return;
        }
        rafId = requestAnimationFrame(tick);
      };

      cleanupRef.current = () => {
        if (!stopped) {
          stopped = true;
          cancelAnimationFrame(rafId);
          if (recorder && recorder.state !== 'inactive') recorder.stop();
          stream.getTracks().forEach((t) => t.stop());
          void ctx.close();
        }
      };

      setPhase('recording');
      setProgress(0);
      rafId = requestAnimationFrame(tick);
    } catch {
      setPhase('error');
      setErrorMsg('Brak dostępu do mikrofonu — zezwól przeglądarce na użycie mikrofonu i spróbuj ponownie.');
    }
  };

  const verdictStyle =
    result?.verdict === 'great'
      ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200'
      : result?.verdict === 'ok'
      ? 'border-amber-400/35 bg-amber-500/10 text-amber-100'
      : 'border-[var(--accent)]/45 bg-[var(--accent)]/15 text-[var(--accent-ink)]';

  return (
    <div className="mt-6 rounded-2xl border border-overlay/[0.085] bg-[var(--bg-panel)]/90 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/15 text-[var(--accent-ink)]">
            <Mic className="h-4 w-4" />
          </div>
          <div>
            <p className="font-display text-sm font-bold text-[var(--text-primary)]">
              5-sekundowy „Test mikrofalówki”
            </p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Sprawdź mikrofon lokalnie w przeglądarce — nic nigdzie nie wysyłamy.
            </p>
          </div>
        </div>

        {phase === 'recording' ? (
          <button
            type="button"
            onClick={() => stopEarlyRef.current()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-bold text-white transition hover:brightness-110"
          >
            <Square className="h-3.5 w-3.5 fill-current" /> Zatrzymaj
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void startTest()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--text-primary)] px-3.5 py-2 text-xs font-bold text-[var(--bg-canvas)] transition hover:brightness-95"
          >
            {phase === 'done' ? <RotateCcw className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            {phase === 'done' ? 'Powtórz test' : 'Sprawdź mikrofon'}
          </button>
        )}
      </div>

      {phase === 'recording' && (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between text-[12px] font-medium text-[var(--accent-ink)]">
            <span>Powiedz normalnym głosem krótkie zdanie…</span>
            <span className="font-mono-tabular">{Math.ceil(((100 - progress) / 100) * 5)} s</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-overlay/[0.08]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[var(--accent)] via-[var(--accent-hover)] to-emerald-400 transition-all duration-75"
              style={{ width: `${liveLevel}%` }}
            />
          </div>
        </div>
      )}

      {phase === 'error' && errorMsg && (
        <p className="mt-3 rounded-xl border border-rose-500/35 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
          {errorMsg}
        </p>
      )}

      {phase === 'done' && result && (
        <div className={`mt-4 rounded-xl border p-3.5 text-xs ${verdictStyle}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold">{result.headline}</p>
            <span className="font-mono-tabular text-[12px] opacity-85">
              RMS {result.rmsDb} dB · szczyt {Math.round(result.peak * 100)}%
            </span>
          </div>
          <p className="mt-1 opacity-90">{result.tip}</p>
          {audioUrl && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void audioRef.current?.play()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-black/35 px-2.5 py-1 text-[12px] font-semibold text-white hover:bg-black/55"
              >
                <Play className="h-3 w-3 fill-current" /> Odsłuchaj próbkę
              </button>
              <audio ref={audioRef} src={audioUrl} controls className="h-7 max-w-full flex-1 opacity-85" />
              <Volume2 className="hidden h-3.5 w-3.5 opacity-60 sm:block" />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
