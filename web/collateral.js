/* Dentro · optional seller collateral (Redox, 5-Dec-2026). Loaded last. Server: api/_collateral.js; program: post_bond /
   withdraw_bond / lock_bond in the escrow (devnet). Only when /api/config says collateral:true (test app, SIDES_COLLATERAL=1).
   - Sell: "Add collateral (optional)" with 25 % / 50 % / 100 % of the price or any amount; after publishing, the seller signs
     once in their Dentro wallet and the USDC is locked ON-CHAIN in the escrow program (not with Dentro).
   - Market: badge "🛡️ Collateral X USDC" on the card and in the detail; filter "With collateral" and sort "Collateral first".
   - Sales: the state of each listing's / sale's collateral; take it back while unsold; removing the listing returns it.
   - Buyer: shown before paying and on the order; if Dentro decides for the buyer, they get it on top of the refund. */
(() => {
"use strict";
const R = window.RealUI, N = window.SIDES_NET || {};
if (!R || !N.collateral) return;
const esc = R.esc, call = R.call;
const TOB = +N.collateral_to_buyer_pct >= 0 ? +N.collateral_to_buyer_pct : 50;
const MINC = +N.collateral_min > 0 ? +N.collateral_min : 5; // 5-dic 22:00 (Redox): 5 USDC .. the ticket price
const money = n => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const UNIT = window.NET && NET.test === false ? "USDC" : "test USDC";
Object.assign(R.ERR, {
  bad_collateral: "Collateral must be at least " + MINC + " USDC and no more than the ticket price",
  collateral_price_too_low: "Collateral needs a ticket price of at least " + MINC + " USDC",
  collateral_exists: "This listing already has collateral",
  collateral_not_needed: "No collateral needed · Dentro receives this ticket on Luma",
  collateral_changed: "The seller's collateral changed just now · check the listing again",
  listing_not_live: "Collateral can only be added to a listing that is for sale",
  listing_reserved: "Someone is paying for this listing right now · try again in a few minutes",
  no_collateral: "This listing has no collateral to take back",
  nothing_to_submit: "That collateral request expired · try again",
});
const CSS = document.createElement("style");
CSS.textContent = ".tag.coll{background:rgba(34,197,94,.14);color:#4ade80;white-space:nowrap}#sColl{border:1px solid var(--bd);border-radius:14px;padding:12px 14px;margin:10px 0;text-align:left}"
  + "#sColl .ck{display:flex;gap:10px;align-items:center;font-weight:700;cursor:pointer}#sColl .ck input{width:20px;height:20px;flex:none;margin:0}#sColl .opts{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 6px}"
  + "#sColl .opts button{flex:1 1 0;min-width:64px}#sColl .opts button.on{outline:2px solid var(--acc)}#sColl ul{margin:8px 0 0;padding-left:18px;line-height:1.45}#sCollAmt{width:100%}"
  + ".collbox{margin-top:10px;padding:10px 12px;border-radius:12px;border:1px solid rgba(34,197,94,.35);background:rgba(34,197,94,.07);font-size:13px;line-height:1.45}.collbox b{color:#4ade80}"
  + ".collst{margin-top:4px;font-size:12px;color:#4ade80}.collst.off{color:var(--mut)}";
document.head.appendChild(CSS);

// ------------------------------------------------------------------------------------------------------------ Sell
const ST = { on: false, pct: 50, amt: "" };
const curNow = () => ($("sCur") && $("sCur").value) || "";
const noRate = () => { const cur = curNow(); return !!(cur && cur !== "USD" && window.PayAny && PayAny.toUsdc && PayAny.toUsdc(1, cur) === null); }; // EUR/AED/GBP before the live rate loads (or offline)
const priceNow = () => { const p = +(($("sPrice") || {}).value || 0); if (!(p > 0) || noRate()) return 0; const cur = curNow(); return cur && window.PayAny && PayAny.toUsdc ? (PayAny.toUsdc(p, cur) || p) : p; }; // never the unconverted EUR/AED/GBP figure as if it were USDC
const sugg = pct => Math.round(priceNow() * pct) / 100;
const okAmt = (a, p) => a >= MINC && a <= p + 1e-9; // 5 USDC .. the ticket price (the server and the program check it too)
function lumaTransfer() { const L = window.DentroLuma && window.DentroLuma.state && window.DentroLuma.state(); return !(typeof sKind !== "undefined" && sKind === "qr") && !!L && L.st === "ok" && L.flow === "platform"; }
// 11-dic (Vacas): what's wrong with the collateral the seller asked for, or "" · R.publish stops on it instead of publishing without collateral
function collBad() {
  if (!ST.on || lumaTransfer() || noRate()) return "";
  const p = priceNow(); if (!p) return "";
  if (p < MINC) return "Collateral needs a ticket price of at least " + MINC + " USDC · raise the price or untick collateral";
  if (ST.pct) return "";
  const v = String(ST.amt).trim(); if (v === "") return "Enter the collateral amount, or untick collateral";
  return amtBad(v, p);
}
// 11-dic (Vacas): same rules for a typed amount on Sell and in «Add collateral» from Sales
function amtBad(v, p) {
  if (/[.,]\d{3,}$/.test(v)) return "Use at most 2 decimals";
  if (!Number.isFinite(+v)) return "Type a number, like " + MINC;
  return okAmt(+v, p) ? "" : "Between " + MINC + " and " + money(p) + " " + UNIT + " (the ticket price).";
}
window.DentroCollPaint = () => paint();
// 12-dic (Vacas, #484): while «Publishing…» runs (real.js pubLock) the box, 25/50/100 %/Other and the amount lock too: afterPublish reads amount() after the POST,
// so changing it mid-publish locked a different amount than the one you saw when you tapped Publish
const PL = () => !!(window.DentroPubLk && DentroPubLk());
function lockBox(v) {
  const b = $("sColl"); if (!b) return; if (v) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy");
  b.querySelectorAll("input,button").forEach(f => { if (v) { if (!f.disabled) { f.disabled = true; f.dataset.pblk = "1"; } } else if (f.dataset.pblk) { f.disabled = false; delete f.dataset.pblk; } });
}
window.DentroCollLock = lockBox;
function amount() { if (!ST.on || lumaTransfer()) return 0; const p = priceNow(), a = Math.round((ST.pct ? sugg(ST.pct) : +ST.amt) * 100) / 100; return okAmt(a, p) ? a : 0; }
function boxH() {
  const a = amount(), p = priceNow(), bad = ST.amt !== "" || ST.tried ? collBad() : "";
  let h = '<label class="ck"><input type="checkbox" id="sCollOn"' + (ST.on ? " checked" : "") + '> 🛡️ Add collateral <span class="small mut" style="font-weight:400">(optional)</span></label>'
    + '<div class="small mut" style="margin-top:4px">Lock some ' + UNIT + " from your Dentro wallet so buyers can trust your ticket is real. Never required.</div>";
  if (!ST.on) return h;
  // 12-dic (Vacas): after 20 s without the rate (offline, /api/pay?rates failed) say so instead of «Loading…» forever; paint() keeps checking
  if (noRate()) return h + '<div class="small mut" id="sCollWait" style="margin-top:8px">' + (ST.tries > 40 ? "Couldn't load the live " + esc(curNow()) + " rate yet · Dentro keeps trying. You can also publish without collateral and add it later from Sales." : "Loading the live " + esc(curNow()) + " rate to work out the collateral in USDC…") + "</div>";
  if (p && p < MINC) return h + '<div class="small" role="alert" id="sCollLow" style="color:var(--warn,#f59e0b);margin-top:8px">Collateral needs a ticket price of at least ' + MINC + " USDC.</div>";
  if (ST.pct && p && sugg(ST.pct) < MINC) ST.pct = [50, 100].find(x => sugg(x) >= MINC) || 100;
  h += '<div class="opts" role="group" aria-label="Collateral amount">' + [25, 50, 100].map(x => { const off = p && sugg(x) < MINC; return '<button type="button" class="btn sec' + (ST.pct === x ? " on" : "") + '" data-collpct="' + x + '" aria-pressed="' + (ST.pct === x) + '"' + (off ? ' disabled title="Less than ' + MINC + ' USDC"' : "") + ">" + x + "%" + (p ? '<br><span class="small">' + money(sugg(x)) + "</span>" : "") + "</button>"; }).join("")
    + '<button type="button" class="btn sec' + (!ST.pct ? " on" : "") + '" data-collpct="0" aria-pressed="' + !ST.pct + '">Other</button></div>';
  if (!ST.pct) h += '<label for="sCollAmt" class="small">Amount (' + UNIT + ', ' + MINC + ' to ' + (p ? money(p) : "the ticket price") + ')</label><input id="sCollAmt" type="text" autocomplete="off" inputmode="decimal" enterkeyhint="done" min="' + MINC + '" max="' + (p ? Math.round(p * 100) / 100 : 10000) + '" step="0.01" value="' + esc(String(ST.amt)) + '" placeholder="' + MINC + ' to ' + (p ? money(p) : "price") + '"' + (bad ? ' aria-invalid="true" aria-describedby="sCollBad"' : "") + ">"
    + (bad ? '<div class="small" role="alert" id="sCollBad" style="color:var(--warn,#f59e0b)">' + esc(bad) + "</div>" : "");
  h += '<ul class="small"><li><b>' + (a ? money(a) + " " + UNIT : "This amount") + "</b> stays locked on-chain in Dentro's escrow program, not in a Dentro wallet.</li>"
    + "<li>It comes back to you when the sale completes with no problem, or if you remove the listing.</li>"
    + "<li>If Dentro decides the ticket was fake or didn't work, the buyer gets " + (TOB >= 100 ? "it" : TOB + "% of it") + " on top of their refund" + (TOB < 100 ? " and the rest comes back to you" : "") + ".</li>"
    + "<li>After publishing you approve it once in your Dentro wallet.</li></ul>";
  if (S.user && S.user.bal !== undefined && a && S.user.bal < a) h += '<div class="small" role="alert" style="color:var(--warn,#f59e0b);margin-top:6px">Your wallet has ' + money(S.user.bal || 0) + " " + UNIT + (window.NET && NET.test ? " · get free test money in Account" : "") + "</div>";
  return h;
}
function paint() {
  if (!S.real || !S.user || !$("sPayTo")) return;
  let b = $("sColl"); if (!b) { (($("sNoteWrap") || $("sPayTo"))).insertAdjacentHTML("beforebegin", '<div id="sColl" aria-live="polite"></div>'); b = $("sColl"); }
  // 10-dic (Redox, feedback 230ba61b): a ticket transferred to Dentro on Luma needs no collateral (Dentro sees it in its Luma account: it's legit)
  if (lumaTransfer()) { ST.on = false; b.innerHTML = '<div class="small mut" id="sCollNo"><i class=i-ok></i> No collateral needed · Dentro receives this ticket on Luma and checks it before it goes on sale.</div>'; return; }
  if (ST.on && noRate()) ST.tries = (ST.tries || 0) + 1; else if (!noRate()) ST.tries = 0;
  b.innerHTML = boxH();
  if (PL()) lockBox(true); // 12-dic (Vacas, #484): a repaint during «Publishing…» keeps the collateral locked
  // repaint once the rate arrives (pay.js loads it async); after 20 s check every 3 s without repainting (keeps focus): pay.js retries every 60 s
  clearTimeout(ST.rt); if (ST.on && noRate()) ST.rt = ST.tries <= 40 ? setTimeout(paint, 500) : setTimeout(function wait() { if (!$("sCollWait")) return; if (noRate()) ST.rt = setTimeout(wait, 3000); else paint(); }, 3000);
}
const _rs = window.renderSell;
window.renderSell = function () { _rs.apply(this, arguments); setTimeout(paint, 0); };
document.addEventListener("change", e => { if (!e.target) return; if (e.target.id === "sCollOn") { if (PL()) { e.target.checked = ST.on; return; } ST.on = e.target.checked; ST.tried = false; paint(); } else if (e.target.id === "sCur" && ST.on) paint(); }); // the currency changes the price in USDC: suggested amounts, 5 USDC floor and the max follow it
// 12-dic (Vacas): after the 0.4 s repaint the focus goes back to the amount only if it was still there; tapping Price or Note in that time pulled the keyboard back here
document.addEventListener("input", e => { if (!e.target) return; if (e.target.id === "sCollAmt") { if (PL()) { e.target.value = ST.amt; return; } ST.amt = e.target.value; clearTimeout(ST.t); ST.t = setTimeout(() => { const f = $("sCollAmt"), was = !!f && document.activeElement === f, pos = f ? f.selectionStart : 0; paint(); const g = $("sCollAmt"); if (was && g && document.activeElement !== g) { g.focus(); try { g.setSelectionRange(pos, pos); } catch (_) {} } }, 400); } else if (e.target.id === "sPrice" && ST.on) { const f = document.activeElement; paint(); if (f && f.id === "sPrice") f.focus(); } });
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-collpct],[data-colladd],[data-collback]"); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  if (t.dataset.collpct !== undefined) { if (PL()) return; ST.pct = +t.dataset.collpct; paint(); if (!ST.pct && $("sCollAmt")) $("sCollAmt").focus(); return; }
  if (t.dataset.colladd) return addLater(t.dataset.colladd, t);
  if (t.dataset.collback) return takeBack(t.dataset.collback, t);
}, true);

