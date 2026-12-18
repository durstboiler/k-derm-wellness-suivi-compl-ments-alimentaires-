const CACHE_NAME = 'k-derm-wellness-v20';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './logger.js',
  './db.js',
  './analytics.js',
  './wizard.js',
  './ui.js',
  './app.js',
  './manifest.json',
  './icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS_TO_CACHE.map((url) => cache.add(url).catch(() => null))
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const isNavigate = event.request.mode === 'navigate';
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          if (isNavigate) return caches.match('./index.html');
          return Response.error();
        })
      )
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const slotId = event.notification.data?.slotId || 'all';
  const slotLabel = event.notification.data?.slotLabel || 'Rappel de prise';
  const targetUrl = `./index.html?reminderSlot=${encodeURIComponent(slotId)}&reminderLabel=${encodeURIComponent(slotLabel)}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({ type: 'OPEN_SCHEDULED_REMINDER', slotId, slotLabel });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});