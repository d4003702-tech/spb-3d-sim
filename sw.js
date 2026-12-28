// Offline-First PWA Service Worker for Saint Petersburg 3D Simulator
const APP_CACHE = 'spb-3d-app-v2';
const TILE_CACHE = 'spb-3d-tiles-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(['./', './index.html', './manifest.webmanifest', './icon.svg']))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== APP_CACHE && k !== TILE_CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const isSameOrigin = url.origin === self.location.origin;

  // 1. HTML Navigation: Network-First with instant offline fallback to cached index.html
  if (req.mode === 'navigate' || (isSameOrigin && (url.pathname.endsWith('/') || url.pathname.endsWith('.html')))) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((m) => m || caches.match('./index.html')))
    );
    return;
  }

  // 2. Local App Assets (JS, CSS, PBR textures, lightweight models): Cache-First for instant offline boot!
  // Skip cloning multi-megabyte .glb/.bin/.hdr files in SW so iOS Safari never spikes RAM during fetch!
  if (isSameOrigin) {
    if (/\.(glb|bin|hdr)$/i.test(url.pathname)) return;
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // 3. External Map / Satellite Tiles (OpenFreeMap, ArcGIS, fonts): Cache visited tiles so explored SPb works 100% offline!
  if (
    url.hostname.includes('openfreemap.org') ||
    url.hostname.includes('arcgisonline.com') ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com')
  ) {
    event.respondWith(
      caches.open(TILE_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req)
            .then((res) => {
              if (res && (res.ok || res.type === 'opaque')) {
                cache.put(req, res.clone()).catch(() => {});
              }
              return res;
            })
            .catch(() => cached || new Response('', { status: 504 }));
        })
      )
    );
  }
});
