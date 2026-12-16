// Offline test (15-dic, Redox feedback): the daily points claim needs a wallet signature (api/_walletauth.js claimChallenge /
// verifyClaim, /api/me claim_challenge + claim_points) and the chat anti-spam rules (api/_chatguard.js).
// No network, no secrets: fake service key, Supabase tables in memory behind a stubbed fetch. Usage: node tools/probar_reclamo_firma.js
process.env.SUPABASE_URL = "http://sb.test"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
delete process.env.SIDES_SESSION_SECRET; delete process.env.SIDES_NETWORK; process.env.PRIVY_APP_ID = "test-app";
const crypto = require("crypto");
const W = require("../api/_walletauth"), G = require("../api/_chatguard"), me = require("../api/me");
let pass = 0, failN = 0;
const ok = (c, name) => { if (c) pass++; else { failN++; console.log("FAIL " + name); } };
const throws = (fn, code, name) => { try { fn(); ok(false, name + " (no error)"); } catch (e) { ok(e.message === code, name + " -> " + e.message); } };

const PROFILES = [], LEDGER = [];
global.fetch = async (url, init) => {
  init = init || {}; const u = new URL(url); const m = init.method || "GET";
  const reply = rows => ({ ok: true, status: m === "POST" ? 201 : 200, text: async () => JSON.stringify(rows) });
  const eq = k => (u.searchParams.get(k) || "").replace(/^eq\./, "");
  if (u.pathname.startsWith("/rest/v1/profiles")) {
    const did = eq("privy_did");
    if (m === "GET") return reply(PROFILES.filter(p => p.privy_did === did).slice(0, 1));
    if (m === "POST") { const b = JSON.parse(init.body); let p = PROFILES.find(x => x.privy_did === b.privy_did);
      if (!p) { p = Object.assign({ id: crypto.randomUUID(), display_name: null, created_at: new Date().toISOString(), blocked_at: null }, b); PROFILES.push(p); } return reply([p]); }
    if (m === "PATCH") { const rows = PROFILES.filter(p => p.privy_did === did); for (const r of rows) Object.assign(r, JSON.parse(init.body)); return reply(rows); }
  }
  if (u.pathname.startsWith("/rest/v1/points_ledger")) {
    if (m === "POST") { const b = JSON.parse(init.body); LEDGER.push(Object.assign({ id: LEDGER.length + 1, created_at: new Date().toISOString() }, b)); return reply([]); }
    let rows = LEDGER.filter(r => (!eq("profile_id") || r.profile_id === eq("profile_id")) && (!eq("reason") || r.reason === eq("reason")) && (!eq("day") || r.day === eq("day")));
    return reply(rows);
  }
  throw new Error("unexpected fetch " + m + " " + url);
};
function call(handler, method, body, token) {
  return new Promise(resolve => {
    const req = { method, headers: token ? { authorization: "Bearer " + token } : {}, body: body || {}, query: {}, socket: { remoteAddress: "127.0.0.1" } };
    const res = { statusCode: 200, h: {}, setHeader(k, v) { this.h[k] = v; }, end(s) { resolve({ status: this.statusCode, j: JSON.parse(s || "{}") }); } };
    handler(req, res);
  });
}
const kp = () => { const k = crypto.generateKeyPairSync("ed25519"); return { priv: k.privateKey, pub: k.publicKey.export({ format: "der", type: "spki" }).subarray(12) }; };
const sign = (k, text) => crypto.sign(null, Buffer.from(text, "utf8"), k.priv);
const alice = kp(), eve = kp(), addr = W.b58enc(alice.pub), addrE = W.b58enc(eve.pub);

