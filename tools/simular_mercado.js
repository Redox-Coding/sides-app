#!/usr/bin/env node
// Dentro TEST APP market simulator (6-dic, Redox): simulated people, listings, sales, ratings, chats and offers on
// sides-preview (Solana devnet, test money). NEVER touches the main app: it refuses to run if the database is the main one.
//   node tools/simular_mercado.js seed      idempotent: people + ~35 live listings + sold history + ratings + event chats
//   node tools/simular_mercado.js clean     removes everything simulated that can be removed (collateral back on-chain first)
//                                           [--people] also deletes the simulated profiles (only when nothing real points at them)
//   node tools/simular_mercado.js tick      ONE light step of live activity (cron): replies, offer answers and, every 20-40 min,
//                                           one action (new listing, offer to a real user, a simulated sale, an event chat line)
//   node tools/simular_mercado.js status    counts
// The code paths are the app's own: every write that a person could do goes through the same API handlers (api/*.js) run in
// this process as the simulated person (QR reviewer, custody, collateral on-chain...). Templates only, no AI.
// Env: keys from SIDES_KEYS_DIR (default ~/.config/chain-detective/sides): supabase.env (TEST db), privy.env, devnet-*.json.
// tick only runs with DENTRO_SIM_ON=1 (the cron wrapper sets it; off = nothing happens). State: SIM_STATE (json file).
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.join(__dirname, "..");
const HOME = process.env.HOME;
const KD = process.env.SIDES_KEYS_DIR || path.join(HOME, ".config/chain-detective/sides");
const STATE = process.env.SIM_STATE || path.join(HOME, ".local/share/sides-privado/simulacion-estado.json");
const readEnv = f => { const o = {}; try { for (const line of fs.readFileSync(f, "utf8").split("\n")) { const m = /^(?:export\s+)?([A-Z0-9_]+)=(.*)$/.exec(line.trim()); if (m) o[m[1]] = m[2].replace(/\s+#.*$/, "").replace(/^["']|["']$/g, ""); } } catch (_) {} return o; };
// ---------------------------------------------------------------- safety: test database + devnet only
const TEST = readEnv(path.join(KD, "supabase.env")), MAIN = readEnv(path.join(KD, "supabase-main.env"));
if (!TEST.SUPABASE_URL || !TEST.SUPABASE_SERVICE_ROLE_KEY) { console.error("no test database keys in " + KD + "/supabase.env"); process.exit(2); }
if (MAIN.SUPABASE_URL && MAIN.SUPABASE_URL.replace(/\/$/, "") === TEST.SUPABASE_URL.replace(/\/$/, "")) { console.error("REFUSED: supabase.env points at the MAIN database"); process.exit(2); }
for (const k of Object.keys(process.env)) if (/^SIDES_/.test(k)) delete process.env[k]; // nothing inherited (e.g. SIDES_NETWORK=mainnet)
Object.assign(process.env, { SUPABASE_URL: TEST.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: TEST.SUPABASE_SERVICE_ROLE_KEY });
for (const [k, v] of Object.entries(readEnv(path.join(KD, "privy.env")))) if (/^PRIVY_/.test(k)) process.env[k] = v;
for (const [k, f] of Object.entries({ SIDES_OPERATOR_KEY: "devnet-operator.json", SIDES_ARBITER_KEY: "devnet-arbiter.json", SIDES_FAUCET_KEY: "devnet-faucet.json" })) process.env[k] = fs.readFileSync(path.join(KD, f), "utf8").trim();
const H = readEnv(path.join(HOME, ".config/chain-detective/helius-dev.env")); if (H.HELIUS_DEV_API_KEY) process.env.HELIUS_API_KEY = H.HELIUS_DEV_API_KEY;
Object.assign(process.env, { SIDES_COLLATERAL: "1", SIDES_LUMA_ONLY: "1", SIDES_LUMA_CLAIM_GATE: "1", SIDES_INBOX: "1", SIDES_CUSTODY_ADDRESS_MODE: "plus",
  SIDES_CUSTODY_MAILBOX: "getdentro@proton.me", SIDES_CUSTODY_TRUST_MAILBOX: "1", SIDES_RATE_LIMIT: "off" });
const CI = readEnv(path.join(KD, "custody-inbound-preview.env")); if (CI.SIDES_CUSTODY_INBOUND_SECRET) process.env.SIDES_CUSTODY_INBOUND_SECRET = CI.SIDES_CUSTODY_INBOUND_SECRET;
const NET = require(path.join(ROOT, "api/_net"));
if (NET.net().main || NET.net().network !== "devnet") { console.error("REFUSED: not devnet"); process.exit(2); }
const A = require(path.join(ROOT, "api/_auth"));
const C = require(path.join(ROOT, "api/_catalog"));
const Q = require(path.join(ROOT, "api/_qr"));
const X = require(path.join(ROOT, "api/_chain"));
const I = require(path.join(ROOT, "api/_inbox"));
const W3 = require("@solana/web3.js");
// the API handlers run here AS a simulated person (never as a real user: only profiles with privy_did "sim:")
let CUR = null;
A.requireUser = async () => { if (!CUR) throw A.err("missing_token", 401); return CUR; };
A.optionalUser = async () => CUR;
async function api(name, method, query, body, who, admin) {
  if (who && !/^sim:/.test(who.privy_did)) throw new Error("refusing to act as a real user");
  CUR = who ? { claims: { sub: who.privy_did }, profile: who, admin: !!admin } : null;
  const out = { status: 0, body: null };
  const req = { method, query: query || {}, body, headers: Object.assign({ "x-real-ip": "10.0.0.9" }, who ? { authorization: "Bearer sim" } : {}), url: "/api/" + name };
  const res = { statusCode: 200, setHeader() {}, end(s) { out.status = this.statusCode; try { out.body = JSON.parse(s); } catch (_) { out.body = s; } } };
  try { await require(path.join(ROOT, "api", name + ".js"))(req, res); } finally { CUR = null; }
  return out;
}
const sb = A.sb;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();
const log = (...a) => console.log(new Date().toISOString().slice(0, 19) + "Z", ...a);
// deterministic pick from a string seed (templates are chosen by context, timing is random)
const hnum = s => parseInt(crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 8), 16);
const pick = (arr, seed) => arr[hnum(seed) % arr.length];
const rnd = (a, b) => a + Math.random() * (b - a);
// ---------------------------------------------------------------- people
const PEOPLE = JSON.parse(fs.readFileSync(path.join(__dirname, "simulacion/personas.json"), "utf8"));
const KEYDIR = path.join(KD, "sim-personas");
function keypair(slug) {
  fs.mkdirSync(KEYDIR, { recursive: true, mode: 0o700 });
  const f = path.join(KEYDIR, slug + ".json");
  if (!fs.existsSync(f)) { const k = W3.Keypair.generate(); fs.writeFileSync(f, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 }); }
  return W3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(f, "utf8"))));
}
const SEL = A.PUB_PROFILE;
async function ensurePeople() {
  const out = {};
  for (const p of PEOPLE) {
    const kp = keypair(p.slug);
    const row = { id: p.id, privy_did: "sim:dentro:" + p.slug, email: p.slug + "@sim.dentro.test", solana_address: kp.publicKey.toBase58(), display_name: p.name,
      created_at: p.since + "T10:00:00Z", simulated: true, updated_at: nowIso() };
    const r = await sb("profiles?on_conflict=id&select=" + SEL, { method: "POST", body: row, headers: { prefer: "resolution=merge-duplicates,return=representation" } });
    out[p.slug] = Object.assign(r[0], { kp, slug: p.slug });
  }
  return out;
}
async function people() {
  const rows = await sb("profiles?privy_did=like.sim:dentro:*&select=" + SEL);
  const out = {}; for (const r of rows || []) { const slug = r.privy_did.split(":")[2]; out[slug] = Object.assign(r, { kp: keypair(slug), slug }); }
  return out;
}
// ---------------------------------------------------------------- what simulated people sell
const SIDE_QR = [["ethdenver27", "s1"], ["ethdenver27", "s2"], ["token27", "t1"], ["token27", "t3"]];
const NOTES = {
  qr: ["Can't make it anymore, flight changed", "Got two by mistake", "Double-booked that evening", "Selling at cost, enjoy!", "Plans changed, someone should use it", ""],
  main: ["Company bought me a pass, selling mine", "Can't travel that week", "Bought early bird, plans changed", "Selling below what I paid", "Work trip cancelled", "", ""],
};
// [event, tier, priceUSD, currency?] -> main-event listings (the ticket profile of each event decides how Dentro holds it)
const MAIN_PLAN = [
  ["token27", "General Admission", 640], ["token27", "General Admission", 590, "EUR"], ["token27", "General Admission", 615], ["token27", "VIP", 1450],
  ["token2049sg27", "General Admission", 520], ["token2049sg27", "VIP", 1290],
  ["devcon9", "General Admission", 85], ["devcon9", "General Admission", 95], ["devcon9", "General Admission", 120, "EUR"],
  ["ethcc27", "Full Pass", 260, "EUR"], ["ethcc27", "Day Pass", 95, "EUR"], ["ethcc27", "Full Pass", 240],
  ["btcprague27", "3-day All Access", 210, "EUR"], ["btcprague27", "VIP", 690],
  ["bitcoin27", "Conference pass", 299], ["bitcoin27", "Conference pass", 275],
  ["breakpoint27", "General Admission", 180], ["breakpoint27", "General Admission", 165],
  ["dasnyc27", "General Admission", 450], ["dasnyc27", "VIP", 980],
  ["hkweb3fest27", "Three Day Pass", 90],
  ["ethconf27", "General Pass", 150], ["ethconf27", "Pro Pass", 340],
  ["ethprague27", "Standard", 70, "EUR"], ["ethprague27", "Standard", 65],
];
const QR_PLAN = [["ethdenver27", "s1", 25], ["ethdenver27", "s1", 18], ["ethdenver27", "s2", 35], ["ethdenver27", "s2", 30, "EUR"], ["ethdenver27", "s1", 12],
  ["token27", "t1", 45], ["token27", "t1", 40, "AED"], ["token27", "t3", 22], ["token27", "t3", 28], ["ethdenver27", "s2", 15]];
