// /api/chat · event rooms (ev:<event>), side event rooms (side:<event>:<side>) and order rooms (order:<uuid>).
// GET ?room=&after=<id>   -> up to 100 messages after <id> (or the last 60). Event/side rooms are public to read;
//                            order rooms only for the buyer, the seller and Sides admins. Clients poll every few seconds.
// GET ?rooms=1            -> your order rooms with the last message (for the Chats tab)
// POST {room, body}       -> send (auth; not blocked; 1-1000 chars)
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
        return send(res, 200, { ok: true, rooms });
      }
      const room = A.q(req, "room"), R = C.parseRoom(room);
      if (!R) return send(res, 400, { ok: false, error: "bad_room" });
      const after = A.q(req, "after");
      if (after && !/^\d{1,15}$/.test(after)) return send(res, 400, { ok: false, error: "bad_after" });
      let u = null;
      if (R.type === "order") { u = await A.requireUser(req, { allowBlocked: true }); if (!(await canOrderRoom(u, R.order))) return send(res, 404, { ok: false, error: "not_found" }); }
      else u = await A.optionalUser(req).catch(() => null);
      let rows;
      if (after) rows = await A.sb("chat_messages?room=eq." + encodeURIComponent(room) + "&id=gt." + after + "&select=" + MC + "&order=id.asc&limit=100");
      else rows = ((await A.sb("chat_messages?room=eq." + encodeURIComponent(room) + "&select=" + MC + "&order=id.desc&limit=60")) || []).reverse();
      const me = u && u.profile && u.profile.id;
      return send(res, 200, { ok: true, room, messages: (rows || []).filter(m => !(m.deleted_at && !after)).map(m => out(m, me)) });
    }
    if (req.method === "POST") {
      await A.guard(req, "chat_post", 200, 60);
      const u = await A.requireUser(req);
      await A.limit("u:" + u.profile.id + ":chat", 20, 60);
      await A.limit("u:" + u.profile.id + ":chatday", 500, 86400);
      const b = A.body(req), room = String(b.room || ""), R = C.parseRoom(room);
      if (!R) return send(res, 400, { ok: false, error: "bad_room" });
      const text = A.text(b.body, 1, 1000); if (text === null) return send(res, 400, { ok: false, error: "bad_body" });
      if (R.type === "order" && !(await canOrderRoom(u, R.order))) return send(res, 404, { ok: false, error: "not_found" });
      const kind = u.admin && b.as === "sides" ? "sides" : "user";
      const m = await A.sb("chat_messages?select=" + MC, { method: "POST", body: { room, body: text, kind, author_id: u.profile.id }, headers: { prefer: "return=representation" } });
      if (R.type === "order") { // 6-dic: the other side's bell (test app, SIDES_INBOX=1; one unread per room)
        const I = require("./_inbox");
        if (I.on()) { const o = ((await A.sb("orders?id=eq." + R.order + "&select=buyer_id,seller_id").catch(() => null)) || [])[0]; if (o) for (const pid of [o.buyer_id, o.seller_id]) if (pid !== u.profile.id) await I.notifyChat(pid, room, u.profile.display_name, text); }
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