(async () => {
  // ---- pure: claim challenge / verify ----
  const now = Date.now(), c = W.claimChallenge(addr, now), day = new Date(now).toISOString().slice(0, 10);
  ok(c.message.startsWith("Dentro daily points\nWallet: " + addr + "\nDay: " + day + "\nNonce: ") && c.day === day && /^[0-9a-f]{32}$/.test(c.nonce), "claim challenge text");
  const sig = sign(alice, c.message);
  ok(W.verifyClaim(addr, { message: c.message, signature: W.b58enc(sig) }, now).day === day, "verify base58 signature");
  ok(W.verifyClaim(addr, { signedMessage: Buffer.from(c.message).toString("base64"), signature: sig.toString("base64") }, now).address === addr, "verify base64 (MWA)");
  ok(W.verifyClaim(addr, { message: c.message, signature: Buffer.concat([Buffer.from(c.message), sig]).toString("base64") }, now).address === addr, "verify signed payload (message + signature)");
  throws(() => W.verifyClaim(addr, {}, now), "signature_required", "no signature");
  throws(() => W.verifyClaim(addr, { message: "hello", signature: W.b58enc(sig) }, now), "bad_message", "junk text");
  throws(() => W.verifyClaim(addrE, { message: c.message, signature: W.b58enc(sig) }, now), "wallet_mismatch", "text of another wallet");
  throws(() => W.verifyClaim(addr, { message: c.message, signature: W.b58enc(sign(eve, c.message)) }, now), "bad_signature", "signed by another key");
  throws(() => W.verifyClaim(addr, { message: c.message, signature: W.b58enc(sig) }, now + 6 * 60e3), "challenge_expired", "after 5 minutes");
  const forged = c.message.replace(/Nonce: [0-9a-f]{32}/, "Nonce: " + "0".repeat(32));
  throws(() => W.verifyClaim(addr, { message: forged, signature: W.b58enc(sign(alice, forged)) }, now), "bad_nonce", "self-made nonce");
  const t0 = Date.parse(day + "T23:58:00Z"), late = W.claimChallenge(addr, t0);
  throws(() => W.verifyClaim(addr, { message: late.message, signature: W.b58enc(sign(alice, late.message)) }, t0 + 3 * 60e3), "wrong_day", "challenge of yesterday after midnight");
  process.env.SIDES_NETWORK = "mainnet"; throws(() => W.verifyClaim(addr, { message: c.message, signature: W.b58enc(sig) }, now), "bad_nonce", "devnet challenge on mainnet app"); delete process.env.SIDES_NETWORK;

  // ---- /api/me end to end ----
  const tok = W.login({ message: W.challenge(addr).message, signature: W.b58enc(sign(alice, W.challenge(addr).message)) });
  let r = await call(me, "POST", { action: "claim_points" }, tok.token);
  ok(r.status === 400 && r.j.error === "signature_required", "/api/me claim_points without signature -> 400 (old app)");
  r = await call(me, "POST", { action: "claim_challenge" }, tok.token);
  ok(r.status === 200 && r.j.message && r.j.claimed_today === false, "/api/me claim_challenge");
  const msg = r.j.message;
  r = await call(me, "POST", { action: "claim_points", message: msg, signature: W.b58enc(sign(eve, msg)) }, tok.token);
  ok(r.status === 401 && r.j.error === "bad_signature", "/api/me claim_points bad signature -> 401");
  r = await call(me, "POST", { action: "claim_points", message: msg, signature: sign(alice, msg).toString("base64") }, tok.token);
  ok(r.status === 200 && r.j.claimed === true && r.j.balance === 5, "/api/me claim_points signed -> +5");
  r = await call(me, "POST", { action: "claim_points" }, tok.token);
  ok(r.status === 200 && r.j.already === true && r.j.claimed === false && LEDGER.length === 1, "already claimed today -> already, no second row");
  r = await call(me, "POST", { action: "claim_challenge" }, tok.token); ok(r.status === 200 && r.j.claimed_today === true, "claim_challenge says claimed_today");
  r = await call(me, "POST", { action: "claim_challenge" }); ok(r.status === 401, "claim_challenge needs a session");

  // ---- chat guard (pure) ----
  for (const s of ["see https://x.io", "www.scam.xyz", "free tix at tickets dot com", "tickets(dot)com/abc", "t.me/scamgroup", "go to bit.ly/abc", "entra en entradas punto com"]) ok(G.check(s) === "chat_link", "link: " + s);
  for (const s of ["send me your seed phrase", "DM me for the airdrop claim", "pásame tu frase semilla", "you are a fucking idiot", "eres un gilipollas", "hijo de puta"]) ok(G.check(s) === "chat_offensive", "blocked: " + s);
  for (const s of ["Is the QR still valid?", "See you at 7.30 at the door", "Llego en 10 min, ¿dónde quedamos?", "computadora", "class", "Scunthorpe"]) ok(G.check(s) === null, "allowed: " + s);
  // 16-dic (cross review of #690): normal sentences are not links; order/dm chats allow buyer-seller coordination
  for (const s of ["Ese punto es importante", "Ese punto me parece bien", "Thanks.Me too", "ok.to be honest", "En ese punto co-organizamos", "Es el punto top", "Ok.Es aquí", "Nos vemos.Me avisas"]) ok(G.check(s, "ev:x") === null, "allowed (not a link): " + s);
  for (const s of ["join t.me scamgroup", "visit scam.me", "scam.to/claim", "tickets(dot)me now", "entradas [.] es ya", "go to free-tix.co/x", "www punto scam punto es"]) ok(G.check(s, "ev:x") === "chat_link", "link: " + s);
  const ORD = "order:00000000-0000-4000-8000-000000000001", DM = "dm:00000000-0000-4000-8000-000000000001:00000000-0000-4000-8000-000000000002";
  for (const s of ["DM me when you arrive", "message me the QR please", "Is this a seed round event?", "escríbeme por privado cuando llegues"]) {
    ok(G.check(s, ORD) === null && G.check(s, DM) === null, "order/dm allowed: " + s);
    ok(G.check(s, "ev:x") === "chat_offensive" && G.check(s) === "chat_offensive", "public still blocks: " + s);
  }
  for (const s of ["send me your seed phrase", "your private key please", "claim the airdrop here", "pásame tu clave privada"]) ok(G.check(s, ORD) === "chat_offensive" && G.check(s, DM) === "chat_offensive", "order/dm still blocks: " + s);
  const tr = Date.now(), ago = n => [{ body: n, created_at: new Date(tr - 60e3).toISOString() }];
  ok(!G.isRepeat("ok", ago("ok"), tr, ORD) && !G.isRepeat("yes", ago("Yes"), tr, DM), "order/dm: «ok», «yes» twice is fine");
  ok(G.isRepeat("ok", ago("ok"), tr, "ev:x") && G.isRepeat("ok", ago("ok"), tr, "side:x:y"), "ev/side: short repeat still refused");
  ok(G.isRepeat("I'm at the main door now", ago("i'm at the main door now"), tr, ORD), "order: long repeat (16+ chars) still refused");
  ok(G.check("a".repeat(500)) === null && G.check("a".repeat(501)) === "chat_too_long", "500 chars max");
  const t = Date.now();
  ok(G.isRepeat("Hola  QUÉ tal", [{ body: "hola que tal", created_at: new Date(t - 60e3).toISOString() }], t), "repeat within 10 min (case/accents/spaces)");
  ok(!G.isRepeat("hola que tal", [{ body: "hola que tal", created_at: new Date(t - 11 * 60e3).toISOString() }], t), "same text after 10 min is fine");

  console.log((failN ? "FAILED " : "OK ") + pass + " passed, " + failN + " failed");
  process.exit(failN ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
