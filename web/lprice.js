/* Dentro · change the price of my listing (QA 9-dic M15: only "Share" and "Remove my listing" existed, so lowering the
   price meant removing the listing and uploading the QR again).
   Adds "Change price" above "Remove my listing" in my own listing sheets; inline field in the listing's own currency;
   PATCH /api/listings?id= {price}. Refused while someone is paying or when a pending offer is already at/above it. */
(() => {
"use strict";
const $ = id => document.getElementById(id);
const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SYM = { EUR: "€", USD: "$", GBP: "£", AED: "AED " };
const L = id => (typeof S !== "undefined" && S.listings || []).find(x => x.id === id);
function money(l, v) { const c = l && l.cur; return c ? (SYM[c] || c + " ") + v : "$" + v; }
function addBtn() {
  const b = $("mBody"); if (!b || !(typeof S !== "undefined" && S.real && S.user)) return;
  b.querySelectorAll("[data-rrml]").forEach(rm => {
    const id = rm.dataset.rrml, l = L(id);
    if (!l || l.sold || b.querySelector('[data-lpe="' + id + '"]')) return;
    rm.insertAdjacentHTML("beforebegin", '<div data-lpe="' + esc(id) + '"><button type="button" class="btn sec" style="width:100%;margin-top:12px" data-lpopen="' + esc(id) + '">Change price</button></div>');
  });
}
function form(id) {
  const l = L(id), box = document.querySelector('[data-lpe="' + id + '"]'); if (!l || !box) return;
  const now = l.cur ? l.fiat : l.price;
  box.innerHTML = '<div class="card" style="margin-top:12px;padding:12px"><label for="lpIn">New price' + (l.cur ? " (" + esc(l.cur) + ")" : "") + '</label>'
    + '<input id="lpIn" type="text" autocomplete="off" inputmode="decimal" enterkeyhint="done" min="1" step="0.01" value="' + esc(now) + '" aria-describedby="lpMsg">'
    + '<div id="lpMsg" class="small mut" role="status" style="margin-top:6px">Now ' + esc(money(l, now)) + '. Buyers see the new price at once; your ticket or QR stays as it is.</div>'
    + '<div style="display:flex;gap:8px;margin-top:10px"><button type="button" class="btn sec" style="flex:1" data-lpcancel="' + esc(id) + '">Cancel</button><button type="button" class="btn" style="flex:1" data-lpsave="' + esc(id) + '">Save price</button></div></div>';
  const i = $("lpIn"); if (i) { i.focus(); i.select(); }
}
const ERR = { reserved: "Someone is paying for it right now · try again in a few minutes", bad_price: "Enter a price between 1 and 10,000", over_order_limit: "That's above the limit per order in the test app", not_found: "This listing isn't on sale any more" };
// The public listings answer can be a little behind (cache), so a sync right after the change brought the old price back for a
// while. Keep the server's answer for 2 minutes and put it back after every sync.
const OV = {};
function apply() {
  let ch = false;
  for (const id of Object.keys(OV)) {
    const o = OV[id]; if (Date.now() > o.until) { delete OV[id]; continue; }
    const l = L(id); if (!l) continue;
    if (o.cur ? l.fiat !== o.fiat : l.price !== o.price) { l.price = o.price; if (o.cur) { l.cur = o.cur; l.fiat = o.fiat; } ch = true; } // local-currency listings: pay.js keeps the USDC price live from the fiat
  }
  if (ch && /^#market|^$/.test(location.hash) && typeof renderMarket === "function" && !document.querySelector("#m.on")) try { renderMarket(); } catch (_) {}
}
if (window.RealUI && RealUI.sync) { const _sync = RealUI.sync; RealUI.sync = function () { const p = _sync.apply(this, arguments); Promise.resolve(p).then(apply, apply); return p; }; }
setInterval(() => { if (Object.keys(OV).length) apply(); }, 1500);
// 11-dic (Vacas): while «Saving…» ran, the price box stayed editable (what you typed was never sent and the toast confirmed the
// first price) and Cancel removed the box although the change went on, so a failure had nowhere to show. Now both lock until it ends.
function lock(id, on) {
  const i = $("lpIn"), c = document.querySelector('[data-lpcancel="' + id + '"]');
  if (i) { i.readOnly = on; if (on) i.setAttribute("aria-busy", "true"); else i.removeAttribute("aria-busy"); }
  if (c) { c.disabled = on; if (on) c.setAttribute("aria-disabled", "true"); else c.removeAttribute("aria-disabled"); }
  // 11-dic (Vacas): «Remove listing» stayed live during «Saving…» → a DELETE ran next to the PATCH (toasts «Price changed» + «Listing removed»)
  document.querySelectorAll('[data-rrml="' + CSS.escape(id) + '"]').forEach(x => { if (on) { if (!x.disabled) { x.disabled = true; x.dataset.lplk = 1; } } else if (x.dataset.lplk) { x.disabled = false; delete x.dataset.lplk; } });
}
async function save(id, btn) {
  const l = L(id), i = $("lpIn"), v = +(i && i.value.trim()), m = $("lpMsg");
  // 12-dic (Vacas): if the listing left the list while the box was open (removed on another phone, paused by moderation), l.cur threw
  // and Save did nothing at all. Say so and stop offering Save.
  if (!l) { if (m) { m.textContent = ERR.not_found; m.style.color = "var(--neg)"; } btn.disabled = true; btn.setAttribute("aria-disabled", "true"); if (i) i.readOnly = true; return; }
  // 11-dic: same checks as the sell price, so "1.500" asks "Did you mean 1,500?" instead of saving 1.50, and "25.555" isn't rounded quietly
  const er = i && typeof amtErr === "function" ? amtErr(i) : "";
  if (er || !(v >= 1)) { if (m) { m.textContent = er || ERR.bad_price; m.style.color = "var(--neg)"; } if (i) { i.setAttribute("aria-invalid", "true"); i.focus(); } return; }
  if (i) i.removeAttribute("aria-invalid");
  const now = l.cur ? l.fiat : l.price; if (Math.abs(v - now) < 0.005) { if (m) { m.textContent = "That's the current price"; m.style.color = "var(--neg)"; } return; }
  // 12-dic (Vacas): while «Saving…» ran, ✕, a tap outside, Escape and Android Back closed the sheet although the change went on, and at the
  // end closeM() closed whatever sheet you had opened since. Now the sheet stays until it settles (same lock as «Pay the seller?», relLock).
  const RL = on => { if (window.RealUI && RealUI.relLock) RealUI.relLock(on); };
  btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.textContent = "Saving…"; lock(id, true); RL(true);
  try {
    const j = await RealUI.call("/api/listings?id=" + encodeURIComponent(id), { method: "PATCH", auth: "need", body: { price: v } });
    // update the card at once (a background sync already running would bring the old price back for a few seconds)
    const r = j && j.listing; if (r) { OV[id] = { price: +r.price_usdc, cur: r.currency && +r.price_fiat > 0 ? r.currency : null, fiat: +r.price_fiat || null, until: Date.now() + 120000 }; apply(); }
    RL(false); if (typeof toast === "function") toast("<i class=i-ok></i> Price changed to " + esc(money(l, v)));
    if (typeof closeM === "function") closeM();
    if (typeof renderMarket === "function") try { renderMarket(); } catch (_) {}
  } catch (e) {
    RL(false); btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = "Save price"; lock(id, false);
    const j = e.j || {}, t = j.error === "price_under_collateral" ? "The price can't go under your collateral ($" + (+j.collateral).toFixed(2).replace(/\.00$/, "") + ") · take the collateral back first" : j.error === "offer_at_or_above" ? "You already have an offer of $" + (+j.offer).toFixed(2).replace(/\.00$/, "") + " or more · accept it instead (bell or this listing)" : ERR[j.error] || e.message || "Couldn't change the price";
    if (m && m.isConnected) { m.textContent = t; m.style.color = "var(--neg)"; } else if (typeof toast === "function") toast(esc(t)); // sheet closed meanwhile: don't lose the error
  }
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-lpopen],[data-lpcancel],[data-lpsave]"); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  if (t.dataset.lpopen) return form(t.dataset.lpopen);
  if (t.dataset.lpcancel) { const box = document.querySelector('[data-lpe="' + t.dataset.lpcancel + '"]'); if (box) box.remove(); return addBtn(); }
  if (t.dataset.lpsave) return save(t.dataset.lpsave, t);
}, true);
// 11-dic: after a wrong price, typing again brings back the "Now $X" note instead of leaving the red error and aria-invalid on a fixed value
document.addEventListener("input", e => {
  const i = e.target, m = $("lpMsg"); if (!i || i.id !== "lpIn" || !m || !m.style.color) return;
  i.removeAttribute("aria-invalid"); const sb = document.querySelector("[data-lpsave]"), l = sb && L(sb.dataset.lpsave);
  if (l) { m.textContent = "Now " + money(l, l.cur ? l.fiat : l.price) + ". Buyers see the new price at once; your ticket or QR stays as it is."; m.style.color = ""; }
});
document.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing && e.target && e.target.id === "lpIn") { const s = document.querySelector("[data-lpsave]"); if (s) { e.preventDefault(); s.click(); } } });
const mo = new MutationObserver(() => addBtn());
const start = () => { const b = $("mBody"); if (b) mo.observe(b, { childList: true }); else setTimeout(start, 500); };
start();
})();
