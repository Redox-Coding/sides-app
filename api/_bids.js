// 13-dic (Redox, dentro-seeker#18) Collection bids, OpenSea-style: "I'll pay $X for any <tier> ticket of <event>".
// Test app only (same switch as offers: SIDES_INBOX=1 + devnet escrow) and schema_v28_bids.sql (test DB). Without the table
// every call answers bids_unavailable and nothing else changes.
// ONLY for events whose main ticket is on Luma with ticket transfer on (catalog LUMA_MAIN transfer:true): there Dentro holds the
// ticket (custody "held", flow "platform") and hands it to the buyer itself, so a bid can't be gamed with a QR nobody can check.
// Everything else (side-event QRs, events not on Luma or without transfer) keeps the per-listing offers (api/_offers.js).
// Why no money is locked: the escrow writes the SELLER into the order when the buyer pays (create_offer/create_order), and a
// collection bid has no seller yet. Locking it would need a program change, so a bid is an INTENT:
//   place    the buyer bids (balance checked now, nothing locked). Sellers with a matching listing are told in the bell.
//   accept   a seller with a matching listing (held by Dentro) accepts: the listing is held for that buyer for PAY_S (30 min) at
//            the bid price; only that buyer can buy it (api/orders.js) and the purchase is a normal escrow order.
//   filled   the buyer paid in time (orders.js finalize)  ·  lapsed  they didn't (sweep): listing back on sale, and after
//            LAPSE_MAX lapses in 30 days the buyer can't place bids. cancel / expiry (7 days, never past the event) close it.
const A = require("./_auth");
const C = require("./_catalog");
const X = require("./_chain");
const NET = require("./_net");
const I = () => require("./_inbox");
const nowIso = () => new Date().toISOString();
const r2 = n => Math.round(n * 100) / 100;
const usd = n => "$" + (Math.round(+n * 100) % 100 ? (+n).toFixed(2) : String(Math.round(+n)));
const BCOLS = "id,event_id,tier,buyer_id,amount_usdc,status,created_at,expires_at,listing_id,seller_id,accepted_at,pay_until,order_id";
const LCOLS = "id,seller_id,status,price_usdc,event_id,kind,tier,custody,custody_flow,luma_evt,luma_transfer,collateral_usdc,reserved_until,draft";
const LIVE = "paid,issue,dispute,released";
const LAPSE_MAX = 2, MAX_ACTIVE = 10;
const env = k => Number(process.env[k]);
const PAY_S = () => { const s = env("SIDES_BID_PAY_S"); return Number.isFinite(s) && s >= 120 && s <= 86400 ? Math.floor(s) : 1800; };
const one = async q => ((await A.sb(q)) || [])[0] || null;
async function patch(q, body) { const r = await A.sb(q, { method: "PATCH", body, headers: { prefer: "return=representation" } }); return (r || [])[0] || null; }

function on() { const n = NET.net(); return !!(n.inbox && n.escrow && !n.main); }
let HAS = null; // schema_v26 present? (cached once known)
async function ready() {
  if (!on()) return false;
  if (HAS !== null) return HAS;
  try { await A.sb("bids?select=id&limit=1"); HAS = true; } catch (e) { if (e.message !== "db_error") return false; HAS = false; }
  return HAS;
}
async function gate() { if (!(await ready())) throw A.err("bids_unavailable", 404); }
// event-level rule: main ticket on Luma (catalog, not a sample) with transfer on
function eventAllowed(eid) { const k = C.lumaFor(eid, "transfer"); return !!(k && k.transfer && !k.sample); }
// listing-level rule: a main ticket of that event, held by Dentro through the Luma transfer, published, same Luma event
function listingFits(l, bid) {
  if (!l || l.kind !== "transfer" || l.status !== "active" || l.draft || l.custody !== "held" || l.custody_flow !== "platform") return false;
  if (!eventAllowed(l.event_id) || l.luma_transfer === false) return false;
  if (l.luma_evt && l.luma_evt !== C.lumaFor(l.event_id, "transfer").evt) return false;
  if (l.reserved_until && Date.parse(l.reserved_until) > Date.now()) return false;
  return !bid || (bid.event_id === l.event_id && bid.tier === l.tier && +bid.amount_usdc >= (+l.collateral_usdc || 0));
}
const view = (b, who) => Object.assign({ id: b.id, event_id: b.event_id, tier: b.tier, amount: +b.amount_usdc, status: b.status, created_at: b.created_at, expires_at: b.expires_at,
  listing: b.listing_id || null, pay_until: b.pay_until || null, order: b.order_id || null }, who ? { bidder: who } : {});

