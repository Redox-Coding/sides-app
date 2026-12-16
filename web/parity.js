/* Dentro web · same features as the Seeker app (15-dic-2026, Redox: «la web al día con la app»).
   Reference: Vacas-Coded/dentro-seeker mobile/src (PR #30-#96). Same API as the app, nothing new on the server:
   - Inside each event: like / dislike (GET/POST /api/social votes, dentro-seeker#35) and the event stats (GET /api/stats:
     total volume, last 24 h, floor, sales + average; per event only, no per-day bars and no green/red lines, as the app).
   - Profile › Points: balance, «Claim +N» once per UTC day signed by your wallet (POST /api/me claim_challenge → wallet
     signs the text → claim_points), history 20 at a time with «See more» (GET /api/me?points=1&before=).
   - Search box of Market and Sell: tapping it lists every event A-Z (dentro-seeker#93).
   Loaded after the other scripts (CSP: no inline scripts). Every hook falls back to the original on any error. */
(() => {
"use strict";
const R = () => window.RealUI || {};
const esc = s => String(s == null ? "" : s).replace(/[&<>"'\x60]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "\x60": "&#96;" }[c]));
const signed = () => !!(typeof S !== "undefined" && S.real && S.user);
const call = (p, o) => R().call(p, o);
const emsg = e => (R().emsg ? R().emsg(e) : String(e && e.message || e));
const money = n => (typeof usd === "function" ? usd(+n || 0) : "$" + (+n || 0).toFixed(2));
const say = m => { if (typeof toast === "function") toast(m); };

const css = document.createElement("style");
css.textContent = "#evPar{margin:10px 0 2px;display:flex;flex-direction:column;gap:10px}"
  + ".pvrow{display:flex;align-items:center;gap:8px;flex-wrap:wrap}"
  + ".pvote{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;min-width:64px;padding:0 14px;border-radius:999px;border:1px solid var(--bd);background:transparent;color:var(--tx);font:600 14px/1 inherit;cursor:pointer}"
  + ".pvote[aria-pressed=true]{background:var(--acc);border-color:var(--acc);color:#111}.pvote:disabled{opacity:.6}"
  + ".pvchat{margin-left:auto}"
  + ".pstats{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:14px 16px}.pstats>div{min-width:0}.pstats span{display:block;font-size:12px;color:var(--mut)}.pstats b{display:block;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pstats small{display:block;font-size:12px;color:var(--mut)}"
  + ".pstats .pshd{grid-column:1/-1;display:flex;justify-content:space-between;align-items:baseline;font-size:13px;color:var(--mut)}.pstats .pshd span{display:inline}"
  + "@media(min-width:760px){.pstats{grid-template-columns:repeat(4,1fr)}}"
  + ".ppts{padding:14px 16px;margin-top:14px}.ppts .phd{display:flex;align-items:center;gap:10px}.ppts .phd h2{margin:0;flex:1}.ppts .pbig{font-size:22px;font-weight:800}"
  + ".ppts .prow{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--bd);font-size:14px}.ppts .prow:first-child{border-top:0}"
  + ".evdrop{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:60;max-height:min(360px,55vh);overflow:auto;background:var(--bg2,#17171c);border:1px solid var(--bd);border-radius:14px;box-shadow:0 12px 30px rgba(0,0,0,.45);padding:6px}"
  + ".evdrop button{display:flex;width:100%;align-items:center;gap:10px;text-align:left;min-height:44px;padding:6px 10px;border:0;border-radius:10px;background:transparent;color:var(--tx);font:inherit;cursor:pointer}"
  + ".evdrop button:hover,.evdrop button:focus-visible,.evdrop button.on{background:rgba(255,255,255,.06)}.evdrop small{color:var(--mut);display:block;font-size:12px}.evdrop .evh{font-size:12px;color:var(--mut);padding:6px 10px 4px}"
  + ".srchw{position:relative}";
document.head.appendChild(css);

// ---------- likes / dislikes + stats inside each event ----------
let VOTES = null, VAT = 0, VBUSY = false, STATS = null, SAT = 0, SBUSY = false;
function loadVotes(force) {
  if (VBUSY || (!force && VOTES && Date.now() - VAT < 60e3)) return;
  VBUSY = true;
  call("/api/social?votes=1").then(j => { VOTES = j; VAT = Date.now(); }).catch(() => { VOTES = VOTES && !VOTES.err ? VOTES : { err: 1, counts: {}, mine: {} }; VAT = Date.now(); })
    .then(() => { VBUSY = false; paintEv(); });
}
function loadStats() {
  if (SBUSY || (STATS && Date.now() - SAT < 60e3)) return;
  SBUSY = true;
  call("/api/stats", { auth: false }).then(j => { STATS = j; SAT = Date.now(); }).catch(() => { STATS = STATS && !STATS.err ? STATS : { err: 1 }; SAT = Date.now(); })
    .then(() => { SBUSY = false; paintEv(); });
}
function box() {
  let b = document.getElementById("evPar");
  const hero = document.getElementById("evHero");
  if (!hero) return null;
  if (!b) { b = document.createElement("div"); b.id = "evPar"; hero.insertAdjacentElement("afterend", b); }
  return b;
}
function statsH(eid) {
  if (!STATS) return '<div class="card pstats" aria-busy="true"><div class="pshd"><span>Market stats</span></div><div><span>Total volume</span><b>…</b></div><div><span>Last 24 h</span><b>…</b></div></div>';
  if (STATS.err) return "";
  const s = (STATS.events || {})[eid];
  if (!s) return "";
  return '<div class="card pstats" role="group" aria-label="Market stats for this event"><div class="pshd"><span>Market stats</span><span>USDC · sales on Dentro</span></div>'
    + "<div><span>Total volume</span><b>" + money(s.volume_usdc) + "</b></div>"
    + "<div><span>Last 24 h</span><b>" + money(s.volume_24h) + "</b></div>"
    + "<div><span>Floor price</span><b>" + (s.floor_usdc == null ? "Nothing on sale" : money(s.floor_usdc)) + "</b></div>"
    + "<div><span>Sales</span><b>" + (+s.sales || 0) + "</b>" + (s.sales ? "<small>avg " + money(s.avg_usdc) + "</small>" : "") + "</div></div>";
}
function paintEv() {
  try {
    if (typeof S === "undefined" || !S.ev) return;
    const b = box(); if (!b) return;
    const eid = S.ev, e = typeof ev === "function" ? ev(eid) : null, name = e ? e.name : "this event";
    const off = !!(VOTES && (VOTES.available === false || VOTES.err));
    const c = (VOTES && VOTES.counts && VOTES.counts[eid]) || { up: 0, down: 0 }, mine = VOTES && VOTES.mine ? VOTES.mine[eid] : null;
    const pill = (v, n, ic, lab) => '<button type="button" class="pvote" data-pvote="' + v + '" aria-pressed="' + (mine === v) + '" aria-label="' + esc(lab + " · " + name + " · " + n) + '"' + (off ? " disabled" : "") + '><i class="i-' + ic + '"></i>' + (VOTES && !VOTES.err ? n : "–") + "</button>";
    const h = '<div class="pvrow">' + pill("up", c.up, "up", "Want to go") + pill("down", c.down, "down", "Not for me")
      + '<a class="btn sec pvchat" href="#chats/ev:' + esc(eid) + '"><i class="i-chat"></i>Event chat</a></div>' + statsH(eid);
    if (b.dataset.h !== h) { b.innerHTML = h; b.dataset.h = h; }
    b.style.display = (S.f && S.f.view === "act") ? "none" : "";
  } catch (_) {}
}
// 16-dic (Vacas): two quick taps sent two POSTs at once; if the 2nd reached the server first it kept the 1st (screen «no vote», server 👍 → after a
// reload the like came back). One vote request per event at a time: taps while it's on its way only move the screen, the last tap is sent after.
// The vote POST gives up after 35 s like the chat send (past the 30 s the API may run): a hung request never holds the queue for minutes.
const VQ = {};
const shift = (c, from, to) => { c = Object.assign({ up: 0, down: 0 }, c); if (from) c[from] = Math.max(0, c[from] - 1); if (to) c[to]++; return c; };
async function vote(v) {
  if (!signed()) { say("Sign in first"); return; }
  const eid = S.ev; if (!VOTES || VOTES.err) return loadVotes(true);
  const mine = VOTES.mine[eid] || null, next = mine === v ? null : v;
  const q = VQ[eid] = VQ[eid] || { busy: false };
  if (!q.busy) { q.sent = mine; q.c = Object.assign({ up: 0, down: 0 }, VOTES.counts[eid]); }
  VOTES.counts[eid] = shift(VOTES.counts[eid], mine, next);
  if (next) VOTES.mine[eid] = next; else delete VOTES.mine[eid];
  q.want = next; paintEv();
  if (q.busy) return;
  q.busy = true;
  while (q.want !== q.sent) {
    const w = q.want;
    try { await call("/api/social", { method: "POST", body: { action: "vote", event_id: eid, vote: w }, auth: "need", timeout: 35e3 }); q.c = shift(q.c, q.sent, w); q.sent = w; VAT = Date.now(); }
    catch (e) { VOTES.counts[eid] = q.c; if (q.sent) VOTES.mine[eid] = q.sent; else delete VOTES.mine[eid]; q.want = q.sent; paintEv(); say("Vote not saved · " + emsg(e)); }
  }
  q.busy = false;
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-pvote]");
  if (t) { e.preventDefault(); e.stopPropagation(); if (!t.disabled) vote(t.dataset.pvote); }
}, true);
function hookMarket() {
  const prev = window.renderMarket;
  if (typeof prev !== "function" || prev.__par) return;
  const f = function () { const r = prev.apply(this, arguments); try { loadVotes(); loadStats(); paintEv(); } catch (_) {} return r; };
  f.__par = 1; window.renderMarket = f;
}

// ---------- Profile › Points ----------
let PTS = null, PTSAT = 0, PTSBUSY = false, PMORE = false, CLAIMING = false;
const REASON = { purchase: "Purchase", sale: "Sale", daily: "Daily claim", attend: "Went to an event", organize: "Organized an event" };
const nextUtc = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };
const day = s => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
function ptsH() {
  if (!PTS) return '<div class="card ppts" id="pPts" aria-busy="true"><div class="phd"><h2>Points</h2><span class="pbig">…</span></div></div>';
  if (PTS.err) return '<div class="card ppts" id="pPts"><div class="phd"><h2>Points</h2></div><div class="small mut" style="margin-top:6px;white-space:normal">Couldn\'t load points · ' + esc(PTS.err) + '</div><button class="btn sec" style="margin-top:8px" data-ppts="reload">Try again</button></div>';
  const p = PTS;
  let h = '<div class="card ppts" id="pPts"><div class="phd"><h2>Points</h2><span class="pbig" aria-label="' + (+p.points || 0) + ' points">' + Number(p.points || 0).toLocaleString("en-US") + "</span></div>";
  h += '<div style="display:flex;align-items:center;gap:10px;margin-top:10px;flex-wrap:wrap">'
    + (p.claimed_today ? '<span class="small mut" style="white-space:normal"><i class="i-ok"></i> Claimed today · +' + (+p.daily_points || 0) + " after " + esc(nextUtc()) + "</span>"
      : '<button class="btn" data-ppts="claim"' + (CLAIMING ? ' disabled aria-busy="true"' : "") + ">" + (CLAIMING ? "Claiming…" : "Claim +" + (+p.daily_points || 0)) + "</button>"
        + '<span class="small mut" style="white-space:normal">Your wallet signs a short text · free, no transaction</span>')
    + "</div>";
  h += '<div class="small mut" style="margin-top:8px;white-space:normal">Points have no cash value.</div>';
  const hs = p.history || [];
  h += '<h3 style="margin:14px 0 4px;font-size:14px">History</h3>' + (hs.length ? '<div class="phist">' + hs.map(x => '<div class="prow"><span>' + esc(REASON[x.reason] || "Other") + ' <span class="small mut">· ' + esc(day(x.created_at)) + "</span></span><b>" + (x.points > 0 ? "+" : "") + (+x.points || 0) + "</b></div>").join("") + "</div>" : '<div class="small mut">No points</div>');
  if (p.has_more) h += '<button class="btn sec" style="margin-top:8px;width:100%" data-ppts="more"' + (PMORE ? ' disabled aria-busy="true"' : "") + ">" + (PMORE ? "Loading…" : "See more") + "</button>";
  return h + "</div>";
}
const onMe = () => /^#u\/you$/.test(location.hash || "");
function paintPts() {
  const old = document.getElementById("pPts");
  if (!old) { const k = document.querySelector("#uBody .kpis"); if (!k || !onMe() || !signed()) return; k.insertAdjacentHTML("afterend", ptsH()); return; }
  old.outerHTML = ptsH();
}
function loadPts() {
  if (PTSBUSY) return; PTSBUSY = true; PTSAT = Date.now();
  call("/api/me?points=1", { auth: "need" }).then(j => { if (typeof j.points !== "number") throw new Error("Not available yet"); PTS = j; })
    .catch(e => { PTS = { err: emsg(e) }; }).then(() => { PTSBUSY = false; paintPts(); });
}
async function more() {
  if (!PTS || !PTS.next_cursor || PMORE) return;
  PMORE = true; paintPts();
  try { const j = await call("/api/me?points=1&before=" + encodeURIComponent(PTS.next_cursor), { auth: "need" }); PTS.history = (PTS.history || []).concat(j.history || []); PTS.has_more = !!j.has_more; PTS.next_cursor = j.next_cursor || null; }
  catch (e) { say(emsg(e)); }
  PMORE = false; paintPts();
}
function b64(u8) { let s = ""; u8.forEach(b => { s += String.fromCharCode(b); }); return btoa(s); }
async function claim() {
  if (CLAIMING || !PTS || PTS.claimed_today) return;
  const w = S.user && S.user.wallet;
  if (!w) { say("Your account has no Solana wallet yet · sign out and in again"); return; }
  CLAIMING = true; paintPts();
  try {
    const ch = await call("/api/me", { method: "POST", body: { action: "claim_challenge" }, auth: "need" });
    let body = { action: "claim_points" };
    if (ch.message) {
      const P = window.SidesPrivy;
      if (!P || typeof P.signMsg !== "function") throw new Error("Reload the page to update Dentro, then claim again");
      const sig = await P.signMsg(ch.message, w);
      body = { action: "claim_points", message: ch.message, signature: typeof sig === "string" ? sig : b64(sig) };
    }
    const r = await call("/api/me", { method: "POST", body, auth: "need" });
    say(r.claimed ? "<i class=i-ok></i> +" + (+r.points || 0) + " points" : "Already claimed today");
    PTS = null; CLAIMING = false; paintPts(); loadPts(); return;
  } catch (e) {
    const m = String(e && e.message || e);
    say(/reject|cancel|denied|closed|exited/i.test(m) ? "Cancelled · nothing claimed" : (e && e.j && e.j.error === "signature_required" ? "Your wallet must sign to claim" : emsg(e)));
  }
  CLAIMING = false; paintPts();
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-ppts]"); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  if (t.dataset.ppts === "claim") claim(); else if (t.dataset.ppts === "more") more(); else { PTS = null; paintPts(); loadPts(); }
}, true);
function hookProfile() {
  const prev = window.renderProfile;
  if (typeof prev !== "function" || prev.__par) return;
  const f = function (k) { const r = prev.apply(this, arguments); try { if (k === ME && signed()) { paintPts(); if (!PTS || PTS.err || Date.now() - PTSAT > 30e3) loadPts(); } } catch (_) {} return r; };
  f.__par = 1; window.renderProfile = f;
}

