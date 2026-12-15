// Dentro points (dentro-seeker#32). Off-chain ledger. Points have no cash value.
// Not its own function: /api/me?points=1 and POST {action:"claim_points"}.
// Granted only when an order is released (buyer and seller, 1 point per USDC).
// Refunds, splits and a lost dispute for the buyer pay 0 to that side.
// Same profile, same wallet or same email: 0. Both sides share a weekly cap per pair.
// Attending (dentro-seeker#33): the buyer of a released order with no complaint gets ATTEND once per event.
// Organizing waits for claimed organizers (sides-app#258); the "organize" reason is already allowed in the table.
const A = require("./_auth");
const PER_USDC = 1;
const DAILY = 5;
const WEEK_CAP = 200; // test figure: both sides of one buyer↔seller pair, Monday–Sunday UTC
const ATTEND = 10; // once per profile per event, outside the weekly pair cap
const NOTE = "Points have no cash value.";
const PAGE = 20, PAGE_MAX = 50; // history page (15-dic, Redox feedback)
const EVENT_ID = /^[A-Za-z0-9_-]{1,40}$/;

function num(x) { const n = +x; return Number.isFinite(n) ? n : 0; }
function floorPoints(price) { const n = Math.floor(num(price) * PER_USDC); return n > 0 ? n : 0; }
function norm(s) { return String(s || "").trim().toLowerCase(); }
function weekStart(iso) {
  const d = new Date(iso || Date.now());
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  return date.toISOString();
}
function pairKey(order) {
  const a = String(order.buyer_id || ""), b = String(order.seller_id || "");
  if (!A.UUID.test(a) || !A.UUID.test(b) || a === b) return "";
  return a < b ? a + ":" + b : b + ":" + a;
}
function sameParty(order, profiles) {
  if (!order) return true;
  if (order.buyer_id && order.seller_id && order.buyer_id === order.seller_id) return true;
  const bw = norm(order.buyer_wallet), sw = norm(order.seller_wallet);
  if (bw && sw && bw === sw) return true;
  const list = profiles || [];
  const b = list.find(p => p.id === order.buyer_id);
  const s = list.find(p => p.id === order.seller_id);
  if (b && s) {
    if (norm(b.email) && norm(b.email) === norm(s.email)) return true;
    if (norm(b.solana_address) && norm(b.solana_address) === norm(s.solana_address)) return true;
  }
  return false;
}

/** Pure. Rows still to insert. `have` is "order|profile|reason". `weekUsed` is points already stored for the pair this week. */
function awardsFor(order, have, weekUsed, opts) {
  opts = opts || {};
  if (!order || order.state !== "released" || !order.id) return [];
  if (opts.linked || sameParty(order, opts.profiles)) return [];
  const res = order.resolution || {};
  const to = res.to;
  if (to === "buyer" || to === "split" || to === "none") return [];
  if (res.complaint === "won" || res.complaint === "split") return [];
  const raw = floorPoints(order.price_usdc);
  if (!raw) return [];
  const seen = have || new Set();
  const sides = [];
  if (res.complaint !== "lost" && A.UUID.test(String(order.buyer_id || ""))) sides.push({ profile_id: order.buyer_id, reason: "purchase" });
  if (A.UUID.test(String(order.seller_id || ""))) sides.push({ profile_id: order.seller_id, reason: "sale" });
  const fresh = sides.filter(s => !seen.has(order.id + "|" + s.profile_id + "|" + s.reason));
  let room = Math.max(0, WEEK_CAP - num(weekUsed));
  if (!fresh.length || room <= 0) return [];
  const each = Math.min(raw, Math.floor(room / fresh.length));
  let left = room - each * fresh.length;
  const out = [];
  for (const s of fresh) {
    let pts = each;
    if (left > 0 && pts < raw) { pts += 1; left -= 1; }
    if (pts > 0) out.push({ profile_id: s.profile_id, points: pts, reason: s.reason, order_id: order.id, pair_key: pairKey(order) });
  }
  return out;
}

/** Pure. Attend row for the buyer, or null. `attended` is true when this buyer already has points for this event. */
function attendFor(order, attended, opts) {
  opts = opts || {};
  if (!order || order.state !== "released" || !order.id || attended) return null;
  if (!EVENT_ID.test(String(order.event_id || ""))) return null;
  if (!A.UUID.test(String(order.buyer_id || ""))) return null;
  if (opts.linked || sameParty(order, opts.profiles)) return null;
  const res = order.resolution || {};
  if (res.complaint || res.to === "buyer" || res.to === "split" || res.to === "none") return null;
  return { profile_id: order.buyer_id, points: ATTEND, reason: "attend", order_id: order.id, pair_key: "ev:" + order.event_id };
}

function dailyRow(profileId, day) {
  return { profile_id: profileId, points: DAILY, reason: "daily", day: day, pair_key: null, order_id: null };
}

async function total(profileId) {
  const rows = (await A.sb("points_ledger?profile_id=eq." + profileId + "&select=points&limit=2000")) || [];
  return rows.reduce((s, r) => s + num(r.points), 0);
}

/** Pure. History page from GET ?limit=&before=: limit 20 by default, 1..50; before = the id of the last row already shown. */
function pageOpts(o) {
  o = o || {};
  const n = parseInt(o.limit, 10);
  const limit = Number.isFinite(n) ? Math.min(PAGE_MAX, Math.max(1, n)) : PAGE;
  const b = String(o.before == null ? "" : o.before);
  return { limit, before: /^[1-9][0-9]{0,17}$/.test(b) ? b : null };
}

