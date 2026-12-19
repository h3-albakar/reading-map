// sw.js: lets the map open as a phone app and work offline. App files come from the cache at once
// and are
// refreshed in the background, so a new version shows on the next open. JSON (map.json,
// builds.json) is network first.
// Paths are relative to this file, so it works at /reading-map/ on GitHub Pages and at / on
// localhost.
const CACHE = "reading-map-v2";
const SHELL = [
  "./", "manifest.webmanifest", "options/map/style.css", "options/map/app.js",
  "core.js", "graph-local.js", "graph-atlas.js", "atlas-key.js", "road-card.js", "share-ui.js", "qr.js", "repo.js",
  "sync-ui.js", "sync-ui-code.js", "sync-run.js", "sync-client.js",
  "sync-doc.js", "sync-code.js", "sync-words.js", "ui-el.js", "guards.js",
  "map.json", "builds.json", "blocked.json", "icons/icon-192.png",
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
  self.skipWaiting();
});

async function removeOldCaches() {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name !== CACHE).map(name => caches.delete(name)));
}

self.addEventListener("activate", event => {
  event.waitUntil(removeOldCaches().then(() => self.clients.claim()));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(request, res.clone());
    return res;
  } catch {
    return (await cache.match(request, { ignoreSearch: true })) || Response.error();
  }
}

async function cacheThenRefresh(event) {
  const cache = await caches.open(CACHE);
  // A page address with "?c=read-id" still opens the cached page offline.
  const ignoreSearch = event.request.mode === "navigate";
  const hit = await cache.match(event.request, { ignoreSearch });
  const fresh = fetch(event.request).then(res => {
    if (res.ok) cache.put(event.request, res.clone());
    return res;
  });
  if (!hit) return fresh;
  event.waitUntil(fresh.catch(() => null));
  return hit;
}

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  // Other sites (the sync service, GitHub) and non-GET requests go straight to the network.
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  const json = url.pathname.endsWith(".json");
  event.respondWith(json ? networkFirst(event.request) : cacheThenRefresh(event));
});
