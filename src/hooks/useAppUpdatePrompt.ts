import { useCallback, useEffect, useRef, useState } from 'react';
import {
  APP_BUILD_ID,
  DISMISSED_BUILD_KEY,
  isRemoteAppNewer,
  parseAppVersion,
  type AppVersionInfo,
} from '../lib/appBuild';

const UPDATE_CHECK_MS = 45 * 1000;

async function fetchRemoteVersion(): Promise<AppVersionInfo | null> {
  try {
    const res = await fetch('/version.json', { cache: 'no-store' });
    if (!res.ok) return null;
    return parseAppVersion(await res.json());
  } catch {
    return null;
  }
}

function dismissedId(): string | null {
  try {
    return sessionStorage.getItem(DISMISSED_BUILD_KEY);
  } catch {
    return null;
  }
}

/** Activate a waiting worker so the next refresh (including Ctrl+Shift+R) uses it. */
function activateWaiting(worker: ServiceWorker | null) {
  if (!worker) return;
  worker.postMessage({ type: 'SKIP_WAITING' });
}

export function useAppUpdatePrompt() {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const reloadRequestedRef = useRef(false);
  const remoteIdRef = useRef<string | null>(null);

  useEffect(() => {
    const cleanup = new AbortController();
    const { signal } = cleanup;
    let swInterval: number | undefined;

    const announce = (remoteId?: string) => {
      if (remoteId && dismissedId() === remoteId) return;
      if (remoteId) remoteIdRef.current = remoteId;
      setUpdateReady(true);
      setDismissed(false);
    };

    const checkFile = async () => {
      const remote = await fetchRemoteVersion();
      if (signal.aborted) return;
      if (isRemoteAppNewer(APP_BUILD_ID, remote) && remote) announce(remote.id);
    };

    void checkFile();
    const interval = window.setInterval(() => void checkFile(), UPDATE_CHECK_MS);

    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkFile();
    };
    window.addEventListener('focus', () => void checkFile(), { signal });
    document.addEventListener('visibilitychange', onVisible, { signal });

    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      const sw = navigator.serviceWorker;
      sw.addEventListener(
        'controllerchange',
        () => {
          if (reloadRequestedRef.current) window.location.reload();
        },
        { signal }
      );

      void sw.ready.then((reg) => {
        if (signal.aborted) return;
        if (reg.waiting && sw.controller) {
          waitingWorkerRef.current = reg.waiting;
          activateWaiting(reg.waiting);
          announce();
        }
        reg.addEventListener(
          'updatefound',
          () => {
            const installing = reg.installing;
            installing?.addEventListener(
              'statechange',
              () => {
                if (installing.state === 'installed' && sw.controller) {
                  waitingWorkerRef.current = installing;
                  activateWaiting(installing);
                  announce();
                }
              },
              { signal }
            );
          },
          { signal }
        );
        void reg.update().catch(() => {});
        swInterval = window.setInterval(() => void reg.update().catch(() => {}), UPDATE_CHECK_MS);
      });
    }

    return () => {
      cleanup.abort();
      window.clearInterval(interval);
      window.clearInterval(swInterval);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    const waiting = waitingWorkerRef.current;
    reloadRequestedRef.current = true;
    if (waiting && waiting.state === 'installed') {
      activateWaiting(waiting);
      window.setTimeout(() => window.location.reload(), 400);
    } else {
      window.location.reload();
    }
  }, []);

  const dismiss = useCallback(() => {
    setDismissed(true);
    const id = remoteIdRef.current;
    if (!id) return;
    try {
      sessionStorage.setItem(DISMISSED_BUILD_KEY, id);
    } catch {
      /* ignore */
    }
  }, []);

  return { updateAvailable: updateReady && !dismissed, applyUpdate, dismiss };
}
