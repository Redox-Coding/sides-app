// Offline test (13-dic-2026, Vacas side, dentro-seeker#18): collection bids (api/_bids.js) and their hooks in api/orders.js.
// Only Luma events with ticket transfer, only listings Dentro holds through that transfer, the seller's accept holds the listing
// for the bidder at the bid price, nobody else can buy it meanwhile, lapse / fill / expiry in the sweep, main app off.
// No network, no secrets: in-memory PostgREST mock + stubbed chain reads. Usage: node tools/probar_pujas.js
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
process.env.SIDES_INBOX = "1"; delete process.env.SIDES_NETWORK; delete process.env.SIDES_LUMA_ONLY; delete process.env.SIDES_MAX_ORDER_USDC; delete process.env.SIDES_BID_PAY_S;
const crypto = require("crypto");
const A = require("../api/_auth");
const X = require("../api/_chain");
const W = n => "So1" + String(n).padEnd(41, "1"); // looks like an address; isAddr is stubbed anyway
const DB = { listings: [], orders: [], offers: [], bids: [], notifications: [], chat_messages: [], profiles: [
  { id: "seller-1", display_name: "Seller", solana_address: W("s1") }, { id: "seller-2", display_name: "Other", solana_address: W("s2") },
  { id: "buyer-1", display_name: "Buyer", solana_address: W("b1") }, { id: "buyer-2", display_name: "Buyer Two", solana_address: W("b2") },
  { id: "nowallet", display_name: "No wallet", solana_address: null }] };
function filt(rows, qs) {
  for (const [k, v] of qs) {
    if (["select", "order", "limit", "or"].includes(k)) continue;
    const [op, ...rest] = v.split("."), val = rest.join(".");
    rows = rows.filter(r => { const x = r[k] === undefined || r[k] === null ? null : String(r[k]);
      if (op === "eq") return x === val; if (op === "neq") return x !== val; if (op === "gt") return x !== null && x > val; if (op === "lt") return x !== null && x < val;
      if (op === "in") return val.replace(/^\(|\)$/g, "").split(",").includes(x); if (op === "is") return val === "null" ? x === null : true;
      return true; });
  }
  const o = qs.find(x => x[0] === "order"); if (o && o[1] === "amount_usdc.desc") rows = rows.slice().sort((a, b) => b.amount_usdc - a.amount_usdc);
  const l = qs.find(x => x[0] === "limit"); if (l) rows = rows.slice(0, +l[1]);
  return rows;
}
const clone = x => JSON.parse(JSON.stringify(x));
let SEQ = 1;
A.sb = async (path, init) => {
  init = init || {}; const [t, q] = path.split("?"), qs = [...new URLSearchParams(q || "")];
  if (t === "rpc/rl_hit") return { ok: true };
  const T = DB[t]; if (!T) throw new Error("table " + t); const m = init.method || "GET";
  if (m === "GET") return clone(filt(T, qs).map(r => t === "listings" && /seller:/.test(q) ? Object.assign({}, r, { seller: DB.profiles.find(p => p.id === r.seller_id) }) : r));
  if (m === "POST") { const rows = [].concat(init.body).map(b => Object.assign({ id: crypto.randomUUID(), created_at: new Date().toISOString() }, t === "orders" ? { order_seq: SEQ++ } : {}, clone(b))); T.push(...rows); return clone(rows); }
  if (m === "PATCH") { const rows = filt(T, qs); for (const r of rows) Object.assign(r, clone(init.body)); return clone(rows); }
  throw new Error("method " + m);
};
A.guard = async () => {}; A.limit = async () => {}; A.statsFor = async () => ({});
let USER = "buyer-1";
A.requireUser = async () => ({ profile: DB.profiles.find(p => p.id === USER) });
A.optionalUser = async () => ({ profile: DB.profiles.find(p => p.id === USER) });
// chain stubs: no RPC. 2.5 % buyer fee, wallets hold BAL test USDC
const BAL = {}; const bal = w => (BAL[w] === undefined ? 1000 : BAL[w]);
X.isAddr = a => typeof a === "string" && a.length > 30;
X.config = async () => ({ paused: false, buyerFeeBps: 250, sellerFeeBps: 250, releaseDelay: 86400 });
X.balances = async w => ({ usdc: bal(w), sol: 1 });
X.ixCreateOrder = () => ({ order: { toBase58: () => "OrderPda111" }, ix: {} });
X.ixNetworkFee = () => ({}); X.userTx = async () => ({ tx: "dHg=", hash: "h" });
require("../api/_collateral").lockFor = async () => null;
global.fetch = async url => { throw new Error("network " + url); };