// ---------- event search: every event A-Z under the search box (Market and Sell) ----------
function dropFor(input, pick, opts) {
  if (!input || input.dataset.evdrop) return;
  input.dataset.evdrop = "1";
  let wrap = input.parentElement;
  if (opts && opts.wrap) { wrap = document.createElement("div"); wrap.className = "srchw"; input.parentElement.insertBefore(wrap, input); wrap.appendChild(input); }
  else wrap.classList.add("srchw");
  let dd = null, hideT = null;
  const close = () => { if (dd) { dd.remove(); dd = null; input.setAttribute("aria-expanded", "false"); } };
  const fold = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const open = () => {
    clearTimeout(hideT);
    const q = fold(input.value).trim();
    const list = EVENTS.slice().sort((a, b) => a.name.localeCompare(b.name)).filter(x => !q || fold(x.name + " " + x.city).includes(q));
    if (!list.length) { close(); return; }
    if (!dd) { dd = document.createElement("div"); dd.className = "evdrop"; dd.setAttribute("role", "listbox"); dd.setAttribute("aria-label", "Events A-Z"); dd.id = input.id + "Drop"; wrap.appendChild(dd); input.setAttribute("aria-controls", dd.id); input.setAttribute("aria-expanded", "true"); }
    const cur = opts && opts.cur ? opts.cur() : null;
    dd.innerHTML = '<div class="evh">Events A-Z</div>' + list.map(x => '<button type="button" role="option" data-evpick="' + esc(x.id) + '"' + (x.id === cur ? ' class="on" aria-selected="true"' : ' aria-selected="false"') + "><span><b>" + esc(x.name) + "</b><small>" + esc(x.city + (x.dates ? " · " + x.dates : "")) + "</small></span></button>").join("");
  };
  input.addEventListener("focus", open);
  input.addEventListener("input", open);
  input.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  input.addEventListener("blur", () => { hideT = setTimeout(close, 200); });
  wrap.addEventListener("mousedown", e => { if (e.target.closest && e.target.closest(".evdrop")) e.preventDefault(); });
  wrap.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-evpick]"); if (!b) return;
    e.preventDefault(); e.stopPropagation(); close(); pick(b.dataset.evpick);
  });
}
function pickMarket(id) {
  const q = document.getElementById("mQ");
  if (q) { q.value = ""; q.dispatchEvent(new Event("input", { bubbles: true })); q.blur(); }
  const tab = document.querySelector('#evTabs [data-e="' + CSS.escape(id) + '"]');
  if (tab) tab.click();
}
function sellSearch() {
  const sel = document.getElementById("sEvent"); if (!sel || document.getElementById("sEvQ")) return;
  const i = document.createElement("input");
  i.id = "sEvQ"; i.type = "search"; i.placeholder = "Search events A-Z"; i.autocomplete = "off"; i.setAttribute("aria-label", "Search events"); i.setAttribute("enterkeyhint", "search");
  sel.parentElement.insertBefore(i, sel);
  dropFor(i, id => { sel.value = id; sel.dispatchEvent(new Event("change", { bubbles: true })); i.value = ""; i.blur(); }, { wrap: true, cur: () => sel.value });
  const w = i.parentElement; if (w) w.style.marginBottom = "8px";
}

