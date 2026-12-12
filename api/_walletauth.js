// Wallet sign-in (Sign In With Solana) for the Dentro Seeker app (Mobile Wallet Adapter), next to Privy. Not an endpoint.
// 1) challenge(address?) -> SIWS text + fields. The nonce is an HMAC of (network, issuedAt, expiration): stateless, nothing stored.
// 2) login(body)         -> checks the signed SIWS text (domain, nonce, 5-min window, ed25519 signature) and returns a session token
//                           "dw1.<payload>.<hmac>" (30 days, sub = "wallet:<base58 pubkey>", bound to this deployment's network).
// 3) verifyWalletToken(token) -> claims, used by requireUser (api/_auth.js) for "Authorization: Bearer dw1...".
// Signing key: SIDES_SESSION_SECRET (>= 32 chars) or, if unset, HKDF of SUPABASE_SERVICE_ROLE_KEY (no new env var needed).
const crypto = require("crypto");
const DOMAIN = "dentro-seeker";
// 12-dic: wallets (Phantom, Solflare) compare the SIWS domain with the app's MWA identity (its uri host) and warn or refuse when
// they differ, so the app may ask for its own host. Allowed: DOMAIN, the Dentro hosts, and SIDES_SIWS_DOMAINS (comma list).
// 14-dic: own domain dentro.cloud (+ www) for the Seeker app's MWA identity (Seed Vault blocks the shared *.vercel.app).
const domains = () => [DOMAIN, "sides-preview.vercel.app", "sides-main.vercel.app", "dentro.cloud", "www.dentro.cloud"].concat(String(process.env.SIDES_SIWS_DOMAINS || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean));
const pickDomain = d => { const x = typeof d === "string" ? d.trim().toLowerCase() : ""; return x && domains().includes(x) ? x : DOMAIN; };
const STATEMENT = "Sign in to Dentro. This only proves you own this wallet: it does not move funds or cost any fee.";
const TTL_MS = 5 * 60e3, SESSION_S = 30 * 86400;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const SPKI = Buffer.from("302a300506032b6570032100", "hex"); // DER prefix of a raw ed25519 public key

function err(msg, code) { const e = new Error(msg); e.code = code; return e; }
const network = () => require("./_net").net().network;
function secret() {
  const s = process.env.SIDES_SESSION_SECRET;
  if (s) { if (s.length < 32) throw err("not_configured", 503); return Buffer.from(s, "utf8"); }
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!k) throw err("not_configured", 503);
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(k, "utf8"), Buffer.from("dentro"), Buffer.from("dentro-wallet-session-v1"), 32));
}
const hmac = (s, data) => crypto.createHmac("sha256", s).update(data).digest();
const b64u = b => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sameStr = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function b58dec(s) {
  if (typeof s !== "string" || !s || s.length > 128 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(s)) return null;
  let n = 0n; for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  let hex = n === 0n ? "" : n.toString(16); if (hex.length % 2) hex = "0" + hex;
  let z = 0; while (z < s.length && s[z] === "1") z++;
  return Buffer.concat([Buffer.alloc(z), Buffer.from(hex, "hex")]);
}
function b58enc(buf) {
  let n = BigInt("0x" + (Buffer.from(buf).toString("hex") || "0")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const x of buf) { if (x !== 0) break; s = "1" + s; }
  return s;
}
// A key/signature sent as base58 (Phantom/Solflare) or base64 (MWA): every decoding with the right length.
function candidates(v, len) {
  if (typeof v !== "string" || v.length > 200) return [];
  const out = [], a = b58dec(v); if (a && a.length === len) out.push(a);
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(v)) { const b = Buffer.from(v.replace(/-/g, "+").replace(/_/g, "/"), "base64"); if (b.length === len && !out.some(x => x.equals(b))) out.push(b); }
  return out;
}
const nonceFor = (net, iat, exp, dom) => hmac(secret(), "siws-nonce|" + (dom || DOMAIN) + "|" + net + "|" + iat + "|" + exp).toString("hex").slice(0, 32);

// SIWS message, same layout as the wallet-standard / Phantom createSignInMessage.
function format(f) {
  return f.domain + " wants you to sign in with your Solana account:\n" + f.address + "\n\n" + f.statement + "\n\n" +
    "Version: " + f.version + "\nChain ID: " + f.chainId + "\nNonce: " + f.nonce + "\nIssued At: " + f.issuedAt + "\nExpiration Time: " + f.expirationTime;
}
const KEYS = { "URI": "uri", "Version": "version", "Chain ID": "chainId", "Nonce": "nonce", "Issued At": "issuedAt", "Expiration Time": "expirationTime", "Not Before": "notBefore", "Request ID": "requestId" };
function parse(text) {
  const lines = text.split("\n");
  const m = /^(\S+) wants you to sign in with your Solana account:$/.exec(lines[0] || "");
  if (!m) return null;
  const f = { domain: m[1], address: lines[1] || "" };
  for (const l of lines.slice(2)) { const k = /^(URI|Version|Chain ID|Nonce|Issued At|Expiration Time|Not Before|Request ID): (.+)$/.exec(l); if (k) { if (f[KEYS[k[1]]] !== undefined) return null; f[KEYS[k[1]]] = k[2]; } }
  return f;
}