const B = () => { for (const m of ["../api/_bids.js", "../api/_net.js"]) delete require.cache[require.resolve(m)]; return require("../api/_bids.js"); };
function res() { return { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } }; }
async function call(file, method, query, body) { const H = require("../api/" + file); const r = res();
  await H({ method, query: query || {}, body: body || {}, headers: { "x-real-ip": "1.1.1.1" }, url: "/api/" + file }, r); let j = null; try { j = JSON.parse(r.body); } catch (_) {} return { status: r.statusCode, j }; }
const errOf = async p => { try { await p; return "ok"; } catch (e) { return e.message; } };
const me = id => DB.profiles.find(p => p.id === id);
// a Breakpoint (Luma, transfer on) General Admission ticket Dentro holds: the only kind a bid can match
const listing = o => { const l = Object.assign({ id: crypto.randomUUID(), seller_id: "seller-1", status: "active", price_usdc: 100, event_id: "breakpoint27", kind: "transfer", tier: "General Admission",
  custody: "held", custody_flow: "platform", luma_evt: "evt-7SkJQFspr9hB090", luma_transfer: true, draft: false, payout_wallet: W("s1"), currency: null, price_fiat: null }, o || {}); DB.listings.push(l); return l; };
const bidRow = o => { const b = Object.assign({ id: crypto.randomUUID(), event_id: "breakpoint27", tier: "General Admission", buyer_id: "buyer-1", amount_usdc: 80, status: "active", created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 864e5).toISOString() }, o || {}); DB.bids.push(b); return b; };
const reset = () => { DB.listings.length = 0; DB.bids.length = 0; DB.orders.length = 0; DB.notifications.length = 0; };
const cases = []; const T = (n, f) => cases.push([n, f]);

