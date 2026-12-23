// Offline test of the OPTIONAL SELLER COLLATERAL (5-dic-2026, Redox; api/_collateral.js, docs/colateral.md): the app-side state
// machine around the on-chain bond (post / submit / take back / listing removed / purchase lock / settlement outcomes / double
// execution). The chain is a fake (bonds in memory); the real program is tested on devnet by programa/scripts/pruebas_devnet_colateral.cjs.
// No network, no secrets. Usage: node tools/probar_colateral.js
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
process.env.SIDES_COLLATERAL = "1";
const crypto = require("crypto");
const A = require("../api/_auth");
const DB = { listings: [], orders: [], profiles: [], chat_messages: [] };
const clone = x => JSON.parse(JSON.stringify(x));
function getPath(r, k) { const parts = k.split(/->>?/); let x = r[parts[0]]; for (const p of parts.slice(1)) x = x && typeof x === "object" ? x[p] : undefined; return x === undefined || x === null ? null : typeof x === "object" ? JSON.stringify(x) : String(x); }
function filt(rows, qs) {
  for (const [k, v] of qs) {
    if (["select", "order", "limit"].includes(k)) continue;
    if (k === "and") { rows = rows.filter(r => r.status === "active" && (r.kind === "qr" || r.custody === "held")); continue; } // 15-dic public list: live + held (#665)
    if (k === "or") { rows = rows.filter(r => r.status === "active"); continue; }
    const [op, ...rest] = v.split("."), val = rest.join(".");
    rows = rows.filter(r => { const x = getPath(r, k);
      if (op === "eq") return x === val; if (op === "neq") return x !== val; if (op === "in") return val.replace(/^\(|\)$/g, "").split(",").includes(x);
      if (op === "is") return val === "null" ? x === null : true; if (op === "lt" || op === "gt" || op === "not") return true; throw new Error("op " + op); });
  }
  return rows;
}
const QUERIES = [];
A.sb = async (path, init) => {
  init = init || {}; QUERIES.push(path); const [t, q] = path.split("?"), qs = [...new URLSearchParams(q || "")];
  const T = DB[t]; if (!T) throw new Error("table " + t); const m = init.method || "GET";
  if (m === "GET") return clone(filt(T, qs).map(r => t === "listings" && /seller:profiles/.test(q) ? Object.assign({}, r, { seller: { id: r.seller_id, display_name: "S", created_at: "2026-01-01" } }) : r));
  if (m === "POST") { const rows = [].concat(init.body).map(b => Object.assign({ id: crypto.randomUUID() }, clone(b))); T.push(...rows); return clone(rows); }
  if (m === "PATCH") { const rows = filt(T, qs); for (const r of rows) Object.assign(r, clone(init.body)); return clone(rows); }
  if (m === "DELETE") return [];
  throw new Error("method " + m);
};
A.guard = async () => {}; A.limit = async () => {}; A.statsFor = async () => ({});
let USER = "seller-1", WALLET = "D687JP52JatFGb8ZsbEc5QeuXRWCnsnWvzsanQeyZZn5";
A.requireUser = async () => ({ profile: { id: USER, solana_address: WALLET } });

