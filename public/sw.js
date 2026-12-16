// TRIAD service worker: installable shell, never stale code.
// HTML, scripts and styles are network first, so a fresh deploy is
// what the user sees on the next load. The cache is only an offline
// fallback. API responses are never cached here.
const CACHE = 'triad-shell-v2';
const SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/motion.css',
  '/app.js',
  '/store.js',
  '/product.js',
  '/motion.js',
  '/theme-boot.js',
  '/manifest.webmanifest',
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
  const isCode = event.request.mode === 'navigate'
    || /\.(?:html|js|css|webmanifest)$/.test(url.pathname);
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
