/* Dentro · Luma only (decision by Redox, 5-Dec-2026). Loaded last. Server: api/_luma.js + api/listings.js (lumaPlan).
   Dentro only admits events that work with Luma. In Sell:
   - the event (or side event) must have a Luma page: from the catalogue, or the seller pastes its link (lu.ma/… or luma.com/…),
     read from Luma's PUBLIC page (same city and week as the Dentro event);
   - the flow is chosen from that page: Luma ticket transfer ON -> the seller transfers it to Dentro on Luma; OFF -> the seller
     uploads the Luma QR (screenshot or Wallet pass), Dentro checks it is THIS event's and gives the buyer a clean copy;
   - events whose tickets are not on Luma (TOKEN2049, ETHDenver admission) can't be listed; old listings are marked, not deleted.
   Only when the app runs with SIDES_LUMA_ONLY=1 (window.SIDES_NET.luma_only). */
(() => {
"use strict";
const R = window.RealUI, N = window.SIDES_NET || {};
if (!R || !N.luma_only) return;
const esc = R.esc, call = R.call;
Object.assign(R.ERR, {
  event_not_on_luma: "This event's tickets aren't on Luma, so Dentro can't take them · its side events on Luma can be sold",
  luma_link_needed: "Paste this event's Luma link (lu.ma/… or luma.com/…) and tap Check",
  luma_link_bad: "That isn't a Luma event link · open the event on Luma and copy its address",
  luma_link_not_luma: "Dentro only takes events on Luma · paste a lu.ma/… or luma.com/… link",
  luma_link_is_ticket: "That's a ticket QR link · paste the event page link instead (lu.ma/…)",
  luma_link_calendar: "That's a Luma calendar · open the single event and paste its link",
  luma_link_unknown: "Luma doesn't know that event · check the link",
  luma_link_other_event: "That Luma event isn't in this city or this week",
  luma_unreachable: "Couldn't reach Luma right now · try again in a minute",
  luma_needs_qr: "This event has Luma transfer off · upload your Luma ticket QR",
  ticket_not_luma_qr: "Luma tickets are a QR · upload a screenshot of the QR or the Wallet pass",
  qr_wrong_event: "That QR is for a different Luma event",
  pass_without_qr: "That Wallet pass has no QR", pass_unreadable: "Couldn't read that Wallet pass",
  claim_not_verified: "Dentro hasn't seen the ticket in its Luma account yet",
});
const CSS = document.createElement("style");
CSS.textContent = "#sLuma{border:1px solid var(--bd);border-radius:14px;padding:12px 14px;margin:10px 0;display:flex;flex-direction:column;gap:6px;text-align:left}#sLuma .hd{display:flex;gap:10px;align-items:flex-start}#sLuma .hd>i{font-size:20px;flex:none;color:var(--acc)}"
  + "#sLuma.ok .hd>i{color:var(--ok,#22c55e)}#sLuma.bad .hd>i{color:var(--warn,#f59e0b)}#sLuma .row{display:flex;gap:8px}#sLuma .row input{flex:1;min-width:0}#sLuma a{color:var(--acc)}"
  + ".tag.lumaoff{background:rgba(245,158,11,.14);color:var(--warn,#f59e0b)}.lumal{font-size:12px;color:var(--mut);margin-top:2px}";
document.head.appendChild(CSS);

const ST = { key: "", st: "idle", info: null, flow: null, err: null, msg: "", linked: null, linkErr: "", busy: false };
const kindNow = () => (typeof sKind !== "undefined" && sKind === "qr") ? "qr" : "transfer";
const keyNow = () => { const e = ($("sEvent") || {}).value || "", k = kindNow(); return e + "|" + k + "|" + (k === "qr" ? (($("sSide") || {}).value || "") : ""); };
const day = s => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
const evName = () => { const e = ev(($("sEvent") || {}).value); return e ? e.name : "this event"; };

async function refresh(force) {
  if (!S.real || !$("sEvent")) return;
  const k = keyNow(); if (!force && ST.key === k) return paint();
  Object.assign(ST, { key: k, st: "loading", info: null, flow: null, err: null, linked: null, linkErr: "" }); paint();
  const [e, kind, sd] = k.split("|");
  try {
    const j = await call("/api/listings?luma_info=1&event=" + encodeURIComponent(e) + "&kind=" + kind + (sd ? "&side=" + encodeURIComponent(sd) : ""), {});
    if (ST.key !== k) return;
    if (j.ok === false || j.error) { ST.st = j.error === "luma_link_needed" ? "need" : "off"; ST.err = j.error; }
    else { ST.st = "ok"; ST.info = j.luma; ST.flow = j.flow; }
  } catch (er) { if (ST.key !== k) return; const m = er.message; ST.st = m === "luma_link_needed" ? "need" : m === "event_not_on_luma" ? "off" : "error"; ST.err = m; }
  apply(); paint();
}
async function check() {
  const i = $("sLumaUrl"), url = (i && i.value || "").trim(); if (!url) { ST.linkErr = R.ERR.luma_link_needed; return paint(); }
  const k = ST.key, [e, kind, sd] = k.split("|"); ST.busy = true; ST.linkErr = ""; ST.typed = url; paint();
  try {
    const j = await call("/api/listings?luma_link=1", { method: "POST", body: { event_id: e, kind, side_id: sd || undefined, url }, auth: "need" });
    if (ST.key !== k) return; ST.linked = j.luma; ST.info = j.luma; ST.flow = j.flow; ST.st = "ok";
  } catch (er) { if (ST.key !== k) return; const x = er.j || {}; ST.linkErr = (R.ERR[er.message] || R.emsg(er)) + (er.message === "luma_link_other_event" && x.luma_name ? " (“" + x.luma_name + "”" + (x.luma_city ? ", " + x.luma_city : "") + (x.luma_start ? ", " + day(x.luma_start) : "") + ")" : ""); }
  finally { ST.busy = false; }
  apply(); paint();
  if (typeof sKind !== "undefined" && sKind === "qr" && typeof qrData !== "undefined" && qrData && window.renderQrBox) renderQrBox(); // re-check the uploaded QR against this event
}
// the flow follows Luma: transfer on -> platform (flows.js A), off -> upload (B)
function apply() {
  if (kindNow() !== "transfer" || !window.DentroFlows || !DentroFlows.setFlow) return;
  if (ST.st === "ok" && ST.flow) DentroFlows.setFlow(ST.flow === "platform" ? "platform" : "upload");
  const t = $("sTier"), e = ev(($("sEvent") || {}).value); // only the ticket types the event really has (Luma page)
  if (t && e && e.tiers && [...t.options].map(o => o.value).join() !== e.tiers.join()) t.innerHTML = e.tiers.map(x => "<option>" + esc(x) + "</option>").join("");
}
function boxH() {
  const kind = kindNow(), i = ST.info;
  if (ST.st === "loading" || ST.st === "idle") return '<div class="hd"><i class="i-spin"></i><div class="small mut">Checking ' + esc(evName()) + ' on Luma…</div></div>';
  if (ST.st === "off") return '<div class="hd"><i class="i-info"></i><div><b>Not on Luma</b><div class="small mut">' + esc(evName()) + "'s tickets aren't sold on Luma, so Dentro can't take them. Dentro only takes events that work with Luma" + (kind === "transfer" ? " · its side events on Luma can be sold (Side event QR)." : ".") + "</div></div></div>";
  if (ST.st === "error") return '<div class="hd"><i class="i-info"></i><div><b>Couldn\'t check Luma</b><div class="small mut">' + esc(R.ERR[ST.err] || R.ERR.luma_unreachable) + '</div></div></div><button class="btn sec" data-lumare="1">Try again</button>';
  if (ST.st === "need") return '<div class="hd"><i class="i-link"></i><div><b>Which Luma event is it?</b><div class="small mut">Dentro only takes events on Luma. Paste the link of this ' + (kind === "qr" ? "side event" : "event") + "'s Luma page; Dentro reads it to check the city, the date and how its tickets work.</div></div></div>"
    + '<label for="sLumaUrl" class="small">Luma link</label><div class="row"><input id="sLumaUrl" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="lu.ma/… or luma.com/…" value="' + esc(ST.typed || "") + '"><button class="btn sec" data-lumachk="1"' + (ST.busy ? " disabled" : "") + ">" + (ST.busy ? "Checking…" : "Check") + "</button></div>"
    + (ST.linkErr ? '<div class="small" role="alert" style="color:var(--warn,#f59e0b)">' + esc(ST.linkErr) + "</div>" : "");
  const nm = i.name ? esc(i.name) : i.sample ? "Sample Luma event (test app)" : "Luma event";
  const lk = i.url ? ' · <a href="' + esc(i.url) + '" target="_blank" rel="noopener noreferrer">open on Luma</a>' : "";
  const how = kind === "qr" ? "Upload the QR of your Luma ticket for this event. Dentro checks it belongs to it and the buyer gets a clean copy."
    : ST.flow === "platform" ? "<b>Luma transfer is on</b> for this event: after publishing you transfer the ticket to Dentro on Luma; it goes on sale once Dentro has accepted it and sees it in its Luma account."
    : "<b>Luma transfer is off</b> for this event: upload your Luma ticket QR (screenshot) or its Wallet pass. Dentro checks it's for this event and gives the buyer a clean copy.";
  return '<div class="hd"><i class="i-ok"></i><div><b>On Luma · ' + nm + "</b>" + lk + (ST.linked ? '<div class="small mut">From the link you pasted' + (ST.linked.city ? " · " + esc(ST.linked.city) : "") + (ST.linked.start_at ? " · " + day(ST.linked.start_at) : "") + ' · <button class="lnk" data-lumachg="1">change</button></div>' : "") + '<div class="small mut" style="margin-top:4px">' + how + "</div></div></div>";
}
function paint() {
  const anchor = $("sSideWrap"); if (!anchor || !S.real) return;
  let b = $("sLuma"); if (!b) { anchor.insertAdjacentHTML("afterend", '<div id="sLuma" aria-live="polite"></div>'); b = $("sLuma"); }
  b.className = ST.st === "ok" ? "ok" : ST.st === "off" || ST.st === "error" ? "bad" : "";
  b.innerHTML = boxH();
  const go = $("sGo"); if (go) go.classList.toggle("off", ST.st === "off");
  afterPaint();
}
const show = (el, on) => { if (el) el.style.display = on ? "" : "none"; }; // (the hidden attribute loses against .seg{display:flex})
function afterPaint() {
  if (kindNow() !== "transfer") return;
  show($("sFlowWrap"), ST.st !== "off"); // not on Luma: nothing to choose
  if (ST.st !== "ok") return;
  ["sFlowLbl", "sFlow"].forEach(id => show($(id), false));
  const pl = $("sPlat"); if (pl) { pl.value = "luma"; show(pl, false); show(document.querySelector('label[for="sPlat"]'), false); }
  const box = $("sTkBox"), inp = $("sTkFile");
  if (inp) inp.setAttribute("accept", "image/png,image/jpeg,.pkpass,application/vnd.apple.pkpass");
  if (box && !/KB/.test(box.textContent)) box.textContent = "Tap to upload your Luma ticket · QR screenshot or Wallet pass";
  const rl = document.querySelector('label[for="sRetMail"]'); if (rl) rl.textContent = "Your email on Luma";
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target; if (!t) return;
  if (t.closest("[data-lumachk]")) { e.preventDefault(); check(); }
  else if (t.closest("[data-lumare]")) { e.preventDefault(); refresh(true); }
  else if (t.closest("[data-lumachg]")) { e.preventDefault(); Object.assign(ST, { st: "need", linked: null, info: null, flow: null }); paint(); }
  else if (t.closest("#sKind")) setTimeout(() => refresh(), 0);
});
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target && e.target.id === "sLumaUrl") { e.preventDefault(); check(); } });
document.addEventListener("change", e => { if (e.target && (e.target.id === "sEvent" || e.target.id === "sSide")) setTimeout(() => refresh(), 0); });
document.addEventListener("input", e => { if (e.target && e.target.id === "sLumaUrl") ST.typed = e.target.value; });
const _rs = window.renderSell;
window.renderSell = function () { _rs.apply(this, arguments); setTimeout(() => refresh(), 0); };

