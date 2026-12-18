// @ts-nocheck - service worker globals are typed separately from the DOM app.
// Personal Planet offline app-shell service worker.
// Bump VERSION when shipping incompatible shell changes to reset old caches.
const VERSION = "pp-v4";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const ACTIVE_CACHES = new Set([SHELL_CACHE, ASSET_CACHE]);

const SHELL_PATHS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./cities.js",
  "./timeutils.js",
  "./borders.js",
  "./world-data.js",
  "./earth-pulse.js",
  "./shared-globes.js",
  "./gesture-engine.js",
  "./hand.js",
  "./vendor/three.module.js",
  "./vendor/mediapipe/vision_bundle.mjs",
  "./vendor/mediapipe/wasm/vision_wasm_internal.js",
  "./vendor/mediapipe/wasm/vision_wasm_internal.wasm",
  "./vendor/mediapipe/wasm/vision_wasm_nosimd_internal.js",
  "./vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm",
  "./manifest.webmanifest",
  "./privacy.html",
  "./legal.css",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
];

const scopeUrl = new URL("./", self.location.href);
const shellUrls = SHELL_PATHS.map((path) => new URL(path, scopeUrl).href);
const INDEX_URL = new URL("./index.html", scopeUrl).href;
const SCOPE_PATH = scopeUrl.pathname;

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // Cache entries individually so one missing optional file never blocks install.
      await Promise.all(
        shellUrls.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: "reload" }));
          } catch {
            // Optional asset unavailable right now; retried on next request.
          }
        }),
      );
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("pp-") && !ACTIVE_CACHES.has(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Never cache shared-globe API traffic, partial responses, or live feeds.
  if (url.origin === self.location.origin && url.pathname.startsWith("/api/")) return;
  if (request.headers.has("range")) return;

  const sameOrigin = url.origin === self.location.origin;

  // App navigations: network-first, falling back to the cached shell offline.
  if (request.mode === "navigate" && sameOrigin && url.pathname.startsWith(SCOPE_PATH)) {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            const cache = await caches.open(SHELL_CACHE);
            await cache.put(INDEX_URL, response.clone());
          }
          return response;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          const cached = (await cache.match(INDEX_URL)) || (await cache.match(scopeUrl.href));
          return cached || Response.error();
        }
      })(),
    );
    return;
  }

  // Same-origin app assets and bundled media: stale-while-revalidate.
  const isAppAsset = sameOrigin && (url.pathname.startsWith(SCOPE_PATH) || url.pathname.startsWith("/assets/"));
  if (!isAppAsset) return;

  const networkUpdate = fetch(request)
    .then(async (response) => {
      if (response && response.ok && response.type === "basic") {
        const cache = await caches.open(ASSET_CACHE);
        await cache.put(request, response.clone());
        await trimCache(ASSET_CACHE, 160);
      }
      return response;
    })
    .catch(() => null);
  event.waitUntil(networkUpdate.then(() => undefined));

  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSET_CACHE);
      const cached = (await cache.match(request))
        || (await (await caches.open(SHELL_CACHE)).match(request));
      if (cached) return cached;
      const response = await networkUpdate;
      return response || Response.error();
    })(),
  );
});
