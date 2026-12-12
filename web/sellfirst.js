/* Dentro · Sell «ticket first» for Luma transfers (Redox 10-dic, feedback 230ba61b; OK to the order 22:27).
   Before: price → publish → then send the ticket. Now, for events whose Luma ticket transfer is ON (flow A "platform"):
     1 «Send your ticket»: the seller picks the ticket type and their Luma email and gets THEIR OWN Dentro address
       (t-<code>@…, one per listing). The server creates the listing as a DRAFT (api/listings.js, schema_v25): whatever
       arrives at that address is tied to this seller and this ticket (anti-fraud), and nobody can see or buy a draft.
     2 «Dentro recognises it»: the automatic custody check (api/_custody.js) reads the transfer email; Dentro accepts it
       on Luma (claim) and holds it (custody "held"). Test app: «I've sent it» runs a sample transfer through the real check.
     3 «Price and publish»: only now the price, currency, note and Publish unlock; PATCH {publish:true} puts it live.
   Events with Luma transfer OFF (upload a QR) and side-event QRs keep the old one-page flow. Loaded after flows.js/luma.js. */
(() => {
"use strict";
const R = window.RealUI; if (!R) return;
const esc = R.esc, call = R.call, emsg = R.emsg;
const TF = { busy: false, fresh: false, sim: false, pub: false, last: "" };
const ME_ = typeof ME !== "undefined" ? ME : "you";
const evNow = () => ($("sEvent") || {}).value || "";
const lumaOk = () => { try { const s = window.DentroLuma && DentroLuma.state(); return !!(s && s.st === "ok" && s.flow === "platform"); } catch (_) { return false; } };
const on = () => !!(S.real && S.user && typeof sKind !== "undefined" && sKind === "transfer" && lumaOk());
const drafts = e => (S.listings || []).filter(l => l.real && l.draft && l.seller === ME_ && !l.gone && !l.sold && (!e || l.ev === e)).sort((a, b) => b.ts - a.ts);
const cur = () => TF.fresh ? null : (drafts(evNow())[0] || null);
const PRICE = ["sCurWrap", "sCurHint", "sPriceErr", "sNoteWrap", "sColl", "sPayTo", "sSum", "sGo"];
const show = (el, v) => { if (el) el.style.display = v ? "" : "none"; };
const CSS = document.createElement("style");
CSS.textContent = "#sFirst{border:1px solid var(--bd);border-radius:14px;padding:12px 14px;margin:12px 0;text-align:left}#sFirst ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}"
  + "#sFirst>ol>li{position:relative;padding-left:34px;min-height:26px}#sFirst>ol>li>.n{position:absolute;left:0;top:0;width:24px;height:24px;border-radius:999px;display:grid;place-items:center;font-size:12px;font-weight:800;background:rgba(255,255,255,.08);color:var(--mut)}"
  + "#sFirst>ol>li.now>.n{background:var(--acc);color:#0b0a18}#sFirst>ol>li.done>.n{background:var(--ok,#22c55e);color:#04140a}#sFirst>ol>li.bad>.n{background:var(--warn,#f59e0b);color:#1a1002}#sFirst>ol>li>b{display:block}#sFirst>ol>li:not(.now):not(.done):not(.bad)>b{color:var(--mut)}"
  + "#sFirst .btn{width:100%;margin-top:8px}#sFirst .chatbar{margin-top:6px}#sFirst .tfaddr{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px}#sFirst .lnk{background:none;border:0;color:var(--acc);padding:0;cursor:pointer;font:inherit;text-decoration:underline}"
  + "#sFirst .tfh{font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--mut);margin:0 0 8px}#sTf3{margin:14px 0 2px;font-weight:700}";
document.head.appendChild(CSS);
const REASON = { sender_not_allowed: "it didn't come from Luma", dkim_failed: "we couldn't verify it really came from Luma", dkim_missing: "it wasn't signed by Luma", wrong_event: "the ticket is for a different event", no_ticket_found: "there was no ticket in it", duplicate_ticket: "this ticket is already listed on Dentro" };
function stepsH(l, where) {
  const st = !l ? 0 : l.custody === "held" ? 3 : l.custody === "review" ? 2 : l.custody === "claim" ? 2 : 1;
  const cls = i => i < st ? "done" : i === st ? (st === 2 && l && l.custody === "review" ? "bad" : "now") : "";
  const li = (i, t, body) => '<li class="' + (i === 1 && !l ? "now" : cls(i)) + '"><span class="n">' + (i < st ? "✓" : i) + "</span><b>" + t + "</b>" + (body || "") + "</li>";
  const evn = esc((ev(l ? l.ev : evNow()) || {}).name || "this event");
  let s1;
  if (!l) s1 = '<div class="small mut">Pick the ticket type and your Luma email above, then get your own Dentro address. It\'s only for this ticket and only for you: whatever arrives there is linked to your account, so nobody else can claim your ticket.</div><button class="btn" data-tfget="1"' + (TF.busy ? " disabled" : "") + ">" + (TF.busy ? "Getting your address…" : "Get my Dentro address") + "</button>";
  else if (st === 1) s1 = '<div class="small">' + esc(l.tier || "Ticket") + " · " + evn + '</div><label for="tfMail" class="small" style="margin-top:6px">Your Dentro address for this ticket</label><div class="chatbar"><textarea id="tfMail" class="addr tfaddr" rows="2" readonly spellcheck="false">' + esc(l.cmail || "") + '</textarea><button class="btn sec" data-cpw="tfMail" aria-label="Copy your Dentro address">Copy</button></div>'
    + '<ol class="small" style="list-style:decimal;margin:6px 0 0 18px;padding:0;display:block;line-height:1.5"><li>On Luma, open your ' + evn + " ticket.</li><li>Tap <b>Transfer</b> and paste this address.</li><li>Come back here: Dentro notices it by itself.</li></ol>"
    + (NET.custodySim ? '<button class="btn sec" data-tfsim="' + esc(l.id) + '"' + (TF.sim ? " disabled" : "") + ">" + (TF.sim ? "Checking…" : "I've sent it · sample transfer (test app)") + "</button>" : "");
  else s1 = '<div class="small mut">' + esc(l.tier || "Ticket") + " · " + evn + " · sent to <span class=\"m\">" + esc(l.cmail || "your Dentro address") + "</span></div>";
  const s2 = !l || st < 2 ? '<div class="small mut">Dentro checks it\'s a real ' + evn + " ticket sent from Luma to your address, and accepts it on Luma.</div>"
    : l.custody === "claim" ? '<div class="small"><i class="i-spin"></i> Got it · Dentro is accepting the ticket on Luma…</div>'
    : l.custody === "review" ? '<div class="small">We got an email at your address, but ' + esc(REASON[l.creason] || "it didn't pass the automatic check") + ". Dentro will look at it; you can also transfer it again to the same address.</div>"
    : '<div class="small">Dentro has your ticket. It stays with Dentro until it sells; if it doesn\'t, Dentro sends it back to your Luma email.</div>';
  const s3 = st < 3 ? '<div class="small mut">Unlocks when Dentro has your ticket.</div>'
    : where === "sell" ? '<div class="small">Set your price below and publish. Buyers see it at once.</div>' : '<button class="btn" data-tfgo="' + esc(l.id) + '">Set the price ›</button>';
  return '<div class="tfh">Sell on Luma · ticket first</div><ol>' + li(1, "Send your ticket to Dentro", s1) + li(2, "Dentro recognises it", s2) + li(3, "Price and publish", s3) + "</ol>"
    + (l && st < 3 ? '<div class="small mut" style="margin-top:8px">Changed your mind? <button class="lnk" data-rrml="' + esc(l.id) + '">Cancel this ticket</button>' + (where === "sell" ? ' · <button class="lnk" data-tfnew="1">Start another ticket</button>' : "") + "</div>" : "");
}
// while «Getting your address…» runs, event, kind, ticket type and Luma email lock (aria-busy): the POST already carries them,
// so what's changed now wouldn't be sent, and another event would hide the address just created
const LKD = ["sEvent", "sTier", "sPlat"], LKR = ["sRetMail"];
function lockAddr(v) {
  LKD.forEach(id => { const f = $(id); if (!f) return; if (v) { if (!f.disabled) { f.disabled = true; f.dataset.tflk = "1"; } f.setAttribute("aria-busy", "true"); } else if (f.dataset.tflk) { f.disabled = false; delete f.dataset.tflk; f.removeAttribute("aria-busy"); } });
  LKR.forEach(id => { const f = $(id); if (!f) return; f.readOnly = v; if (v) f.setAttribute("aria-busy", "true"); else f.removeAttribute("aria-busy"); });
  ["sKind", "sFlow"].forEach(id => { const g = $(id); if (!g) return; if (v) g.setAttribute("aria-busy", "true"); else g.removeAttribute("aria-busy"); g.style.pointerEvents = v ? "none" : ""; });
}
document.addEventListener("click", e => { if (TF.busy && e.target.closest && e.target.closest("#sKind,#sFlow")) { e.preventDefault(); e.stopPropagation(); } }, true);
function paint() {
  if (TF.busy) lockAddr(true); // the flows/Luma blocks can be rebuilt mid-request
  const card = $("sGo") && $("sGo").closest(".card"); if (!card) return;
  let box = $("sFirst");
  const active = on();
  if (!active) { if (box) box.remove(); const h = $("sTf3"); if (h) h.remove(); PRICE.forEach(id => show($(id), true)); show(document.querySelector('label[for="sPrice"]'), true); show($("sTierWrap"), true); return; }
  const l = cur(), held = !!(l && l.custody === "held");
  if (!box) { const a = $("sFlowWrap") || $("sTierWrap"); a.insertAdjacentHTML("afterend", '<div id="sFirst" aria-live="polite"></div>'); box = $("sFirst"); }
  const keep = $("tfMail") && document.activeElement === $("tfMail");
  const h = stepsH(l, "sell"); if (TF.last !== h || !box.innerHTML) { box.innerHTML = h; TF.last = h; }
  if (keep && $("tfMail")) $("tfMail").focus();
  // once a ticket is on its way the type and the email are fixed (they belong to that Dentro address)
  show($("sTierWrap"), !l); show($("sFlowWrap"), !l);
  PRICE.forEach(id => show($(id), held)); show(document.querySelector('label[for="sPrice"]'), held);
  const t3 = $("sTf3"); if (t3) t3.remove(); // step 3 is already named in the panel (one heading, not two)
  if (held && $("sGo")) $("sGo").textContent = TF.pub ? "Publishing…" : "Publish"; // the 2 s tick must not flip it back mid-publish
}
window.DentroSellFirst = { paint, on, cur, stepsH, drafts };
// re-paint after anything that rebuilds Sell (event, kind, Luma check, flows block)
const _rs = window.renderSell; window.renderSell = function () { _rs.apply(this, arguments); setTimeout(paint, 0); };
if (window.DentroLuma && DentroLuma.afterPaint) { const ap = DentroLuma.afterPaint; DentroLuma.afterPaint = function () { const r = ap.apply(this, arguments); setTimeout(paint, 0); return r; }; }
document.addEventListener("change", e => { if (e.target && e.target.id === "sEvent") { TF.fresh = false; setTimeout(paint, 30); } });
document.addEventListener("click", e => { if (e.target.closest && e.target.closest("#sKind")) setTimeout(paint, 30); });
let tick = 0; setInterval(() => { tick++; if (location.hash.startsWith("#sell")) paint(); const l = on() && cur(); if (l && l.custody !== "held" && !document.hidden && location.hash.startsWith("#sell") && tick % 4 === 0 && R.sync) R.sync().then(paint, () => {}); }, 2000);
async function getAddress() {
  if (TF.busy) return;
  const evid = evNow(); if (ev(evid).sideOnly) return toast(R.ERR.tickets_not_sold_for_this_event || "Tickets aren't sold for this event");
  let ex; try { ex = window.DentroFlows ? await DentroFlows.sellExtra() : {}; } catch (er) { const m = $("sRetMail"); if (m) { m.focus(); m.setAttribute("aria-invalid", "true"); } return toast(esc(er.message)); }
  const body = Object.assign({ client_id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), event_id: evid, kind: "transfer", tier: $("sTier").value, draft: true }, ex, window.DentroLuma ? DentroLuma.extra() : {});
  TF.busy = true; lockAddr(true); paint();
  try {
    const j = await call("/api/listings", { method: "POST", body, auth: "need" });
    TF.fresh = false; await R.sync();
    const l = (S.listings || []).find(x => x.id === j.listing.id); if (l && !l.cmail && j.listing.custody_email) l.cmail = j.listing.custody_email;
    toast("<i class=i-ok></i> Your Dentro address is ready · send the ticket there from Luma");
  } catch (er) { toast(emsg(er)); }
  finally { TF.busy = false; lockAddr(false); paint(); }
}
async function sim(id) {
  if (TF.sim) return; TF.sim = true; paint();
  try { const j = await call("/api/listings?custody_sim=1", { method: "POST", body: { id, scenario: "valid" }, auth: "need" }); await R.sync();
    const l = (S.listings || []).find(x => x.id === id);
    toast(l && l.custody === "held" ? "<i class=i-ok></i> Dentro has your ticket · set the price" : j.verdict === "review" ? "We got it · it needs a review" : "Got it · Dentro is accepting it on Luma"); }
  catch (er) { toast(emsg(er)); }
  finally { TF.sim = false; paint(); }
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-tfget],[data-tfsim],[data-tfnew],[data-tfgo]"); if (!t) return;
  e.preventDefault(); const d = t.dataset;
  if (d.tfget) getAddress();
  else if (d.tfsim) sim(d.tfsim);
  else if (d.tfnew) { TF.fresh = true; paint(); }
  else if (d.tfgo) { const l = (S.listings || []).find(x => x.id === d.tfgo); if (typeof closeM === "function") closeM(); if (l) { S.ev = l.ev; try { save(); } catch (_) {} } location.hash = "#sell"; setTimeout(() => { if ($("sEvent") && l) { $("sEvent").value = l.ev; $("sEvent").dispatchEvent(new Event("change", { bubbles: true })); } TF.fresh = false; paint(); }, 60); }
});
// step 3: Publish = PATCH {publish:true} on the held draft
const pub0 = R.publish;
R.publish = async () => {
  if (!on()) return pub0();
  const l = cur(); if (!l) return toast("Step 1 first · get your Dentro address and send your ticket");
  if (l.custody !== "held") return toast("Dentro doesn't have your ticket yet · step 2");
  const p = Math.round(+$("sPrice").value * 100) / 100, cr = ($("sCur") && $("sCur").value) || "";
  const bad = (w, t) => window.sellBad ? sellBad(w, t) : toast(t);
  if (!(p >= 1 && (cr ? (!window.PayAny || PayAny.toUsdc(p, cr) === null || PayAny.toUsdc(p, cr) <= 10000) : p <= 10000))) return bad("price", $("sPrice").value.trim() ? "Set a price between 1 and 10,000 USDC" : "Enter a price");
  const note = ($("sNote") && $("sNote").value || "").trim(); if (note.length > 280) return toast(R.ERR.bad_note);
  if (TF.pub) return;
  // while «Publishing…» runs the price, currency and note lock (aria-busy): what's typed now wouldn't be sent
  const btn = $("sGo"), lk = v => { TF.pub = v; btn.disabled = v; btn.textContent = v ? "Publishing…" : "Publish";
    ["sPrice", "sNote"].forEach(id => { const f = $(id); if (f) { f.readOnly = v; if (v) f.setAttribute("aria-busy", "true"); else f.removeAttribute("aria-busy"); } });
    const c = $("sCur"); if (c) { c.disabled = v; if (v) c.setAttribute("aria-busy", "true"); else c.removeAttribute("aria-busy"); } };
  lk(true);
  try {
    await call("/api/listings?id=" + encodeURIComponent(l.id), { method: "PATCH", body: { publish: true, price: p, currency: cr || null, note }, auth: "need" });
    document.dispatchEvent(new Event("dentro:published")); // draft.js clears the Sell draft
    if ($("sNote")) $("sNote").value = ""; $("sPrice").value = ""; await R.sync();
    toast("<i class=i-ok></i> Published · your ticket is live on the market"); S.ev = l.ev; S.kind = "all"; try { save(); } catch (_) {}
    // if the seller left Sell while «Publishing…» ran (another tab, Back), they stay where they went
    if (/^#sell/.test(location.hash)) location.hash = "#market";
  } catch (er) { toast(emsg(er)); }
  finally { lk(false); paint(); }
};
// My listings: a draft says what's missing, never its placeholder price; its sheet shows the 3 steps
const _ro = window.renderOrders;
window.renderOrders = function () { const r = _ro.apply(this, arguments); try { document.querySelectorAll("[data-lc]").forEach(c => { const l = (S.listings || []).find(x => x.id === c.dataset.lc); if (!l || !l.draft) return; const m = c.querySelector(".ttl .small"); if (m) m.textContent = ev(l.ev).name + " · no price yet"; const st = c.querySelector(".st"); if (st) st.textContent = l.custody === "held" ? "Set the price" : l.custody === "claim" ? "Dentro accepting it" : l.custody === "review" ? "Needs review" : "Send your ticket"; }); } catch (_) {} return r; };
const _oc = window.openCustody;
window.openCustody = function (lid) { const l = (S.listings || []).find(x => x.id === lid); if (!S.real || !l || !l.draft) return _oc.apply(this, arguments);
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">' + esc(l.tier || "Ticket") + '</h2><div class="small mut">' + esc(ev(l.ev).name) + ' · draft, no price yet</div><div id="sFirst" style="margin-top:12px">' + stepsH(l, "sheet") + "</div>"); $("mBody").dataset.l = lid; };
})();
