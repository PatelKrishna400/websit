/* Tap Empire Service Worker — Instant Media Cache & Network-First App Shell */
const CACHE_NAME = 'tap-empire-v16';
const MEDIA_EXT_RE = /\.(?:png|jpe?g|webp|webm|gif|ico|svg)$/i;
const SHELL_ASSET_RE = /\.(?:css|js)$/i;

const CORE_PRECACHE_URLS = [
  './frontend/local-state.js',
  './frontend/glass-theme.css',
  './frontend/tap-video-fx.js',
  './frontend/task-engine.js',
  './frontend/daily-streak.js',
  './frontend/ad-service.js',
  './frontend/page/home/index.html',
  './frontend/page/home/style.css',
  './frontend/page/home/script.js',
  './frontend/page/shop/index.html',
  './frontend/page/shop/style.css',
  './frontend/page/shop/script.js',
  './frontend/page/wallet/index.html',
  './frontend/page/wallet/style.css',
  './frontend/page/wallet/script.js',
  './frontend/page/wallet/assets/amazon_1000.jpg',
  './frontend/page/wallet/assets/amazon_5000.jpg',
  './frontend/page/wallet/assets/amazon_10000.jpg',
  './frontend/assets/stickers/sticker-coin.png',
  './frontend/assets/stickers/sticker-star.png',
  './frontend/assets/stickers/sticker-ticket.png',
  './frontend/assets/stickers/sticker-diamond.png',
  './frontend/assets/stickers/sticker-flame.png',
  './frontend/assets/stickers/sticker-gift.png',
  './frontend/page/profile/index.html',
  './frontend/page/profile/style.css',
  './frontend/page/profile/script.js',
  './frontend/page/help/index.html',
  './frontend/page/help/style.css',
  './frontend/page/help/script.js',
  './frontend/page/leaderboard/index.html',
  './frontend/page/leaderboard/assets/hero-berserker-sticker.png',
  './frontend/page/leaderboard/assets/gift-coin-closed.png',
  './frontend/page/leaderboard/assets/gift-coin-open.png',
  './frontend/page/leaderboard/assets/gift-ticket-closed.png',
  './frontend/page/leaderboard/assets/gift-ticket-open.png',
  './frontend/page/leaderboard/assets/gift-diamond-closed.png',
  './frontend/page/leaderboard/assets/gift-diamond-open.png',
  './frontend/page/leaderboard/assets/gift-star-closed.png',
  './frontend/page/leaderboard/assets/gift-star-open.png',
  './frontend/page/vip-tasks/index.html',
  './frontend/page/vip-tasks/script.js',
  './frontend/assets/stickers/vip-pass-badge.jpg',
  './frontend/assets/stickers/vip-pass-banner.jpg',
  './frontend/assets/streak/streak-tab-banner.jpg',
  './frontend/assets/menu/menu-shop.png',
  './frontend/assets/menu/menu-vip.png',
  './frontend/assets/menu/menu-home.png',
  './frontend/assets/menu/menu-wallet.png',
  './frontend/assets/menu/menu-profile.png',
  './frontend/page/tasks/index.html',
  './frontend/page/tasks/script.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(CORE_PRECACHE_URLS.map((u) => cache.add(u))))
      .finally(() => self.skipWaiting())
  );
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

  // 2. HTML navigation: Network-First (with cache fallback offline) so latest updates show immediately
  if (req.mode === 'navigate' || /\.html$/i.test(path)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(req)
          .then((resp) => {
            if (resp && resp.ok && resp.type === 'basic') {
              try { cache.put(req, resp.clone()); } catch (e) {}
            }
            return resp;
          })
          .catch(() => cache.match(req, { ignoreSearch: true }).then((c) => c || Response.error()))
      )
    );
    return;
  }

  // 3. Local CSS/JS bundles: Stale-While-Revalidate for fast reloads & tab switches
  if (SHELL_ASSET_RE.test(path)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((cached) => {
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
