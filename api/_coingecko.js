// CoinGecko helper (not an endpoint). All CoinGecko calls happen here, server-side, with a short cache.
// Env: COINGECKO_API_KEY (optional) + COINGECKO_PLAN = "demo" | "pro" (default "demo" when a key is set).
//  - no key -> public keyless API (api.coingecko.com) for simple/price + simple/token_price (1 address per call);
//              on-chain pool data falls back to GeckoTerminal's public API (CoinGecko's on-chain product, same schema).
//  - demo   -> api.coingecko.com/api/v3 + header x-cg-demo-api-key (on-chain endpoints enabled)
//  - pro    -> pro-api.coingecko.com/api/v3 + header x-cg-pro-api-key (Analyst and above)
// The key never leaves the server and is never logged.
const { err } = require("./_auth");

const FIATS = ["usd", "eur", "aed", "gbp"];
const NET = "solana";
function plan() {
  const key = (process.env.COINGECKO_API_KEY || "").trim();
  if (!key) return { name: "public", base: "https://api.coingecko.com/api/v3", headers: {}, onchain: false };
  const pro = String(process.env.COINGECKO_PLAN || "demo").toLowerCase() === "pro";
  return pro ? { name: "pro", base: "https://pro-api.coingecko.com/api/v3", headers: { "x-cg-pro-api-key": key }, onchain: true }
    : { name: "demo", base: "https://api.coingecko.com/api/v3", headers: { "x-cg-demo-api-key": key }, onchain: true };
}
const GT = "https://api.geckoterminal.com/api/v2";

// Small in-memory cache per warm lambda (the CDN cache headers in /api/pay do the rest).
// On an upstream error a recent stale value (< 10x TTL) is served instead of failing.
const CACHE = new Map();
async function cached(k, ttlMs, fn) {
  const c = CACHE.get(k);
  if (c && c.v !== undefined && Date.now() - c.at < ttlMs) return c.v;
  if (c && c.p) return c.p;
  const p = fn().then(v => { CACHE.set(k, { at: Date.now(), v }); return v; },
    e => { if (c && c.v !== undefined && Date.now() - c.at < ttlMs * 10) { CACHE.set(k, { at: c.at, v: c.v }); return c.v; } CACHE.delete(k); throw e; });
  CACHE.set(k, { at: c ? c.at : 0, v: c ? c.v : undefined, p });
  if (CACHE.size > 500) for (const key of [...CACHE.keys()].slice(0, 100)) CACHE.delete(key);
  return p;
}
async function getJson(url, headers) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  let r;
  try { r = await fetch(url, { headers: Object.assign({ accept: "application/json", "user-agent": "sides-app/1.0" }, headers || {}), signal: ctl.signal }); }
  catch (_) { throw err("price_feed_unreachable", 502); } finally { clearTimeout(t); }
  if (r.status === 429) throw err("price_feed_busy", 503);
  if (r.status === 401 || r.status === 403) throw err("price_feed_needs_key", 503);
  if (r.status === 404) return null;
  if (!r.ok) throw err("price_feed_" + r.status, 502);
  try { return await r.json(); } catch (_) { throw err("price_feed_bad_json", 502); }
}
const cg = (path, ttl) => { const P = plan(); return cached("cg:" + P.name + ":" + path, ttl, () => getJson(P.base + path, P.headers)); };
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };

