/* global self, caches, fetch, URL, Response */
const CACHE_NAME = "pricebtc-pwa-v1";
const PRECACHE_URLS = [
  "/site.webmanifest",
  "/favicon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept live APIs, SSE streams, health checks, or live Markdown snapshots.
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname === "/healthz" ||
    url.pathname.endsWith(".md") ||
    request.headers.get("accept")?.includes("text/event-stream")
  ) {
    return;
  }

  // Immutable hashed Vite bundles & icons: cache-first with background fill.
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icon-") ||
    url.pathname === "/favicon.svg" ||
    url.pathname === "/apple-touch-icon.png"
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
    return;
  }

  // HTML navigations: network-first so deployments & live SSR metadata stay fresh, with offline fallback.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = (await caches.match(request)) ?? (await caches.match("/terminal")) ?? (await caches.match("/"));
          if (cached) return cached;
          return new Response(
            `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PRICEB.TC — Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08090D;color:#F4F6FB;font-family:system-ui,sans-serif;text-align:center;padding:24px}h1{color:#F7931A;margin:0 0 8px}p{color:#8B93A7;max-width:36ch;margin:0 auto 16px}button{background:#F7931A;color:#08090D;border:0;border-radius:8px;padding:10px 18px;font-weight:700;cursor:pointer}</style></head><body><main><h1>₿ PRICEB.TC</h1><p>You appear to be offline. Reconnect to resume live Bitcoin market and terminal feeds.</p><button onclick="location.reload()">Retry</button></main></body></html>`,
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
          );
        }),
    );
  }
});
