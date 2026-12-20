const CACHE = "highway-pwa-v2";
const SHELL = ["./", "index.html", "styles.css", "app.js", "manifest.webmanifest",
               "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  // 全部網路優先（改版立刻生效），沒網路才用快取
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && e.request.method === "GET") {
      const copy = r.clone();
      const key = url.pathname.endsWith("data/traffic.json") ? "data/traffic.json" : e.request;
      caches.open(CACHE).then(c => c.put(key, copy));
    }
    return r;
  }).catch(() => caches.match(e.request).then(hit => hit ||
    (url.pathname.endsWith("data/traffic.json") ? caches.match("data/traffic.json") : undefined))));
});
