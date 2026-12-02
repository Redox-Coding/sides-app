// Sides v12 · API tests for "Pay with any token" (hackathon). Real CoinGecko, real Jupiter, real Solana MAINNET reads
// and simulations, real Supabase. NOTHING is signed with real money: the only signed mainnet tx comes from a throwaway
// keypair with 0 SOL, so Solana rejects it at preflight (tests the send path end to end without moving funds).
// Usage: node tools/probar_api_v12.js [--cg]   (--cg = use the local CoinGecko demo key, tests the CoinGecko on-chain path)
//        -> referencia/80_api_resultado[_cg].json
const crypto = require("crypto"), fs = require("fs"), path = require("path"), zlib = require("zlib"), { spawn } = require("child_process");
const { Keypair, VersionedTransaction } = require("@solana/web3.js");
const ROOT = path.join(__dirname, ".."), KD = process.env.SIDES_KEYS_DIR || path.join(process.env.HOME, ".config/chain-detective/sides");
const CGK = process.argv.includes("--cg");
const ENV = {}; for (const f of ["supabase.env", "privy.env"]) for (const l of fs.readFileSync(path.join(KD, f), "utf8").split("\n")) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()); if (m) ENV[m[1]] = m[2].replace(/^"|"$/g, ""); }
const PORT = +process.env.TEST_PORT || 18792, BASE = "http://127.0.0.1:" + PORT;
const kp = f => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(KD, f), "utf8"))));
const BUYER = kp("devnet-buyer.json"), SELLER = kp("devnet-seller.json"), THROW = Keypair.generate();
// public mainnet wallet with SOL + USDC (used ONLY as a read-only/simulation subject; we never have its key)
const WHALE = process.env.SIDES_TEST_WHALE || "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY";
const TAG = "v12t" + Date.now().toString(36);
const DID = { buyer: "did:privy:" + TAG + "buyer0", seller: "did:privy:" + TAG + "seller0", whale: "did:privy:" + TAG + "whale0", thr: "did:privy:" + TAG + "throw0" };
const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const PEM = "/tmp/sides_test_pub_" + TAG + ".pem"; fs.writeFileSync(PEM, publicKey.export({ type: "spki", format: "pem" }), { mode: 0o600 });
const b64u = b => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
function jwt(sub) { const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: "ES256", typ: "JWT", kid: "test" })), p = b64u(JSON.stringify({ iss: "privy.io", aud: ENV.PRIVY_APP_ID, sub, iat: now, exp: now + 3600, sid: "t" }));
  return h + "." + p + "." + b64u(crypto.sign("sha256", Buffer.from(h + "." + p), { key: privateKey, dsaEncoding: "ieee-p1363" })); }
