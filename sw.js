/* Shruti service worker: keeps the app shell and scripture data available offline. */
const VERSION = 'shruti-ac30ffc5a62f';
const OFFLINE_CACHE = 'shruti-offline';
const PRECACHE = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './data/library.json',
  './data/encyclopedia.json',
  './data/lexicon.json',
  './data/catalog.json',
  './data/eoh-links.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) =>
      Promise.all(PRECACHE.map((url) => {
        // 'reload' skips the browser HTTP cache, so a new worker never stores old files.
        const req = new Request(url, { cache: 'reload' });
        return fetch(req).then((res) => {
          if (!res || !res.ok) throw new Error('Precache failed: ' + url);
          return cache.put(req, res);
        });
      }))
    ).then(async () => {
      // Builds before v4 activated right away and had no update prompt.
      // Take over once from those users; later versions wait for the Reload button.
      if (await caches.has('shruti-v3')) await self.skipWaiting();
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== OFFLINE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isSectionFile(url) {
  return url.pathname.indexOf('/data/texts/') !== -1;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      const section = isSectionFile(url);
      let cached = await cache.match(req, { ignoreSearch: true });
      if (!cached && section) {
        const saved = await caches.open(OFFLINE_CACHE);
        cached = await saved.match(req, { ignoreSearch: true });
      }
      if (cached) return cached;
      try {
        // Unsaved section files skip the browser HTTP cache, so only saved copies work offline.
        const res = await fetch(section ? new Request(req, { cache: 'no-store' }) : req);
        // Section files are stored only by the reader's Save offline button, in OFFLINE_CACHE.
        if (res && res.ok && !section) cache.put(req, res.clone());
        return res;
      } catch (err) {
        if (req.mode === 'navigate') {
          const shell = await cache.match('./index.html');
          if (shell) return shell;
        }
        throw err;
      }
    })()
  );
});
