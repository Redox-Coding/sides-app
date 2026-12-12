/* Dentro · Luma only (decision by Redox, 5-Dec-2026). Loaded last. Server: api/_luma.js + api/listings.js (lumaPlan).
   Dentro only admits events that work with Luma. In Sell:
   - the event (or side event) must have a Luma page: from the catalogue, or the seller pastes its link (lu.ma/… or luma.com/…),
     read from Luma's PUBLIC page (same city and week as the Dentro event);
   - the flow is chosen from that page: Luma ticket transfer ON -> the seller transfers it to Dentro on Luma; OFF -> the seller
     uploads the Luma QR (screenshot or Wallet pass), Dentro checks it is THIS event's and gives the buyer a clean copy;
   - 5-dic 16:37 (Redox corrects "Luma only"): events whose tickets are NOT on Luma are taken too. Their TICKET PROFILE
     (api/_ticket_profiles.json, GET /api/listings?luma_info=1 -> profile) says who issues the ticket and what the seller uploads
     (QR screenshot / PDF / Wallet pass), what Dentro checks, and what happens after the sale (e.g. a name change). Only events
     with nothing to list yet (ETHDenver before its registration opens) are "closed".
   Only when the app runs with SIDES_LUMA_ONLY=1 (window.SIDES_NET.luma_only). */
