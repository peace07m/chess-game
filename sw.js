/*
 * Gambit Chess Club — service worker
 * ----------------------------------
 * Makes the game an installable, offline-ready app:
 *  - precaches the whole app shell (HTML, CSS, JS, pieces, fonts, icons)
 *  - page loads are network-first, so updates show up as soon as you're online
 *  - every other asset is cache-first with a quiet background refresh
 *  - with no connection, everything is served from the cache
 */
'use strict';

const CACHE_NAME = 'gambit-chess-v3';

const APP_SHELL = [
  './',
  './index.html',
  './site.webmanifest',
  './css/styles.css',
  './js/engine.js',
  './js/ai.js',
  './js/ai-worker.js',
  './js/app.js',
  './assets/fonts/fraunces.woff2',
  './assets/fonts/manrope.woff2',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
  './assets/pieces/wK.svg',
  './assets/pieces/wQ.svg',
  './assets/pieces/wR.svg',
  './assets/pieces/wB.svg',
  './assets/pieces/wN.svg',
  './assets/pieces/wP.svg',
  './assets/pieces/bK.svg',
  './assets/pieces/bQ.svg',
  './assets/pieces/bR.svg',
  './assets/pieces/bB.svg',
  './assets/pieces/bN.svg',
  './assets/pieces/bP.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function store(request, response) {
  if (!response || !response.ok || response.type === 'opaque') return;
  const copy = response.clone();
  caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Pages: try the network first so a fresh version arrives while online;
  // fall back to the cached shell when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          store(request, response);
          return response;
        })
        .catch(async () => {
          const cached = (await caches.match(request, { ignoreSearch: true })) ||
            (await caches.match('./index.html')) ||
            (await caches.match('./'));
          return cached || Response.error();
        })
    );
    return;
  }

  // Assets: answer instantly from the cache, refresh in the background.
  event.respondWith(
    caches.match(request).then((cached) => {
      const fromNetwork = fetch(request)
        .then((response) => {
          store(request, response);
          return response;
        })
        .catch(() => null);

      if (cached) {
        try {
          event.waitUntil(fromNetwork);
        } catch (err) {
          /* Refresh continues best-effort; the cached copy is already served. */
        }
        return cached;
      }
      return fromNetwork.then((response) => response || Response.error());
    })
  );
});
