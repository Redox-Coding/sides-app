// /api/rpc?net=mainnet|devnet · read-only Solana JSON-RPC proxy for the in-browser wallet (Privy).
// Why: the public RPC (api.mainnet-beta.solana.com) answers 403 "Access forbidden" to browsers, so Privy's
// "Confirm transaction" sheet could not estimate the fee and kept Approve disabled. The wallet only needs a few
// read methods to show the sheet; we forward those to Helius (key stays on the server). Nothing is sent from here:
// Sides sends swaps itself from /api/pay after checking the signed transaction.
// Locked down (2-dic): only the Sides web app (Origin / Sec-Fetch-Site), max 3 calls per batch, 60 requests/min per IP,
// and only the read methods the wallet's confirmation sheet needs. Anything else gets 403 so nobody can use the
// Helius key as a free RPC.
const A = require("./_auth");
const ORIGIN_OK = [/^https:\/\/sides-preview\.vercel\.app$/, /^https:\/\/(www\.)?dentro\.cloud$/, /^https:\/\/sides-preview-[a-z0-9-]+-alwaysredox-8329s-projects\.vercel\.app$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
function fromSidesWeb(req) {
  const h = req.headers || {}, extra = String(process.env.SIDES_ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  // 3-dic: each Vercel project also accepts its own production domain (main app sides-app.vercel.app) and deployment URL.
  for (const v of [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]) if (v) extra.push("https://" + String(v).trim());
  const origin = String(h.origin || "");
  if (origin) return ORIGIN_OK.some(r => r.test(origin)) || extra.includes(origin);
  return String(h["sec-fetch-site"] || "") === "same-origin"; // some browsers omit Origin on same-origin requests
}
const MAX_BATCH = 3;
// Observed from the Privy confirmation sheet (2-dic, devnet signing): getBalance, getFeeForMessage. The rest are the few
// reads it may need for a mainnet swap preview (blockhash, simulation, account reads). Removed: getTokenAccountsByOwner
// (expensive, the sheet doesn't use it; Sides reads balances server-side), getBlockHeight, getEpochInfo, getGenesisHash,
// getVersion, getHealth.
const ALLOWED = new Set(["getBalance", "getFeeForMessage", "getLatestBlockhash", "isBlockhashValid", "simulateTransaction",
  "getAccountInfo", "getMultipleAccounts", "getTokenAccountBalance", "getMinimumBalanceForRentExemption",
  "getSignatureStatuses", "getSlot", "getRecentPrioritizationFees"]);
const upstream = net => {
  const k = process.env.HELIUS_API_KEY;
  if (net === "devnet") return process.env.SIDES_DEVNET_RPC || (k ? "https://devnet.helius-rpc.com/?api-key=" + encodeURIComponent(k) : "https://api.devnet.solana.com");
  return k ? "https://mainnet.helius-rpc.com/?api-key=" + encodeURIComponent(k) : null;
};
const out = (res, code, obj) => { res.statusCode = code; res.setHeader("content-type", "application/json; charset=utf-8"); res.setHeader("cache-control", "no-store"); res.end(JSON.stringify(obj)); };
module.exports = async (req, res) => {
  try {
    if (req.method !== "POST") return out(res, 405, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "POST only" } });
    if (!fromSidesWeb(req)) return out(res, 403, { jsonrpc: "2.0", id: null, error: { code: -32003, message: "forbidden_origin" } });
    await A.guard(req, "rpc", 60, 60);
    const net = String((req.query && req.query.net) || "mainnet") === "devnet" ? "devnet" : "mainnet";
    if (net === "devnet" && require("./_net").net().main) return out(res, 403, { jsonrpc: "2.0", id: null, error: { code: -32003, message: "devnet_not_served" } }); // main app: no route to devnet
    const url = upstream(net); if (!url) return out(res, 503, { jsonrpc: "2.0", id: null, error: { code: -32000, message: "not_configured" } });
    let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch (_) { body = null; } }
    const list = Array.isArray(body) ? body : [body];
    if (!body || !list.length || list.length > MAX_BATCH) return out(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "bad_request" } });
    for (const m of list) if (!m || typeof m.method !== "string" || !ALLOWED.has(m.method)) return out(res, 403, { jsonrpc: "2.0", id: m && m.id !== undefined ? m.id : null, error: { code: -32601, message: "method_not_allowed" } });
    if (Buffer.byteLength(JSON.stringify(body)) > 20000) return out(res, 413, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "too_large" } });
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    let r;
    try { r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal }); }
    catch (_) { return out(res, 502, { jsonrpc: "2.0", id: null, error: { code: -32000, message: "upstream_unreachable" } }); }
    finally { clearTimeout(t); }
    const txt = await r.text();
    res.statusCode = r.status === 429 ? 429 : (r.ok ? 200 : 502);
    res.setHeader("content-type", "application/json; charset=utf-8"); res.setHeader("cache-control", "no-store");
    res.end(txt);
  } catch (e) { A.fail(res, e); }
};
