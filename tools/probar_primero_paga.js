// Offline test of issue #665 (15-dic-2026): "no custody, no listing" (api/listings.js) and "the first who pays takes it"
// (api/_race.js + api/orders.js submit/finalize/refund). Two buyers open and pay the same listing at once; only the first
// payment confirmed counts, the second is never sent (nothing charged); a second payment that lands anyway -> refund_due ->
// open_dispute -> arbiter refunds 100 %. Without schema_v30 everything works as before.
// No network, no secrets: in-memory PostgREST mock (+ "one PAID order per listing" index) and a fake chain.
// Usage: node tools/probar_primero_paga.js
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
const crypto = require("crypto");
const A = require("../api/_auth");
const X = require("../api/_chain");
let V30 = true;
const DB = { listings: [], orders: [], profiles: [], chat_messages: [], offers: [], notifications: [], reviews: [], qr_opens: [] };
const PATHS = [];
const clone = x => JSON.parse(JSON.stringify(x));
function cond(r, c) { // "col.op.value" (one condition, as PostgREST writes it inside or=( ))
  const m = /^([a-z_]+(?:->>?[a-z_]+)*)\.(eq|neq|lt|gt|is|in)\.(.*)$/.exec(c); if (!m) throw new Error("cond " + c);
  const path = m[1].split(/->>?/); let y = r; for (const k of path) y = y && typeof y === "object" ? y[k] : undefined;
  const x = y === undefined || y === null ? null : String(y), v = m[3];
  if (m[2] === "eq") return x === v; if (m[2] === "neq") return x !== v; if (m[2] === "is") return v === "null" ? x === null : true;
  if (m[2] === "lt") return x !== null && (Date.parse(x) || x) < (Date.parse(v) || v); if (m[2] === "gt") return x !== null && (Date.parse(x) || x) > (Date.parse(v) || v);
  if (m[2] === "in") return v.replace(/^\(|\)$/g, "").split(",").includes(x);
}
function filt(rows, qs) {
  for (const [k, v] of qs) {
    if (["select", "order", "limit", "and"].includes(k)) continue; // and=( ) only in the public market query: checked by its text
    if (k === "or") { const parts = v.replace(/^\(|\)$/g, "").split(/,(?![^(]*\))/); rows = rows.filter(r => parts.some(p => cond(r, p))); continue; }
    rows = rows.filter(r => cond(r, k + "." + v));
  }
  const l = qs.find(x => x[0] === "limit"); if (l) rows = rows.slice(0, +l[1]);
  return rows;
}
function unique(t, r) {
  if (t === "orders" && ["paid", "issue", "dispute", "released"].includes(r.state) && DB.orders.some(x => x !== r && x.listing_id === r.listing_id && ["paid", "issue", "dispute", "released"].includes(x.state))) throw A.err("conflict", 409);
  if (!V30 && t === "orders" && ["pending", "paid", "issue", "dispute", "released"].includes(r.state) && DB.orders.some(x => x !== r && x.listing_id === r.listing_id && ["pending", "paid", "issue", "dispute", "released"].includes(x.state))) throw A.err("conflict", 409);
}
A.sb = async (path, init) => {
  init = init || {}; PATHS.push(path); const [t, q] = path.split("?"), qs = [...new URLSearchParams(q || "")];
  if (t === "rpc/rl_hit") return { ok: true };
  if (!V30 && /paying_order|race/.test(q || "") || !V30 && init.body && ("paying_order" in init.body || "race" in init.body)) throw A.err("db_error", 502);
  const T = DB[t] || (DB[t] = []); const m = init.method || "GET"; // other tables the order page reads (reviews, claims…): empty
  if (m === "GET") return clone(filt(T, qs));
  if (m === "POST") { const rows = [].concat(init.body).map(b => Object.assign({ id: crypto.randomUUID() }, clone(b))); for (const r of rows) { T.push(r); try { unique(t, r); } catch (e) { T.splice(T.indexOf(r), 1); throw e; } } return clone(rows); }
  if (m === "PATCH") { const rows = filt(T, qs), saved = rows.map(clone); try { for (const r of rows) { Object.assign(r, clone(init.body)); unique(t, r); } } catch (e) { rows.forEach((r, i) => { for (const k of Object.keys(r)) delete r[k]; Object.assign(r, saved[i]); }); throw e; } return clone(rows); }
  throw new Error("method " + m);
};
A.guard = async () => {}; A.limit = async () => {}; A.statsFor = async () => ({});
A.requireUser = async req => ({ profile: DB.profiles.find(p => p.id === req.headers["x-user"]) });
// ---- fake chain: every payment sent is recorded; its fate is set by the test
const SENT = [], FATE = {}, ONCHAIN = {};
let SERVER_TXS = 0;
Object.assign(X, {
  submitUserTx: async (b64, hash, user, check, before) => { const sig = "sig" + SENT.length + "-" + b64; if (before) await before(sig); SENT.push(sig); return sig; }, // as api/_chain.js: written down first, then sent
  waitSig: async sig => { const f = FATE[sig.split("-").pop()] || "confirmed"; await new Promise(r => setTimeout(r, f === "slow" ? 300 : 20)); return f === "slow" ? "confirmed" : f; },
  sigStatus: async sig => FATE[sig.split("-").pop()] || "confirmed",
  readOrder: async addr => ONCHAIN[addr] || null,
  config: async () => ({ releaseDelay: 86400 }),
  key: () => ({ publicKey: "ARB" }),
  serverTx: async () => { SERVER_TXS++; return "refundsig"; },
  ixAta: () => ({}), ixAtas: async () => [], ixSettle: () => ({}), bpsArg: () => Buffer.alloc(2), ixOpenDispute: () => ({ open_dispute: true }),
  userTx: async () => ({ tx: "opendispute", hash: "h-dispute" }),
  explorer: s => "https://explorer/" + s,
});
const res = () => ({ statusCode: 200, headers: {}, setHeader() {}, end(b) { this.body = b; } });
async function call(file, method, query, body, who) {
  const H = require("../api/" + file), r = res();
  await H({ method, query: query || {}, body: body || {}, headers: { "x-real-ip": "1.1.1.1", "x-user": who }, url: "/api/" + file }, r);
  let j = null; try { j = JSON.parse(r.body); } catch (_) {} return { status: r.statusCode, j: j || {} };
}
const later = s => new Date(Date.now() + s * 1000).toISOString();
function setup() {
  for (const k of Object.keys(DB)) DB[k].length = 0; SENT.length = 0; PATHS.length = 0; for (const k of Object.keys(FATE)) delete FATE[k]; for (const k of Object.keys(ONCHAIN)) delete ONCHAIN[k]; SERVER_TXS = 0;
  DB.profiles.push({ id: "seller", solana_address: "SELL" }, { id: "ana", solana_address: "ANA" }, { id: "bob", solana_address: "BOB" });
  const l = { id: crypto.randomUUID(), seller_id: "seller", event_id: "ethdenver27", kind: "qr", status: "reserved", reserved_until: later(150), custody: null, qr_path: "x.png", price_usdc: 10, paying_order: null, paying_until: null };
  DB.listings.push(l);
  const o = (buyer, tx) => { const r = { id: crypto.randomUUID(), order_seq: DB.orders.length + 1, listing_id: l.id, buyer_id: buyer, seller_id: "seller", state: "pending", price_usdc: 10, fee_buyer_usdc: 0.25, fee_seller_usdc: 0.25, fee_network_usdc: 0.05,
    buyer_wallet: buyer.toUpperCase(), seller_wallet: "SELL", escrow_order: "ESC-" + buyer, pending_kind: "create", pending_msg_hash: "h-" + tx, pending_until: later(150), sigs: [] }; DB.orders.push(r); return r; };
  return { l, a: o("ana", "txa"), b: o("bob", "txb") };
}
const submit = (o, who, tx) => call("orders.js", "POST", { action: "submit" }, { id: o.id, tx }, who);
const row = id => DB.orders.find(x => x.id === id);
const cases = []; const T = (n, f) => cases.push([n, f]);

