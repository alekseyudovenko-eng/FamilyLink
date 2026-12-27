// Сначала сеть (чтобы обновления приходили сразу), кэш — запасной вариант без интернета.
const CACHE = 'krumpet-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // no-store — это проверка связи, ей нужна настоящая сеть, а не кэш
  if (e.request.method !== 'GET' || url.origin !== location.origin || e.request.cache === 'no-store') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit ?? Response.error())),
  );
});