const pub0 = R.publish;
R.publish = async function () {
  const er = collBad(); if (!er) return pub0.apply(this, arguments);
  ST.tried = true;
  paint(); const i = $("sCollAmt") || $("sCollOn"); if (i) { i.scrollIntoView({ block: "center" }); i.focus({ preventScroll: true }); }
  toast(er);
};

async function lock(lid, amt) {
  toast("Locking " + money(amt) + " " + UNIT + " of collateral · approve in your Dentro wallet…");
  const j = await call("/api/listings?collateral=prepare", { method: "POST", body: { id: lid, amount: amt }, auth: "need" });
  const signed = await R.signTx(j.tx, j.sign_with, { op: "collateral", amount: amt });
  return call("/api/listings?collateral=submit", { method: "POST", body: { id: lid, tx: signed }, auth: "need" });
}
const collErr = e => e && e.message === "insufficient_funds" && e.j ? "Not enough " + UNIT + " for the collateral (you have " + money(e.j.have || 0) + ")" : R.emsg(e);
// called by R.publish (real.js) right after the listing is created; never throws (the listing is published anyway)
async function afterPublish(listing) {
  const a = amount(); if (!listing || !listing.id) return;
  if (!a) { if (ST.on) { toast("Published without collateral · " + (noRate() ? "the live " + curNow() + " rate didn't load" : "the amount wasn't valid") + " · you can add it from Sales"); ST.on = false; ST.pct = 50; ST.amt = ""; } return; }
  try { const r = await lock(listing.id, a); toast("🛡️ Collateral " + money(a) + " " + UNIT + (r.state === "locked" ? " locked · buyers see it on your listing" : " sent · confirming on-chain")); }
  catch (e) { toast("Published, but the collateral wasn't locked · " + collErr(e) + " · you can add it from Sales"); }
  finally { ST.on = false; ST.pct = 50; ST.amt = ""; }
}
// 11-dic (Vacas): while «Locking…»/«Returning…» ran, ✕, a tap outside, Escape and Android Back closed the sheet as if it cancelled (the collateral
// moved anyway), «Change price»/«Remove listing» stayed live and a failure was only a toast → same sheet lock as «Pay the seller?» (real.js),
// the other buttons of the sheet wait, and the reason stays under the collateral box
function sheetLock(btn, on, txt) {
  if (R.relLock) R.relLock(on);
  document.querySelectorAll(on ? "#m button:not([disabled]):not([data-close])" : "#m [data-cllk]").forEach(b => { if (b === btn) return; b.disabled = on; if (on) b.dataset.cllk = "1"; else delete b.dataset.cllk; });
  if (!btn) return;
  btn.disabled = on; if (on) btn.setAttribute("aria-busy", "true"); else btn.removeAttribute("aria-busy");
  if (txt) btn.textContent = txt;
  if (on) { const x = btn.parentNode && btn.parentNode.querySelector(".collerr"); if (x) x.remove(); }
}
// 12-dic (Vacas, 🔁 #492 C-12/C-34): R.sync (every 20 s, and when you come back from approving in the wallet) redraws «My listing»; the new
// buttons came back live mid-operation (Remove listing, a 2nd Take it back) and the error went to a toast → while COLL is set the lock is put back
// on every redraw, and the end/error targets the button that is on screen now, not the one tapped
let COLL = null;
const collBtn = () => COLL && [...document.querySelectorAll("#m [" + COLL.sel + "]")].find(b => b.getAttribute(COLL.sel) === COLL.lid);
new MutationObserver(() => { if (!COLL) return; const b = collBtn(); if ((b && b.getAttribute("aria-busy") !== "true") || document.querySelector("#m button:not([disabled]):not([data-close])") || document.querySelector("#m [data-close]:not([aria-disabled])")) sheetLock(b, true, COLL.txt); }).observe($("m"), { childList: true, subtree: true });
function collStart(lid, sel, btn, txt) { COLL = { lid, sel, txt }; sheetLock(btn, true, txt); }
function collEnd(label) { const b = collBtn() || null; COLL = null; sheetLock(b, false, label); return b; }
function boxErr(btn, msg) {
  const box = btn && btn.isConnected && btn.parentNode; if (!box) return toast(msg);
  let x = box.querySelector(".collerr"); if (!x) { x = document.createElement("div"); x.className = "small collerr"; x.setAttribute("role", "alert"); x.style.cssText = "color:#f87171;margin-top:8px;white-space:normal"; box.appendChild(x); }
  x.textContent = msg;
}
// 11-dic (Vacas): the button stayed live while prepare + sign + submit ran, so a second tap opened another prompt and could lock collateral twice → one lock at a time
let ADDING = false;
async function addLater(lid, btn) {
  if (ADDING || COLL || (btn && btn.disabled)) return;
  const l = S.listings.find(x => x.id === lid); if (!l) return;
  if (!(+l.price >= MINC)) return toast(R.ERR.collateral_price_too_low);
  const sg = [25, 50, 100].map(x => Math.round(l.price * x) / 100).filter(x => x >= MINC);
  // 11-dic (Vacas): a wrong amount asks again saying why, with what was typed, instead of closing on a toast
  let s = String(sg[0] || MINC), why = ""; // no thousands comma: "1,250" would read as 1.25
  for (;;) {
    s = prompt((why ? "\u26a0\ufe0f " + (s ? "\"" + s + "\" · " : "") + why + "\n\n" : "") + "Collateral to lock for this listing (" + UNIT + ", " + MINC + " to " + money(l.price) + "). Suggested: " + sg.map(money).join(" / "), s);
    if (s === null) return; s = String(s).trim();
    why = s === "" ? "Enter an amount, like " + MINC : amtBad(s.replace(",", "."), +l.price); if (!why) break; // "12,5" is fine here
  }
  const a = Math.round(+s.replace(",", ".") * 100) / 100;
  const label = btn ? btn.textContent : ""; ADDING = true; collStart(lid, "data-colladd", btn, "Locking…");
  try { const r = await lock(lid, a); collEnd(label); toast("🛡️ Collateral " + money(a) + " " + UNIT + (r.state === "locked" ? " locked" : " sent · confirming")); closeM(); await R.sync(); }
  catch (e) { boxErr(collEnd(label), collErr(e)); }
  finally { ADDING = false; }
}
let TAKING = false; // 12-dic (Vacas, 🔁 #492): like ADDING, one return at a time even if the sheet was redrawn under the tap
async function takeBack(lid, btn) {
  if (TAKING || COLL || (btn && btn.disabled)) return;
  if (!confirm("Take your collateral back? Your listing stays for sale without the 🛡️ badge.")) return;
  const label = btn && btn.textContent; TAKING = true; collStart(lid, "data-collback", btn, "Returning…"); // 11-dic (Vacas): it only greyed out, no sign it was working
  try { const j = await call("/api/listings?collateral=withdraw", { method: "POST", body: { id: lid }, auth: "need" }); collEnd(label); toast(j.collateral && j.collateral.state === "returned" ? "Collateral back in your wallet" : "Returning your collateral · confirming"); closeM(); await R.sync(); }
  catch (e) { boxErr(collEnd(label), collErr(e)); }
  finally { TAKING = false; }
}

