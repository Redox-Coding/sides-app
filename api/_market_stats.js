// Marketplace stats for the Seeker app (dentro-seeker#34). Not its own function: /api/stats rewrites here.
// Volume = orders already paid or released. Floor = cheapest ticket still on sale. No money moves.
const A = require("./_auth");
const DAY = 86400000;
const cache = { at: 0, body: null };

function num(x) { const n = +x; return Number.isFinite(n) ? n : 0; }
const r2 = n => Math.round(n * 100) / 100;
function blank() {
  return {
    volume_usdc: 0, sales: 0, avg_usdc: 0, floor_usdc: null,
    volume_24h: 0, volume_prev_24h: 0, change_24h_pct: null,
    volume_7d: 0, volume_prev_7d: 0, change_7d_pct: null,
    by_day: [], top_sellers: [],
  };
}
function eventOf(o) {
  if (o.event_id) return String(o.event_id);
  const l = o.listing;
  return l && l.event_id ? String(l.event_id) : "";
}
function change(cur, prev) {
  if (prev > 0) return r2((cur - prev) / prev * 100);
  return cur > 0 ? null : 0;
}
function top(map, n) {
  return Object.keys(map).map(id => ({ seller_id: id, volume_usdc: r2(map[id].volume), sales: map[id].sales }))
    .sort((a, b) => b.volume_usdc - a.volume_usdc || b.sales - a.sales).slice(0, n);
}

/** Pure. `orders` are already paid/released. `listings` are the ones still on sale. */
function aggregate(orders, listings, nowMs) {
  const now = nowMs || Date.now();
  const events = {};
  const g = blank();
  const gsell = {}, esell = {};
  const gdays = {}, edays = {};
  const bucket = id => events[id] || (events[id] = blank());
  for (const o of orders || []) {
    const price = num(o.price_usdc);
    const at = Date.parse(o.created_at || "");
    const when = Number.isFinite(at) ? at : now;
    const age = now - when;
    const ev = eventOf(o);
    const sid = o.seller_id ? String(o.seller_id) : "";
    const day = new Date(when).toISOString().slice(0, 10);
    const apply = (b, sell, days) => {
      b.volume_usdc += price; b.sales += 1;
      if (age >= 0 && age < DAY) b.volume_24h += price;
      else if (age >= DAY && age < 2 * DAY) b.volume_prev_24h += price;
      if (age >= 0 && age < 7 * DAY) b.volume_7d += price;
      else if (age >= 7 * DAY && age < 14 * DAY) b.volume_prev_7d += price;
      if (age >= 0 && age < 14 * DAY) days[day] = (days[day] || 0) + price;
      if (sid) { const s = sell[sid] || (sell[sid] = { volume: 0, sales: 0 }); s.volume += price; s.sales += 1; }
    };
    apply(g, gsell, gdays);
    if (ev) apply(bucket(ev), esell[ev] || (esell[ev] = {}), edays[ev] || (edays[ev] = {}));
  }
  let floorAll = null;
  for (const l of listings || []) {
    const price = num(l.price_usdc);
    if (!(price > 0)) continue;
    const ev = l.event_id ? String(l.event_id) : "";
    if (floorAll === null || price < floorAll) floorAll = price;
    if (!ev) continue;
    const b = bucket(ev);
    if (b.floor_usdc === null || price < b.floor_usdc) b.floor_usdc = price;
  }
  const finish = (b, sell, days) => {
    b.volume_usdc = r2(b.volume_usdc);
    b.avg_usdc = b.sales ? r2(b.volume_usdc / b.sales) : 0;
    b.volume_24h = r2(b.volume_24h); b.volume_prev_24h = r2(b.volume_prev_24h);
    b.volume_7d = r2(b.volume_7d); b.volume_prev_7d = r2(b.volume_prev_7d);
    b.change_24h_pct = change(b.volume_24h, b.volume_prev_24h);
    b.change_7d_pct = change(b.volume_7d, b.volume_prev_7d);
    if (b.floor_usdc !== null) b.floor_usdc = r2(b.floor_usdc);
    b.by_day = Object.keys(days).sort().map(day => ({ day, volume_usdc: r2(days[day]) }));
    b.top_sellers = top(sell, 3);
  };
  finish(g, gsell, gdays);
  g.floor_usdc = floorAll === null ? null : r2(floorAll);
  for (const id of Object.keys(events)) finish(events[id], esell[id] || {}, edays[id] || {});
  return { global: g, events };
}

async function load() {
  if (cache.body && Date.now() - cache.at < 60000) return cache.body;
  const orders = (await A.sb("orders?state=in.(paid,released)&select=price_usdc,seller_id,created_at,event_id,listing:listings(event_id)&order=created_at.desc&limit=5000")) || [];
  const listings = (await A.sb("listings?status=eq.active&select=event_id,price_usdc&limit=2000")) || [];
  const stats = aggregate(orders, listings, Date.now());
  const ids = new Set();
  const take = arr => { for (const s of arr) if (A.UUID.test(s.seller_id)) ids.add(s.seller_id); };
  take(stats.global.top_sellers);
  for (const ev of Object.values(stats.events)) take(ev.top_sellers);
  const names = {};
  const list = [...ids].slice(0, 80);
  if (list.length) {
    const rows = (await A.sb("profiles?id=in.(" + list.join(",") + ")&select=id,display_name")) || [];
    for (const p of rows) names[p.id] = p.display_name || "";
  }
  const apply = arr => { for (const s of arr) s.name = names[s.seller_id] || ""; };
  apply(stats.global.top_sellers);
  for (const ev of Object.values(stats.events)) apply(ev.top_sellers);
  const body = { ok: true, updated_at: new Date().toISOString(), truncated: orders.length >= 5000, global: stats.global, events: stats.events };
  cache.at = Date.now(); cache.body = body;
  return body;
}

module.exports = { aggregate, load };
