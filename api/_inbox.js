// 6-dic (Redox) In-app notifications ("the bell") and offers between users. Test app only: SIDES_INBOX=1 (api/_net.js) and
// schema_v20_inbox.sql (test DB). With the flag off nothing here touches the database (main app untouched).
//   notify(profileId, kind, title, body, link, ref)  never throws; kinds: offer | offer_accepted | offer_declined | sold | chat | info
//   GET  /api/me?inbox=1                         -> { items:[{id,kind,title,body,link,at,read,offer?}], unread }
//   POST /api/me {action:"inbox_read", upto}     -> marks your notifications up to id <upto> as read
//   POST /api/listings?offer=1 {id, amount}      -> make (or replace) your offer on a listing; the seller is notified
//   POST /api/listings?offer=decide {offer_id, accept}  -> the seller accepts (the listing price becomes the offer) or declines
// An accepted offer lowers the price of the listing for everyone: there is no per-buyer price in the escrow. The buyer is told
// at once so they can buy first. Offers: at least half the price, below the price, never under the listing's collateral.
const A = require("./_auth");
const C = require("./_catalog");
const NET = require("./_net");
const on = () => NET.net().inbox;
const nowIso = () => new Date().toISOString();
const r2 = n => Math.round(n * 100) / 100;
const usd = n => "$" + (Math.round(+n * 100) % 100 ? (+n).toFixed(2) : String(Math.round(+n)));
const KINDS = ["offer", "offer_accepted", "offer_declined", "sold", "chat", "info"];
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
  const oid = room.slice(6);
  return notify(profileId, "chat", "New message from " + (from || "Dentro user"), String(text || "").slice(0, 140), "#chats/" + oid, room);
}
async function list(profile) {
  if (!on()) throw A.err("not_found", 404);
  const rows = (await A.sb("notifications?profile_id=eq." + profile.id + "&select=id,kind,title,body,link,ref,created_at,read_at&order=id.desc&limit=40")) || [];
  const offerIds = rows.filter(r => (r.kind === "offer") && A.UUID.test(String(r.ref || ""))).map(r => r.ref);
  const offers = {};
  if (offerIds.length) for (const o of (await A.sb("offers?id=in.(" + [...new Set(offerIds)].join(",") + ")&select=id,status,amount_usdc,listing_id")) || []) offers[o.id] = o;
  const unreadRows = await A.sb("notifications?profile_id=eq." + profile.id + "&read_at=is.null&select=id&limit=100");
  return { items: rows.map(r => {
    const x = { id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, at: r.created_at, read: !!r.read_at };
    if (r.kind === "offer" && offers[r.ref]) x.offer = { id: r.ref, status: offers[r.ref].status, amount: +offers[r.ref].amount_usdc, listing: offers[r.ref].listing_id };
    return x;
  }), unread: (unreadRows || []).length };
}
async function markRead(profile, upto) {
  if (!on()) throw A.err("not_found", 404);
  const n = Number(upto); if (!Number.isInteger(n) || n < 1) throw A.err("bad_id", 400);
  await A.sb("notifications?profile_id=eq." + profile.id + "&id=lte." + n + "&read_at=is.null", { method: "PATCH", body: { read_at: nowIso() } });
  return { ok: true };
}
const LCOLS = "id,seller_id,status,price_usdc,currency,price_fiat,event_id,kind,side_id,tier,collateral_usdc,reserved_until";
async function makeOffer(profile, id, amount) {
  if (!on()) throw A.err("not_found", 404);
  if (!A.UUID.test(String(id || ""))) throw A.err("bad_id", 400);
  const a = r2(Number(amount)); if (!Number.isFinite(a) || a < 1) throw A.err("bad_amount", 400);
  const l = ((await A.sb("listings?id=eq." + id + "&select=" + LCOLS)) || [])[0];
  if (!l || l.status !== "active") throw A.err("listing_unavailable", 409);
  if (l.seller_id === profile.id) throw A.err("own_listing", 409);
  const price = +l.price_usdc;
  if (a >= price) throw A.err("offer_at_price", 409);
  if (a < r2(price / 2)) throw A.err("offer_too_low", 409);
  if (+l.collateral_usdc > 0 && a < +l.collateral_usdc) throw A.err("offer_under_collateral", 409);
  await A.limit("u:" + profile.id + ":offers", 20, 3600);
  const prev = ((await A.sb("offers?listing_id=eq." + id + "&buyer_id=eq." + profile.id + "&status=eq.pending&select=id")) || [])[0];
  let o;
  if (prev) o = ((await A.sb("offers?id=eq." + prev.id + "&status=eq.pending&select=id,amount_usdc,status", { method: "PATCH", body: { amount_usdc: a, created_at: nowIso() }, headers: { prefer: "return=representation" } })) || [])[0];
  if (!o) o = ((await A.sb("offers?select=id,amount_usdc,status", { method: "POST", body: { listing_id: id, buyer_id: profile.id, seller_id: l.seller_id, amount_usdc: a }, headers: { prefer: "return=representation" } })) || [])[0];
  if (prev) await A.sb("notifications?profile_id=eq." + l.seller_id + "&kind=eq.offer&ref=eq." + o.id, { method: "DELETE" }).catch(() => null); // the replaced offer leaves the bell
  await notify(l.seller_id, "offer", (profile.display_name || "Someone") + " offered " + usd(a) + " for your " + C.itemName(l), "Your price is " + usd(price) + ". Accept to lower it to " + usd(a) + " for everyone, or decline.", "l:" + l.id, o.id);
  return { offer: { id: o.id, amount: +o.amount_usdc, status: o.status } };
}
async function decide(profile, offerId, accept) {
  if (!on()) throw A.err("not_found", 404);
  if (!A.UUID.test(String(offerId || ""))) throw A.err("bad_id", 400);
  const o = ((await A.sb("offers?id=eq." + offerId + "&seller_id=eq." + profile.id + "&select=id,listing_id,buyer_id,amount_usdc,status")) || [])[0];
  if (!o) throw A.err("not_found", 404);
  if (o.status !== "pending") throw A.err("offer_closed", 409);
  const l = ((await A.sb("listings?id=eq." + o.listing_id + "&select=" + LCOLS)) || [])[0];
  const a = +o.amount_usdc, name = profile.display_name || "The seller";
  const close = st => A.sb("offers?id=eq." + o.id + "&status=eq.pending&select=id", { method: "PATCH", body: { status: st, decided_at: nowIso() }, headers: { prefer: "return=representation" } });
  if (!accept || !l || l.status !== "active") {
    const done = await close(!l || l.status !== "active" ? "expired" : "declined");
    if (done && done.length && accept === false) await notify(o.buyer_id, "offer_declined", name + " declined your " + usd(a) + " offer", l ? C.itemName(l) + " stays at " + usd(l.price_usdc) + "." : null, l ? "l:" + l.id : null, o.id);
    if (accept) throw A.err("listing_unavailable", 409);
    return { offer: { id: o.id, status: "declined" } };
  }
  if (l.reserved_until && Date.parse(l.reserved_until) > Date.now()) throw A.err("listing_reserved", 409); // someone is paying right now
  if (+l.collateral_usdc > 0 && a < +l.collateral_usdc) throw A.err("offer_under_collateral", 409);
  const up = await A.sb("listings?id=eq." + l.id + "&status=eq.active&select=id,price_usdc", { method: "PATCH", body: { price_usdc: a, currency: null, price_fiat: null, updated_at: nowIso() }, headers: { prefer: "return=representation" } });
  if (!up || !up.length) throw A.err("listing_unavailable", 409);
  await close("accepted");
  await notify(o.buyer_id, "offer_accepted", name + " accepted your " + usd(a) + " offer", C.itemName(l) + " now costs " + usd(a) + " · buy it before someone else does.", "l:" + l.id, o.id);
  return { offer: { id: o.id, status: "accepted" }, price: a };
}
module.exports = { notify, notifyChat, list, markRead, makeOffer, decide, on };
