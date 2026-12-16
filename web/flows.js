/* Dentro · two custody flows (decision by Redox, 5-Dec-2026). Loaded after custody.js. Server: api/_flows.js.
   A "In my account" (Luma, the event's own site; the ticket is tied to an email): the seller TRANSFERS it inside that platform
     to the listing's Dentro address; Dentro accepts it and owns it; the buyer gives the email where Dentro transfers it; if it
     doesn't sell, Dentro transfers it back to the seller's email. No file or link is ever handed over for these.
   B "As a file" (QR image, PDF, Wallet pass): uploaded when publishing, live at once; the buyer gets it in My tickets; if the
     seller cancels, Dentro deletes it (the seller still has their copy).
   This file adds: the choice in Sell, the steps in the listing sheet, the buyer's email at checkout, the transfer status in
   My tickets, "Returned to you" for both flows and Admin › Transfers. */
(() => {
"use strict";
const R = window.RealUI; if (!R) return;
const esc = R.esc, call = R.call, emsg = R.emsg, HELD = ["unlocked", "issue", "dispute", "released"];
const PN = { luma: "Luma", event: "the event's ticket site" };
const pn = p => PN[p] || "Luma";
// 16-dic (Vacas): an email pasted from a contact, a mailto: link or a web page («Ana <ana@gmail.com>», «mailto:ana@gmail.com», an invisible
// zero-width space, a full stop at the end) passed this check and the API (api/_flows.js normEmail) refused it: «Add your email on the ticket site»
// or «That email doesn't look right» under an email that looked fine. Now the obvious extras are dropped, the box shows the email that will be
// saved, and it's checked with the API's own rule (plus a 2-letter ending, so «ana@gmail.c» is still a typo).
const cleanMail = s => {
  let e = String(s || "").replace(/[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "").trim();
  const m = e.match(/<([^<>\s]*@[^<>\s]*)>/); if (m) e = m[1];
  if (/^mailto:/i.test(e)) e = e.slice(7).split("?")[0];
  return e.replace(/^["'(\[<\s]+|[\s"')\]>.,;:]+$/g, "").toLowerCase();
};
const API_MAIL = /^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const okMail = s => { const e = cleanMail(s); return e.length >= 6 && e.length <= 200 && API_MAIL.test(e) && !/\.\./.test(e) && /\.[a-z0-9-]{2,}$/.test(e); };
// reads the box, puts the cleaned email back in it (unless it's locked) and returns it
const readMail = id => { const i = $(id); if (!i) return ""; const e = cleanMail(i.value); if (e !== i.value && !i.readOnly) i.value = e; return e; };
const CSS = document.createElement("style");
CSS.textContent = "#sFlowWrap .seg div small{display:block;color:var(--mut);font-size:12px;margin-top:2px;font-weight:400}#sFlowWrap .hint{margin-top:6px}"
 + ".flbox{border:1px solid var(--bd);border-radius:14px;padding:14px;margin:12px 0;display:flex;flex-direction:column;gap:8px;text-align:left}.flbox .btn{width:100%}.flbox ol{margin:2px 0 0 18px;padding:0;font-size:14px;line-height:1.5}"
 + ".flbox .hd{display:flex;gap:10px;align-items:flex-start}.flbox .hd>i{font-size:22px;flex:none;color:var(--acc)}.flbox .hd b{display:block}.flbox.ok .hd>i{color:var(--ok,#22c55e)}.flbox.warn .hd>i{color:var(--warn,#f59e0b)}"
 + ".flbox input{width:100%}.fltag{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;background:rgba(167,139,250,.14);color:var(--acc);margin-top:4px}.fltag.ok{background:rgba(34,197,94,.12);color:var(--ok,#22c55e)}"
 + ".flbox input[readonly][aria-busy=true]{opacity:.55;cursor:progress}"
 + ".flq .card{padding:12px;display:flex;flex-direction:column;gap:6px}.flq .acts{display:flex;gap:8px;flex-wrap:wrap}.flq .acts .btn{flex:1;min-width:120px}";
document.head.appendChild(CSS);

// ---------------------------------------------------------------- Sell: which flow
const FL = { flow: "platform", file: null, name: "", size: 0 };
// 5-dic (Redox: Luma only): luma.js sets the flow from the event's Luma page (transfer on -> platform, off -> upload) and
// hides the choice; afterPaint lets it adjust the texts every time this block is rebuilt.
function sellH() {
  const a = FL.flow === "platform";
  return '<div id="sFlowWrap"><label id="sFlowLbl">How do you have this ticket?</label><div class="seg" id="sFlow" role="group" aria-labelledby="sFlowLbl">'
    + '<div data-fl="platform" role="button" tabindex="0" aria-pressed="' + a + '"' + (a ? ' class="on"' : "") + '><b><i class=i-user></i>In my account</b><small>Luma or the event\'s site, tied to my email</small></div>'
    + '<div data-fl="upload" role="button" tabindex="0" aria-pressed="' + !a + '"' + (!a ? ' class="on"' : "") + '><b><i class=i-qr></i>As a file</b><small>QR image, PDF or Wallet pass</small></div></div>'
    + '<div id="sFlowA"' + (a ? "" : " hidden") + '><label for="sPlat">Where is the ticket?</label><select id="sPlat"><option value="luma">Luma</option><option value="event">The event\'s own ticket site</option></select>'
    + '<label for="sRetMail">Your email on that site</label><input id="sRetMail" type="email" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="you@example.com" value="' + (FL.ret || (S.user && S.user.email) || "") + '">'
    + '<div class="small mut hint">After publishing you <b>transfer</b> the ticket there to a Dentro address, so it stops being yours and nobody can use it twice. If it doesn\'t sell, Dentro transfers it back to this email.</div></div>'
    + '<div id="sFlowB"' + (a ? " hidden" : "") + '><div class="qrbox" id="sTkBox" role="button" tabindex="0" aria-label="Upload your ticket">' + (FL.file ? '<i class=i-ok></i> ' + esc(FL.name || "ticket") + ' · ' + Math.max(1, Math.round(FL.size / 1024)) + ' KB · tap to change' : "Tap to upload the ticket · QR image, PDF or Wallet pass") + '</div>'
    + '<input type="file" id="sTkFile" accept="image/png,image/jpeg,application/pdf,.pdf,.pkpass,application/vnd.apple.pkpass" hidden>'
    + '<div class="small mut hint">Only the buyer gets it, after paying. If you cancel, Dentro deletes it (you keep yours).</div></div></div>';
}
function paintSell() {
  const t = $("sTierWrap"); if (!t) return;
  const show = S.real && S.user && typeof sKind !== "undefined" && sKind === "transfer";
  let w = $("sFlowWrap");
  if (!show) { if (w) w.remove(); return; }
  const keep = $("sRetMail") ? $("sRetMail").value : null; if (keep !== null) FL.ret = keep;
  const plat = $("sPlat") ? $("sPlat").value : null;
  if (w) w.outerHTML = sellH(); else t.insertAdjacentHTML("afterend", sellH());
  if (plat && $("sPlat")) $("sPlat").value = plat;
  if (window.DentroLuma) DentroLuma.afterPaint();
}
const _rs = window.renderSell;
window.renderSell = function () { _rs.apply(this, arguments); paintSell(); };
document.addEventListener("click", e => {
  const k = e.target.closest && e.target.closest("#sKind"); if (k) setTimeout(paintSell, 0);
  const f = e.target.closest && e.target.closest("[data-fl]"); if (f) { FL.flow = f.dataset.fl; paintSell(); }
  if (e.target.closest && e.target.closest("#sTkBox")) $("sTkFile").click();
});
document.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("[data-fl],#sTkBox")) { e.preventDefault(); e.target.click(); } });
document.addEventListener("change", e => { if (e.target.id === "sEvent") setTimeout(paintSell, 0); if (e.target.id === "sTkFile") readFile(e.target.files && e.target.files[0]); });
const MAXB = 1.55e6;
function shrinkImg(file) { // big photos/screenshots: re-encode so the server can read the QR and the upload stays small
  return new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const s = Math.min(1, 1800 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); res(c.toDataURL("image/jpeg", .9)); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("Couldn't read this image")); }; im.src = u; });
}
async function readFile(f) {
  if (!f) return;
  const img = /^image\/(png|jpeg)$/.test(f.type), ok = img || /pdf|pkpass/.test(f.type) || /\.(pdf|pkpass)$/i.test(f.name);
  if (!ok) return tkBad("That file can't be used · " + tkKinds());
  try {
    let d;
    if (img && f.size > MAXB) d = await shrinkImg(f);
    else { if (f.size > MAXB) return tkBad("That file is too big · max 1.5 MB"); d = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error("Couldn't read the file")); r.readAsDataURL(f); }); }
    if (/\.pkpass$/i.test(f.name) && !/^data:application\/vnd\.apple\.pkpass/.test(d)) d = d.replace(/^data:[^;]*;/, "data:application/vnd.apple.pkpass;");
    FL.file = d; FL.name = f.name; FL.size = Math.round(d.length * .75); paintSell();
  } catch (er) { tkBad(emsg(er)); }
}
// 11-dic (Vacas): Publish with no ticket file, or a file that can't be used (a .txt, too big), only flashed a toast while the cursor stayed
// on Publish, far below. Now the reason sits under the upload box (role=alert), the box is aria-invalid and gets the focus; a good file
// rebuilds the block and clears it. Same for a missing or mistyped return email (flow A).
const fieldErr = (el, id, t) => { let e = $(id); if (!e) { el.insertAdjacentHTML("afterend", ERRH(id)); e = $(id); } e.textContent = t;
  el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", id); el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); };
const tkKinds = () => { const a = ($("sTkFile") && $("sTkFile").getAttribute("accept")) || ""; return "use " + [/png|jpeg/.test(a) && "a QR image (PNG/JPG)", /pdf/.test(a) && "a PDF", /pkpass/.test(a) && "a Wallet pass"].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " or $1"); };
function tkBad(t) { const b = $("sTkBox"); if (b && b.offsetParent) fieldErr(b, "sTkErr", t); else toast(esc(t)); }
window.DentroFlows = {
  // extra fields for POST /api/listings (real.js R.publish); throws a readable error if something is missing
  async sellExtra() {
    if (!S.real || typeof sKind === "undefined" || sKind !== "transfer") return {};
    if (FL.flow === "upload") { if (!FL.file) { const m = "Upload your ticket · " + tkKinds().replace(/^use /, ""); tkBad(m); throw new Error(m); } return { flow: "upload", ticket_file: FL.file, ticket_name: FL.name }; }
    const em = readMail("sRetMail"), p = ($("sPlat") && $("sPlat").value) || "luma";
    if (!okMail(em)) { const i = $("sRetMail"); if (i && i.offsetParent) fieldErr(i, "sRetMailErr", em ? "That email doesn't look right" : "Add your email on " + pn(p)); throw new Error("Add your email on " + pn(p) + " · Dentro gives the ticket back there if it doesn't sell"); }
    FL.ret = em; return { flow: "platform", platform: p, return_email: em };
  },
  cleanMail, okMail,
  setFlow(f) { if ((f === "platform" || f === "upload") && FL.flow !== f) { FL.flow = f; paintSell(); } },
  flow: () => FL.flow,
  reset() { FL.file = null; FL.name = ""; FL.size = 0; const i = $("sTkFile"); if (i) i.value = ""; paintSell(); },
  orderExtra(id) { const l = S.listings.find(x => x.id === id); return l && l.flow === "platform" && BUY[id] ? { ticket_email: BUY[id] } : {}; },
  adminTab,
};

