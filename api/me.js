// /api/me  (Authorization: Bearer <Privy access token>)
// GET|POST -> verify token, sync profile from Privy (email + Solana wallet) into Supabase, return it.
// PATCH {display_name} -> rename (2-32 chars, no < >).
// GET ?inbox=1 -> your notifications (bell) · POST {action:"inbox_read", upto} -> mark them read (api/_inbox.js, SIDES_INBOX=1)
const { send } = require("./_helius");
const A = require("./_auth");
module.exports = async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (!["GET", "POST", "PATCH"].includes(req.method)) return send(res, 405, { ok: false, error: "method_not_allowed" });
    await A.guard(req, "me", 30, 60);
    const claims = await A.verifyPrivyToken(A.bearer(req));
    if (req.method === "PATCH") {
      const dn = A.text(String(A.body(req).display_name || "").replace(/\s+/g, " "), 2, 32);
      if (dn === null || /[<>"'\x60&]/.test(dn)) return send(res, 400, { ok: false, error: "bad_display_name" });
      const { profile } = await A.requireUser(req);
      await A.limit("u:" + profile.id + ":rename", 10, 3600);
      const out = await A.sb("profiles?privy_did=eq." + encodeURIComponent(claims.sub) + "&select=" + A.PUB_PROFILE, { method: "PATCH", body: { display_name: dn, updated_at: new Date().toISOString() }, headers: { prefer: "return=representation" } });
      return send(res, 200, { ok: true, profile: out && out[0], admin: A.isAdmin(claims.sub) });
    }
    if (req.method === "GET" && A.q(req, "inbox")) { // 6-dic: the bell (test app)
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      return send(res, 200, Object.assign({ ok: true }, await require("./_inbox").list(profile)));
    }
    if (req.method === "POST" && A.body(req).action === "inbox_read") {
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      return send(res, 200, await require("./_inbox").markRead(profile, A.body(req).upto));
    }
    const info = A.summarize(await A.privyUser(claims.sub));
    const profile = await A.upsertProfile(claims.sub, info);
    send(res, 200, { ok: true, profile, wallet_kind: info.wallet_kind, admin: A.isAdmin(claims.sub), blocked: !!(profile && profile.blocked_at) });
  } catch (e) { A.fail(res, e); }
};