(() => {
"use strict";
const R = window.RealUI, N = window.SIDES_NET || {};
// 5-dic (both apps): the "Ticket type" list follows the chosen event (index.html ships GA/VIP/Builder pass; new events have their own)
function syncTiers() { const t = document.getElementById("sTier"), sel = document.getElementById("sEvent"), e = sel && typeof ev === "function" ? ev(sel.value) : null;
  const tl = e && (e.tiers || Object.keys((typeof FACEV !== "undefined" && FACEV[e.id]) || {})); if (!t || !tl || !tl.length) return;
  if ([...t.options].map(o => o.value).join() !== tl.join()) t.innerHTML = tl.map(x => "<option>" + String(x).replace(/[&<>"]/g, c => "&#" + c.charCodeAt(0) + ";") + "</option>").join(""); }
document.addEventListener("change", e => { if (e.target && e.target.id === "sEvent") setTimeout(syncTiers, 0); });
if (typeof window.renderSell === "function") { const _r0 = window.renderSell; window.renderSell = function () { const x = _r0.apply(this, arguments); setTimeout(syncTiers, 0); return x; }; }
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
  event_tickets_not_open: "Tickets for this event can't be listed yet",
  ticket_upload_needed: "Upload your ticket (QR screenshot, PDF or Wallet pass)",
  ticket_file_type_event: "This event's tickets don't come as that kind of file · see what to upload above",
  qr_other_platform: "That QR belongs to another ticket platform, not this event's",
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
  Object.assign(ST, { key: k, st: "loading", info: null, flow: null, err: null, linked: null, linkErr: "", prof: null, reason: null }); paint();
  const [e, kind, sd] = k.split("|");
  try {
    const j = await call("/api/listings?luma_info=1&event=" + encodeURIComponent(e) + "&kind=" + kind + (sd ? "&side=" + encodeURIComponent(sd) : ""), {});
    if (ST.key !== k) return;
    ST.prof = j.profile || null;
    if (j.ok === false || j.error) { ST.st = j.error === "luma_link_needed" ? "need" : j.error === "event_tickets_not_open" ? "closed" : "off"; ST.err = j.error; ST.reason = j.reason || null; }
    else if (!j.luma && j.profile) { ST.st = "profile"; ST.flow = "upload"; }
    else { ST.st = "ok"; ST.info = j.luma; ST.flow = j.flow; }
  } catch (er) { if (ST.key !== k) return; const m = er.message; ST.st = m === "luma_link_needed" ? "need" : m === "event_not_on_luma" ? "off" : m === "event_tickets_not_open" ? "closed" : "error"; ST.err = m; if (m === "event_tickets_not_open") { ST.reason = (er.j && er.j.reason) || null; ST.prof = (er.j && er.j.profile) || null; } } // 10-dic: call() throws on ok:false, so «Not open yet» (ETHDenver, resale closed #390) landed here as «Couldn't check Luma»
  apply(); paint();
}
async function check() {
  if (ST.busy) return; // 11-dic: Enter (Go) while it checks sent a 2nd POST luma_link
  const i = $("sLumaUrl"), url = (i && i.value || "").trim(); if (!url) { ST.linkErr = R.ERR.luma_link_needed; return paint(); }
  const k = ST.key, [e, kind, sd] = k.split("|"); ST.busy = true; ST.linkErr = ""; ST.typed = url; paint(); // 11-dic (Vacas): while «Checking…» runs the link is readOnly (aria-busy): a link typed now was never checked, yet the error (or the linked event) of the old one showed under it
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
  if (window.DentroCollPaint) setTimeout(window.DentroCollPaint, 0); // Luma transfer on -> no collateral box (collateral.js)
  if (kindNow() !== "transfer" || !window.DentroFlows || !DentroFlows.setFlow) return;
  if ((ST.st === "ok" || ST.st === "profile") && ST.flow) DentroFlows.setFlow(ST.flow === "platform" ? "platform" : "upload");
  else if (ST.st === "need" && !ST.linked) DentroFlows.setFlow("upload"); // 9-dic: no Luma link -> upload the ticket
  const t = $("sTier"), e = ev(($("sEvent") || {}).value); // only the ticket types the event really has (Luma page)
  const tl = e && (e.tiers || Object.keys((typeof FACEV !== "undefined" && FACEV[e.id]) || {})); // 5-dic: also events without e.tiers (stale EthCC tiers under TOKEN2049)
  if (t && tl && tl.length && [...t.options].map(o => o.value).join() !== tl.join()) t.innerHTML = tl.map(x => "<option>" + esc(x) + "</option>").join("");
}
function boxH() {
  const kind = kindNow(), i = ST.info;
  if (ST.st === "loading" || ST.st === "idle") return '<div class="hd"><i class="i-spin"></i><div class="small mut">Checking ' + esc(evName()) + ' on Luma…</div></div>';
  if (ST.st === "off") return '<div class="hd"><i class="i-info"></i><div><b>Not on Luma</b><div class="small mut">' + esc(evName()) + "'s tickets aren't sold on Luma, so Dentro can't take them. Dentro only takes events that work with Luma" + (kind === "transfer" ? " · its side events on Luma can be sold (Side event QR)." : ".") + "</div></div></div>";
  if (ST.st === "closed") return '<div class="hd"><i class="i-info"></i><div><b>Not open yet</b><div class="small mut">' + esc(ST.reason || R.ERR.event_tickets_not_open) + "</div></div></div>";
  if (ST.st === "profile") return profH(ST.prof, kind);
  if (ST.st === "error") return '<div class="hd"><i class="i-info"></i><div><b>Couldn\'t check Luma</b><div class="small mut">' + esc(R.ERR[ST.err] || R.ERR.luma_unreachable) + '</div></div></div><button class="btn sec" data-lumare="1">Try again</button>';
  if (ST.st === "need") return '<div class="hd"><i class="i-link"></i><div><b>Luma link (optional)</b><div class="small mut">' + (kind === "qr" ? "You can publish without it: Dentro reads the event from your Luma QR. " : "You can publish without it: just upload your ticket below. ") + "Pasting this " + (kind === "qr" ? "side event" : "event") + "'s Luma page helps Dentro check the city, the date and how its tickets work.</div></div></div>"
    + '<label for="sLumaUrl" class="small">Paste the Luma page</label><div class="row"><input id="sLumaUrl" type="url" inputmode="url" enterkeyhint="go" autocomplete="off" spellcheck="false" placeholder="lu.ma/… or luma.com/…" value="' + esc(ST.typed || "") + '"' + (ST.busy ? ' readonly aria-busy="true"' : "") + '><button class="btn sec" data-lumachk="1"' + (ST.busy ? ' disabled aria-busy="true"' : "") + ">" + (ST.busy ? "Checking…" : "Check") + "</button></div>"
    + (ST.linkErr ? '<div class="small" role="alert" style="color:var(--warn,#f59e0b)">' + esc(ST.linkErr) + "</div>" : "");
  const nm = i.name ? esc(i.name) : i.sample ? "Sample Luma event (test app)" : "Luma event";
  const lk = i.url ? ' · <a href="' + esc(i.url) + '" target="_blank" rel="noopener noreferrer">open on Luma</a>' : "";
  const how = kind === "qr" ? "Upload the QR of your Luma ticket for this event. Dentro checks it belongs to it and the buyer gets a clean copy."
    : ST.flow === "platform" ? "<b>Luma transfer is on</b> for this event: after publishing you transfer the ticket to Dentro on Luma; it goes on sale once Dentro has accepted it and sees it in its Luma account."
    : "<b>Luma transfer is off</b> for this event: upload your Luma ticket QR (screenshot) or its Wallet pass. Dentro checks it's for this event and gives the buyer a clean copy.";
  return '<div class="hd"><i class="i-ok"></i><div><b>On Luma · ' + nm + "</b>" + lk + (kind !== "qr" && ST.prof && ST.prof.seller_hint ? '<div class="small" style="margin-top:4px">' + esc(ST.prof.seller_hint) + "</div>" : "") + (ST.linked ? '<div class="small mut">From the link you pasted' + (ST.linked.city ? " · " + esc(ST.linked.city) : "") + (ST.linked.start_at ? " · " + day(ST.linked.start_at) : "") + ' · <button class="lnk" data-lumachg="1">change</button></div>' : "") + '<div class="small mut" style="margin-top:4px">' + how + "</div></div></div>";
}
function paint() {
  const anchor = $("sSideWrap"); if (!anchor || !S.real) return;
  let b = $("sLuma"); if (!b) { anchor.insertAdjacentHTML("afterend", '<div id="sLuma" aria-live="polite"></div>'); b = $("sLuma"); }
  b.className = ST.st === "ok" || ST.st === "profile" ? "ok" : ST.st === "off" || ST.st === "error" || ST.st === "closed" ? "bad" : "";
  b.innerHTML = boxH();
  const go = $("sGo"); if (go) go.classList.toggle("off", ST.st === "off" || ST.st === "closed");
  afterPaint();
}
const show = (el, on) => { if (el) el.style.display = on ? "" : "none"; }; // (the hidden attribute loses against .seg{display:flex})
function afterPaint() {
  if (kindNow() !== "transfer") return;
  show($("sFlowWrap"), ST.st !== "off" && ST.st !== "closed"); // nothing to list: nothing to choose
  if (ST.st === "profile") return profAfterPaint(ST.prof);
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
document.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing && e.target && e.target.id === "sLumaUrl") { e.preventDefault(); check(); } });
document.addEventListener("change", e => { if (e.target && (e.target.id === "sEvent" || e.target.id === "sSide")) setTimeout(() => refresh(), 0); });
document.addEventListener("input", e => { if (e.target && e.target.id === "sLumaUrl") ST.typed = e.target.value; });
const _rs = window.renderSell;
window.renderSell = function () { _rs.apply(this, arguments); setTimeout(() => refresh(), 0); };

window.DentroLuma = {
  // extra fields for POST /api/listings (and ?check=1 with soft=true: no throw, the server says what's missing)
  extra(soft) {
    if (ST.st === "off" && !soft) throw new Error(R.ERR.event_not_on_luma);
    if (ST.st === "closed" && !soft) throw new Error(ST.reason || R.ERR.event_tickets_not_open);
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
  } else if (l.luma && !l.luma.evt && l.luma.platform) { /* 8-dic (feedback 8de88364): no "Tickets by …" line on the cards */ }
  else if (l.luma && l.luma.name) h = h.replace(/(<div class="ttl"><h3>[\s\S]*?<\/h3>)/, '$1<div class="lumal">On Luma · ' + esc(l.luma.name) + "</div>");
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

// ---------------------------------------------------------------- 5-dic 16:37 · ticket profiles (events not on Luma, and the extra notes of Luma ones)
const ACC = { image: "QR screenshot (PNG/JPG)", pdf: "PDF", pkpass: "Wallet pass" };
const ACCEPT = { image: "image/png,image/jpeg", pdf: "application/pdf,.pdf", pkpass: ".pkpass,application/vnd.apple.pkpass" };
const TR = { yes: "Yes", no: "No", organizer: "Only through the organiser", unknown: "Not published" };
const RV = { format_unverified: "Dentro hasn't seen this event's ticket format yet, so a person checks it before it goes live (usually within a day).", format_unexpected: "It doesn't look like this event's usual ticket code, so a person checks it before it goes live.", pdf_unchecked: "Dentro can't read the QR inside a PDF by itself, so a person checks it before it goes live. A QR screenshot goes faster.", odd_content: "The QR has something unusual, so a person checks it before it goes live.", not_https: "The QR link isn't secure (https), so a person checks it before it goes live." };
function stepsH(as) { return as && as.steps && as.steps.length ? "<ol>" + as.steps.map(x => "<li>" + esc(x) + "</li>").join("") + "</ol>" : ""; }
function profH(p, kind) {
  if (!p) return '<div class="hd"><i class="i-info"></i><div><b>Ticket</b></div></div>';
  const acc = (p.accept || []).map(k => ACC[k]).filter(Boolean).join(", ");
  const live = p.verify === "pattern" ? "If it matches this event's ticket format it goes live at once; otherwise a person checks it first." : "A person at Dentro checks the first tickets of this event before they go live, until its ticket format is known.";
  return '<div class="hd"><i class="i-ticket"></i><div><b>Tickets by ' + esc(p.platform_name) + "</b>"
    + '<div class="small" style="margin-top:4px">' + esc(p.seller_hint || ("Upload your ticket: " + acc + ".")) + "</div>"
    + '<div class="small mut" style="margin-top:4px">You can upload: ' + esc(acc) + ". Dentro checks it isn't another event's or platform's ticket and isn't already on Dentro. " + esc(live) + "</div>"
    + (p.after_sale ? '<div class="small" style="margin-top:6px"><b>After the sale you must:</b>' + stepsH(p.after_sale) + "</div>" : "")
    + (p.id_check && p.id_check !== "unknown" ? '<div class="small mut">Door check: ' + esc(p.id_check) + "</div>" : "")
    + '<details class="small" style="margin-top:4px"><summary>What Dentro knows about these tickets</summary><div class="mut">' + esc(p.code_desc || "") + "<br>Change of holder: " + esc(TR[(p.transfer || {}).allowed] || "Not published") + ((p.transfer || {}).how ? " · " + esc(p.transfer.how) : "")
    + (p.unverified && p.unverified.length ? "<br>Not confirmed yet: " + esc(p.unverified.join("; ")) : "") + "<br>Checked " + esc(p.checked || "") + " · " + (p.sources || []).slice(0, 3).map(u => '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(u.replace(/^https?:\/\//, "").split("/")[0]) + "</a>").join(" · ") + "</div></details>"
    + "</div></div>";
}
function profAfterPaint(p) {
  ["sFlowLbl", "sFlow", "sFlowA"].forEach(id => show($(id), false)); show($("sFlowB"), true);
  const box = $("sTkBox"), inp = $("sTkFile"), acc = (p && p.accept) || ["image"];
  if (inp) inp.setAttribute("accept", acc.map(k => ACCEPT[k]).filter(Boolean).join(","));
  if (box && !/KB/.test(box.textContent)) box.textContent = "Tap to upload your " + (p ? p.platform_name.replace(/\s*\(.*\)$/, "") + " " : "") + "ticket · " + acc.map(k => ACC[k]).filter(Boolean).join(", ");
}
// all profiles once (My tickets, the listing sheet, checkout)
let PROF = null, PROFP = null;
const profiles = () => PROF ? Promise.resolve(PROF) : (PROFP = PROFP || call("/api/listings?ticket_profiles=1", {}).then(j => (PROF = Object.fromEntries((j.profiles || []).map(x => [x.event, x])))).catch(() => (PROFP = null, {})));
profiles();
const profOf = eid => PROF && PROF[eid] || null;
// checkout: what the buyer gets for this event + money back
const _ob2 = window.openBuy;
window.openBuy = function (id, step) {
  const r = _ob2.apply(this, arguments), l = S.listings && S.listings.find(x => x.id === id), p = l && l.kind === "transfer" && profOf(l.ev);
  if (S.real && p && !step && p.buyer_note && !$("profBuy")) { const lk = document.querySelector("#mBody .lock"); if (lk) lk.insertAdjacentHTML("beforebegin", '<div id="profBuy" class="flbox" style="margin:8px 0"><div class="hd"><i class="i-ticket"></i><div><b>' + esc(p.platform_name) + " ticket</b><div class=\"small mut\">" + esc(p.buyer_note) + "</div></div></div></div>"); }
  return r;
};
// the seller's listing sheet (flow B): review status + what to do after the sale
const _oc2 = window.openCustody;
window.openCustody = function (lid) {
  const l = S.listings && S.listings.find(x => x.id === lid), p = l && profOf(l.ev);
  if (S.real && l && l.real && l.kind === "transfer" && l.flow === "upload" && l.custody === "review") {
    showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">' + title(l) + '</h2><div class="small mut">' + esc(ev(l.ev).name) + " · " + usd(l.price) + "</div>"
      + '<ul class="tl" aria-label="Listing progress">' + tlLi("done", "Ticket file uploaded") + tlLi("now", "A person at Dentro checks it") + tlLi("", "Listed") + "</ul>"
      + '<div class="lock"><i class="i-search"></i><span><b>Dentro is checking your ticket.</b> ' + esc(RV[l.creason] || RV.format_unverified) + " Nobody can buy it until then.</span></div>"
      + '<button class="btn bad" style="width:100%;margin-top:10px" data-rrml="' + esc(l.id) + '">Remove listing</button>');
    $("mBody").dataset.l = lid; return;
  }
  const r = _oc2.apply(this, arguments);
  if (S.real && l && l.kind === "transfer" && l.flow === "upload" && p && p.after_sale && !$("profAfter")) { const b = $("mBody"), rm = b && b.querySelector("[data-rrml]"); if (rm) rm.insertAdjacentHTML("beforebegin", '<div id="profAfter" class="flbox"><div class="hd"><i class="i-info"></i><div><b>When it sells</b><div class="small">' + stepsH(p.after_sale) + "</div></div></div></div>"); }
  return r;
};
// My tickets (buyer): the event's note (name change, first scan wins…) and that the money comes back if it doesn't work
const _at2 = R.afterTicket;
R.afterTicket = async (o, l, box) => {
  const r = _at2 ? await _at2(o, l, box) : undefined;
  try { await profiles(); const p = l && l.kind === "transfer" && profOf(l.ev);
    if (p && box && (p.buyer_note || p.after_sale) && !box.querySelector(".profnote")) box.insertAdjacentHTML("beforeend", '<div class="flbox profnote"><div class="hd"><i class="i-info"></i><div><b>' + esc(p.platform_name) + " ticket</b><div class=\"small mut\">" + esc(p.buyer_note || "") + "</div>" + (p.after_sale ? '<div class="small" style="margin-top:4px">The seller has to:' + stepsH(p.after_sale) + "</div>" : "") + '<div class="small" style="margin-top:4px"><b>If it doesn\'t work, your money comes back:</b> report a problem before 24\u00a0h after the event and Dentro keeps the payment until it\'s sorted.</div></div></div></div>'); } catch (_) {}
  return r;
};
// Admin › Custody: look at an uploaded file waiting for review
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest("[data-cfile]"); if (!b) return;
  e.preventDefault(); if (b.disabled) return;
  // 12-dic (Vacas): leaving while it loaded (another admin tab, Back, another section) made «Uploaded ticket» pop up over wherever you went,
  // and the button only greyed out → it says «Loading…» and the sheet opens only if you're still on the same screen, with no other sheet open
  const h0 = location.hash, m0 = $("m").classList.contains("on"), lbl = b.textContent; b.disabled = true; b.setAttribute("aria-busy", "true"); b.textContent = "Loading…";
  const still = () => b.isConnected && location.hash === h0 && $("m").classList.contains("on") === m0;
  try {
    const j = await call("/api/admin?view=custody_file&id=" + encodeURIComponent(b.dataset.cfile), { auth: "need" });
    if (!still()) return;
    const fh = (j.files || []).map(f => /^image\//.test(f.mime) ? '<img alt="Uploaded ticket" style="max-width:100%;border-radius:10px;margin:6px 0" src="' + esc(f.data) + '">' : '<a class="btn sec" download="ticket" href="' + esc(f.data) + '">Download ' + esc(f.mime.split("/")[1]) + "</a>").join("");
    showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Uploaded ticket</h2><div class="small mut">Reason: ' + esc(j.reason || "—") + (j.profile ? " · " + esc(j.profile.platform_name) + " · " + esc(j.profile.code_desc || "") : "") + (j.code && j.code.url ? " · QR link host: " + esc(j.code.url) : "") + "</div>" + (fh || '<div class="small">No file found</div>'));
  } catch (er) { if (still()) toast(R.emsg(er)); } finally { b.disabled = false; b.removeAttribute("aria-busy"); b.textContent = lbl; }
});
})();
