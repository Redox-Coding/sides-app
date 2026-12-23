/* Dentro · 6-dic (Redox) notifications bell + offers (test app: window.SIDES_NET.inbox, api/_inbox.js).
   Signed-in only. Polls /api/me?inbox=1 every 30 s while the tab is visible; a new item pops one toast. Offers (8-dic, like
   OpenSea): "Make an offer" locks the money in the escrow; the seller accepts (sold at once) or declines from the bell. */
(() => {
"use strict";
const N = window.SIDES_NET || {};
if (!N.inbox || !window.RealUI) return;
const R = window.RealUI, esc = R.esc;
const on = () => !!(S.real && S.user);
let OPEN = new Set(), WD = new Set(), CONF = null, DEC = null, MY = [], ITEMS = [], UNREAD = 0, LAST = +(localStorage.getItem("sides_inbox_last") || 0), TIMER = null, BUSY = false;
const ICON = { offer: "💬", offer_accepted: "✅", offer_declined: "✖️", offer_expired: "↩️", sold: "🎉", chat: "✉️", info: "⚠️" };
const ago = t => { const s = Math.max(0, (Date.now() - Date.parse(t)) / 1000); return s < 60 ? "now" : s < 3600 ? Math.floor(s / 60) + " min" : s < 86400 ? Math.floor(s / 3600) + " h" : Math.floor(s / 86400) + " d"; };
const css = document.createElement("style");
css.textContent = ".bell{position:relative;display:inline-grid;place-items:center;width:44px;height:44px;border-radius:999px;border:1px solid var(--bd);background:var(--bg2);color:var(--tx);font-size:19px;cursor:pointer;margin-right:6px;flex:none}" +
  ".bell .badge{position:absolute;top:-2px;right:-2px}.ibx{display:flex;gap:10px;padding:12px 0;border-bottom:1px solid var(--bd);align-items:flex-start}.ibx.new{background:linear-gradient(90deg,rgba(255,196,0,.08),transparent)}" +
  ".ibx .ic{font-size:20px;width:28px;text-align:center;flex:none}.ibx .tx{flex:1;min-width:0}.ibx .tx b{display:block;white-space:normal}.ibx .acts{display:flex;gap:8px;margin-top:8px}.ibx .acts .btn{flex:1;min-height:40px}" +
  // 9-dic (Redox, feedback 03ff076d): one line per notification; the details only when you open it
  ".ibx .t1{display:block;width:100%;text-align:left;background:none;border:0;padding:0;color:inherit;font:inherit;cursor:pointer}.ibx .t1 b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
  ".ibx .more{margin-top:6px;white-space:normal}.ibx .more a{color:var(--ac,#8b9cff)}.ibcf{border:1px solid var(--bd);border-radius:16px;padding:16px;margin-top:6px}.ibcf .row{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--bd)}.ibcf .row:last-of-type{border:0}.ibcf .acts{display:flex;flex-direction:column;gap:8px;margin-top:14px}.ibcf .btn{width:100%;min-height:48px}" +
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
// 12-dic (Vacas): opening the bell while the background check was still running got nothing to wait for («Nothing yet», never marked
// read, the badge stayed) -> a 2nd call waits for the one already running
let PULLP = null, ERR = false; // 12-dic (Vacas): the last check failed → an empty bell says so (not «Nothing yet»)
function pull(quiet) { return BUSY ? PULLP : (PULLP = pull1(quiet)); }
async function pull1(quiet) {
  if (!on()) return; BUSY = true;
  try {
    const j = await R.call("/api/me?inbox=1", { auth: "need" });
    const prevMY = MY, was = MY.map(x => x.id + ":" + x.locked).join(); ITEMS = j.items || []; UNREAD = j.unread || 0; MY = j.my_offers || []; LASTP = Date.now(); ERR = false;
    if (MY.map(x => x.id + ":" + x.locked).join() !== was) { if (R.bal) R.bal(true); window.renderTop(); if (R.paintLocked) R.paintLocked(); } // 9-dic M1: locked money changed
    const fresh = ITEMS.filter(x => !x.read && x.id > LAST);
    if (fresh.length) {
      LAST = Math.max.apply(null, fresh.map(x => x.id)); try { localStorage.setItem("sides_inbox_last", String(LAST)); } catch (_) {} // a full phone must not turn every poll into "couldn't load"
      if (fresh.some(x => x.kind === "offer_accepted" || x.kind === "sold") && R.sync) R.sync(); // sold listing / new ticket
      if (!quiet) toast((ICON[fresh[0].kind] || "🔔") + " " + esc(fresh[0].title) + (fresh.length > 1 ? " · +" + (fresh.length - 1) + " more" : ""));
    }
    paintBell();
    if ($("ibxList")) drawList();
    liveSheet(prevMY);
  } catch (_) { ERR = true; } finally { BUSY = false; }
}
// 9-dic (QA humana M5/M13): screens follow the other side by themselves. Every 30 s as before, but every 6 s while the bell is open
// or a listing sheet with your offer (or the offer sheet) is on screen, so a decline/accept shows up without touching anything.
let LASTP = 0;
const hot = () => !!($("ibxList") || ($("m") && $("m").classList.contains("on") && document.querySelector("#mBody [data-ofrx],#mBody [data-ofr]")));
function start() { if (TIMER) return; pull(true); TIMER = setInterval(() => { if (document.visibilityState === "visible" && (hot() ? Date.now() - LASTP > 5500 : Date.now() - LASTP > 29000)) pull(); }, 2000); }
// the open listing sheet shows your offer as it is NOW: if it was declined / expired / accepted / withdrawn elsewhere, redraw it and say so
function liveSheet(prev) {
  const b = $("mBody"), m = $("m"); if (!b || !m || !m.classList.contains("on")) return;
  const lid = b.dataset.lst; if (!lid || $("ofrAmt")) return; // never while typing an offer
  const was = prev.find(x => x.listing === lid), now = myOffer(lid);
  if ((was && was.id) === (now && now.id)) return;
  let msg = "";
  if (was && !now) { const it = ITEMS.find(x => x.offer && x.offer.id === was.id) || ITEMS.find(x => /^offer_/.test(x.kind) && x.link === "l:" + lid);
    const k = it ? it.kind : "", back = money(was.locked || was.amount);
    msg = k === "offer_accepted" ? "Your " + money(was.amount) + " offer was accepted · the ticket is in My tickets" : k === "offer_expired" ? "Your " + money(was.amount) + " offer expired · " + back + " is back in your wallet" : "Your " + money(was.amount) + " offer was declined · " + back + " is back in your wallet"; }
  try { window.openListing(lid); } catch (_) { return; }
  if (msg) { const n = document.createElement("div"); n.className = "lock"; n.id = "ofrLive"; n.setAttribute("role", "status"); n.style.cssText = "margin-top:10px;display:block;white-space:normal"; n.innerHTML = "<i class=i-info></i> " + esc(msg); const h = $("mBody").querySelector("h2") || $("mBody").firstChild; h && h.parentNode ? h.parentNode.insertBefore(n, h.nextSibling) : $("mBody").appendChild(n); }
}
function stop() { if (TIMER) clearInterval(TIMER); TIMER = null; ITEMS = []; MY = []; UNREAD = 0; ERR = false; paintBell(); }
window.DentroOffers = { locked: () => MY.reduce((a, o) => a + (+(o.locked || o.amount) || 0), 0), mine: () => MY.slice() }; // 9-dic M1: shown under the balance
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && on()) pull(); });
setInterval(() => { if (on() && !TIMER) start(); else if (!on() && (TIMER || MY.length || ITEMS.length)) stop(); }, 2000); // signed out: forget the last account's offers too
// 9-dic (Redox, feedback 03ff076d): one direct line per notification (title + age); tap it to see the details and the link.
// Accepting an offer always goes through a confirmation step with the amount and what happens next (no sale by mistake).
// notifications stored before 9-dic carry long titles: show them in the same short form as the new ones
const shortT = t => { let m = /^(.+?) offered (\$[\d.,]+) for your (.+?)( · QR)?( · .+)?$/.exec(t); if (m) return m[1] + " offers " + m[2] + " · " + m[3] + (m[4] ? " QR" : "");
  m = /^Sold at your accepted offer: (.+?)( · QR)?( · .+)?$/.exec(t); if (m) return "Sold · " + m[1] + (m[2] ? " QR" : ""); return t; };
