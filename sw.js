// Service worker: keeps the app shell available offline and makes the
// home-screen app load instantly. Audio is never cached (streams directly).
const VERSION = "__BUILD__"; // replaced by the GitHub Action on each deploy
const CACHE = `trih-${VERSION}`;
const SHELL = ["./", "index.html", "app.js", "style.css", "manifest.webmanifest", "icons/icon-180.png", "icons/icon-192.png"];

self.addEventListener("install", ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", ev => {
  ev.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("trih-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", ev => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== "GET" || url.origin !== location.origin) return; // audio, images: straight to network

  // Network first for everything on our origin, falling back to cache when offline.
  ev.respondWith(
    fetch(ev.request)
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(ev.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(ev.request, { ignoreSearch: true }))
  );
});