// ------------------------------------------------------------------------------------------------------------ Market
const has = l => !!(l && l.coll && +l.coll.usdc > 0 && (!l.coll.state || ["locked", "in_order"].includes(l.coll.state)));
const badge = l => '<span class="tag coll" title="The seller locked this on-chain as a guarantee">🛡️ Collateral ' + money(l.coll.usdc) + " " + (UNIT === "USDC" ? "USDC" : "USDC") + "</span>";
const _card = window.cardHtml;
window.cardHtml = function (l) {
  let h = _card.apply(this, arguments);
  if (!has(l)) return h; // visitors too (visitor.js carries l.coll from the public listing)
  // 8-dic (feedback 8de88364): collateral on its own line under the Verified / QR tag, so the two never squeeze each other
  return /<div class="meta">/.test(h) ? h.replace(/(<div class="meta">[\s\S]*?<\/div>)/, '$1<div class="collrow">' + badge(l) + "</div>") : h.replace(/(<div class="ttl"><h3>[\s\S]*?<\/h3>)/, "$1<div>" + badge(l) + "</div>");
};
const whyH = l => { const pct = l.coll.to_buyer_pct === undefined ? TOB : l.coll.to_buyer_pct;
  return '<div class="collbox" id="collInfo"><b>🛡️ The seller locked ' + money(l.coll.usdc) + " " + UNIT + " as collateral.</b> It sits in Dentro's escrow program on-chain. If Dentro decides the ticket was fake or didn't work, you get "
  + (pct >= 100 ? "it" : pct + "% of it") + " on top of your refund" + (pct < 100 ? " (the rest goes back to the seller)" : "") + "; otherwise it all goes back to the seller.</div>"; };
