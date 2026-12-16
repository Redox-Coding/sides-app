// /api/chat · event rooms (ev:<event>), side event rooms (side:<event>:<side>), order rooms (order:<uuid>)
//             and 1:1 rooms between two profiles (dm:<uuid>:<uuid>, ids sorted; dentro-seeker#31).
// GET ?room=&after=<id>   -> up to 100 messages after <id> (or the last `limit`, 1-100, default 60, with `more` when older exist).
// GET ?room=&before=<id>&limit= -> the `limit` messages before <id> (ascending) + `more` (15-dic: the app pages back 50 at a time).
//                            Event/side rooms are public to read;
//                            order rooms only for the buyer, the seller and Sides admins. Clients poll every few seconds.
// GET ?rooms=1            -> your order rooms and 1:1 rooms with the last message (for the Chats tab)
// GET ?dm=<profile uuid>   -> the 1:1 room name with that profile (auth). Only the two people and Sides admins read or write it.
// POST {room, body}       -> send (auth; not blocked; 1-500 chars). 15-dic (Redox feedback), api/_chatguard.js: 400 chat_link (URLs,
//                            «dot com»), chat_too_long (>500), chat_offensive (insults, seed/DM bait), chat_repeat (same text in
//                            this room within 10 min), 429 chat_rate (>8 per minute). Sides system messages (admins) skip them.
//                            16-dic: order/dm chats allow «DM me», «seed» alone and short repeats («ok») — see _chatguard.js.
// DELETE ?id=<id>         -> admins only (moderation of a reported message). 10-dic (feedback d77a125f, Redox): users can't delete
//                            their messages; the chat is the record of the deal (403 messages_cant_be_deleted)
const { send } = require("./_helius");
const A = require("./_auth");
const C = require("./_catalog");
const MC = "id,room,kind,body,created_at,deleted_at,author_id,author:profiles(id,display_name)";
async function canOrderRoom(u, oid) {
  if (!u) return false;
  if (u.admin) return true;
  const o = await A.sb("orders?id=eq." + oid + "&select=buyer_id,seller_id,state");
  return !!(o && o[0] && (o[0].buyer_id === u.profile.id || o[0].seller_id === u.profile.id) && o[0].state !== "pending" && o[0].state !== "expired");
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const canDm = (u, R) => !!(u && (u.admin || u.profile.id === R.a || u.profile.id === R.b));
const out = (m, me) => ({ id: m.id, kind: m.kind, body: m.deleted_at ? "" : m.body, deleted: !!m.deleted_at, at: m.created_at,
  author: m.author ? { id: m.author.id, name: m.author.display_name || "Dentro user" } : null, mine: !!(me && m.author_id === me) });
module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      await A.guard(req, "chat_get", 600, 60);
      if (A.q(req, "rooms")) {
        const u = await A.requireUser(req, { allowBlocked: true });
        const os = await A.sb("orders?or=(buyer_id.eq." + u.profile.id + ",seller_id.eq." + u.profile.id + ")&state=in.(paid,issue,dispute,released,refunded)&select=id&order=updated_at.desc&limit=30");
        const rooms = [];
        for (const o of os || []) {
          const m = await A.sb("chat_messages?room=eq.order:" + o.id + "&deleted_at=is.null&select=id,kind,body,created_at,author_id&order=id.desc&limit=1");
          if (m && m[0]) rooms.push({ room: "order:" + o.id, order: o.id, last: { id: m[0].id, body: m[0].body.slice(0, 140), kind: m[0].kind, at: m[0].created_at, mine: m[0].author_id === u.profile.id } });
        }
        const me = u.profile.id;
        const dms = (await A.sb("chat_messages?or=(room.like.dm:" + me + ":*,room.like.dm:*:" + me + ")&deleted_at=is.null&select=id,room,kind,body,created_at,author_id&order=id.desc&limit=200")) || [];
        const seen = new Set(), peers = [];
        for (const m of dms) {
          if (seen.has(m.room) || seen.size >= 30) continue;
          const R = C.parseRoom(m.room); if (!R || R.type !== "dm") continue;
          seen.add(m.room);
          const peer = R.a === me ? R.b : R.a; peers.push(peer);
          rooms.push({ room: m.room, peer: { id: peer, name: "Dentro user" }, last: { id: m.id, body: m.body.slice(0, 140), kind: m.kind, at: m.created_at, mine: m.author_id === me } });
        }
        if (peers.length) {
          const ps = (await A.sb("profiles?id=in.(" + peers.join(",") + ")&select=id,display_name")) || [];
          for (const r of rooms) if (r.peer) { const p = ps.find(x => x.id === r.peer.id); if (p && p.display_name) r.peer.name = p.display_name; }
        }
        return send(res, 200, { ok: true, rooms });
      }
      if (A.q(req, "dm")) {
        const u = await A.requireUser(req, { allowBlocked: true });
        const peer = String(A.q(req, "dm"));
        if (!UUID_RE.test(peer) || peer === u.profile.id) return send(res, 400, { ok: false, error: "bad_peer" });
        const p = (await A.sb("profiles?id=eq." + peer + "&select=id,display_name,blocked_at")) || [];
        if (!p[0] || p[0].blocked_at) return send(res, 404, { ok: false, error: "not_found" });
        return send(res, 200, { ok: true, room: C.dmRoom(u.profile.id, peer), peer: { id: peer, name: p[0].display_name || "Dentro user" } });
      }
      const room = A.q(req, "room"), R = C.parseRoom(room);
      if (!R) return send(res, 400, { ok: false, error: "bad_room" });
      const after = A.q(req, "after"), before = A.q(req, "before"), lim = A.q(req, "limit");
      if (after && !/^\d{1,15}$/.test(after)) return send(res, 400, { ok: false, error: "bad_after" });
      if (before && !/^\d{1,15}$/.test(before)) return send(res, 400, { ok: false, error: "bad_before" });
      if (lim && !(/^\d{1,3}$/.test(lim) && +lim >= 1 && +lim <= 100)) return send(res, 400, { ok: false, error: "bad_limit" });
      const n = lim ? +lim : 60;
      let u = null;
      if (R.type === "order") { u = await A.requireUser(req, { allowBlocked: true }); if (!(await canOrderRoom(u, R.order))) return send(res, 404, { ok: false, error: "not_found" }); }
      else if (R.type === "dm") { u = await A.requireUser(req, { allowBlocked: true }); if (!canDm(u, R)) return send(res, 404, { ok: false, error: "not_found" }); }
      else u = await A.optionalUser(req).catch(() => null);
      let rows, more;
      if (after) rows = await A.sb("chat_messages?room=eq." + encodeURIComponent(room) + "&id=gt." + after + "&select=" + MC + "&order=id.asc&limit=100");
      else {
        // one extra row tells whether older messages exist
        rows = (await A.sb("chat_messages?room=eq." + encodeURIComponent(room) + (before ? "&id=lt." + before : "") + "&select=" + MC + "&order=id.desc&limit=" + (n + 1))) || [];
        more = rows.length > n;
        rows = rows.slice(0, n).reverse();
      }
      const me = u && u.profile && u.profile.id;
      const body = { ok: true, room, messages: (rows || []).filter(m => !(m.deleted_at && !after)).map(m => out(m, me)) };
      if (!after) body.more = more;
      return send(res, 200, body);
    }
    if (req.method === "POST") {
      await A.guard(req, "chat_post", 200, 60);
      const u = await A.requireUser(req);
      const b = A.body(req), room = String(b.room || ""), R = C.parseRoom(room);
      if (!R) return send(res, 400, { ok: false, error: "bad_room" });
      const text = A.text(b.body, 1, 1000); if (text === null) return send(res, 400, { ok: false, error: "bad_body" });
      const system = u.admin && b.as === "sides";
      const G = require("./_chatguard");
      if (!system) {
        const bad = G.check(text, room); if (bad) return send(res, 400, { ok: false, error: bad });
      }
      try { await A.limit("u:" + u.profile.id + ":chat", system ? 20 : G.PER_MIN, 60); }
      catch (e) { if (e.message === "rate_limited") e.message = "chat_rate"; throw e; }
      await A.limit("u:" + u.profile.id + ":chatday", 500, 86400);
      if (R.type === "order" && !(await canOrderRoom(u, R.order))) return send(res, 404, { ok: false, error: "not_found" });
      if (R.type === "dm") {
        if (!canDm(u, R)) return send(res, 404, { ok: false, error: "not_found" });
        const peer = R.a === u.profile.id ? R.b : R.a;
        const p = (await A.sb("profiles?id=eq." + peer + "&select=id,blocked_at")) || [];
        if (!p[0] || p[0].blocked_at) return send(res, 404, { ok: false, error: "not_found" });
      }
      if (!system) {
        const since = new Date(Date.now() - G.REPEAT_MS).toISOString();
        const recent = (await A.sb("chat_messages?room=eq." + encodeURIComponent(room) + "&author_id=eq." + u.profile.id + "&created_at=gte." + since + "&select=body,created_at&order=id.desc&limit=10")) || [];
        if (G.isRepeat(text, recent, Date.now(), room)) return send(res, 400, { ok: false, error: "chat_repeat" });
      }
      const kind = system ? "sides" : "user";
      const m = await A.sb("chat_messages?select=" + MC, { method: "POST", body: { room, body: text, kind, author_id: u.profile.id }, headers: { prefer: "return=representation" } });
      if (R.type === "order") { // 6-dic: the other side's bell (test app, SIDES_INBOX=1; one unread per room)
        const I = require("./_inbox");
        if (I.on()) { const o = ((await A.sb("orders?id=eq." + R.order + "&select=buyer_id,seller_id").catch(() => null)) || [])[0]; if (o) for (const pid of [o.buyer_id, o.seller_id]) if (pid !== u.profile.id) await I.notifyChat(pid, room, u.profile.display_name, text); }
      }
      if (R.type === "dm") {
        const I = require("./_inbox");
        if (I.on()) { const peer = R.a === u.profile.id ? R.b : R.a; await I.notifyChat(peer, room, u.profile.display_name, text).catch(() => null); }
      }
      return send(res, 201, { ok: true, message: out(m[0], u.profile.id) });
    }
    if (req.method === "DELETE") {
      await A.guard(req, "chat_del", 30, 60);
      const u = await A.requireUser(req, { allowBlocked: true });
      if (!u.admin) return send(res, 403, { ok: false, error: "messages_cant_be_deleted" });
      const id = A.q(req, "id"); if (!/^\d{1,15}$/.test(id)) return send(res, 400, { ok: false, error: "bad_id" });
      const r = await A.sb("chat_messages?id=eq." + id + "&deleted_at=is.null&select=id", { method: "PATCH", body: { deleted_at: new Date().toISOString() }, headers: { prefer: "return=representation" } });
      if (!r || !r.length) return send(res, 404, { ok: false, error: "not_found" });
      return send(res, 200, { ok: true, id: +id });
    }
    send(res, 405, { ok: false, error: "method_not_allowed" });
  } catch (e) { A.fail(res, e); }
};