// ---------------------------------------------------------------- the buyer bids / cancels
async function place(profile, b) {
  await gate();
  const eid = String(b.event_id || ""), tier = String(b.tier || ""), e = C.ev(eid);
  if (!e) throw A.err("bad_event", 400);
  if (!e.tiers.includes(tier)) throw A.err("bad_tier", 400);
  if (!eventAllowed(eid)) throw A.err("bids_not_allowed", 409); // QR / not Luma / no transfer: make an offer on a listing
  const a = r2(Number(b.amount));
  if (!Number.isFinite(a) || a < 1 || a > 10000) throw A.err("bad_amount", 400);
  const n = NET.net(); if (n.maxOrder > 0 && a > n.maxOrder) throw Object.assign(A.err("over_order_limit", 409), { max: n.maxOrder });
  const w = profile.solana_address; if (!w || !X.isAddr(w)) throw A.err("no_wallet", 409);
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  if (((await A.sb("bids?buyer_id=eq." + profile.id + "&status=eq.lapsed&accepted_at=gt." + since + "&select=id&limit=" + LAPSE_MAX)) || []).length >= LAPSE_MAX) throw A.err("bids_blocked", 409);
  const act = (await A.sb("bids?buyer_id=eq." + profile.id + "&status=in.(active,accepted)&select=id,event_id,tier&limit=" + (MAX_ACTIVE + 1))) || [];
  if (act.some(x => x.event_id === eid && x.tier === tier)) throw A.err("bid_exists", 409); // one per tier: cancel to change it
  if (act.length >= MAX_ACTIVE) throw A.err("too_many_bids", 409);
  await A.limit("u:" + profile.id + ":bids", 30, 3600);
  // nothing is locked, but a bid the wallet can't pay is noise: it must hold the full price now (price + buyer fee + network charge)
  const cfg = await X.config(); if (cfg.paused) throw A.err("payments_paused", 503);
  const tot = Math.round((a + Number(X.units(a) * BigInt(cfg.buyerFeeBps) / 10000n) / 1e6 + (n.networkFee || 0)) * 1e6) / 1e6;
  const bal = await X.balances(w);
  if (bal.usdc + 1e-9 < tot) { const er = A.err("insufficient_funds", 402); er.need = tot; er.have = bal.usdc; throw er; }
  const end = C.refEnd(eid, "transfer"), days = [1, 3, 7, 30].includes(+b.days) ? +b.days : 7;
  const exp = Math.min(Date.now() + days * 864e5, end - 36e5); // never past the event (minus 1 h)
  if (!(exp > Date.now() + 6e5)) throw A.err("event_over", 409);
  let row;
  try { row = (await A.sb("bids?select=" + BCOLS, { method: "POST", headers: { prefer: "return=representation" }, body: { event_id: eid, tier, buyer_id: profile.id, amount_usdc: a, status: "active", expires_at: new Date(exp).toISOString() } }))[0]; }
  catch (er) { if (er.code === 409) throw A.err("bid_exists", 409); throw er; }
  // the sellers who could accept it right now hear about it (at most 20, one bell line each)
  const ls = ((await A.sb("listings?event_id=eq." + eid + "&tier=eq." + encodeURIComponent(tier) + "&kind=eq.transfer&status=eq.active&select=" + LCOLS + "&limit=40").catch(() => [])) || []).filter(l => l.seller_id !== profile.id && listingFits(l, row));
  for (const l of ls.slice(0, 20)) await I().notify(l.seller_id, "info", "New bid " + usd(a) + " · " + tier, "Someone bids " + usd(a) + " for any " + tier + " ticket of " + e.name + ". Accept it on your listing to sell now.", "l:" + l.id, "bid:" + row.id);
  return { bid: view(row) };
}
async function cancel(profile, id) {
  await gate();
  if (!A.UUID.test(String(id || ""))) throw A.err("bad_id", 400);
  const b = await one("bids?id=eq." + id + "&buyer_id=eq." + profile.id + "&select=" + BCOLS);
  if (!b) throw A.err("not_found", 404);
  if (b.status === "active") { const u = await patch("bids?id=eq." + id + "&status=eq.active&select=" + BCOLS, { status: "cancelled", closed_at: nowIso() }); if (u) return { bid: view(u) }; }
  if (b.status === "accepted") { const u = await lapse(b, "buyer"); if (u) return { bid: view(u) }; } // backing out after a seller accepted counts as a lapse
  throw A.err("bid_closed", 409);
}

