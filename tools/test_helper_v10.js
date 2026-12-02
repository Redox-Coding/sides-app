// Test-only helper for tools/probar_real_v10.py (never deployed):
//   node tools/test_helper_v10.js seed      -> test profiles + test token key; writes /tmp/sides_v10_ctx.json (600)
//   node tools/test_helper_v10.js sign <who> (stdin: base64 tx)  -> signs with the devnet test key of buyer/seller
//   node tools/test_helper_v10.js cleanup   -> deletes every row/file created by the seeded profiles
const crypto = require("crypto"), fs = require("fs"), path = require("path");
const KD = process.env.SIDES_KEYS_DIR || path.join(process.env.HOME, ".config/chain-detective/sides"), CTX = "/tmp/sides_v10_ctx.json";
const ENV = {}; for (const f of ["supabase.env", "privy.env"]) for (const l of fs.readFileSync(path.join(KD, f), "utf8").split("\n")) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()); if (m) ENV[m[1]] = m[2].replace(/^"|"$/g, ""); }
async function sb(p, init) { init = init || {}; const r = await fetch(ENV.SUPABASE_URL + "/rest/v1/" + p, { method: init.method || "GET", headers: { apikey: ENV.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + ENV.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json", prefer: "return=representation" }, body: init.body ? JSON.stringify(init.body) : undefined }); const t = await r.text(); if (!r.ok) throw new Error(p + " " + r.status + " " + t.slice(0, 200)); return t ? JSON.parse(t) : null; }
const b64u = b => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const kp = f => { const { Keypair } = require("@solana/web3.js"); return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(KD, f), "utf8")))); };
(async () => {
  const cmd = process.argv[2];
  if (cmd === "seed") {
    const tag = "v10ui" + Date.now().toString(36);
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    const pem = "/tmp/sides_v10_pub_" + tag + ".pem"; fs.writeFileSync(pem, publicKey.export({ type: "spki", format: "pem" }), { mode: 0o600 });
    const now = Math.floor(Date.now() / 1000), ctx = { tag, pem, appId: ENV.PRIVY_APP_ID, users: {} };
    const wallets = { buyer: kp("devnet-buyer.json").publicKey.toBase58(), seller: kp("devnet-seller.json").publicKey.toBase58(), admin: null };
    const names = { buyer: "maria_test", seller: "alex_test", admin: "lara (Sides)" };
    for (const who of ["buyer", "seller", "admin"]) {
      const did = "did:privy:" + tag + who;
      const p = (await sb("profiles", { method: "POST", body: { privy_did: did, email: tag + "-" + who + "@test.invalid", solana_address: wallets[who] || kp("devnet-arbiter.json").publicKey.toBase58(), display_name: names[who] } }))[0];
      const h = b64u(JSON.stringify({ alg: "ES256", typ: "JWT" })), pl = b64u(JSON.stringify({ iss: "privy.io", aud: ENV.PRIVY_APP_ID, sub: did, iat: now, exp: now + 7200 }));
      const token = h + "." + pl + "." + b64u(crypto.sign("sha256", Buffer.from(h + "." + pl), { key: privateKey, dsaEncoding: "ieee-p1363" }));
      ctx.users[who] = { did, token, profile: p };
    }
    fs.writeFileSync(CTX, JSON.stringify(ctx), { mode: 0o600 });
    console.log(JSON.stringify({ ok: true, tag, ids: Object.fromEntries(Object.entries(ctx.users).map(([k, v]) => [k, v.profile.id])) }));
  } else if (cmd === "sign") {
    const { Transaction } = require("@solana/web3.js");
    const who = process.argv[3]; if (!["buyer", "seller"].includes(who)) throw new Error("who");
    const b64 = fs.readFileSync(0, "utf8").trim();
    const tx = Transaction.from(Buffer.from(b64, "base64")); tx.partialSign(kp("devnet-" + who + ".json"));
    process.stdout.write(tx.serialize({ requireAllSignatures: false }).toString("base64"));
  } else if (cmd === "cleanup") {
    const ctx = JSON.parse(fs.readFileSync(CTX, "utf8")); const ids = Object.values(ctx.users).map(u => u.profile.id);
    const os = await sb("orders?or=(buyer_id.in.(" + ids.join(",") + "),seller_id.in.(" + ids.join(",") + "))&select=id");
    for (const o of os || []) await sb("chat_messages?room=eq.order:" + o.id, { method: "DELETE" });
    await sb("chat_messages?author_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
    await sb("reports?reporter_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
    await sb("reviews?reviewer_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
    await sb("qr_waitlist?profile_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
    if ((os || []).length) await sb("orders?id=in.(" + os.map(o => o.id).join(",") + ")", { method: "DELETE" });
    const ls = await sb("listings?seller_id=in.(" + ids.join(",") + ")&select=id,qr_path");
    const paths = (ls || []).map(l => l.qr_path).filter(Boolean);
    if (paths.length) await fetch(ENV.SUPABASE_URL + "/storage/v1/object/qr", { method: "DELETE", headers: { apikey: ENV.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + ENV.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" }, body: JSON.stringify({ prefixes: paths }) });
    await sb("listings?seller_id=in.(" + ids.join(",") + ")", { method: "DELETE" });
    await sb("profiles?id=in.(" + ids.join(",") + ")", { method: "DELETE" });
    for (const id of ids) await sb("rate_limits?k=like.u:" + id + "*", { method: "DELETE" }).catch(() => {});
    await sb("rate_limits?k=like.ip:127.0.0.1*", { method: "DELETE" }).catch(() => {});
    const left = await sb("profiles?privy_did=like.*" + ctx.tag + "*&select=id");
    try { fs.unlinkSync(ctx.pem); } catch (_) {} fs.unlinkSync(CTX);
    console.log(JSON.stringify({ ok: true, orders: (os || []).length, listings: (ls || []).length, qr_files: paths.length, profiles_left: (left || []).length }));
  } else throw new Error("usage");
})().catch(e => { console.error(e.message); process.exit(1); });
