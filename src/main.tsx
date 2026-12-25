import React, { Suspense, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  resolveLegalKind,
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
const LazyLegalPage = React.lazy(() => import('./components/LegalPage'));

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    void navigator.serviceWorker
      .register(swUrl, { updateViaCache: 'none' })
      .then((reg) => {
        // Old workers wait until SKIP_WAITING. Activate now so a hard refresh
        // is not stuck on the previous shell.
        if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        void reg.update().catch(() => {});
      })
      .catch(() => {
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
  <div className="flex min-h-screen items-center justify-center bg-[var(--bg-root)] text-sm text-[var(--text-secondary)]">
    {label}
  </div>
);

const RootRouter: React.FC = () => {
  const [view, setView] = useState<TopLevelView>(() => getCurrentView());

  useEffect(() => {
    const onPopState = () => setView(getCurrentView());
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onPopState);
    };
  }, []);

  if (view === 'studio') {
    return (
      <Suspense fallback={<RouteFallback label="Ładowanie Haraka Studio…" />}>
        <LazyStudioApp />
      </Suspense>
    );
  }

  if (view === 'legal') {
    const kind = resolveLegalKind(window.location.pathname) ?? 'terms';
    return (
      <Suspense fallback={<RouteFallback label="Ładowanie…" />}>
        <LazyLegalPage kind={kind} />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<RouteFallback label="Ładowanie strony…" />}>
      <LazyLandingPage />
    </Suspense>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <RootRouter />
      <AppUpdateBanner />
    </ErrorBoundary>
  </React.StrictMode>
);