// address optional: MWA signIn builds the text itself (the app does not know the address before authorize), so `fields`
// is the signInPayload to hand to it; with an address we also return the exact text for signMessage.
// domain (optional): one of domains(); anything else falls back to DOMAIN (old apps keep working).
function challenge(address, now, domain) {
  if (address != null && address !== "") { const k = candidates(String(address), 32)[0]; if (!k) throw err("bad_address", 400); address = b58enc(k); } else address = null;
  const t = Math.floor((now || Date.now()) / 1000) * 1000, net = network();
  const issuedAt = new Date(t).toISOString(), expirationTime = new Date(t + TTL_MS).toISOString();
  const dom = pickDomain(domain);
  const fields = { domain: dom, statement: STATEMENT, version: "1", chainId: net, nonce: nonceFor(net, issuedAt, expirationTime, dom), issuedAt, expirationTime };
  return { message: address ? format(Object.assign({ address }, fields)) : null, fields, address, expires_at: expirationTime };
}

// b: {address?, message (text) | signedMessage (base64), signature (base58|base64)} — also MWA signIn output {publicKey|address, signedMessage, signature}.
function login(b, now) {
  now = now || Date.now();
  let msg = null;
  if (typeof b.message === "string") msg = Buffer.from(b.message, "utf8");
  else if (typeof b.signedMessage === "string" && /^[A-Za-z0-9+/_-]+={0,2}$/.test(b.signedMessage)) msg = Buffer.from(b.signedMessage.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (!msg || !msg.length || msg.length > 2048) throw err("bad_message", 400);
  const text = msg.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(msg) || /\r/.test(text)) throw err("bad_message", 400);
  const f = parse(text);
  if (!f) throw err("bad_message", 400);
  if (!domains().includes(f.domain)) throw err("wrong_domain", 400);
  const pk = candidates(f.address, 32)[0];
  if (!pk || b58enc(pk) !== f.address) throw err("bad_address", 400);
  const claimed = b.address != null ? b.address : b.publicKey;
  if (claimed != null && !candidates(String(claimed), 32).some(x => x.equals(pk))) throw err("address_mismatch", 400);
  if (!f.nonce || !f.issuedAt || !f.expirationTime) throw err("bad_message", 400);
  const iat = Date.parse(f.issuedAt), exp = Date.parse(f.expirationTime), net = network();
  if (!isFinite(iat) || !isFinite(exp) || exp < iat || exp - iat > TTL_MS || iat > now + 60e3) throw err("bad_message", 400);
  if (now > exp) throw err("challenge_expired", 401);
  if (f.notBefore && !(Date.parse(f.notBefore) <= now + 60e3)) throw err("bad_message", 400);
  if (f.chainId && f.chainId !== net && f.chainId !== "solana:" + net) throw err("wrong_network", 400);
  if (!sameStr(f.nonce, nonceFor(net, f.issuedAt, f.expirationTime, f.domain))) throw err("bad_nonce", 401);
  const key = crypto.createPublicKey({ key: Buffer.concat([SPKI, pk]), format: "der", type: "spki" });
  if (!candidates(b.signature, 64).some(s => crypto.verify(null, msg, key, s))) throw err("bad_signature", 401);
  return Object.assign({ address: f.address }, issue(f.address, now));
}

