// 断网时也能打开：先走网络，5 秒没回应或断网就用上次存下的。
const CACHE = "github-daily-v1";
const SHELL = [
  "./", "style.css", "app.js", "core.js", "store.js", "data.json", "manifest.webmanifest",
  "fonts/barlow-condensed-latin-600-normal.woff2", "icons/icon.svg", "icons/icon-192.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  // 同一网站还有别的 app，只清理自己的旧缓存
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("github-daily-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = e.request.mode === "navigate" ? "./" : e.request;
    try {
      const res = await fetch(e.request.url, { cache: "no-cache", signal: AbortSignal.timeout(5000) });
      if (res.ok) await cache.put(key, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(key, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