const T = {}; for (const k in DID) T[k] = jwt(DID[k]);
async function sb(p, init) { init = init || {}; const r = await fetch(ENV.SUPABASE_URL + "/rest/v1/" + p, { method: init.method || "GET", headers: Object.assign({ apikey: ENV.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + ENV.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json", prefer: "return=representation" }, init.headers || {}), body: init.body ? JSON.stringify(init.body) : undefined }); const t = await r.text(); if (!r.ok) throw new Error(p + " " + r.status + " " + t.slice(0, 200)); return t ? JSON.parse(t) : null; }
async function api(method, p, body, tok) {
  const h = { "content-type": "application/json" }; if (tok) h.authorization = "Bearer " + tok;
  const r = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { s: r.status, j: j || {} };
}
function png(w, h, seed) { const crc = b => { const x = Buffer.alloc(4); x.writeUInt32BE(zlib.crc32(b)); return x; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); return Buffer.concat([l, td, crc(td)]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 0;
  const rows = []; for (let y = 0; y < h; y++) { const r = Buffer.alloc(w + 1); for (let x = 0; x < w; x++) r[x + 1] = ((x >> 3) * 7 + (y >> 3) * 13 + seed) % 3 ? 255 : 0; rows.push(r); }
  return "data:image/png;base64," + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]).toString("base64"); }
const R = { tag: TAG, cg_key: CGK, started: new Date().toISOString(), cases: [], evidence: {} };
let fails = 0;
function ok(name, cond, info) { R.cases.push({ name, ok: !!cond, info: info === undefined ? undefined : info }); if (!cond) { fails++; console.log("FAIL", name, JSON.stringify(info || "").slice(0, 400)); } else console.log("ok  ", name); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", SOL = "So11111111111111111111111111111111111111112", BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

(async () => {
  const env = Object.assign({}, process.env, { PORT: String(PORT), TEST_VERIFICATION_KEY_FILE: PEM, SIDES_RATE_LIMIT: "off" });
  if (CGK) env.SIDES_DEV_CG_KEY = "1"; else { delete env.COINGECKO_API_KEY; }
  const srv = spawn(process.execPath, [path.join(__dirname, "dev_server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  srv.stderr.on("data", d => process.stderr.write("[srv] " + String(d).slice(0, 300)));
  for (let i = 0; i < 40; i++) { await sleep(250); try { await fetch(BASE + "/api/health"); break; } catch (_) {} }
  const P = {};
  try {
    const mk = async (k, addr) => (await sb("profiles", { method: "POST", body: { privy_did: DID[k], email: TAG + "-" + k + "@test.invalid", solana_address: addr, display_name: "test " + k } }))[0];
    P.buyer = await mk("buyer", BUYER.publicKey.toBase58()); P.seller = await mk("seller", SELLER.publicKey.toBase58());
    P.whale = await mk("whale", WHALE); P.thr = await mk("thr", THROW.publicKey.toBase58());

    // ---- #3 rates + local-currency listings ----
    let r = await api("GET", "/api/pay?rates=1");
    ok("rates: 200 from CoinGecko, 4 currencies", r.s === 200 && ["usd", "eur", "aed", "gbp"].every(c => r.j.usdc[c] > 0) && r.j.source === "coingecko", r.j);
    const rates = r.j.usdc; R.evidence.rates = r.j;
    ok("v13 rates: server reports mainnet_swap on (SIDES_MAINNET_SWAP default) + beta max 50", r.j.mainnet_swap === true && r.j.max_swap_usd === 50, { mainnet_swap: r.j.mainnet_swap, max: r.j.max_swap_usd });
    r = await api("POST", "/api/listings", { event_id: "ethdenver27", kind: "qr", side_id: "s2", price: 25, currency: "EUR", qr: png(64, 64, 1), client_id: TAG + "a" }, T.seller);
    const exp = Math.round(25 / rates.eur * 100) / 100;
    ok("listing in EUR: stores price_fiat + currency, price_usdc = 25 EUR / CoinGecko rate", r.s === 201 && r.j.listing.currency === "EUR" && +r.j.listing.price_fiat === 25 && Math.abs(+r.j.listing.price_usdc - exp) <= 0.02, { got: r.j.listing, exp });
    const L1 = r.j.listing;
    r = await api("POST", "/api/listings", { event_id: "ethdenver27", kind: "qr", side_id: "s3", price: 100, currency: "AED", qr: png(64, 64, 2), client_id: TAG + "b" }, T.seller);
    ok("listing in AED converts (100 AED ≈ 27 USDC)", r.s === 201 && Math.abs(+r.j.listing.price_usdc - 100 / rates.aed) <= 0.05, r.j.listing);
    r = await api("POST", "/api/listings", { event_id: "ethdenver27", kind: "qr", side_id: "s3", price: 10, currency: "JPY", qr: png(64, 64, 3) }, T.seller);
    ok("listing with unsupported currency -> 400 bad_currency", r.s === 400 && r.j.error === "bad_currency", r.j);
    r = await api("POST", "/api/listings", { event_id: "ethdenver27", kind: "qr", side_id: "s4", price: 12, qr: png(64, 64, 4), client_id: TAG + "c" }, T.seller);
    ok("listing without currency keeps working (USDC, legacy)", r.s === 201 && r.j.listing.currency === null && +r.j.listing.price_usdc === 12, r.j.listing);
    r = await api("GET", "/api/listings");
    const pub = (r.j.listings || []).find(x => x.id === L1.id);
    ok("public listings expose currency + price_fiat", pub && pub.currency === "EUR" && +pub.price_fiat === 25, pub);
    // order on the EUR listing: USDC recomputed live, stored with the rate
    await sb("listings?id=eq." + L1.id, { method: "PATCH", body: { price_usdc: 1 } }); // stale value on purpose
    const fb = await api("GET", "/api/wallet", undefined, T.buyer);
    if (fb.j.usdc < 40) await api("POST", "/api/wallet", { action: "faucet" }, T.buyer);
    r = await api("POST", "/api/orders", { listing_id: L1.id }, T.buyer);
    ok("order on EUR listing: price recomputed at the live CoinGecko rate (not the stale stored one)", r.s === 201 && Math.abs(r.j.order.price - exp) <= 0.03 && r.j.order.currency === "EUR" && r.j.order.price_fiat === 25, r.j);
    if (r.j.order) { const o = (await sb("orders?id=eq." + r.j.order.id + "&select=usdc_rate,price_fiat,currency"))[0]; ok("order row stores rate + fiat", +o.usdc_rate > 0 && +o.price_fiat === 25 && o.currency === "EUR", o);
      await api("POST", "/api/orders?action=cancel", { id: r.j.order.id }, T.buyer); }

    // ---- #1 wallet tokens valued with CoinGecko ----
    r = await api("GET", "/api/pay?tokens=1&address=nope&need=10");
    ok("tokens: bad address -> 400", r.s === 400, r.j);
    r = await api("GET", "/api/pay?tokens=1&address=" + WHALE + "&need=12.5");
    const tk = r.j.tokens || [];
    ok("tokens: real mainnet wallet listed and valued", r.s === 200 && tk.length > 3 && r.j.network === "solana-mainnet", { n: tk.length, err: r.j.error });
    const sol = tk.find(t => t.mint === SOL), usdc = tk.find(t => t.mint === USDC);
    ok("tokens: SOL can pay, with estimate and CoinGecko price", sol && sol.status === "ok" && sol.estimate_in > 0 && sol.price_usd > 10, sol);
    ok("tokens: USDC detected, no swap needed", !usdc || ["usdc", "not_enough"].includes(usdc.status), usdc);
    const blocked = tk.filter(t => ["low_liquidity", "no_price", "unreliable", "no_liquidity_data"].includes(t.status));
    ok("tokens: illiquid / unpriced tokens are blocked with a plain reason", blocked.length > 0 && blocked.every(t => t.reason && !/undefined|NaN/.test(t.reason)), blocked.slice(0, 4).map(t => [t.symbol, t.status, t.reason]));
    ok("tokens: no token marked payable without price + liquidity >= rule", tk.filter(t => t.status === "ok").every(t => t.price_usd > 0 && t.liquidity_usd >= r.j.rules.minLiquidityUsd), null);
    R.evidence.tokens = { plan: r.j.plan, sources: r.j.sources, sample: tk.slice(0, 8).map(t => ({ symbol: t.symbol, status: t.status, value_usd: t.value_usd, liquidity_usd: t.liquidity_usd, price_source: t.price_source, reason: t.reason })) };
    r = await api("GET", "/api/pay?tokens=1&address=" + THROW.publicKey.toBase58() + "&need=5");
    ok("tokens: empty wallet -> 200 with no tokens", r.s === 200 && (r.j.tokens || []).length === 0, r.j);

    // ---- quotes (Jupiter, checked against CoinGecko) ----
    r = await api("GET", "/api/pay?quote=1&mint=" + BONK + "&usdc=12.5");
    ok("quote BONK -> 12.5 USDC: ok, impact < 2%, cost within 5% of CoinGecko", r.s === 200 && r.j.quote.ok && r.j.quote.in_amount > 0 && r.j.quote.price_impact < 0.02 && Math.abs(r.j.quote.overpay) < 0.05, r.j.quote || r.j);
    R.evidence.quote_bonk = r.j.quote;
    r = await api("GET", "/api/pay?quote=1&mint=" + SOL + "&usdc=5");
    ok("quote SOL -> 5 USDC ok", r.s === 200 && r.j.quote.ok, r.j.quote || r.j);
    r = await api("GET", "/api/pay?quote=1&mint=" + USDC + "&usdc=5");
    ok("quote USDC->USDC rejected", r.s === 400 && r.j.error === "bad_mint", r.j);
    const illiq = blocked.find(t => t.status === "low_liquidity");
    if (illiq) { r = await api("GET", "/api/pay?quote=1&mint=" + illiq.mint + "&usdc=5"); ok("quote on an illiquid token is refused with reason", r.s === 409 && r.j.reason, r.j); }

    // ---- #2 swap build + simulation (mainnet, nothing signed with real money) ----
    r = await api("POST", "/api/pay", { action: "build", mode: "real", mint: SOL, usdc: 5 });
    ok("build without login -> 401", r.s === 401, r.j);
    // ---- v13 Test mode / Real mode: a client in Test mode can never build or send a real swap ----
    r = await api("POST", "/api/pay", { action: "build", mint: SOL, usdc: 5 }, T.whale);
    ok("v13 build without mode (Test mode client) -> 403 real_mode_required, no tx", r.s === 403 && r.j.error === "real_mode_required" && !r.j.tx && /Real mode/.test(r.j.reason || ""), r.j);
    r = await api("POST", "/api/pay", { action: "build", mode: "test", mint: SOL, usdc: 5 }, T.whale);
    ok("v13 build with mode:test -> 403, no tx", r.s === 403 && r.j.error === "real_mode_required" && !r.j.tx, r.j);
    r = await api("POST", "/api/pay", { action: "build", mode: "REAL", mint: SOL, usdc: 5 }, T.whale);
    ok("v13 build with mode:REAL (not exact) -> 403", r.s === 403, r.j);
    r = await api("POST", "/api/pay", { action: "send", tx: "AAAA", ticket: "x" }, T.whale);
    ok("v13 send without mode -> 403 real_mode_required", r.s === 403 && r.j.error === "real_mode_required", r.j);
    r = await api("GET", "/api/pay?quote=1&mint=" + SOL + "&usdc=5");
    ok("v13 quotes stay available in Test mode (read-only GET, no mode needed)", r.s === 200 && r.j.quote && r.j.quote.ok, r.j.quote || r.j);
    r = await api("POST", "/api/pay", { action: "build", mode: "real", mint: SOL, usdc: 500 }, T.whale);
    ok("build over beta limit -> 400 with reason", r.s === 400 && r.j.error === "over_beta_limit" && r.j.reason, r.j);
    r = await api("POST", "/api/pay", { action: "build", mode: "real", mint: SOL, usdc: 5, listing_id: L1.id }, T.whale);
    ok("build SOL->5 USDC for a funded wallet: Jupiter tx built and SIMULATION OK on mainnet", r.s === 200 && r.j.tx && r.j.simulation && r.j.simulation.ok === true && r.j.ticket, { s: r.s, sim: r.j.simulation, err: r.j.error });
    R.evidence.build_sol_whale = { simulation: r.j.simulation, quote: r.j.quote };
    const built = r.j;
    if (built.tx) {
      const tx = VersionedTransaction.deserialize(Buffer.from(built.tx, "base64"));
      ok("built tx: fee payer = buyer wallet, 1 signer, unsigned", tx.message.staticAccountKeys[0].toBase58() === WHALE && tx.message.header.numRequiredSignatures === 1 && tx.signatures[0].every(x => x === 0), null);
      r = await api("POST", "/api/pay", { action: "send", mode: "real", tx: built.tx, ticket: built.ticket }, T.whale);
      ok("send unsigned -> not_signed", r.s === 400 && r.j.error === "not_signed", r.j);
      const forged = VersionedTransaction.deserialize(Buffer.from(built.tx, "base64")); forged.signatures[0] = Uint8Array.from(crypto.randomBytes(64));
      r = await api("POST", "/api/pay", { action: "send", mode: "real", tx: Buffer.from(forged.serialize()).toString("base64"), ticket: built.ticket }, T.whale);
      ok("send with a forged signature -> bad_signature (never reaches Solana)", r.s === 400 && r.j.error === "bad_signature", r.j);
      r = await api("POST", "/api/pay", { action: "send", mode: "real", tx: built.tx, ticket: built.ticket }, T.buyer);
      ok("send with someone else's ticket -> 403", r.s === 403, r.j);
      r = await api("POST", "/api/pay", { action: "send", mode: "real", tx: built.tx, ticket: built.ticket.slice(0, -3) + "AAA" }, T.whale);
      ok("send with tampered ticket -> bad_ticket", r.s === 400 && r.j.error === "bad_ticket", r.j);
    }
    r = await api("POST", "/api/pay", { action: "build", mode: "real", mint: BONK, usdc: 5 }, T.thr);
    ok("build for an empty wallet: built but simulation fails with a plain reason", r.s === 200 && r.j.simulation && r.j.simulation.ok === false && /SOL|token/.test(r.j.simulation.error || ""), { s: r.s, sim: r.j.simulation, err: r.j.error });
    const b2 = r.j;
    if (b2.tx) {
      const tx = VersionedTransaction.deserialize(Buffer.from(b2.tx, "base64")); tx.sign([THROW]);
      r = await api("POST", "/api/pay", { action: "send", mode: "real", tx: Buffer.from(tx.serialize()).toString("base64"), ticket: b2.ticket }, T.thr);
      ok("send a correctly signed tx from a 0-SOL throwaway: Solana preflight rejects, nothing moves", r.s === 400 && r.j.error === "swap_rejected", r.j);
      const tx2 = VersionedTransaction.deserialize(Buffer.from(b2.tx, "base64")); tx2.message.recentBlockhash = "11111111111111111111111111111111"; tx2.sign([THROW]);
      r = await api("POST", "/api/pay", { action: "send", mode: "real", tx: Buffer.from(tx2.serialize()).toString("base64"), ticket: b2.ticket }, T.thr);
      ok("send a modified tx (other message) -> tx_mismatch", r.s === 400 && r.j.error === "tx_mismatch", r.j);
    }
    r = await api("GET", "/api/pay?swap=5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW", undefined, T.whale);
    ok("swap status for an unknown signature -> pending, no USDC invented", r.s === 200 && r.j.state === "pending" && r.j.usdc_received === null, r.j);
    // ---- v13 server flag off: SIDES_MAINNET_SWAP=0 -> no real swap even in Real mode ----
    {
      const P2 = PORT + 7, B2 = "http://127.0.0.1:" + P2;
      const s2 = spawn(process.execPath, [path.join(__dirname, "dev_server.js")], { env: Object.assign({}, env, { PORT: String(P2), SIDES_MAINNET_SWAP: "0", SIDES_DEV_CG_KEY: "1" /* this block tests the flag, not the price source: avoid keyless rate limits */ }), stdio: ["ignore", "ignore", "pipe"] });
      try {
        for (let i = 0; i < 40; i++) { await sleep(250); try { await fetch(B2 + "/api/health"); break; } catch (_) {} }
        const a2 = async (m, p, body, tok) => { const h = { "content-type": "application/json" }; if (tok) h.authorization = "Bearer " + tok; const x = await fetch(B2 + p, { method: m, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }); let j = {}; try { j = await x.json(); } catch (_) {} return { s: x.status, j }; };
        let q; for (let i = 0; i < 5; i++) { q = await a2("GET", "/api/pay?rates=1"); if (q.s === 200) break; await sleep(5000); } // fresh server, keyless CoinGecko may be busy
        ok("v13 flag off: rates say mainnet_swap false", q.s === 200 && q.j.mainnet_swap === false, { s: q.s, m: q.j.mainnet_swap });
        q = await a2("POST", "/api/pay", { action: "build", mode: "real", mint: SOL, usdc: 5 }, T.whale);
        ok("v13 flag off: build in Real mode -> 503 mainnet_swap_disabled, no tx", q.s === 503 && q.j.error === "mainnet_swap_disabled" && !q.j.tx, q.j);
        q = await a2("POST", "/api/pay", { action: "send", mode: "real", tx: "AAAA", ticket: "x" }, T.whale);
        ok("v13 flag off: send -> 503", q.s === 503, q.j);
        for (let i = 0; i < 4; i++) { q = await a2("GET", "/api/pay?quote=1&mint=" + SOL + "&usdc=5"); if (q.s === 200 || q.j.error !== "price_feed_busy") break; await sleep(4000); } // fresh server: public CoinGecko may be busy
        ok("v13 flag off: read-only quote is not blocked by the flag", q.s === 200 ? !!q.j.quote : q.j.error === "price_feed_busy", { s: q.s, e: q.j.error });
      } finally { s2.kill(); }
    }
    r = await api("PUT", "/api/pay");
    ok("PUT -> 405", r.s === 405, r.j);
  } catch (e) { ok("no exception", false, String(e && e.stack || e).slice(0, 500)); }
  finally {
    try {
      const ids = Object.values(P).map(p => p && p.id).filter(Boolean);
      if (ids.length) {
        const ls = await sb("listings?seller_id=in.(" + ids.join(",") + ")&select=id,qr_path");
        await sb("swaps?profile_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
        await sb("chat_messages?room=like.order:*&body=like.*" + TAG + "*", { method: "DELETE" }).catch(() => {});
        const os = await sb("orders?or=(buyer_id.in.(" + ids.join(",") + "),seller_id.in.(" + ids.join(",") + "))&select=id");
        if ((os || []).length) { for (const o of os) await sb("chat_messages?room=eq.order:" + o.id, { method: "DELETE" }).catch(() => {}); await sb("orders?id=in.(" + os.map(o => o.id).join(",") + ")", { method: "DELETE" }); }
        const paths = (ls || []).map(l => l.qr_path).filter(Boolean);
        if (paths.length) await fetch(ENV.SUPABASE_URL + "/storage/v1/object/qr", { method: "DELETE", headers: { apikey: ENV.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + ENV.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" }, body: JSON.stringify({ prefixes: paths }) });
        await sb("listings?seller_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
        await sb("profiles?id=in.(" + ids.join(",") + ")", { method: "DELETE" });
        const left = await sb("profiles?privy_did=like.*" + TAG + "*&select=id");
        R.cleanup = { profiles_left: (left || []).length, qr_files_deleted: paths.length };
      }
    } catch (e) { R.cleanup = { error: String(e).slice(0, 300) }; fails++; }
    srv.kill(); try { fs.unlinkSync(PEM); } catch (_) {}
    R.total = R.cases.length; R.failed = fails; R.finished = new Date().toISOString();
    fs.writeFileSync(path.join(ROOT, "referencia", "80_api_resultado" + (CGK ? "_cg" : "") + ".json"), JSON.stringify(R, null, 1));
    console.log("\nTOTAL", R.total, "FAILED", fails, "cleanup", JSON.stringify(R.cleanup));
    process.exit(fails ? 1 : 0);
  }
})();
