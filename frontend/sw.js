const CACHE = "marketpilot-shell-v23";
const CORE = ["/", "/static/style.css", "/static/market-math.js", "/static/market-cache.js", "/static/market-security.js", "/static/market-mode.js", "/static/paper-pilot.js", "/static/market-stream.js", "/static/app.js", "/static/integrations.js", "/static/manifest.webmanifest", "/static/icon.svg", "/static/vendor/lightweight-charts.standalone.production.js", "/static/icons/scan-search.svg", "/static/icons/chart-line.svg", "/static/icons/wallet.svg", "/static/icons/shield-check.svg", "/static/icons/refresh-cw.svg", "/static/auth-config.js", "/static/auth.js", "/static/ui-icons.svg", "/static/ui-illustrations.svg"];
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE).then(cache =>
      Promise.all(CORE.map(url => cache.add(url).catch(() => {})))
    )
  );
});
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  event.respondWith(
    fetch(event.request).then(response => {
      if (response.ok && url.origin === location.origin) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
      }
      return response;
    }).catch(() => caches.match(event.request).then(cached => cached || Response.error()))
  );
});
