// Offline test (10-dic-2026, Vacas side): server-side price/currency rules for publishing and editing a listing (api/listings.js)
// and who may act on an offer (api/_offers.js: make / decide / withdraw), incl. the main app keeping offers off.
// No network, no secrets: in-memory PostgREST mock + fake CoinGecko. Usage: node tools/probar_precios_ofertas.js
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
process.env.SIDES_INBOX = "1"; delete process.env.SIDES_NETWORK; delete process.env.SIDES_LUMA_ONLY; delete process.env.SIDES_MAX_ORDER_USDC;
const crypto = require("crypto");
const A = require("../api/_auth");
const DB = { listings: [], orders: [], offers: [], chat_messages: [], notifications: [], profiles: [
  { id: "seller-1", display_name: "Seller", solana_address: "So1seller1" }, { id: "seller-2", display_name: "Other", solana_address: "So1seller2" },
  { id: "buyer-1", display_name: "Buyer", solana_address: "So1buyer1" }] };
let SEQ = 1;
function filt(rows, qs) {
  for (const [k, v] of qs) {
    if (["select", "order", "limit", "or"].includes(k)) continue;
    const [op, ...rest] = v.split("."), val = rest.join(".");
    rows = rows.filter(r => { const x = r[k] === undefined || r[k] === null ? null : String(r[k]);
      if (op === "eq") return x === val; if (op === "neq") return x !== val; if (op === "gt") return x !== null && x > val; if (op === "lt") return x !== null && x < val;
      if (op === "in") return val.replace(/^\(|\)$/g, "").split(",").includes(x); if (op === "is") return val === "null" ? x === null : true;
      return true; });
  }
  const l = qs.find(x => x[0] === "limit"); if (l) rows = rows.slice(0, +l[1]);
  return rows;
}
const clone = x => JSON.parse(JSON.stringify(x));
A.sb = async (path, init) => {
  init = init || {}; const [t, q] = path.split("?"), qs = [...new URLSearchParams(q || "")];
  if (t === "rpc/rl_hit") return { ok: true };
  const T = DB[t]; if (!T) throw new Error("table " + t); const m = init.method || "GET";
  if (m === "GET") return clone(filt(T, qs).map(r => t === "listings" && /seller/.test(q) ? Object.assign({}, r, { seller: DB.profiles.find(p => p.id === r.seller_id) }) : r));
  if (m === "POST") { const rows = [].concat(init.body).map(b => Object.assign(t === "listings" ? { id: crypto.randomUUID(), status: "active", created_at: new Date().toISOString() } : { id: SEQ++ }, clone(b))); T.push(...rows); return clone(rows); }
  if (m === "PATCH") { const rows = filt(T, qs); for (const r of rows) Object.assign(r, clone(init.body)); return clone(rows); }
  throw new Error("method " + m);
};
A.guard = async () => {}; A.limit = async () => {}; A.statsFor = async () => ({});
let USER = "seller-1";
A.requireUser = async () => ({ profile: DB.profiles.find(p => p.id === USER) });
A.optionalUser = async () => ({ profile: DB.profiles.find(p => p.id === USER) });
// fake CoinGecko: 1 USDC = 0.92 EUR, 3.67 AED, 0.79 GBP (USDC = 1 USD)
const RATES = { usd: 1, eur: 0.92, aed: 3.67, gbp: 0.79 };
global.fetch = async url => {
  const u = String(url);
  if (/\/simple\/price\?ids=usd-coin/.test(u)) return { ok: true, status: 200, json: async () => ({ "usd-coin": Object.assign({ last_updated_at: 1 }, RATES) }), text: async () => JSON.stringify({ "usd-coin": RATES }) };
  throw new Error("network " + u);
};
function res() { return { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } }; }
async function call(method, query, body) { delete require.cache[require.resolve("../api/listings.js")]; const H = require("../api/listings.js"); const r = res();
  await H({ method, query: query || {}, body: body || {}, headers: { "x-real-ip": "1.1.1.1" }, url: "/api/listings" }, r); let j = null; try { j = JSON.parse(r.body); } catch (_) {} return { status: r.statusCode, j }; }
