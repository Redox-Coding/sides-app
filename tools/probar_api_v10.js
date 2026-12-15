// Sides v10 · automated API tests against the real Supabase project + Solana devnet (test money).
// Starts tools/dev_server.js with a test-only token key (the real Privy key is never needed), seeds test profiles,
// runs valid/invalid/auth/limit cases incl. full escrow flows on devnet, then deletes every test row.
// Usage: node tools/probar_api_v10.js            -> referencia/60_api_resultado.json
const crypto = require("crypto"), fs = require("fs"), path = require("path"), zlib = require("zlib"), { spawn } = require("child_process");
const { Keypair, Transaction } = require("@solana/web3.js");
const ROOT = path.join(__dirname, ".."), KD = process.env.SIDES_KEYS_DIR || path.join(process.env.HOME, ".config/chain-detective/sides");
const ENV = {}; for (const f of ["supabase.env", "privy.env"]) for (const l of fs.readFileSync(path.join(KD, f), "utf8").split("\n")) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()); if (m) ENV[m[1]] = m[2].replace(/^"|"$/g, ""); }
const PORT = +process.env.TEST_PORT || 18791, BASE = "http://127.0.0.1:" + PORT;
const kp = f => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(KD, f), "utf8"))));
const BUYER = kp("devnet-buyer.json"), SELLER = kp("devnet-seller.json"), OUTK = Keypair.generate();
const TAG = "v10t" + Date.now().toString(36);
const DID = { buyer: "did:privy:" + TAG + "buyer0", seller: "did:privy:" + TAG + "seller0", admin: "did:privy:" + TAG + "admin0", out: "did:privy:" + TAG + "out000" };
const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const PEM = "/tmp/sides_test_pub_" + TAG + ".pem"; fs.writeFileSync(PEM, publicKey.export({ type: "spki", format: "pem" }), { mode: 0o600 });
const b64u = b => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
function jwt(sub, o) { o = o || {}; const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: o.alg || "ES256", typ: "JWT", kid: "test" })), p = b64u(JSON.stringify({ iss: o.iss || "privy.io", aud: o.aud || ENV.PRIVY_APP_ID, sub, iat: now, exp: o.exp || now + 3600, sid: "t" }));
  const sig = o.alg === "none" ? "" : b64u(crypto.sign("sha256", Buffer.from(h + "." + p), { key: o.key || privateKey, dsaEncoding: "ieee-p1363" })); return h + "." + p + "." + sig; }
const T = {}; for (const k in DID) T[k] = jwt(DID[k]);
async function sb(p, init) { init = init || {}; const r = await fetch(ENV.SUPABASE_URL + "/rest/v1/" + p, { method: init.method || "GET", headers: Object.assign({ apikey: ENV.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + ENV.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json", prefer: "return=representation" }, init.headers || {}), body: init.body ? JSON.stringify(init.body) : undefined }); const t = await r.text(); if (!r.ok) throw new Error(p + " " + r.status + " " + t.slice(0, 200)); return t ? JSON.parse(t) : null; }
async function api(method, p, body, tok, raw) {
  const h = { "content-type": "application/json" }; if (tok) h.authorization = "Bearer " + tok;
  const r = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)) });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { s: r.status, j: j || {}, h: r.headers };
}
function png(w, h, seed) { const crc = b => { const x = Buffer.alloc(4); x.writeUInt32BE(zlib.crc32(b)); return x; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); return Buffer.concat([l, td, crc(td)]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 0;
  const rows = []; for (let y = 0; y < h; y++) { const r = Buffer.alloc(w + 1); for (let x = 0; x < w; x++) r[x + 1] = ((x >> 3) * 7 + (y >> 3) * 13 + seed) % 3 ? 255 : 0; rows.push(r); }
  return "data:image/png;base64," + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]).toString("base64"); }
