import { useCallback, useEffect, useRef, useState } from 'react';

interface BeforeInstallPromptLike {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

export function usePwaInstall() {
  const promptRef = useRef<BeforeInstallPromptLike | null>(null);
  const [canInstallPwa, setCanInstallPwa] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      promptRef.current = e as unknown as BeforeInstallPromptLike;
      setCanInstallPwa(true);
    };
    const onInstalled = () => {
      promptRef.current = null;
      setCanInstallPwa(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallPwa = useCallback(async () => {
    const evt = promptRef.current;
    if (!evt) return;
    try {
      await evt.prompt();
      promptRef.current = null;
      setCanInstallPwa(false);
    } catch {
      /* ignore */
    }
  }, []);

  return { canInstallPwa, handleInstallPwa };
}
