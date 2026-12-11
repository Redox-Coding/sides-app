// Shared auth + Supabase helpers (not an endpoint: Vercel ignores files starting with "_").
// Secrets only live in Vercel env vars: PRIVY_APP_ID, PRIVY_APP_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
const crypto = require("crypto");
const { send } = require("./_helius");

function err(msg, code) { const e = new Error(msg); e.code = code; return e; }
const b64u = s => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

// ---- Privy access token (ES256 JWT) ----
let KEYS = null, KEYS_AT = 0;
async function privyKeys(appId) {
  if (process.env.PRIVY_VERIFICATION_KEY) return { pem: crypto.createPublicKey(process.env.PRIVY_VERIFICATION_KEY.replace(/\\n/g, "\n")) };
  if (KEYS && Date.now() - KEYS_AT < 3600e3) return KEYS;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
  let j;
  try { const r = await fetch("https://auth.privy.io/api/v1/apps/" + encodeURIComponent(appId) + "/jwks.json", { signal: ctl.signal }); j = r.ok ? await r.json() : null; }
  catch (_) { j = null; } finally { clearTimeout(t); }
  if (!j || !Array.isArray(j.keys) || !j.keys.length) { if (KEYS) return KEYS; throw err("auth_keys_unavailable", 503); }
  const m = {};
  for (const k of j.keys) { try { m[k.kid || "_"] = crypto.createPublicKey({ key: k, format: "jwk" }); } catch (_) {} }
  KEYS = m; KEYS_AT = Date.now(); return KEYS;
}
async function verifyPrivyToken(token, opts) {
  const appId = process.env.PRIVY_APP_ID;
  if (!appId) throw err("not_configured", 503);
  if (typeof token !== "string" || token.length > 4096) throw err("invalid_token", 401);
  const parts = token.split(".");
  if (parts.length !== 3) throw err("invalid_token", 401);
  let h, p;
  try { h = JSON.parse(b64u(parts[0]).toString("utf8")); p = JSON.parse(b64u(parts[1]).toString("utf8")); } catch (_) { throw err("invalid_token", 401); }
  if (!h || h.alg !== "ES256") throw err("invalid_token", 401);
  const keys = (opts && opts.keys) || await privyKeys(appId);
  const key = keys.pem || keys[h.kid] || (Object.keys(keys).length === 1 ? keys[Object.keys(keys)[0]] : null);
  if (!key) throw err("invalid_token", 401);
  const ok = crypto.verify("sha256", Buffer.from(parts[0] + "." + parts[1]), { key, dsaEncoding: "ieee-p1363" }, b64u(parts[2]));
  if (!ok) throw err("invalid_token", 401);
  const now = Math.floor(Date.now() / 1000);
  if (p.iss !== "privy.io") throw err("invalid_token", 401);
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
  if (!aud.includes(appId)) throw err("invalid_token", 401);
  if (typeof p.exp !== "number" || p.exp < now - 30) throw err("token_expired", 401);
  if (typeof p.iat === "number" && p.iat > now + 60) throw err("invalid_token", 401);
  if (typeof p.sub !== "string" || !/^did:privy:[A-Za-z0-9]{10,64}$/.test(p.sub)) throw err("invalid_token", 401);
  return p;
}
function bearer(req) {
  const a = (req.headers && (req.headers.authorization || req.headers.Authorization)) || "";
  const m = /^Bearer\s+(.+)$/i.exec(String(a).trim());
  if (!m) throw err("missing_token", 401);
  return m[1].trim();
}