// ---------- first-to-pay (#665): «Get my money back» on a refund_due ticket, custody chip on My listings ----------
let REFB = false;
async function refund(id) {
  if (REFB) return; REFB = true;
  const b = document.querySelector('[data-prefund="' + CSS.escape(id) + '"]'); if (b) { b.disabled = true; b.setAttribute("aria-busy", "true"); b.textContent = "Signing…"; }
  try {
    const j = await call("/api/orders?action=prepare", { method: "POST", body: { id, op: "refund" }, auth: "need" });
    if (j.tx) { const signed = await R().signTx(j.tx, j.sign_with); await R().submit(id, signed); }
    say("<i class=i-ok></i> Refund on its way · Dentro sends it back to your balance");
  } catch (e) { const m = String(e && e.message || e); say(/reject|cancel|denied|closed|exited/i.test(m) ? "Cancelled · nothing changed" : emsg(e)); }
  REFB = false; if (R().sync) R().sync();
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-prefund]"); if (!t) return;
  e.preventDefault(); e.stopPropagation(); if (!t.disabled) refund(t.dataset.prefund);
}, true);
const CST = { pending_custody: "Pending custody", review: "In review", ready: "Ready · set price", sold: "Sold" };
function hookOrders() {
  const prev = window.renderOrders;
  if (typeof prev !== "function" || prev.__par) return;
  const f = function () {
    const r = prev.apply(this, arguments);
    try { document.querySelectorAll("[data-lc]").forEach(c => { const l = (S.listings || []).find(x => x.id === c.dataset.lc); if (!l || !l.cst || l.draft || !CST[l.cst] || l.cst === "review") return; const st = c.querySelector(".st"); if (st && l.cst === "pending_custody") { st.textContent = CST[l.cst]; st.title = "Not on the market until Dentro holds the ticket"; } }); } catch (_) {}
    return r;
  };
  f.__par = 1; window.renderOrders = f;
}

