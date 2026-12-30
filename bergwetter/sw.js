const CACHE = 'bergwetter:shell-v1';
const SHELL = [
  './', 'style.css', 'app.js', 'logic.js', 'api.js', 'store.js', 'charts.js', 'icons.js', 'i18n.js', 'lang.js',
  'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'lib/bootstrap.min.css', 'lib/chart.umd.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then(async (cache) => {
      await cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })));
      // Not part of the shell: they are large and optional, so a failure must not break the installation.
      await Promise.all(['webcams.json', 'volcanoes.json'].map((url) => cache
        .add(new Request(url, { cache: 'no-cache', signal: AbortSignal.timeout?.(10000) })).catch(() => {})));
    })
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bergwetter:') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first, so that a new deployment arrives without bumping a version; the cache covers bad signal.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = request.mode === 'navigate' ? './' : request;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(request.url, { cache: 'no-cache', signal: controller.signal });
      if (!response.ok) return (await cache.match(key, { ignoreSearch: true })) ?? response;
      event.waitUntil(cache.put(key, response.clone()));
      return response;
    } catch {
      return (await cache.match(key, { ignoreSearch: true })) ?? Response.error();
    } finally {
      clearTimeout(timer);
    }
  })());
});
