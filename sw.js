/* Grammar Studio — service worker.
   Делает сайт полностью офлайн-доступным после первого открытия.
   Если меняете список файлов ниже или логику кэширования — увеличьте VERSION. */

const VERSION = 'v1';
const CACHE_PREFIX = 'grammar-studio-';
const CACHE_NAME = CACHE_PREFIX + VERSION;

const APP_SHELL = [
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

const scopeUrl = new URL(self.registration.scope);
const INDEX_URL = new URL('./index.html', scopeUrl).href;

const OFFLINE_HTML = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Grammar Studio — нет соединения</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6f7;color:#192b33;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px;text-align:center}main{max-width:460px;background:#fff;border:1px solid #d5e1e2;border-radius:16px;padding:28px}h1{font-size:1.35rem;margin:0 0 10px}p{margin:0;color:#627780}</style></head>
<body><main><h1>Нет подключения к интернету</h1><p>Откройте сайт Grammar Studio один раз при подключении к сети — после этого приложение сохранится на устройстве и будет работать офлайн.</p></main></body></html>`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // cache: 'reload' — берём свежие версии файлов в обход HTTP-кэша браузера.
    await cache.addAll(
      APP_SHELL.map((path) => new Request(new URL(path, scopeUrl).href, { cache: 'reload' }))
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== scopeUrl.origin || !url.pathname.startsWith(scopeUrl.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
    return;
  }

  event.respondWith(handleAsset(request));
});

// Страницы: сразу отдаём сохранённую оболочку и в фоне обновляем её из сети.
// Так приложение открывается мгновенно и без сети, а онлайн подтягивает свежую версию.
async function handleNavigation(event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(INDEX_URL);

  const update = fetch(INDEX_URL, { cache: 'no-cache' })
    .then(async (response) => {
      if (response && response.ok) await cache.put(INDEX_URL, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(update);
    return cached;
  }

  const fresh = await update;
  if (fresh && fresh.ok) return fresh;

  return new Response(OFFLINE_HTML, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

// Остальные файлы сайта: из кэша, а при промахе — из сети с сохранением в кэш.
async function handleAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}