// ---------------------------------------------------------------- the seller's listing sheet
const _oc = window.openCustody;
window.openCustody = function (lid) {
  const l = S.listings.find(x => x.id === lid);
  if (!S.real || !l || !l.real || l.kind !== "transfer" || !l.flow || l.custody === "review") return _oc(lid);
  const p = pn(l.plat), rm = l.retmail ? esc(l.retmail) : "your email";
  let h = '<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">' + title(l) + '</h2><div class="small mut">' + ev(l.ev).name + " · " + usd(l.price) + "</div>";
  if (l.flow === "upload") {
    h += '<ul class="tl" aria-label="Listing progress">' + tlLi("done", "Ticket file uploaded") + tlLi(l.custody === "held" ? "done" : "now", "Listed · Dentro keeps the file") + "</ul>";
    h += '<div class="lock rel"><i class=i-ok></i><span><b>File received · live on the market.</b> Only the buyer gets it, after paying. If you remove the listing, Dentro deletes the file (you still have yours).</span></div>';
  } else {
    const st = l.custody, i = st === "send" ? 0 : st === "claim" ? 1 : 2;
    h += '<ul class="tl" aria-label="Listing progress">' + tlLi(i > 0 ? "done" : "now", "Transfer it to Dentro on " + p) + tlLi(i > 1 ? "done" : i === 1 ? "now" : "", "Dentro accepts it") + tlLi(i > 1 ? "done" : "", "Listed · the ticket is Dentro's") + "</ul>";
    if (st === "send") {
      h += '<label for="custMail">Transfer your ticket to this Dentro email</label><div class="chatbar" style="margin-top:0"><textarea id="custMail" class="addr" rows="2" readonly autocomplete="off" spellcheck="false">' + esc(l.cmail || "") + '</textarea><button class="btn sec" data-cpw="custMail" aria-label="Copy Dentro email">Copy</button></div>'
        + (NET.custodySample && NET.custodyMode === "plus" ? '<div class="small mut" style="margin-top:4px"><b>Sample mailbox (test app)</b> · nothing sent to it arrives.</div>' : "")
        + (l.plat === "luma" ? '<ol class="small" style="margin:8px 0 0;padding-left:20px;line-height:1.5"><li>Open the event on <b>luma.com</b> or the Luma app, signed in as ' + rm + ', and open your ticket.</li><li>Tap <b>Transfer</b>, paste this email and tap <b>Complete Transfer</b>.</li><li>That\'s it. Dentro accepts it by itself and your listing goes live.</li></ol>'
          + '<div class="small mut" style="margin-top:6px">No <b>Transfer</b> button? The host hasn\'t turned transfers on for this event, so it can\'t be sold this way.</div>'
          : '<ol class="small" style="margin:8px 0 0;padding-left:20px;line-height:1.5"><li>Open your ticket on the event\'s official site or app.</li><li>Use <b>Transfer</b> / change the ticket holder to this email.</li><li>Dentro detects it and your listing goes live.</li></ol>')
        + '<div class="lock" style="margin-top:10px"><i class=i-shield></i><span>Once Dentro accepts it the ticket is in Dentro\'s name, not yours, so it can\'t be used twice. If it doesn\'t sell, Dentro transfers it back to <b>' + rm + '</b>.</span></div>'
        + '<button class="btn sec" style="margin-top:10px;width:100%" data-rcust="' + esc(l.id) + '"' + (NET.custodySim ? ' data-rsim="valid"' : "") + ">I've sent it</button>"
        + (NET.custodySim ? '<div class="note small" style="margin-top:8px"><b>Test app:</b> <b>I\'ve sent it</b> makes a sample ' + p + ' transfer email and runs it through Dentro\'s real check; the simulator then accepts it (no real ' + p + ' account is touched).</div>' : "");
    } else if (st === "claim") h += '<div class="lock"><i class="i-search"></i><span><b>Transfer received · Dentro is accepting it on ' + p + '.</b> Your listing goes live as soon as the ticket is in Dentro\'s name.</span></div>';
    else h += '<div class="lock rel"><i class=i-ok></i><span><b>Dentro owns the ticket · live on the market.</b> When someone buys it, Dentro transfers it to them on ' + p + '. If you remove the listing, Dentro transfers it back to <b>' + rm + "</b>.</span></div>";
  }
  h += '<button class="btn bad" style="width:100%;margin-top:10px" data-rrml="' + esc(l.id) + '">Remove listing</button>';
  showM(h); $("mBody").dataset.l = lid;
};

