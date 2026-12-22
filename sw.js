/* Shruti service worker: keeps the app shell and scripture data available offline. */
const VERSION = 'shruti-2c44a35a0386';
const OFFLINE_CACHE = 'shruti-offline';
const LIBRARY_CACHE = 'shruti-library';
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
    ).then(() => precacheLibrary()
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

// Always-offline library texts (Valmiki Ramayana, Mahabharata) are stored as one
// bundle each in the persistent LIBRARY_CACHE. Only missing bundles are fetched.
async function precacheLibrary() {
  const versionCache = await caches.open(VERSION);
  const catRes = await versionCache.match('./data/catalog.json');
  if (!catRes) return;
  const catalog = await catRes.json();
  const urls = ((catalog && catalog.texts) || [])
    .filter((t) => t && t.bundle)
    .map((t) => new URL('./' + t.bundle, self.registration.scope).href);
  if (!urls.length) return;
  const libCache = await caches.open(LIBRARY_CACHE);
  const wanted = new Set(urls);
  const old = await libCache.keys();
  await Promise.all(old.map((req) => (wanted.has(req.url) ? null : libCache.delete(req))));
  const missing = [];
  for (const url of urls) {
    if (!(await libCache.match(url))) missing.push(url);
  }
  let next = 0;
  async function worker() {
    while (next < missing.length) {
      const url = missing[next++];
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(new Request(url, { cache: 'reload' }));
          if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
          await libCache.put(url, res);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
        }
      }
      if (lastErr) throw lastErr;
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== OFFLINE_CACHE && k !== LIBRARY_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isSectionFile(url) {
  return url.pathname.indexOf('/data/texts/') !== -1;
}

function isLibraryFile(url) {
  return url.pathname.indexOf('/data/library/') !== -1;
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
      const library = isLibraryFile(url);
      let cached;
      if (library) {
        cached = await (await caches.open(LIBRARY_CACHE)).match(req);
      } else {
        cached = await cache.match(req, { ignoreSearch: true });
      }
      if (!cached && section) {
        const saved = await caches.open(OFFLINE_CACHE);
        cached = await saved.match(req, { ignoreSearch: true });
      }
      if (cached) return cached;
      try {
        // Unsaved section files skip the browser HTTP cache, so only saved copies work offline.
        const res = await fetch(section ? new Request(req, { cache: 'no-store' }) : req);
        if (res && res.ok) {
          if (library) {
            const libCache = await caches.open(LIBRARY_CACHE);
            libCache.put(req, res.clone());
          } else if (!section) {
            // Section files are stored only by the reader's Save offline button, in OFFLINE_CACHE.
            cache.put(req, res.clone());
          }
        }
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
