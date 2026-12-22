// Sides service worker: offline app shell. API calls are never cached.
const V = "sides-shell-v26122200";
const SHELL = ["./", "index.html", "storage.js", "app.js", "real.js", "pay.js", "tickets.js", "custody.js", "flows.js", "visitor.js", "luma.js", "collateral.js", "people.js", "inbox.js", "market.js", "guide.js", "feedback.js", "fbstatus.js", "loaded.js", "draft.js", "sellfirst.js", "pixelhero.js", "lprice.js", "parity.js", "config.js", "leaflet.js", "leaflet.css", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png", "icons/logo.svg", "icons/dentro-logo-bar.png"];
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
    // 9-dic (feedback 232b9268: an installed app kept showing an old card after a deploy): a file asked with a NEW ?v= must not be
    // answered with the cached copy of the old one. Exact match first (same ?v=); otherwise the network; the cached copy of any
    // version only when offline.
    // 10-dic (#41): a ?v= file never changes under the same ?v=, so an exact hit is served without asking the network again
    // (it used to re-fetch all 18 scripts on every open). Files without ?v= keep the refresh in the background.
    const pinned = u.searchParams.has("v");
    e.respondWith(caches.match(r).then(hit => { if (hit && pinned) return hit; const net = fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(V).then(x => x.put(r, c)); } return res; }).catch(() => hit || caches.match(r, { ignoreSearch: true })); return hit || net; }));
    return;
  }
  if (u.hostname === "cdn.jsdelivr.net") { // fonts: cache first
    e.respondWith(caches.open(RUNTIME).then(c => c.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok || res.type === "opaque") c.put(r, res.clone()); return res; }))));
  }
});