const COLLATERAL = { 0: 100, 6: 20, 9: 50, 16: 40, 21: 30, "q2": 10, "q5": 15 }; // index -> USDC locked by the seller
const rand36 = n => crypto.randomBytes(n).toString("base64url");
const PRETIX = "abcdefghjkmnpqrstuvwxyz023456789";
function ticketText(ev) {
  switch (ev) {
    case "devcon9": return Array.from(crypto.randomBytes(32), b => PRETIX[b % PRETIX.length]).join("");
    case "token27": case "token2049sg27": return "T2049-" + (ev === "token27" ? "DXB" : "SG") + "-" + crypto.randomBytes(5).toString("hex").toUpperCase();
    case "ethcc27": return "BLY" + crypto.randomBytes(12).toString("hex");
    case "btcprague27": return "BTCP27-" + crypto.randomBytes(8).toString("hex").toUpperCase();
    case "bitcoin27": return "BTC27-" + crypto.randomBytes(9).toString("hex").toUpperCase();
    default: { const m = C.LUMA_MAIN[ev]; return m ? "https://luma.com/check-in/" + m.evt + "?pk=dentro-sample-" + rand36(9) : "TICKET-" + rand36(10); }
  }
}
const pngUrl = text => "data:image/png;base64," + Q.regenPng(text, 8).toString("base64");
// create one listing as a simulated person through the real API; returns the listing row or null
async function publish(who, spec, cid) {
  const base = { client_id: cid, event_id: spec.ev, price: spec.price, currency: spec.cur || undefined, note: spec.note || undefined };
  let r;
  if (spec.side) {
    const s = await api("listings", "POST", { sample_qr: "1" }, { event_id: spec.ev, side_id: spec.side }, who);
    if (s.status !== 200) { log("sample_qr", spec.ev, spec.side, s.status, s.body && s.body.error); return null; }
    r = await api("listings", "POST", {}, Object.assign(base, { kind: "qr", side_id: spec.side, qr: s.body.qr, qr_text: s.body.text }), who);
  } else {
    const lm = C.LUMA_MAIN[spec.ev];
    if (lm && lm.transfer) r = await api("listings", "POST", {}, Object.assign(base, { kind: "transfer", tier: spec.tier, flow: "platform", platform: "luma", return_email: who.email }), who);
    else r = await api("listings", "POST", {}, Object.assign(base, { kind: "transfer", tier: spec.tier, flow: "upload", ticket_file: pngUrl(ticketText(spec.ev)), ticket_name: "ticket.png" }), who);
  }
  if (!r.body || !r.body.ok) { log("publish failed", spec.ev, spec.tier || spec.side, r.status, r.body && r.body.error); return null; }
  const l = r.body.listing;
  await makeLive(who, l);
  return l;
}
// a listing that waits for Dentro (custody claim/review, QR review) -> do what Dentro's admin does in the test app
const ADMIN = { privy_did: "sim:dentro:admin", id: null, display_name: "Dentro (simulator)" };
async function makeLive(who, l) {
  const row = ((await sb("listings?id=eq." + l.id + "&select=id,status,kind,custody,custody_flow")) || [])[0]; if (!row) return;
  if (row.status === "review") { const a = await api("admin", "POST", {}, { action: "approve_listing", listing_id: l.id }, Object.assign({}, ADMIN, { id: who.id }), true); if (a.status >= 300) log("approve", a.status, a.body && a.body.error); }
  if (row.kind === "transfer" && row.custody !== "held") {
    if (row.custody_flow === "platform") {
      await api("listings", "POST", { custody_sim: "1" }, { id: l.id, scenario: "valid" }, who);
      const t = ((await sb("custody_tasks?listing_id=eq." + l.id + "&action=eq.claim&select=id,state&order=id.desc&limit=1").catch(() => [])) || [])[0];
      if (t) { const a = await api("admin", "POST", {}, { action: "transfer_done", task_id: t.id }, Object.assign({}, ADMIN, { id: who.id }), true); if (a.status >= 300) log("transfer_done", a.status, a.body && a.body.error); }
    }
    const r2 = ((await sb("listings?id=eq." + l.id + "&select=custody")) || [])[0];
    if (r2 && r2.custody !== "held") { const a = await api("admin", "POST", {}, { action: "custody_held", listing_id: l.id }, Object.assign({}, ADMIN, { id: who.id }), true); if (a.status >= 300) log("custody_held", a.status, a.body && a.body.error); }
  }
}
async function fund(who, need) {
  const b = await X.balances(who.solana_address).catch(() => ({ usdc: 0 }));
  if (b.usdc >= need) return true;
  const sig = await X.faucet(who.solana_address, 100); await X.waitSig(sig, 20000);
  return true;
}
async function addCollateral(who, l, usdc) {
  await fund(who, usdc);
  const p = await api("listings", "POST", { collateral: "prepare" }, { id: l.id, amount: usdc }, who);
  if (!p.body || !p.body.ok) { log("collateral prepare", p.status, p.body && p.body.error); return false; }
  const tx = W3.Transaction.from(Buffer.from(p.body.tx, "base64")); tx.partialSign(who.kp);
  const s = await api("listings", "POST", { collateral: "submit" }, { id: l.id, tx: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64") }, who);
  if (!s.body || !s.body.ok) { log("collateral submit", s.status, s.body && s.body.error); return false; }
  return true;
}
// ---------------------------------------------------------------- seed
const REVIEWS_UP = ["Smooth, QR worked at the door", "Fast and friendly, thanks!", "All good, would buy again", "Easy handover, legit seller", "Ticket worked perfectly", "Great communication"];
const REVIEWS_DOWN = ["Took a while to answer, but it worked in the end"];
const HISTORY = [ // sold before today: [seller, buyer, event, kind, side|tier, price, daysAgo, thumbs]
  ["maya", "lucas", "token27", "qr", "t1", 38, 9, "up"], ["maya", "tom", "devcon9", "transfer", "General Admission", 110, 7, "up"], ["lucas", "sofia", "ethdenver27", "qr", "s1", 20, 8, "up"],
  ["sofia", "kenji", "ethcc27", "transfer", "Full Pass", 230, 6, "up"], ["tom", "priya", "ethdenver27", "qr", "s2", 32, 5, "up"], ["aisha", "marco", "token27", "transfer", "General Admission", 600, 6, "up"],
  ["kenji", "hannah", "token27", "qr", "t3", 24, 4, "down"], ["priya", "emma", "bitcoin27", "transfer", "Conference pass", 280, 3, "up"], ["marco", "diego", "btcprague27", "transfer", "3-day All Access", 220, 3, "up"],
  ["hannah", "maya", "ethprague27", "transfer", "Standard", 68, 2, "up"], ["diego", "aisha", "ethdenver27", "qr", "s1", 16, 2, "up"], ["emma", "tom", "breakpoint27", "transfer", "General Admission", 170, 1, "up"],
  ["maya", "priya", "ethdenver27", "qr", "s2", 30, 1, "up"], ["aisha", "kenji", "token2049sg27", "transfer", "General Admission", 510, 1, "up"]];
const ROOM_LINES = [
  ["ev:token27", "maya", "Anyone going to the RWA breakfast on the 19th? Looking for a buddy"], ["ev:token27", "aisha", "Dubai in April 🔥 who's in"], ["ev:token27", "kenji", "Is there a good side event for agents builders? Found Agents Hack Night only"],
  ["ev:ethdenver27", "diego", "Denver locals here, happy to share tips for the week 🏔️"], ["ev:ethdenver27", "lucas", "Is the Solana breakfast worth it? First ETHDenver for me"], ["ev:ethdenver27", "tom", "@lucas yes, great people, go early"],
  ["side:ethdenver27:s2", "priya", "AI Agents Night was packed last year, get your QR early"], ["side:token27:t3", "kenji", "Bringing a demo to Agents Hack Night, who else?"],
  ["ev:devcon9", "hannah", "Lisbon in October 🙌 any devconnect plans after?"], ["ev:devcon9", "emma", "Looking for a GA, will pay fair"], ["ev:ethcc27", "sofia", "Cannes again! Day passes go fast this year"],
  ["ev:breakpoint27", "marco", "Breakpoint SF, anyone booked a hotel near Pier 48?"]];
async function seed() {
  const P = await ensurePeople(); log("people", Object.keys(P).length);
  const slugs = Object.keys(P);
  // live listings (client_id sim-m<i> / sim-q<i>: idempotent per seller)
  let made = 0, i = 0;
  for (const [ev, tier, price, cur] of MAIN_PLAN) {
    const who = P[slugs[(i * 3 + 1) % slugs.length]], cid = "sim-m" + i, key = i;
    const ex = ((await sb("listings?seller_id=eq." + who.id + "&client_id=eq." + cid + "&select=id,status,collateral_usdc")) || [])[0];
    let l = ex;
    if (!ex) { l = await publish(who, { ev, tier, price, cur, note: pick(NOTES.main, cid) }, cid); if (l) made++; }
    if (l && COLLATERAL[key] && !(ex && ex.collateral_usdc)) await addCollateral(who, l, Math.min(COLLATERAL[key], price));
    i++;
  }
  i = 0;
  for (const [ev, side, price, cur] of QR_PLAN) {
    const who = P[slugs[(i * 5 + 2) % slugs.length]], cid = "sim-q" + i;
    const ex = ((await sb("listings?seller_id=eq." + who.id + "&client_id=eq." + cid + "&select=id,status,collateral_usdc")) || [])[0];
    let l = ex;
    if (!ex) { l = await publish(who, { ev, side, price, cur, note: pick(NOTES.qr, cid) }, cid); if (l) made++; }
    if (l && COLLATERAL["q" + i] && !(ex && ex.collateral_usdc)) await addCollateral(who, l, Math.min(COLLATERAL["q" + i], price));
    i++;
  }
  log("live listings created", made);
  // sold history: listing (sold) + released order + rating. Database only: nothing on-chain, nothing to settle.
  let h = 0;
  for (const [s, b, ev, kind, x, price, days, thumbs] of HISTORY) {
    const cid = "sim-h" + h++, seller = P[s], buyer = P[b];
    if (((await sb("listings?seller_id=eq." + seller.id + "&client_id=eq." + cid + "&select=id")) || []).length) continue;
    const at = new Date(Date.now() - days * 864e5 - rnd(0, 6) * 36e5).toISOString();
    const lrow = { seller_id: seller.id, client_id: cid, event_id: ev, kind, price_usdc: price, payout_wallet: seller.solana_address, status: "sold", created_at: at, updated_at: at };
    if (kind === "qr") lrow.side_id = x; else { lrow.tier = x; lrow.custody = "held"; }
    const l = (await sb("listings?select=id", { method: "POST", body: lrow, headers: { prefer: "return=representation" } }))[0];
    const fee = Math.round(price * 0.025 * 100) / 100, closed = new Date(Date.parse(at) + rnd(2, 20) * 36e5).toISOString();
    const o = (await sb("orders?select=id", { method: "POST", body: { listing_id: l.id, buyer_id: buyer.id, seller_id: seller.id, price_usdc: price, fee_buyer_usdc: fee, fee_seller_usdc: fee, state: "released",
      event_id: ev, network: "devnet", buyer_wallet: buyer.solana_address, seller_wallet: seller.solana_address, paid_at: at, closed_at: closed, created_at: at, updated_at: closed,
      resolution: { to: "seller", pct: 100, by: "buyer", at: closed, simulated: true } }, headers: { prefer: "return=representation" } }))[0];
    await sb("reviews", { method: "POST", body: { order_id: o.id, reviewer_id: buyer.id, reviewee_id: seller.id, thumbs, comment: thumbs === "up" ? pick(REVIEWS_UP, cid) : pick(REVIEWS_DOWN, cid), created_at: closed } });
  }
  log("history", h);
  // event chats (once per line)
  let n = 0, t0 = Date.now() - 3 * 864e5;
  for (const [room, s, body] of ROOM_LINES) {
    const who = P[s];
    if (((await sb("chat_messages?room=eq." + encodeURIComponent(room) + "&author_id=eq." + who.id + "&body=eq." + encodeURIComponent(body) + "&select=id")) || []).length) continue;
    t0 += rnd(2, 9) * 36e5;
    await sb("chat_messages", { method: "POST", body: { room, author_id: who.id, kind: "user", body, created_at: new Date(Math.min(t0, Date.now() - 6e5)).toISOString() } }); n++;
  }
  log("chat lines", n);
  // a first offer to each real person with a live listing, so the bell has something to show
  await offerToReal(P, { all: true });
  await status();
}
// ---------------------------------------------------------------- clean
async function clean(withPeople) {
  const P = await people(), ids = Object.values(P).map(p => p.id); if (!ids.length) { log("nothing simulated"); return; }
  const inIds = "(" + ids.join(",") + ")";
  // live listings: through the API (collateral goes back to the simulated seller on-chain, custody files are deleted)
  const live = (await sb("listings?seller_id=in." + inIds + "&status=in.(active,review,reserved)&select=id,seller_id")) || [];
  for (const l of live) { const who = Object.values(P).find(p => p.id === l.seller_id); const r = await api("listings", "DELETE", { id: l.id }, undefined, who); if (r.status >= 300) log("delete", l.id, r.status, r.body && r.body.error); }
  await sb("offers?or=(buyer_id.in." + inIds + ",seller_id.in." + inIds + ")", { method: "DELETE" });
  await sb("notifications?ref=like.sim:*", { method: "DELETE" });
  await sb("chat_messages?author_id=in." + inIds + "&room=like.ev:*", { method: "DELETE" });
  await sb("chat_messages?author_id=in." + inIds + "&room=like.side:*", { method: "DELETE" });
  // history between simulated people only (a real person's order with a simulated seller is real escrow: kept)
  const hist = (await sb("orders?buyer_id=in." + inIds + "&seller_id=in." + inIds + "&select=id,listing_id")) || [];
  for (const o of hist) { await sb("reviews?order_id=eq." + o.id, { method: "DELETE" }); await sb("chat_messages?room=eq.order:" + o.id, { method: "DELETE" }); await sb("orders?id=eq." + o.id, { method: "DELETE" }); await sb("listings?id=eq." + o.listing_id, { method: "DELETE" }).catch(() => null); }
  log("removed live", live.length, "history", hist.length);
  if (withPeople) {
    const keep = (await sb("orders?or=(buyer_id.in." + inIds + ",seller_id.in." + inIds + ")&select=id")) || [];
    if (keep.length) log("people kept: " + keep.length + " orders with real people still point at them");
    else { await sb("listings?seller_id=in." + inIds, { method: "DELETE" }); await sb("profiles?id=in." + inIds + "&privy_did=like.sim:*", { method: "DELETE" }); log("people deleted"); }
  }
  await status();
}
// ---------------------------------------------------------------- live activity
function loadState() { try { return JSON.parse(fs.readFileSync(STATE, "utf8")); } catch (_) { return { next_at: 0, offers: {}, replied: {}, n: 0 }; } }
function saveState(s) { fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(s, null, 1), { mode: 0o600 }); }
async function realPeople() { return (await sb("profiles?simulated=eq.false&blocked_at=is.null&select=id,display_name")) || []; }
const OFFER_GAP_H = 6; // at most one simulated offer per real seller every 6 h
async function offerToReal(P, opt) {
  const st = opt.state || loadState(), real = await realPeople(), sims = Object.values(P);
  let sent = 0;
  for (const r of real) {
    if (!opt.all && sent) break;
    if (st.offers[r.id] && Date.now() - st.offers[r.id] < OFFER_GAP_H * 36e5) continue;
    const ls = (await sb("listings?seller_id=eq." + r.id + "&status=eq.active&select=id,price_usdc,collateral_usdc,event_id,kind,side_id,tier&order=created_at.desc&limit=10")) || [];
    if (!ls.length) continue;
    const l = pick(ls, r.id + ":" + Math.floor(Date.now() / 36e5)), who = pick(sims, l.id + ":" + Math.floor(Date.now() / 36e5));
    const amount = Math.max(Math.ceil(+l.price_usdc / 2), Math.max(+l.collateral_usdc || 0, Math.round(+l.price_usdc * rnd(0.8, 0.93))));
    if (amount >= +l.price_usdc) continue;
    // 8-dic: an offer locks the money in the escrow (api/_offers.js): the simulated person signs it like a purchase
    await fund(who, amount * 1.03 + 1);
    const o = await api("listings", "POST", { offer: "1" }, { id: l.id, amount, ticket_email: who.email }, who);
    if (!o.body || !o.body.ok) { log("offer failed", o.status, o.body && o.body.error); continue; }
    const tx = W3.Transaction.from(Buffer.from(o.body.tx, "base64")); tx.partialSign(who.kp);
    const s = await api("orders", "POST", { action: "submit" }, { id: o.body.order.id, tx: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64") }, who);
    if (s.body && s.body.ok) { st.offers[r.id] = Date.now(); sent++; log("offer", who.display_name, "->", r.display_name, amount, "locked", s.body.state); }
    else log("offer submit failed", s.status, s.body && s.body.error);
  }
  if (!opt.state) saveState(st);
  return sent;
}
const SELLER_REPLIES = {
  hello: ["Hi! Thanks for buying 🙌 The ticket is in your My tickets. Ping me here if anything looks off.", "Hey! Enjoy the event, it should scan fine at the door.", "Thanks! Let me know if you need anything before the event."],
  problem: ["Oh no, sorry about that. Can you send a photo of what the scanner says? If it really doesn't work, ask Dentro to step in and they'll sort it.", "That's weird, it worked when I checked. If the door refuses it, use Report a problem so Dentro can refund you."],
  thanks: ["You're welcome, have fun! 🎉", "Anytime 🙂 see you there maybe!", "Glad it worked, enjoy!"],
};
const BUYER_REPLIES = { hello: ["Hi! Paid, thanks. Is the QR the one I'll use at the door?", "Thanks, got it 👍"], thanks: ["Thanks a lot!", "Perfect, thank you"] };
function replyFor(text, sellerSide, seed) {
  const t = String(text || "").toLowerCase(), R = sellerSide ? SELLER_REPLIES : BUYER_REPLIES;
  if (sellerSide && /(not|n't|problem|issue|error|fail|refus|scan|broken|wrong)/.test(t)) return pick(R.problem, seed);
  if (/(thank|gracias|cheers|great|perfect|works|worked|ok\b)/.test(t)) return pick(R.thanks, seed);
  return pick(R.hello, seed);
}
async function replyChats(P, st) {
  const sims = Object.values(P), ids = sims.map(p => p.id), inIds = "(" + ids.join(",") + ")";
  const os = (await sb("orders?or=(buyer_id.in." + inIds + ",seller_id.in." + inIds + ")&state=in.(paid,issue,dispute,released)&updated_at=gt." + new Date(Date.now() - 14 * 864e5).toISOString() + "&select=id,buyer_id,seller_id,state")) || [];
  let n = 0;
  for (const o of os) {
    const simB = ids.includes(o.buyer_id), simS = ids.includes(o.seller_id); if (simB && simS) continue; // history between simulated people
    const sim = sims.find(p => p.id === (simS ? o.seller_id : o.buyer_id));
    const last = ((await sb("chat_messages?room=eq.order:" + o.id + "&kind=eq.user&deleted_at=is.null&select=id,author_id,body,created_at&order=id.desc&limit=1")) || [])[0];
    if (!last || last.author_id === sim.id || st.replied[last.id]) continue;
    const due = Date.parse(last.created_at) + (3 + hnum(last.id) % 10) * 6e4; // answers 3-12 min after the real message
    if (Date.now() < due) continue;
    const body = replyFor(last.body, simS, last.id);
    const r = await api("chat", "POST", {}, { room: "order:" + o.id, body }, sim);
    st.replied[last.id] = Date.now(); if (r.body && r.body.ok) { n++; log("reply", sim.display_name, "order", o.id.slice(0, 8)); }
    if (n >= 3) break;
  }
  for (const k of Object.keys(st.replied)) if (Date.now() - st.replied[k] > 30 * 864e5) delete st.replied[k];
  return n;
}
async function answerOffers(P) {
  const sims = Object.values(P), inIds = "(" + sims.map(p => p.id).join(",") + ")";
  const os = (await sb("offers?seller_id=in." + inIds + "&status=eq.pending&select=id,seller_id,buyer_id,amount_usdc,created_at,listing:listings(price_usdc)")) || [];
  let n = 0;
  for (const o of os) {
    if (sims.some(p => p.id === o.buyer_id)) continue;
    if (Date.now() < Date.parse(o.created_at) + (5 + hnum(o.id) % 26) * 6e4) continue; // 5-30 min to think
    const who = sims.find(p => p.id === o.seller_id), price = o.listing ? +o.listing.price_usdc : 0;
    const accept = price > 0 && +o.amount_usdc >= price * 0.85;
    const r = await api("listings", "POST", { offer: "decide" }, { offer_id: o.id, accept }, who);
    if (r.body && r.body.ok) { n++; log("offer answer", who.display_name, accept ? "accept" : "decline", o.amount_usdc); }
  }
  return n;
}
async function simSale(P) {
  const sims = Object.values(P), inIds = "(" + sims.map(p => p.id).join(",") + ")";
  const ls = (await sb("listings?seller_id=in." + inIds + "&status=eq.active&collateral_usdc=is.null&select=id,seller_id,event_id,kind,side_id,tier,price_usdc,payout_wallet&limit=200")) || [];
  if (ls.length < 20) return false; // keep the market full
  const l = pick(ls, Date.now()), seller = sims.find(p => p.id === l.seller_id), buyer = pick(sims.filter(p => p.id !== l.seller_id), l.id);
  const up = await sb("listings?id=eq." + l.id + "&status=eq.active&select=id", { method: "PATCH", body: { status: "sold", updated_at: nowIso() }, headers: { prefer: "return=representation" } });
  if (!up || !up.length) return false;
  const fee = Math.round(+l.price_usdc * 0.025 * 100) / 100, at = nowIso();
  const o = (await sb("orders?select=id", { method: "POST", body: { listing_id: l.id, buyer_id: buyer.id, seller_id: seller.id, price_usdc: l.price_usdc, fee_buyer_usdc: fee, fee_seller_usdc: fee, state: "released",
    event_id: l.event_id, network: "devnet", buyer_wallet: buyer.solana_address, seller_wallet: seller.solana_address, paid_at: at, closed_at: at, resolution: { to: "seller", pct: 100, by: "buyer", at, simulated: true } }, headers: { prefer: "return=representation" } }))[0];
  if (hnum(o.id) % 3) await sb("reviews", { method: "POST", body: { order_id: o.id, reviewer_id: buyer.id, reviewee_id: seller.id, thumbs: "up", comment: pick(REVIEWS_UP, o.id) } });
  log("sim sale", seller.display_name, "->", buyer.display_name, C.itemName(l), l.price_usdc);
  return true;
}
async function simListing(P) {
  const sims = Object.values(P), inIds = "(" + sims.map(p => p.id).join(",") + ")";
  const live = (await sb("listings?seller_id=in." + inIds + "&status=in.(active,review)&select=id&limit=200")) || [];
  if (live.length >= 45) return false;
  const who = pick(sims, Date.now()), k = hnum(Date.now() + who.id) % 10;
  let spec;
  if (k < 6) { const [ev, side] = pick(SIDE_QR, Date.now()); spec = { ev, side, price: 10 + (hnum(who.id + Date.now()) % 40), note: pick(NOTES.qr, Date.now()) }; }
  else { const [ev, tier, price, cur] = pick(MAIN_PLAN, Date.now()); spec = { ev, tier, price: Math.round(price * rnd(0.9, 1.08)), cur, note: pick(NOTES.main, Date.now()) }; }
  const l = await publish(who, spec, "sim-n" + Date.now().toString(36));
  if (l) { log("new listing", who.display_name, spec.ev, spec.side || spec.tier, spec.price); if (k === 9 && spec.price >= 20) await addCollateral(who, l, Math.min(25, spec.price)); }
  return !!l;
}
const CHAT_POOL = ["Anyone else flying in the day before?", "Which side events are you all going to?", "Pro tip: screenshots of the QR work offline", "Looking for a +1 for the afterparty 🙂", "Is the venue easy to reach by metro?", "First time at this one, any tips?"];
async function simChat(P) {
  const evs = ["token27", "ethdenver27", "devcon9", "ethcc27", "breakpoint27", "bitcoin27"], ev = pick(evs, Date.now()), who = pick(Object.values(P), Date.now() + ev);
  const r = await api("chat", "POST", {}, { room: "ev:" + ev, body: pick(CHAT_POOL, Date.now() + who.id) }, who);
  if (r.body && r.body.ok) log("event chat", who.display_name, ev);
  return !!(r.body && r.body.ok);
}
async function tick() {
  if (process.env.DENTRO_SIM_ON !== "1") { log("simulator off (DENTRO_SIM_ON != 1)"); return; }
  const P = await people(); if (!Object.keys(P).length) { log("no simulated people: run seed first"); return; }
  const st = loadState();
  const rep = await replyChats(P, st), ans = await answerOffers(P);
  if (Date.now() >= (st.next_at || 0)) {
    const roll = Math.random(); let did = false;
    if (roll < 0.35) did = await simListing(P);
    else if (roll < 0.55) did = (await offerToReal(P, { state: st })) > 0;
    else if (roll < 0.8) did = await simSale(P);
    if (!did) did = await simChat(P);
    st.next_at = Date.now() + rnd(20, 40) * 6e4; st.n = (st.n || 0) + 1;
  }
  saveState(st);
  log("tick ok · replies", rep, "· offers answered", ans, "· next action", new Date(st.next_at).toISOString().slice(11, 16) + "Z");
}
async function status() {
  const P = await people(), ids = Object.values(P).map(p => p.id);
  if (!ids.length) { log("status: no simulated people"); return; }
  const inIds = "(" + ids.join(",") + ")";
  const cnt = async q => ((await sb(q)) || []).length;
  log("status · people", ids.length, "· live listings", await cnt("listings?seller_id=in." + inIds + "&status=eq.active&select=id"), "· with collateral", await cnt("listings?seller_id=in." + inIds + "&status=eq.active&collateral_usdc=not.is.null&select=id"),
    "· sold", await cnt("listings?seller_id=in." + inIds + "&status=eq.sold&select=id"), "· ratings", await cnt("reviews?reviewee_id=in." + inIds + "&select=id"), "· offers", await cnt("offers?buyer_id=in." + inIds + "&select=id"));
}
const cmd = process.argv[2];
(async () => {
  if (cmd === "seed") await seed();
  else if (cmd === "clean") await clean(process.argv.includes("--people"));
  else if (cmd === "tick") await tick();
  else if (cmd === "status") await status();
  else { console.log("usage: node tools/simular_mercado.js seed|clean [--people]|tick|status"); process.exit(1); }
})().catch(e => { console.error("error", e && (e.stack || e.message || e)); process.exit(1); });