async function summary(profileId, opts) {
  const day = new Date().toISOString().slice(0, 10);
  const pg = pageOpts(opts);
  const got = (await A.sb("points_ledger?profile_id=eq." + profileId + (pg.before ? "&id=lt." + pg.before : "") + "&select=id,points,reason,order_id,day,created_at&order=id.desc&limit=" + (pg.limit + 1))) || [];
  const rows = got.slice(0, pg.limit), more = got.length > pg.limit;
  const all = await total(profileId);
  const claimed = (await A.sb("points_ledger?profile_id=eq." + profileId + "&reason=eq.daily&day=eq." + day + "&select=id&limit=1")) || [];
  return {
    ok: true, points: all, cash_value: false, note: NOTE, daily_points: DAILY,
    claimed_today: claimed.length > 0, today: day,
    history: rows.map(r => ({ id: r.id, points: r.points, reason: r.reason, order_id: r.order_id || null, day: r.day || null, created_at: r.created_at })),
    has_more: more, next_cursor: more && rows.length ? String(rows[rows.length - 1].id) : null,
  };
}

async function claimedToday(profileId) {
  const day = new Date().toISOString().slice(0, 10);
  const have = (await A.sb("points_ledger?profile_id=eq." + profileId + "&reason=eq.daily&day=eq." + day + "&select=id&limit=1")) || [];
  return have.length > 0;
}

async function claim(profileId) {
  const day = new Date().toISOString().slice(0, 10);
  const have = (await A.sb("points_ledger?profile_id=eq." + profileId + "&reason=eq.daily&day=eq." + day + "&select=id&limit=1")) || [];
  if (have.length) {
    return { ok: true, claimed: false, already: true, day, points: DAILY, balance: await total(profileId), cash_value: false, note: NOTE };
  }
  try {
    await A.sb("points_ledger", { method: "POST", headers: { prefer: "return=minimal" }, body: dailyRow(profileId, day) });
  } catch (e) {
    if (e.message !== "conflict") throw e;
    return { ok: true, claimed: false, already: true, day, points: DAILY, balance: await total(profileId), cash_value: false, note: NOTE };
  }
  return { ok: true, claimed: true, already: false, day, points: DAILY, balance: await total(profileId), cash_value: false, note: NOTE };
}

async function grant(orderOrId) {
  let order = orderOrId;
  if (!order || typeof order === "string") {
    const id = typeof order === "string" ? order : "";
    if (!A.UUID.test(id)) return { ok: true, skipped: "bad_id" };
    const rows = await A.sb("orders?id=eq." + id + "&select=id,state,event_id,buyer_id,seller_id,buyer_wallet,seller_wallet,price_usdc,resolution,closed_at");
    order = rows && rows[0];
  }
  if (!order || !A.UUID.test(String(order.id || ""))) return { ok: true, skipped: "no_order" };
  if (order.state !== "released") return { ok: true, skipped: "not_released" };
  let profiles = [];
  const ids = [order.buyer_id, order.seller_id].filter(id => A.UUID.test(String(id || "")));
  if (ids.length === 2) {
    profiles = (await A.sb("profiles?id=in.(" + ids.join(",") + ")&select=id,email,solana_address")) || [];
  }
  const when = order.closed_at || new Date().toISOString();
  const key = pairKey(order);
  let weekUsed = 0;
  if (key) {
    const start = weekStart(when);
    const rows = (await A.sb("points_ledger?pair_key=eq." + encodeURIComponent(key) + "&created_at=gte." + encodeURIComponent(start) + "&select=points&limit=500")) || [];
    weekUsed = rows.reduce((s, r) => s + num(r.points), 0);
  }
  const haveRows = (await A.sb("points_ledger?order_id=eq." + order.id + "&select=order_id,profile_id,reason")) || [];
  const have = new Set(haveRows.map(r => r.order_id + "|" + r.profile_id + "|" + r.reason));
  const fresh = awardsFor(order, have, weekUsed, { profiles });
  let inserted = 0;
  for (const row of fresh) {
    try {
      await A.sb("points_ledger", { method: "POST", headers: { prefer: "return=minimal" }, body: row });
      inserted += 1;
      weekUsed += row.points;
    } catch (e) {
      if (e.message !== "conflict") throw e;
    }
  }
  if (EVENT_ID.test(String(order.event_id || "")) && A.UUID.test(String(order.buyer_id || ""))) {
    const went = (await A.sb("points_ledger?profile_id=eq." + order.buyer_id + "&reason=eq.attend&pair_key=eq." + encodeURIComponent("ev:" + order.event_id) + "&select=id&limit=1")) || [];
    const row = attendFor(order, went.length > 0, { profiles });
    if (row) {
      try {
        await A.sb("points_ledger", { method: "POST", headers: { prefer: "return=minimal" }, body: row });
        inserted += 1;
      } catch (e) {
        if (e.message !== "conflict") throw e;
      }
    }
  }
  return { ok: true, inserted };
}

module.exports = { claimedToday, PER_USDC, DAILY, WEEK_CAP, ATTEND, NOTE, PAGE, PAGE_MAX, pageOpts, awardsFor, attendFor, weekStart, pairKey, sameParty, floorPoints, summary, claim, grant, total };
