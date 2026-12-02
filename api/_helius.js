// Shared Helius helper. The API key only lives in the HELIUS_API_KEY env var on Vercel.
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const isAddr = a => typeof a === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
const isSig = s => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(s);
function err(msg, code) { const e = new Error(msg); e.code = code; return e; }
async function rpc(method, params) {
  const key = process.env.HELIUS_API_KEY;
  if (!key) throw err("not_configured", 503);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  let r;
  try {
    r = await fetch("https://mainnet.helius-rpc.com/?api-key=" + encodeURIComponent(key), {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: ctl.signal });
  } catch (_) { throw err("upstream_unreachable", 502); } finally { clearTimeout(t); }
  if (r.status === 429) throw err("rate_limited", 429);
  if (!r.ok) throw err("upstream_" + r.status, 502);
  const j = await r.json().catch(() => null);
  if (!j) throw err("upstream_bad_json", 502);
  if (j.error) throw err("rpc_error", 400);
  return j.result;
}
function send(res, code, obj, cache) {
  res.statusCode = code;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", cache || "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.end(JSON.stringify(obj));
}
function fail(res, e) { send(res, e.code || 500, { ok: false, error: e.code ? e.message : "internal_error" }); }
function q(req, k) { const v = req.query && req.query[k]; return Array.isArray(v) ? String(v[0]) : (v === undefined ? "" : String(v)).trim(); }
module.exports = { USDC, isAddr, isSig, rpc, send, fail, q };