T("two buyers pay at once: one paid, the other waits then is told sold, its payment never sent", async () => {
  const { l, a, b } = setup(); FATE.txa = "slow";
  const [ra, rb] = await Promise.all([submit(a, "ana", "txa"), submit(b, "bob", "txb")]);
  if (!(ra.status === 200 && ra.j.state === "paid")) throw new Error("first not paid " + JSON.stringify(ra));
  if (!(rb.status === 409 && rb.j.error === "someone_paying" && rb.j.retry_after > 0)) throw new Error("second not told to wait " + JSON.stringify(rb));
  const rb2 = await submit(b, "bob", "txb");
  if (!(rb2.status === 409 && rb2.j.error === "listing_sold" && rb2.j.charged === false)) throw new Error("second not told sold " + JSON.stringify(rb2));
  if (SENT.length !== 1 || !SENT[0].endsWith("txa")) throw new Error("sent " + SENT);
  if (row(b.id).state !== "expired" || !row(b.id).race.lost || row(b.id).race.charged) throw new Error("loser row " + JSON.stringify(row(b.id)));
  if (DB.listings[0].status !== "sold") throw new Error("listing " + l.status);
});
T("the first payment fails: the lock is released and the second buyer gets the ticket", async () => {
  const { a, b } = setup(); FATE.txa = "failed";
  const ra = await submit(a, "ana", "txa"); if (ra.status !== 400) throw new Error("failed payment " + JSON.stringify(ra));
  if (DB.listings[0].paying_order) throw new Error("lock kept " + DB.listings[0].paying_order);
  const rb = await submit(b, "bob", "txb"); if (!(rb.status === 200 && rb.j.state === "paid")) throw new Error("second " + JSON.stringify(rb));
});
T("seller removed the listing meanwhile: not sent, nothing charged", async () => {
  const { b } = setup(); DB.listings[0].status = "removed";
  const rb = await submit(b, "bob", "txb"); if (!(rb.status === 409 && rb.j.error === "listing_unavailable" && rb.j.charged === false && SENT.length === 0)) throw new Error(JSON.stringify(rb));
});
T("a lock left by a crashed request expires by itself", async () => {
  const { a, b } = setup(); DB.listings[0].paying_order = a.id; DB.listings[0].paying_until = later(-5);
  const rb = await submit(b, "bob", "txb"); if (!(rb.status === 200 && rb.j.state === "paid")) throw new Error(JSON.stringify(rb));
});
T("a payment confirmed second (in flight when the other won) -> refund_due, no sale, no ticket", async () => {
  const { a, b } = setup();
  Object.assign(row(a.id), { state: "paid", pending_kind: null }); DB.listings[0].status = "sold";
  Object.assign(row(b.id), { sigs: [{ k: "create", sig: "sigX-txb", st: "sent" }] });
  const r = await call("orders.js", "GET", { id: b.id }, {}, "bob");
  if (!(r.status === 200 && r.j.order.state === "refund_due" && r.j.order.race && r.j.order.race.charged)) throw new Error(JSON.stringify(r.j));
  const s = await call("orders.js", "GET", {}, {}, "seller"); if ((s.j.orders || []).some(o => o.id === b.id)) throw new Error("seller sees it");
  const m = await call("orders.js", "GET", {}, {}, "bob"); if (!(m.j.orders || []).some(o => o.id === b.id && o.state === "refund_due")) throw new Error("buyer doesn't see it");
});
T("paid outside Dentro after losing -> refund_due -> one signature -> arbiter refunds 100 %", async () => {
  const { a, b } = setup(); FATE.txa = "confirmed";
  await submit(a, "ana", "txa"); await submit(b, "bob", "txb");
  ONCHAIN["ESC-bob"] = { buyer: { toBase58: () => "BOB" }, status: "delivered", release_at: Date.now() / 1000 + 86400, mint: "M", treasury: "T", rent_payer: "OP" };
  let r = await call("orders.js", "GET", { id: b.id }, {}, "bob"); if (r.j.order.state !== "refund_due") throw new Error("not refund_due " + r.j.order.state);
  r = await call("orders.js", "POST", { action: "prepare" }, { id: b.id, op: "refund" }, "bob"); if (!(r.status === 200 && r.j.tx)) throw new Error("prepare " + JSON.stringify(r.j));
  r = await submit(b, "bob", "opendispute"); if (!(r.status === 200 && r.j.state === "refunded" && SERVER_TXS === 1)) throw new Error("refund " + JSON.stringify(r.j));
  if (row(b.id).resolution.reason !== "paid_second" || row(b.id).resolution.pct !== 0) throw new Error(JSON.stringify(row(b.id).resolution));
  if (row(a.id).state !== "paid") throw new Error("winner touched");
});
T("refund when the arbiter can't sign: stays refund_due, pending for the arbiter", async () => {
  const { a, b } = setup(); Object.assign(row(a.id), { state: "paid", pending_kind: null }); DB.listings[0].status = "sold";
  Object.assign(row(b.id), { state: "refund_due", pending_kind: null, race: { lost: true, charged: true, refund: "buyer" } });
  ONCHAIN["ESC-bob"] = { buyer: { toBase58: () => "BOB" }, status: "disputed", release_at: Date.now() / 1000 + 86400, mint: "M", treasury: "T", rent_payer: "OP" };
  const k = X.key; X.key = () => { throw A.err("payments_not_configured", 503); };
  try { const r = await call("orders.js", "POST", { action: "prepare" }, { id: b.id, op: "refund" }, "bob"); if (!(r.status === 200 && r.j.tx === null && r.j.state === "refund_due" && row(b.id).race.refund === "arbiter")) throw new Error(JSON.stringify([r.j, row(b.id).race])); }
  finally { X.key = k; }
});
// ---- 23-dic: the chain and the database never tell different stories, and nobody pays twice
const open = (who, l, x) => call("orders.js", "POST", {}, Object.assign({ listing_id: l.id }, x), who);
T("no answer after sending: 'confirming', never 'nothing was charged'; paying again is refused, and later it shows as paid", async () => {
  const { l, a } = setup(); FATE.txa = "pending"; const r = await submit(a, "ana", "txa");
  if (!(r.status === 202 && r.j.state === "confirming")) throw new Error(JSON.stringify(r));
  let again = await open("ana", l); if (!(again.status === 409 && again.j.error === "payment_confirming" && again.j.order_id === a.id)) throw new Error(JSON.stringify(again));
  FATE.txa = "confirmed"; again = await open("ana", l); if (!(again.status === 409 && again.j.error === "already_paid" && again.j.order_id === a.id)) throw new Error(JSON.stringify(again));
  if (SENT.length !== 1 || row(a.id).state !== "paid") throw new Error("sent " + SENT.length + " " + row(a.id).state);
});
T("the database dies right after sending: the signature was already written, the order is recorded later", async () => {
  const { a } = setup(); const sb = A.sb; A.sb = async (p, i) => { if (SENT.length && i && i.method === "PATCH") throw A.err("db_unreachable", 502); return sb(p, i); };
  let r; try { r = await submit(a, "ana", "txa"); } finally { A.sb = sb; }
  if (!(r.status === 202 && r.j.state === "confirming" && row(a.id).sigs.length === 1)) throw new Error(JSON.stringify([r, row(a.id).sigs]));
  const g = await call("orders.js", "GET", { id: a.id }, {}, "ana"); if (g.j.order.state !== "paid") throw new Error(g.j.order.state);
});
T("the database dies before sending: nothing is sent", async () => {
  const { a } = setup(); const sb = A.sb; A.sb = async (p, i) => { if (i && i.body && i.body.sigs) throw A.err("db_unreachable", 502); return sb(p, i); };
  let r; try { r = await submit(a, "ana", "txa"); } finally { A.sb = sb; }
  if (r.status !== 502 || SENT.length) throw new Error(JSON.stringify([r, SENT]));
});
T("a checkout that ran out but did pay is recorded when its buyer comes back, not charged again", async () => {
  const { l, a } = setup(); row(a.id).pending_until = later(-60); ONCHAIN["ESC-ana"] = { buyer: { toBase58: () => "ANA" }, order_id: a.order_seq, status: "delivered", release_at: Date.now() / 1000 + 86400 };
  const r = await open("ana", l); if (!(r.status === 409 && r.j.error === "already_paid" && row(a.id).state === "paid")) throw new Error(JSON.stringify([r, row(a.id).state]));
});
T("the seller raises the price with the checkout open: refused with the new total", async () => {
  const { l } = setup(); DB.orders.length = 0; Object.assign(DB.listings[0], { status: "active", reserved_until: null, price_usdc: 500, payout_wallet: "So11111111111111111111111111111111111111112" });
  DB.profiles.find(p => p.id === "seller").display_name = "s"; DB.listings[0].seller = { id: "seller" }; DB.profiles.find(p => p.id === "ana").solana_address = "SysvarC1ock11111111111111111111111111111111";
  const cfg = X.config; X.config = async () => ({ releaseDelay: 86400, buyerFeeBps: 250, sellerFeeBps: 250 });
  let r; try { r = await open("ana", l, { total: 10.3 }); } finally { X.config = cfg; }
  if (!(r.status === 409 && r.j.error === "price_changed" && r.j.total === 512.55 && !DB.orders.length)) throw new Error(JSON.stringify(r));
});
T("the listing is taken down while the payment is on its way: refund_due, never 'paid' without a ticket", async () => {
  const { a } = setup(); FATE.txa = "slow"; const p = submit(a, "ana", "txa"); await new Promise(r => setTimeout(r, 100)); DB.listings[0].status = "removed"; await p;
  if (row(a.id).state !== "refund_due" || row(a.id).race.why !== "gone") throw new Error(JSON.stringify([row(a.id).state, row(a.id).race]));
});
T("a leftover 'sent' signature of the payment never blocks a complaint", async () => {
  const { a } = setup(); Object.assign(row(a.id), { state: "paid", pending_kind: null, sigs: [{ k: "create", sig: "s1", st: "sent" }] });
  ONCHAIN["ESC-ana"] = { buyer: { toBase58: () => "ANA" }, status: "delivered", release_at: Date.now() / 1000 + 86400, mint: "M", treasury: "T", rent_payer: "OP" };
  const r = await call("orders.js", "POST", { action: "issue" }, { id: a.id }, "ana"); if (r.status !== 200 || !r.j.tx) throw new Error(JSON.stringify(r));
});
T("a complaint opened directly on Solana becomes a complaint here too", async () => {
  const { a } = setup(); Object.assign(row(a.id), { state: "paid", pending_kind: null });
  ONCHAIN["ESC-ana"] = { buyer: { toBase58: () => "ANA" }, status: "disputed", release_at: Date.now() / 1000, mint: "M", treasury: "T", rent_payer: "OP" };
  await require("../api/orders").adoptDispute(a.id); if (row(a.id).state !== "dispute" || !row(a.id).evidence_due) throw new Error(JSON.stringify(row(a.id)));
});
T("without schema_v30: no lock, same as before", async () => {
  V30 = false; try {
    delete require.cache[require.resolve("../api/_race")];
    const { a } = setup(); DB.orders.pop(); // as before: one live order per listing
    const r = await submit(a, "ana", "txa"); if (!(r.status === 200 && r.j.state === "paid")) throw new Error(JSON.stringify(r));
    if (PATHS.some(p => /paying_order=/.test(p))) throw new Error("lock used without v30");
  } finally { V30 = true; delete require.cache[require.resolve("../api/_race")]; }
});
T("no custody, no listing: the public market only asks for held tickets or checked QRs", async () => {
  setup(); PATHS.length = 0;
  const L = require("../api/listings");
  const r = await call("listings.js", "GET", { event: "ethdenver27" }, {}, null);
  const q = PATHS.find(p => /^listings\?and=/.test(p)) || "";
  if (!(r.status === 200 && q.includes("and=(status.in.(active,reserved),or(kind.eq.qr,custody.eq.held))"))) throw new Error("query " + q);
  const cs = L.custodyState;
  const want = [[{ kind: "transfer", status: "active", custody: "send" }, "pending_custody"], [{ kind: "transfer", status: "active", custody: "claim" }, "pending_custody"], [{ kind: "transfer", status: "active", custody: "review" }, "review"],
    [{ kind: "transfer", status: "active", custody: "held", draft: true }, "ready"], [{ kind: "transfer", status: "active", custody: "held" }, "live"], [{ kind: "qr", status: "active" }, "live"], [{ kind: "qr", status: "review" }, "review"], [{ kind: "transfer", status: "sold", custody: "held" }, "sold"]];
  for (const [x, s] of want) if (cs(x) !== s) throw new Error(JSON.stringify(x) + " -> " + cs(x) + " (want " + s + ")");
  await call("listings.js", "GET", { activity: "1" }, {}, null);
  if (!PATHS.some(p => /^listings\?status=in\.\(active,reserved,sold\)&or=\(kind\.eq\.qr,custody\.eq\.held\)/.test(p))) throw new Error("activity shows listings without custody");
});