// ---------------------------------------------------------------- a seller accepts with one of their listings
async function accept(profile, bidId, listingId) {
  await gate();
  if (!A.UUID.test(String(bidId || "")) || !A.UUID.test(String(listingId || ""))) throw A.err("bad_id", 400);
  const l = await one("listings?id=eq." + listingId + "&seller_id=eq." + profile.id + "&select=" + LCOLS);
  if (!l) throw A.err("not_found", 404);
  const b = await one("bids?id=eq." + bidId + "&select=" + BCOLS);
  if (!b || b.status !== "active" || Date.parse(b.expires_at) <= Date.now()) throw A.err("bid_closed", 409);
  if (b.buyer_id === profile.id) throw A.err("own_bid", 409);
  if (!listingFits(l, b)) throw A.err("bid_not_for_listing", 409);
  const buyer = await one("profiles?id=eq." + b.buyer_id + "&select=id,display_name,blocked_at,solana_address");
  if (!buyer || buyer.blocked_at || !buyer.solana_address) throw A.err("bid_closed", 409);
  const busy = (await A.sb("orders?listing_id=eq." + l.id + "&state=in.(pending," + LIVE + ")&select=id,state,pending_until")) || [];
  if (busy.some(o => o.state !== "pending" || (o.pending_until && Date.parse(o.pending_until) > Date.now()))) throw A.err("listing_unavailable", 409);
  const until = new Date(Date.now() + PAY_S() * 1000).toISOString();
  const u = await patch("bids?id=eq." + b.id + "&status=eq.active&select=" + BCOLS, { status: "accepted", listing_id: l.id, seller_id: profile.id, accepted_at: nowIso(), pay_until: until });
  if (!u) throw A.err("bid_closed", 409); // another seller was faster
  const held = await patch("listings?id=eq." + l.id + "&status=eq.active&select=id", { status: "reserved", reserved_until: until, updated_at: nowIso() });
  if (!held) { await A.sb("bids?id=eq." + b.id + "&status=eq.accepted", { method: "PATCH", body: { status: "active", listing_id: null, seller_id: null, accepted_at: null, pay_until: null } }).catch(() => null); throw A.err("listing_unavailable", 409); }
  const mins = Math.round(PAY_S() / 60);
  await I().notify(b.buyer_id, "info", "Bid accepted · pay within " + mins + " min · " + b.tier, "A seller accepted your " + usd(b.amount_usdc) + " bid for " + C.itemName(l) + ". Open the listing and buy it at your price before it goes back on sale.", "l:" + l.id, "bid:" + b.id);
  return { bid: view(u), listing: { id: l.id, reserved_until: until } };
}

// ---------------------------------------------------------------- hooks for api/orders.js
// The accepted bid holding this listing right now (only its buyer may buy it, at the bid price), or null.
async function holdOn(listingId) {
  if (!(await ready())) return null;
  return one("bids?listing_id=eq." + listingId + "&status=eq.accepted&pay_until=gt." + nowIso() + "&select=" + BCOLS + "&limit=1");
}
async function onOrder(bid, orderId) { if (bid) await A.sb("bids?id=eq." + bid.id + "&status=eq.accepted", { method: "PATCH", body: { order_id: orderId } }).catch(() => null); }
async function onPaid(o) {
  if (!(await ready())) return;
  await A.sb("bids?listing_id=eq." + o.listing_id + "&buyer_id=eq." + o.buyer_id + "&status=eq.accepted", { method: "PATCH", body: { status: "filled", order_id: o.id, closed_at: nowIso() } }).catch(() => null);
}
// the buyer didn't pay in time (or backed out): listing back on sale, both told
async function lapse(b, why) {
  const u = await patch("bids?id=eq." + b.id + "&status=eq.accepted&select=" + BCOLS, { status: "lapsed", closed_at: nowIso() });
  if (!u) return null;
  if (b.listing_id) await A.sb("listings?id=eq." + b.listing_id + "&status=eq.reserved", { method: "PATCH", body: { status: "active", reserved_until: null } }).catch(() => null);
  if (b.seller_id) await I().notify(b.seller_id, "info", "Bid not paid · back on sale · " + b.tier, (why === "buyer" ? "The buyer withdrew their " : "The buyer didn't pay their ") + usd(b.amount_usdc) + " bid. Your listing is on sale again.", b.listing_id ? "l:" + b.listing_id : null, "bid:" + b.id);
  if (why !== "buyer") await I().notify(b.buyer_id, "info", "Bid lapsed · not paid in time · " + b.tier, "You didn't pay the " + usd(b.amount_usdc) + " bid a seller accepted. " + LAPSE_MAX + " lapses in 30 days pause your bids.", null, "bid:" + b.id);
  return u;
}