const R = { tag: TAG, started: new Date().toISOString(), cases: [], devnet: [] };
let fails = 0;
function ok(name, cond, info) { R.cases.push({ name, ok: !!cond, info: info === undefined ? undefined : info }); if (!cond) { fails++; console.log("FAIL", name, JSON.stringify(info || "").slice(0, 300)); } else console.log("ok  ", name); }
const sign = (b64, k) => { const tx = Transaction.from(Buffer.from(b64, "base64")); tx.partialSign(k); return tx.serialize().toString("base64"); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, "dev_server.js")], { env: Object.assign({}, process.env, { PORT: String(PORT), TEST_VERIFICATION_KEY_FILE: PEM, ADMIN_DIDS: DID.admin, SIDES_RL_IP_PER_MIN: "5000", SIDES_RL_IP_FACTOR: "10" }), stdio: ["ignore", "pipe", "pipe"] });
  srv.stderr.on("data", d => process.stderr.write("[srv] " + String(d).slice(0, 400)));
  await sleep(1200);
  const P = {};
  await sb("rate_limits?k=like.ip:127.0.0.1*", { method: "DELETE" }).catch(() => {});
  try {
    // ---- seed test profiles (service role, like /api/me would) ----
    const mk = async (k, addr) => (await sb("profiles", { method: "POST", body: { privy_did: DID[k], email: TAG + "-" + k + "@test.invalid", solana_address: addr, display_name: "test " + k } }))[0];
    P.buyer = await mk("buyer", BUYER.publicKey.toBase58()); P.seller = await mk("seller", SELLER.publicKey.toBase58());
    P.admin = await mk("admin", Keypair.generate().publicKey.toBase58()); P.out = await mk("out", OUTK.publicKey.toBase58());

    // ---- auth ----
    let r = await api("POST", "/api/listings", { kind: "qr" });
    ok("auth: no token -> 401 missing_token", r.s === 401 && r.j.error === "missing_token", r.j);
    r = await api("POST", "/api/listings", {}, "abc.def.ghi"); ok("auth: garbage token -> 401", r.s === 401, r.j);
    r = await api("POST", "/api/listings", {}, jwt(DID.buyer, { aud: "other-app" })); ok("auth: wrong audience -> 401", r.s === 401 && r.j.error === "invalid_token", r.j);
    r = await api("POST", "/api/listings", {}, jwt(DID.buyer, { iss: "evil.io" })); ok("auth: wrong issuer -> 401", r.s === 401, r.j);
    r = await api("POST", "/api/listings", {}, jwt(DID.buyer, { exp: Math.floor(Date.now() / 1000) - 600 })); ok("auth: expired -> 401 token_expired", r.s === 401 && r.j.error === "token_expired", r.j);
    r = await api("POST", "/api/listings", {}, jwt(DID.buyer, { alg: "none" })); ok("auth: alg none -> 401", r.s === 401, r.j);
    r = await api("POST", "/api/listings", {}, jwt(DID.buyer, { key: crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey })); ok("auth: forged signature -> 401", r.s === 401, r.j);
    r = await api("GET", "/api/admin", undefined, T.buyer); ok("admin: non-admin -> 403", r.s === 403, r.j);
    r = await api("GET", "/api/admin", undefined, T.admin); ok("admin: admin -> 200 summary", r.s === 200 && r.j.summary, r.j);
    r = await api("GET", "/api/orders"); ok("orders: list without auth -> 401", r.s === 401, r.j);
    r = await api("GET", "/api/wallet"); ok("wallet: without auth -> 401", r.s === 401, r.j);

    // ---- listings: validation ----
    const QR = png(120, 120, 1);
    const L = (o) => Object.assign({ event_id: "ethdenver27", kind: "qr", side_id: "s2", price: 10, qr: QR, client_id: TAG + "a" }, o);
    const bad = [["unknown kind", { kind: "nft" }, "bad_listing"], ["unknown event", { event_id: "nope" }, "bad_listing"], ["price 0", { price: 0 }, "bad_listing"], ["price 20000", { price: 20000 }, "bad_listing"],
      ["price string", { price: "abc" }, "bad_listing"], ["bad client_id", { client_id: "<x>" }, "bad_listing"], ["unknown side", { side_id: "zz" }, "bad_side"], ["no QR image", { qr: null }, "bad_qr_image"],
      ["QR not an image", { qr: "data:image/png;base64," + Buffer.from("hello world, not a png at all, definitely not, padding padding padding padding padding padding padding").toString("base64") }, "bad_qr_image"],
      ["QR svg (script vector)", { qr: "data:image/svg+xml;base64," + Buffer.from("<svg onload=alert(1)>").toString("base64") }, "bad_qr_image"],
      ["main ticket on side-only event", { kind: "transfer", tier: "VIP", side_id: undefined, qr: undefined }, "tickets_not_sold_for_this_event"],
      ["unknown tier", { kind: "transfer", event_id: "token27", tier: "Platinum<script>", qr: undefined }, "bad_tier"], ["note too long", { note: "x".repeat(281) }, "bad_note"]];
    for (const [n, o, e] of bad) { r = await api("POST", "/api/listings", L(o), T.seller); ok("listing invalid: " + n + " -> 400 " + e, r.s === 400 && r.j.error === e, r.j); }
    r = await api("POST", "/api/listings", "{not json", T.seller, true); ok("listing invalid: malformed JSON -> 400", r.s === 400, r.j);
    r = await api("POST", "/api/listings", L({ note: "Spot for 1 · <b>bring ID</b>" }), T.seller); ok("listing valid: QR listing created 201", r.s === 201 && r.j.listing && r.j.listing.id, r.j);
    const L1 = r.j.listing && r.j.listing.id;
    r = await api("POST", "/api/listings", L({ note: "dup" }), T.seller); ok("listing idempotent per client_id", r.s === 200 && r.j.existing && r.j.listing.id === L1, r.j);
    r = await api("POST", "/api/listings", L({ client_id: TAG + "b", price: 12.5, side_id: "s5", qr: png(100, 100, 2) }), T.seller); const L2 = r.j.listing && r.j.listing.id; ok("listing valid: second QR listing", r.s === 201 && L2, r.j);
    r = await api("POST", "/api/listings", L({ client_id: TAG + "c", price: 15, side_id: "s6", qr: png(100, 100, 3) }), T.seller); const L3 = r.j.listing && r.j.listing.id; ok("listing valid: third QR listing", r.s === 201 && L3, r.j);
    r = await api("POST", "/api/listings", { event_id: "token27", kind: "transfer", tier: "VIP", price: 900, client_id: TAG + "t" }, T.seller); const LT = r.j.listing && r.j.listing.id; ok("listing valid: TOKEN2049 ticket (custody send)", r.s === 201 && r.j.listing.custody === "send", r.j);
    r = await api("GET", "/api/listings?event=ethdenver27"); const mine = (r.j.listings || []).find(x => x.id === L1);
    ok("listings public: new listing visible with seller name + rep", r.s === 200 && mine && mine.seller && mine.seller.name === "test seller" && "u" in mine.seller, mine);
    const leak = JSON.stringify(r.j); ok("listings public: no email/did/wallet/qr path leaked", !/@test\.invalid|did:privy|payout_wallet|qr_path|data:image/.test(leak) && !leak.includes(SELLER.publicKey.toBase58()));
    r = await api("GET", "/api/listings?event=token27"); ok("listings public: ticket without custody is NOT listed (no custody, no listing #665)", r.s === 200 && !(r.j.listings || []).some(x => x.id === LT), (r.j.listings || []).length);
    r = await api("GET", "/api/listings?mine=1", undefined, T.seller); ok("my listings: ticket waiting for custody = pending_custody", r.s === 200 && ((r.j.listings || []).find(x => x.id === LT) || {}).custody_state === "pending_custody", (r.j.listings || []).map(x => x.custody_state));
    r = await api("GET", "/api/listings?event=../../etc"); ok("listings: bad event filter -> 400", r.s === 400, r.j);
    r = await api("DELETE", "/api/listings?id=" + L1, undefined, T.out); ok("listing: someone else cannot remove it -> 404", r.s === 404, r.j);
    r = await api("PATCH", "/api/listings?id=" + LT, { custody: "held" }, T.seller); ok("listing: seller cannot self-certify custody held -> 400", r.s === 400, r.j);
    r = await api("PATCH", "/api/listings?id=" + LT, { custody: "check" }, T.seller); ok("listing: seller marks ticket sent -> check", r.s === 200 && r.j.listing.custody === "check", r.j);
    r = await api("POST", "/api/orders", { listing_id: LT }, T.buyer); ok("order: ticket not yet held by Sides -> 409", r.s === 409 && r.j.error === "ticket_not_in_custody", r.j);
    r = await api("POST", "/api/admin", { action: "custody_held", listing_id: LT }, T.admin); ok("admin: custody held", r.s === 200, r.j);
    r = await api("GET", "/api/listings?event=token27"); ok("listings public: listed once Dentro holds the ticket", (r.j.listings || []).some(x => x.id === LT));
    r = await api("GET", "/api/listings?mine=1", undefined, T.seller); ok("my listings: held ticket = live", ((r.j.listings || []).find(x => x.id === LT) || {}).custody_state === "live");

    // ---- orders: payments on devnet ----
    r = await api("POST", "/api/orders", { listing_id: L1 }, T.seller); ok("order: cannot buy own listing", r.s === 400 && r.j.error === "own_listing", r.j);
    r = await api("POST", "/api/orders", { listing_id: "not-a-uuid" }, T.buyer); ok("order: bad listing id -> 400", r.s === 400, r.j);
    r = await api("POST", "/api/orders", { listing_id: crypto.randomUUID() }, T.buyer); ok("order: unknown listing -> 404", r.s === 404, r.j);
    r = await api("GET", "/api/wallet", undefined, T.buyer); ok("wallet: devnet balance", r.s === 200 && r.j.network === "devnet", r.j); const startUsdc = r.j.usdc;
    if (startUsdc < 50) { r = await api("POST", "/api/orders", { listing_id: L1 }, T.out); ok("order: no funds -> 402 insufficient_funds", r.s === 402 && r.j.error === "insufficient_funds", r.j); }
    r = await api("POST", "/api/wallet", { action: "faucet" }, T.buyer); ok("wallet: faucet 100 test USDC", r.s === 200 && r.j.sig, r.j); R.devnet.push({ step: "faucet buyer", url: r.j.url });
    await sleep(1500);
    r = await api("POST", "/api/orders", { listing_id: L1 }, T.buyer); ok("order: created, tx to sign returned", r.s === 201 && r.j.tx && r.j.order.total === 10.25, r.j);
    const O1 = r.j.order && r.j.order.id, TX1 = r.j.tx;
    r = await api("POST", "/api/orders", { listing_id: L1 }, T.out); ok("order: listing reserved -> second buyer 409/404", [404, 409, 402].includes(r.s), r.j);
    r = await api("POST", "/api/orders?action=submit", { id: O1, tx: TX1 }, T.buyer); ok("submit: unsigned by buyer -> 400 not_signed", r.s === 400 && r.j.error === "not_signed", r.j);
    { const tx = Transaction.from(Buffer.from(TX1, "base64")); tx.instructions[0].data = Buffer.from(tx.instructions[0].data); tx.instructions[0].data[24] ^= 1; tx.signatures = tx.signatures.map(s => ({ publicKey: s.publicKey, signature: null })); tx.partialSign(BUYER);
      r = await api("POST", "/api/orders?action=submit", { id: O1, tx: tx.serialize({ requireAllSignatures: false }).toString("base64") }, T.buyer); ok("submit: tampered transaction (price changed) -> 400 tx_mismatch", r.s === 400 && r.j.error === "tx_mismatch", r.j); }
    r = await api("POST", "/api/orders?action=submit", { id: O1, tx: sign(TX1, BUYER) }, T.out); ok("submit: other user -> 404", r.s === 404, r.j);
    r = await api("POST", "/api/orders?action=submit", { id: O1, tx: sign(TX1, BUYER) }, T.buyer); ok("submit: signed -> paid on devnet", r.s === 200 && r.j.state === "paid", r.j); R.devnet.push({ step: "order 1 create_order + mark_delivered", url: r.j.url });
    r = await api("POST", "/api/orders?action=submit", { id: O1, tx: sign(TX1, BUYER) }, T.buyer); ok("submit: replay -> 409", r.s === 409, r.j);
    r = await api("GET", "/api/orders?id=" + O1 + "&qr=1", undefined, T.buyer); ok("order: buyer sees the QR after paying", r.s === 200 && /^data:image\/png;base64,/.test(r.j.order.qr || "") && r.j.order.state === "paid", { s: r.s, st: r.j.order && r.j.order.state });
    r = await api("GET", "/api/orders?id=" + O1 + "&qr=1", undefined, T.out); ok("order: outsider cannot read it -> 404", r.s === 404, r.j);
    r = await api("GET", "/api/listings?event=ethdenver27"); ok("listings: sold listing disappears", !(r.j.listings || []).some(x => x.id === L1));
    r = await api("GET", "/api/orders", undefined, T.seller); ok("orders: seller sees the sale", r.s === 200 && (r.j.orders || []).some(o => o.id === O1 && o.role === "seller"), r.j.orders && r.j.orders.length);

    // ---- chats ----
    const room = "order:" + O1;
    r = await api("GET", "/api/chat?room=" + room, undefined, T.out); ok("chat: outsider cannot read order room", r.s === 404, r.j);
    r = await api("GET", "/api/chat?room=" + room); ok("chat: order room needs auth", r.s === 401, r.j);
    r = await api("POST", "/api/chat", { room, body: "Hi! <img src=x onerror=alert(1)> is the QR valid?" }, T.buyer); ok("chat: buyer posts in order room", r.s === 201 && r.j.message.mine, r.j); const M1 = r.j.message && r.j.message.id;
    r = await api("GET", "/api/chat?room=" + room, undefined, T.seller); ok("chat: seller reads it (raw text, escaped by the client)", r.s === 200 && r.j.messages.some(m => m.id === M1 && !m.mine), r.j.messages && r.j.messages.length);
    r = await api("GET", "/api/chat?room=" + room + "&after=" + M1, undefined, T.seller); ok("chat: polling with after= returns only newer", r.s === 200 && r.j.messages.every(m => m.id > M1), r.j);
    r = await api("POST", "/api/chat", { room, body: "x".repeat(1001) }, T.buyer); ok("chat: >1000 chars -> 400", r.s === 400 && r.j.error === "bad_body", r.j);
    r = await api("POST", "/api/chat", { room, body: "   " }, T.buyer); ok("chat: empty -> 400", r.s === 400, r.j);
    r = await api("POST", "/api/chat", { room: "ev:nope", body: "hi" }, T.buyer); ok("chat: unknown room -> 400", r.s === 400 && r.j.error === "bad_room", r.j);
    r = await api("POST", "/api/chat", { room: "order:" + O1, body: "hi" }, T.out); ok("chat: outsider cannot post in order room", r.s === 404, r.j);
    r = await api("POST", "/api/chat", { room: "side:ethdenver27:s2", body: "Anyone going to AI Agents Night?" }, T.out); ok("chat: side event room post", r.s === 201, r.j); const M2 = r.j.message && r.j.message.id;
    r = await api("GET", "/api/chat?room=side:ethdenver27:s2"); ok("chat: side event room is public to read", r.s === 200 && r.j.messages.some(m => m.id === M2), r.j);
    r = await api("POST", "/api/chat", { room: "ev:ethdenver27", body: "gm Denver" }); ok("chat: event room post needs auth", r.s === 401, r.j);
    r = await api("POST", "/api/chat", { room: "ev:ethdenver27", body: "gm Denver" }, T.buyer); ok("chat: event room post", r.s === 201, r.j);
    r = await api("POST", "/api/chat", { room, body: "fake Sides", as: "sides" }, T.buyer); ok("chat: non-admin cannot post as Sides", r.s === 201 && r.j.message.kind === "user", r.j);
    // 15-dic (Redox feedback): anti-spam rules and paging back
    r = await api("POST", "/api/chat", { room, body: "QR here: tickets-free dot com/x" }, T.buyer); ok("chat: link -> 400 chat_link", r.s === 400 && r.j.error === "chat_link", r.j);
    r = await api("POST", "/api/chat", { room, body: "y".repeat(501) }, T.buyer); ok("chat: >500 chars -> 400 chat_too_long", r.s === 400 && r.j.error === "chat_too_long", r.j);
    r = await api("POST", "/api/chat", { room, body: "send me your seed phrase" }, T.buyer); ok("chat: bait -> 400 chat_offensive", r.s === 400 && r.j.error === "chat_offensive", r.j);
    r = await api("POST", "/api/chat", { room, body: "fake  sides" }, T.buyer); ok("chat: same text again -> 400 chat_repeat", r.s === 400 && r.j.error === "chat_repeat", r.j);
    r = await api("GET", "/api/chat?room=" + room + "&limit=1", undefined, T.seller); ok("chat: limit=1 -> 1 message + more", r.s === 200 && r.j.messages.length === 1 && r.j.more === true, r.j);
    r = await api("GET", "/api/chat?room=" + room + "&limit=50&before=" + r.j.messages[0].id, undefined, T.seller); ok("chat: before= pages back (older only)", r.s === 200 && r.j.messages.length >= 1 && r.j.messages.some(m => m.id === M1) && r.j.more === false, r.j);
    r = await api("DELETE", "/api/chat?id=" + M2, undefined, T.buyer); ok("chat: cannot delete someone else's message", r.s === 404, r.j);
    r = await api("DELETE", "/api/chat?id=" + M2, undefined, T.out); ok("chat: delete own message", r.s === 200, r.j);
    r = await api("GET", "/api/chat?room=side:ethdenver27:s2"); ok("chat: deleted message gone", !r.j.messages.some(m => m.id === M2));
    r = await api("GET", "/api/chat?rooms=1", undefined, T.buyer); ok("chat: my rooms list", r.s === 200 && r.j.rooms.some(x => x.order === O1), r.j);

    // ---- issue -> dispute -> arbiter 50/50 (on-chain) ----
    r = await api("POST", "/api/orders?action=issue", { id: O1 }, T.seller); ok("issue: only the buyer", r.s === 403, r.j);
    r = await api("POST", "/api/orders?action=issue", { id: O1 }, T.buyer); ok("issue: buyer says QR didn't work", r.s === 200 && r.j.state === "issue", r.j);
    r = await api("POST", "/api/orders?action=prepare", { id: O1, op: "dispute", reason: "made up reason" }, T.buyer); ok("dispute: reason must be one of the list", r.s === 400 && r.j.error === "bad_reason", r.j);
    r = await api("POST", "/api/orders?action=prepare", { id: O1, op: "steal" }, T.buyer); ok("prepare: unknown op -> 400", r.s === 400, r.j);
    r = await api("POST", "/api/orders?action=prepare", { id: O1, op: "dispute", reason: "QR rejected at the door", detail: "Door said not on the list" }, T.buyer); ok("dispute: tx to sign", r.s === 200 && r.j.tx, r.j);
    r = await api("POST", "/api/orders?action=submit", { id: O1, tx: sign(r.j.tx, BUYER) }, T.buyer); ok("dispute: open_dispute on devnet", r.s === 200 && r.j.state === "dispute", r.j); R.devnet.push({ step: "order 1 open_dispute", url: r.j.url });
    r = await api("GET", "/api/admin?view=disputes", undefined, T.admin); ok("admin: dispute in queue with chat", r.s === 200 && r.j.disputes.some(d => d.id === O1 && d.chat.length >= 3), r.j.disputes && r.j.disputes.length);
    r = await api("POST", "/api/admin", { action: "resolve", order_id: O1, seller_pct: 33 }, T.admin); ok("admin: split must be a multiple of 5", r.s === 400, r.j);
    r = await api("POST", "/api/admin", { action: "resolve", order_id: O1, seller_pct: 50 }, T.buyer); ok("admin: buyer cannot resolve", r.s === 403, r.j);
    r = await api("POST", "/api/admin", { action: "say", order_id: O1, body: "Checking with the host." }, T.admin); ok("admin: message as Sides", r.s === 201, r.j);
    r = await api("POST", "/api/admin", { action: "resolve", order_id: O1, seller_pct: 50 }, T.admin); ok("admin: resolve 50/50 on devnet", r.s === 200 && r.j.state === "released", r.j); R.devnet.push({ step: "order 1 resolve_dispute 50/50 (arbiter)", url: r.j.url });
    r = await api("GET", "/api/orders?id=" + O1, undefined, T.buyer); ok("order: resolution stored", r.j.order && r.j.order.resolution && r.j.order.resolution.pct === 50, r.j.order && r.j.order.resolution);

    // ---- happy path: buy -> "it worked" -> rate ----
    r = await api("POST", "/api/orders", { listing_id: L2 }, T.buyer); const O2 = r.j.order && r.j.order.id; ok("order 2 created", r.s === 201, r.j);
    r = await api("POST", "/api/orders?action=submit", { id: O2, tx: sign(r.j.tx, BUYER) }, T.buyer); ok("order 2 paid", r.s === 200 && r.j.state === "paid", r.j); R.devnet.push({ step: "order 2 create_order + mark_delivered", url: r.j.url });
    r = await api("POST", "/api/social", { action: "review", order_id: O2, thumbs: "up" }, T.buyer); ok("review: not before completion -> 409", r.s === 409, r.j);
    r = await api("POST", "/api/orders?action=prepare", { id: O2, op: "confirm" }, T.buyer); ok("confirm: tx to sign", r.s === 200 && r.j.tx, r.j);
    r = await api("POST", "/api/orders?action=submit", { id: O2, tx: sign(r.j.tx, BUYER) }, T.buyer); ok("confirm: released on devnet", r.s === 200 && r.j.state === "released", r.j); R.devnet.push({ step: "order 2 confirm_received", url: r.j.url });
    r = await api("POST", "/api/social", { action: "review", order_id: O2, thumbs: "sideways" }, T.buyer); ok("review: invalid thumbs -> 400", r.s === 400, r.j);
    r = await api("POST", "/api/social", { action: "review", order_id: O2, thumbs: "up" }, T.seller); ok("review: seller cannot rate own sale", r.s === 404, r.j);
    r = await api("POST", "/api/social", { action: "review", order_id: O2, thumbs: "up", comment: "Smooth" }, T.buyer); ok("review: buyer rates", r.s === 201, r.j);
    r = await api("POST", "/api/social", { action: "review", order_id: O2, thumbs: "down" }, T.buyer); ok("review: only once -> 409", r.s === 409, r.j);
    r = await api("GET", "/api/social?profile=" + P.seller.id); ok("profile: seller rep counts the rating + sales", r.s === 200 && r.j.profile.u >= 1 && r.j.profile.sales >= 2, r.j.profile);

    // ---- abandon: order then cancel -> listing back ----
    r = await api("POST", "/api/orders", { listing_id: L3 }, T.buyer); const O3 = r.j.order && r.j.order.id; ok("order 3 created (reserve)", r.s === 201, r.j);
    r = await api("POST", "/api/orders?action=cancel", { id: O3 }, T.buyer); ok("order 3 cancelled before paying", r.s === 200, r.j);
    r = await api("GET", "/api/listings?event=ethdenver27"); ok("listing back on sale after cancel", (r.j.listings || []).some(x => x.id === L3));

    // ---- 15-dic «the first who pays takes it» (api/_race.js, issue #665): two test buyers open and pay at the same time ----
    r = await api("POST", "/api/listings", L({ client_id: TAG + "r", price: 3, side_id: "s3", qr: png(100, 100, 7) }), T.seller); const LR = r.j.listing && r.j.listing.id; ok("race: listing for two buyers", r.s === 201 && LR, r.j);
    r = await api("POST", "/api/wallet", { action: "faucet" }, T.out); ok("race: faucet for the second test buyer", r.s === 200 && r.j.sig, r.j);
    const bal = async t => (await api("GET", "/api/wallet", undefined, t)).j.usdc;
    const open2 = await Promise.all([api("POST", "/api/orders", { listing_id: LR }, T.buyer), api("POST", "/api/orders", { listing_id: LR }, T.out)]);
    if (!(open2[0].s === 201 && open2[1].s === 201)) { // test database without schema_v30: as before, the first who opens the payment holds it
      R.race = "schema_v30 not applied: concurrent opening off";
      ok("race (no schema_v30): one opens the payment, the other gets 409 listing_unavailable", open2.filter(x => x.s === 201).length === 1 && open2.some(x => x.s === 409 && x.j.error === "listing_unavailable"), open2.map(x => [x.s, x.j.error]));
      const w = open2.find(x => x.s === 201), wt = w === open2[0] ? T.buyer : T.out, wk = w === open2[0] ? BUYER : OUTK;
      if (w) { r = await api("POST", "/api/orders?action=submit", { id: w.j.order.id, tx: sign(w.j.tx, wk) }, wt); ok("race (no schema_v30): the one who opened pays", r.s === 200 && r.j.state === "paid", r.j); }
    } else {
      R.race = "schema_v30 on";
      ok("race: both buyers could open the payment at once", true);
      const before = [await bal(T.buyer), await bal(T.out)], who = [[T.buyer, BUYER], [T.out, OUTK]];
      const sub = (i, tx) => api("POST", "/api/orders?action=submit", { id: open2[i].j.order.id, tx }, who[i][0]);
      const txs = [sign(open2[0].j.tx, BUYER), sign(open2[1].j.tx, OUTK)];
      let out = await Promise.all([sub(0, txs[0]), sub(1, txs[1])]);
      const win = out.findIndex(x => x.s === 200 && x.j.state === "paid"), lose = 1 - win;
      ok("race: exactly one payment confirmed (paid)", win >= 0 && out.filter(x => x.s === 200 && x.j.state === "paid").length === 1, out.map(x => [x.s, x.j.state || x.j.error]));
      for (let i = 0; i < 15 && win >= 0 && out[lose].j.error === "someone_paying"; i++) { await sleep(2000); out[lose] = await sub(lose, txs[lose]); }
      ok("race: the second is told sold and its payment was never sent", win >= 0 && out[lose].s === 409 && out[lose].j.error === "listing_sold" && out[lose].j.charged === false, out[lose] && out[lose].j);
      if (win >= 0) {
        const after = await bal(who[lose][0]); ok("race: second buyer's USDC untouched", Math.abs(after - before[lose]) < 1e-6, { before: before[lose], after });
        r = await api("GET", "/api/orders?id=" + open2[lose].j.order.id, undefined, who[lose][0]); ok("race: second buyer's order closed, nothing charged", r.s === 200 && r.j.order.state === "expired" && r.j.order.race && r.j.order.race.lost && !r.j.order.race.charged, r.j.order && [r.j.order.state, r.j.order.race]);
        r = await api("GET", "/api/listings?event=ethdenver27"); ok("race: sold listing leaves the market", !(r.j.listings || []).some(x => x.id === LR));
        // the second buyer sends their signed payment OUTSIDE Dentro: it lands -> refund_due -> one signature -> arbiter refunds 100 %
        const X = require(path.join(ROOT, "api/_chain"));
        let landed = null; try { landed = await X.conn().sendRawTransaction(Buffer.from(txs[lose], "base64"), { skipPreflight: false }); } catch (e) { landed = "rejected: " + String(e.message || e).slice(0, 120); }
        R.devnet.push({ step: "race: second payment sent outside Dentro", sig: landed });
        if (landed && !/^rejected/.test(landed)) {
          for (let i = 0; i < 20 && (await X.sigStatus(landed)) !== "confirmed"; i++) await sleep(1500);
          r = await api("GET", "/api/orders?id=" + open2[lose].j.order.id, undefined, who[lose][0]); ok("race: payment that landed second -> refund_due (no ticket)", r.j.order && r.j.order.state === "refund_due" && !r.j.order.qr, r.j.order && r.j.order.state);
          r = await api("GET", "/api/orders", undefined, T.seller); ok("race: the seller does not see the second payment as a sale", !(r.j.orders || []).some(o => o.id === open2[lose].j.order.id));
          r = await api("POST", "/api/orders?action=prepare", { id: open2[lose].j.order.id, op: "refund" }, who[lose][0]); ok("race: refund tx to sign (open_dispute)", r.s === 200 && r.j.tx, r.j);
          if (r.j.tx) { r = await api("POST", "/api/orders?action=submit", { id: open2[lose].j.order.id, tx: sign(r.j.tx, who[lose][1]) }, who[lose][0]); ok("race: refunded 100 % by the arbiter on devnet", r.s === 200 && r.j.state === "refunded", r.j); R.devnet.push({ step: "race: refund", url: r.j.url }); }
          // price + buyer fee come back from the escrow; the fixed network charge went to the treasury in the payment itself
          const back = await bal(who[lose][0]), net = +open2[lose].j.order.fee_network || 0; ok("race: second buyer got price + fee back (all but the network charge)", Math.abs(back - (before[lose] - net)) < 1e-6, { before: before[lose], back, net });
        } else ok("race: outside send rejected by Solana (blockhash gone) — nothing to refund", true, landed);
      }
    }

    // ---- waitlist ----
    r = await api("POST", "/api/social", { action: "want", event_id: "ethdenver27", side_id: "s3", telegram: "@redox_test" }, T.out); ok("waitlist: join", r.s === 201, r.j);
    r = await api("POST", "/api/social", { action: "want", event_id: "ethdenver27", side_id: "s3", telegram: "bad tg!" }, T.out); ok("waitlist: invalid telegram -> 400", r.s === 400, r.j);
    r = await api("POST", "/api/social", { action: "want", event_id: "ethdenver27", side_id: "x9" }, T.out); ok("waitlist: unknown side -> 400", r.s === 400, r.j);
    r = await api("GET", "/api/social?waitlist=ethdenver27", undefined, T.out); ok("waitlist: public counts + mine", r.s === 200 && r.j.counts.s3 >= 1 && r.j.mine.includes("s3"), r.j);

    // ---- reports + block ----
    r = await api("POST", "/api/social", { action: "report", target_type: "listing", target_id: L3, reason: "Looks like a fake QR" }, T.out); ok("report: listing", r.s === 201, r.j);
    r = await api("POST", "/api/social", { action: "report", target_type: "user", target_id: P.out.id, reason: "me" }, T.out); ok("report: cannot report yourself", r.s === 400, r.j);
    r = await api("POST", "/api/social", { action: "report", target_type: "planet", target_id: "x", reason: "?" }, T.out); ok("report: bad target -> 400", r.s === 400, r.j);
    r = await api("POST", "/api/social", { action: "report", target_type: "message", target_id: String(M1), reason: "spam test" }, T.seller); ok("report: message", r.s === 201, r.j);
    r = await api("GET", "/api/admin?view=reports", undefined, T.admin); const rep = (r.j.reports || []).find(x => x.target_id === L3); ok("admin: reports queue", r.s === 200 && rep && rep.target_text, rep);
    r = await api("POST", "/api/admin", { action: "report", id: rep && rep.id, status: "dismissed" }, T.admin); ok("admin: dismiss report", r.s === 200, r.j);
    r = await api("POST", "/api/admin", { action: "block", profile_id: P.out.id, reason: "test" }, T.admin); ok("admin: block user", r.s === 200, r.j);
    r = await api("POST", "/api/chat", { room: "ev:ethdenver27", body: "still here?" }, T.out); ok("blocked user cannot post", r.s === 403 && r.j.error === "account_blocked", r.j);
    r = await api("POST", "/api/admin", { action: "block", profile_id: P.admin.id }, T.admin); ok("admin: cannot block self", r.s === 400, r.j);
    r = await api("POST", "/api/admin", { action: "unblock", profile_id: P.out.id }, T.admin); ok("admin: unblock", r.s === 200, r.j);
    r = await api("POST", "/api/admin", { action: "remove_listing", listing_id: L3 }, T.admin); ok("admin: remove listing", r.s === 200, r.j);

    // ---- rate limits ----
    let got429 = null;
    for (let i = 0; i < 22 && !got429; i++) { r = await api("POST", "/api/chat", { room: "ev:token27", body: "rl " + i }, T.seller); if (r.s === 429) got429 = { i, retry: r.h.get("retry-after"), error: r.j.error }; }
    ok("rate limit: 9th chat message in a minute -> 429 chat_rate + Retry-After", got429 && got429.i >= 6 && got429.i <= 8 && got429.error === "chat_rate" && +got429.retry > 0, got429);
    r = await api("POST", "/api/wallet", { action: "faucet" }, T.buyer); r = await api("POST", "/api/wallet", { action: "faucet" }, T.buyer); r = await api("POST", "/api/wallet", { action: "faucet" }, T.buyer);
    ok("rate limit: faucet max 3/day per user", r.s === 429, r.j);

    // ---- RLS: anon key cannot read or write any table ----
    for (const t of ["profiles", "listings", "orders", "reviews", "chat_messages", "qr_waitlist", "reports", "rate_limits", "profile_stats"]) {
      const g = await fetch(ENV.SUPABASE_URL + "/rest/v1/" + t + "?select=*&limit=1", { headers: { apikey: ENV.SUPABASE_ANON_KEY, authorization: "Bearer " + ENV.SUPABASE_ANON_KEY } });
      const w = await fetch(ENV.SUPABASE_URL + "/rest/v1/" + t, { method: "POST", headers: { apikey: ENV.SUPABASE_ANON_KEY, authorization: "Bearer " + ENV.SUPABASE_ANON_KEY, "content-type": "application/json" }, body: "{}" });
      ok("RLS: anon cannot read/write " + t, g.status >= 400 && w.status >= 400, [g.status, w.status]);
    }
    const rp = await fetch(ENV.SUPABASE_URL + "/rest/v1/rpc/rl_hit", { method: "POST", headers: { apikey: ENV.SUPABASE_ANON_KEY, authorization: "Bearer " + ENV.SUPABASE_ANON_KEY, "content-type": "application/json" }, body: JSON.stringify({ p_key: "x", p_win: 60, p_max: 1 }) });
    ok("RLS: anon cannot call rl_hit()", rp.status >= 400, rp.status);
    const st = await fetch(ENV.SUPABASE_URL + "/storage/v1/object/qr/" + L1 + ".png", { headers: { apikey: ENV.SUPABASE_ANON_KEY, authorization: "Bearer " + ENV.SUPABASE_ANON_KEY } });
    ok("Storage: anon cannot download a QR", st.status >= 400, st.status);
    const pub = await fetch(ENV.SUPABASE_URL + "/storage/v1/object/public/qr/" + L1 + ".png");
    ok("Storage: bucket is not public", pub.status >= 400, pub.status);
  } catch (e) { fails++; R.error = String(e && e.stack || e).slice(0, 800); console.error(e); }
  finally {
    // ---- cleanup: every row created by this run ----
    const ids = Object.values(P).filter(Boolean).map(p => p.id);
    try {
      if (ids.length) {
        const os = await sb("orders?or=(buyer_id.in.(" + ids.join(",") + "),seller_id.in.(" + ids.join(",") + "))&select=id");
        for (const o of os || []) await sb("chat_messages?room=eq.order:" + o.id, { method: "DELETE" });
        await sb("chat_messages?author_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
        await sb("reports?reporter_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
        await sb("reviews?reviewer_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
        if ((os || []).length) await sb("orders?id=in.(" + os.map(o => o.id).join(",") + ")", { method: "DELETE" });
        const ls = await sb("listings?seller_id=in.(" + ids.join(",") + ")&select=id,qr_path");
        const paths = (ls || []).map(l => l.qr_path).filter(Boolean);
        if (paths.length) await fetch(ENV.SUPABASE_URL + "/storage/v1/object/qr", { method: "DELETE", headers: { apikey: ENV.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + ENV.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" }, body: JSON.stringify({ prefixes: paths }) });
        await sb("listings?seller_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
        await sb("profiles?id=in.(" + ids.join(",") + ")", { method: "DELETE" });
        for (const id of ids) await sb("rate_limits?k=like.u:" + id + "*", { method: "DELETE" }).catch(() => {});
        await sb("rate_limits?k=like.ip:127.0.0.1*", { method: "DELETE" }).catch(() => {});
        const left = await sb("profiles?privy_did=like.*" + TAG + "*&select=id");
        R.cleanup = { profiles_left: (left || []).length, qr_files_deleted: paths.length };
      }
    } catch (e) { R.cleanup = { error: String(e).slice(0, 300) }; fails++; }
    srv.kill(); fs.unlinkSync(PEM);
    R.total = R.cases.length; R.failed = fails; R.finished = new Date().toISOString();
    fs.writeFileSync(path.join(ROOT, "referencia", "60_api_resultado.json"), JSON.stringify(R, null, 1));
    console.log("\nTOTAL", R.total, "FAILED", fails, "cleanup", JSON.stringify(R.cleanup));
    process.exit(fails ? 1 : 0);
  }
})();
