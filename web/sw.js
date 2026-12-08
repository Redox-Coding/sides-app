// Sides service worker: offline app shell. API calls are never cached.
const V = "sides-shell-v16.179";
const SHELL = ["./", "index.html", "app.js", "real.js", "pay.js", "tickets.js", "custody.js", "flows.js", "visitor.js", "luma.js", "collateral.js", "people.js", "inbox.js", "guide.js", "feedback.js", "config.js", "leaflet.js", "leaflet.css", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png"];
const RUNTIME = "sides-rt-v1";
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== RUNTIME).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request; if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin === location.origin && u.pathname.startsWith("/api/")) return; // live data: network only
  if (u.origin === location.origin && u.pathname.startsWith("/privy/")) return; // sign-in bundle (large, hashed chunks): network only
  if (r.mode === "navigate") {
    const shell = u.pathname === "/" || u.pathname === "/index.html"; // only the app shell refreshes the offline copy (not /terms, /privacy or a 404)
    e.respondWith(fetch(r).then(res => { if (shell && res.ok) { const c = res.clone(); caches.open(V).then(x => x.put("index.html", c)); } return res; }).catch(() => caches.match("index.html", { ignoreSearch: true })));
    return;
  }
  if (u.origin === location.origin) {
    e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => { const net = fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(V).then(x => x.put(r, c)); } return res; }).catch(() => hit); return hit || net; }));
    return;
  }
  if (u.hostname === "cdn.jsdelivr.net") { // fonts: cache first
    e.respondWith(caches.open(RUNTIME).then(c => c.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok || res.type === "opaque") c.put(r, res.clone()); return res; }))));
  }
});
