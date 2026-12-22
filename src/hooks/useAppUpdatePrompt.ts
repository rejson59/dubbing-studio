import { useCallback, useEffect, useRef, useState } from 'react';

export function useAppUpdatePrompt() {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    let refreshing = false;
    let active = true;

    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (!active || !reg) return;
        if (reg.waiting && navigator.serviceWorker.controller) {
          waitingWorkerRef.current = reg.waiting;
          setUpdateReady(true);
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorkerRef.current = installing;
              setUpdateReady(true);
              setDismissed(false);
            }
          });
        });
        // Check for a fresh deploy every 10 minutes while tab stays open
        const interval = window.setInterval(() => {
          reg.update().catch(() => {});
        }, 10 * 60 * 1000);
        return () => window.clearInterval(interval);
      })
      .catch(() => {});

    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    const waiting = waitingWorkerRef.current;
    if (waiting) {
      waiting.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  }, []);

  const dismiss = useCallback(() => setDismissed(true), []);

  return {
    updateAvailable: updateReady && !dismissed,
    applyUpdate,
    dismiss,
  };
}