function ownH(l) {
  const c = l.coll && Object.assign({ state: "locked" }, l.coll); // the public copy of the listing has no state: it is shown, so it is locked
  if (!c) return l.sold || l.gone || l.review || (l.kind === "transfer" && l.luma && l.luma.transfer) ? "" : '<div class="collbox" style="border-color:var(--bd);background:none"><b style="color:inherit">🛡️ No collateral</b> · add some so buyers trust your ticket more (optional).<button class="btn sec" style="width:100%;margin-top:8px" data-colladd="' + esc(l.id) + '">Add collateral</button></div>';
  let h = '<div class="collbox"><b>🛡️ Collateral ' + money(c.usdc) + " " + UNIT + "</b> · " + esc(stTxt(c)) + (c.url ? ' · <a href="' + esc(c.url) + '" target="_blank" rel="noopener">on-chain <i class=i-ext></i></a>' : "");
  if (c.state === "locked") h += '<button class="btn sec" style="width:100%;margin-top:8px" data-collback="' + esc(l.id) + '">Take it back</button>';
  if (["returned", "gone"].includes(c.state) && !l.sold && !l.gone) h += '<button class="btn sec" style="width:100%;margin-top:8px" data-colladd="' + esc(l.id) + '">Add collateral again</button>';
  return h + "</div>";
}
const ST_TXT = { signing: "waiting for your approval", confirming: "confirming on-chain", locked: "locked · back to you if it doesn't sell", in_order: "locked in this sale · back to you if the buyer has no problem",
  returning: "returning to your wallet", returned: "returned to your wallet", returned_after_sale: "returned to you after the sale", to_buyer: "paid to the buyer (Dentro's decision)", gone: "taken back outside Dentro", return_failed: "return pending · Dentro will retry",
  paying: "decided · on its way", held: "with Dentro · your USDC account can't receive it, we'll contact you" };
