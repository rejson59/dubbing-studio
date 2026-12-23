import { useCallback, useState } from 'react';
import { uid } from '../lib/timecode';
import { addToast, type ToastItem, type ToastTone } from '../lib/toastQueue';

export function useToasts(autoDismissMs = 6000) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const dismissAll = useCallback(() => setToasts([]), []);

  const notify = useCallback(
    (text: string, tone: ToastTone = 'info') => {
      const id = uid('t');
      setToasts((prev) => addToast(prev, id, text, tone));
      if (tone !== 'warn') window.setTimeout(() => dismissToast(id), autoDismissMs);
    },
    [autoDismissMs, dismissToast]
  );

  return { toasts, notify, dismissToast, dismissAll };
}