function issue(address, now) {
  const iat = Math.floor((now || Date.now()) / 1000), exp = iat + SESSION_S;
  const body = "dw1." + b64u(JSON.stringify({ v: 1, sub: "wallet:" + address, net: network(), iat, exp }));
  return { token: body + "." + b64u(hmac(secret(), body)), expires_at: new Date(exp * 1000).toISOString() };
}
const isWalletToken = t => typeof t === "string" && t.startsWith("dw1.");
function verifyWalletToken(token, now) {
  const m = typeof token === "string" && /^(dw1\.([A-Za-z0-9_-]{10,600}))\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m || !sameStr(m[3], b64u(hmac(secret(), m[1])))) throw err("invalid_token", 401);
  let p; try { p = JSON.parse(Buffer.from(m[2].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")); } catch (_) { throw err("invalid_token", 401); }
  const t = Math.floor((now || Date.now()) / 1000);
  if (!p || p.v !== 1 || typeof p.sub !== "string" || !/^wallet:[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(p.sub) || p.net !== network()) throw err("invalid_token", 401);
  if (typeof p.exp !== "number" || p.exp < t) throw err("token_expired", 401);
  if (typeof p.iat !== "number" || p.iat > t + 60) throw err("invalid_token", 401);
  return { sub: p.sub, wallet: p.sub.slice(7), iat: p.iat, exp: p.exp, iss: "dentro" };
}
// 15-dic (Redox feedback): the daily points claim needs a signature from the wallet. Plain text (wallets show it as is),
// one line per field; the nonce is an HMAC of (network, wallet, day, issuedAt, expiration): stateless, nothing stored.
// Replays are harmless: the ledger takes one "daily" row per profile and UTC day.
const CLAIM_HEAD = "Dentro daily points";
const claimNonce = (addr, day, iat, exp) => hmac(secret(), "claim-nonce|" + network() + "|" + addr + "|" + day + "|" + iat + "|" + exp).toString("hex").slice(0, 32);
function claimChallenge(address, now) {
  const k = candidates(String(address || ""), 32)[0];
  if (!k) throw err("no_wallet", 400);
  const addr = b58enc(k), t = Math.floor((now || Date.now()) / 1000) * 1000;
  const day = new Date(t).toISOString().slice(0, 10), issuedAt = new Date(t).toISOString(), expirationTime = new Date(t + TTL_MS).toISOString();
  const nonce = claimNonce(addr, day, issuedAt, expirationTime);
  const message = CLAIM_HEAD + "\nWallet: " + addr + "\nDay: " + day + "\nNonce: " + nonce + "\nIssued At: " + issuedAt + "\nExpiration Time: " + expirationTime;
  return { message, day, nonce, expires_at: expirationTime };
}
// b: {message (text) | signedMessage (base64), signature (base58|base64; 64 bytes, or the signed payload message+signature)}.
function verifyClaim(address, b, now) {
  now = now || Date.now();
  b = b || {};
  if (b.signature == null || (b.message == null && b.signedMessage == null)) throw err("signature_required", 400);
  let msg = null;
  if (typeof b.message === "string") msg = Buffer.from(b.message, "utf8");
  else if (typeof b.signedMessage === "string" && /^[A-Za-z0-9+/_-]+={0,2}$/.test(b.signedMessage)) msg = Buffer.from(b.signedMessage.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (!msg || !msg.length || msg.length > 1024) throw err("bad_message", 400);
  const text = msg.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(msg)) throw err("bad_message", 400);
  const m = /^Dentro daily points\nWallet: ([1-9A-HJ-NP-Za-km-z]{32,44})\nDay: (\d{4}-\d{2}-\d{2})\nNonce: ([0-9a-f]{32})\nIssued At: (\S+)\nExpiration Time: (\S+)$/.exec(text);
  if (!m) throw err("bad_message", 400);
  const [, addr, day, nonce, issuedAt, expirationTime] = m;
  const pk = candidates(String(address || ""), 32)[0];
  if (!pk) throw err("no_wallet", 400);
  if (b58enc(pk) !== addr) throw err("wallet_mismatch", 403);
  const iat = Date.parse(issuedAt), exp = Date.parse(expirationTime);
  if (!isFinite(iat) || !isFinite(exp) || exp < iat || exp - iat > TTL_MS || iat > now + 60e3 || day !== new Date(iat).toISOString().slice(0, 10)) throw err("bad_message", 400);
  if (now > exp) throw err("challenge_expired", 401);
  if (day !== new Date(now).toISOString().slice(0, 10)) throw err("wrong_day", 400);
  if (!sameStr(nonce, claimNonce(addr, day, issuedAt, expirationTime))) throw err("bad_nonce", 401);
  const key = crypto.createPublicKey({ key: Buffer.concat([SPKI, pk]), format: "der", type: "spki" });
  const sigs = candidates(b.signature, 64);
  // Some MWA wallets answer signMessages with the signed payload (message bytes + 64-byte signature).
  if (!sigs.length && typeof b.signature === "string" && /^[A-Za-z0-9+/_-]+={0,2}$/.test(b.signature) && b.signature.length < 2000) {
    const raw = Buffer.from(b.signature.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (raw.length === msg.length + 64 && raw.subarray(0, msg.length).equals(msg)) sigs.push(raw.subarray(msg.length));
  }
  if (!sigs.some(s => crypto.verify(null, msg, key, s))) throw err("bad_signature", 401);
  return { address: addr, day };
}
module.exports = { secret, challenge, login, verifyWalletToken, isWalletToken, format, parse, b58enc, b58dec, claimChallenge, verifyClaim, DOMAIN, TTL_MS, SESSION_S };
