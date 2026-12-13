// Offline test of wallet sign-in (Sign In With Solana) for the Seeker app: api/_walletauth.js, requireUser in api/_auth.js, /api/me actions.
// No network, no secrets: fake service key, Supabase "profiles" kept in memory behind a stubbed fetch. Usage: node tools/probar_wallet_auth.js
process.env.SUPABASE_URL = "http://sb.test"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
delete process.env.SIDES_SESSION_SECRET; delete process.env.SIDES_NETWORK; process.env.PRIVY_APP_ID = "test-app";
const crypto = require("crypto");
const W = require("../api/_walletauth"), A = require("../api/_auth"), me = require("../api/me");
let pass = 0, failN = 0;
const ok = (c, name) => { if (c) pass++; else { failN++; console.log("FAIL " + name); } };
const throws = (fn, code, name) => { try { fn(); ok(false, name + " (no error)"); } catch (e) { ok(e.message === code, name + " -> " + e.message); } };

// ---- in-memory profiles table behind fetch ----
const PROFILES = [];
global.fetch = async (url, init) => {
  init = init || {}; const u = new URL(url); const m = init.method || "GET";
  if (!u.pathname.startsWith("/rest/v1/profiles")) throw new Error("unexpected fetch " + url);
  const did = (u.searchParams.get("privy_did") || "").replace(/^eq\./, "");
  const reply = rows => ({ ok: true, status: 200, text: async () => JSON.stringify(rows) });
  if (m === "GET") return reply(PROFILES.filter(p => p.privy_did === did).slice(0, 1));
  if (m === "POST") { const b = JSON.parse(init.body); let p = PROFILES.find(x => x.privy_did === b.privy_did);
    if (p) Object.assign(p, b); else { p = Object.assign({ id: crypto.randomUUID(), display_name: null, created_at: new Date().toISOString(), blocked_at: null }, b); PROFILES.push(p); } return reply([p]); }
  if (m === "PATCH") { const rows = PROFILES.filter(p => p.privy_did === did); for (const r of rows) Object.assign(r, JSON.parse(init.body)); return reply(rows); }
  throw new Error("method " + m);
};
function call(handler, method, body, token) {
  return new Promise(resolve => {
    const req = { method, headers: token ? { authorization: "Bearer " + token } : {}, body: body || {}, query: {}, socket: { remoteAddress: "127.0.0.1" } };
    const res = { statusCode: 200, h: {}, setHeader(k, v) { this.h[k] = v; }, end(s) { resolve({ status: this.statusCode, j: JSON.parse(s || "{}") }); } };
    handler(req, res);
  });
}

// ---- keys ----
const kp = () => { const k = crypto.generateKeyPairSync("ed25519"); return { priv: k.privateKey, pub: k.publicKey.export({ format: "der", type: "spki" }).subarray(12) }; };
const sign = (k, text) => crypto.sign(null, Buffer.from(text, "utf8"), k.priv);
const alice = kp(), bob = kp(), addr = W.b58enc(alice.pub), addrB = W.b58enc(bob.pub);

