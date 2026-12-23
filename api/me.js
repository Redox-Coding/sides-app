// /api/me  (Authorization: Bearer <Privy access token | Dentro wallet session "dw1...">)
// Wallet sign-in (Seeker app, Mobile Wallet Adapter; no Authorization header needed):
//   POST {action:"wallet_challenge", address?, domain?} -> {message, fields, expires_at}  (SIWS text, valid 5 min)
//   POST {action:"wallet_login", message|signedMessage, signature, address|publicKey?} -> {token, expires_at, profile, ...}
// GET|POST -> verify token, sync profile from Privy (email + Solana wallet) into Supabase, return it.
// PATCH {display_name} -> rename (2-32 chars, no < >). Once: the first real name is free, then one change, then 409 name_locked
//   (api/_names.js). GET returns name_changes_left (0|1).
// GET ?points=1[&limit=20&before=<id>] -> your points (no cash value), history in pages (next_cursor, has_more)
// POST {action:"claim_points", message, signature} -> once per UTC day (dentro-seeker#32)
//   POST {action:"claim_challenge"} -> {message, day, nonce, expires_at, claimed_today}: text the wallet signs for claim_points (5 min)
// GET ?inbox=1 -> your notifications (bell) · POST {action:"inbox_read", upto} -> mark them read (api/_inbox.js, SIDES_INBOX=1)
// POST {action:"link", email?, luma_email?} -> sends a 6-digit code to that address ("" or null unlinks at once) · POST {action:"link_confirm",
//   code} -> saves it. Rules and errors: api/_link.js (Seeker app, dentro-seeker#15/#17). GET/POST carry linked: {email, luma_email}.
const { send } = require("./_helius");
const A = require("./_auth");
module.exports = async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (!["GET", "POST", "PATCH"].includes(req.method)) return send(res, 405, { ok: false, error: "method_not_allowed" });
    await A.guard(req, "me", 30, 60);
    const act = req.method === "POST" ? A.body(req).action : null;
    if (act === "wallet_challenge" || act === "wallet_login") {
      const W = require("./_walletauth"), b = A.body(req);
      if (act === "wallet_challenge") return send(res, 200, Object.assign({ ok: true }, W.challenge(b.address, undefined, b.domain)));
      await A.limit("ip:" + A.ip(req) + ":wallet_login", 20, 600);
      const s = W.login(b), claims = W.verifyWalletToken(s.token);
      const profile = await A.walletProfile(claims);
      if (profile && profile.blocked_at) throw A.err("account_blocked", 403);
      return send(res, 200, { ok: true, token: s.token, token_type: "Bearer", expires_at: s.expires_at, address: s.address, profile, wallet_kind: "external", auth: "wallet", admin: A.isAdmin(claims.sub), blocked: false });
    }
    const claims = await A.verifyToken(A.bearer(req));
    if (req.method === "PATCH") {
      const dn = A.text(String(A.body(req).display_name || "").replace(/\s+/g, " "), 2, 32);
      if (dn === null || /[<>"'\x60&]/.test(dn)) return send(res, 400, { ok: false, error: "bad_display_name" });
      const { profile } = await A.requireUser(req);
      await A.limit("u:" + profile.id + ":rename", 10, 3600);
      const N = require("./_names"), done = await N.changed(profile.id), r = N.rule(profile.display_name, dn, done);
      if (!r.ok) return send(res, r.status, { ok: false, error: r.error, name_changes_left: done ? 0 : 1 });
      if (r.same) return send(res, 200, { ok: true, profile, admin: A.isAdmin(claims.sub), name_changes_left: done ? 0 : 1 });
      const out = await A.sb("profiles?privy_did=eq." + encodeURIComponent(claims.sub) + "&select=" + A.PUB_PROFILE, { method: "PATCH", body: { display_name: dn, updated_at: new Date().toISOString() }, headers: { prefer: "return=representation" } });
      if (r.record) await N.record(profile.id, dn);
      return send(res, 200, { ok: true, profile: out && out[0], admin: A.isAdmin(claims.sub), name_changes_left: r.record ? 0 : 1 });
    }
    if (req.method === "GET" && A.q(req, "points") === "1") {
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      return send(res, 200, await require("./_points").summary(profile.id, { limit: A.q(req, "limit"), before: A.q(req, "before") }));
    }
    if (req.method === "POST" && (act === "claim_challenge" || act === "claim_points")) {
      // 15-dic (Redox feedback): the daily claim needs a signature of the wallet (claim_challenge text, 5 min, today UTC).
      const { profile, claims: c } = await A.requireUser(req);
      await A.limit("u:" + profile.id + ":points", 20, 3600);
      const W = require("./_walletauth"), P = require("./_points"), wallet = c.wallet || (profile && profile.solana_address);
      if (act === "claim_challenge") return send(res, 200, Object.assign({ ok: true, claimed_today: await P.claimedToday(profile.id) }, W.claimChallenge(wallet)));
      if (await P.claimedToday(profile.id)) return send(res, 200, await P.claim(profile.id));
      W.verifyClaim(wallet, A.body(req));
      return send(res, 200, await P.claim(profile.id));
    }
    if (req.method === "GET" && A.q(req, "inbox")) { // 6-dic: the bell (test app)
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      return send(res, 200, Object.assign({ ok: true }, await require("./_inbox").list(profile)));
    }
    if (req.method === "POST" && A.body(req).action === "inbox_read") {
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      return send(res, 200, await require("./_inbox").markRead(profile, A.body(req).upto));
    }
    if (act === "link" || act === "link_confirm") {
      const { profile } = await A.requireUser(req), L = require("./_link");
      await A.limit("u:" + profile.id + ":link", 20, 3600);
      return send(res, 200, Object.assign({ ok: true }, act === "link" ? await L.start(profile, claims, A.body(req), A.ip(req)) : await L.confirm(profile, claims, A.body(req))));
    }
    if (claims.wallet) {
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      return send(res, 200, { ok: true, profile, linked: await require("./_link").linked(profile), wallet_kind: "external", auth: "wallet", admin: A.isAdmin(claims.sub), blocked: !!(profile && profile.blocked_at), name_changes_left: await require("./_names").left(profile) });
    }
    const info = A.summarize(await A.privyUser(claims.sub));
    const profile = await A.upsertProfile(claims.sub, info);
    send(res, 200, { ok: true, profile, linked: await require("./_link").linked(profile), wallet_kind: info.wallet_kind, admin: A.isAdmin(claims.sub), blocked: !!(profile && profile.blocked_at), name_changes_left: await require("./_names").left(profile) });
  } catch (e) { A.fail(res, e); }
};
