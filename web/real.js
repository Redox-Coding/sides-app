/* Dentro v10 · real accounts (Privy) with server data (Supabase via /api) and payments on Solana (NET from app.js:
   test app = devnet test USDC, main app = mainnet USDC; main app shows "Coming soon" until its escrow exists).
   Loaded after app.js. Demo mode (signed out) is untouched: every wrapper falls back to the original function.
   Server strings are always escaped before they reach innerHTML. QR images are kept in memory only. */
(() => {
"use strict";
const esc = s => String(s == null ? "" : s).replace(/[&<>"'\x60]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "\x60": "&#96;" }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UUIDRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IMGRE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const ST = { pending: "pending", paid: "unlocked", issue: "issue", dispute: "dispute", released: "released", refunded: "refunded" };
LABEL.pending = "Waiting for payment"; LABEL.refund_due = "Refund due";
const EXP = "https://explorer.solana.com/";
const ERR = {
  qr_sample_not_allowed: "Sample QRs only work on the test app", no_sample_for_side: "No sample QR for this side event",
  insufficient_funds: "Not enough test USDC · get some free below", listing_unavailable: "Someone else is buying this one · try another", own_listing: "That's your own listing",
  rate_limited: "Too many requests · wait a moment and try again", name_locked: "Name is final", account_blocked: "Your account is paused by Dentro moderation", tx_expired: "Took too long to confirm · try again",
  tx_failed: "The network rejected the payment · nothing was charged", wallet_not_connected: "Your Dentro wallet isn't ready on this device · sign in again", no_wallet: "Your account has no Solana wallet yet · sign out and in again",
  bad_qr_image: "Upload a PNG, JPEG or WebP screenshot (max 1.2 MB)",
  qr_unreadable: "We couldn't find a QR in this image · upload a screenshot where the whole QR is big and sharp",
  qr_too_small: "The QR is too small to read safely · zoom in on your Luma ticket so the QR fills most of the screen, then screenshot again",
  qr_not_luma: "This isn't a Luma check-in QR · Dentro only accepts the QR from your Luma ticket (luma.com/check-in/…)",
  qr_not_checkin: "This QR links to a Luma page, not to your ticket · open your ticket in Luma and screenshot its QR",
  qr_wrong_event: "This QR is for a different Luma event · pick the side event that matches your ticket",
  qr_duplicate: "This QR is already listed or sold on Dentro · each ticket can only be sold once",
  qr_duplicate_mine: "You already listed this QR · find it in Orders → Listed",
  qr_mismatch: "The QR changed while uploading · pick the screenshot again", bad_side: "Pick a side event", too_many_listings: "You have 50 live listings · remove some first", payments_paused: "Payments are paused for maintenance", escrow_closed: "This order is already settled on-chain", dispute_window_closed: "Too late to freeze the payment · the window ends 24 h after the event", already_submitted: "Still confirming the last step · wait a few seconds",
  no_session: "Session ended · sign in again", token_expired: "Session ended · sign in again", invalid_token: "Session ended · sign in again", missing_token: "Session ended · sign in again", ticket_not_in_custody: "This ticket isn't in Dentro custody yet", ticket_duplicate: "This ticket is already listed on Dentro", ticket_file_type: "Use a QR image (PNG/JPG), a PDF or a Wallet pass", ticket_file_too_big: "That file is too big · max 1.5 MB", bad_ticket_file: "Couldn't read that file", ticket_unreadable: "We couldn't find a QR in that image · upload a clearer one or the PDF", bad_return_email: "Add your email on the ticket site", bad_platform: "Pick where the ticket is", ticket_email_needed: "Add the email where you want the ticket", bad_email: "That email doesn't look right", ticket_already_transferred: "The ticket was already sent to your email", transfer_in_progress: "Dentro is sending it right now · try again in a minute", task_changed: "Someone already handled this transfer", chat_link: "Links aren't allowed in Dentro chats", chat_too_long: "Too long · 500 characters max", chat_offensive: "Not allowed · it looks like a scam or an insult", chat_repeat: "Already sent · say something new", chat_rate: "Too fast · wait a minute", someone_paying: "Someone is paying for this one right now · try again in a minute", listing_sold: "Sold to someone else · you were not charged", signature_required: "Your wallet must sign to claim", already_rated: "You already rated this order", enough_test_funds: "You already have plenty of test USDC",
  tickets_not_sold_for_this_event: "ETHDenver admission is free · sell side event QRs", bad_note: "Note: 280 characters max", bad_body: "Message: 1 to 1000 characters", not_found: "Not found", forbidden: "Not allowed",
  payments_not_configured: "Payments aren't configured", seller_can_still_answer: "The seller has 72 h from the complaint to answer. Until then you can only pay the seller in full.", escrow_unavailable: "Escrow unavailable · try again later", "user rejected": "Cancelled"
};
Object.assign(ERR, { price_changed: "The seller changed the price while you were looking · nothing was charged · check the new one", already_paid: "You already paid for this ticket · here it is", payment_confirming: "Your payment is still confirming · don't pay again", someone_paying: "Someone is paying for it right now · try again in a moment",
  complaint_just_opened: "The buyer froze this payment on their own. The complaint is open now and the seller can answer · decide it from the list" });
// main app (3-dic): real USDC, no faucet
if (NET.main) Object.assign(ERR, { insufficient_funds: "Not enough USDC in your Dentro wallet", enough_test_funds: "Not available here" });
Object.assign(ERR, { escrow_coming_soon: "Payments are coming soon", faucet_unavailable: "Not available here", payments_misconfigured: "Payments are paused for maintenance", over_order_limit: "This is above the maximum per purchase during the beta", escrow_cap_reached: "Dentro is at its payment limit right now · try again later" });
// 12-dic: API codes that still reached the screen raw («too many pending», «not found or sold»…)
Object.assign(ERR, { too_many_pending: "You already have 3 purchases in progress · finish one in Orders or wait a few minutes", not_found_or_sold: "This listing was already sold or removed", qr_not_valid_on_luma: "Luma says this ticket isn't valid · check it's approved in your Luma ticket", bad_telegram: "Telegram @: 4 to 32 letters, numbers or _", sign_in_required: "Sign in first", draft_unavailable: "Drafts aren't available right now · publish the listing instead", messages_cant_be_deleted: "Chat messages can't be deleted · they're the record of the deal" });
const emsg = e => { const m = String(e && e.message || e); return ERR[m] || (/reject|cancel|denied|closed/i.test(m) ? "Cancelled" : m.replace(/_/g, " ")); };
// 4-dic UX: one short, human line in checkout instead of a "devnet / test USDC" box on every sheet
const TMONEY = '<div class="tmoney" role="note"><i class=i-info></i><span><b>Test app</b> · you pay with free test money. Nothing real is charged.</span></div>';
const BETA = NET.test ? '' // 4-dic UX: the top bar already says it on every screen; checkout keeps one short line (TMONEY)
  : !NET.escrow ? '<div class="betab" role="note"><i class=i-info></i><span><b>Coming soon.</b> Payments open soon. You can already browse, list and chat.</span></div>'
  : '<div class="betab" role="note"><i class=i-info></i><span><b>Beta · real money.</b> Payments in USDC on Solana' + (NET.maxOrder ? ", up to $" + NET.maxOrder + " per purchase" : "") + '.</span></div>';
const SOON = !NET.escrow; // main app before its escrow exists: nothing can be bought
const mon = t => { const d = new Date(t); return isNaN(d) ? "—" : d.toLocaleString("en-US", { month: "short", year: "numeric" }); };
const exTx = s => EXP + "tx/" + encodeURIComponent(s) + NET.q, exAddr = a => EXP + "address/" + encodeURIComponent(a) + NET.q;
const R = window.RealUI = {};
let SYNC = null, POLL = null, ROOM = null, LASTID = 0, MSGS = [], DRAFT = {}, THERR = false, QRC = {}, WL = {}, AD = { tab: "disputes", data: {}, pct: 50, mode: null }, BUSY = false;

// ---------- styles for the new bits (CSP allows inline styles, not inline scripts) ----------
const css = document.createElement("style");
css.textContent = ".betab{display:flex;gap:8px;align-items:flex-start;margin:10px 0;padding:10px 12px;border:1px solid #6d5a1f;background:rgba(251,191,36,.08);border-radius:12px;font-size:13px;color:#fde68a}"
 + ".betab i{margin-top:2px}#betaBar{position:relative;z-index:40;text-align:center;font-size:12px;padding:4px 10px;background:#3b2f0b;color:#fde68a;border-bottom:1px solid #6d5a1f}"
 + ".mact{background:none;border:0;color:var(--mut);font-size:11px;padding:2px 6px;min-height:24px;cursor:pointer}.mact:hover{color:var(--tx)}.msg .who{display:block;font-size:11px;font-weight:700;color:var(--acc);margin-bottom:2px}"
 + ".rtabs{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}.rtabs .tab b{margin-left:4px}.note{margin-top:10px;padding:10px 12px;border-radius:12px;background:var(--bg2);border:1px solid var(--bd);font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere}"
 + ".acct .tst{font-size:10px;font-weight:700;color:#1b1b1f;background:#fbbf24;border-radius:6px;padding:0 5px;margin-left:4px}.paybox{margin-top:12px;display:flex;flex-direction:column;gap:8px}.spin{opacity:.8}"
 + ".rload{grid-column:1/-1;display:flex;flex-direction:column;gap:10px}.rsk{display:flex;flex-direction:column;gap:10px;padding:16px;min-height:84px}";
document.head.appendChild(css);

// ---------- API ----------
async function tok() { const P = await loadPrivy(); const t = await P.getAccessToken(); if (!t) throw new Error("no_session"); return t; }
const SESS_END = /^(token_expired|invalid_token|missing_token|user_not_found|sign_in_required)$/;
async function call(path, opt) {
  opt = opt || {};
  const h = { "content-type": "application/json" };
  if (opt.auth !== false && S.real && S.user) { try { h.authorization = "Bearer " + await tok(); } catch (e) { if (opt.auth === "need") throw e; } }
  // 16-dic (Vacas): on a phone with bars but no data (a packed venue, the metro) a request can hang for minutes with no error →
  // one hung read kept R.sync busy (no more syncs, skeleton for ever) and a hung chat send left «Sending…». Reads (and calls that
  // pass opt.timeout) give up after 35 s, past the 30 s the API functions may run, so a slow answer is never cut short.
  const ac = new AbortController(), lim = opt.timeout || ((opt.method || "GET") === "GET" ? 35e3 : 0); let late = false;
  const tm = lim ? setTimeout(() => { late = true; ac.abort(); }, lim) : 0;
  if (opt.signal) { if (opt.signal.aborted) ac.abort(); else opt.signal.addEventListener("abort", () => ac.abort(), { once: true }); }
  const NOANS = "No answer · check your connection";
  let r; try { r = await fetch(path, { method: opt.method || "GET", headers: h, signal: ac.signal, body: opt.body === undefined ? undefined : JSON.stringify(opt.body) }); } catch (_) { clearTimeout(tm); throw new Error(late ? NOANS : "You're offline"); }
  let j = {}; try { j = await r.json(); } catch (_) {}
  clearTimeout(tm); if (late) throw new Error(NOANS); // cut off while the body was still coming
  if (!r.ok || j.ok === false) { const je = j.error && typeof j.error === "object" ? (j.error.code || j.error.message) : j.error; const e = new Error(je || (r.status === 429 ? "rate_limited" : "http_" + r.status)); /* 15-dic: platform errors can be {error:{code,message}} -> never "[object Object]" */ e.status = r.status; e.j = j; if (r.status === 401 && opt.auth !== false && S.real && S.user && SESS_END.test(e.message)) setTimeout(() => { if (S.real) R.leave("Session ended · sign in again"); }, 0); /* 16-dic: an action that hits an ended session (vote, chat, save…) signs the app out like R.sync does, so «Sign in» is there again instead of a signed-in screen that keeps failing; not other 401s (daily claim: challenge_expired, bad_nonce) */ throw e; }
  return j;
}
R.call = call; R.tok = () => tok(); R.esc = esc; R.emsg = e => emsg(e); R.BETA = BETA; R.ERR = ERR;

// #40: until the first sync lands, lists show a skeleton (loading) or an error with Try again, never a misleading "nothing here yet"
let SERR = "";
const waiting = () => !!(S.real && S.user && !S.synced);
const skelH = n => '<div class="rload" role="status" aria-label="Loading">' + Array(n).fill('<div class="card rsk" aria-hidden="true"><span class="skel" style="width:65%"></span><span class="skel" style="width:40%"></span></div>').join("") + "</div>";
const holdH = n => SERR && !SYNC ? '<div style="grid-column:1/-1">' + emptyH("alert", "Couldn't load", esc(SERR) + (S.user && S.user.blocked ? "" : " · check your connection and try again."), '<button class="btn sec" data-rsync="1">Try again</button>') + "</div>" : skelH(n);

// ---------- enter / leave real mode ----------
function banner() {
  let b = $("betaBar");
  // 6-dic (Redox): the test app shows this bar to everyone (visitors too) instead of yellow TEST pills that looked like the old
  // Test/Real switch; the main app keeps it for signed-in users only.
  if ((S.real && S.user) || NET.test) {
    if (!b) { b = document.createElement("div"); b.id = "betaBar"; b.setAttribute("role", "region"); b.setAttribute("aria-label", "App status"); document.body.insertBefore(b, document.body.firstChild); }
    b.innerHTML = S.user && S.user.blocked ? "Your account is paused by Dentro moderation · you can still read your orders" : (NET.test ? "Test app · free test money · nothing real is charged" : SOON ? "Beta · payments coming soon" : "Beta · real money · USDC on Solana");
  } else if (b) b.remove();
  const db = document.querySelector(".logo .demo-b"); if (db) db.textContent = NET.main ? "Beta" : S.real ? "Test" : "Demo";
  if (window.PayAny && PayAny.applyMode) PayAny.applyMode(); // texts of this deployment (test app / main app)
}
R.enter = (p, wk, adm) => {
  if (!S.real) { save(); lsSet("sides_mode", "real"); S = loadS(true); }
  const old = S.user || {};
  S.user = { via: "privy", real: 1, did: p.privy_did, pid: p.id, email: esc(p.email || ""), ext: p.solana_address || "", name: esc(p.display_name || "you"), rawName: p.display_name || "",
    wallet: p.solana_address || "", walletKind: wk || old.walletKind || "", bal: old.pid === p.id ? (old.bal || 0) : 0, pk: 1, admin: !!adm, blocked: !!p.blocked_at, since: p.created_at };
  if (old.pid && old.pid !== p.id) { S.listings = []; S.orders = []; S.users = {}; }
  save(); renderTop(); banner(); R.sync();
};
R.leave = (m, wipe) => {
  stopPoll();
  if (S.real) { if (wipe) localStorage.removeItem("sides_real"); lsSet("sides_mode", "demo"); S = loadS(false); }
  QRC = {}; DRAFT = {}; closeM(); banner(); renderTop(); route(); if (m) toast(m);
};

// ---------- server -> local state ----------
function mapL(r, k) {
  const l = { id: r.id, real: 1, ev: r.event_id, kind: r.kind, price: +r.price_usdc, seller: k, ts: Date.parse(r.created_at) || Date.now(), note: r.note || "" };
  if (r.kind === "qr") l.side = r.side_id; else { l.tier = esc(r.tier); l.custody = r.custody || "send"; l.cmail = r.custody_email || null; l.creason = r.custody_reason || null; l.flow = r.custody_flow || null; l.plat = r.custody_platform || null; l.retmail = r.return_email || null; } // 5-dic: flows.js · 10-dic: tier escaped like the seller name (it goes into innerHTML in cards, sheet, tickets)
  if (r.currency && +r.price_fiat > 0) { l.cur = r.currency; l.fiat = +r.price_fiat; } // v12: priced in a local currency
  if (r.status === "sold") l.sold = true;
  if (r.status === "removed") { l.sold = true; l.gone = true; } // 4-dic: cancelled while Dentro held the ticket -> "Returned to you" (custody.js)
  if (r.custody_out) l.cout = r.custody_out; if (r.ticket) l.tk = r.ticket;
  if (r.status === "review") l.review = true; // QR waiting for Dentro: only the seller sees it
  if (r.custody_state) l.cst = r.custody_state; // 15-dic #665: pending_custody · review · ready · live · sold · removed (mine only)
  if (r.draft) l.draft = true; // 10-dic ticket first (sellfirst.js): no price yet, never on the market
  if (r.qr_verdict) l.qrv = r.qr_verdict;
  if (r.collateral) l.coll = r.collateral; // 5-dic: seller collateral (collateral.js)
  if (r.luma !== undefined) l.luma = r.luma; // 5-dic: {evt,name,url,transfer} or false = not on Luma (luma.js marks it)
  if (r.status === "reserved" && k === ME) l.reserved = true;
  return l;
}
const okL = r => ev(r.event_id) && (r.kind !== "qr" || side(r.event_id, r.side_id));
function mapO(o, k, prev) {
  const st = ST[o.state] || o.state;
  return { id: o.id, real: 1, listing: o.listing && o.listing.id, buyer: o.role === "buyer" ? ME : k, seller: o.role === "seller" ? ME : k, price: o.price, feeB: o.fee_buyer, feeN: +o.fee_network || 0, feeS: o.fee_seller,
    state: st, chat: prev.chat || [], at: Date.parse(o.paid_at || o.created_at) || Date.now(), tx: o.tx_sig || "",
    dispAt: o.dispute_at ? Date.parse(o.dispute_at) : 0, reason: esc(o.dispute_reason || ""), det: esc(o.dispute_detail || ""),
    res: o.resolution ? { to: o.resolution.to, pct: o.resolution.pct, at: Date.parse(o.resolution.at) || Date.now() } : null,
    rel: Date.parse(o.release_at || "") || 0, revDue: Date.parse(o.review_due || "") || 0, evDue: Date.parse(o.evidence_due || "") || 0, // v13 My tickets
    race: o.race || null, rated: o.rated || null, sigs: (o.sigs || []).filter(x => /^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(x.sig)), escrow: o.escrow_order, confirming: !!o.confirming, unread: 0, coll: o.collateral || null };
}
const userOf = s => ({ n: esc(s.name || "Dentro user"), u: s.u || 0, d: s.d || 0, sales: s.sales || 0, since: mon(s.since) });
R.sync = () => {
  if (!S.real || !S.user) return Promise.resolve();
  if (SYNC) return SYNC;
  SYNC = (async () => {
    try {
      const [pub, mine, ords, me] = await Promise.all([call("/api/listings", { auth: false }), call("/api/listings?mine=1", { auth: "need" }), call("/api/orders", { auth: "need" }), call("/api/social?profile=" + S.user.pid, { auth: false }).catch(() => null)]);
      const users = {}, L = [];
      for (const r of pub.listings || []) { if (!okL(r) || !r.seller) continue; const k = r.seller.id === S.user.pid ? ME : "u:" + r.seller.id; if (k !== ME) users[k] = userOf(r.seller); L.push(mapL(r, k)); }
      for (const r of mine.listings || []) { if (!okL(r)) continue; const ex = L.find(x => x.id === r.id); if (ex) { if (r.custody_email) ex.cmail = r.custody_email; ex.creason = r.custody_reason || null; if (r.return_email) ex.retmail = r.return_email; continue; } L.push(mapL(r, ME)); } // the public row has no custody_email
      // 4-dic automatic custody: tell the seller when the ticket arrived (listed) or needs a look, without them asking
      for (const l of L) { if (l.seller !== ME || l.kind !== "transfer") continue; const was = CSEEN[l.id]; CSEEN[l.id] = l.custody; if (was && was !== l.custody) { if (l.custody === "held") toast(l.draft ? "<i class=i-ok></i> Dentro has your " + title(l) + " · set the price in Sell" : "<i class=i-ok></i> Ticket received · " + title(l) + " is live on the market"); else if (l.custody === "review") toast("Ticket email received · Dentro needs to review it"); } }
      const O = [];
      for (const o of ords.orders || []) {
        if (!o.listing || !ev(o.listing.event_id)) continue;
        const k = o.other ? "u:" + o.other.id : "u:unknown";
        if (o.other) users[k] = userOf(o.other);
        if (!L.some(x => x.id === o.listing.id)) { const l = mapL(Object.assign({ price_usdc: o.price, created_at: o.created_at, status: "sold" }, o.listing), o.role === "seller" ? ME : k); l.sold = true; L.push(l); }
        else if (o.state !== "pending") { const l = L.find(x => x.id === o.listing.id); l.sold = true; }
        O.push(mapO(o, k, S.orders.find(x => x.id === o.id) || {}));
      }
      if (me && me.profile) users[ME] = { n: S.user.name, u: me.profile.u, d: me.profile.d, sales: me.profile.sales, since: mon(me.profile.since) };
      S.users = users; S.listings = L; S.orders = O; S.synced = Date.now();
      for (const l of L) if (QRC["l:" + l.id]) l.qr = QRC["l:" + l.id];
      SERR = ""; save(); dispatchEvent(new Event("sides:listings")); // app.js: a shared link (?l=) to a gone listing is told at once
      const wo = window.SIDES_WANTO; window.SIDES_WANTO = null; if (wo && location.hash === "#orders") setTimeout(() => { if (location.hash === "#orders") location.hash = "#orders/" + wo; }, 0); // app.js kept the #orders/<id> link
    } catch (e) {
      if (e.status === 401 || e.message === "no_session") return R.leave("Session ended · sign in again");
      if (e.status === 403 && e.message === "account_blocked") { S.user.blocked = true; banner(); if (!S.synced) SERR = ERR.account_blocked; }
      else if (!S.synced) { SERR = emsg(e); toast("Couldn't load your data · " + SERR); }
    } finally { SYNC = null; }
    rerender();
  })();
  return SYNC;
};
function rerender() {
  renderTop(); banner();
  if ($("m").classList.contains("on")) { const lst = $("mBody").dataset.lst; if (lst && !S.listings.some(x => x.id === lst)) closeM(); }
  const h = (location.hash || "#market").slice(1).split("/")[0], sub = location.hash.split("/")[1];
  const y = scrollY;
  if (h === "market") renderMarket();
  else if (h === "orders") { if (sub) { if (S.orders.some(o => o.id === sub)) openOrder(sub); } else renderOrders(); }
  else if (h === "map" && MAP) renderMap();
  else if (h === "u") renderProfile(hsub() || ME);
  scrollTo(0, y);
}

// ---------- market, listing sheet ----------
const _cardHtml = cardHtml;
window.cardHtml = function (l, showEv) { let h = _cardHtml(l, showEv); if (S.real) h = h.replace(/<button class="btn sec" data-offer="[^"]*">Offer<\/button>/, ""); return h; };
const _renderMarket = renderMarket;
window.renderMarket = function () {
  _renderMarket();
  if (!S.real) return;
  if (S.f.view === "act") return; // 9-dic (7c814ae0): the Activity tab now shows the real sales, accepted offers and listings (market.js)
  // still loading → skeleton; otherwise keep app.js's empty state (nothing listed yet, no trusted sellers, nothing saved, offline…) instead of a generic "No matches"
  // still loading: keep the filter bar app.js hides for an event with nothing listed, so it doesn't pop in once the listings land
  if (!document.querySelector("#listings .lst") && waiting()) { $("listings").innerHTML = holdH(3); ["kindTabs", "fBar", "fActive"].forEach(id => { const x = $(id); if (x) x.classList.remove("offn"); }); }
};
const _openListing = openListing;
window.openListing = function (id) {
  const l = S.listings.find(x => x.id === id);
  if (!S.real || !l || !l.real) return _openListing(id);
  _openListing(id);
  const b = $("mBody");
  b.querySelectorAll("[data-offer]").forEach(x => x.remove());
  const lab = [...b.querySelectorAll("label")].find(x => /Price history/.test(x.textContent)); if (lab) { const sv = lab.nextElementSibling; if (sv && sv.tagName === "svg") sv.remove(); lab.remove(); }
  [...b.querySelectorAll(".row")].forEach(r => { if (/Typical price/.test(r.textContent)) r.remove(); });
  const lk = b.querySelector(".lock");
  if (lk && l.kind === "qr") lk.insertAdjacentHTML("beforebegin", qrBadgeH(l));
  if (lk) lk.insertAdjacentHTML("afterend", (l.note ? '<div class="note"><b class="small mut">Seller note</b><br>' + esc(l.note) + "</div>" : "") + BETA);
  if (l.seller !== ME) b.insertAdjacentHTML("beforeend", '<div style="margin-top:10px;text-align:center"><button class="mact" data-rrep="listing:' + esc(l.id) + '"><i class=i-flag></i> Report this listing</button></div>');
  else b.insertAdjacentHTML("beforeend", '<button class="btn bad" style="width:100%;margin-top:12px" data-rrml="' + esc(l.id) + '">Remove my listing</button>');
};

// QR reviewer badge (what Dentro checked; it can't know whether the host still accepts the QR at the door)
function qrBadgeH(l) {
  const sn = esc((side(l.ev, l.side) || {}).name || "this side event");
  if (l.review) return '<div class="lock" style="margin:12px 0"><i class=i-info></i> <span><b>In review · only you can see this listing.</b> Dentro couldn\'t match this QR to ' + sn + ' automatically, so a person checks it first (usually within 24 h). Then it goes live.</span></div>';
  if (l.qrv === "match" || l.qrv === "approved") return '<div class="lock rel" style="margin:12px 0"><i class=i-ok></i> <span><b>Luma QR · matches ' + sn + "</b><br><span class=\"small\">" + (l.qrv === "approved" ? "Checked by the Dentro team. " : "Checked automatically when it was listed: it's a Luma check-in QR for this event and it isn't sold anywhere else on Dentro. ") + "You get a clean copy of the QR. Only the host can tell if it still works at the door, so your money stays locked until 24 h after the event.</span></span></div>";
  return "";
}

// ---------- buy + pay with the escrow (devnet) ----------
const _openBuy = openBuy;
window.openBuy = function (id, step) {
  const l = S.listings.find(x => x.id === id);
  if (!S.real || !l || !l.real) return _openBuy(id, step);
  if (S.user.blocked) return toast(ERR.account_blocked);
  const bc = buyCost(l.price), tot = bc.tot;
  let h = '<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">' + title(l) + '</h2><div class="small mut">' + ev(l.ev).name + "</div>" + BETA + (NET.test ? TMONEY : "");
  // #35 · one-tap confirmation: price breakdown in plain words, no "escrow/devnet/USDC" on the main screen (moved to
  // a collapsed <details>). "Continue" below is just this breakdown, not a Privy sign; the one real confirmation before
  // signing is payBox's single "Pay $X · you'll get the ticket instantly" button.
  h += '<div style="margin-top:6px"><div class="row"><span>Price</span><span class="m">' + usd(l.price) + '</span></div><div class="row"><span>Dentro fee · 2.5%</span><span class="m">' + usdxH(bc.fee) + "</span></div>" + (bc.net > 0 ? '<div class="row"><span>Network charge</span><span class="m">' + usdxH(bc.net) + "</span></div>" : "") + '<div class="row t"><span>Total</span><span class="m">' + usdxH(tot) + "</span></div></div>";
  if (!step) {
    h += '<div class="lock" style="margin:12px 0"><i class=i-lock></i> <span>' + (l.kind === "transfer" ? "You get the ticket the moment you pay." : "You get the QR the moment you pay.") + " <b>Dentro holds your money, not the seller: if the ticket doesn't work, you get it back.</b> The seller is paid automatically a day after the event, unless you report a problem before.</span></div>";
    h += SOON ? '<button class="btn" style="width:100%" disabled aria-disabled="true" id="soonBtn">Coming soon</button><div class="small mut" style="margin-top:8px">Payments are not open yet. Nothing can be bought here for now.</div>'
      : '<button class="btn" style="width:100%" data-rbuy="' + esc(id) + '">Continue</button>';
    h += '<details class="small mut" style="margin-top:10px"><summary>Details</summary>' + feeLine(l) + ' Your payment is held in an on-chain escrow until the event is over. ' + (NET.test ? "Right now this runs on a test network (Solana devnet, test USDC) while the escrow is being audited — no real money moves yet." : "It runs on Solana with real USDC.") + "</details>";
  } else h += '<div class="paybox" id="payBox" aria-live="polite"><div class="small mut"><i class="i-spin"></i> Getting ready…</div></div>';
  showM(h); $("mBody").dataset.l = id;
  if (step && SOON) { const b = $("payBox"); if (b) b.innerHTML = '<button class="btn" style="width:100%" disabled aria-disabled="true">Coming soon</button>'; return; }
  if (step) payBox(l, tot);
};
// 3-dic · the total already includes the fixed network charge; Details says so in plain words.
function feeLine(l) { const c = buyCost(l.price); return "The total " + usdx(c.tot) + " includes the Dentro fee of 2.5% (" + usdx(c.fee) + ")" + (c.net > 0 ? " and " + usdx(c.net) + " for the network" : "") + "."; }
async function payBox(l, tot) {
  const box = () => $("payBox");
  const details = '<details class="small mut" style="margin-top:8px"><summary>Details</summary>' + feeLine(l) + ' You approve it once with your Dentro wallet, in a single step. ' + (NET.test ? "Test network for now (Solana devnet, test USDC) — no real money moves yet." : "Real USDC on Solana.") + "</details>";
  if (SOON) { if (box()) box().innerHTML = '<button class="btn" style="width:100%" disabled aria-disabled="true">Coming soon</button>'; return; }
  try {
    const w = await call("/api/wallet", { auth: "need" });
    S.user.bal = w.usdc; save(); renderTop();
    if (!box()) return;
    let h = "";
    PAYT[l.id] = tot;
    if (w.usdc + 1e-9 >= tot) h = '<button class="btn" style="width:100%" data-rpay="' + esc(l.id) + '">' + (IOS ? "<i class=i-face></i>" : "<i class=i-finger></i>") + "Pay " + usdxH(tot) + " · you'll get the ticket instantly</button>" + details;
    else if (!NET.faucet) h = '<button class="btn" style="width:100%" disabled aria-disabled="true">Add ' + usdx(Math.max(0, tot - w.usdc)) + ' USDC to pay</button><div class="small mut" style="margin-top:6px;overflow-wrap:anywhere">Send USDC on Solana to your Dentro wallet <span class="m">' + esc(w.address || "") + "</span>, or pay with another token below.</div>" + details;
    else h = '<button class="btn" style="width:100%" data-faucet="buy:' + esc(l.id) + '">Get 100 test USDC to pay ' + usdxH(tot) + '</button><div class="small mut" style="margin-top:6px">Your wallet has ' + usd(w.usdc) + " · free test money, nothing real</div>" + details;
    box().innerHTML = h;
  } catch (e) { if (box()) box().innerHTML = '<div class="small" style="color:var(--neg)">' + esc(emsg(e)) + '</div><button class="btn sec" data-rbuy="' + esc(l.id) + '">Try again</button>'; }
}
// want: what the person has been told they are approving ({ op, price, collateral }); the wallet guard refuses anything else (privy-login/src/txguard.js)
async function signTx(b64, addr, want) { const P = await loadPrivy(); if (!P.signTx) throw new Error("wallet_not_connected"); return P.signTx(b64, addr, NET.chain, want); }
function status(t) { const b = $("payBox"); if (b) b.innerHTML = '<div class="lock"><i class="i-spin"></i> <span>' + t + "</span></div>"; }
async function submit(oid, signed) {
  let r;
  // no clear answer (connection, server error, already sent): the payment may be on its way -> ask the order, never say "nothing was charged"
  try { r = await call("/api/orders?action=submit", { method: "POST", body: { id: oid, tx: signed }, auth: "need" }); }
  catch (e) { if (e.status && e.status < 500 && e.message !== "already_submitted") throw e; r = { state: "confirming" }; }
  if (r.state !== "confirming") return r.state;
  for (let i = 0; i < 24; i++) { await sleep(2500); let g; try { g = await call("/api/orders?id=" + oid, { auth: "need" }); } catch (_) { continue; } if (!g.order.confirming) return g.order.state === "pending" ? "failed" : g.order.state; }
  return "confirming";
}
const PAYT = {}; // listing id -> the total written on its Pay button
async function pay(id) {
  if (BUSY) return; BUSY = true;
  let oid = null;
  try {
    // what this screen shows is what gets paid: the server refuses if the seller changed the price or took the collateral back meanwhile
    const l0 = S.listings.find(x => x.id === id), seen = l0 ? { total: PAYT[id] || buyCost(l0.price).tot, collateral: l0.coll && +l0.coll.usdc > 0 ? +l0.coll.usdc : 0 } : {};
    status("Reserving the listing…");
    const j = await call("/api/orders", { method: "POST", body: Object.assign({ listing_id: id }, seen, window.DentroFlows ? DentroFlows.orderExtra(id) : {}), auth: "need" }); // 5-dic flow A: buyer's email
    oid = j.order.id;
    status("Approve the payment in your Dentro wallet…");
    let signed;
    try { signed = await signTx(j.tx, j.sign_with, { op: "pay", price: j.order.price, total: j.order.total, shown: seen.total, collateral: seen.collateral }); }
    catch (e) { await call("/api/orders?action=cancel", { method: "POST", body: { id: oid }, auth: "need" }).catch(() => {}); throw e; }
    status(NET.test ? "Locking the test USDC in the escrow (Solana devnet)…" : "Locking the USDC in the escrow…");
    const st = await submit(oid, signed);
    if (st === "failed" || st === "expired") throw new Error("tx_failed");
    closeM(); toast(st === "confirming" ? (NET.test ? "Payment sent · confirming on devnet" : "Payment sent · confirming") + ". Don't pay again: it will show up in your tickets" : st === "refund_due" ? "Someone else paid first · your money is safe · tap «Get my money back»" : st === "paid" ? "<i class=i-ok></i> Paid · it's in your tickets" : "Your order is updated");
    S.role = "buyer"; document.querySelectorAll("[data-r]").forEach(x => x.classList.toggle("on", x.dataset.r === "buyer"));
    await R.sync(); R.balSoon(); location.hash = "#orders/" + oid;
  } catch (e) {
    if ((e.message === "already_paid" || e.message === "payment_confirming") && e.j && e.j.order_id) { closeM(); toast(emsg(e)); await R.sync(); location.hash = "#orders/" + e.j.order_id; return; }
    toast(emsg(e));
    if (e.message === "price_changed" || e.message === "collateral_changed") { await R.sync(); if (S.listings.find(x => x.id === id) && $("payBox")) openBuy(id); return; } // the sheet again, with the new price
    const l = S.listings.find(x => x.id === id);
    if (l && $("payBox")) payBox(l, buyCost(l.price).tot);
    if (e.status === 404 || e.message === "listing_unavailable") R.sync();
  } finally { BUSY = false; }
}
async function faucet(ctx) {
  if (!NET.faucet) return toast(ERR.faucet_unavailable);
  if (BUSY) return; BUSY = true;
  // 11-dic (Vacas): the button stayed live for the whole mint, with no sign anything was happening, and a 2nd tap did nothing → it locks with «Getting test USDC…»
  const fbs = [...document.querySelectorAll("[data-faucet]")].map(b => [b, b.innerHTML]); fbs.forEach(([b]) => { b.disabled = true; b.innerHTML = '<i class="i-spin"></i> Getting test USDC…'; });
  try {
    if ($("payBox")) status("Minting 100 test USDC to your wallet…");
    const j = await call("/api/wallet", { method: "POST", body: { action: "faucet" }, auth: "need" });
    S.user.bal = j.usdc; save(); renderTop(); toast("<i class=i-ok></i> +100 test USDC");
  } catch (e) { toast(emsg(e)); }
  finally { BUSY = false; fbs.forEach(([b, h]) => { b.disabled = false; b.innerHTML = h; }); }
  if (ctx.startsWith("buy:")) openBuy(ctx.slice(4), 1); else if (ctx === "acct") openAccount();
}

// ---------- orders ----------
const ORDACT = { ask: 1, released: 1, issue: 1 };
const _openOrder = openOrder;
window.openOrder = function (oid) {
  const o = S.orders.find(x => x.id === oid);
  if (!o && S.real && S.synced && location.hash === "#orders/" + oid) toast("This order isn't in your account · showing your tickets"); // 12-dic: was a silent jump to the list
  if (!S.real || !o || !o.real) return _openOrder(oid);
  if (location.hash !== "#orders/" + oid) { closeM(); location.hash = "#orders/" + oid; return; }
  S.role = o.buyer === ME ? "buyer" : "seller";
  const l = S.listings.find(x => x.id === o.listing);
  if (!l) { location.hash = "#orders"; return; }
  if (QRC[oid]) l.qr = QRC[oid];
  if (o.state === "pending") return pendingView(o, l);
  _openOrder(oid);
  const box = $("ordList");
  box.querySelectorAll(".demo").forEach(x => x.remove());
  box.querySelectorAll(".lock").forEach(x => { x.innerHTML = x.innerHTML.replace("locked by Dentro", NET.usdc + " in the on-chain escrow"); });
  if (NET.test) box.querySelectorAll(".row .m").forEach(x => { if (/ USDC$/.test(x.textContent) && !/test USDC/.test(x.textContent)) x.textContent = x.textContent.replace(/ USDC$/, " test USDC"); });
  const sub = box.querySelector("h1 + .small.mut"); if (sub) sub.innerHTML = sub.innerHTML.replace(" · order " + o.id, " · order " + o.id.slice(0, 8));
  box.querySelectorAll(".row").forEach(r => { if (/^Order ID/.test(r.textContent)) { const v = r.querySelector(".m"); if (v) v.textContent = o.id.slice(0, 8) + "…"; } });
  const first = box.querySelector("h1"); if (first) first.insertAdjacentHTML("afterend", BETA);
  if (o.state === "unlocked" && o.buyer !== ME) { const n = [...box.querySelectorAll(".small.mut")].find(x => /when the buyer/.test(x.textContent)); if (n) n.textContent = "Sold. The money is safe in the escrow. You get " + usdx(o.price - o.feeS) + " automatically " + (o.rel ? "on " + (window.RealUI && RealUI.fdtz ? RealUI.fdtz(o.rel, l) : new Date(o.rel).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" })) + " (24 h after " + (l && l.kind === "qr" ? "the side event's day ends" : "the event") + ")" : "24 h after the event") + ", unless the buyer reports a problem."; } // 10-dic: same event-local time as My tickets (RealUI.fdtz from tickets.js, M14) — it said GMT+7 here and "(Prague time)" there for the same payout
  if (o.chat && !o.chat.length && !["issue", "dispute"].includes(o.state)) { const acts = box.querySelector('[data-act],[data-gochat]'); const wrap = acts ? acts.parentElement : null; if (wrap) wrap.insertAdjacentHTML("beforeend", '<button class="btn sec" data-chat="' + esc(o.id) + '"><i class=i-chat></i> Chat with the ' + (o.buyer === ME ? "seller" : "buyer") + "</button>"); }
  const tx = box.querySelector("#txSt");
  if (tx) { tx.className = ""; tx.innerHTML = o.sigs.length ? o.sigs.map(s => '<a href="' + exTx(s.sig) + '" target="_blank" rel="noopener">' + ({ create: "Paid", confirm: "Released", dispute: "Dispute", resolve: "Decision" }[s.k] || s.k) + " <i class=i-ext></i></a>").join(" · ") : (o.confirming ? "Confirming…" : "—"); const lab = tx.previousElementSibling; if (lab) lab.textContent = NET.name; }
  if (o.escrow) box.insertAdjacentHTML("beforeend", '<div class="row"><span>Escrow</span><span><a class="m" href="' + exAddr(o.escrow) + '" target="_blank" rel="noopener">' + short(o.escrow) + " <i class=i-ext></i></a></span></div>");
  const other = o.buyer === ME ? o.seller : o.buyer;
  box.insertAdjacentHTML("beforeend", '<div style="margin-top:12px;text-align:center"><button class="mact" data-rrep="order:' + esc(o.id) + '"><i class=i-flag></i> Report a problem with this order</button>' + (other && other.startsWith("u:") ? ' · <button class="mact" data-rrep="user:' + esc(other.slice(2)) + '">Report user</button>' : "") + "</div>");
  if (o.buyer === ME && !QRC[oid] && ["unlocked", "issue", "dispute", "released"].includes(o.state)) loadQr(oid);
  if (R.afterOrder) R.afterOrder(o, box); // v13 (tickets.js): seller evidence, money line
};
const CXL = {}; // 11-dic (Vacas): order id → cancel in flight; pendingView redraws Pay now + Cancel locked so the 20 s refresh can't bring them back mid-cancel
function pendingView(o, l) {
  $("ordTitle").style.display = "none"; $("roleSeg").style.display = "none";
  $("ordList").innerHTML = '<div><a href="#orders" class="back"><i class=i-left></i>Purchases</a><h1 style="margin:14px 0 2px">' + title(l) + '</h1><div class="small mut">' + ev(l.ev).name + " · " + usd(o.price) + " + fees</div>" + BETA // 11-dic: the list says "To pay $5.18"; a bare "$5" here read as if they didn't match
    + '<div class="lock"><i class=i-clock></i> <span>' + (o.confirming ? "Your payment is confirming on " + NET.name + "…" : "Payment not finished. The listing is held for you for a couple of minutes.") + "</span></div>"
    + (o.confirming ? "" : '<div class="acts" style="margin-top:12px"><button class="btn" data-rbuy="' + esc(l.id) + '"' + (CXL[o.id] ? ' disabled aria-busy="true"' : "") + '>Pay now</button><button class="btn sec" data-rcancel="' + esc(o.id) + '"' + (CXL[o.id] ? ' disabled aria-busy="true">Cancelling…' : ">Cancel") + "</button></div>") + "</div>";
  if (o.confirming) setTimeout(() => { if (location.hash === "#orders/" + o.id) R.sync(); }, 3000);
}
async function loadQr(oid) {
  try {
    const j = await call("/api/orders?id=" + oid + "&qr=1", { auth: "need" });
    if (j.order && typeof j.order.qr === "string" && IMGRE.test(j.order.qr)) {
      QRC[oid] = j.order.qr;
      const o = S.orders.find(x => x.id === oid), l = o && S.listings.find(x => x.id === o.listing);
      if (l) { l.qr = j.order.qr; QRC["l:" + l.id] = j.order.qr; }
      if (location.hash === "#orders/" + oid) openOrder(oid);
    }
  } catch (e) { toast("Couldn't load the QR · " + emsg(e)); }
}
const _openQR = openQR;
window.openQR = function (oid) { const o = S.orders.find(x => x.id === oid); if (S.real && o && o.real) { const l = S.listings.find(x => x.id === o.listing); if (l && QRC[oid]) l.qr = QRC[oid]; if (!QRC[oid] && o.buyer === ME) { loadQr(oid).then(() => QRC[oid] && _openQR(oid)); return toast("Loading your QR…"); } _openQR(oid); const p = document.querySelector("[data-pass]"); if (p) p.remove(); return; } _openQR(oid); };
const _checkTx = checkTx;
window.checkTx = function (o) { if (o && o.real) return; return _checkTx(o); };
const _renderOrders = renderOrders;
window.renderOrders = function () {
  _renderOrders();
  if (!S.real || location.hash.split("/")[1]) return;
  const box = $("ordList"); if (waiting() && !box.querySelector(".ord")) box.innerHTML = holdH(2);
  if (!box.querySelector(".betab")) box.insertAdjacentHTML("afterbegin", BETA);
  box.querySelectorAll("[data-lc]").forEach(c => { const l = S.listings.find(x => x.id === c.dataset.lc); const st = c.querySelector(".st"); if (l && st && l.reserved) st.textContent = "Someone is paying…"; if (l && st && l.kind === "transfer" && l.custody !== "held") st.textContent = l.custody === "claim" ? "Dentro is accepting it" : l.custody === "check" ? "Dentro is checking" : l.custody === "review" ? "Needs review" : l.cmail ? (NET.custodyAuto ? "Waiting for the ticket" : "Send ticket") : "Custody not open yet"; });
};
R.signTx = (b64, addr, want) => signTx(b64, addr, want); R.submit = (oid, signed) => submit(oid, signed); R.busy = v => { if (v === undefined) return BUSY; BUSY = v; };
// Admin: money that ended with Dentro because its owner's USDC account can't receive it. It is owed until somebody returns it by hand.
function heldH(hs) {
  if (!hs.length) return "";
  return '<div class="lock" style="margin:0 0 12px;border-color:var(--warn)"><i class=i-info></i> <span><b>Dentro owes money · ' + hs.length + "</b><br><span class=\"small\">Their USDC account can't receive it. Agree a new wallet with them, send it from the treasury and note the transaction here.</span></span></div>"
    + hs.map(h => '<div class="card aq" style="cursor:default"><i class="sem r"></i><div class="inf"><b>' + (h.held || []).map(x => (x.usdc ? usdx(+x.usdc) : "Amount to check") + (x.owner ? " · " + esc(short(x.owner)) : "")).join(", ") + '</b><div class="small mut">' + (h.kind === "order" ? "Order " : "Collateral of listing ") + esc(h.id.slice(0, 8)) + (h.sig ? ' · <a href="' + exTx(h.sig) + '" target="_blank" rel="noopener">transaction <i class=i-ext></i></a>' : "") + '</div></div><div class="rt"><button class="btn sec" data-heldpaid="' + esc(h.kind + ":" + h.id) + '">Returned</button></div></div>').join("");
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-heldpaid]"); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  const sig = (prompt("Signature of the transaction that returned the money") || "").trim(); if (!sig) return;
  const i = t.dataset.heldpaid.indexOf(":"); t.disabled = true;
  try { await call("/api/admin", { method: "POST", body: { action: "held_paid", kind: t.dataset.heldpaid.slice(0, i), id: t.dataset.heldpaid.slice(i + 1), sig }, auth: "need" }); t.closest(".card").remove(); toast("Noted"); }
  catch (er) { t.disabled = false; toast(er.message === "bad_request" ? "That doesn't look like a transaction signature" : emsg(er)); }
}, true);
// 12-dic (Vacas): if you left the order while the release ran (another tab, Back), the end pulled you back to it → only redraw if you're still on it
async function confirmFlow(o) {
  if (BUSY) return; BUSY = true;
  try {
    toast("Preparing the release…");
    const j = await call("/api/orders?action=prepare", { method: "POST", body: { id: o.id, op: "confirm" }, auth: "need" });
    toast("Approve in your Dentro wallet…");
    const st = await submit(o.id, await signTx(j.tx, j.sign_with, { op: "confirm" }));
    toast(st === "released" ? "<i class=i-ok></i> Done · seller paid from the escrow" : (NET.test ? "Sent · confirming on devnet" : "Sent · confirming"));
    await R.sync(); if (location.hash.startsWith("#chats/")) renderChats(location.hash.split("/")[1]); else if (location.hash === "#orders/" + o.id) openOrder(o.id);
  } catch (e) { toast(emsg(e)); } finally { BUSY = false; }
}
// 9-dic (QA humana M2): the buyer can take back a complaint ("I got in · pay the seller") from the order page and the order chat.
// Money rule (C-30): always a second step that says who gets what and that it can't be undone. On-chain it is resolve_dispute at
// 100 % to the seller signed by the buyer, which the escrow already allows (no contract change): api/orders.js prepare op=confirm.
function askRelease(o) {
  const net = Math.max(0, (+o.price || 0) - (+o.feeS || 0));
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Pay the seller?</h2>' +
    '<div class="small mut" style="white-space:normal">You withdraw your complaint because you got in (or it was a mistake). The seller gets <b>' + usdx(net) + '</b> from the escrow now and Dentro closes the case. <b>This can\'t be undone.</b></div>' +
    '<div id="relErr" class="small" role="alert" style="color:#f87171;margin-top:10px;white-space:normal"></div>' +
    '<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px"><button class="btn" data-relyes="' + esc(o.id) + '"><i class=i-ok></i> Yes, I got in · pay the seller</button><button class="btn sec" data-close>Back</button></div>');
}
// 11-dic (Vacas): while «Paying the seller…» runs, Back, ✕, a tap outside and Escape closed the sheet as if it cancelled, but the payment
// went on, and if it failed the error was only a toast. Now the sheet stays: Back/✕ are aria-disabled and close taps are ignored until it ends.
let RELB = false;
function relLock(on) {
  RELB = on; const m = $("m"); if (m) m.setAttribute("aria-busy", on ? "true" : "false");
  document.querySelectorAll("#m [data-close]").forEach(b => { if (on) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled"); });
}
async function doRelease(oid, btn) {
  const o = S.orders.find(x => x.id === oid); if (!o || BUSY) return;
  BUSY = true; const label = btn.innerHTML; btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.innerHTML = '<i class="i-spin"></i> Paying the seller…'; relLock(true);
  try {
    const j = await call("/api/orders?action=prepare", { method: "POST", body: { id: o.id, op: "confirm" }, auth: "need" });
    btn.innerHTML = '<i class="i-spin"></i> Approve in your Dentro wallet…';
    const st = await submit(o.id, await signTx(j.tx, j.sign_with, { op: "confirm" }));
    if (st === "failed") throw new Error("tx_failed");
    relLock(false); closeM(); toast(st === "released" ? "<i class=i-ok></i> Complaint withdrawn · the seller was paid" : (NET.test ? "Sent · confirming on devnet" : "Sent · confirming"));
    await R.sync(); if (location.hash.startsWith("#chats/")) renderChats(location.hash.split("/")[1]); else if (location.hash === "#orders/" + o.id) openOrder(o.id);
  } catch (e) { relLock(false); btn.disabled = false; btn.removeAttribute("aria-busy"); btn.innerHTML = label; const x = $("relErr"); if (x) x.textContent = emsg(e); else toast(emsg(e)); if (e.status === 409) R.sync(); }
  finally { BUSY = false; if (RELB) relLock(false); }
}
document.addEventListener("click", e => { if (RELB && (e.target.id === "m" || e.target.closest("#m [data-close]"))) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
document.addEventListener("keydown", e => { if (RELB && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
// Android Back while locked: app.js's popstate handler asks this first; put the sheet's history entry back instead of closing
window.mPop = () => { if (!RELB || !$("m").classList.contains("on")) return false; try { history.pushState({ sheet: 1, k: history.state && history.state.k }, "", location.href); } catch (_) {} return true; };
R.relLock = relLock; // tickets.js: Report a problem / Add evidence use the same lock
document.addEventListener("click", e => {
  const t = e.target.closest("[data-relask],[data-relyes]"); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  if (t.dataset.relask) { const o = S.orders.find(x => x.id === t.dataset.relask); if (o && o.buyer === ME) askRelease(o); return; }
  doRelease(t.dataset.relyes, t);
}, true);
// "QR didn't work" freezes the escrow on-chain (open_dispute, signed by the buyer) before the chat opens.
async function issueFlow(o) {
  if (BUSY) return; BUSY = true;
  try {
    toast("Preparing the freeze…");
    const j = await call("/api/orders?action=issue", { method: "POST", body: { id: o.id }, auth: "need" });
    if (j.tx) { toast("Approve in your Dentro wallet (freezes the payment on-chain)…"); const st = await submit(o.id, await signTx(j.tx, j.sign_with, { op: "complaint" })); if (st === "failed") throw new Error("tx_failed"); }
    await R.sync(); closeM(); location.hash = "#chats/" + o.id; toast("<i class=i-pause></i> Payment frozen on-chain · chat with the seller opened");
  } catch (e) { toast(emsg(e)); } finally { BUSY = false; }
}
async function disputeFlow(o, reason, detail) {
  if (BUSY) return; BUSY = true;
  // 11-dic (Vacas): «Send request» stayed live during prepare + sign + submit and a 2nd tap did nothing → it locks with «Sending…» and comes back if it fails
  const sb = document.querySelector("[data-rsgo]"); if (sb) { sb.textContent = "Sending…"; } dspLock(sb, true);
  try {
    toast("Preparing the dispute…");
    const j = await call("/api/orders?action=prepare", { method: "POST", body: { id: o.id, op: "dispute", reason, detail }, auth: "need" });
    let st = j.state; // already frozen on-chain by "QR didn't work": nothing to sign
    if (j.tx) { toast("Approve in your Dentro wallet (freezes the escrow)…"); st = await submit(o.id, await signTx(j.tx, j.sign_with, { op: "complaint" })); }
    dspLock(sb, false); closeM(); toast(st === "dispute" ? "Dentro joined the chat · money frozen" : (NET.test ? "Sent · confirming on devnet" : "Sent · confirming"));
    await R.sync(); renderChats(o.id);
  } catch (e) { dspLock(sb, false); if (sb && sb.isConnected) { sb.textContent = "Send request"; dspErr(sb, emsg(e)); } else toast(emsg(e)); } finally { BUSY = false; if (DSPB) dspLock(sb, false); }
}
// 12-dic (Vacas): if it fails, the reason stays under «Send request» (it was only a toast, easy to miss with the sheet open)
function dspErr(sb, msg) {
  let x = $("rsErr"); if (!x) { x = document.createElement("div"); x.id = "rsErr"; x.className = "small"; x.setAttribute("role", "alert"); x.style.cssText = "color:#f87171;margin-top:10px;white-space:normal"; sb.after(x); }
  x.textContent = msg;
}
// 11-dic (Vacas): with «Sending…» running, tapping another reason re-enabled the button and moved the checked reason (the request already went with the first one), and Details stayed editable → reasons, Details and the button lock with aria-busy until it settles
let DSPB = 0;
function dspLock(sb, on) {
  // 12-dic (Vacas): ✕, a tap outside, Escape and Android Back closed the sheet during «Sending…» as if it cancelled, but the dispute went on → same lock as «Pay the seller?»
  DSPB = on ? 1 : 0; relLock(on); if (on) { const x = $("rsErr"); if (x) x.textContent = ""; } if (sb && sb.isConnected) { sb.disabled = on; if (on) sb.setAttribute("aria-busy", "true"); else sb.removeAttribute("aria-busy"); }
  const g = document.querySelector("#m .opts[role=radiogroup]"); if (g) { if (on) g.setAttribute("aria-disabled", "true"); else g.removeAttribute("aria-disabled"); }
  const t = $("rsTxt"); if (t) { t.readOnly = on; if (on) t.setAttribute("aria-busy", "true"); else t.removeAttribute("aria-busy"); }
}
document.addEventListener("click", e => { if (DSPB && e.target.closest && e.target.closest("#m [data-rs]")) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

// 11-dic (Vacas): with «Sending…» running, tapping the other thumb re-enabled «Send rating» (app.js d.th sets disabled=false) and moved the marked thumb while the request carried the first one → thumbs and button lock with aria-busy until it settles
let RATEB = 0;
function rateLock(rb, on) {
  RATEB = on ? 1 : 0; if (rb && rb.isConnected) { if (on) { rb.disabled = true; rb.setAttribute("aria-busy", "true"); } else rb.removeAttribute("aria-busy"); }
  const g = $("thumbs"); if (g) { if (on) g.setAttribute("aria-disabled", "true"); else g.removeAttribute("aria-disabled"); }
}
document.addEventListener("click", e => { if (RATEB && e.target.closest && e.target.closest("#thumbs [data-th]")) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

// ---------- chats: event rooms, side event rooms, order rooms (polling every 4 s while open) ----------
const roomOf = id => UUIDRE.test(id) ? "order:" + id : id;
// 15-dic (web al día con la app Seeker, dentro-seeker#31/#89/#95): 1:1 rooms dm:<uuid>:<uuid>, older pages («See older messages», 50 at a time),
// the server's refusal under the box (links, scams/insults, repeats, too fast), «Never share your private info» on every chat, long-press to report.
const DMN = {}; let DMS = null, DMAT = 0, DMBUSY = false, MORE = false, OLDB = false;
const DMRE = /^dm:[0-9a-f-]{36}:[0-9a-f-]{36}$/;
const PRIVW = pub => '<div class="small mut pvw" role="note" style="display:flex;gap:6px;align-items:flex-start;margin:0 0 10px;white-space:normal"><i class=i-shield></i><span>' + (pub ? "Public" : "Private") + " · Never share your private info (personal data, seed phrase)</span></div>";
const roomName = room => { const p = room.split(":"); if (p[0] === "dm") return DMN[room] ? "Chat with " + DMN[room] : "Private chat"; if (p[0] === "ev") return ev(p[1]) ? ev(p[1]).name + " · event chat" : "Event chat"; if (p[0] === "side") { const x = ev(p[1]) && side(p[1], p[2]); return x ? x.name + " · side event chat" : "Side event chat"; } return "Order chat"; };
function stopPoll() { if (POLL) clearInterval(POLL); POLL = null; ROOM = null; }
function msgH(m, isOrder, o) {
  if (m.deleted) return "";
  if (m.kind === "sys") return '<div class="msg sys">' + esc(m.body) + "</div>";
  if (m.kind === "sides") return '<div class="msg them"><b class="small" style="color:var(--acc)">Dentro</b><br>' + esc(m.body) + "</div>";
  const who = isOrder ? (m.mine ? "" : (o && o.buyer === ME ? "Seller" : "Buyer")) : (m.mine ? "" : esc(m.author ? m.author.name : "someone"));
  return '<div class="msg ' + (m.mine ? "me" : "them") + '" data-mid="' + m.id + '">' + (who ? '<span class="who">' + who + "</span>" : "") + esc(m.body)
    + '<div style="text-align:right">' + (m.mine ? '' : '<button class="mact" data-rrep="message:' + m.id + '" aria-label="Report message">Report</button>') + "</div></div>";
}
function drawThread() {
  const t = $("rthread"); if (!t || !ROOM) return;
  const o = ROOM.startsWith("order:") ? S.orders.find(x => x.id === ROOM.slice(6)) : null;
  const near = t.scrollHeight - t.scrollTop - t.clientHeight < 80;
  t.innerHTML = (MORE && MSGS.length ? '<div style="text-align:center;margin-bottom:6px"><button class="btn sec" data-rolder="1"' + (OLDB ? ' disabled aria-busy="true"' : "") + ">" + (OLDB ? "Loading…" : "See older messages") + "</button></div>" : "") + (MSGS.length ? MSGS.map(m => msgH(m, !!o, o)).join("") : '<div class="msg sys">No messages yet · say hi</div>');
  if (near || !t.dataset.init) { t.scrollTop = t.scrollHeight; t.dataset.init = "1"; }
}
async function pull(first) {
  const room = ROOM; if (!room) return;
  try {
    const j = await call("/api/chat?room=" + encodeURIComponent(room) + (first || !LASTID ? "&limit=50" : "&after=" + LASTID), { auth: room.startsWith("order:") || room.startsWith("dm:") ? "need" : undefined });
    if (room !== ROOM) return;
    const add = (j.messages || []).filter(m => !MSGS.some(x => x.id === m.id));
    if (first) { MSGS = j.messages || []; MORE = !!j.more; } else if (add.length) MSGS = MSGS.concat(add);
    else if (!THERR) return;
    THERR = false;
    LASTID = MSGS.reduce((a, m) => Math.max(a, m.id), LASTID);
    drawThread();
    if (!first && room.startsWith("order:") && add.some(m => m.kind !== "user")) R.sync();
  } catch (e) {
    // #40: show the error with Try again; the 4 s poll also clears it once the API answers (even in an empty room)
    if ((first || THERR) && room === ROOM) { THERR = true; const t = $("rthread"); if (t && room === ROOM) t.innerHTML = '<div class="msg sys">Couldn\'t load messages · ' + esc(emsg(e)) + '<br><button class="btn sec" style="margin-top:8px" data-rpull="1">Try again</button></div>'; }
  }
}
async function older() {
  const room = ROOM; if (!room || OLDB || !MSGS.length) return;
  OLDB = true; drawThread();
  const t = $("rthread"), h0 = t ? t.scrollHeight : 0, top0 = t ? t.scrollTop : 0;
  try {
    const min = MSGS.reduce((a, m) => Math.min(a, m.id), Infinity);
    const j = await call("/api/chat?room=" + encodeURIComponent(room) + "&before=" + min + "&limit=50", { auth: room.startsWith("order:") || room.startsWith("dm:") ? "need" : undefined });
    if (room !== ROOM) return;
    const add = (j.messages || []).filter(m => !MSGS.some(x => x.id === m.id));
    MSGS = add.concat(MSGS); MORE = !!j.more && add.length > 0;
  } catch (e) { toast(emsg(e)); }
  OLDB = false; drawThread();
  const t2 = $("rthread"); if (t2 && t) t2.scrollTop = top0 + (t2.scrollHeight - h0);
}
function startPoll(room) {
  stopPoll(); ROOM = room; LASTID = 0; MSGS = []; THERR = false; MORE = false; OLDB = false;
  pull(true);
  POLL = setInterval(() => { if (document.visibilityState === "visible" && location.hash === "#chats/" + (room.startsWith("order:") ? room.slice(6) : room)) pull(false); else if (!location.hash.startsWith("#chats/")) stopPoll(); }, 4000);
}
function dmListH() {
  const ds = (DMS || []).filter(r => r.peer && DMRE.test(r.room));
  if (!ds.length) return DMS === null ? "" : "";
  return '<h2 style="margin:8px 0">Private chats</h2><div class="lst" id="rDms">' + ds.map(r => { const n = r.peer.name || "Dentro user"; DMN[r.room] = n; const when = r.last && r.last.at ? new Date(r.last.at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""; return '<div class="card cl" role="button" tabindex="0" data-rroom="' + esc(r.room) + '"><span class="av" style="width:36px;height:36px;font-size:14px">' + esc(av1(n)) + '</span><div class="inf"><b>' + esc(n) + '</b><div class="small mut" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + (r.last && r.last.mine ? "You: " : "") + esc(r.last ? r.last.body : "") + "</div></div>" + (when ? '<span class="small mut">' + esc(when) + "</span>" : "") + "</div>"; }).join("") + "</div>";
}
function loadDms(force) {
  if (!S.real || !S.user || DMBUSY || (!force && DMS && Date.now() - DMAT < 15e3)) return;
  DMBUSY = true; DMAT = Date.now();
  call("/api/chat?rooms=1", { auth: "need" }).then(j => { const k0 = JSON.stringify(DMS); DMS = j.rooms || []; if (JSON.stringify(DMS) !== k0 && location.hash === "#chats") window.renderChats(); }).catch(() => {}).then(() => { DMBUSY = false; });
}
async function openDm(pid) {
  if (!S.real || !S.user) { toast("Sign in first"); return; }
  try { const j = await call("/api/chat?dm=" + encodeURIComponent(pid), { auth: "need" }); if (j.peer && j.peer.name) DMN[j.room] = j.peer.name; DMAT = 0; location.hash = "#chats/" + j.room; }
  catch (e) { toast(emsg(e)); }
}
R.openDm = openDm;
// long-press a message from someone else = Report (like the app); a short tap does nothing new
let LPT = null, LPXY = null;
document.addEventListener("pointerdown", e => { const m = e.target.closest && e.target.closest("#rthread .msg.them[data-mid]"); if (!m || !S.real || !S.user || e.target.closest("button")) return; LPXY = [e.clientX, e.clientY]; clearTimeout(LPT); LPT = setTimeout(() => { LPT = null; if (navigator.vibrate) try { navigator.vibrate(15); } catch (_) {} openReport("message:" + m.dataset.mid); }, 550); });
["pointerup", "pointercancel", "pointerleave"].forEach(n => document.addEventListener(n, () => { clearTimeout(LPT); LPT = null; }, true));
document.addEventListener("pointermove", e => { if (LPT && LPXY && Math.hypot(e.clientX - LPXY[0], e.clientY - LPXY[1]) > 10) { clearTimeout(LPT); LPT = null; } });
document.addEventListener("contextmenu", e => { if (e.target.closest && e.target.closest("#rthread .msg.them[data-mid]")) e.preventDefault(); });
const _renderChats = renderChats;
window.renderChats = function (id) {
  if (!S.real) return _renderChats(id);
  const B = $("chatsBody");
  if (!id) {
    stopPoll();
    const os = S.orders.filter(o => o.state !== "pending");
    loadDms();
    let h = "<h1>Chats</h1>" + BETA + PRIVW(false) + dmListH() + '<h2 style="margin:8px 0">Events</h2><div class="lst">' + EVENTS.map(e => '<div class="card cl" role="button" tabindex="0" data-rroom="ev:' + e.id + '"><span class="av" style="width:36px;height:36px;font-size:14px"><i class=i-chat></i></span><div class="inf"><b>' + e.name + '</b><div class="small mut">Everyone going · ask, share, meet up</div></div></div>').join("") + "</div>";
    h += '<div class="small mut" style="margin-top:6px">Side event chats: open a side event on the Map.</div><h2 style="margin:14px 0 8px">Your orders</h2>';
    h += os.length ? '<div class="lst">' + os.map(o => { const l = S.listings.find(x => x.id === o.listing); const other = o.buyer === ME ? rep(o.seller).n : rep(o.buyer).n; return '<div class="card cl" data-chat="' + esc(o.id) + '"><span class="av" style="width:36px;height:36px;font-size:14px">' + esc(av1(other)) + '</span><div class="inf"><b>' + other + " · " + (l ? title(l) : "Order") + '</b><div class="small mut">' + (o.buyer === ME ? "You bought" : "You sold") + " · " + usd(o.price) + '</div></div><span class="st">' + LABEL[o.state] + "</span></div>"; }).join("") + "</div>"
      : waiting() ? holdH(2) : emptyH("chat", "No order chats yet", "When you buy or sell, a private chat with the other side lives here.");
    B.innerHTML = h; return;
  }
  const room = roomOf(id);
  const isOrder = room.startsWith("order:");
  const o = isOrder ? S.orders.find(x => x.id === room.slice(6)) : null;
  if (isOrder && !o) { location.hash = "#chats"; return; }
  if (!isOrder && !DMRE.test(room) && !/^(ev:[A-Za-z0-9_-]+|side:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+)$/.test(room)) { location.hash = "#chats"; return; }
  const isDm = DMRE.test(room); if (isDm && !DMN[room]) { const r0 = (DMS || []).find(r => r.room === room); if (r0 && r0.peer) DMN[room] = r0.peer.name; else loadDms(true); }
  let h = '<h1 class="vh">' + (o ? "Chat with " + (o.buyer === ME ? "the seller" : "the buyer") : roomName(room)) + '</h1><div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><a href="#chats" class="back icon" aria-label="Back to chats"><i class=i-left></i></a><div style="flex:1;min-width:0">';
  if (o) { const l = S.listings.find(x => x.id === o.listing); const buyer = o.buyer === ME; h += "<b>" + linkU(buyer ? o.seller : o.buyer) + '</b><div class="small mut">' + (l ? title(l) : "") + " · " + usd(o.price) + ' · <a href="#orders/' + esc(o.id) + '">order</a></div></div><span class="st">' + LABEL[o.state] + "</span></div>";
    h += '<div class="lock ' + (["issue", "dispute"].includes(o.state) ? "dis" : "rel") + '" style="margin-bottom:10px">' + ({ issue: "<i class=i-pause></i> Payment frozen on-chain while you sort it out", dispute: "<i class=i-shield></i> Dentro is in the chat · escrow frozen", released: "<i class=i-ok></i> Seller paid", refunded: "<i class=i-undo></i> Refunded to buyer" }[o.state] || "<i class=i-lock></i> Money in the escrow") + "</div>" + dispH(o); }
  else if (isDm) { const ids = room.split(":").slice(1), peer = ids[0] === S.user.pid ? ids[1] : ids[0]; h += '<b><a class="ul" href="#u/u:' + esc(peer) + '">' + esc(DMN[room] || "Dentro user") + '</a></b><div class="small mut">Private · only the two of you (and Dentro moderators if reported)</div></div></div>'; }
  else h += "<b>" + roomName(room) + '</b><div class="small mut">Public to everyone on Dentro · be kind, no spam</div></div></div>';
  h += PRIVW(!o && !isDm);
  h += '<div class="thread" id="rthread" aria-live="polite" tabindex="0" aria-label="Messages"><div class="msg sys"><i class="i-spin"></i> Loading…</div></div>';
  h += S.user.blocked ? '<div class="small mut">Your account is paused · you can read but not write.</div>' : '<div class="chatbar"><input id="rchatIn" autocomplete="off" placeholder="Message" maxlength="2000" aria-label="Message" aria-describedby="rchatLen" enterkeyhint="send"><button class="btn" data-rsend="' + esc(room) + '">Send</button></div><div id="rchatLen" class="small" aria-live="polite" style="margin-top:6px" hidden></div>';
  if (o && ["issue", "dispute"].includes(o.state)) {
    h += '<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">';
    if (o.buyer === ME) h += '<button class="btn sec" data-relask="' + esc(o.id) + '"><i class=i-ok></i> I got in · pay the seller</button>';
    if (o.state === "issue" && o.buyer === ME) h += '<button class="btn bad" data-askx="' + esc(o.id) + '"><i class=i-shield></i> Ask Dentro to step in</button>';
    if (o.state === "issue" && o.buyer !== ME) h += '<button class="btn bad" data-rrep="order:' + esc(o.id) + '"><i class=i-shield></i> Ask Dentro to look at it</button>';
    h += "</div>";
  }
  B.innerHTML = h; B.dataset.cur = o ? o.id : ""; // data-o would make the whole chat a click target that opens the order
  { const i = $("rchatIn"); if (i && DRAFT[room]) { i.value = DRAFT[room]; chatCount(); } }
  requestAnimationFrame(() => { const i = $("rchatIn"); if (i) i.scrollIntoView({ block: "nearest" }); }); // phone sideways: keep the reply box in view
  startPoll(room);
};
// 9-dic (QA humana M6): a double tap on Send sent the message twice. One send at a time.
// 11-dic (Vacas): the box emptied and went disabled while sending → on a phone the keyboard closed, the text vanished and nothing said
// it was on its way. Now the text stays (read-only, keyboard stays up), Send says «Sending…» (aria-busy) and the box empties when it's sent.
// Send is aria-disabled, not disabled: a tap on a disabled button moves the focus to <main> and drops the keyboard; SENDING blocks the 2nd send.
let SENDING = false;
// 16-dic: a half-written message vanished when you went to Market to check a price (or to another chat) and came back → kept per chat
// in memory (DRAFT, by room) until it's sent or you sign out.
async function sendMsg(room) {
  const i = $("rchatIn"); const v = (i.value || "").trim(); if (!v || SENDING) return;
  if (chatLen(v) > CHAT_MAX) return refuse("Too long · " + CHAT_MAX + " characters max (" + chatLen(v) + " now)");
  SENDING = true; i.readOnly = true; i.setAttribute("aria-busy", "true"); const sb = document.querySelector("[data-rsend]"); if (sb) { sb.setAttribute("aria-disabled", "true"); sb.setAttribute("aria-busy", "true"); sb.textContent = "Sending…"; }
  try { const j = await call("/api/chat", { method: "POST", body: { room, body: v }, auth: "need", timeout: 35e3 }); if (i.value.trim() === v) { i.value = ""; delete DRAFT[room]; } if (!MSGS.some(m => m.id === j.message.id)) MSGS.push(j.message); LASTID = Math.max(LASTID, j.message.id); drawThread(); const t = $("rthread"); t.scrollTop = t.scrollHeight; }
  catch (e) { const c = String(e && e.message || ""), short = { chat_link: "No links", chat_too_long: "Too long", chat_offensive: "Not allowed", bad_body: "Not allowed", chat_repeat: "Already sent", chat_rate: "Too fast · wait", rate_limited: "Too fast · wait" }[c] || (e && e.status === 429 ? "Too fast · wait" : null); if (short) { const m = emsg(e); refuse(m.startsWith(short) ? m : short + " · " + m); } else toast(emsg(e)); } finally { SENDING = false; i.readOnly = false; i.removeAttribute("aria-busy"); if (sb) { sb.removeAttribute("aria-disabled"); sb.removeAttribute("aria-busy"); sb.textContent = "Send"; } i.focus(); chatCount(); }
}
function refuse(t) {
  const bar = document.querySelector("#chatsBody .chatbar"); if (!bar) return toast(t);
  let x = $("rchatRef"); if (!x) { x = document.createElement("div"); x.id = "rchatRef"; x.className = "small"; x.setAttribute("role", "alert"); x.style.cssText = "color:#f87171;margin-top:6px;white-space:normal"; bar.after(x); }
  x.textContent = "Not sent · " + t;
}
// 16-dic (Vacas): the box took 1000 characters but the API (_chatguard) refuses over 500 → a long message (or a paste, cut at 1000
// without a word) only failed after Send with «Too long · Too long · 500 characters max». Count as the API does (no invisible
// characters, trimmed), say how many are left from 400 and how many are over, and don't send what the API will refuse.
const CHAT_MAX = 500;
const chatLen = s => String(s || "").replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "").trim().length;
function chatCount() {
  const i = $("rchatIn"), c = $("rchatLen"); if (!i || !c) return;
  const n = chatLen(i.value), over = n > CHAT_MAX;
  c.hidden = n <= CHAT_MAX - 100; c.style.color = over ? "#f87171" : "var(--mut)";
  c.textContent = over ? (n - CHAT_MAX) + " over · " + CHAT_MAX + " characters max" : (CHAT_MAX - n) + " characters left";
  if (over) i.setAttribute("aria-invalid", "true"); else i.removeAttribute("aria-invalid");
}
document.addEventListener("input", e => { if (e.target && e.target.id === "rchatIn") { const x = $("rchatRef"); if (x) x.remove(); chatCount(); const b = document.querySelector("[data-rsend]"); if (b) { if (e.target.value.trim()) DRAFT[b.dataset.rsend] = e.target.value; else delete DRAFT[b.dataset.rsend]; } } });
// 11-dic: tapping Send moved the focus off the box → the phone keyboard dropped after every message. Keep the focus in the box.
document.addEventListener("mousedown", e => { if (e.target && e.target.closest && e.target.closest("[data-rsend]")) e.preventDefault(); });
// 10-dic: !e.isComposing so the Enter that confirms a Japanese/Korean/Chinese word doesn't send half a message; Enter in Display name / admin message = tap Save / Send
document.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing && e.target && e.target.id === "rchatIn") { e.preventDefault(); const b = document.querySelector("[data-rsend]"); if (b) sendMsg(b.dataset.rsend); } else if (e.key === "Enter" && !e.isComposing && e.target && e.target.id === "radQ") { e.preventDefault(); const b = document.querySelector("[data-radsearch]"); if (b) b.click(); } else if (e.key === "Enter" && !e.isComposing && e.target && (e.target.id === "rName" || e.target.id === "radSay")) { e.preventDefault(); const b = document.querySelector(e.target.id === "rName" ? "[data-rname]" : "[data-radsay]"); if (b) b.click(); } });

// ---------- side events: real waitlist + chat ----------
// 12-dic (Vacas): after Notify me / Leave the list the lock ends before the list reloads; closing the sheet (or opening another side event)
// in that gap made openSide() reopen it by itself on top → only redraw if that same side event sheet is still open.
const sideOn = (e, s) => $("m").classList.contains("on") && $("mBody").dataset.s === e + "|" + s;
// 12-dic (Vacas): a failed load left the {counts:{}} placeholder cached → «Looking for a QR: 0» for the whole session, never retried. Now «…» while loading, «—» if it failed, and the next open asks again.
async function loadWL(eid) { try { WL[eid] = await call("/api/social?waitlist=" + eid); S.want = S.want || {}; for (const s of WL[eid].mine || []) if (!S.want[s]) S.want[s] = { mail: true, tg: "" }; } catch (_) { if (!WL[eid] || WL[eid].ld || WL[eid].err) WL[eid] = { counts: {}, mine: [], err: 1 }; } }
const _openSide = openSide;
window.openSide = function (eid, sid) {
  if (!S.real) return _openSide(eid, sid);
  if (!WL[eid] || (WL[eid].err && !openSide._same)) { WL[eid] = { counts: {}, mine: [], ld: 1 }; loadWL(eid).then(() => { if ($("mBody").dataset.s === eid + "|" + sid) { openSide._same = 1; openSide(eid, sid); openSide._same = 0; } }); }
  S.want = S.want || {};
  _openSide(eid, sid);
  if (WANTB[sid]) wantLock(sid, true);
  const b = $("mBody");
  const row = [...b.querySelectorAll(".row")].find(r => /Looking for a QR/.test(r.textContent)); if (row) row.lastElementChild.textContent = WL[eid].ld ? "…" : WL[eid].err ? "—" : (WL[eid].counts || {})[sid] || 0;
  // 12-dic (Vacas, #497): signed in there were two buttons to leave — a 37 px «Leave the list» inside the notice (text split in 3 lines) and the
  // demo's «Stop notifying me», which sent nothing to the server and, tapped during «Leaving…», redrew the sheet with the request still in flight.
  // Now one full-width «Leave the list» where «Stop notifying me» was (real unwant, same relLock).
  const lk = b.querySelector(".lock.rel.full"); if (lk && S.want[sid]) { lk.innerHTML = '<i class=i-bell></i> You\'re on the list for a QR. New QRs show up first in the Market (email/Telegram alerts coming soon).'; const ub = b.querySelector("[data-unwant]"); if (ub) ub.outerHTML = '<button class="btn sec full" data-runwant="' + esc(eid + ":" + sid) + '">Leave the list</button>'; else lk.insertAdjacentHTML("afterend", '<button class="btn sec full" data-runwant="' + esc(eid + ":" + sid) + '">Leave the list</button>'); }
  const acts = b.querySelector(".acts"); if (acts) acts.insertAdjacentHTML("beforeend", '<button class="btn sec full" data-rroom="side:' + esc(eid + ":" + sid) + '"><i class=i-chat></i> Side event chat</button>');
};

const _renderMap = renderMap;
window.renderMap = function () { _renderMap(); if (S.real) { const m = $("mapMeta"); if (m) m.innerHTML = m.innerHTML.replace("Demo side events · real ones from Luma coming", "Sample side events until the official list is out · QRs and chats are real"); } };

// ---------- sell (publish to the server; QR image downscaled, stored privately) ----------
function shrink(dataUrl) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => {
      const m = 2000, k = Math.min(1, m / Math.max(im.width, im.height)), c = document.createElement("canvas"); // 2000: small QRs in phone screenshots stay readable
      c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
      const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      let out = c.toDataURL("image/png"); if (out.length > 1.5e6) out = c.toDataURL("image/jpeg", .92); if (out.length > 1.5e6) out = c.toDataURL("image/jpeg", .8); if (out.length > 1.5e6) out = c.toDataURL("image/jpeg", .65);
      out.length > 1.6e6 ? rej(new Error("bad_qr_image")) : res(out);
    };
    im.onerror = () => rej(new Error("bad_qr_image"));
    im.src = dataUrl;
  });
}
// ---------- QR reviewer in the Sell form: read the QR at once in the browser, then ask the server (the real check) ----------
let QV = { key: "" }, JSQR = null;
const qrKey = () => (qrData ? qrData.length + ":" + qrData.slice(-40) : "") + "|" + (($("sEvent") || {}).value || "") + "|" + (($("sSide") || {}).value || "") + "|" + (window.DentroLuma ? DentroLuma.key() : "");
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  return JSQR || (JSQR = new Promise((ok, ko) => { const sc = document.createElement("script"); sc.src = "vendor/jsQR.js?v=1"; sc.onload = () => window.jsQR ? ok(window.jsQR) : ko(new Error("qr_reader")); sc.onerror = () => { JSQR = null; ko(new Error("qr_reader")); }; document.head.appendChild(sc); }));
}
function imgOf(url) { return new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ko(new Error("bad_qr_image")); im.src = url; }); }
// -> { text, crop } | null  (decoded on the ORIGINAL image; crop = the QR area at full resolution)
async function readQr(url) {
  const im = await imgOf(url), k = Math.min(1, 2400 / Math.max(im.width, im.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
  const x = c.getContext("2d", { willReadFrequently: true }); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
  let text = null, pts = null;
  if ("BarcodeDetector" in window) { try { const r = (await new BarcodeDetector({ formats: ["qr_code"] }).detect(c))[0]; if (r && r.rawValue) { text = r.rawValue; pts = r.cornerPoints; } } catch (_) {} }
  if (!text) { const J = await loadJsQR(), d = x.getImageData(0, 0, c.width, c.height), r = J(d.data, c.width, c.height, { inversionAttempts: "attemptBoth" }); if (r && r.data) { text = r.data; const L = r.location; pts = [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner]; } }
  if (!text) return null;
  let crop = null;
  if (pts && pts.length === 4) {
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), mg = Math.max(w, h) * .2;
    const sx = Math.max(0, Math.min(...xs) - mg), sy = Math.max(0, Math.min(...ys) - mg), sw = Math.min(c.width - sx, w + 2 * mg), sh = Math.min(c.height - sy, h + 2 * mg);
    const kk = Math.min(1, 1000 / Math.max(sw, sh)), cc = document.createElement("canvas"); cc.width = Math.max(1, Math.round(sw * kk)); cc.height = Math.max(1, Math.round(sh * kk));
    const xx = cc.getContext("2d"); xx.fillStyle = "#fff"; xx.fillRect(0, 0, cc.width, cc.height); xx.drawImage(c, sx, sy, sw, sh, 0, 0, cc.width, cc.height);
    crop = cc.toDataURL("image/png"); if (crop.length > 1.5e6) crop = null;
  }
  return { text: String(text).trim(), crop };
}
const lumaFmt = t => { try { const u = new URL(t); return /^(www\.)?(luma\.com|lu\.ma)$/i.test(u.hostname) ? (/^\/check-in\/evt-/.test(u.pathname) ? "ok" : "qr_not_checkin") : "qr_not_luma"; } catch (_) { return "qr_not_luma"; } };
function qrVerdictH() {
  const v = QV, sn = esc((side(($("sEvent") || {}).value, ($("sSide") || {}).value) || {}).name || "this side event");
  if (!qrData || !v.st) return "";
  const box = (cls, ic, msg) => '<div class="lock' + cls + '" id="qrVerdict" role="status" aria-live="polite" style="margin-top:8px;text-align:left"><i class=' + ic + '></i> <span>' + msg + "</span></div>";
  if (v.st === "reading") return box("", "i-spin", "Reading the QR…");
  if (v.st === "checking") return box("", "i-spin", "Luma check-in QR found · checking it matches " + sn + "…");
  if (v.st === "match") return box(" rel", "i-ok", "<b>Luma QR · matches " + sn + "</b><br><span class=small>Buyers get a clean copy of the QR, never your screenshot.</span>");
  if (v.st === "review") return box("", "i-info", "<b>Luma QR found.</b> We can't match it to " + sn + " automatically yet, so Dentro will check it by hand before it goes live (usually within 24 h).");
  if (v.st === "local") return box("", "i-info", "Luma check-in QR found. Dentro checks it again when you publish.");
  return box(" dis", "i-alert", esc(v.msg || "Couldn't check this QR"));
}
function paintVerdict() { const b = $("qrBox"); if (!b) return; const o = $("qrVerdict"); if (o) o.remove(); const h = qrVerdictH(); if (h) b.insertAdjacentHTML("afterend", h); }
async function checkQr() {
  if (!S.real || !qrData || sKind !== "qr") { QV = { key: "" }; paintVerdict(); return; }
  const key = qrKey(); if (QV.key === key && QV.st) return paintVerdict();
  const sameImg = QV.img === qrData && QV.text !== undefined;
  QV = sameImg ? { key, img: qrData, text: QV.text, crop: QV.crop, st: "checking" } : { key, img: qrData, st: "reading" }; paintVerdict();
  if (!sameImg) {
    let r = null; try { r = await readQr(qrData); } catch (_) {}
    if (QV.key !== key) return;
    QV.text = r ? r.text : null; QV.crop = r ? r.crop : null;
  }
  if (!QV.text) { QV.st = "bad"; QV.msg = ERR.qr_unreadable; return paintVerdict(); }
  const f = lumaFmt(QV.text); if (f !== "ok") { QV.st = "bad"; QV.msg = ERR[f]; return paintVerdict(); }
  if (!S.user) { QV.st = "local"; return paintVerdict(); }
  QV.st = "checking"; paintVerdict();
  try {
    const body = { event_id: $("sEvent").value, side_id: $("sSide").value, qr: await shrink(qrData), qr_text: QV.text }; if (QV.crop) body.qr_crop = QV.crop; if (window.DentroLuma) Object.assign(body, DentroLuma.extra(true)); // 5-dic: pasted Luma link (luma.js)
    const j = await call("/api/listings?check=1", { method: "POST", body, auth: "need" });
    if (QV.key !== key) return; QV.st = j.verdict === "match" ? "match" : "review";
  } catch (e) { if (QV.key !== key) return; QV.st = e.message === "rate_limited" ? "local" : "bad"; QV.msg = qrErr(e); }
  paintVerdict();
}
function qrErr(e) {
  if (e && e.message === "qr_wrong_event") { const n = e.j && e.j.luma_name, sn = (side(($("sEvent") || {}).value, ($("sSide") || {}).value) || {}).name || "this side event"; return "This QR is for " + (n ? "“" + n + "”" : "a different Luma event") + ", not " + sn + " · pick the side event that matches your ticket"; }
  return emsg(e);
}
const _renderQrBox = renderQrBox;
window.renderQrBox = function () { _renderQrBox(); if (!qrData) QV = { key: "" }; if (S.real) { paintVerdict(); if (qrData) checkQr(); } };
document.addEventListener("change", e => { if (S.real && qrData && (e.target.id === "sSide" || e.target.id === "sEvent")) setTimeout(checkQr, 0); });
document.addEventListener("click", e => { if (S.real && e.target.closest && e.target.closest("#sKind")) setTimeout(() => { if (sKind === "qr" && qrData) checkQr(); else { const o = $("qrVerdict"); if (o) o.remove(); } }, 0); });

const _renderSell = renderSell;
window.renderSell = function () {
  _renderSell();
  if (!S.real || !S.user) { const n = $("sNoteWrap"); if (n) n.remove(); return; }
  if (!$("sNoteWrap")) $("sPayTo").insertAdjacentHTML("beforebegin", '<div id="sNoteWrap"><label for="sNote">Note for buyers (optional)</label><textarea id="sNote" maxlength="280" placeholder="e.g. Luma approval for 1 person · name check at the door"></textarea></div>');
  $("sPayTo").innerHTML = '<i class=i-wallet></i> <span>You get paid to your Dentro wallet <span class="m small">' + esc(short(S.user.wallet || "—")) + "</span>" + (NET.test ? " · in free test money" : " · in USDC on Solana") + "</span>";
  $("sGo").textContent = PUBLK ? "Publishing…" : "Publish";
  if (NET.sampleQr && !$("qrSample") && $("qrBox")) $("qrBox").insertAdjacentHTML("afterend", '<div id="qrSampleWrap" style="margin-top:8px"><button type="button" class="btn sec" id="qrSample" style="width:100%"><i class=i-qr></i> Use a sample QR (test app)</button><div class="small mut" style="margin-top:4px">Test app only: a valid sample Luma check-in QR for the chosen side event, so you can try the whole flow (publish, buy, My tickets, Show original QR).</div></div>');
  if (PUBLK) pubLock(true); // the form can be rebuilt mid-publish (event change, sync)
};
// 11-dic (Vacas): while «Publishing…» runs, price, note, event, side event, kind and QR lock (aria-busy): the POST already carries them,
// so what's changed now wouldn't be sent (the toast still said Published), and typing a price re-enabled the button mid-publish (priceCheck)
const PUBRO = ["sPrice", "sNote", "sLumaUrl", "sRetMail"], PUBDIS = ["sEvent", "sSide", "sTier", "sCur", "sPlat", "qrFile", "sTkFile", "qrSample"];
let PUBLK = false;
function pubLock(v) {
  PUBLK = v;
  PUBRO.forEach(id => { const f = $(id); if (!f) return; f.readOnly = v; if (v) f.setAttribute("aria-busy", "true"); else f.removeAttribute("aria-busy"); });
  PUBDIS.forEach(id => { const f = $(id); if (!f) return; if (v) { if (!f.disabled) { f.disabled = true; f.dataset.pblk = "1"; } f.setAttribute("aria-busy", "true"); } else if (f.dataset.pblk) { f.disabled = false; delete f.dataset.pblk; f.removeAttribute("aria-busy"); } });
  ["sKind", "sFlow", "qrBox"].forEach(id => { const g = $(id); if (!g) return; if (v) g.setAttribute("aria-busy", "true"); else g.removeAttribute("aria-busy"); g.style.pointerEvents = v ? "none" : ""; });
  if (window.DentroCollLock) DentroCollLock(v); // 12-dic (Vacas, #484): collateral box, 25/50/100 %/Other and amount too
  const b = $("sGo"); if (b && v) { b.disabled = true; b.textContent = "Publishing…"; }
}
window.DentroPubLk = () => PUBLK;
document.addEventListener("click", e => { if (PUBLK && e.target.closest && e.target.closest("#sKind,#sFlow,#qrBox,[data-qrdel],[data-qrrep]")) { e.preventDefault(); e.stopPropagation(); } }, true);
// test app only: fill the QR with a sample from the server (POST /api/listings?sample_qr=1, refused on the main app)
async function useSampleQr() {
  if (!NET.sampleQr || BUSY) return;
  const b = $("qrSample"), lb = b && b.innerHTML; if (b) { b.disabled = true; b.setAttribute("aria-busy", "true"); b.textContent = "Getting a sample QR…"; } // 11-dic (Vacas): it only greyed out
  const get = () => call("/api/listings?sample_qr=1", { method: "POST", body: Object.assign({ event_id: $("sEvent").value, side_id: $("sSide").value }, window.DentroLuma ? DentroLuma.sampleExtra() : {}), auth: "need" });
  try {
    let j;
    try { j = await get(); }
    catch (e) {
      const alt = e.message === "no_sample_for_side" && e.j && e.j.sides && e.j.sides[0];
      if (!alt) throw e;
      $("sSide").value = alt; const sd = ev($("sEvent").value).sides.find(x => x.id === alt);
      toast("Sample QRs exist only for some side events · switched to " + esc(sd ? sd.name : alt)); j = await get();
    }
    qrData = j.qr; renderQrBox();
  } catch (e) { toast(emsg(e)); }
  finally { if (b && b.isConnected) { b.disabled = false; b.removeAttribute("aria-busy"); b.innerHTML = lb; } }
}
document.addEventListener("click", e => { if (e.target.closest && e.target.closest("#qrSample")) { e.preventDefault(); e.stopPropagation(); useSampleQr(); } });
R.publish = async () => {
  if (BUSY) return; if (S.user.blocked) return toast(ERR.account_blocked);
  const p = Math.round(+$("sPrice").value * 100) / 100, evid = $("sEvent").value, cur = ($("sCur") && $("sCur").value) || "";
  const bad = (w, t) => window.sellBad ? sellBad(w, t) : toast(t); // field marked + cursor on it instead of a toast only (app.js)
  if (!(p >= 1 && (cur ? (!window.PayAny || PayAny.toUsdc(p, cur) === null || PayAny.toUsdc(p, cur) <= 10000) : p <= 10000))) return bad("price", $("sPrice").value.trim() ? "Set a price between 1 and 10,000 USDC" : "Enter a price");
  if (sKind === "qr" && !qrData) return bad("qr", "Upload your QR screenshot");
  const note = ($("sNote") && $("sNote").value || "").trim(); if (note.length > 280) return toast(ERR.bad_note);
  const body = { client_id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), event_id: evid, kind: sKind, price: p, note };
  if (cur) body.currency = cur;
  BUSY = true; const btn = $("sGo"); pubLock(true);
  try {
    if (sKind === "qr") {
      if (!qrData) throw new Error("Upload your QR"); body.side_id = $("sSide").value; body.qr = await shrink(qrData);
      if (QV.img === qrData && QV.text) { body.qr_text = QV.text; if (QV.crop) body.qr_crop = QV.crop; } // helps the server read small QRs; it decodes again anyway
    }
    else { if (ev(evid).sideOnly) throw new Error("tickets_not_sold_for_this_event"); body.tier = $("sTier").value; if (window.DentroFlows) Object.assign(body, await DentroFlows.sellExtra()); } // 5-dic: flow A / B (flows.js)
    if (window.DentroLuma) Object.assign(body, DentroLuma.extra()); // 5-dic: Luma only (luma.js) · throws a readable error if the event isn't on Luma
    const j = await call("/api/listings", { method: "POST", body, auth: "need" });
    document.dispatchEvent(new Event("dentro:published")); // draft.js clears the Sell draft only now (not on a failed Publish)
    if (sKind === "qr") { QRC["l:" + j.listing.id] = body.qr; }
    if (window.DentroCollateral && !j.existing) await DentroCollateral.afterPublish(j.listing); // 5-dic: optional seller collateral (never throws)
    qrData = null; $("qrFile").value = ""; renderQrBox(); if ($("sNote")) $("sNote").value = ""; if (window.DentroFlows) DentroFlows.reset();
    await R.sync();
    S.role = "seller"; document.querySelectorAll("[data-r]").forEach(x => x.classList.toggle("on", x.dataset.r === "seller"));
    if (sKind === "transfer") { location.hash = "#orders"; openCustody(j.listing.id); }
    // 12-dic (Vacas): if you left Sell during «Publishing…» (another tab, Back), the end sent you to Orders/Market anyway → only move if you're still on Sell (transfer keeps openCustody: the listing isn't live until the ticket is handed over)
    else if (j.review) { toast("<i class=i-info></i> Sent for review · Dentro checks this QR before buyers can see it (usually within 24 h)"); if (/^#sell/.test(location.hash)) location.hash = "#orders"; }
    else { toast("<i class=i-ok></i> Published · Luma QR verified · live for everyone"); S.ev = evid; S.kind = "all"; save(); if (/^#sell/.test(location.hash)) location.hash = "#market"; }
  } catch (e) { if (/^qr_/.test(e.message)) { QV.st = "bad"; QV.msg = qrErr(e); QV.key = qrKey(); paintVerdict(); } toast(qrErr(e)); }
  finally { BUSY = false; pubLock(false); btn.disabled = false; btn.textContent = "Publish"; }
};
const _openCustody = openCustody;
const CSIM = {}, CSEEN = {}, CBUSY = {}; // CBUSY: custody check in flight · CSIM: test-app sample email being processed · CSEEN: last custody state seen (toast on change)
// 4-dic automatic custody: why an email didn't list the ticket (custody "review"; reasons from api/_custody.js)
const CREASON = { mailbox_auth_failed: "the mailbox flagged it as not really sent by the ticket system", sender_not_allowed: "it didn't come from the event's official ticket system", dkim_failed: "we couldn't verify it really came from the ticket system (signature check failed)",
  dkim_missing: "it wasn't signed by the ticket system, so we can't verify it", dkim_not_aligned: "the signature doesn't match the sender", wrong_event: "the ticket is for a different event",
  no_ticket_found: "we got an email but no ticket or transfer link in it", duplicate_ticket: "this ticket is already listed on Dentro" };
const SIMS = [["pdf", "PDF ticket"], ["link", "Claim link only"], ["fake_sender", "Fake sender"], ["dkim_fail", "Bad signature"], ["wrong_event", "Wrong event"], ["duplicate", "Duplicate"]];
window.openCustody = function (lid) {
  const l = S.listings.find(x => x.id === lid);
  if (!S.real || !l || !l.real) return _openCustody(lid);
  if (l.kind === "qr") return openListing(lid);
  CSEEN[l.id] = l.custody;
  const evn = esc(ev(l.ev).name), auto = NET.custodyAuto && l.cmail;
  let h = '<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">' + title(l) + '</h2><div class="small mut">' + ev(l.ev).name + " · " + usd(l.price) + "</div>" + BETA;
  h += '<ul class="tl" aria-label="Listing progress">' + tlLi(l.custody === "send" ? "now" : "done", "Send the ticket to Dentro") + tlLi(l.custody === "check" || l.custody === "review" ? "now" : l.custody === "held" ? "done" : "", auto ? "Dentro checks it automatically" : "Dentro checks it's real") + tlLi(l.custody === "held" ? "done" : "", "Listed · held by Dentro") + "</ul>";
  const mailBox = '<label for="custMail">Send your ticket to this Dentro email</label><div class="chatbar" style="margin-top:0"><textarea id="custMail" class="addr" rows="2" readonly autocomplete="off" spellcheck="false">' + esc(l.cmail || "") + '</textarea><button class="btn sec" data-cpw="custMail" aria-label="Copy Dentro custody email">Copy</button></div>'
    + (NET.custodySample && NET.custodyMode === "plus" ? '<div class="small mut" style="margin-top:4px"><b>Sample mailbox (test app)</b> · this address is an example: the real Dentro mailbox isn\'t set up yet, so nothing sent to it arrives.</div>' : "");
  const SIMH = NET.custodySim ? '<div class="note small" style="margin-top:10px"><b>Test app:</b> ' + (NET.custodySample ? "nothing arrives from outside here." : "real emails to this address are checked automatically too.") + ' <b>I\'ve sent it</b> makes a sample transfer email from the ticket site and runs it through Dentro\'s <b>real</b> automatic check. Try another kind of ticket or a bad one:'
    + '<div class="acts" style="margin-top:8px;flex-wrap:wrap;gap:6px">' + SIMS.map(([k, n]) => '<button class="btn sec" style="font-size:12px;padding:6px 10px" data-rcust="' + esc(l.id) + '" data-rsim="' + k + '"' + (CSIM[l.id] ? " disabled" : "") + ">" + n + "</button>").join("") + "</div></div>" : "";
  const sentBtn = '<button class="btn sec" style="margin-top:10px;width:100%" data-rcust="' + esc(l.id) + '"' + (NET.custodySim ? ' data-rsim="valid"' : "") + (CSIM[l.id] ? " disabled" : "") + ">" + (CSIM[l.id] ? "Checking the email…" : "I've sent it") + "</button>";
  if (l.custody === "send" && auto) h += mailBox
    + '<ol class="small" style="margin:8px 0 0;padding-left:20px;line-height:1.5"><li>Open the ' + evn + ' ticket site or app.</li><li>Use <b>Transfer ticket</b> and enter this email.</li><li>That\'s it.</li></ol>'
    + '<div class="lock" style="margin-top:10px"><i class=i-search></i> <span><b>We detect it automatically when it arrives — no need to tell us.</b> Your listing goes live by itself once the ticket is here.</span></div>'
    + '<div class="small mut" style="margin-top:6px">This address is only for this listing. Dentro keeps the ticket until someone buys it; if it doesn\'t sell, we send it back to you.</div>' + sentBtn + SIMH;
  else if (l.custody === "send" && l.cmail) h += mailBox // a domain without the automatic check (not used today)
    + '<ol class="small" style="margin:8px 0 0;padding-left:20px;line-height:1.5"><li>Open the ' + evn + ' ticket site or app.</li><li>Use <b>Transfer ticket</b> and enter this email.</li><li>Come back and tap <b>I\'ve sent it</b>.</li></ol>'
    + '<button class="btn" style="margin-top:10px;width:100%" data-rcust="' + esc(l.id) + '">I\'ve sent it</button>';
  else if (l.custody === "send") h += '<div class="lock"><i class=i-info></i> <span>Ticket custody for ' + evn + ' opens closer to the event. Your listing is saved; Dentro will contact you with the custody address. It goes live once Dentro holds the ticket.</span></div><button class="btn sec" style="margin-top:10px;width:100%" data-rcust="' + esc(l.id) + '">I\'ve already sent it to Dentro</button>';
  if (l.custody === "check") h += '<div class="lock"><i class="i-search"></i> Dentro is checking the ticket</div>';
  if (l.custody === "review") h += '<div class="lock dis" style="margin-top:10px"><i class=i-alert></i> <span><b>Needs review · not listed.</b> We received an email at your Dentro address, but ' + esc(CREASON[l.creason] || "it didn't pass the automatic check") + '. Dentro will look at it. You can also transfer the ticket again from the official ' + evn + ' site to the same address.</span></div>'
    + (l.cmail ? mailBox : "") + (auto ? sentBtn + SIMH : "");
  if (l.custody === "held") h += '<div class="lock rel"><i class=i-ok></i> Ticket received · live on the market</div>';
  h += '<button class="btn bad" style="width:100%;margin-top:10px" data-rrml="' + esc(l.id) + '">Remove listing</button>';
  showM(h); $("mBody").dataset.l = lid;
};
const _simulateSale = simulateSale;
window.simulateSale = function (l) { if (S.real || (l && l.real)) return; return _simulateSale(l); };

// ---------- profiles ----------
const _renderProfile = renderProfile;
// #72: a shared profile link (#u/u:<uuid>) opened signed out → read-only public profile from the API, not the demo renderer
const PUB = {};
function renderPublicProfile(k) {
  const pid = k.slice(2), P = PUB[k], myHash = location.hash, back = '<a href="#market" data-back="1" class="back"><i class=i-left></i>Back</a>';
  if (P && P.gone) { $("uBody").innerHTML = back + emptyH("user", "Profile not available", "This seller doesn't exist or was paused by Dentro moderation.", '<a class="btn sec" href="#market">Browse the market</a>', 1); return; }
  if (P && P.err) { $("uBody").innerHTML = back + emptyH("alert", "Couldn't load this profile", esc(P.err) + " · check your connection and try again.", '<button class="btn sec" data-rprof="' + esc(k) + '">Try again</button>', 1); delete PUB[k]; return; }
  if (!P) {
    $("uBody").innerHTML = back + '<div class="prof" style="margin-top:14px" role="status" aria-label="Loading profile"><span class="av">…</span><div style="min-width:0;flex:1"><h1 style="margin:0">Seller profile</h1><span class="skel" style="width:50%;margin-top:6px"></span></div></div>' + skelH(2);
    Promise.all([call("/api/social?profile=" + pid, { auth: false }), call("/api/listings", { auth: false }).catch(() => null)]).then(([j, pub]) => {
      if (pub && window.visitorListings && !(S.real && S.user)) visitorListings(pub.listings); // the market's rows too: the cards below come from S.listings
      PUB[k] = { u: userOf(j.profile || {}), ratings: j.ratings || [], n: pub ? (pub.listings || []).filter(r => r.seller && r.seller.id === pid && okL(r) && vis(mapL(r, k))).length : null };
    }).catch(e => { PUB[k] = e.status === 404 || e.status === 400 ? { gone: 1 } : { err: emsg(e) }; })
      .then(() => { if (location.hash === myHash && !(S.real && S.user)) renderPublicProfile(k); });
    return;
  }
  const u = P.u, tot = u.u + u.d, pct = tot ? Math.round(u.u / tot * 100) : null;
  let h = back + '<div class="prof" style="margin-top:14px"><span class="av">' + esc(av1(u.n)) + '</span><div style="min-width:0"><h1 style="margin:0">' + u.n + '</h1><div class="small mut">Member since ' + esc(u.since) + (u.u >= 10 && u.u / tot >= .9 ? ' · <span style="color:var(--ok)"><i class=i-shield></i> Trusted seller</span>' : "") + "</div>" + (!u.sales && !tot ? '<div style="margin-top:6px">' + NEWSELLER + "</div>" : "") + "</div></div>";
  h += '<div class="badges" style="margin-top:12px"><span class="vb"><i class=i-check></i>Verified email or wallet</span></div>';
  h += '<div class="kpis k3" style="margin-top:14px"><div><b><i class=i-up></i> ' + u.u + "</b><span>" + (pct === null ? "No ratings" : pct + "% positive") + '</span></div><div><b><i class=i-down></i> ' + u.d + '</b><span>Negative</span></div><div><b>' + u.sales + '</b><span>Sales</span></div></div>';
  // since #166 the signed-out market shows the real listings (visitor.js): list this seller's here too, as the market does
  const ls = S.listings.filter(l => l.pub && l.seller === k && vis(l)).sort(byProf);
  h += "<h2>For sale · " + (ls.length || (P.n === null ? "—" : P.n)) + "</h2>" + (ls.length ? '<div class="grid">' + ls.map(l => cardHtml(l, 1)).join("") + "</div>" : '<div class="small mut">' + (P.n ? "Couldn't show these listings right now" : P.n === 0 ? "Nothing listed right now" : "Couldn't load listings right now") + "</div>" + (P.n !== 0 ? '<button class="btn sec" style="margin-top:8px" data-rprof="' + esc(k) + '">Try again</button>' : ""));
  h += "<h2>Ratings</h2>" + (P.ratings.length ? P.ratings.map(r => '<div class="rt"><span style="font-size:20px">' + (r.thumbs === "up" ? "<i class=i-up></i>" : "<i class=i-down></i>") + '</span><div style="flex:1">Bought ' + esc(r.item) + (r.comment ? '<div class="small mut">“' + esc(r.comment) + '”</div>' : "") + '</div><span class="small mut">' + esc(mon(r.at)) + "</span></div>").join("") : '<div class="small mut">No ratings yet</div>');
  h += '<div class="acts" style="margin-top:16px"><button class="btn" data-acct="1"><i class=i-user></i> Sign in to buy</button><button class="btn sec" data-share="1"><i class=i-share></i>Share profile</button></div>';
  $("uBody").innerHTML = h;
  if (P.n !== 0 && !ls.length) delete PUB[k]; // no cards (the listings call failed, or its rows didn't reach the market): Try again (or the next render) asks again instead of a cached message
}
window.renderProfile = function (k) {
  if (!(S.real && S.user) && UUIDRE.test(String(k).slice(2)) && k.startsWith("u:")) return renderPublicProfile(k);
  if (!S.real || !S.user || !(k === ME || /^u:[0-9a-f-]{36}$/.test(k))) return _renderProfile(k);
  const pid = k === ME ? S.user.pid : k.slice(2), u = S.users[k] || { n: k === ME ? S.user.name : "…", u: 0, d: 0, sales: 0, since: "—" };
  const tot = u.u + u.d, pct = tot ? Math.round(u.u / tot * 100) : null;
  let h = '<a href="#market" data-back="1" class="back"><i class=i-left></i>Back</a><div class="prof" style="margin-top:14px"><span class="av">' + esc(av1(u.n)) + '</span><div style="min-width:0"><h1 style="margin:0">' + u.n + '</h1><div class="small mut">Member since ' + esc(u.since) + (u.u >= 10 && u.u / tot >= .9 ? ' · <span style="color:var(--ok)"><i class=i-shield></i> Trusted seller</span>' : "") + "</div>" + (k !== ME && S.users[k] && !u.sales && !tot ? '<div style="margin-top:6px">' + NEWSELLER + "</div>" : "") + "</div></div>";
  h += '<div class="badges" style="margin-top:12px"><span class="vb"><i class=i-check></i>Verified email or wallet</span></div>';
  h += '<div class="kpis k3" style="margin-top:14px"><div><b><i class=i-up></i> ' + u.u + "</b><span>" + (pct === null ? "No ratings" : pct + "% positive") + '</span></div><div><b><i class=i-down></i> ' + u.d + '</b><span>Negative</span></div><div><b>' + u.sales + '</b><span>Sales</span></div></div>';
  if (k === ME) h += '<div class="acts" style="margin-top:8px"><button class="btn sec" data-acct="1"><i class=i-user></i> Edit name & wallet</button></div>';
  const ls = S.listings.filter(l => l.seller === k && vis(l)).sort(byProf);
  // #40: before the first sync an empty list means "not loaded yet", not "nothing for sale"
  h += "<h2>For sale · " + (ls.length || S.synced ? ls.length : "…") + "</h2>" + (ls.length ? '<div class="grid">' + ls.map(l => cardHtml(l, 1)).join("") + "</div>" : S.synced ? '<div class="small mut">Nothing listed right now</div>' : '<div class="small mut"><i class="i-spin"></i> Loading…</div>');
  h += '<h2>Ratings</h2><div id="rRatings"><div class="small mut"><i class="i-spin"></i> Loading…</div></div>';
  h += '<div class="acts" style="margin-top:16px"><button class="btn sec" data-share="1"><i class=i-share></i>Share profile</button>' + (k === ME ? "" : '<button class="btn sec" data-rdm="' + esc(pid) + '"><i class=i-chat></i>Message</button><button class="btn bad" data-rrep="user:' + esc(pid) + '"><i class=i-flag></i>Report</button>') + "</div>";
  $("uBody").innerHTML = h;
  const myHash = location.hash;
  call("/api/social?profile=" + pid, { auth: false }).then(j => {
    if (location.hash !== myHash) return;
    // #40: a profile opened by link before we know this seller → fill the header from the public profile
    if (!S.users[k] && j.profile) { S.users[k] = userOf(j.profile); return window.renderProfile(k); }
    const x = $("rRatings"); if (!x) return;
    x.innerHTML = (j.ratings || []).length ? j.ratings.map(r => '<div class="rt"><span style="font-size:20px">' + (r.thumbs === "up" ? "<i class=i-up></i>" : "<i class=i-down></i>") + '</span><div style="flex:1">Bought ' + esc(r.item) + (r.comment ? '<div class="small mut">“' + esc(r.comment) + '”</div>' : "") + '</div><span class="small mut">' + esc(mon(r.at)) + "</span></div>").join("") : '<div class="small mut">No ratings yet</div>';
  }).catch(e => {
    if (location.hash !== myHash) return;
    if (e.status === 404 && k !== ME && !S.users[k]) { $("uBody").innerHTML = '<a href="#market" data-back="1" class="back"><i class=i-left></i>Back</a>' + emptyH("user", "Profile not available", "This seller doesn't exist or was paused by Dentro moderation.", '<a class="btn sec" href="#market">Browse the market</a>', 1); return; }
    const x = $("rRatings"); if (x) x.innerHTML = '<div class="small mut">Couldn\'t load ratings · ' + esc(emsg(e)) + '</div><button class="btn sec" style="margin-top:8px" data-rprof="' + esc(k) + '">Try again</button>';
  });
};

// ---------- account sheet + top bar ----------
const _openAccount = openAccount;
window.openAccount = function () {
  if (!S.real || !S.user) return _openAccount();
  const u = S.user;
  let h = '<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">' + u.name + '</h2><div class="small" id="realAcct"><i class=i-ok></i> Signed in with Privy' + (u.email ? " · " + u.email : "") + (u.admin ? ' · <a href="#admin" data-close>Dentro admin</a>' : "") + "</div>" + BETA;
  h += '<label for="rName">Display name</label><div class="chatbar"><input id="rName" maxlength="32" enterkeyhint="done" value="' + esc(u.rawName) + '" autocomplete="nickname" aria-describedby="rNameHelp"><button class="btn sec" data-rname="1">Save</button></div><div id="rNameHelp" class="small mut" style="margin-top:4px;white-space:normal">2–32 characters · <span id="rNameN">' + String(u.rawName || "").length + '</span>/32</div>';
  h += '<label>Your Dentro wallet · ' + NET.name + '</label><div class="price" id="rBal">' + usd(u.bal || 0) + ' <span class="small mut">' + NET.usdc + '</span></div><div class="small mut" id="rBalNote" style="white-space:normal"></div><div class="small mut" id="rLocked" style="white-space:normal"></div><input readonly value="' + esc(u.wallet || "No wallet yet") + '" style="margin-top:8px" aria-label="Wallet address">';
  h += '<div class="small mut" style="margin-top:6px">' + (u.walletKind === "embedded" ? "Created for you by Privy. Only you can approve payments." : "Your own Solana wallet.") + (NET.test ? " On the test network the tokens have no value." : " Only send USDC on Solana to this address.") + "</div>";
  h += '<div class="acts" style="margin-top:10px">' + (NET.faucet ? '<button class="btn sec" data-faucet="acct">Get 100 test USDC</button>' : "") + (u.wallet ? '<a class="btn sec" style="text-align:center" href="' + exAddr(u.wallet) + '" target="_blank" rel="noopener">Explorer <i class=i-ext></i></a>' : "") + "</div>";
  const r = rep(ME); h += '<div class="row" style="margin-top:10px"><span>Your reputation</span><span class="m"><i class=i-up></i> ' + r.u + " · <i class=i-down></i> " + r.d + "</span></div>";
  h += '<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px"><button class="btn sec" data-u="you"><i class=i-user></i> My profile</button><button class="btn bad" data-logout="1"><i class=i-out></i>Sign out</button></div>';
  showM(h);
  refreshBal();
};
// #40: the sheet first shows the last known balance; say so if the refresh fails instead of passing it off as current
let BALSEQ = 0;
function refreshBal() {
  // #49 review: only the amount lives in #rBal (.price is nowrap + gradient text); status goes in #rBalNote, which wraps
  const seq = ++BALSEQ, note = h => { const n = $("rBalNote"); if (n && seq === BALSEQ) n.innerHTML = h; };
  note("updating…");
  paintLocked(); BALAT = Date.now(); call("/api/wallet", { auth: "need" }).then(w => { S.user.bal = w.usdc; save(); renderTop(); const b = $("rBal"); if (b) b.innerHTML = usd(w.usdc) + ' <span class="small mut">' + NET.usdc + '</span>'; note(""); paintLocked(); })
    .catch(e => note('<span style="color:var(--neg)">Couldn\'t refresh · last known balance · ' + esc(emsg(e)) + '</span><br><button class="btn sec" style="margin-top:6px" data-rbal="1">Try again</button>'));
}
const _renderTop = renderTop;
window.renderTop = function () {
  _renderTop();
  if (S.real && S.user) { const lk = lockedSum(); $("acctBtn").innerHTML = '<span class="acct" data-acct="1" role="button" tabindex="0"><span class="vh">Account, </span><span class="av" aria-hidden="true">' + esc(av1(S.user.rawName || "y")) + "</span>" + (lk > 0 ? '<span class="bal2"><span>' + usd(S.user.bal || 0) + '</span><small><i class=i-lock></i>' + usd(lk) + '<span class="vh"> locked in your offers</span></small></span>' : usd(S.user.bal || 0)) + '<span class="vh"> ' + NET.usdc + '</span>' + "" + "</span>"; }
};

// ---------- reports ----------
function openReport(target) {
  const [tt, tid] = [target.slice(0, target.indexOf(":")), target.slice(target.indexOf(":") + 1)];
  const lab = { listing: "this listing", user: "this user", message: "this message", order: "a problem with this order" }[tt] || "this";
  showM('<button class="x" data-close aria-label="Close"><i class=i-x></i></button><h2 style="margin-top:0">Report ' + lab + '</h2><div class="small mut">Dentro reviews every report. ' + (tt === "order" ? "For a QR that didn't work, the buyer can also ask Dentro to step in from the order chat (that freezes the escrow)." : "Fake QRs, scams, harassment or spam.") + '</div><label for="rRepTxt">What happened?</label><textarea id="rRepTxt" maxlength="500" placeholder="A few words help us act faster" aria-describedby="rRepErr"></textarea><div id="rRepErr" class="small" role="alert" style="color:#f87171;margin-top:6px;white-space:normal"></div><button class="btn bad" style="width:100%;margin-top:12px" data-rrepgo="' + esc(target) + '">Send report</button>');
}
async function sendReport(target) {
  const tt = target.slice(0, target.indexOf(":")), tid = target.slice(target.indexOf(":") + 1), reason = ($("rRepTxt").value || "").trim();
  // 11-dic (Vacas): «ab» or an empty box only flashed a toast and left the box unmarked -> say it under the box (role=alert), mark it and keep the cursor there, like #451.
  if (reason.length < 3) { repBad("Tell us a bit more (3+ characters)"); return; }
  // 11-dic: a double tap sent the same report 2-3 times (duplicates for admins, burns the 10/h limit) → one send at a time
  const btn = document.querySelector("[data-rrepgo]"); if (btn && btn.disabled) return; if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.textContent = "Sending…"; } repLock(true);
  try { await call("/api/social", { method: "POST", body: { action: "report", target_type: tt, target_id: tid, reason }, auth: "need" }); repLock(false); closeM(); toast("<i class=i-ok></i> Thanks · Dentro will review it"); }
  catch (e) { repLock(false); if (btn) { btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = "Send report"; } const x = $("rRepErr"); if (x) x.textContent = emsg(e); else toast(emsg(e)); }
}
// 11-dic (Vacas): with «Sending…» running, ✕, a tap outside, Escape and Android Back closed the sheet; the report went on and if it failed
// the error was a toast and the text was gone. Now the sheet stays (same lock as «Pay the seller?»), the box is read-only and the error shows under it.
function repLock(on) { relLock(on); const i = $("rRepTxt"); if (i) { i.readOnly = on; if (on) i.setAttribute("aria-busy", "true"); else i.removeAttribute("aria-busy"); } }

function repBad(t) {
  const i = $("rRepTxt"), e = $("rRepErr");
  if (e) e.textContent = t || ""; else if (t) toast(t);
  if (i) { if (t) { i.setAttribute("aria-invalid", "true"); i.focus(); } else i.removeAttribute("aria-invalid"); }
}
document.addEventListener("input", e => { if (e.target && e.target.id === "rRepTxt" && e.target.getAttribute("aria-invalid") === "true") repBad(""); });

// ---------- #admin: real moderation + arbitration (only DIDs in ADMIN_DIDS; the server enforces it) ----------
const _renderAdmin = renderAdmin;
window.renderAdmin = function (id) {
  if (!S.real) return _renderAdmin(id);
  const B = $("admBody");
  if (!S.user || !S.user.admin) { B.innerHTML = emptyH("lock", "Dentro team only", "This page is for Dentro moderators.", "", 1); return; }
  if (id) return adminDispute(id);
  B.innerHTML = '<h1 style="margin-bottom:2px">Dentro admin</h1><div class="small mut">Moderation and arbitration · payments on ' + NET.name + '. Promise: answer disputes within 72 h; on-chain safety net refunds the buyer after 30 days.</div><div id="admKpi"></div><div class="rtabs" role="tablist">'
    + [["disputes", "Disputes"], ["qr_review", "QR review"], ["reports", "Reports"], ["users", "Users"], ["custody", "Custody"], ["transfers", "Transfers"]].map(([k, n]) => '<span class="tab' + (AD.tab === k ? " on" : "") + '" role="tab" data-radtab="' + k + '">' + n + "</span>").join("") + '</div><div id="admList">' + skelH(3) + "</div>";
  call("/api/admin?view=summary", { auth: "need" }).then(j => { const s = j.summary, k = $("admKpi"); if (k) k.innerHTML = '<div class="kpis k5" style="margin-top:12px"><div><b>' + s.disputes + '</b><span>Disputes</span></div><div><b>' + s.issues + '</b><span>Talking</span></div><div><b style="color:var(--warn)">' + s.open_reports + '</b><span>Reports</span></div><div><b style="color:var(--warn)">' + (s.qr_review || 0) + '</b><span>QR review</span></div><div><b>' + s.blocked + "</b><span>Blocked</span></div></div>"; }).catch(e => { const k = $("admKpi"); if (k) k.innerHTML = '<div class="small" style="color:var(--neg);margin-top:12px">Couldn\'t load the counters · ' + esc(emsg(e)) + "</div>"; });
  adminTab();
};
let ADN = 0;
async function adminTab() {
  const L = $("admList"); if (!L) return;
  // 12-dic (Vacas): only the latest load of this list may paint it (switching to Feedback or searching again while it loads)
  const tk = L.dataset.load = "ad" + (++ADN), stale = () => L.dataset.load !== tk;
  try {
    if (AD.tab === "disputes") {
      const j = await call("/api/admin?view=disputes", { auth: "need" }); if (stale()) return; AD.data.disputes = j.disputes;
      L.innerHTML = heldH(j.held || []) + (j.disputes.length ? '<div class="lst">' + j.disputes.map(x => { const at = Date.parse(x.dispute_at || x.issue_at) || Date.now(), sm = semOf(at); return '<div class="card aq" role="button" tabindex="0" data-radm="' + esc(x.id) + '"><i class="sem ' + (x.state === "dispute" ? sm[0] : "g") + '" aria-hidden="true"></i><div class="inf"><b>' + esc(x.item) + '</b><div class="small mut">' + usd(+x.price_usdc) + " · " + (x.state === "dispute" ? esc(x.dispute_reason || "Dispute") : "Talking · no dispute yet") + "</div>" + (x.claim_flag ? ' <span class="st" style="color:var(--warn)">Repeat complainer</span>' : "") + (x.state === "dispute" ? '<div class="cd" data-cd="' + (Date.parse(x.review_due || "") || at + 7 * 864e5) + '">' + cdTxt(Date.parse(x.review_due || "") || at + 7 * 864e5) + "</div>" : "") + '</div><div class="rt">' + esc(x.buyer || "?") + " → " + esc(x.seller || "?") + "</div></div>"; }).join("") + "</div>" : emptyH("ok", "No open disputes", "Nothing waiting for Dentro."))
        + '<h2 style="margin:18px 0 8px">History</h2>' + (j.history.length ? '<div class="lst">' + j.history.map(h => '<div class="card aq" style="cursor:default"><i class="sem g"></i><div class="inf"><b>' + esc(h.item) + '</b><div class="small mut">' + usd(h.price) + " · " + (h.res.to === "split" ? "Split " + h.res.pct + "% to seller" : RESL[h.res.to] || esc(h.res.to)) + '</div></div><div class="rt">' + esc(({ Sides: "Dentro" })[h.res.by] || h.res.by || "") + "<br>" + (h.closed ? fdt(Date.parse(h.closed)) : "") + "</div></div>").join("") + "</div>" : '<div class="small mut">No decisions yet</div>');
      tickCd();
    } else if (AD.tab === "qr_review") {
      const j = await call("/api/admin?view=qr_review", { auth: "need" }); if (stale()) return; const RS = { side_without_luma_id: "This side event has no Luma id in Dentro yet", odd_key: "Unusual check-in key", not_https: "Link isn't https", extra_params: "Link has extra parameters" };
      L.innerHTML = '<div class="small mut" style="margin:10px 0">Side-event QRs the automatic check couldn\'t match. Look at the screenshot: right event and date, name on it, nothing pasted on top. Approve to put it live; reject to remove it. Nobody can see these listings until you approve.</div>'
        + (j.listings.length ? '<div class="lst">' + j.listings.map(x => { const ck = x.qr_check || {}, lu = ck.luma, st = x.seller_stats || {}; return '<div class="card" style="padding:12px"><b>' + esc(x.item) + '</b> · ' + usd(+x.price_usdc) + '<div class="small mut">by ' + esc(x.seller || "?") + (x.seller_blocked ? ' (<b style="color:var(--neg)">blocked</b>)' : "") + " · " + (st.sales || 0) + " sales · " + (st.u || 0) + "👍 " + (st.d || 0) + "👎 · " + fdt(Date.parse(x.created_at)) + '</div><div class="note"><b class="small mut">Why it\'s here</b><br>' + esc(RS[ck.reason] || ck.reason || "—") + '<br><span class="small">QR event: <span class="m">' + esc(x.qr_luma_evt || "?") + "</span>" + (lu ? " · “" + esc(lu.name) + "”" + (lu.start_at ? " · " + esc(fdt(Date.parse(lu.start_at))) : "") + (lu.city ? " · " + esc(lu.city) : "") : " · not found on Luma") + (x.expected_evt ? '<br>Expected: <span class="m">' + esc(x.expected_evt) + "</span>" : "") + " · QR " + (ck.qr_px || "?") + " px</span></div>" + (x.note ? '<div class="small mut" style="margin-top:6px">Seller note: ' + esc(x.note) + "</div>" : "") + '<div id="radQr-' + esc(x.id) + '"></div><div class="acts" style="margin-top:8px"><button class="btn sec" data-radqr="' + esc(x.id) + '">Show screenshot</button><button class="btn" data-radact="approve_listing:' + esc(x.id) + '">Approve</button><button class="btn bad" data-radact="reject_listing:' + esc(x.id) + '">Reject</button></div></div>'; }).join("") + "</div>" : emptyH("ok", "No QRs waiting", "Every listed QR matched its side event automatically."));
    } else if (AD.tab === "reports") {
      const j = await call("/api/admin?view=reports", { auth: "need" }); if (stale()) return;
      L.innerHTML = j.reports.length ? '<div class="lst">' + j.reports.map(r => '<div class="card" style="padding:12px"><b>' + esc(r.target_type) + "</b> · " + esc(r.target_name || r.target_text || r.target_id) + '<div class="small mut">by ' + esc(r.reporter) + " · " + fdt(Date.parse(r.created_at)) + '</div><div class="note">' + esc(r.reason) + '</div><div class="acts" style="margin-top:8px">'
        + (r.target_type === "listing" ? '<button class="btn sec" data-radact="remove_listing:' + esc(r.target_id) + '">Remove listing</button>' : "")
        + (r.target_type === "message" ? '<button class="btn sec" data-radact="delete_message:' + esc(r.target_id) + '">Delete message</button>' : "")
        + (r.target_type === "user" ? '<button class="btn bad" data-radact="block:' + esc(r.target_id) + '">Block user</button>' : r.target_author ? '<button class="btn bad" data-radact="block:' + esc(r.target_author) + '">Block author</button>' : "")
        + (r.target_type === "order" ? '<a class="btn sec" style="text-align:center" href="#admin/' + esc(r.target_id) + '">Open order</a>' : "")
        + '<button class="btn sec" data-radact="report:' + esc(r.id) + ':actioned">Done</button><button class="btn sec" data-radact="report:' + esc(r.id) + ':dismissed">Dismiss</button></div></div>').join("") + "</div>" : emptyH("ok", "No open reports", "");
    } else if (AD.tab === "users") {
      const q = AD.q || "";
      const j = await call("/api/admin?view=users" + (q ? "&q=" + encodeURIComponent(q) : ""), { auth: "need" }); if (stale()) return;
      L.innerHTML = '<div class="chatbar"><input id="radQ" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Search users" placeholder="Search by name or profile id" value="' + esc(q) + '"><button class="btn sec" data-radsearch="1">Search</button></div>' + (j.users.length ? "" : emptyH("search", q ? "No users match" : "No users yet", q ? "Try a name, email or profile id." : "")) + '<div class="lst" style="margin-top:10px">' + j.users.map(x => '<div class="card" style="padding:12px;display:flex;gap:10px;align-items:center"><div style="flex:1;min-width:0"><b>' + esc(x.display_name) + '</b><div class="small mut" style="overflow-wrap:anywhere">' + esc(x.email || "") + " · " + esc(x.solana_address ? short(x.solana_address) : "no wallet") + " · since " + esc(mon(x.created_at)) + (x.blocked_at ? ' · <b style="color:var(--neg)">blocked</b> (' + esc(x.blocked_reason || "") + ")" : "") + "</div></div>"
        + (x.id === S.user.pid ? '<span class="small mut">you</span>' : x.blocked_at ? '<button class="btn sec" data-radact="unblock:' + esc(x.id) + '">Unblock</button>' : '<button class="btn bad" data-radact="block:' + esc(x.id) + '">Block</button>') + "</div>").join("") + "</div>";
    } else if (AD.tab === "transfers" && window.DentroFlows) { await DentroFlows.adminTab(L); // 5-dic flow A (flows.js; it checks L.dataset.load itself)
    } else {
      const j = await call("/api/admin?view=custody", { auth: "need" }); if (stale()) return;
      L.innerHTML = j.listings.length ? '<div class="lst">' + j.listings.map(x => '<div class="card" style="padding:12px;display:flex;gap:10px;align-items:center"><div style="flex:1"><b>' + esc(x.tier) + " · " + esc((ev(x.event_id) || {}).name || x.event_id) + '</b><div class="small mut">' + usd(+x.price_usdc) + " · " + esc(x.seller || "") + " · " + (x.custody === "check" ? "seller says sent" : x.custody === "review" ? "needs review · " + esc(x.custody_reason || "") + (x.custody_check && x.custody_check.from ? " · from " + esc(x.custody_check.from) + " · dkim " + esc(x.custody_check.dkim || "") : "") : "waiting for the ticket") + (x.custody_email ? " · to " + esc(x.custody_email) : "") + '</div></div>' + (x.custody === "review" && x.custody_check && x.custody_check.flow === "upload" ? '<button class="btn sec" data-cfile="' + esc(x.id) + '">File</button>' : "") + '<button class="btn" data-radact="custody_held:' + esc(x.id) + '">' + (x.custody_check && x.custody_check.flow === "upload" ? "Looks right · list it" : "Ticket received") + '</button></div>').join("") + "</div>" : emptyH("ok", "No tickets waiting", "");
    }
  } catch (e) { if (stale()) return; L.innerHTML = emptyH("alert", "Couldn't load", esc(emsg(e)) + " · check your connection and try again.", '<button class="btn sec" data-radtab="' + esc(AD.tab) + '">Try again</button>'); } // #40
}
async function adminDispute(id) {
  const B = $("admBody");
  // 12-dic (Vacas): opening a case without the queue cached says «Loading…»; if you go back to the queue (or another case) meanwhile, this one doesn't paint over it
  if (!AD.data.disputes) { const here = () => location.hash === "#admin/" + id;
    B.innerHTML = '<a href="#admin" class="back"><i class=i-left></i>Queue</a><div class="small mut" style="margin-top:14px" aria-busy="true"><i class="i-spin"></i> Loading this case…</div>';
    try { const j = await call("/api/admin?view=disputes", { auth: "need" }); AD.data.disputes = j.disputes; if (!here()) return; } catch (e) { if (!here()) return; B.innerHTML = '<a href="#admin" class="back"><i class=i-left></i>Queue</a>' + emptyH("alert", "Couldn't load this case", esc(emsg(e)) + " · check your connection and try again.", '<button class="btn sec" data-radcase="' + esc(id) + '">Try again</button>'); return; } }
  const x = AD.data.disputes.find(d => d.id === id); if (!x) { B.innerHTML = '<a href="#admin" class="back"><i class=i-left></i>Queue</a>' + emptyH("ok", "Case not in the queue", "It was resolved or closed already.", '<a class="btn sec" href="#admin">Back to the queue</a>'); return; }
  const at = Date.parse(x.dispute_at || x.issue_at) || Date.now(), p = +x.price_usdc, sm = semOf(at);
  let h = '<a href="#admin" class="back"><i class=i-left></i>Queue</a><h1 style="margin:14px 0 2px">' + esc(x.item) + '</h1><div class="small mut">' + usd(p) + " + fees · " + esc(x.dispute_reason || "No dispute opened yet") + "</div>";
  if (x.state === "dispute") h += '<div class="lock dis" style="margin-top:12px"><i class="sem ' + sm[0] + '"></i><span><b>' + sm[1] + "</b> · opened " + fdt(at) + ' · decide by ' + fdt(Date.parse(x.review_due || "") || at + 7 * 864e5) + ' · <span class="cd" data-cd="' + (Date.parse(x.review_due || "") || at + 7 * 864e5) + '">' + cdTxt(Date.parse(x.review_due || "") || at + 7 * 864e5) + '</span><br><span class="small mut">On-chain safety net: full refund to the buyer from ' + fdt((Date.parse(x.issue_at || x.dispute_at) || at) + D30) + "</span></span></div>"; // the 30 days run from the on-chain freeze ("QR didn't work")
  h += '<div class="row" style="margin-top:10px"><span>Buyer</span><span>' + esc(x.buyer) + '</span></div><div class="row"><span>Seller</span><span>' + esc(x.seller) + '</span></div><div class="row"><span>Escrowed</span><span class="m">' + usd(p + (+x.fee_buyer_usdc || 0)) + ' ' + NET.usdc + '</span></div>' + (x.escrow_order ? '<div class="row"><span>Escrow</span><a class="m" href="' + exAddr(x.escrow_order) + '" target="_blank" rel="noopener">' + short(x.escrow_order) + " <i class=i-ext></i></a></div>" : "");
  if (x.dispute_detail) h += '<div class="note"><b class="small mut">Buyer says</b><br>' + esc(x.dispute_detail) + "</div>";
  h += '<h2>Chat</h2><div class="thread" style="min-height:0">' + (x.chat.length ? x.chat.map(m => '<div class="msg ' + (m.who === "sides" ? "me" : m.who === "sys" ? "sys" : "them") + '">' + (m.who === "sys" ? "" : '<span class="amsg" style="color:' + (m.who === "b" ? "#93c5fd" : m.who === "s" ? "#fcd34d" : "#e9d5ff") + '">' + ({ b: "Buyer", s: "Seller", sides: "Dentro" }[m.who] || "Other") + "</span>") + esc(m.body) + "</div>").join("") : '<div class="msg sys">No messages</div>') + "</div>";
  h += '<div class="chatbar" style="margin-top:8px"><input id="radSay" autocomplete="off" enterkeyhint="send" maxlength="1000" placeholder="Message both as Dentro" aria-label="Message as Dentro"><button class="btn" data-radsay="' + esc(x.id) + '">Send</button></div>';
  if (x.state === "dispute") {
    const m = AD.mode, pct = m === "buyer" ? 0 : m === "seller" ? 100 : AD.pct;
    h += '<h2>Decision</h2><div class="adm-res"><div class="seg3">' + [["buyer", "To buyer"], ["seller", "To seller"], ["split", "Split %"]].map(([k, n]) => '<button class="btn sec' + (m === k ? " on" : "") + '" data-radmode="' + k + '" aria-pressed="' + (m === k) + '">' + n + "</button>").join("") + "</div>";
    if (m === "split") h += '<label for="radPct">Seller share · <b id="radPctV">' + AD.pct + '%</b></label><input type="range" id="radPct" min="0" max="100" step="5" value="' + AD.pct + '">';
    if (m) h += '<div id="radPrev">' + admPrevH(split(p, pct)) + '</div><button class="btn" data-radgo="' + esc(x.id) + '">Resolve on-chain · ' + (m === "split" ? pct + "% to seller" : m === "buyer" ? "refund buyer" : "pay seller") + "</button>";
    else h += '<div class="small mut">Pick an outcome. Fees are charged only on the part that goes to the seller (same rule as the escrow).</div>';
    h += "</div>";
  } else h += '<div class="small mut" style="margin-top:10px">No on-chain dispute yet: only the buyer can freeze the escrow ("Ask Dentro to step in"). You can talk to both here.</div>';
  B.innerHTML = h; tickCd();
  if (AD.res === x.id) { B.querySelectorAll(".adm-res button, #radPct").forEach(b => { b.disabled = true; b.setAttribute("aria-busy", "true"); }); const g = B.querySelector("[data-radgo]"); if (g) g.textContent = "Sending to " + NET.name + "…"; } // a redraw (e.g. after "Send") keeps the decision locked
  if (R.adminCase) R.adminCase(x); // v13 (tickets.js): evidence from both sides, QR open log, histories
}
document.addEventListener("input", e => {
  if (e.target.id !== "radPct" || AD.res) return; AD.pct = +e.target.value; const x = (AD.data.disputes || []).find(d => d.id === location.hash.split("/")[1]); if (!x) return;
  $("radPctV").textContent = AD.pct + "%"; $("radPrev").innerHTML = admPrevH(split(+x.price_usdc, AD.pct)); const b = document.querySelector("[data-radgo]"); if (b) b.textContent = "Resolve on-chain · " + AD.pct + "% to seller";
});
const ADB = {}; // 11-dic (Vacas): admin action in flight → a double tap on Done/Approve/Remove sent 2-3 POSTs (error toast after "Done")
async function adminAct(spec) {
  const [a, id, extra] = spec.split(":");
  if (ADB[spec] || ADB[id]) return;
  const body = { action: a };
  if (a === "remove_listing" || a === "custody_held" || a === "approve_listing") body.listing_id = id;
  else if (a === "reject_listing") { body.listing_id = id; const r = prompt("Why is this QR rejected? (admins only)", "not a valid ticket for this side event"); if (r === null) return; body.reason = r.slice(0, 200); }
  else if (a === "delete_message") body.message_id = id;
  else if (a === "block" || a === "unblock") { body.profile_id = id; if (a === "block") { const r = prompt("Reason for blocking (shown to admins only)", "spam / scam"); if (r === null) return; body.reason = r.slice(0, 200); } }
  else if (a === "report") { body.id = id; body.status = extra; }
  const bs = [...document.querySelectorAll("[data-radact]")].filter(x => x.dataset.radact === spec), lb = bs.map(x => x.textContent);
  // 11-dic (Vacas): lock the whole row too, so Approve + Reject (or Done + Dismiss) of the same item can't both be sent
  const sib = [...new Set(bs.flatMap(x => [...(x.closest(".acts") || x.parentNode).querySelectorAll("button")]))].filter(x => !bs.includes(x) && !x.disabled);
  ADB[spec] = ADB[id] = 1; bs.forEach(x => { x.disabled = true; x.setAttribute("aria-busy", "true"); x.textContent = "Working…"; }); sib.forEach(x => { x.disabled = true; });
  // 12-dic (Vacas): if during «Working…» you opened a dispute case, went to the Feedback tab or left Admin, the end repainted the old list over it → only if you're still on that list (coming back to #admin reloads it anyway)
  try { await call("/api/admin", { method: "POST", body, auth: "need" }); toast("<i class=i-ok></i> Done"); if (location.hash === "#admin" && !document.querySelector("[data-fbtab].on")) renderAdmin(null); }
  catch (e) { toast(emsg(e)); bs.forEach((x, i) => { x.disabled = false; x.removeAttribute("aria-busy"); x.textContent = lb[i]; }); sib.forEach(x => { x.disabled = false; }); }
  finally { delete ADB[spec]; delete ADB[id]; }
}

// ---------- clicks ----------
// 11-dic (Vacas): while «Removing…» runs, Change price / Save price / Cancel and the price box of the same listing lock (a PATCH on a listing being deleted gave «Price changed» next to «Listing removed»); lprice.js does the reverse
function rmLock(id, on) {
  document.querySelectorAll('[data-lpopen="' + CSS.escape(id) + '"],[data-lpsave="' + CSS.escape(id) + '"],[data-lpcancel="' + CSS.escape(id) + '"]').forEach(x => { if (on) { if (!x.disabled) { x.disabled = true; x.dataset.rmlk = 1; } } else if (x.dataset.rmlk) { x.disabled = false; delete x.dataset.rmlk; } });
  const i = $("lpIn"); if (i && document.querySelector('[data-lpsave="' + CSS.escape(id) + '"]')) { if (on) { if (!i.readOnly) { i.readOnly = true; i.dataset.rmlk = 1; } } else if (i.dataset.rmlk) { i.readOnly = false; delete i.dataset.rmlk; } }
}
const RCLK = "[data-rsync],[data-rbuy],[data-rpay],[data-faucet],[data-rcancel],[data-rroom],[data-rsend],[data-rdel],[data-rrep],[data-rrepgo],[data-rrml],[data-rcust],[data-rname],[data-runwant],[data-radtab],[data-radm],[data-radact],[data-radsearch],[data-radcase],[data-radsay],[data-radmode],[data-radgo],[data-radqr],[data-rprof],[data-rpull],[data-rbal],[data-rolder],[data-rdm],[data-back]";
document.addEventListener("click", async e => {
  const t = e.target.closest(RCLK); if (!t) return; const d = t.dataset;
  if (d.back) { if (history.length > 1) { e.preventDefault(); history.back(); } return; }
  e.preventDefault(); e.stopPropagation();
  if (d.rsync) { SERR = ""; rerender(); return R.sync(); }
  if (d.rprof) return window.renderProfile(d.rprof);
  if (d.rpull) { const t = $("rthread"); if (t) t.innerHTML = '<div class="msg sys"><i class="i-spin"></i> Loading…</div>'; return pull(true); }
  if (d.rbal) return refreshBal();
  if (d.rolder) return older();
  if (d.rdm) return openDm(d.rdm);
  if (d.radqr) { const box = $("radQr-" + d.radqr); if (!box) return; box.innerHTML = '<div class="small mut" style="margin-top:8px"><i class="i-spin"></i> Loading…</div>';
    try { const j = await call("/api/admin?view=listing_qr&id=" + encodeURIComponent(d.radqr), { auth: "need" }); const ok = u => typeof u === "string" && IMGRE.test(u);
      box.innerHTML = '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">' + (ok(j.screenshot) ? '<figure style="margin:0;flex:1 1 180px"><img src="' + j.screenshot + '" alt="Seller screenshot" style="max-width:100%;border-radius:8px"><figcaption class="small mut">Seller screenshot</figcaption></figure>' : "") + (ok(j.clean) ? '<figure style="margin:0;flex:0 0 140px"><img src="' + j.clean + '" alt="Clean QR" style="width:140px;background:#fff;border-radius:8px"><figcaption class="small mut">What the buyer gets</figcaption></figure>' : "") + "</div>"; }
    catch (er) { box.innerHTML = '<div class="small" style="color:var(--neg)">' + esc(emsg(er)) + "</div>"; }
    return; }
  if (d.rbuy) { if (t.disabled) return; return openBuy(d.rbuy, 1); }
  if (d.rpay) return pay(d.rpay);
  if (d.faucet) return faucet(d.faucet);
  // 11-dic: a double tap on Cancel sent 2 cancels (the 2nd answered bad_state → error toast after "Cancelled"). Locked while it runs.
  // 11-dic (Vacas): while it runs Pay now locks too (it opened the payment of an order being cancelled) and both stay locked across the 20 s refresh (CXL)
  // 12-dic (Vacas): if you left the order during «Cancelling…» (another tab, Back), the end sent you to Market anyway → only if you're still on it
  if (d.rcancel) {
    const id = d.rcancel; if (t.disabled || CXL[id]) return; CXL[id] = 1;
    const lk = on => { const c = $("ordList").querySelector('[data-rcancel="' + CSS.escape(id) + '"]'), bs = c ? [...c.parentElement.querySelectorAll("button")] : []; bs.forEach(x => { x.disabled = on; if (on) x.setAttribute("aria-busy", "true"); else x.removeAttribute("aria-busy"); }); if (c) c.textContent = on ? "Cancelling…" : "Cancel"; };
    lk(true);
    try { await call("/api/orders?action=cancel", { method: "POST", body: { id }, auth: "need" }); await R.sync(); delete CXL[id]; if (location.hash === "#orders/" + id) location.hash = "#market"; toast("Cancelled · nothing was charged"); } catch (er) { delete CXL[id]; lk(false); toast(emsg(er)); } return; }
  if (d.rroom) { closeM(); location.hash = "#chats/" + d.rroom; return; }
  if (d.rsend) return sendMsg(d.rsend);
  if (d.rdel) return; // 10-dic (feedback d77a125f, Redox): chat messages can't be deleted (they are the record of a deal); no Delete button
  if (false) { try { await call("/api/chat?id=" + encodeURIComponent(d.rdel), { method: "DELETE", auth: "need" }); MSGS = MSGS.filter(m => String(m.id) !== d.rdel); drawThread(); toast("Message deleted"); } catch (er) { toast(emsg(er)); } return; }
  if (d.rrep) return openReport(d.rrep);
  if (d.rrepgo) return sendReport(d.rrepgo);
  if (d.rrml) {
    // 9-dic (Vacas): buyers' offers on it have their money locked → say they get cancelled and refunded; refresh the bell after (no stale Accept)
    const IB = window.SidesInbox, ofs = IB && IB.pendingOn ? IB.pendingOn(d.rrml) : [], best = ofs.length ? Math.max.apply(null, ofs.map(o => +o.amount || 0)) : 0;
    const ofTxt = ofs.length ? "\n\n" + (ofs.length === 1 ? "There's 1 pending offer" : "There are " + ofs.length + " pending offers") + " on it (best $" + best.toFixed(2).replace(/\.00$/, "") + "). " + (ofs.length === 1 ? "It's" : "They're") + " cancelled and " + (ofs.length === 1 ? "the buyer gets" : "the buyers get") + " their money back." : "";
    if (t.disabled) return; // 11-dic (Vacas): a second tap while the first DELETE runs → error toast after "Listing removed"
    // 12-dic (Vacas): while «Removing…» ran, ✕, a tap outside, Escape and Back closed the sheet (the removal went on) and when it ended closeM()
    // closed whatever sheet you had opened since. Now the sheet stays until it settles (same lock as «Pay the seller?», relLock).
    if (!confirm("Remove this listing from the market?" + ofTxt)) return;
    const label = t.textContent; t.disabled = true; t.setAttribute("aria-busy", "true"); t.textContent = "Removing…"; rmLock(d.rrml, true); relLock(true);
    try { const j = await call("/api/listings?id=" + encodeURIComponent(d.rrml), { method: "DELETE", auth: "need" }); relLock(false); closeM(); await R.sync(); if (IB && IB.pull) IB.pull(true); toast((j.returned ? "<i class=i-undo></i> Listing removed · your ticket is back in Sales › Returned to you" : "Listing removed") + (ofs.length ? " · " + (ofs.length === 1 ? "offer" : ofs.length + " offers") + " cancelled, money back to the " + (ofs.length === 1 ? "buyer" : "buyers") : "")); } catch (er) { relLock(false); t.disabled = false; t.removeAttribute("aria-busy"); t.textContent = label; rmLock(d.rrml, false); toast(emsg(er)); } return; }
  if (d.rcust) {
    const id = d.rcust, again = () => { if ($("m").classList.contains("on") && $("mBody").dataset.l === id) openCustody(id); };
    if (CBUSY[id] || t.disabled) return; CBUSY[id] = 1; t.disabled = true; // 11-dic (Vacas): a double tap on "I've sent it" ran the check 2-3 times
    const label = t.textContent, sim = NET.custodySim && d.rsim; if (!sim) { t.textContent = "Checking…"; t.setAttribute("aria-busy", "true"); } // 11-dic (Vacas): without the test-app sample it only greyed out
    try {
      if (NET.custodySim && d.rsim) { // test app: a sample transfer email through the server's real custody pipeline
        CSIM[id] = 1; again();
        const j = await call("/api/listings?custody_sim=1", { method: "POST", body: { id, scenario: d.rsim }, auth: "need" });
        delete CSIM[id]; await R.sync(); again();
        toast(j.verdict === "claim" ? "<i class=i-ok></i> Sample transfer received · Dentro accepted it · listed" : j.verdict === "held" ? "<i class=i-ok></i> Sample ticket received · listed automatically" : j.verdict === "review" ? "Sample email checked · not listed: " + esc(CREASON[j.reason] || j.reason || "") : "Sample email: " + esc(j.verdict + (j.reason ? " · " + j.reason : "")));
        return;
      }
      if (NET.custodyAuto) { // automatic custody: "I've sent it" only checks again
        await R.sync(); again(); const l = S.listings.find(x => x.id === id);
        toast(l && l.custody === "held" ? "<i class=i-ok></i> Ticket received · it's live" : l && l.custody === "review" ? "We got an email · it needs review" : "Not here yet · we'll list it as soon as it arrives");
        return;
      }
      await call("/api/listings?id=" + encodeURIComponent(id), { method: "PATCH", body: { custody: "check" }, auth: "need" });
      await R.sync(); again(); toast("Thanks · Dentro will check it");
    } catch (er) { delete CSIM[id]; again(); toast(er.message === "no_held_sample_yet" ? "First get one listing live with a valid sample, then try Duplicate on another listing" : emsg(er)); }
    finally { delete CBUSY[id]; t.disabled = false; if (!sim) { t.textContent = label; t.removeAttribute("aria-busy"); } }
    return;
  }
  if (d.rname) { if (t.disabled) return; const v = nameClean($("rName").value), why = nameErr(v); if (why) { nameMsg(why, true); return; } nameLock(t, true); try { const j = await call("/api/me", { method: "PATCH", body: { display_name: v }, auth: "need" }); NBUSY = 0; relLock(false); S.user.rawName = j.profile.display_name; S.user.name = esc(j.profile.display_name); save(); renderTop(); openAccount(); nameMsg("<i class=i-ok></i> Name saved", false); toast("Name saved"); } catch (er) { nameMsg(er.message === "bad_display_name" ? esc(nameErr(v) || "That name can't be used · try another") : esc(emsg(er)), true); nameLock(t, false); } return; } // 11-dic: Save locks while it runs, so a double tap (or Enter + tap) sends one PATCH
  // 12-dic (Vacas): ✕, a tap outside, Escape and Android Back closed the sheet mid-«Leaving…» and openSide() then reopened it by itself on top of
  // whatever you were doing. Now the sheet stays until it settles (same lock as «Notify me» / «Pay the seller?», relLock).
  if (d.runwant) { if (t.disabled) return; const [e1, s1] = d.runwant.split(":"); t.disabled = true; t.setAttribute("aria-busy", "true"); t.textContent = "Leaving…"; relLock(true); try { await call("/api/social", { method: "POST", body: { action: "unwant", event_id: e1, side_id: s1 }, auth: "need" }); relLock(false); delete S.want[s1]; save(); await loadWL(e1); if (sideOn(e1, s1)) { openSide._same = 1; openSide(e1, s1); openSide._same = 0; } toast("Removed from the list"); } catch (er) { relLock(false); t.disabled = false; t.removeAttribute("aria-busy"); t.textContent = "Leave the list"; toast(emsg(er)); } return; }
  if (d.radtab) { AD.tab = d.radtab; renderAdmin(null); return; }
  if (d.radcase) { renderAdmin(d.radcase); return; }
  if (d.radm) { AD.mode = null; AD.pct = 50; location.hash = "#admin/" + d.radm; return; }
  if (d.radact) return adminAct(d.radact);
  if (d.radsearch) { AD.q = ($("radQ").value || "").trim(); adminTab(); return; }
  if (d.radsay) { if (t.disabled) return; const v = ($("radSay").value || "").trim(); if (!v) return; t.disabled = true; t.textContent = "Sending…"; try { await call("/api/admin", { method: "POST", body: { action: "say", order_id: d.radsay, body: v }, auth: "need" }); AD.data.disputes = null; if (location.hash === "#admin/" + d.radsay) adminDispute(d.radsay); else if (location.hash === "#admin") renderAdmin(null); } catch (er) { t.disabled = false; t.textContent = "Send"; toast(emsg(er)); } return; }
  if (d.radmode) { if (AD.res) return; AD.mode = d.radmode; adminDispute(location.hash.split("/")[1]); return; }
  if (d.radgo) { if (AD.res) return; const pct = AD.mode === "buyer" ? 0 : AD.mode === "seller" ? 100 : AD.pct; if (!confirm("Resolve on-chain: " + pct + "% to the seller? This can't be undone.")) return; const label = t.textContent;
    // 11-dic (Vacas): while the decision was on its way, tapping To buyer/To seller/Split redrew the panel with a NEW live "Resolve" button
    // (and the slider moved AD.pct) → a 2nd on-chain resolve with another %. The whole decision box locks until it settles.
    const lockRes = on => { AD.res = on ? d.radgo : null; document.querySelectorAll(".adm-res button, #radPct").forEach(x => { x.disabled = on; if (on) x.setAttribute("aria-busy", "true"); else x.removeAttribute("aria-busy"); }); };
    lockRes(true); t.textContent = "Sending to " + NET.name + "…";
    // The chain can take longer than the page is willing to stare at "Sending". After 22 s, look the case up:
    // if it already left the queue, say so; if not, put the button back so it never sits on Sending with no answer.
    let settled = false;
    // 12-dic (Vacas): if you left the case while it was sending (another tab, Back), the end sent you to #admin anyway (and the queue you went back to kept the old case)
    const done = (msg) => { if (settled) return; settled = true; AD.res = null; toast(msg); AD.data.disputes = null; AD.mode = null; if (location.hash === "#admin/" + d.radgo) location.hash = "#admin"; else if (location.hash === "#admin") renderAdmin(null); };
    const giveUp = async (why) => {
      if (settled) return;
      try { const list = (await call("/api/admin?view=disputes", { auth: "need" })).disputes || []; if (!list.some(x => x.id === d.radgo)) return done("<i class=i-ok></i> Resolved"); }
      catch (_) {}
      if (settled) return; settled = true; lockRes(false); (document.querySelector("[data-radgo]") || t).textContent = label; toast(why);
    };
    const timer = setTimeout(() => giveUp("No confirmation yet. Check History before sending the decision again."), 22000);
    try { const j = await call("/api/admin", { method: "POST", body: { action: "resolve", order_id: d.radgo, seller_pct: pct }, auth: "need" }); clearTimeout(timer); done(j.confirming ? "Sent · confirming on-chain (the case moves to History once confirmed)" : "<i class=i-ok></i> Resolved · " + j.state); }
    catch (er) { clearTimeout(timer); if (!settled) { settled = true; lockRes(false); (document.querySelector("[data-radgo]") || t).textContent = label; toast(emsg(er)); } }
    return; }
}, true);
// Intercepts of the original app clicks (return true = handled here)
R.click = (d, t, e) => {
  if (!S.real) return false;
  if (d.logout) { privyOut(); R.leave("Signed out", true); return true; }
  if (d.acct) { if (S.user) { openAccount(); return true; } return false; }
  if (d.offer || d.offgo || d.ctr) { toast("Offers aren't in the beta yet · tap Buy"); return true; }
  if (d.link) { toast("Coming soon"); return true; }
  if (d.report) { const k = location.hash.split("/")[1]; if (k && k.startsWith("u:")) openReport("user:" + k.slice(2)); return true; }
  if (d.buy || d.pay) { const id = d.buy || d.pay; const l = S.listings.find(x => x.id === id); if (l && l.real) { if (!S.user) return false; openBuy(id, d.pay ? 1 : 0); return true; } return false; }
  if (d.confirm || d.topup) return true;
  if (d.lc) { const l = S.listings.find(x => x.id === d.lc); if (l && l.real) { l.kind === "qr" ? openListing(l.id) : openCustody(l.id); return true; } return false; }
  if (d.cust) return true;
  if (d.act) { const o = S.orders.find(x => x.id === CURO); if (!o || !o.real) return false;
    if (d.act === "ask") { o.state = "ask"; save(); openOrder(o.id); return true; }
    if (d.act === "released") { confirmFlow(o); return true; }
    if (d.act === "issue") { issueFlow(o); return true; } return true; }
  if (d.act2) { const o = S.orders.find(x => x.id === $("chatsBody").dataset.cur); if (!o || !o.real) return false; if (d.act2 === "released" && o.buyer === ME) confirmFlow(o); return true; }
  if (d.askx) { const o = S.orders.find(x => x.id === d.askx); if (o && o.real && o.buyer !== ME) { openReport("order:" + o.id); return true; } return false; }
  if (d.rsgo) { const o = S.orders.find(x => x.id === d.rsgo); if (!o || !o.real) return false; if (RS === null) return true; disputeFlow(o, REASONS[RS], ($("rsTxt").value || "").trim().slice(0, 1000)); return true; }
  if (d.rate) { const o = S.orders.find(x => x.id === CURO); if (!o || !o.real || !TH) return !!(o && o.real);
    // 11-dic: a double tap sent 2 ratings and the 2nd answered «You already rated this order». The button locks while it sends.
    // 12-dic (Vacas): if you left the order during «Sending…» (another tab, Back), openOrder() at the end pulled you back to it → only redraw if you're still there
    const rb = $("rateGo"); if (rb && rb.dataset.busy) return true; if (rb) { rb.dataset.busy = 1; rb.textContent = "Sending…"; } rateLock(rb, true);
    const th = TH; call("/api/social", { method: "POST", body: { action: "review", order_id: o.id, thumbs: th }, auth: "need" }).then(() => { rateLock(rb, false); o.rated = th; TH = null; save(); R.sync(); if (location.hash === "#orders/" + o.id) openOrder(o.id); toast("Thanks for rating"); }).catch(er => { toast(emsg(er)); rateLock(rb, false); if (rb) { delete rb.dataset.busy; rb.disabled = false; rb.textContent = "Send rating"; } }); return true; }
  if (d.wantgo) { const [e1, s1] = $("mBody").dataset.s.split("|"); const tg = NT.tg ? ($("ntTg").value || "").trim() : "";
    // 11-dic: «ab» or «ana!» only showed a toast «Enter your Telegram @» → now the field says what is wrong, like the email fields.
    if (NT.tg && !/^@?\w{4,32}$/.test(tg)) { tgBad(tg); return true; }
    // 11-dic: the email box is your account email (the server ignores anything typed). With no email on the account, Email alone would sign you up for nothing.
    if (NT.mail && !NT.tg && !(S.user && S.user.email)) { const h = $("ntMailH"); if (h) { h.setAttribute("role", "alert"); h.style.color = "#f87171"; h.textContent = "Your account has no email · pick Telegram instead"; } return true; }
    // 11-dic (Vacas): while it saved, tapping Email/Telegram redrew the box with a NEW live Notify me (2nd POST) and dropped the @ being sent → all locked (WANTB)
    // 12-dic (Vacas): ✕, a tap outside, Escape and Android Back closed the sheet mid-save and openSide() then reopened it by itself on top of
    // whatever you were doing; a failure was only a toast. Now the sheet stays until it settles (same lock as «Pay the seller?», relLock).
    // 12-dic (Vacas, #486): if the sheet redrew during «Saving…» (loadWL on open) the @ box came back empty and stayed empty after an error → keep it in NT.tv (app.js paints it)
    if (WANTB[s1]) return true; const mail = !!NT.mail; if (NT.tg) NT.tv = tg; WANTB[s1] = 1; wantLock(s1, true); relLock(true);
    call("/api/social", { method: "POST", body: { action: "want", event_id: e1, side_id: s1, email: mail, telegram: tg || null }, auth: "need" })
      .then(async () => { delete WANTB[s1]; relLock(false); S.want[s1] = { mail: mail ? "account" : "", tg }; wantOpen = null; NT.tv = null; save(); await loadWL(e1); if (sideOn(e1, s1)) { openSide._same = 1; openSide(e1, s1); openSide._same = 0; } toast("<i class=i-bell></i> You're on the list"); }).catch(er => { delete WANTB[s1]; relLock(false); wantLock(s1, false); const i = $("ntTg"); if (i && tg && !i.value) i.value = tg; toast(emsg(er)); });
    return true; }
  return false;
};
const WANTB = {}; // side id → Notify me in flight; the box (Email/Telegram chips, @, button) stays locked, also if openSide redraws it
function wantLock(sid, on) {
  const b = $("mBody"); if (!b || (b.dataset.s || "").split("|")[1] !== sid) return;
  b.querySelectorAll("#ntf>[data-nt]").forEach(x => { if (on) { x.setAttribute("aria-disabled", "true"); x.style.pointerEvents = "none"; } else { x.removeAttribute("aria-disabled"); x.style.pointerEvents = ""; } });
  const i = $("ntTg"); if (i) i.readOnly = on;
  const w = b.querySelector("[data-wantgo]"); if (w) { w.disabled = on; if (on) { w.dataset.busy = 1; w.setAttribute("aria-busy", "true"); w.textContent = "Saving…"; } else { delete w.dataset.busy; w.removeAttribute("aria-busy"); w.textContent = "Notify me"; } }
}
document.addEventListener("click", e => { const t = e.target.closest && e.target.closest("#ntf>[data-nt]"), b = $("mBody"); if (t && b && WANTB[(b.dataset.s || "").split("|")[1]]) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
function tgBad(tg) {
  const i = $("ntTg"); if (!i) return toast("Enter your Telegram @");
  let e = $("ntTgErr"); if (!e) { e = document.createElement("div"); e.id = "ntTgErr"; e.className = "small"; e.setAttribute("role", "alert"); e.style.cssText = "color:#f87171;margin-top:6px;white-space:normal"; i.after(e); }
  e.textContent = tg ? "Use your Telegram @: 4–32 letters, numbers or _" : "Enter your Telegram @";
  i.setAttribute("aria-invalid", "true"); i.setAttribute("aria-describedby", "ntTgErr"); i.focus();
}
document.addEventListener("input", e => { const t = e.target; if (t && t.id === "ntTg" && t.getAttribute("aria-invalid") === "true") { t.removeAttribute("aria-invalid"); const x = $("ntTgErr"); if (x) x.textContent = ""; } });
R.afterRoute = h => {
  if (h !== "chats") stopPoll();
  if (S.real) banner();
};

// 9-dic (QA humana M1): the top-bar balance is the real one. It used to be read only when you opened the account sheet, so after an
// offer, a withdrawal, a purchase or a reload it kept an old number. Now: after every sync (load, return to the tab, every 20 s on the
// market), right after any money action (R.balSoon: now + 4 s for the RPC to catch up) and when your offers change. Throttled to one
// /api/wallet read per 8 s unless forced. Money locked in your own pending offers (inbox.js) shows under the balance so it adds up.
let BALAT = 0, BALSQ = 0;
function lockedSum() { try { return window.DentroOffers ? +DentroOffers.locked() || 0 : 0; } catch (_) { return 0; } }
function paintLocked() { const el = $("rLocked"); if (!el) return; const lk = lockedSum(); el.innerHTML = lk > 0 ? "<i class=i-lock></i> + " + usd(lk) + " locked in your offers · it comes back if the seller doesn't accept" : ""; }
R.paintLocked = paintLocked;
R.bal = force => {
  if (!S.real || !S.user) return Promise.resolve();
  if (!force && Date.now() - BALAT < 8000) return Promise.resolve();
  BALAT = Date.now(); const seq = ++BALSQ;
  return call("/api/wallet", { auth: "need" }).then(w => { if (seq !== BALSQ || !S.user) return; S.user.bal = w.usdc; save(); renderTop(); const b = $("rBal"); if (b) b.innerHTML = usd(w.usdc) + ' <span class="small mut">' + NET.usdc + "</span>"; paintLocked(); }).catch(() => {});
};
R.balSoon = () => { R.bal(true); setTimeout(() => R.bal(true), 4000); };
{ const sync0 = R.sync; R.sync = () => { const p = sync0(); Promise.resolve(p).then(() => R.bal(), () => {}); return p; }; }
css.textContent += ".acct .bal2{display:inline-flex;flex-direction:column;line-height:1.05;align-items:flex-start}.acct .bal2 small{font-size:10px;font-weight:600;color:var(--mut);display:inline-flex;gap:2px;align-items:center}.acct .bal2 small i{width:10px;height:10px}";

// 9-dic (QA humana M7): the display name says why it can't be saved, next to the field, and counts the characters
// 16-dic (Vacas): same rule as the API (api/_auth.js text + api/_names.js): invisible characters don't count, and «user-…» is the automatic name,
// so «user-abc12» or «A» + a zero-width space went out and came back as «2–32 characters» with no hint why
const nameClean = v => String(v || "").replace(/\s+/g, " ").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "").trim();
function nameErr(v) { v = nameClean(v); if (/^user-[a-z0-9]{1,12}$/i.test(v)) return "Pick your own name · «user-…» is the automatic one"; if (v.length < 2) return "Type at least 2 characters"; if (v.length > 32) return "32 characters at most"; const bad = v.match(/[<>"'\x60&]/); if (bad) return "“" + bad[0] + "” isn't allowed in names"; return ""; }
// 11-dic (Vacas): typing while "Saving…" ran made the input handler re-enable Save (2nd PATCH) and the new text was lost on redraw → field read-only + aria-busy until it settles
let NBUSY = 0;
// 12-dic (Vacas): while «Saving…» ran, ✕, a tap outside, Escape and Android Back closed the Account sheet; when the name was saved openAccount() opened it again by
// itself, and if it failed the reason was only a toast. Now the sheet stays until it settles (same lock as «Pay the seller?», relLock).
function nameLock(b, on) { NBUSY = on ? 1 : 0; relLock(on); const i = $("rName"); if (i) { i.readOnly = on; if (on) i.setAttribute("aria-busy", "true"); else i.removeAttribute("aria-busy"); } b.disabled = on; b.textContent = on ? "Saving…" : "Save"; if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy"); }
function nameMsg(h, bad) { const x = $("rNameHelp"); if (!x) return toast(h); x.innerHTML = h; x.style.color = bad ? "#f87171" : ""; x.setAttribute("role", bad ? "alert" : "status"); }
document.addEventListener("input", e => { if (!e.target || e.target.id !== "rName") return; const v = e.target.value, why = nameErr(v), x = $("rNameHelp"), b = document.querySelector("[data-rname]"); if (NBUSY) return; e.target.classList.toggle("bad", !!why); e.target.setAttribute("aria-invalid", why ? "true" : "false"); if (b) b.disabled = !!why; if (x) { x.style.color = ""; x.removeAttribute("role"); x.innerHTML = "2–32 characters · " + '<span id="rNameN">' + nameClean(v).length + "</span>/32" + (why ? '<div class="nbad" role="alert">' + esc(why) + "</div>" : ""); } });
// 10-dic (feedback 88e8d976, Redox): the hint only says 2–32 characters; a forbidden character turns the name red, Save is off and the reason shows below
css.textContent += "#rName.bad{border-color:#f87171!important;color:#f87171;box-shadow:0 0 0 1px #f87171}.nbad{color:#f87171;margin-top:2px;font-weight:600}[data-rname]:disabled{opacity:.45;cursor:not-allowed}";

// ---------- start ----------
setInterval(() => { if (S.real && S.user && document.visibilityState === "visible" && !BUSY && /^#(market|orders|map|u)?/.test(location.hash || "#market") && !location.hash.startsWith("#chats") && !location.hash.startsWith("#admin")) R.sync(); }, 20000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.real && S.user) R.sync(); });
banner();
if (S.real && S.user) { renderTop(); route(); R.sync(); }
else if (S.real && !S.user) R.leave();
else if (/^#u\/u:/.test(location.hash)) route(); // #72: app.js routed before this file loaded
})();
