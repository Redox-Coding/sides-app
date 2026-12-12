/* Dentro · Sell form draft (QA 9-dic M9: reloading half-way through Sell wiped the form and hid "Add collateral").
   - Every change in Sell is saved on this device (localStorage "dentro_sell_draft", 24 h): event, kind, side event,
     ticket type, price, currency, note, collateral on/amount. Never the QR image.
   - Back in Sell after a reload, the draft is put back once and a short note says so, with "Clear".
   - The note and the collateral box need the signed-in user: when the account finishes loading while Sell is open,
     Sell is drawn again so they appear (before, they only came back after leaving Sell and returning).
   - Publishing clears the draft only when it really went through (real.js / sellfirst.js fire "dentro:published").
     12-dic (Vacas): before, pressing Publish and leaving Sell within 30 s wiped it even when publishing failed
     (QR rejected, no QR yet, network error), so the price, note and collateral were gone on the way back. */
(() => {
"use strict";
const KEY = "dentro_sell_draft", TTL = 864e5;
const $ = id => document.getElementById(id);
const onSell = () => /^#sell/.test(location.hash);
let restored = false, busy = false, hadUser = false, redrawn = false;
function read() { try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); return d && Date.now() - d.t < TTL ? d : null; } catch (_) { return null; } }
function kindNow() { const k = document.querySelector("#sKind [data-k].on"); return k ? k.dataset.k : ""; }
function collect() {
  const v = id => ($(id) && $(id).value) || "";
  return { t: Date.now(), ev: v("sEvent"), k: kindNow(), side: v("sSide"), tier: v("sTier"), price: v("sPrice"), cur: v("sCur"), note: v("sNote"),
    coll: !!($("sCollOn") && $("sCollOn").checked), amt: v("sCollAmt") };
}
function save() {
  if (busy || !onSell() || !restored) return; // not before this visit's restore(): Sell's own redraw fires change events with an empty form, which wiped the draft
  const d = collect();
  if (!d.price && !d.note && !d.coll) { try { localStorage.removeItem(KEY); } catch (_) {} return; }
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (_) {}
}
function clear() { try { localStorage.removeItem(KEY); } catch (_) {} const n = $("sDraftNote"); if (n) n.remove(); }
const fire = (el, t) => el && el.dispatchEvent(new Event(t, { bubbles: true }));
function setSel(id, v) { const e = $(id); if (!e || !v || e.value === v || ![...(e.options || [])].some(o => o.value === v)) return false; e.value = v; fire(e, "change"); return true; }
function setTxt(id, v) { const e = $(id); if (!e || !v || e.value) return; e.value = v; fire(e, "input"); }
function restore() {
  if (restored || !onSell() || !$("sEvent")) return;
  const d = read(); if (!d) { restored = true; return; }
  if ($("sPrice") && $("sPrice").value) { restored = true; return; } // the person already typed: don't overwrite
  restored = true; busy = true;
  setSel("sEvent", d.ev);
  if (d.k && d.k !== kindNow()) { const k = document.querySelector('#sKind [data-k="' + d.k + '"]'); if (k) k.click(); }
  setTimeout(() => {
    setSel("sSide", d.side); setSel("sTier", d.tier); setSel("sCur", d.cur); setTxt("sPrice", d.price); setTxt("sNote", d.note);
    later(d, 0);
  }, 60);
  const c = $("sGo") && $("sGo").closest(".card");
  if (c && !$("sDraftNote")) c.insertAdjacentHTML("afterbegin", '<div id="sDraftNote" class="small mut" role="status" style="display:flex;gap:10px;align-items:center;justify-content:space-between;margin:-4px 0 10px"><span><i class=i-ok></i> Draft restored from your last visit</span><button type="button" class="btn sec" data-draftclr="1" style="min-height:44px;padding:0 14px">Clear</button></div>');
}
// note + collateral appear only with the user loaded: retry for a while
function later(d, n) {
  if (!onSell()) { busy = false; return; }
  setTxt("sNote", d.note); setSel("sCur", d.cur);
  const on = $("sCollOn");
  if (d.coll && on && !on.checked) { on.checked = true; fire(on, "change"); }
  if (d.coll && $("sCollAmt") && d.amt && !$("sCollAmt").value) setTxt("sCollAmt", d.amt);
  const done = (!d.note || $("sNote")) && (!d.coll || (on && on.checked));
  if (!done && n < 40) return setTimeout(() => later(d, n + 1), 500);
  busy = false;
}
// redraw Sell once the account has loaded (note, collateral, "paid to your wallet")
setInterval(() => {
  const u = typeof S !== "undefined" && S && S.user;
  // first load straight into Sell: the collateral box is added by a renderSell wrapper that may not exist yet when Sell is
  // first drawn, so draw Sell once more as soon as the account is there and the note or the collateral box is missing
  if (u && S.real && onSell() && !redrawn && typeof renderSell === "function" && (!$("sNoteWrap") || !$("sColl"))) { redrawn = true; try { renderSell(); } catch (_) {} }
  if (!onSell()) redrawn = false;
  hadUser = !!u;
  if (onSell()) restore(); else restored = false;
}, 700);
document.addEventListener("dentro:published", clear);
document.addEventListener("input", e => { if (e.target && e.target.closest && e.target.closest("#s-sell")) save(); });
document.addEventListener("change", e => { if (e.target && e.target.closest && e.target.closest("#s-sell")) save(); });
document.addEventListener("click", e => {
  const t = e.target && e.target.closest; if (!t) return;
  if (e.target.closest("#sKind [data-k]")) setTimeout(save, 0);
  if (e.target.closest("[data-draftclr]")) {
    busy = true;
    const p = $("sPrice"); if (p) { p.value = ""; fire(p, "input"); }
    const n = $("sNote"); if (n) { n.value = ""; fire(n, "input"); }
    const c = $("sCollOn"); if (c && c.checked) { c.checked = false; fire(c, "change"); }
    busy = false; clear();
  }
});
})();