const stTxt = c => ST_TXT[c.state] || c.state;
function inject(l, mine) {
  const B = $("mBody"); if (!B || $("collInfo") || !l) return;
  const sub = B.querySelector("h2 + .small") || B.querySelector("h2"); if (!sub) return;
  const h = mine ? ownH(l) : has(l) ? whyH(l) : ""; if (!h) return;
  sub.insertAdjacentHTML("afterend", h.replace('class="collbox"', 'class="collbox" id="collInfo"').replace('id="collInfo" id="collInfo"', 'id="collInfo"'));
}
for (const fn of ["openListing", "openCustody"]) {
  const _f = window[fn]; if (typeof _f !== "function") continue;
  window[fn] = function (id) { const r = _f.apply(this, arguments); const l = S.listings.find(x => x.id === id); if (l) inject(l, !!S.real && l.seller === ME); return r; };
}
const _ob = window.openBuy;
window.openBuy = function (id) {
  const r = _ob.apply(this, arguments), l = S.real && S.listings.find(x => x.id === id);
  if (l && has(l)) { const go = () => inject(l, false); go(); setTimeout(go, 60); setTimeout(go, 400); if (r && r.then) r.then(go, () => {}); }
  return r;
};
// sort + filter
if (typeof SO === "undefined") { /* app.js keeps SO inside renderMarket; the sort key is handled there (coll) */ }
const _rm = window.renderMarket;
window.renderMarket = function () {
  const sel = $("mSort"); if (sel && !sel.querySelector('option[value="coll"]')) sel.insertAdjacentHTML("beforeend", '<option value="coll">🛡️ Collateral first</option>');
  return _rm.apply(this, arguments);
};