// ---------------------------------------------------------------- checkout: the buyer's email (flow A)
const BUY = {};
// 11-dic (Vacas): a mistyped ticket email ("ana@gmail") only flashed "Add the email where you want the ticket" (as if empty) or a toast with the field unmarked.
// Now the reason sits under the field (role=alert), the field is aria-invalid and keeps the cursor; Enter on the phone keyboard sends it like the button. Same as the offer box (#445).
const ERRH = id => '<div id="' + id + '" class="small" role="alert" style="color:#f87171;margin-top:6px;white-space:normal"></div>';
function mailBad(id, em, empty) {
  const i = $(id), e = $(id + "Err"), ok = okMail(em), t = ok ? "" : em ? "That email doesn't look right" : empty;
  if (e) e.textContent = t; else if (t) toast(esc(t));
  if (i) { i.setAttribute("aria-invalid", ok ? "false" : "true"); if (!ok) i.focus(); }
  return ok;
}
// 12-dic (Vacas): Done on the keyboard in "Your email on that site" did nothing. Now it checks the email (reason under the field, cursor stays) or closes the keyboard.
document.addEventListener("keydown", e => { const t = e.target; if (e.key !== "Enter" || e.isComposing || !t || t.id !== "sRetMail") return; e.preventDefault(); const em = readMail("sRetMail"); if (okMail(em)) { t.removeAttribute("aria-invalid"); const x = $("sRetMailErr"); if (x) x.textContent = ""; t.blur(); } else { fieldErr(t, "sRetMailErr", em ? "That email doesn't look right" : "Add your email on " + pn(($("sPlat") && $("sPlat").value) || "luma")); t.focus(); } });
document.addEventListener("input", e => { const t = e.target; if (t && (t.id === "flMail" || t.id === "flSet" || t.id === "sRetMail") && t.getAttribute("aria-invalid") === "true") { t.removeAttribute("aria-invalid"); const x = $(t.id + "Err"); if (x) x.textContent = ""; } });
document.addEventListener("keydown", e => { const t = e.target; if (e.key !== "Enter" || e.isComposing || !t || (t.id !== "flMail" && t.id !== "flSet")) return; e.preventDefault(); const b = document.querySelector(t.id === "flMail" ? "#mBody [data-flbuy]" : "[data-flset]"); if (b && !b.disabled) b.click(); });
const _ob = window.openBuy;
window.openBuy = function (id, step) {
  const r = _ob.apply(this, arguments);
  const l = S.listings.find(x => x.id === id);
  if (!S.real || !l || l.flow !== "platform" || step) return r;
  const b = document.querySelector("#mBody [data-rbuy]"); if (!b || $("flMail")) return r;
  b.dataset.flbuy = b.dataset.rbuy; delete b.dataset.rbuy; // our click handler checks the email first, then continues to pay
  const lk = document.querySelector("#mBody .lock span"); if (lk && /moment you pay/.test(lk.textContent)) lk.textContent = "Right after you pay, Dentro transfers the ticket to your " + pn(l.plat) + " email. The seller is paid once you confirm it worked, or automatically a day after the event if you don't report a problem.";
  const v = esc(BUY[id] || localStorage.getItem("sides_tkmail") || "") || (S.user && S.user.email) || ""; // S.user.email comes escaped from real.js
  const nx = b.previousElementSibling && b.previousElementSibling.matches(".sub2") ? b.previousElementSibling : b; // the email comes before "Next: confirm…"
  nx.insertAdjacentHTML("beforebegin", '<div class="flbox" style="margin-top:0"><div class="hd"><i class=i-ticket></i><div><b>Where should Dentro send it?</b><div class="small mut">This ticket lives on ' + pn(l.plat) + '. After you pay, Dentro transfers it there to this email and ' + pn(l.plat) + ' emails you to claim it. Use the email of your ' + pn(l.plat) + ' account (or the one you\'ll sign in with).</div></div></div>'
    + '<label for="flMail" class="small">Your email on ' + pn(l.plat) + '</label><input id="flMail" type="email" autocomplete="email" inputmode="email" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-describedby="flMailErr" placeholder="you@example.com" value="' + v + '">' + ERRH("flMailErr") + '</div>');
  return r;
};
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("[data-flbuy]"); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const id = b.dataset.flbuy, em = readMail("flMail");
  if (!mailBad("flMail", em, "Add the email where you want the ticket")) return;
  BUY[id] = em; try { localStorage.setItem("sides_tkmail", em); } catch (_) {}
  openBuy(id, 1);
});

