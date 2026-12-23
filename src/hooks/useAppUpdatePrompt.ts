import { useCallback, useEffect, useRef, useState } from 'react';

const UPDATE_CHECK_MS = 10 * 60 * 1000;

export function useAppUpdatePrompt() {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const reloadRequestedRef = useRef(false);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    const sw = navigator.serviceWorker;
    const cleanup = new AbortController();
    const { signal } = cleanup;
    let interval: number | undefined;

    // Reload only when this tab asked for it. The first install also changes the controller,
    // and a tab that is recording must not be reloaded by a click in another tab.
    sw.addEventListener(
      'controllerchange',
      () => {
        if (reloadRequestedRef.current) window.location.reload();
      },
      { signal }
    );

    const announce = (worker: ServiceWorker) => {
      waitingWorkerRef.current = worker;
      setUpdateReady(true);
      setDismissed(false);
    };

    // `ready` waits for the registration done in main.tsx; `getRegistration()` could run before it.
    void sw.ready.then((reg) => {
      if (signal.aborted) return;
      if (reg.waiting && sw.controller) announce(reg.waiting);
      reg.addEventListener(
        'updatefound',
        () => {
          const installing = reg.installing;
          installing?.addEventListener(
            'statechange',
            () => {
              if (installing.state === 'installed' && sw.controller) announce(installing);
            },
            { signal }
          );
        },
        { signal }
      );
      interval = window.setInterval(() => void reg.update().catch(() => {}), UPDATE_CHECK_MS);
    });

    return () => {
      cleanup.abort();
      window.clearInterval(interval);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    const waiting = waitingWorkerRef.current;
    if (waiting && waiting.state === 'installed') {
      reloadRequestedRef.current = true;
      waiting.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  }, []);

  const dismiss = useCallback(() => setDismissed(true), []);

  return { updateAvailable: updateReady && !dismissed, applyUpdate, dismiss };
}
