import React, { Suspense, useCallback, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  getStudioHref,
  resolveStudioView,
  shouldNormalizeStudioTrailingSlash,
  type TopLevelView,
} from './lib/studioRoute';
import './index.css';

// Normalize `/studio/` -> `/studio` before mounting so relative `./` assets resolve to `/`.
if (shouldNormalizeStudioTrailingSlash(window.location.pathname)) {
  window.history.replaceState(
    null,
    '',
    `/studio${window.location.search}${window.location.hash}`
  );
}

const LazyLandingPage = React.lazy(() => import('./components/LandingPage'));
const LazyStudioApp = React.lazy(() => import('./App'));

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    navigator.serviceWorker.register(swUrl).catch(() => {
      /* Service worker registration is optional */
    });
  });
}

function getCurrentView(): TopLevelView {
  return resolveStudioView(
    window.location.pathname,
    window.location.search,
    window.location.hash,
    window.location.hostname
  );
}

const RouteFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex min-h-screen items-center justify-center bg-[#070405] text-sm text-[#d8c0c3]">
    {label}
  </div>
);

const RootRouter: React.FC = () => {
  const [view, setView] = useState<TopLevelView>(() => getCurrentView());
  const studioHref = getStudioHref(window.location.hostname);

  useEffect(() => {
    const onPopState = () => setView(getCurrentView());
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onPopState);
    };
  }, []);

  const handleNavigateStudio = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      window.history.pushState(null, '', studioHref);
      setView('studio');
      window.scrollTo({ top: 0 });
    },
    [studioHref]
  );

  if (view === 'studio') {
    return (
      <Suspense fallback={<RouteFallback label="Ładowanie Haraka Studio…" />}>
        <LazyStudioApp />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<RouteFallback label="Ładowanie strony…" />}>
      <LazyLandingPage studioHref={studioHref} onNavigateStudio={handleNavigateStudio} />
    </Suspense>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <RootRouter />
    </ErrorBoundary>
  </React.StrictMode>
);