// ---------------------------------------------------------------- My tickets: where the transfer is (flow A)
const _at = R.afterTicket;
R.afterTicket = async (o, l, box) => {
  if (!l || l.kind !== "transfer" || !box) return _at && _at(o, l, box);
  let ct = (R.det && R.det(o.id) || {}).ct;
  if (!ct && HELD.includes(o.state)) { try { ct = ((await call("/api/orders?id=" + o.id, { auth: "need" })).order || {}).custody_ticket; } catch (_) {} }
  if (!ct || ct.flow !== "platform" || o.state === "refunded" || !HELD.includes(o.state)) return _at && _at(o, l, box);
  if (location.hash !== "#orders/" + o.id) return;
  const q = box.querySelector(".tkq"); if (!q) return;
  q.innerHTML = buyerH(o, ct);
};
// 12-dic (Vacas, devolución #479): the 20 s sync redraws the ticket card → mid-«Saving…» the box came back editable with the button live (2nd send),
// what you were typing was wiped and «Wrong email?» closed; after a good save the 30 s cached detail asked for the email again. TKM keeps it per order.
const TKM = {};
function buyerH(o, ct) {
  const f = TKM[o.id] || {};
  let t = ct.transfer || { state: "need_email" };
  if (f.sent && t.to === f.sent && t.state !== "need_email") delete f.sent;
  else if (f.sent) t = { state: "queued", to: f.sent };
  const p = ct.platform_name || "Luma", to = t.to ? esc(t.to) : "";
  const sim = t.by === "simulator" ? '<div class="small mut">Test app: this transfer was simulated, nothing was sent to ' + to + ".</div>" : "";
  const form = (lbl, btn) => '<label for="flSet" class="small">' + lbl + '</label><input id="flSet" type="email" autocomplete="email" inputmode="email" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" aria-describedby="flSetErr" placeholder="you@example.com" value="' + esc(f.v != null ? f.v : t.to || localStorage.getItem("sides_tkmail") || "") + '"' + (f.busy ? ' readonly aria-busy="true"' : "") + ">" + ERRH("flSetErr") + '<button class="btn' + (btn === "Change email" ? " sec" : "") + '" data-flset="' + esc(o.id) + '"' + (f.busy ? ' disabled aria-busy="true"' : "") + ">" + (f.busy ? "Saving…" : btn) + "</button>";
  if (t.state === "need_email") return '<div class="flbox warn"><div class="hd"><i class=i-alert></i><div><b>Where should Dentro send your ticket?</b><div class="small mut">It lives on ' + esc(p) + '. Dentro transfers it to your email there.</div></div></div>' + form("Your email on " + esc(p), "Send it here") + "</div>";
  if (t.state === "done") return '<div class="flbox ok"><div class="hd"><i class=i-ok></i><div><b>Sent to ' + to + ' on ' + esc(p) + '</b><span class="fltag ok"><i class=i-ok></i> Transferred' + (t.at ? " · " + esc(fdt(Date.parse(t.at))) : "") + "</span></div></div>"
    + '<ol><li>Open the email ' + esc(p) + ' sent to ' + to + ' about the transfer.</li><li>Tap <b>Claim Your Tickets</b> and sign in to ' + esc(p) + ' (any account works).</li><li>The ticket and its QR are then in your ' + esc(p) + ' account and app.</li></ol>'
    + '<div class="small mut">Claim it soon: until you do, it isn\'t in your name. Don\'t forward that email, anyone with the link could claim it.</div>' + sim + "</div>";
  const failed = t.state === "failed";
  return '<div class="flbox"><div class="hd"><i class=' + (failed ? "i-alert" : "i-ticket") + '></i><div><b>' + (failed ? "Dentro is still trying to send it" : "Dentro is transferring your ticket") + '</b><span class="fltag">To ' + to + " on " + esc(p) + "</span>"
    + '<div class="small mut">' + (failed ? "The transfer hasn't gone through yet. Dentro is on it; you'll see it here and get an email from " + esc(p) + "." : "You'll get an email from " + esc(p) + " to claim it. Your money stays protected until 24\u00a0h after the event.") + "</div></div></div>"
    + (t.state === "working" ? "" : '<details class="small"' + (f.open || f.busy ? " open" : "") + '><summary>Wrong email?</summary>' + form("Send it to another email", "Change email") + "</details>") + "</div>";
}
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest("[data-flset]"); if (!b) return;
  e.preventDefault(); const em = readMail("flSet");
  if (!mailBad("flSet", em, "Add the email where you want the ticket")) return;
  const id = b.dataset.flset, f = TKM[id] = TKM[id] || {}; if (f.busy) return;
  const lb = b.innerHTML; b.disabled = true; b.setAttribute("aria-busy", "true"); b.textContent = "Saving…"; // 11-dic (Vacas): it only greyed out, no sign it was working
  // 11-dic (Vacas): the email box stayed editable during «Saving…» → what you typed then was never sent, the toast confirmed the old email and the redraw wiped it. Read-only until it settles.
  // 12-dic: f.busy keeps it locked when the sync redraws the card; the elements are looked up again at the end (the old ones may be gone)
  const inp = $("flSet"); if (inp) { inp.readOnly = true; inp.setAttribute("aria-busy", "true"); } f.busy = 1; f.v = em;
  try {
    await call("/api/orders?action=ticket_email", { method: "POST", body: { id, email: em }, auth: "need" }); try { localStorage.setItem("sides_tkmail", em); } catch (_) {}
    f.busy = 0; f.v = null; f.open = 0; f.sent = em; const d = R.det && R.det(id); if (d) d.at = 0; // repaint as «transferring» now; next open refetches
    toast("<i class=i-ok></i> Dentro will send it to " + esc(em)); R.sync && R.sync(); setTimeout(() => window.route && route(), 800);
  } catch (er) {
    f.busy = 0; const b2 = document.querySelector('[data-flset="' + window.CSS.escape(id) + '"]') || b, i2 = $("flSet");
    b2.disabled = false; b2.removeAttribute("aria-busy"); b2.innerHTML = lb; if (i2) { i2.readOnly = false; i2.removeAttribute("aria-busy"); }
    const x = $("flSetErr"); if (x && x.isConnected) x.textContent = emsg(er); else toast(emsg(er));
  }
});
// 12-dic: remember what is typed and whether «Wrong email?» is open, so a redraw puts them back
document.addEventListener("input", e => { const i = e.target; if (i.id !== "flSet") return; const b = i.parentNode.querySelector("[data-flset]"); if (b) (TKM[b.dataset.flset] = TKM[b.dataset.flset] || {}).v = i.value; });
document.addEventListener("toggle", e => { const d = e.target, b = d.tagName === "DETAILS" && d.querySelector("[data-flset]"); if (b) (TKM[b.dataset.flset] = TKM[b.dataset.flset] || {}).open = d.open ? 1 : 0; }, true);

