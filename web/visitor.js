/* Dentro · visitors without an account (decision by Redox 4-Dec-2026). Loaded after app.js / real.js.
   Signed out, the market shows the REAL listings (public read: /api/listings, no private data) instead of the samples; the
   sample listings only show when there is no real listing at all. Buying, offers, saving, chat, alerts and selling need an
   account: trying any of them opens the sign-in with a plain message ("Sign in to buy"…). The server already refuses those
   actions without a session; this only explains it before the visitor hits an error. */
(() => {
"use strict";
if (!window.SIDES_PRIVY_APP_ID || typeof SEED === "undefined") return; // no real sign-in here (local demo): keep the demo as it was
const ON = () => !S.real;
const OFFERS = () => { const n = window.SIDES_NET || {}; return !!(n.inbox && n.escrow && n.offers !== false && window.RealUI); }; // same switch as inbox.js
const SEEDIDS = new Set(SEED.map(l => l.id));
let PUB = null, BUSY = false, FIRST = true, PEND = null;
// Market is on screen: #market, or any hash route() doesn't know (#main skip link, old or mistyped links) since it falls back to Market
const onMarket = () => { const h = (location.hash || "#market").slice(1).split("/")[0]; return h === "market" || !document.getElementById("s-" + h); };
const nEv = id => S.listings.filter(l => l.ev === id && vis(l)).length;
// the event with most listings, when the open one has none
const busy = () => { if (nEv(S.ev)) return null; const b = EVENTS.map(e => [e.id, nEv(e.id)]).sort((a, b) => b[1] - a[1])[0]; return b && b[1] ? b[0] : null; };
function toBusy() { const id = busy(); if (!id) return; S.ev = id; S.focus = null; S.kind = ev(id).sideOnly ? "qr" : "all"; S.f.tier = "all"; S.f.day = "all"; save(); }
const userOf = s => ({ n: R0.esc(s.name || "Dentro user"), u: s.u || 0, d: s.d || 0, sales: s.sales || 0, since: mon(s.since) });
const mon = t => { const d = new Date(t); return isNaN(d) ? "—" : d.toLocaleDateString("en-US", { month: "short", year: "numeric" }); };
const R0 = window.RealUI || { esc: x => String(x == null ? "" : x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])) };
function mapPub(r) {
  const l = { id: r.id, pub: 1, ev: r.event_id, kind: r.kind, price: +r.price_usdc, seller: "u:" + r.seller.id, ts: Date.parse(r.created_at) || Date.now(), note: r.note || "" };
  if (r.kind === "qr") l.side = r.side_id; else { l.tier = R0.esc(r.tier); l.custody = r.custody || "send"; } // 10-dic: escaped like userOf().n (rendered as HTML)
  if (r.currency && +r.price_fiat > 0) { l.cur = r.currency; l.fiat = +r.price_fiat; }
  if (r.qr_verdict) l.qrv = r.qr_verdict;
  if (r.collateral && +r.collateral.usdc > 0) l.coll = r.collateral; // collateral.js: 🛡️ badge, detail box, filter for visitors too
  if (r.luma !== undefined) l.luma = r.luma; // luma.js marks «Not on Luma» for visitors too (else Buy → sign in → can't buy)
  return l;
}
// Put the real listings in the signed-out state. Samples stay only if a demo order points at them, or if nothing real exists.
function apply() {
  if (!ON() || !PUB) return;
  const used = new Set((S.orders || []).map(o => o.listing));
  const own = S.listings.filter(l => !l.pub && !SEEDIDS.has(l.id));
  const seeds = PUB.length ? S.listings.filter(l => SEEDIDS.has(l.id) && used.has(l.id)) : SEED.map(x => S.listings.find(l => l.id === x.id) || x);
  S.listings = own.concat(seeds, PUB.map(mapPub));
  for (const r of PUB) S.users["u:" + r.seller.id] = userOf(r.seller);
  // First load only: if the open event has nothing for sale but another one does, open that one (a new visitor landed on
  // "Listings · 0" while the real listings sat in the next tab). Never under another screen: landing on Map, Sell or a shared
  // link, it waits until the visitor first opens the market, unless they picked an event themselves in between.
  if (FIRST && PUB.length) {
    FIRST = false;
    // 11-dic: not when they came through a shared event link (?e=, app.js): that event is what they asked to see, even with nothing for sale
    if (busy() && window.SIDES_EV_LINK !== S.ev) { if (onMarket()) toBusy(); else PEND = S.ev; }
  }
  const db = document.querySelector(".logo .demo-b"); if (db && PUB.length) db.textContent = NET.test ? "Test" : "Beta";
}
// 12-dic (Vacas): one failed load (500, a dropped connection) left a visitor on the «Sample» listings until the next 60 s tick → ask again at 5, 15 and 30 s
let FAILS = 0, RETRY = null, LAST = 0;
const failed = () => { clearTimeout(RETRY); if (FAILS < 3) RETRY = setTimeout(load, [5e3, 15e3, 30e3][FAILS++]); };
async function load() {
  if (!ON() || BUSY || !navigator.onLine) return; BUSY = true; LAST = Date.now();
  // 16-dic (Vacas): a request that never answers (bars but no data) kept BUSY on → no more loads, not even back from the background.
  // After 30 s it counts as a failed load (asks again at 5, 15, 30 s).
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 30e3);
  try {
    const r = await fetch("/api/listings", { headers: { accept: "application/json" }, signal: ac.signal }); const j = await r.json();
    if (!r.ok || !j.ok) return failed();
    take(j.listings, 1);
  } catch (_) { failed(); } finally { clearTimeout(tm); BUSY = false; }
}
function take(rows, rt) {
  FAILS = 0; clearTimeout(RETRY);
  PUB = (rows || []).filter(x => x.seller && ev(x.event_id) && (x.kind !== "qr" || side(x.event_id, x.side_id)));
  if (!ON()) return;
  apply(); save(); // kept on the phone for an offline start (see below); before, only a tap saved them
  if (rt && !$("m").classList.contains("on")) route();
  dispatchEvent(new Event("sides:listings")); // app.js: a shared link (?l=) to a gone listing is told at once
}
// 14-dic (Vacas, #539 review): the signed-out seller profile asks /api/listings itself; when the market's own load had failed,
// its Try again got the rows but the profile still had no cards («Sign in to see…» for ~30 s) → it hands them over here
window.visitorListings = rows => take(rows);

