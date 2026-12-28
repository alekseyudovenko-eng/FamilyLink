// Сначала сеть (чтобы обновления приходили сразу), кэш — запасной вариант без интернета.
const CACHE = 'krumpet-v2';
// Всё приложение скачивается сразу при первом открытии
const FILES = ['./', 'css/style.css', 'lib/peerjs.min.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  ...['app', 'buddy', 'call', 'chat', 'check', 'config', 'files', 'games', 'install', 'net', 'sound', 'store', 'util', 'wake'].map((n) => `js/${n}.js`)];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()),
));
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