const publish = (b, who) => { USER = who || "seller-1"; return call("POST", {}, Object.assign({ event_id: "token27", kind: "transfer", tier: "General Admission", price: 120 }, b)); };
const offers = () => { delete require.cache[require.resolve("../api/_offers.js")]; delete require.cache[require.resolve("../api/_net.js")]; return require("../api/_offers.js"); };
const errOf = async p => { try { await p; return "ok"; } catch (e) { return e.message; } };
const cases = []; const T = (n, f) => cases.push([n, f]);

T("publish: price bounds in USDC (0.99 / 10000.01 / NaN / Infinity / -5 refused; 1, 10000 and 12.345→12.35 accepted)", async () => {
  const bad = await Promise.all([0.99, 10000.01, "abc", "Infinity", -5, null].map(p => publish({ price: p })));
  const ok1 = await publish({ price: 1 }), ok2 = await publish({ price: 10000 }), r = await publish({ price: 12.345 });
  return bad.every(x => x.status === 400) && ok1.status === 201 && ok2.status === 201 && r.status === 201 && r.j.listing.price_usdc === 12.35;
});
T("publish: currency must be USD/EUR/AED/GBP (case-insensitive); others → 400 bad_currency", async () => {
  const a = await publish({ price: 20, currency: "JPY" }), b = await publish({ price: 20, currency: "eur" }), c = await publish({ price: 20, currency: "<b>" });
  return a.status === 400 && a.j.error === "bad_currency" && c.status === 400 && b.status === 201 && b.j.listing.currency === "EUR";
});
T("publish: €25 is stored as €25 fiat and its live USDC value (25 / 0.92 = 27.17)", async () => {
  const r = await publish({ price: 25, currency: "EUR" }); const l = r.j.listing;
  return r.status === 201 && l.price_fiat === 25 && l.price_usdc === 27.17;
});
T("publish: the 10,000 cap is on the USDC value (AED 36,700 = 10,000 USDC ok; AED 36,800 refused; AED 40,001 refused)", async () => {
  const a = await publish({ price: 36700, currency: "AED" }), b = await publish({ price: 36800, currency: "AED" }), c = await publish({ price: 40001, currency: "AED" });
  return a.status === 201 && a.j.listing.price_usdc === 10000 && b.status === 400 && c.status === 400;
});
T("edit price: only the owner (other seller → 404), same bounds, keeps the listing's currency", async () => {
  const r = await publish({ price: 30, currency: "GBP" }), id = r.j.listing.id;
  USER = "seller-2"; const other = await call("PATCH", { id }, { price: 10 });
  USER = "seller-1"; const low = await call("PATCH", { id }, { price: 0.5 }), ok = await call("PATCH", { id }, { price: 40, currency: "EUR" });
  return other.status === 404 && low.status === 400 && ok.status === 200 && ok.j.listing.price_fiat === 40 && ok.j.listing.price_usdc === 50.63 && DB.listings.find(x => x.id === id).currency === "GBP";
});
T("edit price: refused while reserved, and when a pending offer is already at or above the new price", async () => {
  const r = await publish({ price: 50 }), id = r.j.listing.id, l = DB.listings.find(x => x.id === id);
  DB.offers.push({ id: crypto.randomUUID(), listing_id: id, buyer_id: "buyer-1", seller_id: "seller-1", amount_usdc: 40, status: "pending" });
  const at = await call("PATCH", { id }, { price: 40 }), above = await call("PATCH", { id }, { price: 45 });
  l.reserved_until = new Date(Date.now() + 6e5).toISOString(); const res2 = await call("PATCH", { id }, { price: 45 });
  return at.status === 409 && at.j.error === "offer_at_or_above" && above.status === 200 && res2.status === 409 && res2.j.error === "reserved";
});