// 22-dic (review of #634): an offer on a listing whose checkout ran out of time
function offerCase(until) {
  const { l, a } = setup(); DB.orders.pop(); // only Ana was checking out
  Object.assign(DB.listings[0], { reserved_until: later(until), payout_wallet: "SELL", seller: { id: "seller", display_name: "S", blocked_at: null } });
  Object.assign(row(a.id), { pending_until: later(until) });
  process.env.SIDES_INBOX = "1";
  return { a, offer: () => require("../api/_offers").make(DB.profiles.find(p => p.id === "bob"), l.id, 8).then(() => "made", e => e.message) };
}
T("offer: the unconfirmed checkout DID pay -> the sale is recorded and the offer is refused", async () => {
  const { a, offer } = offerCase(-60);
  ONCHAIN["ESC-ana"] = { buyer: { toBase58: () => "ANA" }, order_id: a.order_seq, status: "delivered", release_at: Date.now() / 1000 + 86400 };
  const e = await offer(); if (e !== "listing_unavailable") throw new Error("answer " + e);
  if (row(a.id).state !== "paid" || DB.listings[0].status !== "sold") throw new Error("not recorded " + row(a.id).state + "/" + DB.listings[0].status);
});
T("offer: another request records the same payment in between -> still refused, the listing isn't freed", async () => {
  const { a, offer } = offerCase(-60), sb = A.sb; let hit = false;
  ONCHAIN["ESC-ana"] = { buyer: { toBase58: () => "ANA" }, order_id: a.order_seq, status: "delivered", release_at: Date.now() / 1000 + 86400 };
  A.sb = async (p, i) => { const r = await sb(p, i); if (!hit && !(i && i.method) && /^orders\?/.test(p) && p.includes("pending_until=lt.")) { hit = true; row(a.id).state = "paid"; } return r; };
  try { const e = await offer(); if (!hit || e !== "listing_unavailable") throw new Error("answer " + e); } finally { A.sb = sb; }
  if (row(a.id).state !== "paid" || DB.listings[0].status === "active") throw new Error("freed " + row(a.id).state + "/" + DB.listings[0].status);
});
T("offer: the checkout never paid -> it expires and the listing is free again", async () => {
  const { a, offer } = offerCase(-60);
  const e = await offer(); if (["listing_unavailable", "listing_reserved", "escrow_unavailable"].includes(e)) throw new Error("answer " + e);
  if (row(a.id).state !== "expired" || DB.listings[0].status !== "active") throw new Error("not freed " + row(a.id).state + "/" + DB.listings[0].status);
});
T("offer: the chain can't be read -> nothing is freed", async () => {
  const { a, offer } = offerCase(-60), rd = X.readOrder; X.readOrder = async () => { throw new Error("rpc down"); };
  try { const e = await offer(); if (e !== "escrow_unavailable") throw new Error("answer " + e); } finally { X.readOrder = rd; }
  if (row(a.id).state !== "pending" || DB.listings[0].status !== "reserved") throw new Error("freed on a guess");
});
T("offer: someone is still paying -> says so, not «isn't for sale anymore»", async () => {
  const { a, offer } = offerCase(120);
  const e = await offer(); if (e !== "listing_reserved" || row(a.id).state !== "pending") throw new Error("answer " + e);
});

