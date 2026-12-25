// Haraka Studio — Offline-safe PWA Service Worker
// Caches the app shell for instant startup while never intercepting API/AI/Supabase traffic.
// `__BUILD_ID__` is replaced during `npm run build`, so each deploy gets its own cache
// and the previous one is removed on activation.
const CACHE_PREFIX = 'haraka-studio-shell-';
const CACHE_NAME = `${CACHE_PREFIX}__BUILD_ID__`;

const APP_SHELL = ['./', './index.html', './manifest.webmanifest', './haraka-logo.jpg', './favicon.svg'];

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Only cache same-origin app assets; never intercept Supabase, HuggingFace or CDN models.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/version.json')) return;

  // Network-only for the page itself so a refresh is a new deploy, not the cached shell.
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname === '/' || url.pathname === '/studio') {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Stale-while-revalidate for static assets (JS/CSS/images/manifest).
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
