const CACHE = "marketpilot-shell-v4";
const CORE = ["/", "/static/style.css", "/static/app.js", "/static/manifest.webmanifest", "/static/icon.svg", "/static/icons/scan-search.svg", "/static/icons/chart-line.svg", "/static/icons/wallet.svg", "/static/icons/shield-check.svg", "/static/icons/refresh-cw.svg"];
self.addEventListener("install", event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE))));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))));
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response.ok && url.origin === location.origin) {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(event.request, copy));
    }
    return response;
  })));
});
