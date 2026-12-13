// 6-dic (Redox) In-app notifications ("the bell") and offers between users. Test app only: SIDES_INBOX=1 (api/_net.js) and
// schema_v20_inbox.sql (test DB). With the flag off nothing here touches the database (main app untouched).
//   notify(profileId, kind, title, body, link, ref)  never throws; kinds: offer | offer_accepted | offer_declined | sold | chat | info
//   GET  /api/me?inbox=1                         -> { items:[{id,kind,title,body,link,at,read,offer?}], unread }
//   POST /api/me {action:"inbox_read", upto}     -> marks your notifications up to id <upto> as read
//   POST /api/listings?offer=1 {id, amount[, ticket_email]} -> tx to sign: the offer's money is locked in the escrow (api/_offers.js)
//   POST /api/listings?offer=decide {offer_id, accept}       -> the seller accepts (sold to that buyer at once) or declines (refund)
//   POST /api/listings?offer=withdraw {offer_id}             -> the buyer takes the offer back (refund)
// 8-dic (Redox, feedback 280de1d2): offers work like OpenSea: money locked when offering, sale when accepted, refund otherwise.
// Offers: at least half the price, below the price, never under the listing's collateral.
const A = require("./_auth");
const C = require("./_catalog");
const NET = require("./_net");
const on = () => NET.net().inbox;
const nowIso = () => new Date().toISOString();
const r2 = n => Math.round(n * 100) / 100;
const usd = n => "$" + (Math.round(+n * 100) % 100 ? (+n).toFixed(2) : String(Math.round(+n)));
const KINDS = ["offer", "offer_accepted", "offer_declined", "offer_expired", "sold", "chat", "info"];
const LINK = /^(#[A-Za-z0-9/_:.-]{1,120}|l:[0-9a-f-]{36})$/;
async function notify(profileId, kind, title, body, link, ref) {
  if (!on() || !profileId || !KINDS.includes(kind)) return false;
  try {
    await A.sb("notifications", { method: "POST", body: { profile_id: profileId, kind, title: String(title).slice(0, 140), body: body ? String(body).slice(0, 280) : null,
      link: link && LINK.test(link) ? link : null, ref: ref ? String(ref).slice(0, 80) : null } });
    return true;
  } catch (_) { return false; }
}
// one unread chat notification per order room is enough (no spam while a conversation goes on)
async function notifyChat(profileId, room, from, text) {
  if (!on() || !profileId) return false;
  try {
    const ex = await A.sb("notifications?profile_id=eq." + profileId + "&kind=eq.chat&ref=eq." + encodeURIComponent(room) + "&read_at=is.null&select=id&limit=1");
    if (ex && ex.length) return false;
  } catch (_) { return false; }
  const link = room.startsWith("order:") ? "#chats/" + room.slice(6) : "#chats"; // dm: rooms (dentro-seeker#31) open the Chats list
  return notify(profileId, "chat", "Message from " + (from || "Dentro user"), String(text || "").slice(0, 140), link, room);
}
async function list(profile) {
  if (!on()) throw A.err("not_found", 404);
  const rows = (await A.sb("notifications?profile_id=eq." + profile.id + "&select=id,kind,title,body,link,ref,created_at,read_at&order=id.desc&limit=40")) || [];
  const offerIds = rows.filter(r => (r.kind === "offer") && A.UUID.test(String(r.ref || ""))).map(r => r.ref);
  const offers = {};
  if (offerIds.length) for (const o of (await A.sb("offers?id=in.(" + [...new Set(offerIds)].join(",") + ")&select=id,status,amount_usdc,listing_id,expires_at,order_id")) || []) offers[o.id] = o;
  // 9-dic: what the seller would get (offer minus the seller fee), for the "Sell for $X?" confirmation
  const oids = Object.values(offers).map(o => o.order_id).filter(x => A.UUID.test(String(x || "")));
  const nets = {};
  if (oids.length) for (const r of (await A.sb("orders?id=in.(" + oids.join(",") + ")&select=id,price_usdc,fee_seller_usdc").catch(() => [])) || []) nets[r.id] = Math.round(((+r.price_usdc || 0) - (+r.fee_seller_usdc || 0)) * 1e6) / 1e6;
  const unreadRows = await A.sb("notifications?profile_id=eq." + profile.id + "&read_at=is.null&select=id&limit=100");
  return { items: rows.map(r => {
    const x = { id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, at: r.created_at, read: !!r.read_at };
    if (r.kind === "offer" && offers[r.ref]) x.offer = { id: r.ref, status: offers[r.ref].status, amount: +offers[r.ref].amount_usdc, listing: offers[r.ref].listing_id, expires_at: offers[r.ref].expires_at || null, locked: !!offers[r.ref].order_id, net: nets[offers[r.ref].order_id] || null };
    return x;
  }), unread: (unreadRows || []).length, my_offers: await require("./_offers").mine(profile).catch(() => []) };
}
async function markRead(profile, upto) {
  if (!on()) throw A.err("not_found", 404);
  const n = Number(upto); if (!Number.isInteger(n) || n < 1) throw A.err("bad_id", 400);
  await A.sb("notifications?profile_id=eq." + profile.id + "&id=lte." + n + "&read_at=is.null", { method: "PATCH", body: { read_at: nowIso() } });
  return { ok: true };
}
// 8-dic: offers moved to api/_offers.js (money locked in the escrow). Kept here so callers (listings.js, simulator) don't change.
const makeOffer = (profile, id, amount, ticketEmail) => require("./_offers").make(profile, id, amount, ticketEmail);
const decide = (profile, offerId, accept) => require("./_offers").decide(profile, offerId, accept);
const withdraw = (profile, offerId) => require("./_offers").withdraw(profile, offerId);
module.exports = { notify, notifyChat, list, markRead, makeOffer, decide, withdraw, on };
