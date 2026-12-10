const CACHE_NAME = 'courssins-shell-v1';
const SHELL = [
  '/',
  '/index.html',
  '/assets/css/style.css',
  '/assets/css/responsive.css',
  '/assets/js/app.js',
  '/assets/images/pwa-icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys
      .filter((key) => key.startsWith('courssins-shell-') && key !== CACHE_NAME)
      .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  const isDocument = request.mode === 'navigate';
  const isStatic = /\.(?:css|html|js|svg|webmanifest)$/.test(url.pathname) || url.pathname === '/';
  if (!isDocument && !isStatic) return;

  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (isDocument) return (await caches.match('/index.html')) || Response.error();
      return Response.error();
    }),
  );
});
