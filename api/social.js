// /api/social · ratings, QR waitlist and reports.
// GET ?waitlist=<event>               -> {side_id: count} (public) + your entries if signed in
// POST {action:"review", order_id, thumbs:"up"|"down", comment?}   -> buyer rates the seller of a completed order (once)
// POST {action:"want", event_id, side_id, email?:bool, telegram?}  -> join the QR waitlist of a side event
// POST {action:"unwant", event_id, side_id}
// POST {action:"report", target_type:"listing"|"user"|"message"|"order", target_id, reason}
// GET ?profile=<uuid>                 -> public profile: name, since, ups/downs/sales, active listings count, last ratings
// GET ?votes=1                        -> {counts:{event_id:{up,down}}, mine:{event_id:"up"|"down"}} (mine only if signed in)
// POST {action:"vote", event_id, vote:"up"|"down"|null}           -> one like/dislike per profile per event (null clears it)
const { send } = require("./_helius");
const A = require("./_auth");
const C = require("./_catalog");
module.exports = async (req, res) => {
  try {
    // /api/feedback (vercel.json rewrite: a Hobby-plan deployment is capped at 12 functions, so this is not its own file)
    if (A.q(req, "feedback") === "1") return await require("./_feedback").post(req, res);
    if (req.method === "GET") {
      await A.guard(req, "social_get", 90, 60);
      const wl = A.q(req, "waitlist");
      if (wl) {
        if (!C.ev(wl)) return send(res, 400, { ok: false, error: "bad_event" });
        const rows = await A.sb("qr_waitlist?event_id=eq." + wl + "&select=side_id,profile_id&limit=5000");
        const counts = {}; for (const r of rows || []) counts[r.side_id] = (counts[r.side_id] || 0) + 1;
        const u = await A.optionalUser(req).catch(() => null);
        const mine = u ? (rows || []).filter(r => r.profile_id === u.profile.id).map(r => r.side_id) : [];
        return send(res, 200, { ok: true, counts, mine });
      }
      if (A.q(req, "votes") === "1") {
        let rows;
        try { rows = await A.sb("event_votes?select=event_id,profile_id,vote&limit=20000"); }
        catch (e) { if (e.code === 502) return send(res, 200, { ok: true, available: false, counts: {}, mine: {} }); throw e; }
        const counts = {}, mine = {};
        const u = await A.optionalUser(req).catch(() => null);
        for (const r of rows || []) {
          if (!C.ev(r.event_id)) continue;
          const c = counts[r.event_id] || (counts[r.event_id] = { up: 0, down: 0 });
          if (r.vote > 0) c.up++; else c.down++;
          if (u && r.profile_id === u.profile.id) mine[r.event_id] = r.vote > 0 ? "up" : "down";
        }
        return send(res, 200, { ok: true, available: true, counts, mine });
      }
      const pid = A.q(req, "profile");
      if (pid) {
        if (!A.UUID.test(pid)) return send(res, 400, { ok: false, error: "bad_id" });
        const p = (await A.sb("profiles?id=eq." + pid + "&select=id,display_name,created_at,blocked_at"))[0];
        if (!p || p.blocked_at) return send(res, 404, { ok: false, error: "not_found" });
        const st = (await A.statsFor([pid]))[pid] || { u: 0, d: 0, sales: 0 };
        const rv = await A.sb("reviews?reviewee_id=eq." + pid + "&select=thumbs,comment,created_at,order:orders(listing:listings(event_id,kind,side_id,tier))&order=created_at.desc&limit=20");
        return send(res, 200, { ok: true, profile: Object.assign(A.pubUser(p), st), ratings: (rv || []).map(r => ({ thumbs: r.thumbs, comment: r.comment, at: r.created_at, item: r.order && r.order.listing ? C.itemName(r.order.listing) : "" })) });
      }
      return send(res, 400, { ok: false, error: "bad_query" });
    }
    if (req.method !== "POST") return send(res, 405, { ok: false, error: "method_not_allowed" });
    await A.guard(req, "social_post", 150, 60);
    const u = await A.requireUser(req);
    const b = A.body(req);
    if (b.action === "review") {
      await A.limit("u:" + u.profile.id + ":review", 30, 3600);
      if (!A.UUID.test(String(b.order_id || ""))) return send(res, 400, { ok: false, error: "bad_id" });
      if (b.thumbs !== "up" && b.thumbs !== "down") return send(res, 400, { ok: false, error: "bad_thumbs" });
      const comment = A.text(b.comment, 0, 280); if (comment === null) return send(res, 400, { ok: false, error: "bad_comment" });
      const o = (await A.sb("orders?id=eq." + b.order_id + "&select=id,buyer_id,seller_id,state"))[0];
      if (!o || o.buyer_id !== u.profile.id) return send(res, 404, { ok: false, error: "not_found" });
      if (o.state !== "released") return send(res, 409, { ok: false, error: "not_completed" });
      try { await A.sb("reviews", { method: "POST", body: { order_id: o.id, reviewer_id: u.profile.id, reviewee_id: o.seller_id, thumbs: b.thumbs, comment: comment || null } }); }
      catch (e) { if (e.code === 409) return send(res, 409, { ok: false, error: "already_rated" }); throw e; }
      return send(res, 201, { ok: true });
    }
    if (b.action === "want" || b.action === "unwant") {
      await A.limit("u:" + u.profile.id + ":want", 60, 3600);
      const e = String(b.event_id || ""), s = String(b.side_id || "");
      if (!C.hasSide(e, s)) return send(res, 400, { ok: false, error: "bad_side" });
      if (b.action === "unwant") { await A.sb("qr_waitlist?profile_id=eq." + u.profile.id + "&event_id=eq." + e + "&side_id=eq." + s, { method: "DELETE" }); return send(res, 200, { ok: true }); }
      let tg = b.telegram ? String(b.telegram).trim() : null;
      if (tg && !/^@?[A-Za-z0-9_]{4,32}$/.test(tg)) return send(res, 400, { ok: false, error: "bad_telegram" });
      await A.sb("qr_waitlist?on_conflict=profile_id,event_id,side_id", { method: "POST", body: { profile_id: u.profile.id, event_id: e, side_id: s, notify_email: b.email !== false, telegram: tg }, headers: { prefer: "resolution=merge-duplicates" } });
      return send(res, 201, { ok: true });
    }
    if (b.action === "vote") {
      await A.limit("u:" + u.profile.id + ":vote", 60, 3600);
      const e = String(b.event_id || "");
      if (!C.ev(e)) return send(res, 400, { ok: false, error: "bad_event" });
      if (b.vote !== "up" && b.vote !== "down" && b.vote !== null) return send(res, 400, { ok: false, error: "bad_vote" });
      try {
        if (b.vote === null) await A.sb("event_votes?profile_id=eq." + u.profile.id + "&event_id=eq." + e, { method: "DELETE" });
        else await A.sb("event_votes?on_conflict=profile_id,event_id", { method: "POST", body: { profile_id: u.profile.id, event_id: e, vote: b.vote === "up" ? 1 : -1, updated_at: new Date().toISOString() }, headers: { prefer: "resolution=merge-duplicates" } });
      } catch (x) { if (x.code === 502) return send(res, 503, { ok: false, error: "votes_unavailable" }); throw x; }
      return send(res, 200, { ok: true, vote: b.vote });
    }
    if (b.action === "report") {
      await A.limit("u:" + u.profile.id + ":report", 10, 3600);
      const tt = String(b.target_type || ""), tid = String(b.target_id || "");
      if (!["listing", "user", "message", "order"].includes(tt)) return send(res, 400, { ok: false, error: "bad_target" });
      if (!(tt === "message" ? /^\d{1,15}$/.test(tid) : A.UUID.test(tid))) return send(res, 400, { ok: false, error: "bad_target" });
      const reason = A.text(b.reason, 3, 500); if (reason === null) return send(res, 400, { ok: false, error: "bad_reason" });
      if (tt === "user" && tid === u.profile.id) return send(res, 400, { ok: false, error: "bad_target" });
      try { await A.sb("reports", { method: "POST", body: { reporter_id: u.profile.id, target_type: tt, target_id: tid, reason } }); }
      catch (e) { if (e.code === 409) return send(res, 200, { ok: true, duplicate: true }); throw e; }
      return send(res, 201, { ok: true });
    }
    send(res, 400, { ok: false, error: "bad_action" });
  } catch (e) { A.fail(res, e); }
};
