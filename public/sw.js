// SPARKTOWN PWA Service Worker (코드: 네트워크 우선 / 폰트: 캐시 우선)
const CACHE_NAME = 'sparktown-pwa-v114';
const FONT_CACHE = 'sparktown-fonts-v1';
const FONT_URL = '/fonts/PretendardVariable.woff2';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(FONT_CACHE)
      .then((cache) => cache.add(FONT_URL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME && key !== FONT_CACHE) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // 폰트 및 불변 에셋은 캐시 우선 (즉시 로드, FOUT 방지)
  if (url.pathname.startsWith('/fonts/')) {
    event.respondWith(
      caches.open(FONT_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((res) => {
            if (res && res.status === 200) {
              cache.put(event.request, res.clone());
            }
            return res;
          });
        })
      )
    );
    return;
  }

  const isCode =
    url.pathname === '/' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css');

  event.respondWith(
    fetch(event.request, isCode ? { cache: 'no-cache' } : undefined)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request))
  );
});
