// Haraka Studio — Offline-safe PWA Service Worker
// Network-first for the app itself so Ctrl+Shift+R (and a normal refresh) load
// the new deploy. Cache is only a fallback when the network is down.
// `__BUILD_ID__` is replaced during `npm run build`.
const CACHE_PREFIX = 'haraka-studio-shell-';
const CACHE_NAME = `${CACHE_PREFIX}__BUILD_ID__`;

const APP_SHELL = ['./manifest.webmanifest', './haraka-logo.jpg', './favicon.svg'];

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
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/version.json')) return;
  if (url.pathname.startsWith('/api/')) return;

  const bypassCache =
    req.cache === 'reload' ||
    req.cache === 'no-store' ||
    req.cache === 'no-cache' ||
    (req.headers.get('cache-control') || '').includes('no-cache') ||
    (req.headers.get('pragma') || '').includes('no-cache');

  const isDocument =
    req.mode === 'navigate' ||
    req.destination === 'document' ||
    url.pathname.endsWith('.html') ||
    url.pathname === '/' ||
    url.pathname === '/studio';

  const isAppCode =
    req.destination === 'script' ||
    req.destination === 'style' ||
    req.destination === 'worker' ||
    url.pathname.startsWith('/assets/');

  // Documents, JS/CSS, and any hard-reload: always try the network first.
  if (isDocument || isAppCode || bypassCache) {
    event.respondWith(
      fetch(req, { cache: bypassCache || isDocument ? 'no-store' : 'default' })
        .then((res) => {
          if (res.ok && !isDocument && !bypassCache) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Stale-while-revalidate for images/fonts/models (offline-friendly, not the UI).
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