// Value of 1 USDC in each fiat -> { usd, eur, aed, gbp, updated_at }
async function usdcRates() {
  const j = await cg("/simple/price?ids=usd-coin&vs_currencies=" + FIATS.join(",") + "&include_last_updated_at=true", 60e3);
  const x = j && j["usd-coin"];
  if (!x || !FIATS.every(f => Number(x[f]) > 0)) throw err("price_feed_unavailable", 503);
  // USDC must be ~1 USD. If not, the feed is broken or USDC depegged: refuse to price instead of guessing.
  if (Math.abs(Number(x.usd) - 1) > 0.03) throw err("usdc_price_out_of_range", 503);
  const o = { updated_at: x.last_updated_at || null }; for (const f of FIATS) o[f] = Number(x[f]); return o;
}
// SOL price in USD (SOL row + network fee hint)
async function solUsd() { const p = await solPrice(); return p ? p.usd : null; }
// SOL price in USD + 24 h change in % (CoinGecko simple/price) -> { usd, change_24h } or null
async function solPrice() {
  const j = await cg("/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true", 60e3);
  return j && j.solana && Number(j.solana.usd) > 0 ? { usd: Number(j.solana.usd), change_24h: num(j.solana.usd_24h_change) } : null;
}
// CoinGecko aggregated price (all markets) for one Solana token. null if CoinGecko doesn't list it.
async function aggregatedPrice(mint) {
  const j = await cg("/simple/token_price/" + NET + "?contract_addresses=" + mint + "&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true", 60e3);
  const k = j && Object.keys(j).find(a => a.toLowerCase() === mint.toLowerCase());
  const v = k && j[k];
  return v && Number(v.usd) > 0 ? { usd: Number(v.usd), change_24h: num(v.usd_24h_change), updated_at: v.last_updated_at || null } : null;
}
// A pool label is only honest when the pair is this token against USDC, USDT, or (except for SOL itself) SOL.
// CoinGecko's biggest pool for wrapped SOL is a fake MONERO/SOL pair with a made-up ~$1.7B reserve (13 Dec 2026).
function poolIsCredible(name, symbol) {
  const sym = String(symbol || "").trim().toUpperCase();
  const parts = String(name || "").split("/").map(s => s.trim().toUpperCase());
  if (!sym || parts.length !== 2) return false;
  const quotes = sym === "SOL" ? ["USDC", "USDT"] : ["USDC", "USDT", "SOL"];
  return (parts[0] === sym && quotes.includes(parts[1])) || (parts[1] === sym && quotes.includes(parts[0]));
}
function asPool(p) {
  const a = (p && p.attributes) || {};
  return { address: a.address, name: a.name, reserve_usd: num(a.reserve_in_usd) };
}
async function tokenPools(mint) {
  const P = plan();
  const path = "/networks/" + NET + "/tokens/" + mint + "/pools?page=1";
  const j = await cached("pools:" + P.name + ":" + path, 60e3, () => P.onchain ? getJson(P.base + "/onchain" + path, P.headers) : getJson(GT + path));
  return ((j && j.data) || []).filter(p => !p.type || p.type === "pool").map(asPool).filter(p => p.address && p.name);
}
// On-chain data (DEX price, total liquidity, 24 h volume, deepest real pool). The API takes 30 mints per call;
// we look at most at 60 (2 calls), in the order given (callers put the likely-valuable ones first).
async function onchainTokens(mints) {
  mints = [...new Set(mints)].slice(0, 60);
  if (mints.length > 30) { const parts = await Promise.all([onchainTokens(mints.slice(0, 30)), onchainTokens(mints.slice(30))]); return Object.assign({}, parts[0], parts[1]); }
  mints.sort();
  if (!mints.length) return {};
  const P = plan();
  const path = "/networks/" + NET + "/tokens/multi/" + mints.join(",") + "?include=top_pools";
  const src = P.onchain ? "coingecko_onchain" : "geckoterminal";
  const j = await cached("oc:" + P.name + ":" + path, 60e3, () => P.onchain ? getJson(P.base + "/onchain" + path, P.headers) : getJson(GT + path));
  const pools = {};
  for (const p of (j && j.included) || []) if (p.type === "pool") pools[p.id] = asPool(p);
  const out = {};
  const fix = [];
  for (const d of (j && j.data) || []) {
    const a = d.attributes || {};
    const ranked = ((d.relationships && d.relationships.top_pools && d.relationships.top_pools.data) || []).map(x => pools[x.id]).filter(Boolean).sort((x, y) => (y.reserve_usd || 0) - (x.reserve_usd || 0));
    const good = ranked.filter(p => poolIsCredible(p.name, a.symbol));
    out[a.address] = { source: src, symbol: a.symbol || "", name: a.name || "", decimals: a.decimals, image: a.image_url && /^https:\/\//.test(a.image_url) ? a.image_url : null,
      coingecko_id: a.coingecko_coin_id || null, price_usd: num(a.price_usd), liquidity_usd: num(a.total_reserve_in_usd), volume_24h_usd: num(a.volume_usd && a.volume_usd.h24),
      top_pool: good[0] || null };
    if (!good.length && ranked.length) fix.push(a.address);
  }
  await Promise.all(fix.map(async mint => {
    let page = [];
    try { page = await tokenPools(mint); } catch (_) { return; }
    const found = page.filter(p => poolIsCredible(p.name, out[mint].symbol)).sort((x, y) => (y.reserve_usd || 0) - (x.reserve_usd || 0));
    if (!found[0]) return;
    const row = out[mint], pool = found[0];
    row.top_pool = pool;
    // Headline liquidity was the fake pool. Show the real pool instead of billions that are not there.
    if (pool.reserve_usd && row.liquidity_usd > pool.reserve_usd * 5) row.liquidity_usd = pool.reserve_usd;
  }));
  return out;
}
module.exports = { FIATS, plan, usdcRates, solUsd, solPrice, aggregatedPrice, onchainTokens, poolIsCredible, _cache: CACHE };
