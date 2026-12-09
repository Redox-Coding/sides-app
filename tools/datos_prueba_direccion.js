#!/usr/bin/env node
// 9-dic-2026 · Fixed test data so the Dirección (CEO + area heads, direccion/README.md) can click what it couldn't (PR #265 🔁, #268 🙋).
// TEST app only: refuses anything but the test database + devnet. Idempotent: it only creates what is missing.
//   node tools/datos_prueba_direccion.js estado      -> JSON with every fixture (ids, state); changes nothing
//   node tools/datos_prueba_direccion.js preparar    -> creates what is missing on the server side (listing, balance, dispute)
// The buyer's open offer needs the buyer's own wallet signature (Privy, in the browser): tools/datos_prueba_direccion.py does it
// with real clicks and the saved QA session. See direccion/DATOS-DE-PRUEBA.md.
// Accounts: the two QA test accounts (seller "Morlito", buyer "Lucia QA") by Privy DID, and the simulated people (sim:dentro:*).
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.join(__dirname, ".."), HOME = process.env.HOME, KD = process.env.SIDES_KEYS_DIR || path.join(HOME, ".config/chain-detective/sides");
const readEnv = f => { const o = {}; try { for (const line of fs.readFileSync(f, "utf8").split("\n")) { const m = /^(?:export\s+)?([A-Z0-9_]+)=(.*)$/.exec(line.trim()); if (m) o[m[1]] = m[2].replace(/\s+#.*$/, "").replace(/^["']|["']$/g, ""); } } catch (_) {} return o; };
const TEST = readEnv(path.join(KD, "supabase.env")), MAIN = readEnv(path.join(KD, "supabase-main.env"));
if (!TEST.SUPABASE_URL || !TEST.SUPABASE_SERVICE_ROLE_KEY) { console.error("no test database keys in " + KD + "/supabase.env"); process.exit(2); }
if (MAIN.SUPABASE_URL && MAIN.SUPABASE_URL.replace(/\/$/, "") === TEST.SUPABASE_URL.replace(/\/$/, "")) { console.error("REFUSED: supabase.env points at the MAIN database"); process.exit(2); }
for (const k of Object.keys(process.env)) if (/^SIDES_/.test(k) && k !== "SIDES_KEYS_DIR") delete process.env[k];
Object.assign(process.env, { SUPABASE_URL: TEST.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: TEST.SUPABASE_SERVICE_ROLE_KEY });
for (const [k, f] of Object.entries({ SIDES_OPERATOR_KEY: "devnet-operator.json", SIDES_ARBITER_KEY: "devnet-arbiter.json", SIDES_FAUCET_KEY: "devnet-faucet.json" })) process.env[k] = fs.readFileSync(path.join(KD, f), "utf8").trim();
const Hk = readEnv(path.join(HOME, ".config/chain-detective/helius-dev.env")); if (Hk.HELIUS_DEV_API_KEY) process.env.HELIUS_API_KEY = Hk.HELIUS_DEV_API_KEY;
Object.assign(process.env, { SIDES_COLLATERAL: "1", SIDES_LUMA_ONLY: "1", SIDES_INBOX: "1", SIDES_RATE_LIMIT: "off" });
const NET = require(path.join(ROOT, "api/_net"));
if (NET.net().main || NET.net().network !== "devnet") { console.error("REFUSED: not devnet"); process.exit(2); }
const A = require(path.join(ROOT, "api/_auth")), X = require(path.join(ROOT, "api/_chain")), Q = require(path.join(ROOT, "api/_qr")), W3 = require("@solana/web3.js");
const SELLER_DID = process.env.DIR_SELLER_DID || "did:privy:cmx61xk9m01dk0gl2jc6qc3wu"; // Morlito (estado.json)
const BUYER_DID = process.env.DIR_BUYER_DID || "did:privy:cmx6om8tr00ga0ijpjezq4rgu";   // Lucia QA (estado_comprador.json)
const ALLOWED = new Set([SELLER_DID, BUYER_DID]);
const MARK = "Dentro test listing · fixed data for reviews"; // listing note of the offers fixture
const DMARK = "[fixture Dirección]";                            // dispute detail of the admin fixture
const MIN_BAL = 60;                                             // buyer: enough test USDC for Buy / Pay with another token / an offer
let CUR = null;
A.requireUser = async () => { if (!CUR) throw A.err("missing_token", 401); return CUR; };
A.optionalUser = async () => CUR;
async function api(name, method, query, body, who) {
  if (!/^sim:/.test(who.privy_did) && !ALLOWED.has(who.privy_did)) throw new Error("refusing to act as " + who.privy_did);
  CUR = { claims: { sub: who.privy_did }, profile: who, admin: false };
  const out = { status: 0, body: null };
  const req = { method, query: query || {}, body, headers: { "x-real-ip": "10.0.0.9", authorization: "Bearer fixture" }, url: "/api/" + name };
  const res = { statusCode: 200, setHeader() {}, end(s) { out.status = this.statusCode; try { out.body = JSON.parse(s); } catch (_) { out.body = s; } } };
  try { await require(path.join(ROOT, "api", name + ".js"))(req, res); } finally { CUR = null; }
  return out;
}
const sb = A.sb, log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a);
const prof = did => sb("profiles?privy_did=eq." + encodeURIComponent(did) + "&select=" + A.PUB_PROFILE).then(r => (r || [])[0]);
const kp = slug => W3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(KD, "sim-personas", slug + ".json"), "utf8"))));
const sign = (b64, k) => { const t = W3.Transaction.from(Buffer.from(b64, "base64")); t.partialSign(k); return t.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"); };
const usdc = async w => (await X.balances(w)).usdc;

async function estado() {
  const S = await prof(SELLER_DID), B = await prof(BUYER_DID);
  const L = ((await sb("listings?seller_id=eq." + S.id + "&status=eq.active&note=eq." + encodeURIComponent(MARK) + "&select=id,price_usdc,event_id,side_id&order=created_at.desc&limit=1")) || [])[0] || null;
  const off = L ? ((await sb("offers?listing_id=eq." + L.id + "&buyer_id=eq." + B.id + "&status=eq.pending&select=id,amount_usdc,expires_at&limit=1")) || [])[0] || null : null;
  const soon = Date.now() + 2 * 864e5;
  const paid = ((await sb("orders?buyer_id=eq." + B.id + "&state=eq.paid&release_at=gt." + new Date(soon).toISOString() + "&select=id,price_usdc,release_at,listing_id&order=paid_at.desc&limit=1")) || [])[0] || null;
  const disp = ((await sb("orders?state=eq.dispute&dispute_detail=like.*" + encodeURIComponent(DMARK) + "*&select=id,price_usdc,dispute_at,buyer_id,seller_id&order=dispute_at.desc&limit=1")) || [])[0] || null;
  const bal = B.solana_address ? await usdc(B.solana_address).catch(() => null) : null;
  return { at: new Date().toISOString(), seller: { name: S.display_name, id: S.id }, buyer: { name: B.display_name, id: B.id, usdc: bal },
    a_offer_listing: L, a_offer: off ? Object.assign(off, { hours_left: Math.round((Date.parse(off.expires_at) - Date.now()) / 36e5 * 10) / 10 }) : null,
    b_report_order: paid, c_balance_ok: bal !== null && bal >= MIN_BAL, d_dispute: disp,
    missing: [!L && "a_listing", L && !off && "a_offer (browser: datos_prueba_direccion.py)", !paid && "b_report_order (browser)", !(bal >= MIN_BAL) && "c_balance", !disp && "d_dispute"].filter(Boolean) };
}
async function ensureListing(S) {
  const have = ((await sb("listings?seller_id=eq." + S.id + "&status=eq.active&note=eq." + encodeURIComponent(MARK) + "&select=id&limit=1")) || [])[0];
  if (have) return have.id;
  const s = await api("listings", "POST", { sample_qr: "1" }, { event_id: "ethdenver27", side_id: "s1" }, S);
  if (s.status !== 200) throw new Error("sample_qr " + s.status + " " + JSON.stringify(s.body));
  const r = await api("listings", "POST", {}, { client_id: "fx-dir-" + crypto.randomBytes(4).toString("hex"), event_id: "ethdenver27", price: 40, kind: "qr", side_id: "s1", qr: s.body.qr, qr_text: s.body.text, note: MARK }, S);
  if (!r.body || !r.body.ok) throw new Error("publish " + r.status + " " + JSON.stringify(r.body));
  log("listing created", r.body.listing.id, "status", r.body.listing.status);
  return r.body.listing.id;
}
async function ensureBalance(B) {
  const b = await usdc(B.solana_address);
  if (b >= MIN_BAL) return b;
  await X.waitSig(await X.faucet(B.solana_address, 100), 20000); log("buyer topped up +100 test USDC (devnet faucet)");
  return usdc(B.solana_address);
}
async function ensureDispute() {
  const have = ((await sb("orders?state=eq.dispute&dispute_detail=like.*" + encodeURIComponent(DMARK) + "*&select=id&limit=1")) || [])[0];
  if (have) return have.id;
  const sims = {}; for (const r of (await sb("profiles?privy_did=like.sim:dentro:*&select=" + A.PUB_PROFILE)) || []) { const slug = r.privy_did.split(":")[2]; try { sims[r.id] = Object.assign(r, { kp: kp(slug) }); } catch (_) {} }
  const ids = Object.keys(sims); if (ids.length < 3) throw new Error("no simulated people (tools/simular_mercado.js seed)");
  const ls = (await sb("listings?seller_id=in.(" + ids.join(",") + ")&status=eq.active&kind=eq.qr&collateral_usdc=is.null&price_usdc=lte.40&select=id,seller_id,price_usdc&order=price_usdc.asc&limit=10")) || [];
  if (!ls.length) throw new Error("no cheap simulated QR listing to buy");
  const l = ls[0], buyer = Object.values(sims).find(p => p.id !== l.seller_id && p.solana_address);
  if ((await usdc(buyer.solana_address)) < +l.price_usdc * 1.05 + 1) await X.waitSig(await X.faucet(buyer.solana_address, 100), 20000);
  const o = await api("orders", "POST", {}, { listing_id: l.id }, buyer);
  if (!o.body || !o.body.ok) throw new Error("buy " + o.status + " " + JSON.stringify(o.body));
  const s = await api("orders", "POST", { action: "submit" }, { id: o.body.order.id, tx: sign(o.body.tx, buyer.kp) }, buyer);
  log("sim purchase", o.body.order.id, s.body && s.body.state);
  for (let i = 0; i < 12; i++) { const r = ((await sb("orders?id=eq." + o.body.order.id + "&select=state")) || [])[0]; if (r && r.state === "paid") break; await new Promise(r => setTimeout(r, 2500)); }
  const photo = "data:image/png;base64," + Q.regenPng("fixture photo " + Date.now(), 4).toString("base64");
  const rp = await api("orders", "POST", { action: "report" }, { id: o.body.order.id, reason: "QR rejected at the door", detail: DMARK + " Test dispute for the admin Resolve button. Decide anything: it's test money.", photo }, buyer);
  if (!rp.body || !rp.body.ok) throw new Error("report " + rp.status + " " + JSON.stringify(rp.body));
  if (rp.body.tx) { const s2 = await api("orders", "POST", { action: "submit" }, { id: o.body.order.id, tx: sign(rp.body.tx, buyer.kp) }, buyer); log("dispute", s2.body && s2.body.state); }
  return o.body.order.id;
}
(async () => {
  const cmd = process.argv[2] || "estado";
  if (cmd === "preparar") {
    const S = await prof(SELLER_DID), B = await prof(BUYER_DID);
    if (!S || !B) throw new Error("QA accounts not found in the test database");
    await ensureListing(S); await ensureBalance(B); await ensureDispute();
  } else if (cmd !== "estado") { console.error("usage: estado | preparar"); process.exit(2); }
  console.log(JSON.stringify(await estado(), null, 1));
})().catch(e => { console.error("ERROR", e.message); process.exit(1); });
