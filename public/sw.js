// B11 · Offline-first Service Worker for Vulgo (zero dependencies).
// Caches the app shell and hashed Vite assets on first visit so M1 plays offline on phones.
const CACHE = 'vulgo-m1-v2';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

/**
 * C8 · The hashed bundle the shell points at, and the woff2 fonts its CSS points at. On a first visit the page loads
 * them before this worker exists, so they never pass through `fetch` below: precache them, or one visit isn't
 * enough to play offline.
 */
async function bundleUrls() {
  const html = await (await fetch('./index.html', { cache: 'no-cache' })).text();
  const urls = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\.?\/?assets\/[^"]+)"/g)) urls.add(new URL(m[1], self.registration.scope).href);
  for (const u of [...urls]) {
    if (!u.endsWith('.css')) continue;
    const css = await (await fetch(u)).text();
    for (const m of css.matchAll(/url\(([^)]+)\)/g)) {
      const raw = m[1].replace(/["']/g, '');
      if (raw.endsWith('.woff2')) urls.add(new URL(raw, u).href);
    }
  }
  return [...urls];
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then(async (c) => {
        await c.addAll(SHELL);
        try {
          await c.addAll(await bundleUrls());
        } catch {
          /* the runtime cache below still fills on the next visit */
        }
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first with cached shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  // Static assets (JS, CSS, bundled fonts, SVG): cache-first, populate on miss. `ignoreVary`: Vite's tags are
  // `crossorigin`, so the page asks with an Origin header the precache didn't send; the files are content-hashed.
  event.respondWith(
    caches.match(req, { ignoreVary: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    }),
  );
});
