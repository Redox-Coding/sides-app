// Two TEST buyers pay the same listing at the same time, on the deployed TEST app (sides-preview, Solana devnet only).
// Issue #665: "no custody, no listing" + "the first who pays takes it". Uses three throwaway devnet wallets made on the spot
// (seller + two buyers, profiles named "TEST race …"); nothing is read from disk, no secrets. Refuses anything but devnet.
//   node tools/probar_dos_compradores_devnet.mjs            (E2E_API_BASE=https://sides-preview.vercel.app/api by default)
// With schema_v30 on the test database: both open the payment, exactly one is paid, the other is told listing_sold and its
// USDC is untouched. Without it (today): the first who opens the payment holds the listing, the other gets 409, and the
// normal purchase still works.
import crypto from "node:crypto";
import web3 from "@solana/web3.js";
const { Keypair, Transaction } = web3;
const API = (process.env.E2E_API_BASE || "https://sides-preview.vercel.app/api").replace(/\/$/, "");
const DOMAIN = new URL(API).host;
const out = { api: API, at: new Date().toISOString(), steps: [] };
let fails = 0;
const ok = (name, cond, x) => { if (!cond) fails++; out.steps.push({ name, ok: !!cond, x }); console.log((cond ? "PASS " : "FAIL ") + name + (x === undefined ? "" : " · " + JSON.stringify(x).slice(0, 240))); return cond; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(p, { method = "GET", body, token } = {}) {
  const h = { accept: "application/json" }; if (body !== undefined) h["content-type"] = "application/json"; if (token) h.authorization = "Bearer " + token;
  const r = await fetch(API + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { s: r.status, j: j || {} };
}
const siws = (f, a) => `${f.domain} wants you to sign in with your Solana account:\n${a}\n\n${f.statement}\n\nVersion: ${f.version}\nChain ID: ${f.chainId}\nNonce: ${f.nonce}\nIssued At: ${f.issuedAt}\nExpiration Time: ${f.expirationTime}`;
function edKey(kp) { return crypto.createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(kp.secretKey.subarray(0, 32))]), format: "der", type: "pkcs8" }); }
async function person(label) {
  const kp = Keypair.generate(), addr = kp.publicKey.toBase58();
  const ch = await call("/me", { method: "POST", body: { action: "wallet_challenge", domain: DOMAIN } });
  if (!ch.j.fields) throw new Error("challenge " + JSON.stringify(ch.j));
  const chainId = ch.j.fields.chainId.includes(":") ? ch.j.fields.chainId : "solana:" + ch.j.fields.chainId;
  const msg = Buffer.from(siws(Object.assign({}, ch.j.fields, { chainId }), addr));
  const sig = crypto.sign(null, msg, edKey(kp));
  const s = await call("/me", { method: "POST", body: { action: "wallet_login", signedMessage: msg.toString("base64"), signature: sig.toString("base64"), publicKey: addr } });
  if (!s.j.token) throw new Error("login " + JSON.stringify(s.j));
  await call("/me", { method: "PATCH", token: s.j.token, body: { display_name: "TEST race " + label } });
  return { kp, addr, token: s.j.token, label };
}
const sign = (b64, kp) => { const tx = Transaction.from(Buffer.from(b64, "base64")); tx.partialSign(kp); return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"); };
const usdc = async p => (await call("/wallet", { token: p.token })).j.usdc;

(async () => {
  try {
    const h = await call("/health");
    if (!ok("devnet test app only", h.j.network === "devnet", h.j.network)) return;
    const [seller, ana, bob] = [await person("seller"), await person("buyer A"), await person("buyer B")];
    for (const b of [ana, bob]) { const f = await call("/wallet", { method: "POST", token: b.token, body: { action: "faucet" } }); ok("faucet " + b.label, f.s === 200, f.j.error || f.j.usdc); }
    for (let i = 0; i < 10 && ((await usdc(ana)) < 5 || (await usdc(bob)) < 5); i++) await sleep(3000);
    // the seller lists a side-event QR (sample QR of the test app): checked at publish, so it is "in custody" (rule A)
    const ls = (await call("/listings")).j.listings || [];
    const ev = ls.find(l => l.kind === "qr" && l.side_id) || { event_id: "token27", side_id: "t1" };
    const s = await call("/listings?sample_qr=1", { method: "POST", token: seller.token, body: { event_id: ev.event_id, side_id: ev.side_id } });
    const c = await call("/listings", { method: "POST", token: seller.token, body: { client_id: "race-" + Date.now(), event_id: ev.event_id, kind: "qr", side_id: ev.side_id, price: 1, note: "TEST race: two buyers at once", qr: s.j.qr, qr_text: s.j.text } });
    const L = c.j.listing && c.j.listing.id;
    if (!ok("seller lists a checked QR at 1 USDC", c.s === 201 && L && c.j.listing.status === "active", c.j.error || c.j.listing && c.j.listing.status)) return;
    const pub = (await call("/listings?event=" + ev.event_id + "&nocache=" + Date.now())).j.listings || [];
    ok("rule A: the market only shows tickets in custody or checked QRs", pub.some(x => x.id === L) && pub.every(x => x.kind === "qr" || x.custody === "held"), pub.filter(x => !(x.kind === "qr" || x.custody === "held")).map(x => x.id));
    const mine = ((await call("/listings?mine=1", { token: seller.token })).j.listings || []).find(x => x.id === L) || {};
    out.custody_state = mine.custody_state || "(API without #665)";
    const before = { A: await usdc(ana), B: await usdc(bob) };
    const opened = await Promise.all([ana, bob].map(b => call("/orders", { method: "POST", token: b.token, body: { listing_id: L } })));
    const both = opened.every(x => x.s === 201);
    out.mode = both ? "schema_v30: both may open the payment" : "as before: the first who opens holds it";
    if (!both) {
      ok("as before: one opens the payment, the other gets 409", opened.filter(x => x.s === 201).length === 1 && opened.some(x => x.s === 409), opened.map(x => [x.s, x.j.error]));
      const i = opened.findIndex(x => x.s === 201), b = [ana, bob][i];
      if (i >= 0) { const r = await call("/orders?action=submit", { method: "POST", token: b.token, body: { id: opened[i].j.order.id, tx: sign(opened[i].j.tx, b.kp) } }); ok("normal purchase still works (paid on devnet)", r.s === 200 && r.j.state === "paid", r.j.error || r.j.url); }
    } else {
      const txs = opened.map((o, i) => sign(o.j.tx, [ana, bob][i].kp));
      const sub = i => call("/orders?action=submit", { method: "POST", token: [ana, bob][i].token, body: { id: opened[i].j.order.id, tx: txs[i] } });
      const res = await Promise.all([sub(0), sub(1)]);
      const win = res.findIndex(x => x.s === 200 && x.j.state === "paid"), lose = 1 - win;
      ok("exactly one payment confirmed", win >= 0 && res.filter(x => x.s === 200 && x.j.state === "paid").length === 1, res.map(x => [x.s, x.j.state || x.j.error]));
      for (let k = 0; k < 15 && win >= 0 && res[lose].j.error === "someone_paying"; k++) { await sleep(2000); res[lose] = await sub(lose); }
      if (win >= 0) {
        ok("the second is told sold and was not charged", res[lose].s === 409 && res[lose].j.error === "listing_sold" && res[lose].j.charged === false, res[lose].j);
        const k = lose ? "B" : "A", after = await usdc([ana, bob][lose]);
        ok("second buyer's USDC untouched", Math.abs(after - before[k]) < 1e-6, { before: before[k], after });
        out.paid_url = res[win].j.url;
      }
    }
    // (the public market is cached 5 s at the edge: a fresh URL reads it live)
    const pub2 = (await call("/listings?event=" + ev.event_id + "&nocache=" + Date.now())).j.listings || [];
    ok("sold listing leaves the market", !pub2.some(x => x.id === L));
  } catch (e) { ok("run", false, String(e && e.message || e)); }
  finally { out.failed = fails; console.log(JSON.stringify(out)); process.exit(fails ? 1 : 0); }
})();