// ---- fake chain: bonds by address; listing bonds keyed by seller|listing, order bonds by order
const X = require("../api/_chain");
const BONDS = {}; let SIG = 0, BAL = 100, NEXT = "confirmed"; const SENT = [];
X.config = async () => ({ paused: false, operator: { toBase58: () => "OP" }, mint: { toBase58: () => "MINT" } });
X.balances = async () => ({ usdc: BAL, sol: 0 });
X.listingSeq = id => BigInt("0x" + id.replace(/-/g, "").slice(0, 16));
X.bondListingPda = (s, n) => ({ toBase58: () => "LB:" + s + ":" + n });
X.ixPostBond = (c, s, n, units, bps) => ({ bond: { toBase58: () => "LB:" + s + ":" + n }, ix: { k: "post", s, n: String(n), units: String(units), bps } });
X.userTx = async (ixs, user) => ({ tx: Buffer.from(JSON.stringify(ixs)).toString("base64"), hash: crypto.createHash("sha256").update(JSON.stringify(ixs)).digest("hex"), user });
X.submitUserTx = async (b64, hash, user) => { const ixs = JSON.parse(Buffer.from(b64, "base64").toString()); if (crypto.createHash("sha256").update(JSON.stringify(ixs)).digest("hex") !== hash) throw A.err("tx_mismatch", 400);
  const sig = "sig" + (++SIG); SENT.push(sig); if (NEXT === "confirmed") for (const i of ixs) if (i.k === "post") BONDS["LB:" + i.s + ":" + i.n] = { address: "LB:" + i.s + ":" + i.n, seller: i.s, order: null, to_buyer_bps: i.bps, rent_payer: "OP", amount: Number(i.units) }; return sig; };
X.waitSig = async () => NEXT;
X.readBond = async a => BONDS[a] ? clone(BONDS[a]) : null;
X.key = () => ({ publicKey: "OP" }); X.ixAta = () => ({ k: "ata" }); X.ixAtas = async () => []; X.pk = a => a;
X.ixWithdrawBond = (c, caller, bond) => ({ k: "withdraw", bond, caller });
X.serverTx = async ixs => { const sig = "srv" + (++SIG); for (const i of ixs) if (i.k === "withdraw") { if (!BONDS[i.bond] || BONDS[i.bond].order) throw new Error("tx_failed"); delete BONDS[i.bond]; } return sig; };
X.ixLockBond = (c, order, lb, rp, min) => ({ bond: { toBase58: () => "OB:" + order }, ix: { k: "lock", order, lb, min } });
X.explorer = s => "https://explorer.solana.com/tx/" + s + "?cluster=devnet";
const Co = require("../api/_collateral");

function res() { return { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } }; }
async function call(method, query, body) { delete require.cache[require.resolve("../api/listings")]; const H = require("../api/listings"); const r = res();
  await H({ method, query: query || {}, body: body || {}, headers: { "x-real-ip": "1.1.1.1" } }, r); return { s: r.statusCode, j: JSON.parse(r.body || "{}") }; }
function listing(over) { const l = Object.assign({ id: crypto.randomUUID(), seller_id: "seller-1", status: "active", event_id: "token27", kind: "qr", side_id: "s1", price_usdc: 40, payout_wallet: WALLET, created_at: new Date().toISOString(), collateral: null, collateral_usdc: null }, over || {}); DB.listings.push(l); return l; }
const row = id => DB.listings.find(x => x.id === id);
const cases = []; const T = (n, f) => cases.push([n, f]);
async function postAndLock(l, amount) { const p = await call("POST", { collateral: "prepare" }, { id: l.id, amount }); if (p.s !== 200) throw new Error("prepare " + JSON.stringify(p.j));
  const s = await call("POST", { collateral: "submit" }, { id: l.id, tx: p.j.tx }); if (s.s !== 200) throw new Error("submit " + JSON.stringify(s.j)); return { p, s }; }

// 22-dic (contract review)
T("22-dic lock: the buyer signs the amount shown; a smaller bond, or a price under it, refuses the purchase", async () => {
  const cfg = await X.config(), a = listing(); await postAndLock(a, 20); const ok = await Co.lockFor(a.id, cfg, "O1", WALLET, 40); if (!(ok && ok.ix.min === 20e6)) return false;
  BONDS[row(a.id).collateral.bond].amount = 5e6; const less = await Co.lockFor(a.id, cfg, "O2", WALLET, 40); if (!(less.gone && row(a.id).collateral_usdc === 5)) return false;
  const b = listing(); await postAndLock(b, 20); BONDS[row(b.id).collateral.bond].posted = 20e6; const low = await Co.lockFor(b.id, cfg, "O3", WALLET, 19.99); return low.gone === true && row(b.id).collateral_usdc === null; });
