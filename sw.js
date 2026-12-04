/* Tap Empire Service Worker — Instant Warm Asset & App Shell Caching */
const CACHE_NAME = 'tap-empire-v1';
const MEDIA_EXT_RE = /\.(?:png|jpe?g|webp|webm|gif|ico|svg)$/i;
const SHELL_EXT_RE = /\.(?:html|css|js)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('tap-empire-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  if (url.origin !== self.location.origin) return;
  const path = url.pathname || '';
  if (path.endsWith('/sw.js')) return;

  // 1. Media assets: Cache-First for instantaneous repeat rendering
  if (MEDIA_EXT_RE.test(path)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((resp) => {
            if (resp && resp.ok && resp.type === 'basic') {
              try { cache.put(req, resp.clone()); } catch (e) {}
            }
            return resp;
          });
        })
      )
    );
    return;
  }

  // 2. Local HTML/CSS/JS shell: Stale-While-Revalidate for fast tab switches
  if (SHELL_EXT_RE.test(path) || req.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req, { ignoreSearch: false }).then((cached) => {
          const netPromise = fetch(req)
            .then((resp) => {
              if (resp && resp.ok && resp.type === 'basic') {
                try { cache.put(req, resp.clone()); } catch (e) {}
              }
              return resp;
            })
            .catch(() => cached || Response.error());
          return cached || netPromise;
        })
      )
    );
  }
});
