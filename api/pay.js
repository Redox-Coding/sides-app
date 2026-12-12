// /api/pay · "Pay with any token" (hackathon feature, built from 1 Dec 2026).
// Prices and liquidity come from CoinGecko (api/_coingecko.js); swaps are routed by Jupiter on Solana MAINNET.
// The escrow payment itself lives in /api/orders, on the network of this deployment (test app devnet, main app mainnet).
//
// GET  ?rates=1                         -> value of 1 USDC in USD/EUR/AED/GBP (CoinGecko simple/price)       [public]
// GET  ?tokens=1&address=<wallet>&need=<usdc>
//                                       -> the wallet's Solana tokens, valued with CoinGecko, and which ones can pay   [public, read-only]
// GET  ?quote=1&mint=<mint>&usdc=<amount>
//                                       -> Jupiter quote (exact USDC out) checked against CoinGecko             [public, read-only]
// v13: build and send are real-money actions. They need the client to declare mode:"real" (the "Real mode" switch in the
// app) and the server flag SIDES_MAINNET_SWAP (unset or "1" = on, "0" = off). A client in Test mode never builds a swap.
// POST {action:"build", mode:"real", mint, usdc, listing_id?}
//                                       -> unsigned MAINNET swap tx for YOUR wallet + simulation result + signed ticket  [auth]
//                                          only if the simulation passes api/_swapcheck.js (USDC in >= quote, input <= quote max,
//                                          nothing else leaves the wallet); otherwise 409 and no transaction at all
// POST {action:"send", mode:"real", tx, ticket} -> sends the swap you signed (must be exactly the tx we built)          [auth]
// GET  ?swap=<signature>                -> status of your swap + USDC received                                   [auth]
const crypto = require("crypto");
const { USDC, isAddr, isSig, rpc, send } = require("./_helius");
const A = require("./_auth");
const G = require("./_coingecko");
const SC = require("./_swapcheck");

const SOL_MINT = "So11111111111111111111111111111111111111112";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", TOKEN22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
// Rules (also shown to the buyer in plain words)
const RULES = {
  minLiquidityUsd: Number(process.env.SIDES_MIN_LIQUIDITY_USD || 25000), // total DEX liquidity of the token
  maxShareOfPool: 0.02,        // the swap may use at most 2% of the deepest pool
  maxPriceGap: 0.10,           // CoinGecko aggregated price vs on-chain pool price
  slippageBps: 100,            // 1% margin
  maxPriceImpact: 0.02,        // Jupiter quote
  maxOverpay: 0.05,            // tokens needed (at CoinGecko price) vs USDC received
  minVolume24hUsd: 5000,
  solReserve: 0.01,            // SOL kept for network fees when paying with SOL
  maxSwapUsd: Number(process.env.SIDES_SWAP_MAX_USD || 0), // 4-dic Redox: free market, 0 = no cap
};
const SWAP_ON = () => String(process.env.SIDES_MAINNET_SWAP == null ? "1" : process.env.SIDES_MAINNET_SWAP).trim() !== "0";
const JUP = () => process.env.JUPITER_API_KEY ? { base: "https://api.jup.ag/swap/v1", h: { "x-api-key": process.env.JUPITER_API_KEY } } : { base: "https://lite-api.jup.ag/swap/v1", h: {} };
const ALLOWED_PROGRAMS = new Set(["ComputeBudget111111111111111111111111111111", "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", TOKEN, TOKEN22,
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", "11111111111111111111111111111111"]);
const r2 = n => Math.round(n * 100) / 100;
const fx = (v, d) => Number(v).toFixed(d);

async function jget(url, h) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
  try { const r = await fetch(url, { headers: Object.assign({ accept: "application/json" }, h || {}), signal: ctl.signal }); const j = await r.json().catch(() => null); return { s: r.status, j }; }
  catch (_) { throw A.err("router_unreachable", 502); } finally { clearTimeout(t); }
}
async function jpost(url, body, h) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
  try { const r = await fetch(url, { method: "POST", headers: Object.assign({ "content-type": "application/json", accept: "application/json" }, h || {}), body: JSON.stringify(body), signal: ctl.signal }); const j = await r.json().catch(() => null); return { s: r.status, j }; }
  catch (_) { throw A.err("router_unreachable", 502); } finally { clearTimeout(t); }
}

