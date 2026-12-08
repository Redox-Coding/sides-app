/* Dentro test app · 6-dic (Redox) "Test guide": a step-by-step checklist for Redox and Vacas, inside the app (#guide).
   Test app only (window.SIDES_NET.guide). Progress and notes are saved on this device (localStorage sides_guide_v1).
   Same content in Spanish: proyectos/sides/GUIA-PRUEBAS.md (workspace). Links: footer, Account sheet and your own Profile. */
(() => {
"use strict";
const N = window.SIDES_NET || {};
if (!N.guide) return;
const KEY = "sides_guide_v1";
const G = [
  { id: "start", t: "0 · Before you start", d: "Each of you uses your own phone and your own email. Everything here is test money on Solana devnet: nothing is real. The people called Maya, Lucas, Sofía, Tom, Aisha, Kenji, Priya, Marco, Hannah, Diego and Emma are simulated: their listings, ratings and messages are made up, but buying from them works end to end with test money.", s: [
    ["s1", "Sign in", "Tap Sign in, type your email and the 6-digit code.", "You're in without reloading. The top bar shows your initial, your balance and TEST."],
    ["s2", "Get test USDC", "Tap your balance › Get 100 test USDC (up to 3 times a day).", "A few seconds later your balance goes up by 100."],
    ["s3", "Set your name", "Account › Display name › Save.", "Your name shows on your listings and in chats."] ] },
  { id: "visitor", t: "1 · Visitor (no account)", d: "Open the app in a private / incognito tab, without signing in.", s: [
    ["v1", "The market looks alive", "Browse Market and switch events at the top.", "Many listings for several events, prices in USDC or €, some with 🛡️ collateral."],
    ["v2", "Open a listing", "Tap any listing.", "You see the event, date, price with fees and the seller with ratings."],
    ["v3", "Try to buy", "Tap Buy.", "It asks you to sign in first (\"Sign in to …\"), nothing breaks."],
    ["v4", "Seller profile", "Tap the seller's name.", "Profile with picture, 👍/👎, sales and recent ratings."],
    ["v5", "Map", "Open Map.", "Side events on the map, with dates."] ] },
  { id: "buyer", t: "2 · Buyer", d: "Signed in, with test USDC.", s: [
    ["b1", "Buy a side-event QR", "Market › ETHDenver or TOKEN2049 › a QR from a simulated person › Buy › approve.", "One approval. The money is locked in the escrow and the QR appears in My tickets."],
    ["b2", "See the QR", "My tickets › the ticket › show the QR full screen.", "Big, sharp QR and the money steps in plain words."],
    ["b3", "Chat with the seller", "Open the order chat and say hi.", "The simulated seller answers with a short message within about 20–40 minutes, and 🔔 tells you."],
    ["b4", "It worked → seller paid", "On the order, confirm it worked.", "The order is closed and the seller is paid. You can rate the seller."],
    ["b5", "Rate the seller", "Rate 👍 or 👎 with a short comment.", "The rating shows on the seller's profile."],
    ["b6", "Make an offer", "Open a listing from a simulated person › Make an offer (e.g. 85–90 % of the price).", "Your offer + 2.5 % is locked in the escrow when you send it. Within ~40 min the bell says accepted (the ticket is yours, in My tickets) or declined (money back). You can withdraw it from the listing until then."] ] },
  { id: "collat", t: "3 · Collateral 🛡️", d: "A seller can lock USDC as a guarantee. If the buyer wins a complaint, the buyer gets half of it.", s: [
    ["c1", "Find listings with collateral", "Market › With collateral filter.", "Only listings with 🛡️ remain, with the amount shown."],
    ["c2", "Buy one with collateral", "Buy it as usual.", "The order says the collateral is locked for this order."],
    ["c3", "Sell with collateral", "Sell › Add collateral (min 5 USDC, max the price) › approve.", "Your listing shows 🛡️ and your balance goes down by the collateral."],
    ["c4", "Take it back", "Remove that listing (or Take it back).", "The collateral returns to your balance."] ] },
  { id: "complaint", t: "4 · Complaint and refund", d: "Buy something cheap first. Redox's account is the admin that decides.", s: [
    ["q1", "Report a problem", "My tickets › the order › Report a problem (add a photo) or Ask Dentro to step in.", "The order turns red (in review) and the money is frozen."],
    ["q2", "Admin decides (Redox)", "Admin › Disputes › the case › refund the buyer.", "The buyer gets the money back (and half the collateral if there was one). The $0.05 network charge is never refunded."],
    ["q3", "Both sides see it", "Check the order as buyer and as seller.", "Same final state on both phones, explained in the chat."] ] },
  { id: "delivery", t: "5 · Ticket delivery", d: "Main-event tickets held by Dentro.", s: [
    ["d1", "Buy a ticket file", "Buy a Devcon IX or TOKEN2049 ticket from a simulated person.", "After paying, the ticket (QR/PDF) is in My tickets and works offline."],
    ["d2", "Luma transfer", "Buy a Solana Breakpoint or DAS NYC ticket and give your email at checkout.", "The order says Dentro will send it to that email on Luma (simulated in the test app)."],
    ["d3", "Offline", "Airplane mode › open the app › My tickets.", "Your tickets and QRs still open, with a \"You're offline\" bar."] ] },
  { id: "seller", t: "6 · Seller", d: "Best done by one of you while the other buys.", s: [
    ["e1", "Sell a side-event QR", "Sell › a side event › Use a sample QR (test app) › price › Publish.", "Your listing appears in the Market in 1–2 s."],
    ["e2", "Get an offer", "Wait with your listing live.", "Now and then a simulated person sends an offer with the money already locked: 🔔 shows it with Accept (sold at once) / Decline (they get it back)."],
    ["e3", "The other one buys it", "Your partner buys your listing.", "🔔 \"Sold\" and the sale in My tickets › Sales, with when you get paid."],
    ["e4", "Wrong QR is refused", "Try to sell with a screenshot of any non-Luma QR.", "Refused with a clear reason; nothing goes on sale."] ] },
  { id: "profile", t: "7 · Profile and notifications", d: "", s: [
    ["p1", "Your profile", "Account › My profile.", "Your name, ratings, sales and live listings."],
    ["p2", "The bell", "Tap 🔔 at the top.", "Offers, sales and messages in one list; tapping one takes you there."],
    ["p3", "Share a listing", "Listing › Share › open the link on the other phone.", "The link opens that same listing."] ] },
  { id: "feedback", t: "8 · Feedback", d: "Tap the speech bubble in the top bar on any screen: it takes a picture of what you see, you can zoom in (pinch or +/−), mark it and write what should change, and it goes straight to the team. You can also write notes below and Copy summary for the Telegram group.", s: [] },
];
const ALL = G.reduce((n, g) => n + g.s.length, 0);
let ST = {}; try { ST = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (_) { ST = {}; }
const put = () => { try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch (_) {} };
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const done = () => G.reduce((n, g) => n + g.s.filter(x => ST[x[0]]).length, 0);
const css = document.createElement("style");
css.textContent = ".gd h2{margin:22px 0 4px}.gd .gi{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid var(--bd);align-items:flex-start;cursor:pointer}.gd .gi input{width:24px;height:24px;flex:none;margin:2px 0 0;accent-color:var(--ok,#22c55e)}" +
  ".gd .gi b{display:block}.gd .gi.ok b{text-decoration:line-through;opacity:.7}.gd .bar{height:10px;border-radius:99px;background:var(--bg2);overflow:hidden;margin:8px 0}.gd .bar i{display:block;height:100%;background:var(--grad)}.gd textarea{width:100%;min-height:110px}";
document.head.appendChild(css);
function ensureSection() {
  if (document.getElementById("s-guide")) return;
  const s = document.createElement("section"); s.id = "s-guide"; s.innerHTML = '<div id="guideBody" class="gd"></div>';
  const ref = document.getElementById("s-u"); ref.parentNode.insertBefore(s, ref);
}
function render() {
  const b = document.getElementById("guideBody"); if (!b) return;
  const n = done();
  let h = '<a href="#market" class="back"><i class=i-left></i>Back</a><h1 style="margin:14px 0 0">Test guide</h1><div class="small mut" style="white-space:normal">For Redox and Vacas · test app · free test money (Solana devnet). Tick each step when it works. Your progress stays on this phone.</div>' +
    '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + ALL + '" aria-valuenow="' + n + '"><i style="width:' + Math.round(n / ALL * 100) + '%"></i></div><div class="small"><b>' + n + " of " + ALL + "</b> done</div>";
  for (const g of G) {
    h += "<h2>" + esc(g.t) + "</h2>" + (g.d ? '<div class="small mut" style="white-space:normal">' + esc(g.d) + "</div>" : "");
    for (const [id, t, what, ok] of g.s) h += '<label class="gi' + (ST[id] ? " ok" : "") + '"><input type="checkbox" data-gck="' + id + '"' + (ST[id] ? " checked" : "") + '><span><b>' + esc(t) + '</b><span class="small" style="white-space:normal;display:block">' + esc(what) + '</span><span class="small mut" style="white-space:normal;display:block">Should happen: ' + esc(ok) + "</span></span></label>";
  }
  h += '<label for="gNotes">Notes (what failed, what was confusing)</label><textarea id="gNotes" maxlength="2000" placeholder="E.g. step 2.3: the seller never answered">' + esc(ST._notes || "") + "</textarea>" +
    '<div class="acts" style="margin-top:12px"><button class="btn" data-gcopy="1">Copy summary</button><button class="btn sec" data-greset="1">Start again</button></div>';
  b.innerHTML = h;
}
function summary() {
  const who = (window.S && S.user && (S.user.rawName || S.user.name)) || "me";
  let t = "Dentro test guide · " + who + " · " + done() + "/" + ALL + "\n";
  for (const g of G) if (g.s.length) t += g.t + ": " + g.s.map(x => (ST[x[0]] ? "✅" : "⬜") + " " + x[1]).join(" · ") + "\n";
  if (ST._notes) t += "Notes: " + ST._notes + "\n";
  return t;
}
function show() { ensureSection(); if ((location.hash || "").split("/")[0] === "#guide") { document.querySelectorAll("section").forEach(s => s.classList.toggle("on", s.id === "s-guide")); document.title = "Test guide · Dentro"; render(); } }
document.addEventListener("change", e => { const c = e.target.closest("[data-gck]"); if (!c) return; ST[c.dataset.gck] = c.checked; if (!c.checked) delete ST[c.dataset.gck]; put(); render(); });
document.addEventListener("input", e => { if (e.target.id === "gNotes") { ST._notes = e.target.value; put(); } });
document.addEventListener("click", e => {
  const t = e.target.closest("[data-gcopy],[data-greset],[data-guide]"); if (!t) return;
  if (t.dataset.guide) { e.preventDefault(); if (typeof closeM === "function") closeM(); location.hash = "#guide"; return; }
  if (t.dataset.greset) { if (confirm("Clear all ticks and notes on this phone?")) { ST = {}; put(); render(); } return; }
  const txt = summary();
  (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast("<i class=i-ok></i> Summary copied · paste it in the group"))
    .catch(() => { if (typeof showM === "function") showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Summary</h2><textarea readonly style="width:100%;min-height:220px">' + esc(txt) + "</textarea>"); });
});
// entry points: footer link (everyone, also signed out), Account sheet and your own profile
const foot = document.querySelector("footer nav.legal"); if (foot && !foot.querySelector("[data-guide]")) { const a = document.createElement("a"); a.href = "#guide"; a.dataset.guide = "1"; a.textContent = "Test guide"; foot.insertBefore(a, foot.firstChild); }
const btnH = '<button class="btn sec" data-guide="1" style="width:100%;margin-top:8px">📋 Test guide · ' + "{n}" + "</button>";
const _oa = window.openAccount;
window.openAccount = function () { const r = _oa.apply(this, arguments); const m = document.getElementById("mBody"); if (m && !m.querySelector("[data-guide]")) m.insertAdjacentHTML("beforeend", btnH.replace("{n}", done() + "/" + ALL)); return r; };
const _rp = window.renderProfile;
window.renderProfile = function (k) { const r = _rp.apply(this, arguments); const u = document.getElementById("uBody"); if (u && k === ME && !u.querySelector("[data-guide]")) u.insertAdjacentHTML("beforeend", btnH.replace("{n}", done() + "/" + ALL)); return r; };
addEventListener("hashchange", show);
ensureSection(); show();
window.SidesGuide = { G, summary };
})();