// ---------- real listings: no sample numbers ----------
// The demo's "Price history · 14 days" is a made-up line, "Typical price" and "Recent sales" mix in the sample sales, and offers
// don't exist on real listings: next to a real listing a visitor took them as facts. Signed in, real.js already drops them; do the same here.
const REAL = () => ON() && (PUB ? PUB.length > 0 : S.listings.some(l => l.pub)); // offline start: the saved real rows count
const _renderMarket = window.renderMarket;
window.renderMarket = function () {
  if (PEND && onMarket()) { if (S.ev === PEND && ON()) toBusy(); PEND = null; }
  // a class, not removing the tab: pay.js re-renders the market when the rates arrive through the function it wrapped before this one
  document.body.classList.toggle("vreal", !!REAL());
  _renderMarket();
};
// stale public rows saved by an older visit are dropped at once (after the renderMarket wrap, so the offline render gets the vreal class) (they come back fresh from the server)
// 10-dic: not when the app opens offline (venue wifi, metro): there was nothing to replace them, so the visitor got the SAMPLE
// listings under "You're offline · showing what's saved on this phone" (9 events at 0 for sale). Offline they stay, and the
// "online" event below swaps them for fresh ones (apply() drops every pub row).
if (ON() && S.listings.some(l => l.pub)) { if (navigator.onLine) S.listings = S.listings.filter(l => !l.pub); try { route(); } catch (_) {} }
const _openListing = window.openListing;
window.openListing = function (id) {
  _openListing(id);
  const l = S.listings.find(x => x.id === id);
  if (!REAL() || !l || !l.pub) return;
  const b = $("mBody");
  const a2 = b.querySelector(".acts2");
  // 9-dic: offers are real now (inbox.js, money locked in the escrow) → keep "Make offer" next to Buy, same size, so a visitor
  // knows offers exist; tapping it asks to sign in (GATES). Without offers here, Buy takes the offer's space as before.
  if (OFFERS()) { const o = a2 && a2.querySelector("[data-offer]"); if (o) { o.classList.add("ofrb"); a2.style.gridTemplateColumns = "1fr 1fr 48px 48px"; } }
  else { b.querySelectorAll("[data-offer]").forEach(x => x.remove()); if (a2) a2.style.gridTemplateColumns = "1fr 48px 48px"; }
  const lab = [...b.querySelectorAll("label")].find(x => /Price history/.test(x.textContent)); if (lab) { const sv = lab.nextElementSibling; if (sv && sv.tagName === "svg") sv.remove(); lab.remove(); }
  [...b.querySelectorAll(".row")].forEach(r => { if (/Typical price/.test(r.textContent)) r.remove(); });
  const lk = b.querySelector(".lock"); if (lk && l.note) lk.insertAdjacentHTML("afterend", '<div class="note"><b class="small mut">Seller note</b><br>' + R0.esc(l.note) + "</div>");
};