// ---------- wallet tokens (Helius RPC, mainnet) ----------
async function holdings(owner) {
  const [bal, t1, t2] = await Promise.all([rpc("getBalance", [owner, { commitment: "confirmed" }]),
    rpc("getTokenAccountsByOwner", [owner, { programId: TOKEN }, { encoding: "jsonParsed", commitment: "confirmed" }]),
    rpc("getTokenAccountsByOwner", [owner, { programId: TOKEN22 }, { encoding: "jsonParsed", commitment: "confirmed" }]).catch(() => ({ value: [] }))]);
  const m = {};
  for (const a of [].concat((t1 && t1.value) || [], (t2 && t2.value) || [])) {
    const i = a.account && a.account.data && a.account.data.parsed && a.account.data.parsed.info; if (!i || !i.tokenAmount) continue;
    const ta = i.tokenAmount, ui = Number(ta.uiAmountString || 0);
    if (!(ui > 0)) continue;
    if (ta.decimals === 0 && ta.amount === "1") continue; // NFTs
    const x = m[i.mint] || (m[i.mint] = { mint: i.mint, amount: 0, decimals: ta.decimals });
    x.amount += ui;
  }
  const sol = ((bal && bal.value) || 0) / 1e9;
  return { sol, tokens: Object.values(m) };
}

// One token: can it pay "need" USDC? Plain-language reason when it can't.
function judge(t, info, agg, need) {
  const o = { mint: t.mint, amount: t.amount, decimals: t.decimals, symbol: (info && info.symbol) || "", name: (info && info.name) || "", image: info && info.image || null,
    price_usd: null, price_source: null, onchain_price_usd: info ? info.price_usd : null, aggregated_price_usd: agg ? agg.usd : null, change_24h_pct: agg && agg.change_24h != null ? agg.change_24h : null,
    liquidity_usd: info ? info.liquidity_usd : null, volume_24h_usd: info ? info.volume_24h_usd : null, pool: info && info.top_pool ? { address: info.top_pool.address, name: info.top_pool.name, liquidity_usd: info.top_pool.reserve_usd } : null,
    value_usd: null, status: "ok", reason: "", estimate_in: null, data_source: info ? info.source : null };
  if (t.mint === USDC) { o.symbol = "USDC"; o.name = "USD Coin"; o.price_usd = 1; o.price_source = "stable"; o.value_usd = t.amount;
    if (t.amount + 1e-9 < need) { o.status = "not_enough"; o.reason = "You have " + fx(t.amount, 2) + " USDC; this needs " + fx(need, 2) + "."; } else { o.status = "usdc"; o.reason = "You already have USDC: no swap needed."; }
    return o; }
  if (t.mint === SOL_MINT) { o.symbol = "SOL"; o.name = "Solana"; }
  const pOn = info && info.price_usd, pAgg = agg && agg.usd;
  if (!pOn && !pAgg) { o.status = "no_price"; o.reason = "CoinGecko has no price for this token, so we can't value it."; return o; }
  o.price_usd = pAgg || pOn; o.price_source = pAgg ? "coingecko" : (info.source === "geckoterminal" ? "geckoterminal" : "coingecko_onchain");
  const spendable = t.mint === SOL_MINT ? Math.max(0, t.amount - RULES.solReserve) : t.amount;
  o.value_usd = t.amount * o.price_usd;
  if (pOn && pAgg && Math.abs(pOn - pAgg) / pAgg > RULES.maxPriceGap) { o.status = "unreliable"; o.reason = "Its price on DEX pools and on CoinGecko disagree by " + Math.round(Math.abs(pOn - pAgg) / pAgg * 100) + "%. Too risky to swap."; return o; }
  if (!info || info.liquidity_usd === null) { o.status = "no_liquidity_data"; o.reason = "No pool data for this token, so we can't check it's safe to swap."; return o; }
  if (info.liquidity_usd < RULES.minLiquidityUsd) { o.status = "low_liquidity"; o.reason = "Only $" + Math.round(info.liquidity_usd).toLocaleString("en-US") + " of liquidity. Swapping could lose you money."; return o; }
  if ((info.volume_24h_usd || 0) < RULES.minVolume24hUsd) { o.status = "low_liquidity"; o.reason = "Almost nobody traded it in the last 24 h. Swapping could lose you money."; return o; }
  if (info.top_pool && info.top_pool.reserve_usd && need > info.top_pool.reserve_usd * RULES.maxShareOfPool) { o.status = "low_liquidity"; o.reason = "This payment is too big for its pools right now."; return o; }
  const needIn = need / o.price_usd * (1 + RULES.slippageBps / 10000);
  o.estimate_in = needIn;
  if (spendable + 1e-12 < needIn) { o.status = "not_enough"; o.reason = "You have about $" + fx(spendable * o.price_usd, 2) + (t.mint === SOL_MINT ? " to spend (we keep 0.01 SOL for fees)" : " of it") + "; this needs about $" + fx(need * (1 + RULES.slippageBps / 10000), 2) + "."; return o; }
  if (RULES.maxSwapUsd > 0 && need > RULES.maxSwapUsd) { o.status = "over_beta_limit"; o.reason = "Beta limit: swaps up to $" + RULES.maxSwapUsd + " for now."; return o; }
  o.reason = "About " + human(needIn) + " " + (o.symbol || "tokens") + " (incl. 1% margin).";
  return o;
}
const human = n => n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? Math.round(n).toLocaleString("en-US") : n >= 1 ? n.toFixed(2) : n.toPrecision(3);

