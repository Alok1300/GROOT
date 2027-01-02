// Network-first Service Worker for GROOT v3.4.0 (Minimal UI + Orbital Hologram HUD)
const CACHE = "groot-shell-v15";
const ASSETS = ["/", "/minimal.html", "/minimal.css", "/minimal-plus.css", "/minimal.js", "/minimal-plus.js", "/hud.html", "/hud.css", "/hud.js", "/handsfree.html", "/manifest.json", "/groot.ico"];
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