T("22-dic postponed event: beyond what the seller signed the collateral goes back once, then the listing sells without it", async () => { const cfg = await X.config(), l = listing(); await postAndLock(l, 20); BONDS[row(l.id).collateral.bond].max_release_at = 1000;
  if (!(await Co.lockFor(l.id, cfg, "O5", WALLET, 40, 1000)).ix) return false; const late = await Co.lockFor(l.id, cfg, "O6", WALLET, 40, 1001); return late.gone === true && row(l.id).collateral.ret_why === "event_postponed" && (await Co.lockFor(l.id, cfg, "O7", WALLET, 40, 1001)) === null; });
T("22-dic price: can't go under the collateral -> 409; at the collateral or above it can", async () => { const l = listing(); await postAndLock(l, 20); const x = await call("PATCH", { id: l.id }, { price: 19 }), y = await call("PATCH", { id: l.id }, { price: 20 }); return x.s === 409 && x.j.error === "price_under_collateral" && x.j.collateral === 20 && y.s === 200; });
T("LIMITS (Redox 5-dic 22:00): < 5 USDC or > the listing price (40) -> 400 bad_collateral with min/max; 4.99, 40.01, 10001 refused", async () => { const l = listing();
  const r = []; for (const amount of [0.5, 4.99, 40.01, 10001]) r.push(await call("POST", { collateral: "prepare" }, { id: l.id, amount }));
  return r.every(x => x.s === 400 && x.j.error === "bad_collateral" && x.j.min === 5 && x.j.max === 40) && row(l.id).collateral === null; });
T("LIMITS: exactly 5 USDC and exactly the price (40) are accepted", async () => { const a = await call("POST", { collateral: "prepare" }, { id: listing().id, amount: 5 }), b = await call("POST", { collateral: "prepare" }, { id: listing().id, amount: 40 });
  return a.s === 200 && b.s === 200 && a.j.usdc === 5 && b.j.usdc === 40; });
T("LIMITS: a listing priced under 5 USDC can't have collateral -> 400 collateral_price_too_low", async () => { const r = await call("POST", { collateral: "prepare" }, { id: listing({ price_usdc: 4 }).id, amount: 4 }); return r.s === 400 && r.j.error === "collateral_price_too_low" && r.j.min === 5 && r.j.max === 4; });
T("50 % (Redox 5-dic 22:00): the post_bond instruction always carries to_buyer_bps 5000", async () => { const l = listing(); await postAndLock(l, 10); return row(l.id).collateral.to_buyer_bps === 5000 && BONDS[row(l.id).collateral.bond].to_buyer_bps === 5000; });
T("prepare: someone else's listing -> 404", async () => { const l = listing({ seller_id: "seller-2" }); const r = await call("POST", { collateral: "prepare" }, { id: l.id, amount: 10 }); return r.s === 404; });
T("prepare: sold / removed / reserved listing -> 409 listing_not_live", async () => { for (const st of ["sold", "removed", "reserved"]) { const r = await call("POST", { collateral: "prepare" }, { id: listing({ status: st }).id, amount: 10 }); if (r.j.error !== "listing_not_live") return false; } return true; });
T("prepare: payout wallet is not the signing wallet -> 409 no_wallet", async () => { const r = await call("POST", { collateral: "prepare" }, { id: listing({ payout_wallet: "Other111" }).id, amount: 10 }); return r.j.error === "no_wallet"; });
T("prepare: not enough USDC -> 402 with need/have (vendedor con poco saldo)", async () => { BAL = 3; const r = await call("POST", { collateral: "prepare" }, { id: listing().id, amount: 10 }); BAL = 100; return r.s === 402 && r.j.error === "insufficient_funds" && r.j.need === 10 && r.j.have === 3; });
T("prepare: tx for the SELLER to sign; nothing visible to buyers yet (state signing, no badge)", async () => { const l = listing(); const r = await call("POST", { collateral: "prepare" }, { id: l.id, amount: 20 });
  return r.s === 200 && r.j.sign_with === WALLET && r.j.to_buyer_pct === 50 && row(l.id).collateral.state === "signing" && row(l.id).collateral_usdc === null; });
