import { useCallback, useEffect, useState } from 'react';
import { GUIDE_SEEN_KEY } from '../lib/studioGuide';

export type GuideTab = 'tour' | 'changelog' | 'cheatsheet';

/**
 * Manages the in-studio interactive tutorial modal, including one-time auto-open
 * after the room gate is verified and persisted opt-out in localStorage.
 */
export function useStudioGuide(gateState: 'checking' | 'verified' | 'error') {
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideInitialTab, setGuideInitialTab] = useState<GuideTab>('tour');

  useEffect(() => {
    if (gateState !== 'verified') return;
    try {
      if (localStorage.getItem(GUIDE_SEEN_KEY) === '1') return;
      const timer = window.setTimeout(() => {
        setGuideInitialTab('changelog');
        setGuideOpen(true);
      }, 650);
      return () => window.clearTimeout(timer);
    } catch {
      /* ignore storage access errors */
    }
  }, [gateState]);

  const openGuide = useCallback((tab: GuideTab = 'tour') => {
    setGuideInitialTab(tab);
    setGuideOpen(true);
  }, []);

  // Closing it once is enough: the guide stays available in the menu.
  const closeGuide = useCallback(() => {
    try {
      localStorage.setItem(GUIDE_SEEN_KEY, '1');
    } catch {
      /* ignore storage access errors */
    }
    setGuideOpen(false);
  }, []);

  return { guideOpen, guideInitialTab, openGuide, closeGuide };
}