(async () => {
  // base58 round trip (incl. leading zeros)
  for (const b of [Buffer.alloc(32), Buffer.concat([Buffer.alloc(2), crypto.randomBytes(30)]), crypto.randomBytes(32)]) ok(W.b58dec(W.b58enc(b)).equals(b), "base58 round trip");
  ok(W.b58enc(W.b58dec("11111111111111111111111111111111")).length === 32 && W.b58dec("11111111111111111111111111111111").length === 32, "system program id decodes to 32 bytes");

  // challenge
  const c = W.challenge(addr);
  ok(c.message.startsWith("dentro-seeker wants you to sign in with your Solana account:\n" + addr + "\n"), "challenge text header");
  ok(/Nonce: [0-9a-f]{32}\n/.test(c.message) && /Chain ID: devnet/.test(c.message), "nonce + chain id");
  ok(Date.parse(c.fields.expirationTime) - Date.parse(c.fields.issuedAt) === 5 * 60e3, "5-minute window");
  ok(W.challenge().message === null && W.challenge().fields.nonce, "challenge without address -> signInPayload only");
  ok(W.challenge(alice.pub.toString("base64")).address === addr, "challenge accepts a base64 address (MWA)");
  throws(() => W.challenge("not-an-address"), "bad_address", "challenge bad address");

  // login: good signature, base58 and base64
  const sig = sign(alice, c.message);
  const s1 = W.login({ address: addr, message: c.message, signature: W.b58enc(sig) });
  ok(s1.address === addr && /^dw1\./.test(s1.token), "login base58 signature");
  const s2 = W.login({ publicKey: alice.pub.toString("base64"), signedMessage: Buffer.from(c.message).toString("base64"), signature: sig.toString("base64") });
  ok(s2.address === addr, "login MWA signIn shape (base64 everywhere)");
  // MWA wallets build the SIWS text themselves from `fields` (may add a URI line): still accepted
  const f = c.fields, mwaText = f.domain + " wants you to sign in with your Solana account:\n" + addr + "\n\n" + f.statement + "\n\nURI: https://dentro.app\nVersion: 1\nChain ID: " + f.chainId + "\nNonce: " + f.nonce + "\nIssued At: " + f.issuedAt + "\nExpiration Time: " + f.expirationTime;
  ok(W.login({ signedMessage: Buffer.from(mwaText).toString("base64"), signature: sign(alice, mwaText).toString("base64") }).address === addr, "wallet-built SIWS text with URI");

  // rejections
  throws(() => W.login({ address: addr, message: c.message, signature: W.b58enc(sign(bob, c.message)) }), "bad_signature", "signed by another key");
  throws(() => W.login({ address: addrB, message: c.message, signature: W.b58enc(sig) }), "address_mismatch", "wrong address in body");
  const cB = W.challenge(addrB);
  throws(() => W.login({ message: cB.message, signature: W.b58enc(sign(alice, cB.message)) }), "bad_signature", "message for another address signed by alice");
  const tampered = c.message.replace("Sign in to Dentro", "Sign in to Dentr0");
  throws(() => W.login({ message: tampered, signature: W.b58enc(sig) }), "bad_signature", "tampered statement");
  const badNonce = c.message.replace(/Nonce: (\w)/, (m, ch) => "Nonce: " + (ch === "a" ? "b" : "a"));
  throws(() => W.login({ message: badNonce, signature: W.b58enc(sign(alice, badNonce)) }), "bad_nonce", "forged nonce");
  const longer = c.message.replace(/Expiration Time: .*/, "Expiration Time: " + new Date(Date.parse(c.fields.issuedAt) + 3600e3).toISOString());
  throws(() => W.login({ message: longer, signature: W.b58enc(sign(alice, longer)) }), "bad_message", "extended expiration");
  const otherDomain = c.message.replace("dentro-seeker", "evil.example");
  throws(() => W.login({ message: otherDomain, signature: W.b58enc(sign(alice, otherDomain)) }), "wrong_domain", "other domain");
  const old = W.challenge(addr, Date.now() - 6 * 60e3);
  throws(() => W.login({ message: old.message, signature: W.b58enc(sign(alice, old.message)) }), "challenge_expired", "expired challenge");
  process.env.SIDES_NETWORK = "mainnet";
  const cm = W.challenge(addr); delete process.env.SIDES_NETWORK;
  throws(() => W.login({ message: cm.message, signature: W.b58enc(sign(alice, cm.message)) }), "wrong_network", "mainnet challenge on devnet");
  throws(() => W.login({ message: c.message, signature: "zzz" }), "bad_signature", "garbage signature");
  throws(() => W.login({ signature: W.b58enc(sig) }), "bad_message", "missing message");

  // token round trip
  const cl = W.verifyWalletToken(s1.token);
  ok(cl.sub === "wallet:" + addr && cl.wallet === addr && cl.exp - cl.iat === 30 * 86400, "token round trip (30 days)");
  const [h, p, g] = s1.token.split(".");
  const forged = h + "." + Buffer.from(JSON.stringify({ v: 1, sub: "wallet:" + addrB, net: "devnet", iat: cl.iat, exp: cl.exp })).toString("base64url") + "." + g;
  throws(() => W.verifyWalletToken(forged), "invalid_token", "payload swapped");
  throws(() => W.verifyWalletToken(h + "." + p + "." + g.slice(0, -2) + (g.endsWith("AA") ? "BB" : "AA")), "invalid_token", "signature tampered");
  // 12-dic: the app may ask for its MWA identity host as SIWS domain (allowlist); unknown domains fall back to dentro-seeker
  const ch = W.challenge(addr, undefined, "sides-preview.vercel.app");
  ok(ch.fields.domain === "sides-preview.vercel.app" && ch.message.startsWith("sides-preview.vercel.app wants you"), "challenge with allowed host domain");
  ok(W.login({ address: addr, message: ch.message, signature: W.b58enc(sign(alice, ch.message)) }).address === addr, "login with host domain");
  ok(W.challenge(addr, undefined, "evil.example").fields.domain === "dentro-seeker", "unknown domain falls back to dentro-seeker");
  // 14-dic: own domain dentro.cloud (+ www) is allowed as SIWS domain too
  for (const d of ["dentro.cloud", "www.dentro.cloud", "DENTRO.CLOUD"]) {
    const c2 = W.challenge(addr, undefined, d), dd = d.toLowerCase();
    ok(c2.fields.domain === dd && c2.message.startsWith(dd + " wants you"), "challenge with " + d);
    ok(W.login({ address: addr, message: c2.message, signature: W.b58enc(sign(alice, c2.message)) }).address === addr, "login with " + d);
  }
  ok(W.challenge(addr, undefined, "dentro.cloud.evil.example").fields.domain === "dentro-seeker", "look-alike of dentro.cloud falls back");
  const swapped = ch.message.replace("sides-preview.vercel.app wants", "dentro-seeker wants");
  throws(() => W.login({ address: addr, message: swapped, signature: W.b58enc(sign(alice, swapped)) }), "bad_nonce", "nonce is bound to the domain");
  const evil = ch.message.replace("sides-preview.vercel.app wants", "evil.example wants");
  throws(() => W.login({ address: addr, message: evil, signature: W.b58enc(sign(alice, evil)) }), "wrong_domain", "domain outside the allowlist");
  const sol = c.message.replace("Chain ID: devnet", "Chain ID: solana:devnet");
  ok(W.login({ address: addr, message: sol, signature: W.b58enc(sign(alice, sol)) }).address === addr, "chain id solana:devnet accepted");

  throws(() => W.verifyWalletToken(s1.token, Date.now() + 31 * 86400e3), "token_expired", "token after 30 days");
  process.env.SIDES_NETWORK = "mainnet"; throws(() => W.verifyWalletToken(s1.token), "invalid_token", "devnet token on mainnet app"); delete process.env.SIDES_NETWORK;
  process.env.SIDES_SESSION_SECRET = "x".repeat(40); throws(() => W.verifyWalletToken(s1.token), "invalid_token", "token from another secret"); delete process.env.SIDES_SESSION_SECRET;

  // requireUser: wallet token -> profile keyed by wallet:<pk> with solana_address = pk
  const u = await A.requireUser({ headers: { authorization: "Bearer " + s1.token } });
  ok(u.profile.privy_did === "wallet:" + addr && u.profile.solana_address === addr && u.claims.wallet === addr, "requireUser maps wallet to profile");
  ok(/^user-/.test(u.profile.display_name || ""), "new wallet profile gets a display name");
  const u2 = await A.requireUser({ headers: { authorization: "Bearer " + s2.token } });
  ok(u2.profile.id === u.profile.id && PROFILES.length === 1, "same wallet -> same profile");
  try { await A.requireUser({ headers: { authorization: "Bearer " + forged } }); ok(false, "forged bearer accepted"); } catch (e) { ok(e.code === 401, "forged bearer -> 401"); }
  try { await A.requireUser({ headers: { authorization: "Bearer a.b.c" } }); ok(false, "junk privy token accepted"); } catch (e) { ok(e.code === 401, "non-wallet tokens still go to Privy verification -> 401"); }

  // /api/me end to end
  let r = await call(me, "POST", { action: "wallet_challenge", address: addrB });
  ok(r.status === 200 && r.j.message && r.j.fields.domain === "dentro-seeker", "/api/me wallet_challenge");
  r = await call(me, "POST", { action: "wallet_login", address: addrB, message: r.j.message, signature: W.b58enc(sign(bob, r.j.message)) });
  ok(r.status === 200 && r.j.token && r.j.profile.solana_address === addrB && r.j.auth === "wallet", "/api/me wallet_login");
  const tokB = r.j.token;
  r = await call(me, "POST", { action: "wallet_challenge", domain: "sides-preview.vercel.app" }); ok(r.status === 200 && r.j.fields.domain === "sides-preview.vercel.app", "/api/me wallet_challenge with domain");
  r = await call(me, "GET", null, tokB); ok(r.status === 200 && r.j.profile.privy_did === "wallet:" + addrB, "/api/me GET with wallet bearer");
  r = await call(me, "PATCH", { display_name: "Bob Seeker" }, tokB); ok(r.status === 200 && r.j.profile.display_name === "Bob Seeker", "/api/me PATCH rename with wallet bearer");
  r = await call(me, "POST", { action: "wallet_login", address: addrB, message: "hello", signature: "x" }); ok(r.status === 400 && r.j.error === "bad_message", "/api/me wallet_login rejects junk");
  PROFILES.find(x => x.privy_did === "wallet:" + addrB).blocked_at = new Date().toISOString();
  const cb = W.challenge(addrB);
  r = await call(me, "POST", { action: "wallet_login", message: cb.message, signature: W.b58enc(sign(bob, cb.message)) }); ok(r.status === 403 && r.j.error === "account_blocked", "blocked wallet cannot log in");
  r = await call(me, "GET", null); ok(r.status === 401 && r.j.error === "missing_token", "no bearer -> 401");

  console.log((failN ? "FAILED " : "OK ") + pass + " passed, " + failN + " failed");
  process.exit(failN ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
