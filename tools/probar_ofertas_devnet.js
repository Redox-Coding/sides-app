#!/usr/bin/env node
// 8-dic-2026 · Offers with the money in the escrow (api/_offers.js) end to end on the TEST app's backend: the real API handlers of
// THIS checkout run here as simulated people (tools/simular_mercado.js does the same), against the test database and the devnet
// escrow (create_offer / accept_offer / cancel_offer). Never the main app: refuses anything but the test DB + devnet.
//   node tools/probar_ofertas_devnet.js [--out fichero.json]      (~4 min: includes waiting for a 70 s offer to expire)
// It sells 1-2 cheap listings of simulated people to other simulated people (normal in the simulated market).
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const HOME = process.env.HOME, KD = process.env.SIDES_KEYS_DIR || path.join(HOME, ".config/chain-detective/sides");
const readEnv = f => { const o = {}; try { for (const line of fs.readFileSync(f, "utf8").split("\n")) { const m = /^(?:export\s+)?([A-Z0-9_]+)=(.*)$/.exec(line.trim()); if (m) o[m[1]] = m[2].replace(/\s+#.*$/, "").replace(/^["']|["']$/g, ""); } } catch (_) {} return o; };
const TEST = readEnv(path.join(KD, "supabase.env")), MAIN = readEnv(path.join(KD, "supabase-main.env"));
if (!TEST.SUPABASE_URL || (MAIN.SUPABASE_URL && MAIN.SUPABASE_URL.replace(/\/$/, "") === TEST.SUPABASE_URL.replace(/\/$/, ""))) { console.error("REFUSED: no test database"); process.exit(2); }
for (const k of Object.keys(process.env)) if (/^SIDES_/.test(k)) delete process.env[k];
Object.assign(process.env, { SUPABASE_URL: TEST.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: TEST.SUPABASE_SERVICE_ROLE_KEY });
for (const [k, f] of Object.entries({ SIDES_OPERATOR_KEY: "devnet-operator.json", SIDES_ARBITER_KEY: "devnet-arbiter.json", SIDES_FAUCET_KEY: "devnet-faucet.json" })) process.env[k] = fs.readFileSync(path.join(KD, f), "utf8").trim();
const Hk = readEnv(path.join(HOME, ".config/chain-detective/helius-dev.env")); if (Hk.HELIUS_DEV_API_KEY) process.env.HELIUS_API_KEY = Hk.HELIUS_DEV_API_KEY;
Object.assign(process.env, { SIDES_COLLATERAL: "1", SIDES_LUMA_ONLY: "1", SIDES_INBOX: "1", SIDES_RATE_LIMIT: "off", SIDES_OFFER_TTL_S: "70" });
const NET = require(path.join(ROOT, "api/_net"));
if (NET.net().main || NET.net().network !== "devnet") { console.error("REFUSED: not devnet"); process.exit(2); }
const A = require(path.join(ROOT, "api/_auth")), X = require(path.join(ROOT, "api/_chain")), W3 = require("@solana/web3.js");
const S = require(path.join(ROOT, "api/_escrow_sweep")), OF = require(path.join(ROOT, "api/_offers"));
let CUR = null;
A.requireUser = async () => { if (!CUR) throw A.err("missing_token", 401); return CUR; };
A.optionalUser = async () => CUR;
async function api(name, method, query, body, who) {
  if (!/^sim:/.test(who.privy_did)) throw new Error("refusing to act as a real user");
  CUR = { claims: { sub: who.privy_did }, profile: who, admin: false };
  const out = { status: 0, body: null };
  const req = { method, query: query || {}, body, headers: { "x-real-ip": "10.0.0.9", authorization: "Bearer sim" }, url: "/api/" + name };
  const res = { statusCode: 200, setHeader() {}, end(s) { out.status = this.statusCode; try { out.body = JSON.parse(s); } catch (_) { out.body = s; } } };
  try { await require(path.join(ROOT, "api", name + ".js"))(req, res); } finally { CUR = null; }
  return out;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const kp = slug => W3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(KD, "sim-personas", slug + ".json"), "utf8"))));
const res = { at: new Date().toISOString(), tests: [] }; let pass = 0, fail = 0;
const ok = (name, cond, x) => { (cond ? pass++ : fail++); res.tests.push(Object.assign({ name, ok: !!cond }, x || {})); console.log((cond ? "PASS " : "FAIL ") + name + (x ? " · " + JSON.stringify(x).slice(0, 220) : "")); return cond; };
const usdc = async w => (await X.balances(w)).usdc;
const signed = (b64, who) => { const tx = W3.Transaction.from(Buffer.from(b64, "base64")); tx.partialSign(who.kp); return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"); };
async function fund(who, need) { if ((await usdc(who.solana_address)) >= need) return; await X.waitSig(await X.faucet(who.solana_address, 100), 20000); }
async function offer(who, l, amount) {
  const m = await api("listings", "POST", { offer: "1" }, { id: l.id, amount, ticket_email: who.email }, who);
  if (!m.body || !m.body.ok) return { error: m.body && m.body.error, status: m.status };
  const s = await api("orders", "POST", { action: "submit" }, { id: m.body.order.id, tx: signed(m.body.tx, who) }, who);
  const off = ((await A.sb("offers?order_id=eq." + m.body.order.id + "&select=id,status,expires_at,order_id")) || [])[0];
  return { make: m.body, submit: s.body, offer: off, order: m.body.order };
}
const vault = async escrowOrder => { try { return Number((await X.conn().getTokenAccountBalance(X.vaultPda(escrowOrder))).value.amount) / 1e6; } catch (_) { return null; } };
const offerRow = id => A.sb("offers?id=eq." + id + "&select=id,status,order_id").then(r => r[0]);
const orderSt = id => A.sb("orders?id=eq." + id + "&select=id,state,resolution").then(r => r[0]);
const near = (a, b) => Math.abs(a - b) < 0.0005;

(async () => {
  const P = {}; for (const r of (await A.sb("profiles?privy_did=like.sim:dentro:*&select=" + A.PUB_PROFILE + ",email,solana_address")) || []) { const slug = r.privy_did.split(":")[2]; P[slug] = Object.assign(r, { kp: kp(slug), slug }); }
  const sims = Object.values(P); if (sims.length < 4) throw new Error("run tools/simular_mercado.js seed first");
  const ls = (await A.sb("listings?seller_id=in.(" + sims.map(p => p.id).join(",") + ")&status=eq.active&kind=eq.qr&collateral_usdc=is.null&price_usdc=lte.80&select=id,seller_id,price_usdc,event_id,kind,side_id&order=price_usdc.asc&limit=10")) || [];
  if (ls.length < 3) throw new Error("need 3 cheap simulated QR listings, got " + ls.length);
  const [L1, L2, L3] = ls; const seller1 = sims.find(p => p.id === L1.seller_id), seller2 = sims.find(p => p.id === L2.seller_id);
  const buyers = sims.filter(p => ![L1.seller_id, L2.seller_id, L3.seller_id].includes(p.id));
  const [B, C, D] = buyers; for (const w of [B, C, D]) await fund(w, 120);
  res.listings = [L1.id, L2.id, L3.id]; res.people = { seller1: seller1.display_name, B: B.display_name, C: C.display_name, D: D.display_name };
  const amt = l => Math.max(Math.ceil(+l.price_usdc / 2), Math.round(+l.price_usdc * 0.85));
  // 1 · offer locks the money; the seller is notified; withdraw gives it all back
  let b0 = await usdc(B.solana_address);
  const o1 = await offer(B, L1, amt(L1));
  ok("T1 offer locked on-chain (price + 2.5 % + $0.05 network charge, 9-dic)", o1.make && o1.make.offer.fee_network === 0.05 && o1.offer && o1.offer.status === "pending" && near(await vault(o1.make.order.escrow_order), o1.make.offer.total), { total: o1.make && o1.make.offer.total, err: o1.error });
  ok("T1 buyer's wallet went down by the locked amount", near(await usdc(B.solana_address), b0 - o1.make.offer.total));
  const n1 = await A.sb("notifications?profile_id=eq." + seller1.id + "&kind=eq.offer&ref=eq." + o1.offer.id + "&select=title,body");
  ok("T1 seller notified in the bell", n1 && n1.length === 1 && /money is locked/.test(n1[0].body) && n1[0].title.length <= 60, n1 && n1[0]);
  const dup = await api("listings", "POST", { offer: "1" }, { id: L1.id, amount: amt(L1) }, B);
  ok("T1 a second offer on the same listing is refused (withdraw first)", dup.body && dup.body.error === "offer_pending");
  const w = await api("listings", "POST", { offer: "withdraw" }, { offer_id: o1.offer.id }, B);
  ok("T2 withdraw -> everything back", w.body && w.body.ok && near(await usdc(B.solana_address), b0) && (await offerRow(o1.offer.id)).status === "withdrawn" && (await orderSt(o1.order.id)).state === "cancelled", w.body);
  // 2 · decline -> refund + bell; accept another -> sold; a third pending offer is refunded automatically
  b0 = await usdc(B.solana_address); const c0 = await usdc(C.solana_address), d0 = await usdc(D.solana_address), s0 = await usdc(seller1.solana_address);
  const oB = await offer(B, L1, amt(L1)), oC = await offer(C, L1, amt(L1) + 1), oD = await offer(D, L1, amt(L1));
  ok("T3 three people offer on the same listing at once", [oB, oC, oD].every(x => x.offer && x.offer.status === "pending"), [oB, oC, oD].map(x => x.error || x.offer.status));
  const dec = await api("listings", "POST", { offer: "decide" }, { offer_id: oB.offer.id, accept: false }, seller1);
  const nB = await A.sb("notifications?profile_id=eq." + B.id + "&kind=eq.offer_declined&ref=eq." + oB.offer.id + "&select=title,body");
  ok("T3 decline -> buyer refunded in full + told", dec.body && dec.body.ok && near(await usdc(B.solana_address), b0) && (await offerRow(oB.offer.id)).status === "declined" && nB.length === 1, { dec: dec.body, n: nB[0] });
  const tbal = async () => Number((await X.conn().getTokenAccountBalance((await X.config()).treasury)).value.amount) / 1e6;
  const T0 = await tbal();
  const acc = await api("listings", "POST", { offer: "decide" }, { offer_id: oC.offer.id, accept: true }, seller1);
  const T1 = await tbal();
  const ordC = await A.sb("orders?id=eq." + oC.order.id + "&select=state,price_usdc,release_at,escrow_order").then(r => r[0]);
  const onC = await X.readOrder(ordC.escrow_order), lst = await A.sb("listings?id=eq." + L1.id + "&select=status,price_usdc").then(r => r[0]);
  ok("T4 accept -> the offer is a paid order at the offer price, listing sold", acc.body && acc.body.ok && ordC.state === "paid" && onC && onC.status === "delivered" && lst.status === "sold" && +lst.price_usdc === +ordC.price_usdc, { acc: acc.body, state: ordC.state, chain: onC && onC.status, listing: lst });
  ok("T4 money stays in the escrow until after the event (seller not paid yet)", near(await vault(ordC.escrow_order), oC.make.offer.total - oC.make.offer.fee_network) && near(await usdc(seller1.solana_address), s0), { vault: await vault(ordC.escrow_order) });
  ok("T4 buyer paid exactly the offer + 2.5 % + $0.05 (network charge taken on acceptance, 9-dic)", near(await usdc(C.solana_address), c0 - oC.make.offer.total) && oC.make.offer.fee_network === 0.05);
  ok("T4 the $0.05 went to the treasury on acceptance", near(T1, T0 + 0.05), { t0: T0, t1: T1 });
  const nC = await A.sb("notifications?profile_id=eq." + C.id + "&kind=eq.offer_accepted&select=title");
  ok("T4 buyer told it's theirs", nC.length >= 1, nC[0]);
  ok("T5 the other pending offer on the sold listing was refunded automatically", (await offerRow(oD.offer.id)).status === "closed" && near(await usdc(D.solana_address), d0), { status: (await offerRow(oD.offer.id)).status });
  const my = await api("orders", "GET", {}, null, C);
  ok("T5 the accepted offer shows in the buyer's My tickets", my.body && my.body.orders && my.body.orders.some(o => o.id === oC.order.id && o.state === "paid"));
  const myB = await api("orders", "GET", {}, null, B);
  ok("T5 refunded offers do NOT show as orders", myB.body && myB.body.orders && !myB.body.orders.some(o => [oB.order.id, o1.order.id].includes(o.id)));
  // 3 · expiry (SIDES_OFFER_TTL_S=70 here) -> the sweep refunds; the seller can no longer accept
  b0 = await usdc(B.solana_address);
  const oE = await offer(B, L2, amt(L2));
  ok("T6 offer with a 70 s expiry", oE.offer && oE.offer.status === "pending", { expires: oE.offer && oE.offer.expires_at });
  const dE0 = await usdc(D.solana_address), oE2 = await offer(D, L2, amt(L2)); // nobody touches this one: the sweep refunds it
  await sleep(Math.max(0, Date.parse(oE.offer.expires_at) - Date.now()) + 8000);
  const late = await api("listings", "POST", { offer: "decide" }, { offer_id: oE.offer.id, accept: true }, seller2);
  ok("T6 accepting after expiry is refused (and refunds)", late.body && late.body.error === "offer_expired", late.body);
  const sw = await S.sweep({});
  ok("T6 expired -> buyer refunded in full", ["expired"].includes((await offerRow(oE.offer.id)).status) && near(await usdc(B.solana_address), b0), { status: (await offerRow(oE.offer.id)).status, sweep: sw.offers });
  ok("T6b nobody answered -> the sweep refunds it (cancel_offer after expiry) + bell", (await offerRow(oE2.offer.id)).status === "expired" && near(await usdc(D.solana_address), dE0) && sw.offers.expired.includes(oE2.offer.id) && (await A.sb("notifications?profile_id=eq." + D.id + "&kind=eq.offer_expired&ref=eq." + oE2.offer.id + "&select=id")).length === 1, { sweep: sw.offers });
  // 4 · a normal purchase of the listing refunds the pending offers on it
  b0 = await usdc(B.solana_address);
  const oF = await offer(B, L3, amt(L3));
  const buy = await api("orders", "POST", {}, { listing_id: L3.id }, C);
  const sb2 = buy.body && buy.body.ok ? await api("orders", "POST", { action: "submit" }, { id: buy.body.order.id, tx: signed(buy.body.tx, C) }, C) : null;
  ok("T7 someone buys the listing at full price", sb2 && sb2.body && sb2.body.ok, { buy: buy.body && (buy.body.error || buy.body.order.id), submit: sb2 && sb2.body });
  ok("T7 the pending offer is refunded automatically", (await offerRow(oF.offer.id)).status === "closed" && near(await usdc(B.solana_address), b0), { status: (await offerRow(oF.offer.id)).status });
  res.pass = pass; res.fail = fail;
  const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : null; if (out) fs.writeFileSync(out, JSON.stringify(res, null, 1));
  console.log("\n" + pass + "/" + (pass + fail) + " OK"); process.exit(fail ? 1 : 0);
})().catch(e => { console.error("ERROR", e && e.stack || e); process.exit(2); });
