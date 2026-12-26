/* ============================================================
 * PrankSite / PrankChat v4.2 — Android PWA Service Worker
 * Caches app shell for fast install & offline pranks.
 * NEVER caches Supabase API/Realtime traffic so chats stay live.
 * ============================================================ */
const CACHE_NAME = 'pranksite-v4-2-shell';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './favicon.svg',
  './css/app.css',
  './js/crypto.js',
  './js/reels.js',
  './js/storage.js',
  './js/pranks.js',
  './js/whatsapp-extras.js',
  './js/chat.js',
  './js/admin.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Always go straight to network for Supabase, CDNs, embeds & non-GET requests
  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.includes('/rest/') ||
    url.pathname.includes('/storage/')
  ) {
    return;
  }
  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./index.html');
    })
  );
});