// ---- Privy server API (needs the app secret) ----
async function privyUser(did) {
  const id = process.env.PRIVY_APP_ID, sec = process.env.PRIVY_APP_SECRET;
  if (!id || !sec) throw err("not_configured", 503);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  let r;
  try {
    r = await fetch("https://api.privy.io/v1/users/" + encodeURIComponent(did), { signal: ctl.signal,
      headers: { authorization: "Basic " + Buffer.from(id + ":" + sec).toString("base64"), "privy-app-id": id } });
  } catch (_) { throw err("privy_unreachable", 502); } finally { clearTimeout(t); }
  if (r.status === 404) throw err("user_not_found", 401);
  if (!r.ok) throw err("privy_" + r.status, 502);
  return r.json();
}
function summarize(u) {
  const la = (u && u.linked_accounts) || [];
  const mail = la.find(a => a.type === "email");
  const sol = la.filter(a => a.type === "wallet" && a.chain_type === "solana");
  const emb = sol.find(a => a.wallet_client_type === "privy" || a.connector_type === "embedded");
  const w = emb || sol[0] || null;
  return { email: mail ? String(mail.address).toLowerCase() : null, solana_address: w ? w.address : null, wallet_kind: w ? (w === emb ? "embedded" : "external") : null };
}

// ---- Supabase REST with the service role (bypasses RLS; never exposed to the browser) ----
async function sb(path, init) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw err("not_configured", 503);
  init = init || {};
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  let r;
  try {
    r = await fetch(url.replace(/\/$/, "") + "/rest/v1/" + path, { method: init.method || "GET", signal: ctl.signal,
      headers: Object.assign({ apikey: key, authorization: "Bearer " + key, "content-type": "application/json" }, init.headers || {}),
      body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  } catch (_) { throw err("db_unreachable", 502); } finally { clearTimeout(t); }
  const txt = await r.text();
  if (!r.ok) { const e = err(r.status === 409 ? "conflict" : "db_error", r.status === 409 ? 409 : 502); throw e; }
  return txt ? JSON.parse(txt) : null;
}
const PUB_PROFILE = "id,privy_did,email,solana_address,display_name,created_at,last_login_at,blocked_at";
async function upsertProfile(did, info) {
  const now = new Date().toISOString();
  const row = { privy_did: did, email: info.email, solana_address: info.solana_address, last_login_at: now, updated_at: now };
  const out = await sb("profiles?on_conflict=privy_did&select=" + PUB_PROFILE, { method: "POST", body: row,
    headers: { prefer: "resolution=merge-duplicates,return=representation" } });
  let p = out && out[0];
  if (p && !p.display_name) {
    const dn = "user-" + Math.random().toString(36).slice(2, 7);
    const o2 = await sb("profiles?privy_did=eq." + encodeURIComponent(did) + "&select=" + PUB_PROFILE, { method: "PATCH", body: { display_name: dn }, headers: { prefer: "return=representation" } });
    p = (o2 && o2[0]) || p;
  }
  return p;
}
async function getProfile(did) {
  const out = await sb("profiles?privy_did=eq." + encodeURIComponent(did) + "&select=" + PUB_PROFILE + "&limit=1");
  return out && out[0] || null;
}
// Auth + profile for write endpoints: verifies the token, fetches/creates the profile.
// opts.allowBlocked: blocked users can still read their own data (orders, chats) but never write.
// Bearer = Privy access token, or a Dentro wallet session "dw1..." (Sign In With Solana, api/_walletauth.js).
async function verifyToken(token) {
  const W = require("./_walletauth");
  return W.isWalletToken(token) ? W.verifyWalletToken(token) : verifyPrivyToken(token);
}
// Wallet users: profile keyed by privy_did = "wallet:<base58 pubkey>" (free text column, like the simulator's "sim:..."),
// solana_address = that pubkey (they sign the server-prepared transactions with it, as Phantom/Solflare users do).
async function walletProfile(claims) {
  return (await getProfile(claims.sub)) || upsertProfile(claims.sub, { email: null, solana_address: claims.wallet });
}
async function requireUser(req, opts) {
  const claims = await verifyToken(bearer(req));
  let p = claims.wallet ? await walletProfile(claims) : await getProfile(claims.sub);
  // New accounts: Privy may create the embedded wallet a few seconds after the first API call,
  // so a profile saved without a wallet is refreshed from Privy until the wallet appears.
  if (!claims.wallet && (!p || !p.solana_address)) p = await upsertProfile(claims.sub, summarize(await privyUser(claims.sub)));
  if (p && p.blocked_at && !(opts && opts.allowBlocked)) throw err("account_blocked", 403);
  return { claims, profile: p, admin: isAdmin(claims.sub) };
}
// Same, but returns null when there is no Authorization header (public endpoints with optional auth).
async function optionalUser(req) {
  const a = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (!a) return null;
  return requireUser(req, { allowBlocked: true });
}
function isAdmin(did) {
  const list = String(process.env.ADMIN_DIDS || "").split(/[\s,]+/).filter(Boolean);
  return !!did && list.includes(did);
}
function fail(res, e) {
  if (e && e.retryAfter) res.setHeader("retry-after", String(e.retryAfter));
  const code = e && e.code && Number.isInteger(e.code) ? e.code : 500;
  if (code === 500) console.error("internal_error", e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e);
  send(res, code, { ok: false, error: code === 500 ? "internal_error" : e.message });
}
// JSON body only, max 2.5 MB (QR images are sent as data URLs). Anything else -> {}.
function body(req) {
  const b = req.body;
  if (b && typeof b === "object" && !Buffer.isBuffer(b)) return b;
  const s = Buffer.isBuffer(b) ? b.toString("utf8") : String(b || "");
  if (s.length > 2.5e6) throw err("body_too_large", 413);
  try { const j = JSON.parse(s || "{}"); return j && typeof j === "object" && !Array.isArray(j) ? j : {}; } catch (_) { return {}; }
}

// ---- input helpers ----
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
// Plain text: trims, collapses control chars, length-checked. Returns null if invalid.
function text(v, min, max) {
  if (v === undefined || v === null) return min ? null : "";
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (s.length < min || s.length > max) return null;
  return s;
}
function q(req, k) { const v = req.query && req.query[k]; return Array.isArray(v) ? String(v[0]) : (v === undefined ? "" : String(v)).trim(); }

// ---- rate limiting (Supabase table + rl_hit() SQL function; fixed windows) ----
function ip(req) {
  const h = req.headers || {};
  const v = h["x-real-ip"] || h["x-vercel-forwarded-for"] || String(h["x-forwarded-for"] || "").split(",")[0] || (req.socket && req.socket.remoteAddress) || "unknown";
  return String(v).trim().slice(0, 64);
}
async function limit(key, max, winSec) {
  if (process.env.SIDES_RATE_LIMIT === "off") return;
  let r;
  try { r = await sb("rpc/rl_hit", { method: "POST", body: { p_key: key, p_win: winSec, p_max: max } }); }
  catch (e) { return; } // fail open if the limiter itself is down (logged by Supabase); auth + validation still apply
  if (r && r.ok === false) { const e = err("rate_limited", 429); e.retryAfter = Math.max(1, Math.ceil(r.reset - Date.now() / 1000)); throw e; }
}
// Every endpoint: per-IP budget. Writes: also per-user budgets (see each endpoint).
// IP budgets are generous on purpose (conference Wi-Fi = many people behind one IP); per-user budgets
// in each endpoint are the real anti-abuse limit. SIDES_RL_IP_FACTOR scales the per-endpoint IP budgets.
async function guard(req, name, max, winSec) {
  await limit("ip:" + ip(req) + ":all", Number(process.env.SIDES_RL_IP_PER_MIN || 600), 60);
  if (name) await limit("ip:" + ip(req) + ":" + name, Math.ceil(max * Number(process.env.SIDES_RL_IP_FACTOR || 1)), winSec || 60);
}
const pubUser = p => p ? { id: p.id, name: p.display_name || "Dentro user", since: p.created_at } : null;
async function statsFor(ids) {
  ids = [...new Set(ids.filter(x => UUID.test(String(x))))];
  if (!ids.length) return {};
  const rows = await sb("profile_stats?profile_id=in.(" + ids.join(",") + ")&select=profile_id,up,down,sales");
  const m = {}; for (const r of rows || []) m[r.profile_id] = { u: +r.up || 0, d: +r.down || 0, sales: +r.sales || 0 };
  return m;
}
module.exports = { verifyPrivyToken, verifyToken, walletProfile, bearer, privyUser, summarize, sb, upsertProfile, getProfile, requireUser, optionalUser, isAdmin, fail, body, err, PUB_PROFILE,
  UUID, ID, text, q, ip, limit, guard, pubUser, statsFor };