async function walletView(addr, need) {
  const h = await holdings(addr);
  const list = h.tokens.slice();
  if (h.sol > 0) list.push({ mint: SOL_MINT, amount: h.sol, decimals: 9 });
  // SOL first, then the rest (largest balances first as a rough proxy until priced)
  const others = list.filter(t => t.mint !== USDC).sort((a, b) => (b.mint === SOL_MINT) - (a.mint === SOL_MINT) || b.amount - a.amount).map(t => t.mint);
  let info = {}, infoErr = null;
  try { info = await G.onchainTokens(others); } catch (e) { infoErr = e.message; }
  // cross-check the most valuable ones with CoinGecko's aggregated price (keyless API: 1 address per call)
  const byVal = others.map(m => ({ m, v: list.find(t => t.mint === m).amount * ((info[m] && info[m].price_usd) || 0) })).sort((a, b) => b.v - a.v).slice(0, 6);
  const agg = {};
  const solP = await G.solPrice().catch(() => null), solUsd = solP ? solP.usd : null;
  await Promise.all(byVal.map(async x => { try { agg[x.m] = x.m === SOL_MINT ? solP : await G.aggregatedPrice(x.m); } catch (_) { agg[x.m] = undefined; } }));
  const out = list.map(t => judge(t, info[t.mint], agg[t.mint], need));
  const rank = { usdc: 0, ok: 1, over_beta_limit: 2, not_enough: 3, low_liquidity: 4, unreliable: 5, no_liquidity_data: 6, no_price: 7 };
  out.sort((a, b) => (rank[a.status] - rank[b.status]) || ((b.value_usd || 0) - (a.value_usd || 0)));
  return { sol: h.sol, sol_usd: solUsd, tokens: out.slice(0, 40), hidden: Math.max(0, out.length - 40), onchain_error: infoErr };
}

// ---------- Jupiter quote checked against CoinGecko ----------
async function quote(mint, usdc) {
  const J = JUP(), units = Math.round(usdc * 1e6);
  const u = J.base + "/quote?inputMint=" + mint + "&outputMint=" + USDC + "&amount=" + units + "&swapMode=ExactOut&slippageBps=" + RULES.slippageBps + "&restrictIntermediateTokens=true";
  const r = await jget(u, J.h);
  if (r.s === 429) throw A.err("router_busy", 503);
  if (r.s !== 200 || !r.j || !r.j.inAmount) throw A.err("no_route", 409);
  return r.j;
}
async function checkedQuote(mint, usdc) {
  if (!isAddr(mint) || mint === USDC) throw A.err("bad_mint", 400);
  if (!(usdc >= 0.5 && usdc <= 10000)) throw A.err("bad_amount", 400);
  const [info, agg] = await Promise.all([G.onchainTokens([mint]).then(x => x[mint]), (mint === SOL_MINT ? G.solPrice() : G.aggregatedPrice(mint)).catch(() => null)]);
  const dec = info && Number.isInteger(info.decimals) ? info.decimals : mint === SOL_MINT ? 9 : null;
  if (dec === null) { const e = A.err("no_price", 409); e.reason = "CoinGecko has no data for this token."; throw e; }
  const j = judge({ mint, amount: 1e30, decimals: dec }, info, agg, usdc);
  if (!["ok", "over_beta_limit"].includes(j.status)) { const e = A.err(j.status, 409); e.reason = j.reason; throw e; }
  const q = await quote(mint, usdc);
  const inUi = Number(q.inAmount) / 10 ** dec, maxUi = Number(q.otherAmountThreshold) / 10 ** dec;
  const impact = Number(q.priceImpactPct || 0), cost = inUi * j.price_usd, overpay = cost / usdc - 1;
  const res = { mint, symbol: j.symbol, decimals: dec, usdc_out: usdc, in_amount: inUi, in_max: maxUi, in_raw: q.inAmount, price_impact: impact, cost_usd: cost, overpay,
    price_usd: j.price_usd, price_source: j.price_source, liquidity_usd: j.liquidity_usd, route: (q.routePlan || []).map(x => x.swapInfo && x.swapInfo.label).filter(Boolean), slippage_bps: RULES.slippageBps, ok: true, reason: "" };
  if (impact > RULES.maxPriceImpact) { res.ok = false; res.reason = "The swap would move the price " + (impact * 100).toFixed(1) + "%. Too costly."; }
  else if (overpay > RULES.maxOverpay) { res.ok = false; res.reason = "The route costs " + (overpay * 100).toFixed(1) + "% more than CoinGecko's price. Try another token."; }
  return { q, res };
}

