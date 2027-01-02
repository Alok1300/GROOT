// Network-first Service Worker for GROOT v2.0 (v6 Command Center layout)
const CACHE = "groot-shell-v12";
const ASSETS = ["/", "/index.html", "/styles.css", "/ui-v3.css", "/hud-v2.css", "/hud-v3.css", "/app.js", "/ui-fx.js", "/v3-studio.js", "/gestures.js", "/avatar-3d.js", "/hud-v2.js", "/hud-v3.js", "/manifest.json", "/groot-holo.jpg", "/groot.ico"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  if (e.request.url.includes("/api/")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => { const cl = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, cl)).catch(() => {}); return res; })
      .catch(() => caches.match(e.request).then((c) => c || caches.match("/")))
  );
});
