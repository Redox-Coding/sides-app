/* Dentro · 6-dic (Redox) notifications bell + offers (test app: window.SIDES_NET.inbox, api/_inbox.js).
   Signed-in only. Polls /api/me?inbox=1 every 30 s while the tab is visible; a new item pops one toast. Offers: "Make an offer"
   on a listing you don't own; the seller accepts (the price drops to the offer for everyone) or declines from the bell. */
(() => {
"use strict";
const N = window.SIDES_NET || {};
if (!N.inbox || !window.RealUI) return;
const R = window.RealUI, esc = R.esc;
const on = () => !!(S.real && S.user);
let ITEMS = [], UNREAD = 0, LAST = +(localStorage.getItem("sides_inbox_last") || 0), TIMER = null, BUSY = false;
const ICON = { offer: "💬", offer_accepted: "✅", offer_declined: "✖️", sold: "🎉", chat: "✉️", info: "⚠️" };
const ago = t => { const s = Math.max(0, (Date.now() - Date.parse(t)) / 1000); return s < 60 ? "now" : s < 3600 ? Math.floor(s / 60) + " min" : s < 86400 ? Math.floor(s / 3600) + " h" : Math.floor(s / 86400) + " d"; };
const css = document.createElement("style");
css.textContent = ".bell{position:relative;display:inline-grid;place-items:center;width:44px;height:44px;border-radius:999px;border:1px solid var(--bd);background:var(--bg2);color:var(--tx);font-size:19px;cursor:pointer;margin-right:6px;flex:none}" +
  ".bell .badge{position:absolute;top:-2px;right:-2px}.ibx{display:flex;gap:10px;padding:12px 0;border-bottom:1px solid var(--bd);align-items:flex-start}.ibx.new{background:linear-gradient(90deg,rgba(255,196,0,.08),transparent)}" +
  ".ibx .ic{font-size:20px;width:28px;text-align:center;flex:none}.ibx .tx{flex:1;min-width:0}.ibx .tx b{display:block;white-space:normal}.ibx .acts{display:flex;gap:8px;margin-top:8px}.ibx .acts .btn{flex:1;min-height:40px}" +
  "#acctBtn{display:inline-flex;align-items:center}";
document.head.appendChild(css);
function paintBell() {
  const host = $("acctBtn"); if (!host) return;
  let b = $("bellBtn");
  if (!on()) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement("button"); b.id = "bellBtn"; b.className = "bell"; b.type = "button"; b.dataset.bell = "1"; host.parentNode.insertBefore(b, host); }
  b.setAttribute("aria-label", "Notifications" + (UNREAD ? ", " + UNREAD + " unread" : ""));
  b.innerHTML = "🔔" + (UNREAD ? '<span class="badge" aria-hidden="true">' + (UNREAD > 9 ? "9+" : UNREAD) + "</span>" : "");
}
const _renderTop = window.renderTop;
window.renderTop = function () { _renderTop.apply(this, arguments); paintBell(); };
async function pull(quiet) {
  if (!on() || BUSY) return; BUSY = true;
  try {
    const j = await R.call("/api/me?inbox=1", { auth: "need" });
    ITEMS = j.items || []; UNREAD = j.unread || 0;
    const fresh = ITEMS.filter(x => !x.read && x.id > LAST);
    if (fresh.length) {
      LAST = Math.max.apply(null, fresh.map(x => x.id)); localStorage.setItem("sides_inbox_last", String(LAST));
      if (fresh.some(x => x.kind === "offer_accepted" || x.kind === "sold") && R.sync) R.sync(); // new price / sold listing
      if (!quiet) toast((ICON[fresh[0].kind] || "🔔") + " " + esc(fresh[0].title) + (fresh.length > 1 ? " · +" + (fresh.length - 1) + " more" : ""));
    }
    paintBell();
    if ($("ibxList")) drawList();
  } catch (_) {} finally { BUSY = false; }
}
function start() { if (TIMER) return; pull(true); TIMER = setInterval(() => { if (document.visibilityState === "visible") pull(); }, 30000); }
function stop() { if (TIMER) clearInterval(TIMER); TIMER = null; ITEMS = []; UNREAD = 0; paintBell(); }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && on()) pull(); });
setInterval(() => { if (on() && !TIMER) start(); else if (!on() && TIMER) stop(); }, 2000);
function itemH(x) {
  const o = x.offer, pend = o && o.status === "pending";
  return '<div class="ibx' + (x.read ? "" : " new") + '"><span class="ic" aria-hidden="true">' + (ICON[x.kind] || "🔔") + '</span><div class="tx">' +
    (x.link ? '<a href="#" data-ibgo="' + esc(x.link) + '" style="color:inherit;text-decoration:none"><b>' + esc(x.title) + "</b></a>" : "<b>" + esc(x.title) + "</b>") +
    (x.body ? '<div class="small mut" style="white-space:normal">' + esc(x.body) + "</div>" : "") + '<div class="small mut">' + ago(x.at) + (o && !pend ? " · " + esc(o.status) : "") + "</div>" +
    (pend ? '<div class="acts"><button class="btn" data-ibok="' + esc(o.id) + '">Accept $' + esc(o.amount) + '</button><button class="btn sec" data-ibno="' + esc(o.id) + '">Decline</button></div>' : "") + "</div></div>";
}
function drawList() {
  const el = $("ibxList"); if (!el) return;
  el.innerHTML = ITEMS.length ? ITEMS.map(itemH).join("") : emptyH("bell", "Nothing yet", "Offers, sales and messages show up here.", "", 0);
}
function openInbox() {
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Notifications</h2><div id="ibxList"><div class="small mut"><i class="i-spin"></i> Loading…</div></div>');
  if (ITEMS.length) drawList();
  pull(true).then(() => {
    drawList();
    const top = ITEMS.length ? ITEMS[0].id : 0;
    if (UNREAD && top) R.call("/api/me", { method: "POST", auth: "need", body: { action: "inbox_read", upto: top } }).then(() => { UNREAD = 0; paintBell(); }).catch(() => {});
  });
}
function go(link) {
  closeM();
  if (link.startsWith("l:")) {
    const id = link.slice(2), l = S.listings.find(x => x.id === id);
    if (!l || l.sold) { toast("This listing isn't for sale anymore"); return; }
    if (S.ev !== l.ev) { S.ev = l.ev; save(); }
    if ((location.hash || "#market") !== "#market") location.hash = "#market";
    setTimeout(() => openListing(id), 50);
    return;
  }
  location.hash = link;
}
async function decide(id, accept, btn) {
  if (btn) btn.disabled = true;
  try {
    const j = await R.call("/api/listings?offer=decide", { method: "POST", auth: "need", body: { offer_id: id, accept } });
    toast(accept ? "<i class=i-ok></i> Offer accepted · your price is now $" + esc(j.price) : "Offer declined");
    if (accept && window.RealUI.sync) window.RealUI.sync();
    await pull(true); drawList();
  } catch (e) { toast(esc(R.emsg(e))); if (btn) btn.disabled = false; }
}
// ---- making an offer (listing sheet) ----
const MSG = { offer_too_low: "Offers start at half the price", offer_at_price: "That's the full price · just tap Buy", offer_under_collateral: "The offer can't be lower than the seller's collateral", own_listing: "That's your own listing", listing_unavailable: "This listing isn't for sale anymore", offer_closed: "That offer was already answered", listing_reserved: "Someone is paying for it right now · try again in a few minutes" };
Object.assign(R.ERR || {}, MSG);
const _openListing = window.openListing;
window.openListing = function (id) {
  const r = _openListing.apply(this, arguments);
  try {
    const l = S.listings.find(x => x.id === id), b = $("mBody");
    if (on() && l && l.real && !l.sold && l.seller !== ME && b && !b.querySelector("[data-ofr]")) {
      const buy = b.querySelector("[data-buy]");
      // 8-dic (feedback 239e1520): "Make offer" sits right next to Buy in the sticky action row, same size, not under it
      if (buy) { const row = buy.parentNode, x = document.createElement("button"); x.className = "btn sec ofrb"; x.dataset.ofr = id; x.textContent = "Make offer"; x.setAttribute("aria-label", "Make an offer");
        if (row.classList.contains("acts2")) { buy.after(x); row.style.gridTemplateColumns = "1fr 1fr " + "48px ".repeat(Math.max(0, row.children.length - 2)).trim(); }
        else { x.style.cssText = "width:100%;margin-top:8px"; row.parentNode.insertBefore(x, row.nextSibling); } }
    }
  } catch (_) {}
  return r;
};
function openOffer(id) {
  const l = S.listings.find(x => x.id === id); if (!l) return;
  const def = Math.max(Math.ceil(l.price / 2), Math.round(l.price * 0.9));
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Make an offer</h2><div class="small mut" style="white-space:normal">Price now $' + esc(l.price) + '. The seller gets your offer in their notifications. If they accept, the price drops to your offer for everyone, and you\'re told at once so you can buy first.</div><label for="ofrAmt">Your offer (USDC)</label><input id="ofrAmt" type="number" inputmode="decimal" min="1" step="1" value="' + def + '"><button class="btn" style="width:100%;margin-top:12px" data-ofrgo="' + esc(id) + '">Send offer</button>');
}
async function sendOffer(id, btn) {
  const a = +($("ofrAmt") || {}).value; if (!(a >= 1)) return toast("Enter an amount");
  btn.disabled = true;
  try { await R.call("/api/listings?offer=1", { method: "POST", auth: "need", body: { id, amount: a } }); closeM(); toast("<i class=i-ok></i> Offer sent · you'll see the answer in 🔔"); }
  catch (e) { btn.disabled = false; toast(esc(MSG[e.message] || R.emsg(e))); }
}
document.addEventListener("click", e => {
  const t = e.target.closest("[data-bell],[data-ibgo],[data-ibok],[data-ibno],[data-ofr],[data-ofrgo]"); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  const d = t.dataset;
  if (d.bell) return openInbox();
  if (d.ibgo) return go(d.ibgo);
  if (d.ibok) return decide(d.ibok, true, t);
  if (d.ibno) return decide(d.ibno, false, t);
  if (d.ofr) return openOffer(d.ofr);
  if (d.ofrgo) return sendOffer(d.ofrgo, t);
}, true);
window.SidesInbox = { pull, open: openInbox };
})();