// ---------------------------------------------------------------- Returned to you (custody.js asks first)
R.openReturnedFlow = l => {
  const t = l.tk || {}; if (!t.flow && !t.deleted) return false;
  let h = '<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">' + (t.deleted ? "Listing cancelled" : "Your ticket is going back") + '</h2><div class="small mut">' + esc(title(l)) + " · " + esc(ev(l.ev).name) + "</div>";
  if (t.deleted) h += '<div class="lock rel" style="margin-top:12px"><i class=i-undo></i><span class="tkm"><b>' + (l.cout && l.cout.why === "refunded" ? "Order refunded · file deleted from Dentro" : "File deleted from Dentro") + "</b>Dentro deleted its copy of your ticket. You still have your own file, nothing else to do. You can list it again any time.</span></div>";
  else if (t.unclaimed) h += '<div class="lock" style="margin-top:12px"><i class=i-undo></i><span class="tkm"><b>Still in your ' + esc(t.platform_name || "Luma") + " account</b>Dentro hadn't accepted the transfer yet, so the ticket never left you. If " + esc(t.platform_name || "Luma") + " still shows it as being transferred, you can cancel that there.</span></div>";
  else { const x = t.transfer || {}, to = esc(x.to || l.retmail || "your email"), p = esc(t.platform_name || "Luma");
    h += x.state === "done" ? '<div class="lock rel" style="margin-top:12px"><i class=i-ok></i><span class="tkm"><b>Sent back to ' + to + " on " + p + "</b>Open the email from " + p + " and tap <b>Claim Your Tickets</b> to have it in your name again." + (x.by === "simulator" ? " (Test app: simulated, nothing was sent.)" : "") + "</span></div>"
      : '<div class="lock" style="margin-top:12px"><i class=i-undo></i><span class="tkm"><b>Dentro is transferring it back to ' + to + " on " + p + "</b>You'll get an email from " + p + " to claim it.</span></div>"; }
  showM(h); return true;
};