T("submit: a different transaction than the one prepared -> 400 tx_mismatch", async () => { const l = listing(); await call("POST", { collateral: "prepare" }, { id: l.id, amount: 20 });
  const r = await call("POST", { collateral: "submit" }, { id: l.id, tx: Buffer.from(JSON.stringify([{ k: "post", s: WALLET, n: "1", units: "1", bps: 0 }])).toString("base64") }); return r.s === 400 && r.j.error === "tx_mismatch"; });
T("submit confirmed -> locked on-chain, buyers see '20 USDC' (public list) and the seller sees state + link", async () => { const l = listing(); const { s } = await postAndLock(l, 20);
  const pub = await call("GET", {}, {}), mine = await call("GET", { mine: "1" }, {});
  const pl = pub.j.listings.find(x => x.id === l.id), ml = mine.j.listings.find(x => x.id === l.id);
  return s.j.state === "locked" && row(l.id).collateral_usdc === 20 && pl.collateral.usdc === 20 && pl.collateral.to_buyer_pct === 50 && !pl.collateral.state && ml.collateral.state === "locked" && /explorer/.test(ml.collateral.url); });
T("submit: the transaction failed on-chain -> no collateral, nothing shown", async () => { const l = listing(); const p = await call("POST", { collateral: "prepare" }, { id: l.id, amount: 5 }); NEXT = "failed";
  const r = await call("POST", { collateral: "submit" }, { id: l.id, tx: p.j.tx }); NEXT = "confirmed"; return r.s === 400 && row(l.id).collateral === null && row(l.id).collateral_usdc === null; });
T("prepare twice on a locked listing -> 409 collateral_exists", async () => { const l = listing(); await postAndLock(l, 10); const r = await call("POST", { collateral: "prepare" }, { id: l.id, amount: 10 }); return r.j.error === "collateral_exists"; });
T("RETIRADO: seller takes it back while unsold -> returned, badge gone; DOUBLE take-back -> 409", async () => { const l = listing(); await postAndLock(l, 12);
  const a = await call("POST", { collateral: "withdraw" }, { id: l.id }), b = await call("POST", { collateral: "withdraw" }, { id: l.id });
  return a.s === 200 && a.j.collateral.state === "returned" && row(l.id).collateral_usdc === null && !BONDS[row(l.id).collateral.bond] && b.s === 409 && b.j.error === "no_collateral"; });
T("RETIRADO: removing the listing returns the collateral on-chain (operator signs)", async () => { const l = listing(); await postAndLock(l, 8);
  const r = await call("DELETE", { id: l.id }, {}); return r.s === 200 && r.j.collateral && r.j.collateral.state === "returned" && row(l.id).collateral.ret_why === "listing_removed" && !BONDS[row(l.id).collateral.bond]; });
T("take back while a buyer is paying (reserved) -> 409 listing_reserved", async () => { const l = listing(); await postAndLock(l, 8); Object.assign(row(l.id), { status: "reserved", reserved_until: new Date(Date.now() + 60e3).toISOString() }); const r = await call("POST", { collateral: "withdraw" }, { id: l.id }); return r.j.error === "listing_reserved"; });
T("purchase: lock_bond instruction with the listing's bond (atomic with the payment)", async () => { const l = listing(); await postAndLock(l, 15); const k = await Co.lockFor(l.id, {}, "ORDER1");
  return k && k.ix.k === "lock" && k.ix.lb === row(l.id).collateral.bond && k.info.usdc === 15 && k.info.to_buyer_bps === 5000 && k.info.bond === "OB:ORDER1"; });
T("purchase: the seller pulled the collateral out outside Dentro -> refused (gone), badge removed", async () => { const l = listing(); await postAndLock(l, 15); delete BONDS[row(l.id).collateral.bond];
  const k = await Co.lockFor(l.id, {}, "ORDER2"); return k && k.gone && row(l.id).collateral.state === "gone" && row(l.id).collateral_usdc === null; });