// ---------------------------------------------------------------- offers: who may do what (before any chain call)
const listing = (o) => { const l = Object.assign({ id: crypto.randomUUID(), seller_id: "seller-1", status: "active", price_usdc: 100, event_id: "token27", kind: "transfer", tier: "General Admission", custody: "held" }, o || {}); DB.listings.push(l); return l; };
const me = id => DB.profiles.find(p => p.id === id);
T("make offer: bad id / amount < 1 / own listing / at price / under half / under collateral / sold listing", async () => {
  const O = offers(), l = listing(), c = listing({ collateral_usdc: 80 }), s = listing({ status: "sold" });
  const r = await Promise.all([
    errOf(O.make(me("buyer-1"), "nope", 60)), errOf(O.make(me("buyer-1"), l.id, 0.5)), errOf(O.make(me("seller-1"), l.id, 60)),
    errOf(O.make(me("buyer-1"), l.id, 100)), errOf(O.make(me("buyer-1"), l.id, 49.99)), errOf(O.make(me("buyer-1"), c.id, 70)), errOf(O.make(me("buyer-1"), s.id, 60))]);
  return JSON.stringify(r) === JSON.stringify(["bad_id", "bad_amount", "own_listing", "offer_at_price", "offer_too_low", "offer_under_collateral", "listing_unavailable"]) || (console.log("   got", r), false);
});
T("decide: only the listing's seller (buyer or stranger → not_found); closed offer → offer_closed; old offer without escrow: decline closes it, accept refused", async () => {
  const O = offers(), l = listing(), id = crypto.randomUUID(), closed = crypto.randomUUID();
  DB.offers.push({ id, listing_id: l.id, buyer_id: "buyer-1", seller_id: "seller-1", amount_usdc: 60, status: "pending", order_id: null },
    { id: closed, listing_id: l.id, buyer_id: "buyer-1", seller_id: "seller-1", amount_usdc: 60, status: "declined", order_id: null });
  const a = await errOf(O.decide(me("buyer-1"), id, true)), b = await errOf(O.decide(me("seller-2"), id, false)), c = await errOf(O.decide(me("seller-1"), closed, false));
  const d = await O.decide(me("seller-1"), id, false); const st = DB.offers.find(x => x.id === id).status;
  const id2 = crypto.randomUUID(); DB.offers.push({ id: id2, listing_id: l.id, buyer_id: "buyer-1", seller_id: "seller-1", amount_usdc: 70, status: "pending", order_id: null });
  const e = await errOf(O.decide(me("seller-1"), id2, true));
  return a === "not_found" && b === "not_found" && c === "offer_closed" && d.offer.status === "declined" && st === "declined" && e === "offer_closed";
});
T("withdraw: only the buyer who made it (seller or stranger → not_found); bad id → bad_id", async () => {
  const O = offers(), l = listing(), id = crypto.randomUUID();
  DB.offers.push({ id, listing_id: l.id, buyer_id: "buyer-1", seller_id: "seller-1", amount_usdc: 60, status: "pending", order_id: null });
  const a = await errOf(O.withdraw(me("seller-1"), id)), b = await errOf(O.withdraw(me("seller-2"), id)), c = await errOf(O.withdraw(me("buyer-1"), "x' or 1=1"));
  return a === "not_found" && b === "not_found" && c === "bad_id" && DB.offers.find(x => x.id === id).status === "pending";
});
T("main app (SIDES_NETWORK=mainnet): offers are off even with SIDES_INBOX=1", async () => {
  process.env.SIDES_NETWORK = "mainnet"; const O = offers(), l = listing();
  const r = await errOf(O.make(me("buyer-1"), l.id, 60)); delete process.env.SIDES_NETWORK; offers();
  return r === "offers_unavailable" || r === "not_found";
});
T("API: POST ?offer=withdraw for someone else's offer → 404, nothing changes", async () => {
  const l = listing(), id = crypto.randomUUID();
  DB.offers.push({ id, listing_id: l.id, buyer_id: "buyer-1", seller_id: "seller-1", amount_usdc: 60, status: "pending", order_id: null });
  USER = "seller-2"; const r = await call("POST", { offer: "withdraw" }, { offer_id: id });
  return r.status === 404 && DB.offers.find(x => x.id === id).status === "pending";
});

(async () => {
  let ok = 0;
  for (const [n, f] of cases) { let p = false; try { p = await f(); } catch (e) { console.log("   error", e.message); } console.log((p ? "ok   · " : "FAIL · ") + n); if (p) ok++; }
  console.log(ok + "/" + cases.length); process.exit(ok === cases.length ? 0 : 1);
})();