window.DentroLuma = {
  // extra fields for POST /api/listings (and ?check=1 with soft=true: no throw, the server says what's missing)
  extra(soft) {
    if (ST.st === "off" && !soft) throw new Error(R.ERR.event_not_on_luma);
    if (ST.st === "need" && !ST.linked && !soft) throw new Error(R.ERR.luma_link_needed);
    return ST.linked && ST.linked.url ? { luma_url: ST.linked.url } : {};
  },
  key: () => ST.linked ? ST.linked.evt : "",
  sampleExtra: () => ST.linked ? { evt: ST.linked.evt } : {},
  afterPaint, state: () => Object.assign({}, ST),
};

// ---------------------------------------------------------------- market: listings of events not on Luma are marked, not deleted
const _card = window.cardHtml;
window.cardHtml = function (l) {
  let h = _card.apply(this, arguments);
  if (!l || l.luma === undefined) return h; // signed in (real.js) or visitor (visitor.js): both carry l.luma
  if (l.luma === false) {
    h = h.replace(/<div class="meta">/, '<div class="meta"><span class="tag lumaoff"><i class=i-info></i>Not on Luma</span>');
    h = h.replace(/<button class="btn" data-buy="[^"]*">[^<]*<\/button>/, '<button class="btn sec" disabled title="Dentro only takes events that work with Luma">Not on Luma</button>');
  } else if (l.luma && l.luma.name) h = h.replace(/(<div class="ttl"><h3>[\s\S]*?<\/h3>)/, '$1<div class="lumal">On Luma · ' + esc(l.luma.name) + "</div>");
  return h;
};
const _ob = window.openBuy;
window.openBuy = function (id) { const l = S.listings && S.listings.find(x => x.id === id); if (l && l.luma === false) return toast(R.ERR.event_not_on_luma); return _ob.apply(this, arguments); };
// the listing sheet too: no Buy / Make offer on a listing that can't be bought, say why instead
const _ol = window.openListing;
window.openListing = function (id) {
  _ol.apply(this, arguments);
  const l = S.listings && S.listings.find(x => x.id === id), b = $("mBody");
  if (!l || l.luma !== false || l.seller === ME || !b) return;
  b.querySelectorAll("[data-offer]").forEach(x => x.remove());
  const by = b.querySelector("[data-buy]"); if (!by) return;
  by.outerHTML = '<button class="btn sec" disabled>Not on Luma</button>';
  const a2 = b.querySelector(".acts2"); if (a2) { a2.style.gridTemplateColumns = "1fr 48px 48px"; a2.insertAdjacentHTML("beforebegin", '<div class="lock" style="margin:12px 0"><i class=i-info></i> <span>' + esc(R.ERR.event_not_on_luma) + ". This listing stays visible but can't be bought.</span></div>"); }
};
})();