T("REVISION 6-dic: chain unreadable while buying (RPC error) -> lockFor throws, the listing keeps its collateral (never sold without lock_bond)", async () => { const l = listing(); await postAndLock(l, 15); const rb = X.readBond;
  X.readBond = async () => { throw new Error("rpc down"); }; let threw = false; try { await Co.lockFor(l.id, {}, "ORDER4", WALLET); } catch (_) { threw = true; } X.readBond = rb;
  return threw && row(l.id).collateral.state === "locked" && row(l.id).collateral_usdc === 15; });
T("REVISION 6-dic: api/orders.js refuses the purchase (503 escrow_unavailable) when lockFor throws, instead of selling without the collateral", async () => {
  const src = require("fs").readFileSync(require.resolve("../api/orders.js"), "utf8");
  return !/lockFor\([^)]*\); \} catch \(_\) \{ lk = null; \}/.test(src) && /catch \(_\) \{ lkErr = true; \}/.test(src) && /lkErr \? send\(res, 503, \{ ok: false, error: "escrow_unavailable" \}\)/.test(src) && /lockFor\(lid, cfg, order, sellerW, price, end \+ cfg\.releaseDelay\)/.test(src); });
T("REVISION 6-dic: bond posted from another wallet than the order's payout wallet -> returned to its owner, purchase refused", async () => { const l = listing(); await postAndLock(l, 15); const bond = row(l.id).collateral.bond;
  const k = await Co.lockFor(l.id, {}, "ORDER5", "NewWallet111"); return k && k.gone && !BONDS[bond] && row(l.id).collateral.state === "returned" && row(l.id).collateral.ret_why === "wallet_changed" && row(l.id).collateral_usdc === null; });
T("same wallet -> normal lock", async () => { const l = listing(); await postAndLock(l, 6); const k = await Co.lockFor(l.id, {}, "ORDER6", WALLET); return k && k.ix && k.ix.k === "lock"; });
T("purchase of a listing without collateral -> no lock", async () => { const l = listing(); return (await Co.lockFor(l.id, {}, "O3")) === null; });
// orders + settlement
function paidOrder(l, usdc, bps, units) { const id = crypto.randomUUID(), esc = "ESC" + id.slice(0, 6); BONDS["OB:" + esc] = { address: "OB:" + esc, seller: WALLET, order: esc, to_buyer_bps: bps, rent_payer: "OP", amount: Math.round(usdc * 1e6) };
  const o = { id, listing_id: l.id, escrow_order: esc, state: "paid", price_usdc: l.price_usdc, collateral: { usdc, units: String(units || Math.round(usdc * 1e6)), to_buyer_bps: bps, bond: "OB:" + esc, from: row(l.id).collateral && row(l.id).collateral.bond, state: "pending" } }; DB.orders.push(o); return o; }
const ord = id => DB.orders.find(x => x.id === id);
T("payment confirmed -> order collateral locked, listing 'in_order'", async () => { const l = listing(); await postAndLock(l, 10); const o = paidOrder(l, 10, 10000); await Co.onPaid(clone(o)); return ord(o.id).collateral.state === "locked" && row(l.id).collateral.state === "in_order"; });
const settleCase = (name, usdc, bps, reason, share, buyer, seller, over) => T(name, async () => { const l = listing(over && over.price ? { price_usdc: over.price } : {}); await postAndLock(l, usdc); const o = paidOrder(l, usdc, bps, over && over.units); await Co.onPaid(clone(o));
  const r = await Co.onSettled(o.id, reason, share, "sigX"); const c = ord(o.id).collateral;
  const ok = r && c.result.to_buyer_usdc === buyer && c.result.to_seller_usdc === seller && c.state === (buyer > 0 ? "to_buyer" : "returned") && row(l.id).collateral.state === (buyer > 0 ? "to_buyer" : "returned_after_sale");
  const again = await Co.onSettled(o.id, reason, share, "sigX"); // DOUBLE: a second sync (sweep + admin) changes nothing
  return ok && again === null && DB.chat_messages.filter(m => m.room === "order:" + o.id).length === 1; });
