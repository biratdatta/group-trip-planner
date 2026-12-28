// Roamies service worker: keeps the app and your last-loaded trip working without signal,
// remembers map tiles you've looked at, and shows reminders as phone notifications.
const SHELL = "roamies-shell-v8", API = "roamies-api", TILES = "roamies-tiles";
const SHELL_FILES = ["/", "/style.css", "/manifest.webmanifest", "/logo.svg", "/icon-192.png",
  "/js/app.js", "/js/icons.js", "/js/report.js", "/js/theme.js", "/js/ogcard.js", "/js/store.js", "/js/art.js", "/js/itinerary.js", "/js/media.js", "/js/money.js", "/js/planner.js", "/js/providers.js", "/js/sample.js", "/js/games.js", "/js/gamecore.js", "/js/gamedata.js", "/js/tools.js",
  "/vendor/leaflet.js", "/vendor/leaflet.css"];
// Trip data that's safe to show from memory when offline (never writes, never Drive files)
const API_OK = /^\/api\/(health|me|trips(\/[a-z0-9]{6,12}(\/media)?)?)$/;
const MAX_TILES = 400;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => Promise.allSettled(SHELL_FILES.map((f) => c.add(f)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("roamies-shell-") && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Fresh from the network when it answers quickly; on a weak signal, the saved copy after a few seconds
// (the fresh one still lands in the cache for next time).
async function networkFirst(req, cacheName, key = req, wait = 3500) {
  const net = fetch(req).then(async (res) => { if (res.ok) { const c = await caches.open(cacheName); await c.put(key, res.clone()); } return res; });
  const saved = () => caches.match(key, { ignoreSearch: cacheName === SHELL });
  let timer;
  const slow = wait === Infinity ? new Promise(() => {}) : new Promise((res) => { timer = setTimeout(async () => { const hit = await saved(); if (hit) res(hit); }, wait); });
  try { return await Promise.race([net, slow]); }
  catch (err) { const hit = await saved(); if (hit) return hit; throw err; }
  finally { clearTimeout(timer); }
}
// Files that never change in place (the map library, icons): from the cache, no network wait
async function cacheFirst(req) {
  const hit = await caches.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
  return res;
}
async function tile(req) {
  const c = await caches.open(TILES);
  const hit = await c.match(req.url);
  if (hit) return hit;
  const res = await fetch(req.url, { mode: "cors", credentials: "omit" });
  if (res.ok) {
    await c.put(req.url, res.clone());
    const keys = await c.keys();
    for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname === "tile.openstreetmap.org") { e.respondWith(tile(req).catch(() => fetch(req))); return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) {
    if (req.mode === "navigate" || !API_OK.test(url.pathname)) return; // Drive sign-in, photos, everything else: straight to the server
    e.respondWith(networkFirst(req, API, url.pathname, Infinity)); // trip data: always wait for the real answer while online
    return;
  }
  if (req.mode === "navigate") {
    // The app itself is "/" (whatever the #trip); other pages (shared trip, admin) are kept under their own address
    const key = url.pathname === "/" || url.pathname === "/index.html" || url.pathname.startsWith("/t/") ? "/" : url.pathname;
    e.respondWith(networkFirst(req, SHELL, key).catch(() => caches.match(key === "/" ? "/" : key).then((r) => r || caches.match("/"))));
    return;
  }
  if (url.pathname === "/howto.mp4" || url.pathname.startsWith("/vendor/ocr/")) return; // big files: the browser keeps them itself
  if (/^\/vendor\/leaflet\.|^\/(icon-|apple-touch-icon|logo\.svg)/.test(url.pathname)) { e.respondWith(cacheFirst(req)); return; }
  e.respondWith(networkFirst(req, SHELL));
});

// ---- notifications ----
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Roamies", {
    body: d.body || "", icon: "/icon-192.png", badge: "/icon-192.png", data: { url: d.url || "/" }, tag: d.tag || undefined,
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) { if (new URL(w.url).origin === self.location.origin) { await w.focus(); return w.navigate(target).catch(() => {}); } }
    return self.clients.openWindow(target);
  })());
});
