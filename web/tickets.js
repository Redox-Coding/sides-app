/* Dentro v13 · My tickets (TicketSwap-style purchase flow, design by Redox 2-Dec-2026). Loaded after real.js.
   Buyer: list of active and past tickets, the QR always at hand (saved on this device in IndexedDB so it works offline),
   every QR open logged on the server, "⚠️ Report a problem" until 24 h after the event (freezes the escrow on-chain).
   Seller: plain money line and evidence for 72 h after a report. Admin: both sides' evidence, QR open log, histories.
   No "did the QR work?" step any more: if nobody reports a problem, the escrow pays the seller 24 h after the event. */
(() => {
"use strict";
const R = window.RealUI; if (!R) return;
const esc = R.esc, call = R.call, emsg = R.emsg, H = 36e5;
const REASONS = ["QR rejected at the door", "Ticket was already used", "QR is unreadable or looks fake", "Wrong event or ticket type", "Event cancelled or moved", "Seller isn't answering", "Other"];
Object.assign(R.ERR, { photo_required: "Add a photo or screenshot · your last reports were rejected, so Dentro needs proof", bad_reason: "Pick what happened",
  evidence_window_closed: "The 72 h to add evidence are over", too_much_evidence: "You already sent 5 pieces of evidence", bad_photo: "Use a PNG, JPEG or WebP image",
  over_order_limit: "Beta limit: tickets up to the maximum price for now", escrow_cap_reached: "Dentro is at its beta payment limit right now · try again later",
  dispute_window_closed: "Too late to report · the window closed 24 h after the event" });
const CSS = document.createElement("style");
CSS.textContent = ".tkq{display:flex;flex-direction:column;align-items:center;gap:8px;margin:14px 0}.tkq img{width:min(260px,72vw);height:auto;background:#fff;border-radius:14px;padding:10px;image-rendering:pixelated}"
 + ".tkq .ph{width:min(260px,72vw);aspect-ratio:1;border:1px dashed var(--bd);border-radius:14px;display:flex;align-items:center;justify-content:center;text-align:center;padding:16px;font-size:13px;color:var(--mut)}"
 + ".tkm{margin-top:4px}.tkm b{display:block;margin-bottom:2px}.tkoff{font-size:12px;color:var(--mut)}.tkoff i{margin-right:4px}"
 + ".tksec{margin:18px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)}.tkcard .tkline{font-size:13px;color:var(--mut);margin-top:4px}"
 + ".tkcl{border:1px solid var(--bd);border-radius:12px;padding:10px 12px;margin-top:8px;font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere}.tkcl .who{font-size:12px;color:var(--mut);display:block;margin-bottom:2px}"
 + ".tkcl img{max-width:100%;border-radius:8px;margin-top:6px}.tkopen{font-size:13px;color:var(--mut)}.tkopen li{margin:2px 0}.tkrep{display:flex;flex-direction:column;gap:6px}.tkrep[aria-disabled=true] label.o{opacity:.6;cursor:default}"
 + ".tkrep label.o{display:flex;gap:10px;align-items:center;padding:10px 12px;border:1px solid var(--bd);border-radius:12px;cursor:pointer}.tkrep label.o.on{border-color:var(--warn);background:rgba(251,191,36,.08)}"
 + ".tkrep label.o input{width:18px!important;height:18px!important;min-height:0!important;flex:none;margin:0!important;padding:0!important;border:0!important;background:none!important;box-shadow:none!important;appearance:auto;-webkit-appearance:radio;accent-color:#f59e0b}.tkrep label.o{justify-content:flex-start;text-align:left;font-size:15px}"
 + ".tkph{max-width:120px;border-radius:8px;margin-top:6px}.tkwarn{border:1px solid #7f1d1d;background:rgba(239,68,68,.08);border-radius:12px;padding:10px 12px;font-size:13px;margin:10px 0}"
 + "details.tkd summary{cursor:pointer;color:var(--mut);margin:16px 0 6px}.tkq img.orig{image-rendering:auto}.tkorig{display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center}";
document.head.appendChild(CSS);

const real = o => S.real && o && o.real;
const mine = o => o.buyer === ME;
// 3-dic: reference end = the side event's own day (end of that local day) for QRs, the conference end for main tickets
const evEnd = l => refEnd(l);
const relOf = (o, l) => o.rel || (l && evEnd(l) ? evEnd(l) + 24 * H : 0);
// exact payout moment, with the viewer's time zone so "Mar 22, 11:59 PM" can't be misread
// 9-dic (QA humana M14): deadlines in the EVENT's local time ("Tue, Mar 23, 11:59 PM (Denver time)"), not UTC; device time if unknown
const fdtz = (t, l) => { const e = l && typeof ev === "function" ? ev(l.ev) : null, tz = e && e.tz, o = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
  try { if (tz) return new Date(t).toLocaleString("en-US", Object.assign({ timeZone: tz }, o)) + " (" + (e.city || tz.split("/").pop().replace(/_/g, " ")) + " time)"; } catch (_) {}
  return new Date(t).toLocaleString("en-US", Object.assign({ timeZoneName: "short" }, o)); };
R.fdtz = fdtz; // 10-dic: real.js uses it for the seller's "You get … automatically on" line
const afterWhat = l => l && l.kind === "qr" ? "24 h after the side event's day ends" : "24 h after the event";
const canReport = (o, l) => o.state === "unlocked" && Date.now() < relOf(o, l) - 60e3;
// 12-dic (Vacas): a sheet that waits for the network (full-screen QR) only opens if you're still where you tapped: same page, same sheet (or none)
const here = () => { const h = location.hash, m = $("m"), f = m && m.classList.contains("on") ? $("mBody").firstElementChild : null; return () => location.hash === h && (m && m.classList.contains("on") ? $("mBody").firstElementChild : null) === f; };
const WAIT = {}; // "qr:<id>" while it loads · a 2nd tap doesn't fetch again
const DET = {}; // GET /api/orders?id= extras (opens, claims, lost) by order id
const DERR = {}; // 12-dic (Vacas): that GET failed (500, no signal) → say so with Try again instead of an endless "Loading your QR…"
const QM = {};  // QR images in memory
const QO = {}, OT = {}, SHOWO = {}; // 3-dic: crop of the original QR (memory), "already asked the server for it", shown on screen

// ---------- QR saved on this device (IndexedDB) so the ticket opens without internet ----------
const DBP = new Promise(res => { try { const q = indexedDB.open("sides-tickets", 1); q.onupgradeneeded = () => q.result.createObjectStore("qr"); q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch (_) { res(null); } });
async function idb(mode, fn) { const db = await DBP; if (!db) return null; return new Promise(res => { try { const t = db.transaction("qr", mode); const q = fn(t.objectStore("qr")); t.oncomplete = () => res(q && q.result); t.onerror = () => res(null); } catch (_) { res(null); } }); }
const qkey = oid => (S.user && S.user.pid || "x") + ":" + oid;
const IMGRE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
async function qrLocal(oid) {
  if (QM[oid]) return QM[oid]; const v = await idb("readonly", s => s.get(qkey(oid)));
  if (v && IMGRE.test(v.img || "")) { QM[oid] = v.img; if (IMGRE.test(v.orig || "")) QO[oid] = v.orig; OT[oid] = !!v.ot; return v.img; } return null;
}
// withQr: also the crop of the original QR (3-dic, "Show original QR"), saved on the device next to the clean QR (offline)
async function fetchDetail(oid, withQr) {
  const j = await call("/api/orders?id=" + oid + (withQr ? "&qr=1&orig=1" : ""), { auth: "need" });
  const o = j.order || {}; delete DERR[oid]; DET[oid] = { opens: o.opens || { n: 0, list: [] }, claims: o.claims || [], lost: o.lost || 0, ct: o.custody_ticket || null, at: Date.now() };
  if (withQr && typeof o.qr === "string" && IMGRE.test(o.qr)) {
    QM[oid] = o.qr; OT[oid] = true; if (typeof o.qr_orig === "string" && IMGRE.test(o.qr_orig)) QO[oid] = o.qr_orig;
    await idb("readwrite", s => s.put({ img: o.qr, orig: QO[oid] || null, ot: 1, at: Date.now() }, qkey(oid)));
  }
  return o;
}
// Keep every active ticket's QR on the device (fetching it is not an "open": nothing is logged)
let PRE = false;
async function prefetch() {
  if (PRE || !S.real || !S.user || !navigator.onLine) return; PRE = true;
  // 4-dic: a held PDF / link ticket already saved by custody.js needs no refetch every minute
  try { for (const o of S.orders.filter(x => x.real && mine(x) && ["unlocked", "issue", "dispute"].includes(x.state))) if ((!(await qrLocal(o.id)) || !OT[o.id]) && !(R.ctLocal && await R.ctLocal(o))) await fetchDetail(o.id, true).catch(() => {}); }
  finally { PRE = false; }
}
async function wipeLocal() { for (const k in QM) delete QM[k]; for (const k in QO) delete QO[k]; for (const k in OT) delete OT[k]; await idb("readwrite", s => s.clear()); try { localStorage.removeItem("sides_qrq"); } catch (_) {} }
R.det = oid => DET[oid];
const _leave = R.leave; R.leave = function (m, wipe) { wipeLocal(); return _leave.apply(this, arguments); };

// ---------- QR open log (queued while offline, sent when back online) ----------
const LASTV = {};
function logOpen(oid, source) {
  if (source === "view") { if (LASTV[oid] && Date.now() - LASTV[oid] < 120e3) return; LASTV[oid] = Date.now(); }
  let q = []; try { q = JSON.parse(localStorage.getItem("sides_qrq") || "[]"); } catch (_) {}
  q.push({ id: oid, source: navigator.onLine ? source : "offline", client_at: new Date().toISOString() });
  try { localStorage.setItem("sides_qrq", JSON.stringify(q.slice(-60))); } catch (_) {}
  flushOpens();
}
let FL = false;
async function flushOpens() {
  if (FL || !navigator.onLine || !S.real || !S.user) return; let q = [];
  try { q = JSON.parse(localStorage.getItem("sides_qrq") || "[]"); } catch (_) {}
  if (!q.length) return; FL = true;
  try { await call("/api/orders?action=qr_open", { method: "POST", body: { opens: q.slice(0, 20) }, auth: "need" }); const rest = JSON.parse(localStorage.getItem("sides_qrq") || "[]").slice(q.slice(0, 20).length); localStorage.setItem("sides_qrq", JSON.stringify(rest)); if (DET[q[0].id]) DET[q[0].id].at = 0; }
  catch (_) {} finally { FL = false; }
}
addEventListener("online", () => { if (S.real && S.user) { flushOpens(); prefetch(); R.sync(); } });

// ---------- texts ----------
function money(o, l) {
  const rel = relOf(o, l);
  if (o.state === "unlocked") return ['', '<i class=i-lock></i><span class="tkm"><b>Your money is safe with Dentro</b>' + (rel ? "Seller gets paid on " + fdtz(rel, l) + " (" + afterWhat(l) + ")" : "Seller gets paid " + afterWhat(l)) + ' unless you report a problem.</span>'];
  if (o.state === "dispute" || o.state === "issue") return ['dis', '<i class=i-pause></i><span class="tkm"><b>Payment frozen · Dentro is checking</b>Nobody can move the money until Dentro decides' + (o.revDue ? ' (by ' + fdt(o.revDue) + ')' : ' (within 7 days)') + '.</span>'];
  if (o.state === "released") return ['rel', '<i class=i-ok></i><span class="tkm"><b>Completed</b>' + (o.res && o.res.to === "split" ? "Dentro split the payment: " + o.res.pct + "% to the seller, the rest back to you." : "The seller was paid.") + '</span>'];
  // 15-dic (#665, as the app): paid AFTER someone else -> no ticket; one signature and Dentro's arbiter refunds price + buyer fee
  if (o.state === "refund_due") return ['dis', '<i class=i-undo></i><span class="tkm"><b>Someone else paid first · no ticket for you</b>' + (o.race && o.race.refund === "arbiter" ? "Frozen for you · Dentro refunds it." : "Your money is safe in the escrow. Tap Get my money back (one signature, free).") + '</span>'];
  if (o.state === "refunded") return ['dis', '<i class=i-undo></i><span class="tkm"><b>Refunded</b>' + (typeof usdxH === "function" ? usdxH(o.price + o.feeB) : usdx(o.price + o.feeB)) + ' went back to your Dentro balance.</span>'];
  return ['', '<i class=i-clock></i><span>Payment not finished</span>'];
}
const CHIP = { refund_due: "↩︎ Refund due", unlocked: "Ready to use", issue: "⚠️ Problem reported", dispute: "⚠️ Problem reported", released: "Completed", refunded: "Refunded", pending: "Payment not finished" };
const placeOf = l => { const sd = l.kind === "qr" ? side(l.ev, l.side) : null, e = ev(l.ev); return sd ? sd.time + " · " + sd.place : e.dates + " · " + evWhere(e); };

// 9-dic (QA M11): four identical "Solana Builders Brea…" cards and no way to tell which one you just bought → each card says
// what you paid, who sold it and when you bought it.
function buyLine(o) {
  const sn = (typeof S !== "undefined" && S.users && S.users[o.seller] || {}).n, paid = (+o.price || 0) + (+o.feeB || 0) + (+o.feeN || 0);
  const d = o.at ? new Date(o.at) : null, when = d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ", " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
  // 11-dic: a held order is not paid yet — "Paid $5.18" next to "Payment not finished" contradicted itself
  return '<div class="small mut tkbuy">' + (o.state === "pending" ? "To pay " : "Paid ") + (typeof usdxH === "function" ? usdxH(paid) : "$" + paid.toFixed(2)) + (sn ? " · from " + sn : "") + (when ? " · " + when : "") + "</div>";
}
// ---------- My tickets (buyer list) ----------
const _ro = window.renderOrders;
window.renderOrders = function () {
  _ro();
  const seg = $("roleSeg"); if (seg) { const b = seg.querySelector('[data-r="buyer"]'); if (b) b.textContent = "My tickets"; }
  if (!S.real || location.hash.split("/")[1]) return;
  if (S.role !== "buyer") { $("ordTitle").textContent = "Sales"; return sellerChips(); }
  $("ordTitle").textContent = "My tickets";
  const box = $("ordList"); if (!S.synced && !S.orders.length) return; // real.js shows the skeleton / error
  const os = S.orders.filter(o => o.real && mine(o) && S.listings.some(l => l.id === o.listing));
  const act = os.filter(o => ["pending", "unlocked", "issue", "dispute", "refund_due"].includes(o.state)), past = os.filter(o => ["released", "refunded"].includes(o.state));
  const card = o => { const l = S.listings.find(x => x.id === o.listing); const m = money(o, l);
    const so = stubOf(l); // 4-dic: date stub like the market cards (when is it?) instead of a generic icon
    return '<article class="card ord tkcard" data-o="' + esc(o.id) + '" tabindex="0" aria-label="' + title(l) + ", " + CHIP[o.state] + '"><span class="tstub ' + (l.kind === "qr" ? "q" : "t") + '" aria-hidden="true"><b>' + so.mo + "</b><span>" + so.dd + "</span><small>" + so.hh + '</small></span><div class="ttl"><b>' + title(l) + '</b><div class="small mut">' + ev(l.ev).name + " · " + placeOf(l) + '</div>' + buyLine(o) + '<span class="st s-' + o.state + '" style="margin-top:6px">' + CHIP[o.state] + '</span>'
      + (o.state === "unlocked" ? '<div class="tkline"><i class=i-lock></i> Protected · you can report a problem until ' + (relOf(o, l) ? fdtz(relOf(o, l), l) : afterWhat(l)) + "</div>" : o.state === "dispute" || o.state === "issue" ? '<div class="tkline">Payment frozen while Dentro checks</div>' : "")
      // 16-dic: under the text, full width (beside it, it squeezed the title and the event into one word per line on a phone)
      + (o.state === "refund_due" && !(o.race && o.race.refund === "arbiter") ? '<button class="btn sec" style="margin-top:10px;width:100%" data-prefund="' + esc(o.id) + '"><i class=i-undo></i>Get my money back</button>' : "") + "</div>"
      + (o.state === "pending" || o.state === "refunded" || o.state === "refund_due" ? "" : '<button class="btn sec useqr" data-qr="' + esc(o.id) + '" aria-label="Show QR"><i class=i-qr></i>QR</button>') + "</article>"; }; // <article>, not role=button: the card holds the QR button
  let h = R.BETA + '<div class="small mut">Tickets you bought. Your QR is saved on this phone, so it opens even without internet at the door.</div>';
  h += '<div class="tksec">Active</div>' + (act.length ? '<div class="lst">' + act.map(card).join("") + "</div>" : emptyH("ticket", "No active tickets", "Tickets you buy show up here with their QR.", '<a class="btn sec" href="#market">Browse the market</a>'));
  if (past.length) h += '<div class="tksec">Past</div><div class="lst">' + past.map(card).join("") + "</div>";
  box.innerHTML = h;
  prefetch(); flushOpens();
};
function sellerChips() {
  document.querySelectorAll("#ordList .card.ord[data-o]").forEach(c => { const o = S.orders.find(x => x.id === c.dataset.o); if (!o || !o.real) return; const st = c.querySelector(".st");
    if (st && o.state === "unlocked") { const l = S.listings.find(x => x.id === o.listing), rel = relOf(o, l); st.textContent = rel ? "Sold · you get paid on " + fdtz(rel, l) : "Sold · paid " + afterWhat(l); }
    if (st && (o.state === "dispute" || o.state === "issue")) st.textContent = "⚠️ Buyer reported a problem"; });
}

// ---------- one ticket (buyer) ----------
const _oo = window.openOrder;
window.openOrder = function (oid) {
  const o = S.orders.find(x => x.id === oid);
  if (!real(o) || !mine(o) || o.state === "pending") return _oo(oid);
  if (location.hash !== "#orders/" + oid) { closeM(); location.hash = "#orders/" + oid; return; }
  const l = S.listings.find(x => x.id === o.listing); if (!l) return _oo(oid);
  S.role = "buyer"; CURO = oid; TH = null; draw(o, l);
  const d = DET[oid];
  if (!d || Date.now() - d.at > 30e3) fetchDetail(oid, !QM[oid]).then(() => { if (location.hash === "#orders/" + oid) draw(o, l); }).catch(() => {});
};
async function draw(o, l) {
  const box = $("ordList"); $("ordTitle").style.display = "none"; $("roleSeg").style.display = "none";
  const img = await qrLocal(o.id), d = DET[o.id], sd = l.kind === "qr" ? side(l.ev, l.side) : null, e = ev(l.ev), m = money(o, l), rel = relOf(o, l);
  let h = '<div><a href="#orders" class="back"><i class=i-left></i>My tickets</a><h1 style="margin:14px 0 2px">' + title(l) + '</h1><div class="small mut">' + e.name + " · " + placeOf(l) + '</div>';
  if (o.state !== "refunded") h += '<div class="tkq">' + (img ? '<img src="' + img + '" alt="Your ticket QR" data-qr="' + esc(o.id) + '">' : '<div class="ph">' + (navigator.onLine ? (l.kind === "transfer" && d ? '<span class="tkhold"><i class=i-shield></i><b>Held by Dentro for you</b>Dentro sends you the ticket before the event. It will show up right here.</span>' : DERR[o.id] ? '<span class="tkhold" role="alert"><b>Couldn\'t load your ticket</b><span class="small">' + esc(DERR[o.id]) + '</span><button class="btn sec" data-tkload="' + esc(o.id) + '">Try again</button></span>' : '<span><i class="i-spin"></i> Loading your QR…</span>') : "Your QR isn't saved on this phone yet. Open this ticket once with internet.") + "</div>")
    + (img ? '<button class="btn" data-qr="' + esc(o.id) + '"><i class=i-qr></i> Show QR full screen</button>' + (o.state === "released" ? '<div class="tkoff">Event over · kept as your receipt</div>' : '<div class="tkoff"><i class=i-ok></i>Saved on this phone · works offline</div>') : "")
    // 3-dic: the clean QR above is the default; the crop of the seller's original QR is one tap away (same content)
    + (img && (QO[o.id] || (!OT[o.id] && navigator.onLine)) ? '<button class="btn sec" data-tkorig="' + esc(o.id) + '" aria-expanded="' + !!(SHOWO[o.id] && QO[o.id]) + '">' + (SHOWO[o.id] && QO[o.id] ? "Hide original QR" : "Show original QR") + "</button>" : "")
    + (img && SHOWO[o.id] && QO[o.id] ? '<div class="tkorig"><img class="orig" src="' + QO[o.id] + '" alt="Original QR, cut from the seller\'s screenshot"><div class="tkoff">Original QR, cut from the seller\'s screenshot (same content as the clean one). Use it if the clean QR doesn\'t scan.</div></div>' : "") + "</div>";
  h += '<div class="lock ' + m[0] + '">' + m[1] + "</div>";
  if (canReport(o, l)) h += '<button class="btn bad sec" style="width:100%;margin-top:12px" data-tkrep="' + esc(o.id) + '">⚠️ Report a problem</button><div class="small mut" style="margin-top:6px">QR rejected, already used, wrong event…? Report it until ' + fdt(rel) + '. We freeze the payment while Dentro checks: if the ticket doesn\'t work, your money comes back to you.</div>';
  if (o.state === "dispute" || o.state === "issue") h += disputeBox(o, d, "buyer");
  if (o.state === "released" && !o.rated) h += '<label>Rate the seller</label><div class="thumbs" id="thumbs"><div data-th="up"><i class=i-up></i></div><div data-th="down"><i class=i-down></i></div></div><button class="btn" id="rateGo" data-rate="1" disabled>Send rating</button>';
  if (o.rated) h += '<div class="small mut" style="margin-top:8px">You rated ' + (o.rated === "up" ? "<i class=i-up></i>" : "<i class=i-down></i>") + "</div>";
  h += "<h2>Event</h2>" + (sd ? '<div class="row"><span>Side event</span><span style="text-align:right">' + sd.name + '</span></div><div class="row"><span>Host</span><span>' + sd.host + '</span></div><div class="row"><span>When</span><span class="m">' + sd.time + '</span></div><div class="row"><span>Where</span><span>' + sd.place + ' · <a href="' + dirUrl(sd.ll) + '" target="_blank" rel="noopener">Directions <i class=i-ext></i></a></span></div>' : '<div class="row"><span>Ticket</span><span>' + l.tier + '</span></div><div class="row"><span>When</span><span>' + e.dates + "</span></div>")
    + '<div class="row"><span>Conference</span><span>' + e.name + '</span></div><div class="row"><span>Where</span><span style="text-align:right">' + e.city + (e.venue ? " · " + e.venue : "") + "</span></div>";
  h += '<div class="row"><span>Seller</span><span>' + linkU(o.seller) + '</span></div>';
  if (d) h += '<div class="row"><span>QR opened</span><span>' + (d.opens.n ? d.opens.n + (d.opens.n === 1 ? " time" : " times") + " · last " + fdt(Date.parse(d.opens.list[0].client_at || d.opens.list[0].at)) : "not yet") + "</span></div>";
  h += '<details class="tkd"><summary>Payment details</summary><div class="row"><span>Price</span><span class="m">' + usd(o.price) + '</span></div><div class="row"><span>Dentro fee (2.5%)</span><span class="m">' + usdx(o.feeB) + '</span></div>' + (o.feeN ? '<div class="row"><span>Network</span><span class="m">' + usdx(o.feeN) + '</span></div>' : "") + '<div class="row t"><span>You paid</span><span class="m">' + usdx(o.price + o.feeB + (o.feeN || 0)) + ' ' + NET.usdc + '</span></div><div class="row"><span>Date</span><span>' + fdt(o.at) + "</span></div>"
    + (rel ? '<div class="row"><span>Seller paid on</span><span>' + fdtz(rel, l) + "</span></div>" : "")
    + '<div class="row"><span>Network</span><span>' + (NET.test ? "Solana devnet (test)" : "Solana") + '</span></div>' + (o.escrow ? '<div class="row"><span>Escrow</span><a class="m" href="https://explorer.solana.com/address/' + esc(o.escrow) + NET.q + '" target="_blank" rel="noopener">' + short(o.escrow) + " <i class=i-ext></i></a></div>" : "")
    + (o.sigs.length ? '<div class="row"><span>Transactions</span><span>' + o.sigs.map(s => '<a href="https://explorer.solana.com/tx/' + esc(s.sig) + NET.q + '" target="_blank" rel="noopener">' + esc({ create: "Paid", confirm: "Released", dispute: "Frozen", issue: "Frozen", resolve: "Decision", auto_released: "Auto payout" }[s.k] || s.k) + " <i class=i-ext></i></a>").join(" · ") + "</span></div>" : "")
    + '<div class="row"><span>Order</span><span class="m">' + esc(o.id.slice(0, 8)) + "…</span></div></details>";
  h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn sec" data-chat="' + esc(o.id) + '"><i class=i-chat></i> Chat with the seller</button></div></div>';
  const wasOpen = !!box.querySelector("details.tkd[open]");
  // 12-dic (Vacas, devolución #479): the 20 s sync redraw took the cursor out of the ticket email box while typing → put it back (caret at the end; email inputs have no selection API, hence the type swap)
  const fa = document.activeElement, fid = fa && fa.id && box.contains(fa) && fa.matches("input,textarea") ? fa.id : "";
  box.innerHTML = h; if (wasOpen) { const dd = box.querySelector("details.tkd"); if (dd) dd.open = true; }
  if (R.afterTicket) R.afterTicket(o, l, box); // 4-dic: the ticket Dentro held (custody.js)
  if (fid) { const x = $(fid); if (x && x !== document.activeElement && !x.readOnly) { x.focus({ preventScroll: true }); const ty = x.type; try { if (ty === "email") x.type = "text"; x.setSelectionRange(x.value.length, x.value.length); } catch (_) {} x.type = ty; } }
  // 9-dic (QA humana M3): visiting the order page is not "opening the QR": only full screen / original QR count (proof in disputes)
  if (!img && navigator.onLine && !DET[o.id] && !DERR[o.id]) fetchDetail(o.id, true).then(() => { if (location.hash === "#orders/" + o.id) draw(o, l); }).catch(er => { if (DET[o.id]) return; DERR[o.id] = emsg(er); if (location.hash === "#orders/" + o.id) draw(o, l); });
}
function disputeBox(o, d, who) {
  const dAt = o.dispAt || Date.now(), evDue = o.evDue || dAt + 72 * H, rev = o.revDue || dAt + 7 * 864e5;
  let h = '<div class="card disp" style="margin-top:12px"><b><i class=i-shield></i> Problem reported</b><ul class="tl"><li class="done">Reported · ' + fdt(dAt) + (o.reason ? " · " + o.reason : "") + "</li>"
    + '<li class="' + (Date.now() > evDue ? "done" : "now") + '">Seller can send evidence until ' + fdt(evDue) + "</li>"
    + '<li class="' + (o.res ? "done" : "") + '">Dentro decides by ' + fdt(rev) + ' <span class="cd" data-cd="' + rev + '">' + cdTxt(rev) + "</span></li></ul>"
    + '<div class="net"><i class=i-lock></i><span>Safety net: if Dentro hasn\'t decided within 30 days, ' + (who === "buyer" ? "you get" : "the buyer gets") + ' a full refund automatically.</span></div>';
  if (d && d.claims.length) h += d.claims.map(c => '<div class="tkcl"><span class="who">' + (c.role === "buyer" ? (who === "buyer" ? "You" : "Buyer") : (who === "seller" ? "You" : "Seller")) + " · " + (c.kind === "report" ? "report" : "evidence") + " · " + fdt(Date.parse(c.at)) + "</span>" + esc(c.reason ? c.reason + (c.body ? " — " : "") : "") + esc(c.body || "") + (c.photo ? '<div class="small mut">📎 photo sent to Dentro</div>' : "") + "</div>").join("");
  if (Date.now() < evDue && o.state === "dispute") h += '<button class="btn sec" style="width:100%;margin-top:10px" data-tkev="' + esc(o.id) + '">' + (who === "seller" ? "Add your evidence" : "Add more evidence") + "</button>";
  // 9-dic (QA humana M2): the buyer can take the complaint back while Dentro hasn't decided (real.js asks again before paying)
  if (who === "buyer" && !o.res) h += '<button class="btn sec" style="width:100%;margin-top:10px" data-relask="' + esc(o.id) + '"><i class=i-ok></i> I got in · pay the seller</button><div class="small mut" style="margin-top:6px">The QR worked after all, or you reported by mistake? Withdraw your complaint.</div>';
  return h + "</div>";
}

// ---------- full-screen QR ----------
const _oq = window.openQR;
window.openQR = async function (oid) {
  const o = S.orders.find(x => x.id === oid);
  if (!real(o) || !mine(o)) return _oq(oid);
  if (WAIT["qr:" + oid]) return; const still = here();
  const l = S.listings.find(x => x.id === o.listing); let img = await qrLocal(oid);
  if (!img && navigator.onLine) { toast("Loading your QR…"); WAIT["qr:" + oid] = 1; try { await fetchDetail(oid, true); img = QM[oid]; } catch (e) { return still() && toast("Couldn't load the QR · " + emsg(e)); } finally { delete WAIT["qr:" + oid]; } }
  if (!still()) return;
  if (!img) return toast("Your QR isn't saved on this phone yet · open it once with internet");
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><div style="text-align:center"><b style="font-size:18px">' + title(l) + '</b><div class="small mut">' + placeOf(l) + '</div><div class="qrbig" style="margin:16px 0"><img src="' + img + '" alt="Your ticket QR" style="background:#fff;padding:12px;border-radius:14px"></div><div class="small mut">' + (o.state === "released" ? "Event over · kept as your receipt" : "Turn your brightness up and show it at the door") + "</div></div>");
  logOpen(oid, "full");
};

// ---------- ⚠️ Report a problem ----------
let RP = { r: null, photo: null };
async function shrinkPhoto(file) {
  const url = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
  const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const k = Math.min(1, 1400 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  for (const q of [0.85, 0.7, 0.55, 0.4]) { const d = c.toDataURL("image/jpeg", q); if (d.length < 1.5e6) return d; }
  throw new Error("bad_photo");
}
function photoInput(id) { return '<label for="' + id + '">Photo or screenshot <span class="mut">(' + (id === "tkPh" && RP.need ? "required" : "optional") + ')</span></label><input type="file" id="' + id + '" accept="image/*"><div id="' + id + 'P"></div>'; }
async function openReportSheet(oid) {
  const o = S.orders.find(x => x.id === oid); if (!o) return;
  RP = { r: null, photo: null, need: false, oid };
  if (!DET[oid] && navigator.onLine) await fetchDetail(oid, false).catch(() => {});
  RP.need = !!(DET[oid] && DET[oid].lost >= 2);
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">⚠️ Report a problem</h2><div class="small mut"><b>If the ticket doesn\'t work, your money comes back to you.</b> We freeze the payment right away, so the seller can\'t be paid while Dentro checks. The seller can answer with evidence for 72 h and Dentro decides within 7 days: refund, pay the seller, or split.</div>'
    + (RP.need ? '<div class="tkwarn">Dentro rejected 2 of your earlier reports. You can still report, but a photo is required and Dentro will review it by hand.</div>' : "")
    + '<label>What happened?</label><div class="tkrep" role="radiogroup">' + REASONS.map((r, i) => '<label class="o" data-tkr="' + i + '"><input type="radio" name="tkr" value="' + i + '"> ' + r + "</label>").join("") + "</div>"
    + '<label for="tkTxt">Tell us more <span class="mut">(optional)</span></label><textarea id="tkTxt" maxlength="1000" placeholder="e.g. the scanner said Not valid at 21:05"></textarea>' + photoInput("tkPh")
    + '<button class="btn bad" style="width:100%;margin-top:14px" data-tkgo="' + esc(oid) + '" disabled aria-describedby="tkRepErr">Freeze payment and report</button><div id="tkRepErr" class="small" role="alert" style="color:#f87171;margin-top:6px;white-space:normal"></div><div class="small mut" style="margin-top:6px">You\'ll approve one step in your Dentro wallet. False reports count against your account.</div>');
}
async function reportGo(oid) {
  const o = S.orders.find(x => x.id === oid); if (!o || RP.r === null) return;
  if (RP.need && !RP.photo) return phBad(R.ERR.photo_required);
  if (R.busy()) return; R.busy(true); repErr("");
  // 11-dic (Vacas): while it froze the payment, tapping another reason re-enabled the button and moved the mark, and the text/photo stayed editable -> lock the whole sheet (aria-busy) until it answers; all comes back if it fails
  const btn = document.querySelector("[data-tkgo]"); repLock(true); if (btn) btn.textContent = "Freezing the payment…";
  try {
    const j = await call("/api/orders?action=report", { method: "POST", body: { id: oid, reason: REASONS[RP.r], detail: ($("tkTxt").value || "").trim().slice(0, 1000), photo: RP.photo || undefined }, auth: "need" });
    let st = j.state;
    if (j.tx) { toast("Approve in your Dentro wallet…"); st = await R.submit(oid, await R.signTx(j.tx, j.sign_with, { op: "complaint" })); if (st === "failed") throw new Error("tx_failed"); }
    // 12-dic (Vacas): if you left the order while it synced after the sheet closed (another tab, Back), openOrder() pulled you back to it → only redraw if you're still on the order
    repLock(false); closeM(); delete DET[oid]; await R.sync(); toast(st === "dispute" ? "<i class=i-pause></i> Payment frozen · Dentro will check it" : "Sent · confirming…"); if (location.hash === "#orders/" + oid) openOrder(oid);
  } catch (e) { repLock(false); if (btn) btn.textContent = "Freeze payment and report"; repErr(emsg(e)); }
  finally { R.busy(false); }
}
// 12-dic (Vacas, #488): if it failed, the reason was only a toast at the top of the screen (over the first reason) gone in 3-4 s → say it in red under the button, like Add evidence; cleared when you send again
function repErr(t) { const e = $("tkRepErr"); if (e) e.textContent = t || ""; else if (t) toast(t); }
// 11-dic (Vacas): while it froze the payment / sent evidence, ✕, a tap outside, Escape and Android Back closed the sheet; the request went on and if it
// failed the error was a toast and the text/photo were gone. Now the sheet stays (same lock as «Pay the seller?», real.js relLock) until it answers.
function repLock(on) {
  RP.lock = on; if (R.relLock) R.relLock(on);
  const b = document.querySelector("[data-tkgo]"); if (b) { b.disabled = on; if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy"); }
  const g = document.querySelector(".tkrep"); if (g) { if (on) g.setAttribute("aria-disabled", "true"); else g.removeAttribute("aria-disabled"); g.querySelectorAll("input").forEach(x => x.disabled = on); }
  const t = $("tkTxt"); if (t) t.readOnly = on; const f = $("tkPh"); if (f) f.disabled = on;
}
function openEvidence(oid) {
  RP = { r: null, photo: null, oid };
  const o = S.orders.find(x => x.id === oid);
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">' + (o && !mine(o) ? "Your side of the story" : "Add evidence") + '</h2><div class="small mut">Only Dentro sees photos. ' + (o && !mine(o) ? "For example: a screenshot of the event page showing the ticket is valid and not checked in, or that it's in your name and the host allows transfers." : "For example: a photo of the scanner screen.") + '</div><label for="tkEv">What should Dentro know?</label><textarea id="tkEv" maxlength="1000" aria-describedby="tkEvErr"></textarea><div id="tkEvErr" class="small" role="alert" style="color:#f87171;margin-top:6px;white-space:normal"></div>' + photoInput("tkEvPh") + '<button class="btn" style="width:100%;margin-top:14px" data-tkevgo="' + esc(oid) + '">Send to Dentro</button>');
}
// 11-dic (Vacas): with a photo required (2 rejected reports) the label said "(optional, required for you)" and sending without one only flashed a toast -> say it under the photo field (role=alert), mark it and move focus there; clears once a photo is added
function phBad(t, id) {
  id = id || "tkPh"; const i = $(id); if (!i) return toast(t);
  let e = $(id + "Err"); if (!e) { if (!t) return; e = document.createElement("div"); e.id = id + "Err"; e.className = "small"; e.setAttribute("role", "alert"); e.style.cssText = "color:var(--neg);margin-top:6px;white-space:normal"; ($(id + "P") || i).after(e); }
  e.textContent = t || "";
  if (t) { i.setAttribute("aria-invalid", "true"); i.setAttribute("aria-describedby", id + "Err"); i.focus(); } else { i.removeAttribute("aria-invalid"); i.removeAttribute("aria-describedby"); e.remove(); }
}
function evBad(t) {
  const i = $("tkEv"), e = $("tkEvErr");
  if (e) e.textContent = t || ""; else if (t) toast(t);
  if (i) { if (t) { i.setAttribute("aria-invalid", "true"); i.focus(); } else i.removeAttribute("aria-invalid"); }
}
document.addEventListener("input", e => { if (e.target && e.target.id === "tkEv" && e.target.getAttribute("aria-invalid") === "true") evBad(""); });
async function evidenceGo(oid) {
  // 11-dic (Vacas): sending it empty only flashed a toast and left the box unmarked -> say it under the box (role=alert), mark it and keep the cursor there, like the email fields (#449).
  const body = ($("tkEv").value || "").trim(); if (!body && !RP.photo) { evBad("Write what happened or add a photo"); return; }
  // 11-dic (Vacas): the button only greyed out while the photo uploaded (can take seconds on mobile data) -> say it's sending
  const btn = document.querySelector("[data-tkevgo]"); if (btn && btn.disabled) return; if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.textContent = "Sending…"; } evLock(true);
  try { await call("/api/orders?action=evidence", { method: "POST", body: { id: oid, body, photo: RP.photo || undefined }, auth: "need" }); evLock(false); closeM(); delete DET[oid]; toast("<i class=i-ok></i> Sent to Dentro"); openOrder(oid); }
  catch (e) { evLock(false); if (btn) { btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = "Send to Dentro"; } evBad(emsg(e)); }
}
// text and photo can't change while «Sending…» runs (what you'd type wasn't sent), and the sheet can't close
function evLock(on) {
  if (R.relLock) R.relLock(on);
  const t = $("tkEv"); if (t) { t.readOnly = on; if (on) t.setAttribute("aria-busy", "true"); else t.removeAttribute("aria-busy"); }
  const f = $("tkEvPh"); if (f) f.disabled = on;
}
document.addEventListener("change", async e => {
  const t = e.target; if (!t || (t.id !== "tkPh" && t.id !== "tkEvPh") || !t.files || !t.files[0]) return;
  // 16-dic (Vacas): a file the browser can't open (Android HEIC, a PDF, a broken JPG) set RP.photo=null but left the earlier good photo on screen,
  // so the report/evidence went WITHOUT a photo while it looked attached, and the reason was a 3 s toast → keep the earlier photo (it's what is sent),
  // clear the input and say it under the photo field (role=alert, like «photo required»)
  try { RP.photo = await shrinkPhoto(t.files[0]); $(t.id + "P").innerHTML = '<img class="tkph" src="' + RP.photo + '" alt="Your photo">'; if (t.id === "tkEvPh") evBad(""); phBad("", t.id); }
  catch (_) { t.value = ""; phBad("That file can't be opened · " + (RP.photo ? "your earlier photo is still attached · " : "") + "use a PNG, JPEG or WebP photo or screenshot", t.id); }
});
document.addEventListener("click", e => {
  const t = e.target.closest("[data-tkload],[data-tkadm],[data-tkrep],[data-tkr],[data-tkgo],[data-tkev],[data-tkevgo],[data-tkorig]"); if (!t) return; const d = t.dataset;
  if (d.tkr !== undefined) { if (RP.lock) { e.preventDefault(); return; } RP.r = +d.tkr; document.querySelectorAll(".tkrep label.o").forEach(x => x.classList.toggle("on", +x.dataset.tkr === RP.r)); const b = document.querySelector("[data-tkgo]"); if (b) b.disabled = false; return; }
  e.preventDefault(); e.stopPropagation();
  if (d.tkadm) { const z = $("tkAdm"); if (z) z.remove(); if (ADMX && ADMX.id === d.tkadm && location.hash === "#admin/" + d.tkadm) R.adminCase(ADMX); return; }
  if (d.tkload) { delete DERR[d.tkload]; t.disabled = true; t.textContent = "Loading…"; return window.openOrder(d.tkload); }
  if (d.tkrep) return openReportSheet(d.tkrep);
  if (d.tkgo) return reportGo(d.tkgo);
  if (d.tkev) return openEvidence(d.tkev);
  if (d.tkevgo) return evidenceGo(d.tkevgo);
  if (d.tkorig) return toggleOrig(d.tkorig);
}, true);
async function toggleOrig(oid) {
  const o = S.orders.find(x => x.id === oid), l = o && S.listings.find(x => x.id === o.listing); if (!o || !l) return;
  if (SHOWO[oid]) { SHOWO[oid] = false; return draw(o, l); }
  // 12-dic (Vacas): if you left the order while it loaded (My tickets, another tab), draw() painted the order over where you went and
  // logged a «full» QR open you never saw; a 2nd tap fetched it again and logged 2 opens. Now: Loading… on the button, one fetch, only if still here.
  if (!QO[oid] && navigator.onLine) {
    if (WAIT["orig:" + oid]) return; const still = here(), bt = [...document.querySelectorAll("[data-tkorig]")].find(x => x.dataset.tkorig === oid);
    WAIT["orig:" + oid] = 1; if (bt) { bt.setAttribute("aria-busy", "true"); bt.textContent = "Loading the original QR…"; }
    try { await fetchDetail(oid, true); } catch (e) { if (bt && bt.isConnected) { bt.removeAttribute("aria-busy"); bt.textContent = "Show original QR"; } return still() && toast("Couldn't load it · " + emsg(e)); } finally { delete WAIT["orig:" + oid]; }
    if (!still()) return;
  }
  if (!QO[oid]) { draw(o, l); return toast(navigator.onLine ? "The original QR isn't available for this ticket · use the clean one" : "Open this ticket once with internet to save the original QR"); }
  SHOWO[oid] = true; logOpen(oid, "full"); draw(o, l);
}

// ---------- seller view of a sold order (real.js draws it, we add the dispute box) ----------
R.afterOrder = (o, box) => {
  if (mine(o)) return;
  box.querySelectorAll(".mact").forEach(x => { if (/Report a problem with this order/.test(x.textContent)) x.innerHTML = "<i class=i-flag></i> Report this order to Dentro"; });
  if (o.state !== "dispute" && o.state !== "issue") return;
  box.querySelectorAll(".card.disp").forEach(x => { if (!x.closest(".tkseller")) x.remove(); }); // app.js dispute card: same info, ours has the evidence
  const put = () => { const old = box.querySelector(".tkseller"); const html = '<div class="tkseller">' + disputeBox(o, DET[o.id], "seller") + "</div>"; if (old) old.outerHTML = html; else { const lk = box.querySelector(".lock"); if (lk) lk.insertAdjacentHTML("afterend", html); else box.insertAdjacentHTML("beforeend", html); } };
  put(); if (!DET[o.id] || Date.now() - DET[o.id].at > 30e3) fetchDetail(o.id, false).then(() => { if (location.hash === "#orders/" + o.id) put(); }).catch(() => {});
};

// ---------- Admin: one case with both sides ----------
let ADMX = null; // 12-dic (Vacas): the open case, for Try again on the evidence
R.adminCase = async x => {
  const B = $("admBody"); if (!B) return; ADMX = x;
  const dec = [...B.querySelectorAll("h2")].find(x => x.textContent === "Decision"); // evidence first, then the decision buttons
  const ph = '<div id="tkAdm"><div class="small mut" style="margin-top:12px"><i class="i-spin"></i> Loading evidence and QR log…</div></div>';
  if (dec) dec.insertAdjacentHTML("beforebegin", ph); else B.insertAdjacentHTML("beforeend", ph);
  let c; try { c = (await call("/api/admin?view=case&id=" + x.id, { auth: "need" })).case; } catch (e) { const z = $("tkAdm"); if (z && location.hash === "#admin/" + x.id) z.innerHTML = '<div class="small" style="color:var(--neg)">Couldn\'t load the evidence · ' + esc(emsg(e)) + '</div><button class="btn sec" data-tkadm="' + esc(x.id) + '" style="margin-top:8px">Try again</button>'; return; }
  const z = $("tkAdm"); if (!z || location.hash !== "#admin/" + x.id) return;
  const t = s => s ? fdt(Date.parse(s)) : "—", end = Date.parse(c.event_end || ""), rel = ms => ms >= 48 * H ? Math.round(ms / 864e5) + " days" : ms >= H ? Math.round(ms / H) + " h" : Math.round(ms / 6e4) + " min";
  let h = "";
  if (c.claim_flag) h += '<div class="tkwarn"><b>Repeat complainer.</b> This buyer lost ' + c.buyer.lost + " earlier complaints. The money is frozen as usual; decide on the evidence.</div>";
  h += '<h2>Deadlines</h2><div class="row"><span>Paid</span><span>' + t(c.paid_at) + '</span></div><div class="row"><span>Event ends</span><span>' + t(c.event_end) + '</span></div><div class="row"><span>Reported</span><span>' + t(c.dispute_at) + '</span></div><div class="row"><span>Seller evidence until</span><span>' + t(c.evidence_due) + '</span></div><div class="row"><span>Decide by (7 days)</span><span>' + t(c.review_due) + "</span></div>";
  h += "<h2>Evidence</h2>" + (c.claims.length ? c.claims.map(k => '<div class="tkcl"><span class="who">' + (k.role === "buyer" ? "Buyer" : "Seller") + " · " + k.kind + " · " + t(k.created_at) + "</span>" + esc((k.reason ? k.reason + (k.body ? " — " : "") : "") + (k.body || "")) + (k.photo ? '<img src="' + k.photo + '" alt="Evidence photo">' : "") + "</div>").join("") : '<div class="small mut">No written report (old "QR didn\'t work" flow).</div>');
  h += '<h2>QR the buyer bought</h2>' + (c.qr ? '<div class="tkq"><img src="' + c.qr + '" alt="Listing QR"></div>' : '<div class="small mut">No image</div>')
    + (typeof c.qr_crop === "string" && IMGRE.test(c.qr_crop) ? '<div class="small mut">Original QR (crop of the seller\'s screenshot, what the buyer sees under "Show original QR")</div><div class="tkq"><img class="orig" src="' + c.qr_crop + '" alt="Original QR crop"></div>' : "") + (c.note ? '<div class="note">' + esc(c.note) + "</div>" : "") + '<div class="small mut">Listed ' + t(c.listed_at) + "</div>";
  h += "<h2>QR opened by the buyer (" + c.opens.length + ")</h2>" + (c.opens.length ? '<ul class="tkopen">' + c.opens.map(p => { const at = Date.parse(p.client_at || p.at); const late = p.client_at && Date.parse(p.at) - at > 90e3; return "<li>" + fdt(at) + " · " + esc(p.source === "full" ? "full screen" : "ticket page") + (p.source === "offline" || late ? " · offline, sent " + fdt(Date.parse(p.at)) : "") + (end ? " · " + rel(Math.abs(end - at)) + (at < end ? " before" : " after") + " the event ends" : "") + "</li>"; }).join("") + "</ul>" : '<div class="small mut">Never opened in the app.</div>');
  const bs = c.buyer.stats || {}, ss = c.seller.stats || {};
  h += '<h2>Buyer history</h2><div class="row"><span>Complaints before</span><span>' + c.buyer.complaints.length + " · lost " + c.buyer.lost + "</span></div>" + c.buyer.complaints.slice(0, 8).map(k => '<div class="row"><span>' + t(k.at) + " · " + esc(k.reason || "") + "</span><span>" + esc(k.outcome) + "</span></div>").join("") + '<div class="row"><span>Ratings</span><span>👍 ' + (bs.u || 0) + " · 👎 " + (bs.d || 0) + "</span></div>";
  h += '<h2>Seller history</h2><div class="row"><span>Completed sales</span><span>' + c.seller.sales + '</span></div><div class="row"><span>Disputes</span><span>' + c.seller.disputes + " · refunded to buyer " + c.seller.lost + '</span></div><div class="row"><span>Ratings</span><span>👍 ' + (ss.u || 0) + " · 👎 " + (ss.d || 0) + "</span></div>";
  z.innerHTML = h;
};

setInterval(() => { if (S.real && S.user && navigator.onLine) { flushOpens(); prefetch(); } }, 60e3);
if (S.real && S.user) setTimeout(() => { flushOpens(); prefetch(); }, 3000);
// real.js already routed before this file loaded: draw the ticket page with this file's views right away (matters offline,
// where the first sync can hang for a while before it re-renders).
if (S.real && S.user && /^#orders/.test(location.hash || "")) { try { route(); } catch (_) {} }
})();