settleCase("VENDIDO OK (auto release): all back to the seller", 10, 5000, "auto_released", null, 0, 10);
settleCase("QUEJA GANADA POR EL COMPRADOR (arbiter 0 %): buyer gets 50 % (5), the other 5 back to the seller", 10, 5000, "arbiter_resolved", 0, 5, 5);
settleCase("QUEJA GANADA POR EL VENDEDOR (arbiter 100 %): all back to the seller", 10, 5000, "arbiter_resolved", 10000, 0, 10);
settleCase("REPARTO 70 % to seller: buyer gets 50 % x 30 % = 1.5, seller 8.5", 10, 5000, "arbiter_resolved", 7000, 1.5, 8.5);
settleCase("REPARTO 50 %: buyer 2.5, seller 7.5", 10, 5000, "arbiter_resolved", 5000, 2.5, 7.5);
settleCase("buyer withdraws the complaint ('it works now'): back to the seller", 10, 5000, "buyer_confirmed", 10000, 0, 10);
settleCase("dispute timed out (nobody decided in 30 days): back to the seller", 10, 5000, "dispute_timed_out", null, 0, 10);
settleCase("old devnet bond posted at 100 % (before 22:00) keeps its own rule: buyer 10", 10, 10000, "arbiter_resolved", 0, 10, 0);
settleCase("CAP: vault above the price (20 USDC order, 30 in the vault, e.g. donated) -> buyer 50 % of the PRICE = 10, seller 20", 20, 5000, "arbiter_resolved", 0, 10, 20, { price: 20, units: 30e6 });
T("split() = the program's integer arithmetic incl. the price cap (1,000 random cases, base units, rounded down)", async () => { for (let i = 0; i < 1000; i++) { const u = BigInt(Math.floor(Math.random() * 1e10)), b = Math.floor(Math.random() * 10001), s = Math.floor(Math.random() * 10001), pr = BigInt(Math.floor(Math.random() * 1e10)) + 1n;
  const base = pr < u ? pr : u; const r = Co.split(u.toString(), b, "arbiter_resolved", s, pr.toString()), want = (base * BigInt(b) / 10000n) * BigInt(10000 - s) / 10000n; if (BigInt(r.to_buyer) !== want || BigInt(r.to_buyer + r.to_seller) !== u) return false; } return true; });
T("a bond still in the listing phase on a listing sold WITHOUT it is returned to the seller", async () => { const l = listing(); await postAndLock(l, 9); row(l.id).status = "sold";
  const x = await Co.reconcile(clone(row(l.id))); return x && x.collateral.state === "returned" && x.collateral.ret_why === "sold_without_lock" && !BONDS[row(l.id).collateral.bond]; });
T("feature off (main app): every collateral route is 404 and no query asks for the collateral columns (DB without schema_v19)", async () => { process.env.SIDES_COLLATERAL = "0"; const l = listing(); const r = await call("POST", { collateral: "prepare" }, { id: l.id, amount: 10 });
  QUERIES.length = 0; await call("GET", {}, {}); await call("GET", { mine: "1" }, {}); process.env.SIDES_COLLATERAL = "1";
  return r.s === 404 && QUERIES.length > 1 && QUERIES.every(q => !/collateral/.test(q)); });

(async () => {
  let ok = 0;
  for (const [n, f] of cases) { let p = false, e = null; try { p = await f(); } catch (er) { e = er; } console.log((p ? "PASS " : "FAIL ") + n + (e ? " · " + (e.stack || e).toString().split("\n").slice(0, 2).join(" ") : "")); if (p) ok++; }
  console.log("\n" + ok + "/" + cases.length + " ok"); process.exit(ok === cases.length ? 0 : 1);
})();
