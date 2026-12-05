// Luma helpers (5-dic-2026, Redox: Dentro ONLY admits events that work with Luma). docs/luma.md
//   - parseEventLink(): a Luma EVENT link pasted by a seller (lu.ma/<slug>, luma.com/<slug>, luma.com/event/evt-…, lu.ma/e/evt-…).
//     The query string is always dropped: a "?pk=g-…" in a link is the guest's personal key (it opens THEIR registration) and is
//     never stored or forwarded.
//   - resolve(): the PUBLIC event JSON (no key, no account): api.lu.ma/url?url=<slug> or api.lu.ma/event/get?event_api_id=evt-…
//     -> name, dates, city and ticket_transfer_enabled (Luma Enterprise; decides the custody flow: transfer or QR).
//   - fitsEvent(): a pasted Luma event must be in the same city and the same week as the Dentro event it is listed under.
//   - pkStatus(): (capa 1b, OFF: SIDES_LUMA_PK_CHECK=1) asks the same public JSON with the QR's key. UNVERIFIED: the public JSON
//     has a guest_data block (approval_status, event_tickets, outgoing_transfers) that is null for an unknown key; whether it
//     fills for a valid key is not checked yet (needs Dentro's own registration). Never stores the name/email it may return.
const HOSTS = { "luma.com": 1, "lu.ma": 1, "www.luma.com": 1, "www.lu.ma": 1 };
const EVT = /^evt-[A-Za-z0-9]{6,40}$/;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/;
// first path segments that are Luma pages, never an event slug
const RESERVED = new Set(["home", "discover", "signin", "login", "signup", "settings", "calendar", "calendars", "user", "u", "check-in", "join", "create",
  "pricing", "ios", "android", "explore", "map", "events", "about", "help", "terms", "privacy", "embed", "event", "e", "api", "app", "c", "manage", "s"]);
const API = "https://api.lu.ma";
const TIMEOUT = 4000, TTL = 3600e3, CACHE = new Map();

// -> { evt } | { slug } | { error }
function parseEventLink(s) {
  let t = String(s == null ? "" : s).trim();
  if (!t || t.length > 300) return { error: "luma_link_needed" };
  if (!/^https?:\/\//i.test(t)) t = "https://" + t;
  let u; try { u = new URL(t); } catch (_) { return { error: "luma_link_bad" }; }
  if (!HOSTS[u.hostname.toLowerCase()]) return { error: "luma_link_not_luma" };
  const seg = u.pathname.split("/").filter(Boolean);
  if (!seg.length) return { error: "luma_link_bad" };
  if (seg[0] === "check-in") return { error: "luma_link_is_ticket" }; // a ticket QR, not the event page
  if ((seg[0] === "event" || seg[0] === "e") && EVT.test(seg[1] || "")) return { evt: seg[1] };
  if (EVT.test(seg[0])) return { evt: seg[0] };
  if (seg.length !== 1 || RESERVED.has(seg[0].toLowerCase()) || !SLUG.test(seg[0])) return { error: "luma_link_bad" };
  return { slug: seg[0] };
}

async function getJson(url, fetchImpl) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), TIMEOUT);
  try { const r = await (fetchImpl || fetch)(url, { signal: ctl.signal, headers: { accept: "application/json" } }); if (r.status === 404) return { notFound: true }; if (!r.ok) return null; return { j: await r.json() }; }
  catch (_) { return null; } finally { clearTimeout(t); }
}
// public event JSON -> the few fields Dentro uses
function infoOf(d) {
  const e = d && d.event; if (!e || !EVT.test(String(e.api_id || d.api_id || ""))) return null;
  const tt = Array.isArray(d.ticket_types) ? d.ticket_types : [];
  const geo = e.geo_address_info || {};
  return { evt: String(e.api_id || d.api_id), url: "https://luma.com/" + String(e.url || e.api_id), name: String(e.name || "").slice(0, 140),
    start_at: e.start_at || null, end_at: e.end_at || null, tz: e.timezone || null, city: geo.city || null, country: geo.country || null,
    transfer: d.ticket_transfer_enabled === true, paid: tt.some(x => x && x.type && x.type !== "free"), approval: tt.some(x => x && x.require_approval === true),
    tiers: tt.filter(x => x && !x.is_hidden).map(x => String(x.name || "").slice(0, 60)).slice(0, 12), checked_at: new Date().toISOString() };
}
// link or evt -> { ok:true, info } | { ok:false, error }   (cached 1 h; "luma_unreachable" when Luma doesn't answer)
async function resolve(linkOrEvt, opts) {
  opts = opts || {};
  const p = EVT.test(String(linkOrEvt || "")) ? { evt: String(linkOrEvt) } : parseEventLink(linkOrEvt);
  if (p.error) return { ok: false, error: p.error };
  const key = p.evt || "slug:" + p.slug.toLowerCase(), c = CACHE.get(key);
  if (c && Date.now() - c.t < TTL && !opts.fresh) return c.v;
  const r = await getJson(p.evt ? API + "/event/get?event_api_id=" + encodeURIComponent(p.evt) : API + "/url?url=" + encodeURIComponent(p.slug), opts.fetch);
  let v;
  if (!r) v = { ok: false, error: "luma_unreachable" };
  else if (r.notFound) v = { ok: false, error: "luma_link_unknown" };
  else if (p.slug && r.j && r.j.kind && r.j.kind !== "event") v = { ok: false, error: r.j.kind === "calendar" ? "luma_link_calendar" : "luma_link_unknown" };
  else { const info = infoOf(p.slug ? r.j && r.j.data : r.j); v = info ? { ok: true, info } : { ok: false, error: "luma_link_unknown" }; }
  if (v.ok || v.error !== "luma_unreachable") CACHE.set(key, { t: Date.now(), v });
  return v;
}
// same city (case/accents folded) AND starts inside the event's week (14 days before its start .. 2 days after its end)
const fold = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
function fitsEvent(info, e) {
  if (!info || !e) return { ok: false, why: "no_event" };
  const s = Date.parse(info.start_at || ""), a = Date.parse(e.start || "") - 14 * 864e5, b = Date.parse(e.end || "") + 2 * 864e5;
  const cityOk = !!info.city && !!e.city && fold(info.city) === fold(e.city);
  const dateOk = Number.isFinite(s) && Number.isFinite(a) && Number.isFinite(b) && s >= a && s <= b;
  return { ok: cityOk && dateOk, city: cityOk, date: dateOk };
}
// capa 1b (OFF). -> null (off/unknown) | { known:true, approved, tickets, transfers_out }
async function pkStatus(evt, pk, opts) {
  if (String(process.env.SIDES_LUMA_PK_CHECK || "") !== "1" && !(opts && opts.force)) return null;
  if (!EVT.test(String(evt || "")) || !/^[A-Za-z0-9_-]{4,80}$/.test(String(pk || ""))) return null;
  const r = await getJson(API + "/event/get?event_api_id=" + encodeURIComponent(evt) + "&pk=" + encodeURIComponent(pk), opts && opts.fetch);
  const g = r && r.j && r.j.guest_data; if (!g || !g.approval_status) return null; // unknown key, or Luma ignores pk here (UNVERIFIED)
  return { known: true, approved: g.approval_status === "approved", tickets: Array.isArray(g.event_tickets) ? g.event_tickets.length : 0,
    transfers_out: Array.isArray(g.outgoing_transfers) ? g.outgoing_transfers.length : 0 };
}
module.exports = { parseEventLink, resolve, infoOf, fitsEvent, pkStatus, EVT, HOSTS, _cache: CACHE };
