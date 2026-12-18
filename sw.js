const CACHE_NAME = "sitemaster-orbis-v5";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png"
];
const TRUSTED_QR_LIB_URL = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          APP_SHELL.map((asset) =>
            fetch(new Request(asset, { cache: "reload" })).then((res) => {
              if (res && res.status === 200) {
                return cache.put(asset, res);
              }
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);

  // Cache dedicata per la sola libreria jsQR (scanner iOS/Firefox), ignorando qualsiasi chiamata API esterna
  if (url.origin !== self.location.origin) {
    if (event.request.url === TRUSTED_QR_LIB_URL) {
      event.respondWith(
        caches.match(event.request).then((cachedLib) => {
          const networkFetch = fetch(event.request)
            .then((netRes) => {
              if (netRes && netRes.status === 200) {
                const clone = netRes.clone();
                caches.open(CACHE_NAME).then((c) => c.put(event.request, clone)).catch(() => {});
              }
              return netRes;
            })
            .catch(() => cachedLib || Response.error());
          return cachedLib || networkFetch;
        })
      );
    }
    return;
  }

  // Non intercettare mai rotte API anche in caso di test locale sullo stesso host
  if (url.pathname.startsWith("/api/")) return;

  // Non salvare mai in cache URL contenenti token effimeri (?qr=... o ?pair=...)
  const hasSensitiveQuery = url.searchParams.has("qr") || url.searchParams.has("pair");

  // Strategia Network-First per servire sempre l'ultima versione della Console
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (
          !hasSensitiveQuery &&
          networkResponse &&
          networkResponse.status === 200 &&
          networkResponse.type === "basic"
        ) {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME)
            .then((cache) => cache.put(event.request, copy))
            .catch(() => {});
        }
        return networkResponse;
      })
      .catch(async () => {
        if (!hasSensitiveQuery) {
          const cached = await caches.match(event.request);
          if (cached) return cached;
        }
        if (event.request.mode === "navigate") {
          const fallback = await caches.match("./index.html");
          if (fallback) return fallback;
        }
        return Response.error();
      })
  );
});
