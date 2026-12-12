/* Dentro · delivery of the tickets Dentro holds (General Admission custody, decision by Redox 4-Dec-2026). Loaded after tickets.js.
   Dentro keeps the seller's ticket until someone buys it (-> the BUYER gets it in My tickets) or the seller cancels the listing
   (-> it goes back to the SELLER). A refund also sends it back to the seller. The server decides and records it once
   (api/_custody.js); this file only shows it:
   - Buyer: the ticket on its page. A QR image is handled by tickets.js like any QR (the server returns it as the order's QR);
     a PDF / Wallet pass / claim link is shown here and saved on this phone (IndexedDB sides-tickets, key <profile>:<order>:c)
     so it opens without internet. After a refund the copy on this phone is deleted.
   - Seller: "Returned to you" in Sales with the ticket to download, and a plain line on the sold order. */
(() => {
"use strict";
const R = window.RealUI; if (!R) return;
const esc = R.esc, call = R.call, emsg = R.emsg, HELD = ["unlocked", "issue", "dispute", "released"];
const CSS = document.createElement("style");
CSS.textContent = ".ctk{border:1px solid var(--bd);border-radius:14px;padding:14px;margin:14px 0;display:flex;flex-direction:column;gap:8px;text-align:left}"
 + ".ctk .hd{display:flex;gap:10px;align-items:flex-start}.ctk .hd i{font-size:22px;color:var(--ok,#22c55e);flex:none}.ctk .hd b{display:block}.ctk ol{margin:4px 0 0 18px;padding:0;font-size:14px}.ctk ol li{margin:4px 0}"
 + ".ctk .btn{width:100%}.ctk .row2{display:flex;gap:8px}.ctk .row2 .btn{flex:1}.ctst{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;background:rgba(34,197,94,.12);color:var(--ok,#22c55e);margin-top:4px}"
 + ".ctst.back{background:rgba(148,163,184,.15);color:var(--mut)}";
document.head.appendChild(CSS);

// ---------- this phone's copy (same IndexedDB as the QRs, so signing out wipes it too) ----------
const DBP = new Promise(res => { try { const q = indexedDB.open("sides-tickets", 1); q.onupgradeneeded = () => q.result.createObjectStore("qr"); q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch (_) { res(null); } });
async function idb(mode, fn) { const db = await DBP; if (!db) return null; return new Promise(res => { try { const t = db.transaction("qr", mode); const q = fn(t.objectStore("qr")); t.oncomplete = () => res(q && q.result); t.onerror = () => res(null); } catch (_) { res(null); } }); }
const pid = () => (S.user && S.user.pid) || "x";
const MEM = {}, GONE = {};
async function local(oid) { if (MEM[oid]) return MEM[oid]; const v = await idb("readonly", s => s.get(pid() + ":" + oid + ":c")); if (v && v.meta) MEM[oid] = v; return v && v.meta ? v : null; }
async function getBlob(url) { const t = await R.tok(); const r = await fetch(url, { headers: { authorization: "Bearer " + t } }); if (!r.ok) throw new Error(r.status === 404 ? "not_found" : "http_" + r.status); return r.blob(); }
async function saveBuyer(oid, ct) {
  const files = [];
  for (const f of ct.files || []) { try { files.push({ i: f.i, name: f.name, mime: f.mime, blob: await getBlob("/api/orders?id=" + encodeURIComponent(oid) + "&ticket_file=" + f.i) }); } catch (_) {} }
  const v = { meta: ct, files, at: Date.now() }; MEM[oid] = v;
  await idb("readwrite", s => s.put(v, pid() + ":" + oid + ":c")); return v;
}
async function drop(oid) { // refund: the ticket is the seller's again, nothing of it stays on the buyer's phone
  if (GONE[oid]) return; GONE[oid] = 1; delete MEM[oid];
  await idb("readwrite", s => { s.delete(pid() + ":" + oid); return s.delete(pid() + ":" + oid + ":c"); });
}
const complete = v => v && v.meta && v.meta.status === "delivered" && v.files.length >= (v.meta.files || []).length;
R.ctLocal = async o => complete(await local(o.id)); // tickets.js prefetch: a non-QR ticket already on this phone needs no refetch

let BUSY = false;
async function syncBuyer() {
  if (BUSY || !S.real || !S.user || !navigator.onLine) return; BUSY = true;
  try {
    for (const o of S.orders.filter(x => x.real && x.buyer === ME)) {
      const l = S.listings.find(x => x.id === o.listing); if (!l || l.kind !== "transfer") continue;
      if (o.state === "refunded") { await drop(o.id); continue; }
      if (!HELD.includes(o.state) || complete(await local(o.id))) continue;
      const d = R.det && R.det(o.id), ct = d && d.ct ? d.ct : ((await call("/api/orders?id=" + o.id, { auth: "need" })).order || {}).custody_ticket;
      if (ct && ct.status === "delivered" && ((ct.files || []).length || ct.link)) await saveBuyer(o.id, ct);
    }
  } catch (_) {} finally { BUSY = false; }
}

// ---------- buyer: the ticket page ----------
const KIND = { pdf: "PDF ticket", pkpass: "Wallet pass", qr: "QR ticket", link: "Ticket link" };
function fileBtns(oid, v) {
  return (v.files || []).map(f => f.mime === "application/pdf" ? '<div class="row2"><button class="btn" data-ctopen="' + esc(oid) + ":" + f.i + '"><i class=i-ticket></i> Open ticket (PDF)</button><button class="btn sec" data-ctdl="' + esc(oid) + ":" + f.i + '">Save</button></div>'
    : f.mime === "application/vnd.apple.pkpass" ? '<button class="btn" data-ctdl="' + esc(oid) + ":" + f.i + '"><i class=i-ticket></i> Add to Apple Wallet</button>'
    : '<button class="btn sec" data-ctdl="' + esc(oid) + ":" + f.i + '">Save the ticket image</button>').join("");
}
function linkSteps(link, host, second) {
  return '<ol><li>Tap <b>Claim your ticket</b>. It opens ' + esc(host || "the event's ticket site") + ".</li><li>Sign in or create a free account there, with your own email.</li><li>Accept the ticket. It's then in your name, ready for the door.</li></ol>"
    + '<a class="btn' + (second ? " sec" : "") + '" href="' + esc(link) + '" target="_blank" rel="noopener noreferrer"><i class=i-ext></i> Claim your ticket</a><button class="btn sec" data-ctcopy="' + esc(link) + '">Copy the link</button>'
    + '<div class="small mut">Claim it soon. Only one person can claim it, so don\'t share this link.</div>';
}
R.afterTicket = async (o, l, box) => {
  if (!l || l.kind !== "transfer" || !box) return;
  if (o.state === "refunded") {
    drop(o.id);
    const lk = box.querySelector(".lock"); const h = '<div class="lock"><i class=i-undo></i><span class="tkm"><b>Ticket returned to the seller</b>You got your money back, so the ticket went back to the seller. It isn\'t on this phone any more.</span></div>';
    if (lk) lk.insertAdjacentHTML("afterend", h); return;
  }
  if (!HELD.includes(o.state)) return;
  const d = R.det && R.det(o.id); let v = await local(o.id); const ct = (d && d.ct) || (v && v.meta);
  if (!ct || ct.status !== "delivered") return;
  if (!complete(v) && navigator.onLine && ((ct.files || []).length || ct.link)) { try { v = await saveBuyer(o.id, ct); } catch (_) {} }
  if (location.hash !== "#orders/" + o.id) return;
  const when = ct.at ? fdt(Date.parse(ct.at)) : "";
  const tag = '<span class="ctst"><i class=i-ok></i> Delivered to you' + (when ? " · " + esc(when) : "") + "</span>";
  const q = box.querySelector(".tkq"); if (!q) return;
  const old = box.querySelector(".ctk"); if (old) old.remove();
  if (ct.kind === "qr" && q.querySelector("img")) { // tickets.js shows the QR; we add where it came from
    q.insertAdjacentHTML("beforeend", tag + '<div class="small mut" style="text-align:center">This is the ticket the seller sent to Dentro. Dentro kept it safe until you paid.</div>'); return;
  }
  const files = (v && v.files) || [], link = (v && v.meta && v.meta.link) || ct.link, miss = Math.max(0, (ct.files || []).length - files.length);
  if (!files.length && !link && !miss) return; // held before automatic custody: tickets.js keeps "Dentro sends you the ticket"
  let h = '<div class="ctk" role="region" aria-label="Your ticket"><div class="hd"><i class=i-ticket></i><div><b>' + (link && !files.length ? "Your ticket is ready to claim" : "Your ticket is here") + "</b>" + tag
    + '<div class="small mut">Dentro kept the seller\'s ticket safe until you paid. It\'s now yours' + (files.length ? " and saved on this phone, so it opens without internet." : ".") + "</div></div></div>";
  h += fileBtns(o.id, v || { files: [] });
  // a delivered file that didn't download (no signal, server error) must not look like "Dentro sends you the ticket"
  if (miss) h += '<div class="small" style="color:var(--neg);margin-top:6px" role="alert">Couldn\'t download your ticket' + (files.length ? " (" + miss + " of " + ct.files.length + " files)" : "") + (navigator.onLine ? "" : " · you're offline") + '</div><button class="btn sec" data-ctretry="' + esc(o.id) + '">Try again</button>';
  if (link) h += (files.length ? '<div class="small mut" style="margin-top:6px">The event also sent a link to put the ticket in your name:</div>' : "") + linkSteps(link, (v && v.meta && v.meta.link_host) || ct.link_host, files.length > 0);
  h += "</div>";
  q.innerHTML = h;
};

// ---------- seller: tickets that came back ----------
const backL = () => S.listings.filter(l => l.real && l.seller === ME && l.kind === "transfer" && l.cout && l.cout.to === "seller");
const backWhy = l => l.cout.deleted ? (l.cout.why === "refunded" ? "Order refunded · file deleted from Dentro" : "Listing cancelled · file deleted from Dentro") : l.cout.why === "refunded" ? "Order refunded · ticket returned to you" : "Listing cancelled · ticket returned to you";
const _ro = window.renderOrders;
window.renderOrders = function () {
  _ro.apply(this, arguments);
  if (!S.real || location.hash.split("/")[1] || S.role === "buyer") return;
  const ls = backL(); if (!ls.length) return;
  const box = $("ordList"); if (!box) return;
  const card = l => { const so = stubOf(l); return '<div class="card ord" data-ctret="' + esc(l.id) + '" role="button" tabindex="0"><span class="tstub t" aria-hidden="true"><b>' + so.mo + "</b><span>" + so.dd + "</span><small>" + so.hh + '</small></span><div class="ttl"><b>' + title(l) + '</b><div class="small mut">' + ev(l.ev).name + '</div><span class="ctst back">' + backWhy(l) + '</span></div><button class="btn sec useqr" data-ctret="' + esc(l.id) + '">Get it</button></div>'; };
  box.insertAdjacentHTML("beforeend", '<div class="tksec" style="margin:18px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)">Returned to you</div><div class="lst">' + ls.map(card).join("") + "</div>");
};
function openReturned(lid) {
  const l = S.listings.find(x => x.id === lid); if (!l || !l.cout) return;
  if (R.openReturnedFlow && R.openReturnedFlow(l)) return; // 5-dic: flow A (back on the platform) / flow B (file deleted), flows.js
  const t = l.tk || {}, files = t.files || [];
  let h = '<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Your ticket is back</h2><div class="small mut">' + esc(title(l)) + " · " + esc(ev(l.ev).name) + "</div>";
  h += '<div class="lock rel" style="margin-top:12px"><i class=i-undo></i><span class="tkm"><b>' + backWhy(l) + "</b>" + (l.cout.why === "refunded" ? "The buyer got the money back, so Dentro gave the ticket back to you." : "You cancelled the listing before anyone bought it, so Dentro gave the ticket back to you.") + (l.cout.at ? " " + esc(fdt(Date.parse(l.cout.at))) + "." : "") + "</span></div>";
  h += '<div class="ctk">' + (files.length ? files.map(f => '<button class="btn' + (f.i ? " sec" : "") + '" data-ctsell="' + esc(l.id) + ":" + f.i + '"><i class=i-ticket></i> Download ' + esc(f.mime === "application/pdf" ? "the ticket (PDF)" : f.mime === "application/vnd.apple.pkpass" ? "the Wallet pass" : "the ticket image") + "</button>").join("") : "")
    + (t.link ? '<div class="small mut">Link the event sent for this ticket' + (t.link_host ? " (" + esc(t.link_host) + ")" : "") + ':</div><a class="btn sec" href="' + esc(t.link) + '" target="_blank" rel="noopener noreferrer"><i class=i-ext></i> Open the ticket link</a>' : "")
    + (!files.length && !t.link ? '<div class="small mut">Nothing to download for this one. Dentro will contact you.</div>' : "")
    + '<div class="small mut">If you transferred it from the event\'s site, it may also be back in your account there. You can list it again any time.</div></div>';
  showM(h);
}
// seller's view of a sold order: one plain line about where the ticket is
const _ao = R.afterOrder;
R.afterOrder = (o, box) => {
  if (_ao) _ao(o, box);
  if (!o || o.buyer === ME) return;
  const l = S.listings.find(x => x.id === o.listing); if (!l || l.kind !== "transfer" || !box || box.querySelector(".ctseller")) return;
  const back = l.cout && l.cout.to === "seller", given = l.cout && l.cout.to === "buyer";
  if (!back && !given) return;
  const h = '<div class="lock ctseller' + (back ? "" : " rel") + '" style="margin-top:10px"><i class=' + (back ? "i-undo" : "i-ok") + '></i><span class="tkm"><b>' + (back ? "Ticket returned to you" : "Ticket delivered to the buyer") + "</b>" + (back ? 'The order was refunded. <button class="lnk" data-ctret="' + esc(l.id) + '">Get your ticket</button>' : "Dentro handed your ticket to the buyer when they paid.") + "</span></div>";
  const lk = box.querySelector(".lock"); if (lk) lk.insertAdjacentHTML("afterend", h); else box.insertAdjacentHTML("afterbegin", h);
};

// ---------- clicks ----------
function saveBlob(blob, name) { const u = URL.createObjectURL(blob), a = document.createElement("a"); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60e3); }
document.addEventListener("click", async e => {
  const t = e.target.closest("[data-ctopen],[data-ctdl],[data-ctcopy],[data-ctret],[data-ctsell],[data-ctretry]"); if (!t) return;
  const d = t.dataset; e.preventDefault(); e.stopPropagation();
  if (d.ctretry) { t.disabled = true; t.textContent = "Downloading…"; return route(); }
  if (d.ctret) return openReturned(d.ctret);
  if (d.ctcopy) { try { await navigator.clipboard.writeText(d.ctcopy); toast("Link copied"); } catch (_) { toast("Couldn't copy · press and hold Claim your ticket and choose Copy link"); } return; }
  if (d.ctsell) { const [lid, i] = d.ctsell.split(":"), l = S.listings.find(x => x.id === lid), f = l && l.tk && (l.tk.files || [])[+i];
    try { toast("Downloading…"); saveBlob(await getBlob("/api/listings?mine=1&ticket=" + encodeURIComponent(lid) + "&file=" + (+i)), f ? f.name : "ticket"); } catch (er) { toast("Couldn't download · " + emsg(er)); } return; }
  const [oid, i] = (d.ctopen || d.ctdl).split(":"), v = await local(oid), f = v && v.files.find(x => String(x.i) === i);
  if (!f) return toast(navigator.onLine ? "Still saving your ticket · try again in a moment" : "Open this ticket once with internet to save it on this phone");
  if (d.ctdl) return saveBlob(f.blob, f.name);
  const u = URL.createObjectURL(f.blob); const w = window.open(u, "_blank"); if (!w) saveBlob(f.blob, f.name); setTimeout(() => URL.revokeObjectURL(u), 120e3);
}, true);
document.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(".card[data-ctret]")) { e.preventDefault(); openReturned(e.target.dataset.ctret); } });

// tell the seller when a ticket comes back (listing cancelled or order refunded)
const SEEN = {};
const _sync = R.sync;
R.sync = function () {
  const p = _sync.apply(this, arguments);
  Promise.resolve(p).then(() => {
    for (const l of backL()) { if (SEEN[l.id] === false) toast("<i class=i-undo></i> Your ticket is back · Sales › Returned to you"); SEEN[l.id] = true; }
    for (const l of S.listings) if (l.real && l.seller === ME && l.kind === "transfer" && !(l.cout && l.cout.to === "seller") && SEEN[l.id] === undefined) SEEN[l.id] = false;
    syncBuyer();
  }).catch(() => {});
  return p;
};
setInterval(() => { if (S.real && S.user && navigator.onLine) syncBuyer(); }, 60e3);
if (S.real && S.user) setTimeout(syncBuyer, 4000);
})();