// ------------------------------------------------------------------------------------------------------------ Sales + orders
// Sales list and order page: tickets.js / real.js render them (sometimes asynchronously), so decorate whatever is in #ordList
// whenever it changes (MutationObserver), instead of wrapping each renderer.
function decorate() {
  if (!S.real) return;
  const L = $("ordList"); if (!L) return;
  L.querySelectorAll("[data-lc]").forEach(el => { const l = S.listings.find(x => x.id === el.dataset.lc); if (!l || !l.coll || el.querySelector(".collst")) return;
    const c = Object.assign({ state: "locked" }, l.coll), t = el.querySelector(".ttl") || el;
    t.insertAdjacentHTML("beforeend", '<div class="collst' + (["locked", "in_order", "signing", "confirming"].includes(c.state) ? "" : " off") + '">🛡️ ' + money(c.usdc) + " " + UNIT + " · " + esc(stTxt(c)) + "</div>"); });
  L.querySelectorAll("[data-o]").forEach(el => { if (el.closest("#collOrd")) return; const o = S.orders.find(x => x.id === el.dataset.o); if (!o || !o.coll || el.querySelector(".collst")) return;
    const t = el.querySelector(".ttl") || el; t.insertAdjacentHTML("beforeend", '<div class="collst' + (o.coll.state === "locked" ? "" : " off") + '">🛡️ ' + esc(oTxt(o)) + "</div>"); });
  const m = /^#orders\/([0-9a-f-]{36})$/.exec(location.hash), o = m && S.orders.find(x => x.id === m[1]);
  if (o && o.coll && !$("collOrd")) { const anchor = L.querySelector(".lock") || L.querySelector("h1"); if (anchor) anchor.insertAdjacentHTML("afterend", '<div class="collbox" id="collOrd">🛡️ ' + esc(oTxt(o)) + "</div>"); }
}
let DT = null;
const obs = new MutationObserver(() => { if (DT) return; DT = setTimeout(() => { DT = null; obs.disconnect(); try { decorate(); } finally { const L = $("ordList"); if (L) obs.observe(L, { childList: true, subtree: true }); } }, 30); });
(function watch() { const L = $("ordList"); if (L) { obs.observe(L, { childList: true, subtree: true }); decorate(); } else setTimeout(watch, 500); })();
function oTxt(o) {
  const c = o.coll, me = o.seller === ME, res = c.result;
  if (c.state === "to_buyer" && res) return me ? money(res.to_buyer_usdc) + " " + UNIT + " of your collateral went to the buyer" + (res.to_seller_usdc ? " · " + money(res.to_seller_usdc) + " back to you" : "") : "You got " + money(res.to_buyer_usdc) + " " + UNIT + " of the seller's collateral";
  if (c.state === "returned") return "Collateral " + money(c.usdc) + " " + UNIT + (me ? " returned to you" : " returned to the seller");
  if (c.state === "paying") return "Collateral " + money(c.usdc) + " " + UNIT + " · decided, on its way";
  if (c.state === "missing") return "Collateral not found on-chain · Dentro is checking";
  return "Collateral " + money(c.usdc) + " " + UNIT + " locked in this sale" + (me ? " · back to you if the buyer has no problem" : " · yours if Dentro rules the ticket fake");
}
// Admin case: what the decision does to the collateral
const _ac = R.adminCase;
R.adminCase = function (x) {
  if (_ac) _ac.apply(this, arguments);
  const c = x && x.collateral; if (!c || !c.usdc || $("collAdm")) return;
  const res = document.querySelector(".adm-res") || $("admList") || document.querySelector("main");
  if (res) res.insertAdjacentHTML("beforebegin", '<div class="collbox" id="collAdm"><b>🛡️ Seller collateral at stake: ' + money(c.usdc) + " " + UNIT + "</b> · To buyer (full refund) → the buyer also gets " + Math.round((c.to_buyer_bps === undefined ? TOB * 100 : c.to_buyer_bps) / 100) + "% of it (at most of the price), the rest back to the seller; Split → pro rata to the refund; To seller → back to the seller. If nobody decides within 30 days it goes back to the seller.</div>");
};

window.DentroCollateral = { afterPublish, amount, state: () => Object.assign({}, ST) };
})();
