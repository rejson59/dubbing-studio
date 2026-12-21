import { useCallback, useState } from 'react';
import type { ToastItem } from '../components/ToastBar';
import { uid } from '../lib/timecode';

export function useToasts(autoDismissMs = 4200, maxVisible = 4) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback(
    (text: string, tone: 'ok' | 'warn' | 'info' = 'info') => {
      const id = uid('t');
      setToasts((prev) => [...prev.slice(-(maxVisible - 1)), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((x) => x.id !== id));
      }, autoDismissMs);
    },
    [autoDismissMs, maxVisible]
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  return { toasts, notify, dismissToast };
}