// ---------- actions that need an account ----------
const GATES = [
  ["[data-buy],[data-rbuy],[data-rpay]", "Sign in to buy", "Buying keeps your money safe with Dentro until the event. You need a free account for that."],
  ["[data-offer],[data-offgo],[data-ctr],[data-oq]", "Sign in to make an offer", "Your offer goes to the seller under your name and its money waits in the Dentro escrow until they answer, so you need a free account."],
  ["[data-fav]", "Sign in to save tickets", "Saved tickets live in your account, on any device."],
  ["[data-gochat],[data-chat],[data-send],[data-askx]", "Sign in to chat", "Chats with sellers need a free account, so they know who they're talking to."],
  ["[data-alert],[data-want],[data-wantgo],[data-algo]", "Sign in to get alerts", "We tell you when a ticket you want shows up. You need a free account for that."],
  ["#sGo", "Sign in to sell", "Selling needs a free account: it's where you get paid."],
];
// No "Look around first · no account" demo path in the sign-in sheet: the visitor is already looking at the real market,
// and a demo account here was a dead end (every Buy, Save, Alert or Publish asked to "Sign in to …" again).
const noDemo = b => b.querySelectorAll('[data-lg="demo"]').forEach(x => { const p = x.previousElementSibling; if (p && /Just exploring/.test(p.textContent)) p.remove(); x.remove(); });
const _openLogin = openLogin;
window.openLogin = function (then, step) { const r = _openLogin.apply(this, arguments); const b = $("mBody"); if (ON() && !step && b) noDemo(b); return r; };
// 16-dic: asked from a ticket's sheet (Buy, Make offer, Save, Chat…), the sign-in gets its own history entry, so Back
// returns to that ticket instead of closing everything (a second Back used to leave Dentro). ✕ still closes both.
let GFROM = null;
const _mPop = window.mPop;
window.mPop = e => {
  if (_mPop && _mPop(e)) return true;
  const id = GFROM; GFROM = null;
  if (!id || !$("m").classList.contains("on") || !$("mBody").querySelector("[data-lg]") || !(e.state && e.state.sheet)) return false;
  window.openListing(id); return true;
};
function gate(title, why) {
  const from = $("m").classList.contains("on") ? $("mBody").dataset.lst : null;
  closeM(); openLogin(null);
  const b = $("mBody"); if (!b) return;
  const h2 = b.querySelector("h2"); if (h2) h2.textContent = title;
  if (h2) h2.insertAdjacentHTML("afterend", '<div class="note small" role="note" style="margin:6px 0 4px"><i class=i-lock></i> ' + why + " It's free and takes a minute: your email and a code.</div>");
  const go = b.querySelector('[data-lg="privy"]'); if (go) setTimeout(() => go.focus(), 50);
  GFROM = null;
  if (from && $("m").classList.contains("on")) try { history.pushState({ sheet: 1, k: history.state && history.state.k }, "", location.href); GFROM = from; } catch (_) {}
}
document.addEventListener("click", e => {
  if (e.target.closest && e.target.closest("[data-e],[data-me]")) PEND = null; // picked an event by hand: respect it
  if (!ON()) return;
  for (const [sel, title, why] of GATES) {
    const t = e.target.closest && e.target.closest(sel); if (!t) continue;
    e.preventDefault(); e.stopImmediatePropagation(); gate(title, why); return;
  }
}, true);

const _leave = window.RealUI && RealUI.leave;
if (_leave) RealUI.leave = function () { const r = _leave.apply(this, arguments); PUB = null; load(); return r; };
addEventListener("online", load);
// 16-dic (Vacas): back from the background (another app, phone locked) a visitor kept the market from before: a ticket sold
// meanwhile still showed for sale until the next 60 s tick → ask again on return (signed in, real.js already syncs here); not twice in 10 s
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - LAST > 1e4) load(); });
setInterval(load, 60e3);
load();
})();
