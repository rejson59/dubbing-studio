import { useCallback, useEffect, useRef, useState } from 'react';
import { getAudioContext } from '../lib/audioEngine';

const STEP_MS = 580;
export const COUNT_IN_SEC = (3 * STEP_MS) / 1000;

const ADR_COUNTIN_KEY = 'haraka_adr_countin_v1';

export function useAdrCountIn() {
  const [adrCountInEnabled, setAdrCountInEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ADR_COUNTIN_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [adrCountdown, setAdrCountdown] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(ADR_COUNTIN_KEY, adrCountInEnabled ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [adrCountInEnabled]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, []);

  const playAdrBeep = useCallback((freq = 880, durSec = 0.085, gainVal = 0.14) => {
    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') void ctx.resume();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(gainVal, ctx.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durSec);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durSec + 0.02);
    } catch {
      /* ignore */
    }
  }, []);

  const isCountingDown = useCallback(() => timerRef.current !== null, []);

  const cancelCountIn = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setAdrCountdown(null);
  }, []);

  const startCountIn = useCallback(
    (onDone: () => void) => {
      cancelCountIn();
      let step = 3;
      setAdrCountdown(step);
      playAdrBeep(660, 0.08, 0.12);
      timerRef.current = window.setInterval(() => {
        step -= 1;
        if (step > 0) {
          setAdrCountdown(step);
          playAdrBeep(step === 1 ? 880 : 660, 0.085, 0.13);
        } else {
          if (timerRef.current !== null) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
          }
          setAdrCountdown(null);
          // Silence on "zero": a beep here would be recorded together with the first word.
          onDone();
        }
      }, STEP_MS);
    },
    [cancelCountIn, playAdrBeep]
  );

  return {
    adrCountInEnabled,
    setAdrCountInEnabled,
    adrCountdown,
    isCountingDown,
    cancelCountIn,
    startCountIn,
  };
}
