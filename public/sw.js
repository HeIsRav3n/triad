// TRIAD service worker: installable shell, fast repeat loads, never
// stale code. Versioned asset URLs are immutable, so they are served
// cache first and refreshed in the background. HTML and unversioned
// code are network first. API responses are never cached here.
const CACHE = 'triad-shell-v11';
const VERSION = '20261216m';
const SHELL = [
  '/',
  '/index.html',
  `/styles.css?v=${VERSION}`,
  `/motion.css?v=${VERSION}`,
  `/app.js?v=${VERSION}`,
  `/store.js?v=${VERSION}`,
  `/product.js?v=${VERSION}`,
  `/motion.js?v=${VERSION}`,
  `/theme-boot.js?v=${VERSION}`,
  `/manifest.webmanifest?v=${VERSION}`,
  '/brand/favicon.svg',
  '/brand/logo-icon.svg',
  '/brand/icon-192.png',
  '/brand/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  const versioned = url.searchParams.has('v');
  const isNavigate = event.request.mode === 'navigate';
  if (versioned && !isNavigate) {
    // Immutable versioned asset: cache first, refresh behind it.
    event.respondWith(
      caches.match(event.request).then((hit) => {
        const refresh = fetch(event.request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        }).catch(() => hit);
        return hit || refresh;
      }),
    );
    return;
  }
  const isCode = isNavigate || /\.(?:html|js|css|webmanifest)$/.test(url.pathname);
  if (isCode) {
    // Network first: fresh code wins, cache only when offline.
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request, { ignoreSearch: true })
          .then((hit) => hit || caches.match('/index.html'))),
    );
    return;
  }
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((hit) => {
      const refresh = fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }).catch(() => hit);
      return hit || refresh;
    }),
  );
});