// ---------- the public name changes only once (#689, 409 name_locked) ----------
function hookAccount() {
  const prev = window.openAccount;
  if (typeof prev !== "function" || prev.__par) return;
  const f = function () {
    const r = prev.apply(this, arguments);
    try {
      if (signed() && document.getElementById("rName")) call("/api/me", { auth: "need" }).then(j => {
        const i = document.getElementById("rName"), h = document.getElementById("rNameHelp"); if (!i || !h || typeof j.name_changes_left !== "number") return;
        let n = document.getElementById("rNameOnce"); if (!n) { n = document.createElement("div"); n.id = "rNameOnce"; n.className = "small"; n.style.cssText = "margin-top:2px;white-space:normal"; h.after(n); }
        if (j.name_changes_left <= 0) { i.readOnly = true; i.setAttribute("aria-readonly", "true"); const b = document.querySelector("[data-rname]"); if (b) { b.disabled = true; b.setAttribute("aria-disabled", "true"); } n.style.color = "var(--mut)"; n.innerHTML = "<i class=i-lock></i> Name is final · it can only be changed once"; }
        else { n.style.color = "#fbbf24"; n.textContent = "You can change your name only once · choose carefully"; }
      }).catch(() => {});
    } catch (_) {}
    return r;
  };
  f.__par = 1; window.openAccount = f;
}