T("place: bad event / bad tier / not on Luma (TOKEN2049) / Luma without transfer (HK Web3) / amount 0.5 / no wallet", async () => {
  reset(); const Bd = B(), b = me("buyer-1"), GA = "General Admission";
  const r = [await errOf(Bd.place(b, { event_id: "nope", tier: GA, amount: 50 })), await errOf(Bd.place(b, { event_id: "breakpoint27", tier: "VIP", amount: 50 })),
    await errOf(Bd.place(b, { event_id: "token27", tier: GA, amount: 50 })), await errOf(Bd.place(b, { event_id: "hkweb3fest27", tier: "Three Day Pass", amount: 50 })),
    await errOf(Bd.place(b, { event_id: "breakpoint27", tier: GA, amount: 0.5 })), await errOf(Bd.place(me("nowallet"), { event_id: "breakpoint27", tier: GA, amount: 50 }))];
  return JSON.stringify(r) === JSON.stringify(["bad_event", "bad_tier", "bids_not_allowed", "bids_not_allowed", "bad_amount", "no_wallet"]) || (console.log("   got", r), false);
});
T("place: ok on Breakpoint GA (active, ≤ 7 days); only sellers of a matching listing Dentro holds are told (not a QR, not upload flow, not their own)", async () => {
  reset(); const Bd = B(), ok = listing(), up = listing({ seller_id: "seller-2", custody_flow: "upload" }); listing({ seller_id: "seller-2", custody: "pending" }); listing({ seller_id: "buyer-1" });
  const r = await Bd.place(me("buyer-1"), { event_id: "breakpoint27", tier: "General Admission", amount: 80 });
  const told = DB.notifications.map(n => n.profile_id);
  return r.bid.status === "active" && r.bid.amount === 80 && Date.parse(r.bid.expires_at) <= Date.now() + 7 * 864e5 + 1000 && JSON.stringify(told) === JSON.stringify(["seller-1"]) && DB.notifications[0].link === "l:" + ok.id && !!up;
});
T("place: one live bid per tier (bid_exists), the wallet must hold price + fee + network charge, 2 lapses in 30 days → bids_blocked", async () => {
  reset(); const Bd = B(), b = me("buyer-1");
  await Bd.place(b, { event_id: "breakpoint27", tier: "General Admission", amount: 80 });
  const dup = await errOf(Bd.place(b, { event_id: "breakpoint27", tier: "General Admission", amount: 90 }));
  BAL[W("b2")] = 82; const poor = await errOf(Bd.place(me("buyer-2"), { event_id: "breakpoint27", tier: "General Admission", amount: 80 })); delete BAL[W("b2")]; // 80 + 2 + 0.05 > 82
  const at = new Date().toISOString(); bidRow({ buyer_id: "buyer-2", status: "lapsed", accepted_at: at, tier: "x" }); bidRow({ buyer_id: "buyer-2", status: "lapsed", accepted_at: at, tier: "y" });
  const blocked = await errOf(Bd.place(me("buyer-2"), { event_id: "dasnyc27", tier: "VIP", amount: 50 }));
  return dup === "bid_exists" && poor === "insufficient_funds" && blocked === "bids_blocked";
});
T("seller view: bids show on a matching held listing, not on another tier, not when the listing's collateral is above the bid", async () => {
  reset(); const Bd = B(), l = listing(), vip = listing({ event_id: "dasnyc27", tier: "VIP", luma_evt: "evt-6CeDyFqcz5G2g3z" }), coll = listing({ collateral_usdc: 90 });
  bidRow({ amount_usdc: 70 }); bidRow({ buyer_id: "buyer-2", amount_usdc: 85 }); bidRow({ buyer_id: "seller-1", amount_usdc: 99 });
  const r = await Bd.forSeller(me("seller-1")), mine = r.listings.find(x => x.listing.id === l.id), c = r.listings.find(x => x.listing.id === coll.id);
  return mine && mine.bids.map(b => b.amount).join() === "85,70" && !r.listings.find(x => x.listing.id === vip.id) && !c;
});
T("accept: stranger → not_found, own bid → own_bid, QR/upload listing or other tier → bid_not_for_listing", async () => {
  reset(); const Bd = B(), l = listing(), up = listing({ custody_flow: "upload" }), qr = listing({ kind: "qr", tier: null }), b = bidRow(), mineB = bidRow({ buyer_id: "seller-1", tier: "General Admission", event_id: "breakpoint27" });
  const r = [await errOf(Bd.accept(me("seller-2"), b.id, l.id)), await errOf(Bd.accept(me("seller-1"), mineB.id, l.id)), await errOf(Bd.accept(me("seller-1"), b.id, up.id)), await errOf(Bd.accept(me("seller-1"), b.id, qr.id))];
  return JSON.stringify(r) === JSON.stringify(["not_found", "own_bid", "bid_not_for_listing", "bid_not_for_listing"]) || (console.log("   got", r), false);
});
T("accept: listing held for the bidder 30 min, bidder told; the same bid can't be accepted twice (other listing → bid_closed)", async () => {
  reset(); const Bd = B(), l = listing(), l2 = listing(), b = bidRow();
  const r = await Bd.accept(me("seller-1"), b.id, l.id), again = await errOf(Bd.accept(me("seller-1"), b.id, l2.id));
  const L = DB.listings.find(x => x.id === l.id), mins = (Date.parse(L.reserved_until) - Date.now()) / 6e4;
  return r.bid.status === "accepted" && L.status === "reserved" && mins > 29 && mins <= 30 && again === "bid_closed" && DB.listings.find(x => x.id === l2.id).status === "active"
    && DB.notifications.some(n => n.profile_id === "buyer-1" && /Bid accepted/.test(n.title));
});
T("buy: while held, another buyer gets 409 listing_reserved; the bidder's order is at the BID price (80, not 100), in USDC", async () => {
  reset(); const Bd = B(), l = listing({ currency: "EUR", price_fiat: 92 }), b = bidRow(); await Bd.accept(me("seller-1"), b.id, l.id);
  USER = "buyer-2"; const other = await call("orders.js", "POST", {}, { listing_id: l.id, ticket_email: "b2@example.com" });
  USER = "buyer-1"; const mine = await call("orders.js", "POST", {}, { listing_id: l.id, ticket_email: "b1@example.com" });
  const L = DB.listings.find(x => x.id === l.id), B1 = DB.bids.find(x => x.id === b.id);
  return other.status === 409 && other.j.error === "listing_reserved" && mine.status === 201 && mine.j.order.price === 80 && mine.j.order.currency === null && B1.order_id === mine.j.order.id
    && Date.parse(L.reserved_until) >= Date.parse(B1.pay_until) - 1000 || (console.log("   got", other, mine), false);
});
T("cancel: only the bidder (others → not_found); active → cancelled; after a seller accepted → lapsed and the listing is on sale again", async () => {
  reset(); const Bd = B(), l = listing(), a = bidRow(), b = bidRow({ tier: "General Admission", event_id: "dasnyc27" });
  const x = await errOf(Bd.cancel(me("buyer-2"), a.id)), c1 = await Bd.cancel(me("buyer-1"), b.id);
  await Bd.accept(me("seller-1"), a.id, l.id); const c2 = await Bd.cancel(me("buyer-1"), a.id);
  return x === "not_found" && c1.bid.status === "cancelled" && c2.bid.status === "lapsed" && DB.listings.find(y => y.id === l.id).status === "active";
});
T("sweep: not paid in time → lapsed + listing back on sale; paid → filled; past expiry → expired; paying right now → left alone", async () => {
  reset(); const Bd = B(), past = new Date(Date.now() - 6e4).toISOString();
  const l1 = listing({ status: "reserved", reserved_until: past }), l2 = listing({ status: "reserved" }), l3 = listing({ status: "reserved" });
  const lap = bidRow({ status: "accepted", listing_id: l1.id, seller_id: "seller-1", pay_until: past, accepted_at: past });
  const fil = bidRow({ buyer_id: "buyer-2", status: "accepted", listing_id: l2.id, seller_id: "seller-1", pay_until: past });
  DB.orders.push({ id: crypto.randomUUID(), listing_id: l2.id, buyer_id: "buyer-2", state: "paid" });
  const busy = bidRow({ buyer_id: "seller-2", status: "accepted", listing_id: l3.id, seller_id: "seller-1", pay_until: past });
  DB.orders.push({ id: crypto.randomUUID(), listing_id: l3.id, buyer_id: "seller-2", state: "pending", pending_until: new Date(Date.now() + 6e4).toISOString() });
  const old = bidRow({ tier: "zz", expires_at: past });
  const r = await Bd.sweep({}); const st = id => DB.bids.find(x => x.id === id).status;
  return st(lap.id) === "lapsed" && DB.listings.find(x => x.id === l1.id).status === "active" && st(fil.id) === "filled" && st(busy.id) === "accepted" && st(old.id) === "expired" && r.lapsed === 1 || (console.log("   got", r), false);
});
T("API: GET ?bids=1&event=token27 → allowed:false, no bids; breakpoint27 lists the live bids highest first with public names only", async () => {
  reset(); bidRow({ amount_usdc: 60 }); bidRow({ buyer_id: "buyer-2", amount_usdc: 75 }); B();
  const t = await call("listings.js", "GET", { bids: "1", event: "token27" }), b = await call("listings.js", "GET", { bids: "1", event: "breakpoint27" });
  return t.status === 200 && t.j.allowed === false && t.j.bids.length === 0 && b.j.allowed === true && b.j.bids.map(x => x.amount).join() === "75,60" && b.j.bids[0].bidder.name === "Buyer Two" && !("solana_address" in b.j.bids[0].bidder);
});
T("API: POST ?bid=accept on someone else's listing → 404, bid stays active", async () => {
  reset(); const l = listing(), b = bidRow(); B();
  USER = "seller-2"; const r = await call("listings.js", "POST", { bid: "accept" }, { bid_id: b.id, listing_id: l.id });
  return r.status === 404 && DB.bids.find(x => x.id === b.id).status === "active";
});
T("main app (SIDES_NETWORK=mainnet) or no bids table: bids are off (bids_unavailable) and orders don't look for them", async () => {
  reset(); process.env.SIDES_NETWORK = "mainnet"; const Bd = B();
  const a = await errOf(Bd.place(me("buyer-1"), { event_id: "breakpoint27", tier: "General Admission", amount: 50 })), h = await Bd.holdOn(crypto.randomUUID());
  delete process.env.SIDES_NETWORK; const saved = DB.bids; delete DB.bids; const Bd2 = B();
  const origSb = A.sb; A.sb = async (p, i) => { if (p.startsWith("bids")) throw new Error("db_error"); return origSb(p, i); };
  const c = await errOf(Bd2.place(me("buyer-1"), { event_id: "breakpoint27", tier: "General Admission", amount: 50 })); A.sb = origSb; DB.bids = saved; B();
  return a === "bids_unavailable" && h === null && c === "bids_unavailable";
});

(async () => {
  let ok = 0;
  for (const [n, f] of cases) { let p = false; try { p = await f(); } catch (e) { console.log("   error", e.stack); } console.log((p ? "ok   · " : "FAIL · ") + n); if (p) ok++; }
  console.log(ok + "/" + cases.length); process.exit(ok === cases.length ? 0 : 1);
})();
