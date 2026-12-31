/* global self, caches, fetch, URL, Response */
const SHELL_CACHE_NAME = "pricebtc-pwa-v3";
const ASSETS_CACHE_NAME = "pricebtc-assets-v1";
const MAX_HTML_CACHE_ENTRIES = 24;
const PRECACHE_URLS = [
  "/site.webmanifest",
  "/favicon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
];
const BYPASS_PREFIXES = ["/api/", "/admin", "/sponsors", "/embed", "/overlay"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE_NAME && k !== ASSETS_CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function putBoundedHtml(cache, keyUrl, response) {
  await cache.put(keyUrl, response);
  const keys = await cache.keys();
  const htmlKeys = keys.filter((req) => {
    const pathname = new URL(req.url).pathname;
    return !PRECACHE_URLS.includes(pathname);
  });
  if (htmlKeys.length > MAX_HTML_CACHE_ENTRIES) {
    const overflow = htmlKeys.slice(0, htmlKeys.length - MAX_HTML_CACHE_ENTRIES);
    await Promise.all(overflow.map((req) => cache.delete(req)));
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept live APIs, SSE streams, health checks, Markdown snapshots,
  // embeds/overlays, or authenticated/no-store sponsor & admin routes.
  if (
    BYPASS_PREFIXES.some((prefix) => url.pathname === prefix || url.pathname.startsWith(prefix)) ||
    url.pathname === "/healthz" ||
    url.pathname.endsWith(".md") ||
    request.headers.get("accept")?.includes("text/event-stream")
  ) {
    return;
  }

  // Immutable content-hashed Vite bundles: cache-first in dedicated assets cache so
  // shell cache bumps never break lazy chunk imports for already-open tabs.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.open(ASSETS_CACHE_NAME).then((cache) =>
        cache.match(request).then(
          (cached) =>
            cached ??
            fetch(request).then((response) => {
              if (response.ok) {
                void cache.put(request, response.clone());
              }
              return response;
            }),
        ),
      ),
    );
    return;
  }

  // Unhashed icons & manifest: stale-while-revalidate so updates propagate smoothly.
  if (
    url.pathname.startsWith("/icon-") ||
    url.pathname === "/favicon.svg" ||
    url.pathname === "/apple-touch-icon.png" ||
    url.pathname === "/site.webmanifest"
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          const network = fetch(request)
            .then((response) => {
              if (response.ok) {
                void cache.put(request, response.clone());
              }
              return response;
            })
            .catch(() => cached);
          return cached ?? network;
        }),
      ),
    );
    return;
  }

  // HTML navigations: network-first with pathname-normalized cache keys and offline fallback.
  if (request.mode === "navigate") {
    const cacheKey = new URL(url.pathname, self.location.origin).href;
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = response.headers.get("content-type") ?? "";
          const cacheControl = response.headers.get("cache-control") ?? "";
          if (response.ok && contentType.includes("text/html") && !cacheControl.includes("no-store")) {
            const copy = response.clone();
            void caches.open(SHELL_CACHE_NAME).then((cache) => putBoundedHtml(cache, cacheKey, copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE_NAME);
          const cached =
            (await cache.match(cacheKey)) ??
            (await cache.match(request, { ignoreSearch: true })) ??
            (await cache.match("/", { ignoreSearch: true })) ??
            (await cache.match("/price", { ignoreSearch: true }));
          if (cached) return cached;
          return new Response(
            `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PRICEB.TC — Offline</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#08090D;color:#F4F6FB;font-family:system-ui,sans-serif;text-align:center;padding:24px}h1{color:#F7931A;margin:0 0 8px}p{color:#8B93A7;max-width:36ch;margin:0 auto 16px}a{display:inline-block;background:#F7931A;color:#08090D;border-radius:8px;padding:10px 18px;font-weight:700;text-decoration:none}</style></head><body><main><h1>₿ PRICEB.TC</h1><p>You appear to be offline. Reconnect to resume live Bitcoin market and terminal feeds.</p><a href="">Retry</a></main></body></html>`,
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
          );
        }),
    );
  }
});