const DONE = { declined: "Declined · the buyer got all their money back.", withdrawn: "The buyer withdrew it · their money went back to them.", expired: "Expired after 24\u00a0h · the buyer got their money back.", accepted: "Accepted · sold at this price.", withdrawing: "The buyer is withdrawing it." };
function itemH(x) {
  const o = x.offer, pend = o && o.status === "pending", op = OPEN.has(x.id);
  return '<div class="ibx' + (x.read ? "" : " new") + '"><span class="ic" aria-hidden="true">' + (ICON[x.kind] || "🔔") + '</span><div class="tx">' +
    '<button type="button" class="t1" data-ibexp="' + x.id + '" aria-expanded="' + op + '"><b>' + esc(shortT(x.title)) + '</b><span class="small mut">' + ago(x.at) + (o && !pend ? " · " + esc(o.status) : pend && o.expires_at ? " · " + left(o.expires_at) + " left" : "") + "</span></button>" +
    (op ? '<div class="more small mut">' + (o && !pend ? esc(DONE[o.status] || "This offer is closed") : x.body ? esc(x.body) : "") + (x.link ? ' <a href="#" data-ibgo="' + esc(x.link) + '">' + (x.link.startsWith("l:") ? "See listing" : "Open") + "</a>" : "") + "</div>" : "") +
    (pend ? '<div class="acts"><button class="btn" data-ibok="' + esc(o.id) + '">Accept ' + money(o.amount) + '</button><button class="btn sec" data-ibno="' + esc(o.id) + '">Decline</button></div>' : "") + "</div></div>";
}
// the confirmation step (accept or decline): what you sell, for how much, what you get and when, and that it can't be undone
function confH(c) {
  const x = ITEMS.find(i => i.offer && i.offer.id === c.id), o = x && x.offer; if (!o) return "";
  // 11-dic (Vacas): while «Yes, …» is being sent, say so and lock both buttons (the 5.5 s refresh redrew them active and Back let you start over → 2nd POST)
  const busy = DEC === o.id, dis = busy ? ' disabled aria-busy="true"' : "";
  const l = S.listings.find(i => i.id === o.listing), name = l ? title(l) : "your ticket";
  if (!c.accept) return '<div class="ibcf" role="group" aria-label="Decline offer"><h3 style="margin:0 0 6px">Decline ' + money(o.amount) + "?</h3>" +
    '<div class="small mut" style="white-space:normal">The buyer gets their money back. ' + esc(name) + " stays for sale.</div>" +
    '<div class="acts"><button class="btn" data-ibyes="' + esc(o.id) + '" data-acc="0"' + dis + ">" + (busy ? "Declining…" : "Yes, decline") + '</button><button class="btn sec" data-ibback="1"' + dis + '>Back</button></div></div>';
  return '<div class="ibcf" role="group" aria-label="Confirm sale"><h3 style="margin:0 0 6px">Sell for ' + money(o.amount) + "?</h3>" +
    '<div class="row"><span class="mut">Ticket</span><b style="text-align:right">' + esc(name) + "</b></div>" +
    (l ? '<div class="row"><span class="mut">Your price</span><span>' + money(l.price) + "</span></div>" : "") +
    '<div class="row"><span class="mut">Offer</span><b>' + money(o.amount) + "</b></div>" +
    (o.net ? '<div class="row"><span class="mut">You get</span><b>' + money(o.net) + "</b></div>" : "") +
    '<div class="small mut" style="white-space:normal;margin-top:8px">It\'s sold at once: the ticket goes to the buyer and you get paid 24\u00a0h after the event, unless they report a problem. This can\'t be undone.</div>' +
    '<div class="acts"><button class="btn" data-ibyes="' + esc(o.id) + '" data-acc="1"' + dis + ">" + (busy ? "Selling…" : "Yes, sell for " + money(o.amount)) + '</button><button class="btn sec" data-ibback="1"' + dis + '>Back</button></div></div>';
}
// 9-dic (Vacas): the buyer's pending offers (money locked in the escrow) on top of the bell, so they can be found and withdrawn
// without remembering which listing they were on
function myH(o) {
  const l = S.listings.find(x => x.id === o.listing), name = l ? title(l) : "Listing";
  return '<div class="ibx"><span class="ic" aria-hidden="true"><i class=i-lock></i></span><div class="tx">' +
    (l && !l.sold ? '<a href="#" data-ibgo="l:' + esc(o.listing) + '" style="color:inherit;text-decoration:none"><b>' + esc(name) + "</b></a>" : "<b>" + esc(name) + "</b>") +
    '<div class="small mut" style="white-space:normal">Your offer ' + money(o.amount) + " · " + money(o.locked || o.amount) + " locked" + (o.expires_at ? " · back to you in " + left(o.expires_at) + " if no answer" : "") + "</div>" +
    '<div class="acts"><button class="btn sec" data-ofrx="' + esc(o.id) + '"' + ' data-wd0="Withdraw · get ' + money(o.locked || o.amount) + ' back"' + (WD.has(o.id) ? ' disabled aria-busy="true">Giving your money back…' : ">Withdraw · get " + money(o.locked || o.amount) + " back") + "</button></div></div></div>";
}
function drawList() {
  const el = $("ibxList"); if (!el) return;
  const mine = MY.length ? '<div class="small mut" style="margin-top:4px"><b>Your offers</b> · money locked until the seller answers</div>' + MY.map(myH).join("") + (ITEMS.length ? '<div class="small mut" style="margin-top:14px"><b>Notifications</b></div>' : "") : "";
  if (CONF) { const h = confH(CONF); if (h) { const had = el.querySelector(".ibcf"); el.innerHTML = h; const b = el.querySelector("[data-ibyes]"); if (b && !had) b.focus(); return; } CONF = null; }
  el.innerHTML = mine + (ITEMS.length ? ITEMS.map(itemH).join("") : MY.length ? "" : ERR ? emptyH("alert", "Notifications didn't load", "Check your connection and try again.", '<button class="btn sec" data-ibretry="1">Try again</button>') : emptyH("bell", "Nothing yet", "Offers, sales and messages show up here.", "", 0));
}
function openInbox() {
  CONF = null;
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Notifications</h2><div id="ibxList"><div class="small mut"><i class="i-spin"></i> Loading…</div></div>');
  if (ITEMS.length || MY.length) drawList();
  Promise.resolve(pull(true)).then(() => {
    drawList();
    const top = ITEMS.length ? ITEMS[0].id : 0;
    // 12-dic (Vacas): closed the bell while it said «Loading…» → you haven't seen them, so they stay unread (the badge stays)
    const seen = $("ibxList") && $("m") && $("m").classList.contains("on");
    if (UNREAD && top && seen) R.call("/api/me", { method: "POST", auth: "need", body: { action: "inbox_read", upto: top } }).then(() => { UNREAD = 0; paintBell(); }).catch(() => {});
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
// 12-dic (Vacas): while «Selling…» / «Declining…» runs, ✕, a tap outside, Escape and Android Back closed Notifications as if it stopped,
// but the sale went on, and if it failed the reason was a toast over an empty screen. Now the sheet stays until it settles (real.js relLock).
async function decide(id, accept) {
  if (DEC) return; DEC = id; drawList(); if (R.relLock) R.relLock(true);
  try {
    const j = await R.call("/api/listings?offer=decide", { method: "POST", auth: "need", body: { offer_id: id, accept } });
    CONF = null; DEC = null;
    toast(accept ? "<i class=i-ok></i> Sold for " + money(j.price) : "Offer declined · money back to the buyer");
    if (accept && window.RealUI.sync) window.RealUI.sync();
    await pull(true); drawList();
  } catch (e) { toast(esc(MSG[e.message] || R.emsg(e))); DEC = null; CONF = null; drawList(); if (e.message === "offer_closed" || e.message === "offer_expired" || e.status === 404) pull(true); }
  finally { if (R.relLock) R.relLock(false); }
}
// ---- making an offer (listing sheet) · 8-dic (Redox, feedback 280de1d2): like OpenSea. The offer's money is locked in the escrow
// when you send it; if the seller accepts, it's a sale at once (ticket in My tickets); declined / 24 h without answer / withdrawn
// / listing sold to someone else -> everything comes back to your wallet.
const MSG = { offer_too_low: "Offers start at half the price", offer_at_price: "That's the full price · just tap Buy", offer_under_collateral: "The offer can't be lower than the seller's collateral", own_listing: "That's your own listing", listing_unavailable: "This listing isn't for sale anymore", offer_closed: "That offer was already answered", listing_reserved: "Someone is paying for it right now · try again in a few minutes",
  offer_pending: "You already have an offer on this listing · withdraw it first", offer_expired: "That offer expired · the money went back to the buyer", ticket_email_needed: "Add the email where you want the ticket", collateral_changed: "The seller's collateral changed · try again", offers_unavailable: "Offers aren't available here" };
Object.assign(R.ERR || {}, MSG);
const left = t => { const s = Math.max(0, (Date.parse(t) - Date.now()) / 1000); return s >= 3600 ? Math.floor(s / 3600) + " h" : Math.max(1, Math.ceil(s / 60)) + " min"; };
const money = n => { const x = Math.round(+n * 1000) / 1000; return "$" + (Number.isInteger(x) ? String(x) : x.toFixed(Math.round(x * 1000) % 10 ? 3 : 2)); };
const myOffer = id => MY.find(x => x.listing === id) || null;
function offerBox(id) {
  const o = myOffer(id); if (!o) return null;
  const x = document.createElement("div"); x.className = "lock"; x.id = "myOfr"; x.style.cssText = "margin-top:8px;display:block";
  x.innerHTML = '<div><i class=i-lock></i> <b>Your offer ' + money(o.amount) + "</b> · " + money(o.locked || o.amount) + " locked in the escrow</div>" +
    '<div class="small mut" style="white-space:normal">If the seller accepts it is yours at once. Otherwise it all comes back to your wallet' + (o.expires_at ? " in " + left(o.expires_at) : "") + ".</div>" +
    '<button class="btn sec" style="width:100%;margin-top:8px" data-ofrx="' + esc(o.id) + '">Withdraw offer · get ' + money(o.locked || o.amount) + " back</button>";
  return x;
}
const _openListing = window.openListing;
window.openListing = function (id) {
  const r = _openListing.apply(this, arguments);
  try {
    const l = S.listings.find(x => x.id === id), b = $("mBody");
    if (on() && l && l.real && !l.sold && l.seller !== ME && b && !b.querySelector("[data-ofr],#myOfr")) {
      const buy = b.querySelector("[data-buy]");
      // 8-dic (feedback 239e1520): "Make offer" sits right next to Buy in the sticky action row, same size, not under it
      // 8-dic (feedback 280de1d2): if you already have an offer locked on it, show it (+ Withdraw) instead of a second offer
      if (buy) { const row = buy.parentNode, box = offerBox(id);
        if (box) { // your locked offer: in the sticky row where "Make offer" goes (always visible) + the details under it
          const o = myOffer(id), x = document.createElement("button"); x.className = "btn sec ofrb"; x.dataset.ofrx = o.id; x.textContent = "Offer " + money(o.amount) + " · Withdraw"; x.setAttribute("aria-label", "Withdraw your " + money(o.amount) + " offer");
          if (row.classList.contains("acts2")) { buy.after(x); row.style.gridTemplateColumns = "1fr 1fr " + "48px ".repeat(Math.max(0, row.children.length - 2)).trim(); }
          row.parentNode.insertBefore(box, row.nextSibling);
        } else if (N.offers !== false) { const x = document.createElement("button"); x.className = "btn sec ofrb"; x.dataset.ofr = id; x.textContent = "Make offer"; x.setAttribute("aria-label", "Make an offer");
          if (row.classList.contains("acts2")) { buy.after(x); row.style.gridTemplateColumns = "1fr 1fr " + "48px ".repeat(Math.max(0, row.children.length - 2)).trim(); }
          else { x.style.cssText = "width:100%;margin-top:8px"; row.parentNode.insertBefore(x, row.nextSibling); } } }
    }
  } catch (_) {}
  return r;
};
const feeOf = a => Math.floor(a * 0.025 * 1e6) / 1e6; // buyer fee 2.5 % (as the escrow computes it)
const r2 = n => Math.round(n * 100) / 100;
const range = l => { const c = l.coll && +l.coll.usdc > 0 ? +l.coll.usdc : 0; return { lo: Math.max(1, r2(l.price / 2), c), hi: r2(l.price - 0.01), c }; };
// 11-dic (Vacas, 🔁 #330): "1.200" (European thousands) read as $1.20 here too -> the same hint as the Sell price (decErr in app.js)
const decHint = v => (typeof decErr === "function" ? decErr(v) : "");
const rangeErr = (l, a) => { const { lo, hi, c } = range(l); a = r2(a);
  if (lo > hi) return "Offers aren't possible on this price · tap Buy";
  if (!(a > 0)) return "Enter an amount";
  if (a >= l.price) return "That's the full price · just tap Buy";
  if (a < lo) return lo === c && c > r2(l.price / 2) ? "The seller's collateral is " + money(c) + " · offers start there" : "Offers start at " + money(lo) + " (half the price)";
  return ""; };
function openOffer(id) {
  const l = S.listings.find(x => x.id === id); if (!l) return;
  // 9-dic (Vacas): the same range the API checks (api/_offers.js make): from half the price (and the seller's collateral) to
  // under the price. The old default (round 90 %) equalled the price on listings up to $5 -> "That's the full price" on send.
  const { lo, hi } = range(l), def = Math.min(hi, Math.max(lo, Math.round(l.price * 0.9) < l.price ? Math.round(l.price * 0.9) : r2(l.price * 0.9)));
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Make an offer</h2>' +
    '<div class="small mut" style="white-space:normal">Price now ' + money(l.price) + '. Your offer is locked in the Dentro escrow when you send it. If the seller accepts, the ticket is yours at your price. If they decline, don\'t answer within 24\u00a0h, or you withdraw it, you get it all back.</div>' +
    (lo <= hi ? '<div id="ofrRule" class="small" style="margin-top:10px;font-weight:600">Offer between ' + money(lo) + " and " + money(hi) + "</div>" : "") +
    '<label for="ofrAmt">Your offer ($)</label><input id="ofrAmt" type="text" autocomplete="off" inputmode="decimal" min="' + lo + '" max="' + hi + '" step="0.01" value="' + def + '" enterkeyhint="done" aria-describedby="ofrRule ofrTot ofrErr">' +
    '<div id="ofrTot" class="small mut" style="margin-top:6px"></div>' + (+N.network_fee > 0 ? '<div id="ofrNet" class="small mut">The ' + money(+N.network_fee) + " network charge is only taken if the seller accepts.</div>" : "") + '<div id="ofrMail"></div>' +
    '<div id="ofrErr" class="small" role="alert" style="color:#f87171;margin-top:10px;white-space:normal;min-height:0"></div><button class="btn" style="width:100%;margin-top:8px" data-ofrgo="' + esc(id) + '">Lock and send offer</button>');
  // 9-dic (Redox): the $0.05 network charge is locked with the offer and charged ONLY if the seller accepts (back otherwise)
  const nf = +N.network_fee || 0;
  const upd = () => { const i = $("ofrAmt") || {}, raw = String(i.value || "").trim(), a = +raw, t = $("ofrTot"), go = document.querySelector("[data-ofrgo]"), why = lo > hi ? rangeErr(l, a) : i.validity && i.validity.badInput ? "Type a number, like " + money(lo) : raw === "" ? "Type your offer" : decHint(raw) ? decHint(raw) : !Number.isFinite(a) ? "Type a number, like " + money(lo) : rangeErr(l, a), er = $("ofrErr");
    // 11-dic (Vacas): while the offer is being sent (aria-busy), typing must not re-enable Send -> a 2nd tap = a 2nd offer
    if (go) go.disabled = !!why || go.getAttribute("aria-busy") === "true"; if (er) er.textContent = why ? why : "";
    // 9-dic (Vacas): the reason is shown once, above the button (the range is already on top); the line under the field only shows the amount to lock
    if (t) { t.hidden = !!why; t.textContent = why ? "" : "You lock " + money(r2(a) + feeOf(r2(a)) + nf) + " now (offer + 2.5% fee" + (nf ? " + " + money(nf) + " network" : "") + ") · " + (N.network === "devnet" ? "test USDC" : "USDC"); } };
  $("ofrAmt").addEventListener("input", upd); upd();
}
const ofrErr = t => { const e = $("ofrErr"); if (e) e.textContent = t; else toast(esc(t)); }; // 9-dic M4: the reason stays next to the button
async function sendOffer(id, btn) {
  const raw = String(($("ofrAmt") || {}).value || "").trim(), l = S.listings.find(x => x.id === id), a = r2(+raw), why = decHint(raw) || (l ? rangeErr(l, a) : (a >= 1 ? "" : "Type your offer")); if (why) return ofrErr(why);
  ofrErr("");
  const mail = $("ofrEmail"), body = { id, amount: a }, DF = window.DentroFlows || {};
  // 16-dic (Vacas): same cleaning and API rule as Buy (flows.js cleanMail/okMail): «mailto:…», «Ana <…>» or a hidden zero-width space no longer reach the server
  if (mail) { body.ticket_email = DF.cleanMail ? DF.cleanMail(mail.value) : mail.value.trim(); if (body.ticket_email !== mail.value && !mail.readOnly) mail.value = body.ticket_email; }
  // 11-dic (Vacas): "ana@gmail" went to the server and came back as "Add the email…" although there was one -> check it here, like Buy (flows.js okMail)
  if (mail) { const ok = DF.okMail ? DF.okMail(body.ticket_email) : /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/.test(body.ticket_email); mail.setAttribute("aria-invalid", ok ? "false" : "true"); if (!ok) { mail.focus(); return ofrErr(body.ticket_email ? "That email doesn't look right" : MSG.ticket_email_needed); } }
  // 11-dic (Vacas): amount and email are locked while it runs, so what you see is what gets locked in the escrow
  // 11-dic (Vacas): ✕, a tap outside, Escape and Android Back closed the sheet mid-way as if it cancelled, but the offer was still locked in the
  // escrow, and if it failed the reason was only a toast. Now the sheet stays until it settles (same lock as «Pay the seller?», real.js relLock).
  const lock = on => { btn.disabled = on; btn.setAttribute("aria-busy", on ? "true" : "false"); ["ofrAmt", "ofrEmail"].forEach(k => { const f = $(k); if (f) f.readOnly = on; }); if (R.relLock) R.relLock(on); };
  lock(true); const label = btn.textContent;
  let oid = null;
  try {
    btn.textContent = "Preparing…";
    const j = await R.call("/api/listings?offer=1", { method: "POST", auth: "need", body });
    oid = j.order.id;
    btn.textContent = "Approve in your Dentro wallet…";
    let signed;
    try { signed = await R.signTx(j.tx, j.sign_with, { op: "offer", price: a }); }
    catch (e) { await R.call("/api/orders?action=cancel", { method: "POST", body: { id: oid }, auth: "need" }).catch(() => {}); throw e; }
    btn.textContent = "Locking " + money(j.order.total) + " in the escrow…";
    const st = await R.submit(oid, signed);
    if (st === "failed") throw new Error("tx_failed");
    lock(false); closeM(); toast("<i class=i-ok></i> Offer sent · " + money(j.order.total) + " locked until the seller answers");
    await pull(true); if (R.balSoon) R.balSoon();
  } catch (e) {
    lock(false); btn.textContent = label;
    if (e.message === "ticket_email_needed" && !$("ofrEmail")) { $("ofrMail").innerHTML = '<label for="ofrEmail">Email for the ticket (the seller transfers it there)</label><input id="ofrEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-describedby="ofrErr">'; $("ofrEmail").focus(); }
    ofrErr(MSG[e.message] || R.emsg(e));
  }
}
async function withdrawOffer(id, btn) {
  const o = MY.find(x => x.id === id);
  if (o && !confirm("Withdraw your " + money(o.amount) + " offer? " + money(o.locked || o.amount) + " comes back to your wallet now.")) return;
  // 11-dic (Vacas): every Withdraw button of this offer (listing row + box, or the bell list that the 6 s refresh redraws) stays
  // locked while it runs -> a 2nd tap can't send a 2nd withdraw and come back as "already answered"
  if (WD.has(id)) return; WD.add(id);
  const bs = () => document.querySelectorAll('[data-ofrx="' + CSS.escape(id) + '"]'), lk = on => bs().forEach(b => { if (!b.dataset.wd0) b.dataset.wd0 = b.textContent; b.disabled = on; b.setAttribute("aria-busy", on ? "true" : "false"); b.textContent = on ? "Giving your money back…" : b.dataset.wd0; });
  // 11-dic (Vacas): withdrawing moves the locked money even if the listing/inbox sheet is closed mid-request. Keep the sheet
  // open so it cannot look cancelled, and so a failure remains visible in its original context.
  lk(true); if (R.relLock) R.relLock(true);
  try {
    const j = await R.call("/api/listings?offer=withdraw", { method: "POST", auth: "need", body: { offer_id: id } });
    WD.delete(id); if (R.relLock) R.relLock(false); toast("<i class=i-ok></i> Offer withdrawn · " + money(j.offer.refunded || 0) + " back in your wallet");
    MY = MY.filter(x => x.id !== id);
    if ($("ibxList")) drawList(); else closeM(); // from the bell: stay in the list; from the listing: close it
    await pull(true); if (R.balSoon) R.balSoon();
  } catch (e) {
    WD.delete(id); lk(false); if (R.relLock) R.relLock(false); // 9-dic M5: the button always comes back
    const gone = e.message === "offer_closed" || e.message === "offer_expired" || e.status === 404;
    toast(esc(gone ? "That offer was already answered · check your wallet, the money is back if it wasn't accepted" : MSG[e.message] || R.emsg(e)));
    if (gone) { const prev = MY; MY = MY.filter(x => x.id !== id); if ($("ibxList")) drawList(); else liveSheet(prev); pull(true); if (R.balSoon) R.balSoon(); }
  }
}
document.addEventListener("click", e => {
  const t = e.target.closest("[data-bell],[data-ibgo],[data-ibok],[data-ibno],[data-ibexp],[data-ibyes],[data-ibback],[data-ibretry],[data-ofr],[data-ofrgo],[data-ofrx]"); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  const d = t.dataset;
  if (d.bell || d.ibretry) return openInbox();
  if (d.ibgo) return go(d.ibgo);
  if (d.ibexp) { const k = +d.ibexp; OPEN.has(k) ? OPEN.delete(k) : OPEN.add(k); return drawList(); }
  if (d.ibok) { CONF = { id: d.ibok, accept: true }; return drawList(); } // 9-dic: never sells on the first tap
  if (d.ibno) { CONF = { id: d.ibno, accept: false }; return drawList(); }
  if (DEC && (d.ibok || d.ibno || d.ibback || d.ibyes)) return; // one answer at a time
  if (d.ibback) { CONF = null; return drawList(); }
  if (d.ibyes) return decide(d.ibyes, d.acc === "1");
  if (d.ofr) return openOffer(d.ofr);
  if (d.ofrgo) return sendOffer(d.ofrgo, t);
  if (d.ofrx) return WD.has(d.ofrx) ? undefined : withdrawOffer(d.ofrx, t);
}, true);
// 9-dic (Vacas): pending offers other people made on one of my listings (their money is locked), so removing it can say so
const pendingOn = id => ITEMS.filter(x => x.kind === "offer" && x.offer && x.offer.status === "pending" && x.offer.listing === id).map(x => x.offer);
// Offer sheet: the phone keyboard's "Done" closes the keyboard so the total and the Send button show again; it never sends by itself
document.addEventListener("keydown", e => { const t = e.target; if (e.key === "Enter" && !e.isComposing && t && (t.id === "ofrAmt" || t.id === "ofrEmail")) { e.preventDefault(); t.blur(); } });
// 12-dic (Vacas, devolución #445): after "That email doesn't look right" the red line and aria-invalid stayed while you fixed it -> typing clears them (like lprice.js, rRepTxt, rName)
document.addEventListener("input", e => { const t = e.target; if (!t || t.id !== "ofrEmail") return; const x = $("ofrErr"); if (t.getAttribute("aria-invalid") === "true") t.removeAttribute("aria-invalid"); if (x && (x.textContent === "That email doesn't look right" || x.textContent === MSG.ticket_email_needed)) x.textContent = ""; });
window.SidesInbox = { pull, open: openInbox, pendingOn };
})();