// ---------- signed tickets: the server only forwards the exact tx it built ----------
function secret() {
  const s = process.env.SIDES_SWAP_SECRET || (process.env.SUPABASE_SERVICE_ROLE_KEY ? crypto.createHash("sha256").update("sides-swap|" + process.env.SUPABASE_SERVICE_ROLE_KEY).digest("hex") : "");
  if (!s) throw A.err("payments_not_configured", 503); return s;
}
const b64u = b => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
function ticket(o) { const p = b64u(JSON.stringify(o)); return p + "." + b64u(crypto.createHmac("sha256", secret()).update(p).digest()); }
function readTicket(t) {
  const [p, s] = String(t || "").split(".");
  if (!p || !s) throw A.err("bad_ticket", 400);
  const exp = b64u(crypto.createHmac("sha256", secret()).update(p).digest());
  if (s.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(exp))) throw A.err("bad_ticket", 400);
  const o = JSON.parse(Buffer.from(p.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  if (!o.exp || o.exp < Date.now()) throw A.err("tx_expired", 400);
  return o;
}
let W3 = null; const w3 = () => W3 || (W3 = require("@solana/web3.js"));
function inspectTx(b64) {
  if (typeof b64 !== "string" || b64.length > 3000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) throw A.err("bad_tx", 400);
  let tx; try { tx = w3().VersionedTransaction.deserialize(Buffer.from(b64, "base64")); } catch (_) { throw A.err("bad_tx", 400); }
  const msg = tx.message, keys = msg.staticAccountKeys.map(k => k.toBase58());
  const progs = msg.compiledInstructions.map(ix => keys[ix.programIdIndex]);
  return { tx, msgBytes: Buffer.from(msg.serialize()), payer: keys[0], nsig: msg.header.numRequiredSignatures, progs };
}
const ED_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
function verifyEd(pubB58, msg, sig) { try { const k = crypto.createPublicKey({ key: Buffer.concat([ED_PREFIX, Buffer.from(new (w3().PublicKey)(pubB58).toBytes())]), format: "der", type: "spki" }); return crypto.verify(null, msg, k, Buffer.from(sig)); } catch (_) { return false; } }
function plainSimError(sim) {
  const all = (sim && sim.logs || []).join("\n") + " " + JSON.stringify(sim && sim.err);
  if (/insufficient lamports|AccountNotFound|Attempt to debit an account but found no record of a prior credit/i.test(all)) return "Not enough SOL to pay the network fee (about 0.005 SOL).";
  if (/insufficient funds/i.test(all)) return "Not enough of this token in your wallet.";
  if (/slippage|0x1771/i.test(all)) return "The price moved. Get a new quote.";
  return "The swap would fail on Solana right now. Nothing was sent.";
}

module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      if (A.q(req, "rates")) {
        await A.guard(req, "pay_rates", 120, 60);
        const r = await G.usdcRates();
        return send(res, 200, { ok: true, usdc: { usd: r.usd, eur: r.eur, aed: r.aed, gbp: r.gbp }, updated_at: r.updated_at, source: "coingecko", plan: G.plan().name, mainnet_swap: SWAP_ON(), max_swap_usd: RULES.maxSwapUsd }, "public, s-maxage=30, stale-while-revalidate=60");
      }
      if (A.q(req, "tokens")) {
        await A.guard(req, "pay_tokens", 20, 60);
        const addr = A.q(req, "address"), need = Number(A.q(req, "need") || 0);
        if (!isAddr(addr)) return send(res, 400, { ok: false, error: "bad_address" });
        if (!(need >= 0 && need <= 100000)) return send(res, 400, { ok: false, error: "bad_amount" });
        const v = await walletView(addr, need);
        return send(res, 200, Object.assign({ ok: true, network: "solana-mainnet", address: addr, need_usdc: need, rules: RULES, plan: G.plan().name,
          sources: { prices: "CoinGecko simple/token_price", onchain: G.plan().onchain ? "CoinGecko on-chain API (GeckoTerminal data)" : "GeckoTerminal public API (CoinGecko on-chain data; CoinGecko API when COINGECKO_API_KEY is set)", balances: "Solana RPC (Helius)" } }, v), "private, max-age=15");
      }
      if (A.q(req, "quote")) {
        await A.guard(req, "pay_quote", 30, 60);
        const { res: r } = await checkedQuote(A.q(req, "mint"), Number(A.q(req, "usdc")));
        return send(res, 200, { ok: true, network: "solana-mainnet", router: "jupiter", quote: r }, "private, max-age=10");
      }
      const sig = A.q(req, "swap");
      if (sig) {
        await A.guard(req, "pay_swap_get", 60, 60);
        if (!isSig(sig)) return send(res, 400, { ok: false, error: "invalid_signature" });
        const { profile } = await A.requireUser(req, { allowBlocked: true });
        const st = await rpc("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]);
        const s = st && st.value && st.value[0];
        const state = !s ? "pending" : s.err ? "failed" : (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized") ? "confirmed" : "pending";
        let got = null;
        if (state === "confirmed") {
          const tx = await rpc("getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]).catch(() => null);
          if (tx && tx.meta) { let d = 0; for (const b of tx.meta.preTokenBalances || []) if (b.mint === USDC && b.owner === profile.solana_address) d -= Number(b.uiTokenAmount.uiAmountString || 0);
            for (const b of tx.meta.postTokenBalances || []) if (b.mint === USDC && b.owner === profile.solana_address) d += Number(b.uiTokenAmount.uiAmountString || 0); got = Math.round(d * 1e6) / 1e6; }
        }
        await A.sb("swaps?sig=eq." + sig + "&profile_id=eq." + profile.id, { method: "PATCH", body: { status: state, usdc_received: got, updated_at: new Date().toISOString() } }).catch(() => {});
        return send(res, 200, { ok: true, sig, state, usdc_received: got, explorer: "https://solscan.io/tx/" + sig });
      }
      return send(res, 400, { ok: false, error: "bad_request" });
    }
    if (req.method === "POST") {
      const b = A.body(req);
      if (b.action === "build" || b.action === "send") {
        if (!SWAP_ON()) return send(res, 503, { ok: false, error: "mainnet_swap_disabled", reason: "Real-money swaps are switched off right now. Test mode still works." });
        if (b.mode !== "real") return send(res, 403, { ok: false, error: "real_mode_required", reason: "Switch to Real mode to pay with any token." });
      }
      if (b.action === "build") {
        await A.guard(req, "pay_build", 30, 60);
        const { profile } = await A.requireUser(req);
        await A.limit("u:" + profile.id + ":swap_build", 30, 3600);
        const addr = profile.solana_address; if (!addr || !isAddr(addr)) return send(res, 409, { ok: false, error: "no_wallet" });
        const usdc = r2(Number(b.usdc)), mint = String(b.mint || "");
        if (!(usdc >= 0.5 && (!(RULES.maxSwapUsd > 0) || usdc <= RULES.maxSwapUsd))) return send(res, 400, { ok: false, error: "over_beta_limit", reason: "Beta limit: swaps from $0.50 to $" + RULES.maxSwapUsd + "." });
        const { q, res: qr } = await checkedQuote(mint, usdc);
        if (!qr.ok) return send(res, 409, { ok: false, error: "quote_rejected", reason: qr.reason, quote: qr });
        const J = JUP();
        const sw = await jpost(J.base + "/swap", { quoteResponse: q, userPublicKey: addr, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true,
          prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 100000, priorityLevel: "medium" } } }, J.h);
        if (sw.s !== 200 || !sw.j || !sw.j.swapTransaction) return send(res, 502, { ok: false, error: "router_failed" });
        const t = inspectTx(sw.j.swapTransaction);
        if (t.payer !== addr || t.nsig !== 1) return send(res, 502, { ok: false, error: "router_unexpected_tx" });
        if (t.progs.some(p => !ALLOWED_PROGRAMS.has(p))) return send(res, 502, { ok: false, error: "router_unexpected_tx" });
        // Simulate with the user's token accounts and refuse to hand out anything that does more than the quoted swap
        // (api/_swapcheck.js). A transaction that fails or doesn't pass the checks is never returned, so it can't be signed.
        let chk;
        try { chk = await SC.verifySwap(rpc, sw.j.swapTransaction, { owner: addr, inMint: mint, usdcRaw: BigInt(Math.round(usdc * 1e6)), inMaxRaw: BigInt(q.otherAmountThreshold || q.inAmount) }); }
        catch (er) {
          if (!(er instanceof SC.Reject)) throw er;
          if (er.sim) return send(res, 409, { ok: false, error: "simulation_failed", reason: plainSimError(er.sim), simulation: { ok: false } });
          console.warn("swap_check_failed", er.detail);
          return send(res, 409, { ok: false, error: "swap_check_failed", reason: er.reason + " Dentro didn't send it to your wallet. Try another token or get a new quote." });
        }
        const simulation = { ok: true, units: chk.units, error: null, checked: { usdc_in: chk.usdc_in, accounts: chk.checked_accounts } };
        const hash = crypto.createHash("sha256").update(t.msgBytes).digest("hex");
        const exp = Date.now() + 90e3;
        return send(res, 200, { ok: true, network: "solana-mainnet", tx: sw.j.swapTransaction, sign_with: addr, simulation, quote: qr, expires_at: new Date(exp).toISOString(),
          ticket: ticket({ h: hash, a: addr, p: profile.id, m: mint, u: usdc, i: qr.in_amount, s: qr.symbol, l: A.UUID.test(String(b.listing_id || "")) ? b.listing_id : null, exp }) });
      }
      if (b.action === "send") {
        await A.guard(req, "pay_send", 20, 60);
        const { profile } = await A.requireUser(req);
        await A.limit("u:" + profile.id + ":swap_send", 10, 3600);
        const tk = readTicket(b.ticket);
        if (tk.p !== profile.id || tk.a !== profile.solana_address) return send(res, 403, { ok: false, error: "forbidden" });
        const t = inspectTx(b.tx);
        if (crypto.createHash("sha256").update(t.msgBytes).digest("hex") !== tk.h) return send(res, 400, { ok: false, error: "tx_mismatch" });
        const sig0 = t.tx.signatures[0];
        if (!sig0 || sig0.every(x => x === 0)) return send(res, 400, { ok: false, error: "not_signed" });
        if (!verifyEd(tk.a, t.msgBytes, sig0)) return send(res, 400, { ok: false, error: "bad_signature" });
        let sig;
        try { sig = await rpc("sendTransaction", [b.tx, { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 }]); }
        catch (e) { return send(res, 400, { ok: false, error: "swap_rejected", reason: "Solana rejected the swap (price moved or not enough SOL for the fee). Nothing was charged." }); }
        await A.sb("swaps", { method: "POST", body: { profile_id: profile.id, listing_id: tk.l, wallet: tk.a, input_mint: tk.m, input_symbol: String(tk.s || "").slice(0, 20), in_amount: tk.i, usdc_out: tk.u, sig, status: "sent", network: "mainnet" } }).catch(() => {});
        return send(res, 200, { ok: true, sig, explorer: "https://solscan.io/tx/" + sig, network: "solana-mainnet" });
      }
      return send(res, 400, { ok: false, error: "bad_action" });
    }
    send(res, 405, { ok: false, error: "method_not_allowed" });
  } catch (e) {
    if (e && e.reason && Number.isInteger(e.code)) return send(res, e.code, { ok: false, error: e.message, reason: e.reason });
    A.fail(res, e);
  }
};
module.exports._t = { SWAP_ON, judge, RULES, readTicket, ticket, inspectTx, verifyEd };