// 23-dic (review of #759): the limit on accounts Dentro opens must never hold back a refund
for (const main of [true, false]) T("offers: five expired at once, sellers without a USDC account -> all five refunded (" + (main ? "main" : "test") + " app)", async () => {
  const { a } = setup(), W = x => ({ toBase58: () => x, toString: () => x }), old = { net: X.net, ixAtas: X.ixAtas, key: X.key, conn: X.conn, limit: A.limit }, hits = {}, asked = [], N = X.net();
  DB.orders.length = 0; process.env.SIDES_INBOX = "1";
  for (let i = 0; i < 5; i++) {
    DB.orders.push({ id: "o" + i, listing_id: a.listing_id, buyer_id: "ana", seller_id: "seller", state: "offer", price_usdc: 8, fee_buyer_usdc: 0.2, fee_network_usdc: 0.05, buyer_wallet: "ANA", seller_wallet: "SELL" + i, escrow_order: "OF" + i, sigs: [] });
    DB.offers.push({ id: "f" + i, order_id: "o" + i, listing_id: a.listing_id, buyer_id: "ana", seller_id: "seller", amount_usdc: 8, status: "pending", expires_at: later(-60) });
    ONCHAIN["OF" + i] = { status: "offer", buyer: W("ANA"), seller: W("SELL" + i), mint: W("M"), treasury: W("T"), rent_payer: W("R") };
  }
  X.net = () => Object.assign({}, N, { main }); X.key = () => ({ publicKey: "OP" }); X.conn = () => ({ getTransaction: async () => null });
  X.ixAtas = async (p, m, owners) => { asked.push(...owners); return owners.filter(o => /^SELL/.test(o)).map(() => ({})); }; // the buyer has theirs: they paid from it
  A.limit = async (k, max) => { hits[k] = (hits[k] || 0) + 1; if (hits[k] > max) throw A.err("rate_limited", 429); };
  try { for (let i = 0; i < 5; i++) await require("../api/_offers").refund(DB.offers[i], "expired", "auto").catch(e => { throw new Error("offer " + (i + 1) + ": " + e.message); }); }
  finally { Object.assign(X, { net: old.net, ixAtas: old.ixAtas, key: old.key, conn: old.conn }); A.limit = old.limit; }
  if (DB.orders.some(o => o.state !== "cancelled") || SERVER_TXS !== 5) throw new Error("not all refunded " + DB.orders.map(o => o.state));
  if (main && asked.some(o => /^SELL/.test(o))) throw new Error("opened the seller's account for a refund");
});

(async () => {
  let fail = 0;
  for (const [n, f] of cases) { try { await f(); console.log("PASS " + n); } catch (e) { fail++; console.log("FAIL " + n + " · " + (e && e.stack || e).toString().split("\n").slice(0, 3).join(" | ")); } }
  console.log((cases.length - fail) + "/" + cases.length + " OK"); process.exit(fail ? 1 : 0);
})();
