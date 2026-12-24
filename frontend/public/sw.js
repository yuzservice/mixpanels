self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Network-only for API & subscription endpoints; pass-through for app shell
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/sub/')) {
    return;
  }
  if (event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request));
});
