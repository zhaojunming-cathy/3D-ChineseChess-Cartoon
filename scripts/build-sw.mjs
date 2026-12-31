import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const distDir = new URL('../dist', import.meta.url).pathname;

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.') || entry === 'sw.js') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walk(full));
    } else if (st.isFile()) {
      out.push(full);
    }
  }
  return out;
}

const files = walk(distDir).sort();
const hasher = createHash('sha256');
const precacheUrls = ['./'];

for (const f of files) {
  const rel = relative(distDir, f).replace(/\\/g, '/');
  precacheUrls.push(`./${rel}`);
  hasher.update(rel);
  hasher.update(readFileSync(f));
}

const versionHash = hasher.digest('hex').slice(0, 10);
const cacheName = `chuhan-xiangqi-pwa-${versionHash}`;

const swSource = `/* Auto-generated Full-Offline Precache Service Worker (${cacheName}) */
const CACHE_NAME = ${JSON.stringify(cacheName)};
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('chuhan-xiangqi-pwa-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Only handle same-origin static/game requests; never intercept Supabase RPCs!
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() =>
          caches
            .match('./index.html', { ignoreSearch: true, ignoreVary: true })
            .then((r) => r || caches.match('./', { ignoreSearch: true, ignoreVary: true }))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
`;

writeFileSync(join(distDir, 'sw.js'), swSource, 'utf-8');
console.log(`[PWA] Generated dist/sw.js (${cacheName}) precaching ${precacheUrls.length} assets.`);