// ---------------------------------------------------------------- reads
// public: the live bids of an event (optionally one tier), highest first, with the bidder's public name
async function list(eid, tier) {
  if (!C.ev(eid)) throw A.err("bad_event", 400);
  const allowed = eventAllowed(eid), base = { event_id: eid, allowed, tiers: C.ev(eid).tiers, pay_minutes: Math.round(PAY_S() / 60) };
  if (!allowed || !(await ready())) return Object.assign(base, { bids: [], available: allowed && on() && HAS !== false });
  const rows = (await A.sb("bids?event_id=eq." + eid + (tier ? "&tier=eq." + encodeURIComponent(tier) : "") + "&status=eq.active&expires_at=gt." + nowIso() + "&select=" + BCOLS + "&order=amount_usdc.desc&limit=100")) || [];
  const ps = rows.length ? (await A.sb("profiles?id=in.(" + [...new Set(rows.map(r => r.buyer_id))].join(",") + ")&select=id,display_name,created_at,blocked_at")) || [] : [];
  const P = Object.fromEntries(ps.filter(p => !p.blocked_at).map(p => [p.id, p]));
  return Object.assign(base, { available: true, bids: rows.filter(r => P[r.buyer_id]).map(r => view(r, A.pubUser(P[r.buyer_id]))) });
}
async function mine(profile) {
  await gate();
  const rows = (await A.sb("bids?buyer_id=eq." + profile.id + "&select=" + BCOLS + "&order=created_at.desc&limit=30")) || [];
  return { bids: rows.map(r => view(r)) };
}
// seller: for each of my listings a bid can match, the live bids on it (highest first) and any bid I accepted that is waiting
async function forSeller(profile) {
  await gate();
  const ls = ((await A.sb("listings?seller_id=eq." + profile.id + "&kind=eq.transfer&status=in.(active,reserved)&select=" + LCOLS + "&limit=50")) || []).filter(l => eventAllowed(l.event_id));
  const out = [];
  for (const l of ls) {
    const waiting = l.status === "reserved" ? await one("bids?listing_id=eq." + l.id + "&status=eq.accepted&select=" + BCOLS) : null;
    const rows = l.status === "active" && listingFits(l) ? ((await A.sb("bids?event_id=eq." + l.event_id + "&tier=eq." + encodeURIComponent(l.tier || "") + "&status=eq.active&expires_at=gt." + nowIso() + "&select=" + BCOLS + "&order=amount_usdc.desc&limit=20")) || []).filter(b => b.buyer_id !== profile.id && listingFits(l, b)) : [];
    if (rows.length || waiting) out.push({ listing: { id: l.id, event_id: l.event_id, tier: l.tier, price: +l.price_usdc }, bids: rows.slice(0, 10).map(r => view(r)), waiting: waiting ? view(waiting) : null });
  }
  return { listings: out };
}

// ---------------------------------------------------------------- sweep (api/_escrow_sweep.js, every 5 min)
async function sweep(rep) {
  if (!(await ready())) return;
  const out = { expired: 0, lapsed: 0, filled: 0, errors: [] };
  try {
    const ex = await A.sb("bids?status=eq.active&expires_at=lt." + nowIso() + "&select=id", { method: "PATCH", body: { status: "expired", closed_at: nowIso() }, headers: { prefer: "return=representation" } });
    out.expired = (ex || []).length;
    const due = (await A.sb("bids?status=eq.accepted&pay_until=lt." + nowIso() + "&select=" + BCOLS + "&limit=40")) || [];
    for (const b of due) {
      try {
        const os = (await A.sb("orders?listing_id=eq." + b.listing_id + "&buyer_id=eq." + b.buyer_id + "&state=in.(pending," + LIVE + ")&select=id,state,pending_until")) || [];
        const paid = os.find(o => o.state !== "pending");
        if (paid) { await onPaid({ listing_id: b.listing_id, buyer_id: b.buyer_id, id: paid.id }); out.filled++; continue; }
        if (os.some(o => o.pending_until && Date.parse(o.pending_until) > Date.now() - 120e3)) continue; // paying right now: next run
        if (await lapse(b, "timeout")) out.lapsed++;
      } catch (e) { out.errors.push({ id: b.id, error: String(e.message || e).slice(0, 120) }); }
    }
  } catch (e) { out.errors.push({ error: String(e.message || e).slice(0, 120) }); }
  if (rep) rep.bids = out;
  return out;
}
module.exports = { on, ready, eventAllowed, listingFits, place, cancel, accept, holdOn, onOrder, onPaid, lapse, list, mine, forSeller, sweep, PAY_S };