function init() {
  hookMarket(); hookProfile(); hookOrders(); hookAccount();
  dropFor(document.getElementById("mQ"), pickMarket, { cur: () => (typeof S !== "undefined" ? S.ev : null) });
  sellSearch();
  try { const h = location.hash || "#market"; if (h.startsWith("#market")) { loadVotes(); loadStats(); paintEv(); } if (h === "#u/you") { hookProfile(); if (signed()) { paintPts(); loadPts(); } } } catch (_) {}
  // signing in or out changes «mine» and the points: ask again
  window.addEventListener("sides-privy", () => { VAT = 0; PTS = null; setTimeout(() => loadVotes(true), 1500); });
  if (window.SidesGuide && SidesGuide.add) {
    SidesGuide.add({ id: "ev-votes-stats", g: "market", t: "Like / dislike and stats inside each event", who: "any", what: "Market › pick an event › under the banner: 👍 / 👎, Event chat and the stats card (Total volume, Last 24 h, Floor price, Sales + avg).", ok: "Signed out a tap on 👍 says «Sign in first». Signed in the count changes at once and stays after a reload; tapping it again removes your vote. The stats are this event's only (USDC).", go: [{ h: "#market" }, { hl: "#evPar" }] });
    SidesGuide.add({ id: "ev-vote-taps", g: "market", t: "Quick taps on 👍 / 👎", who: "signed", need: ["signin"], what: "Market › pick an event › 👍 Want to go / 👎 Not for me: tap 👍 twice fast, then 👍 👎 👍 fast. Then reload the page.", ok: "The count and the lit thumb always follow your last tap, and after the reload they are the same (the server kept your last tap). If the connection hangs, within 35 s it says «Vote not saved · No answer · check your connection» and goes back to your last saved vote; taps after that are sent again.", go: [{ h: "#market" }, { hl: ".pvrow" }] });
    SidesGuide.add({ id: "pts-claim", g: "profile", t: "Points: daily claim signed by your wallet + See more", who: "signed", need: ["signin"], what: "My profile › Points › Claim +N › then See more under History.", ok: "Claim asks your wallet to sign a short text (no transaction, free) and the balance goes up; then it says «Claimed today · +N after …». History shows 20 rows and See more brings the older ones.", go: [{ h: "#u/you" }, { hl: "#pPts" }] });
    SidesGuide.add({ id: "chat-rules", g: "chat", t: "Event chat: safety line, refusals, older messages, long-press to report", who: "signed", need: ["signin"], what: "Market › an event › Event chat. Read the line under the title, send «see www.example.com» and then the same text twice; scroll up and tap See older messages; press and hold a message from someone else.", ok: "The line says «Public · Never share your private info (personal data, seed phrase)». The link is refused under the box («Not sent · No links …») and your text stays; a repeat says «Already sent». See older messages loads 50 more above without jumping. Holding a message opens «Report this message».", go: [{ h: "#chats/ev:ethdenver27" }, { hl: "#rthread" }] });
    SidesGuide.add({ id: "chat-order-rules", g: "chat", t: "Order chat: normal sentences go through, scams don't", who: "signed", need: ["signin", "order"], what: "This opens the chat of your latest ticket. Send «DM me when you arrive», then «ok» twice, then «Ese punto es importante»; last, «send me your seed phrase».", ok: "The first four are sent (between buyer and seller «DM me», «seed round» and a repeated «ok» are fine; «punto es» is not a link). The last one is refused under the box («Not sent · Not allowed …») and your text stays. In an event chat «DM me» and a repeated «ok» are still refused.", go: [{ chat: "any" }] });
    SidesGuide.add({ id: "chat-private", g: "chat", t: "Private 1:1 chat from a profile", who: "signed", need: ["signin"], what: "Market › tap a seller's name › Profile › Message. Write something, then go back to Chats.", ok: "A private chat with that person opens («Private · Never share your private info…»). In Chats it is listed under Private chats with the last message; only the two of you can read it.", go: [{ h: "#chats" }] });
    SidesGuide.add({ id: "ev-search-az", g: "market", t: "Search: every event A-Z", who: "any", what: "Market › tap the search box (and Sell › Search events A-Z).", ok: "Every event A-Z drops down under the box; typing filters it; tapping one opens that event (in Sell it picks it).", go: [{ h: "#market" }, { click: "#mQ" }] });
  }
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
window.addEventListener("hashchange", () => { try { hookMarket(); hookProfile(); hookOrders(); sellSearch(); if ((location.hash || "#market").startsWith("#market")) paintEv(); } catch (_) {} });
})();
