import { useCallback, useEffect, useState } from 'react';
import type React from 'react';

const UI_PREFS_KEY = 'haraka_ui_prefs_v1';

export function useUiLayout() {
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(UI_PREFS_KEY);
      if (!raw) return true;
      const parsed = JSON.parse(raw) as { inspectorOpen?: boolean };
      return parsed.inspectorOpen !== false;
    } catch {
      return true;
    }
  });

  const [timelineHeight, setTimelineHeight] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(UI_PREFS_KEY);
      if (!raw) return 296;
      const parsed = JSON.parse(raw) as { timelineHeight?: number };
      return typeof parsed.timelineHeight === 'number'
        ? Math.max(168, Math.min(520, parsed.timelineHeight))
        : 296;
    } catch {
      return 296;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ inspectorOpen, timelineHeight }));
    } catch {
      /* ignore quota */
    }
  }, [inspectorOpen, timelineHeight]);

  const startTimelineResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startY = e.clientY;
      const startH = timelineHeight;
      const onMove = (ev: PointerEvent) => {
        const next = Math.max(168, Math.min(520, Math.round(startH + (startY - ev.clientY))));
        setTimelineHeight(next);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [timelineHeight]
  );

  return {
    inspectorOpen,
    setInspectorOpen,
    timelineHeight,
    setTimelineHeight,
    startTimelineResize,
  };
}
