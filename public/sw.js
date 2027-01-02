/**
 * Curio Terminal v3 Service Worker — caches static app shell assets only.
 * NEVER caches authenticated API calls, OAuth endpoints, LLM requests, or Firestore traffic.
 */
const CACHE_NAME = 'curio-terminal-shell-v4';
const SHELL_ASSETS = ['./', './index.html', './icon.svg', './manifest.webmanifest'];

const NEVER_CACHE_PATTERNS = [
  'googleapis.com',
  'firebaseio.com',
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'api.openai.com',
  'api.anthropic.com',
  'openrouter.ai',
  'hivemq',
  'emqx',
  'desmos.com',
  '/oauth',
];

function shouldBypass(url) {
  const href = String(url || '').toLowerCase();
  return NEVER_CACHE_PATTERNS.some((p) => href.includes(p));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (!req.url.startsWith(self.location.origin)) return;
  if (shouldBypass(req.url)) return;

  // Network-first for HTML navigation/documents so deployed CSS/JS updates arrive immediately
  if (req.mode === 'navigate' || req.destination === 'document') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html'))),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    }),
  );
});