// ---------------------------------------------------------------- Admin › Transfers
const ACT = { claim: "Accept from the seller", deliver: "Send to the buyer", return: "Send back to the seller" };
async function adminTab(L) {
  const tk = L.dataset.load, j = await call("/api/admin?view=transfers", { auth: "need" });
  if (L.dataset.load !== tk) return; // 12-dic (Vacas): another tab started loading meanwhile
  const acc = NET.custodyMailbox || "Dentro's account";
  L.innerHTML = '<div class="small mut" style="margin:10px 0">Transfers Dentro must do inside Luma / the event\'s site. ' + (j.automation ? "Automation is <b>on</b>: these are waiting for the worker or failed." : "Automation is <b>off</b>: do them by hand signed in as <b>" + esc(acc) + "</b>, then press Done.") + " Never forward the original email.</div>"
    + (j.tasks.length ? '<div class="lst flq">' + j.tasks.map(t => '<div class="card"><b>' + esc(ACT[t.action] || t.action) + " · " + esc(t.item) + "</b>"
      + '<div class="small mut">' + (t.price != null ? usd(t.price) + " · " : "") + esc(pn(t.platform)) + (t.seller ? " · seller " + esc(t.seller) : "") + " · " + esc(t.status) + (t.last_error ? " (" + esc(t.last_error) + ")" : "") + " · " + esc(fdt(Date.parse(t.created_at))) + "</div>"
      + (t.action === "claim" ? (t.claim_link ? '<a class="btn sec" href="' + esc(t.claim_link) + '" target="_blank" rel="noopener noreferrer"><i class=i-ext></i> Open the claim link</a>' : '<div class="small mut">No claim link stored</div>') : '<div class="small">To <b>' + esc(t.to_email || "— no email yet") + "</b>" + (t.platform_ref ? ' · <a href="' + esc(t.platform_ref) + '" target="_blank" rel="noopener noreferrer">ticket in Dentro\'s account</a>' : "") + "</div>")
      + '<div class="acts">' + (t.status === "failed" ? '<button class="btn sec" data-flact="transfer_retry:' + t.id + '">Retry</button>' : "") + '<button class="btn" data-flact="transfer_done:' + t.id + '">Done</button>' + (t.status !== "failed" ? '<button class="btn sec" data-flact="transfer_failed:' + t.id + '">Couldn\'t</button>' : "") + "</div></div>").join("") + "</div>"
      : emptyH("ok", "No transfers waiting", ""));
}
const FLB = {};
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest("[data-flact]"); if (!b) return;
  e.preventDefault(); const [a, id] = b.dataset.flact.split(":"), body = { action: a, task_id: +id };
  if (a === "transfer_failed") { const r = prompt("What went wrong? (admins only)", "no Transfer button on the ticket"); if (r === null) return; body.reason = r.slice(0, 300); }
  // 11-dic (Vacas): lock Retry/Done/Failed of this task together and say "Saving…", so Done + Failed can't both be sent
  if (FLB[id]) return; FLB[id] = 1;
  const row = [...(b.closest(".acts") || b.parentNode).querySelectorAll("button")].filter(x => !x.disabled), label = b.textContent;
  row.forEach(x => { x.disabled = true; }); b.setAttribute("aria-busy", "true"); b.textContent = "Saving…";
  try { await call("/api/admin", { method: "POST", body, auth: "need" }); toast("<i class=i-ok></i> Saved"); renderAdmin(null); }
  catch (er) { toast(emsg(er)); row.forEach(x => { x.disabled = false; }); b.removeAttribute("aria-busy"); b.textContent = label; }
  finally { delete FLB[id]; }
});
})();
