// Ticket profiles (5-dic-2026, Redox): every big event is taken, the way Dentro RECEIVES a ticket follows how that event's
// ticket really is. The data lives in api/_ticket_profiles.json (platform, what the QR holds, delivery, transfer, sources);
// this file only reads it and checks an uploaded code against it. docs/perfiles-entrada.md.
//   - get(eid) / view(eid): the profile (view = what the app shows: no internal regex)
//   - checkCode(profile, text): an uploaded QR's content against the profile ->
//       { ok:false, error }  hard no (another platform's ticket, a Luma QR for a non-Luma event, garbage)
//       { ok:true, review }  review = null (matches a known format: live) or a reason (Dentro checks it by hand first)
const DATA = require("./_ticket_profiles.json");
const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const get = eid => own(DATA.events, eid) ? DATA.events[eid] : null;
function view(eid) {
  const p = get(eid); if (!p) return null;
  return { event: eid, receive: p.receive, closed_reason: p.closed_reason || null, verify: p.verify, platform: p.platform, platform_name: p.platform_name,
    delivery: p.delivery || [], accept: p.accept || [], code_kind: (p.code || {}).kind || "unknown", code_desc: (p.code || {}).desc || null,
    transfer: p.transfer || null, id_check: p.id_check || null, resale: p.resale || "unknown", named: !!p.named,
    seller_hint: p.seller_hint || null, after_sale: p.after_sale || null, buyer_note: p.buyer_note || null,
    sources: p.sources || [], unverified: p.unverified || [], checked: DATA.checked,
    resale_open: p.resale_open !== false, resale_closed_reason: p.resale_closed_reason || null };
}
const all = () => Object.keys(DATA.events).map(view);
// hosts of ticketing platforms we know: a QR pointing at one of them that is NOT this event's issuer is another event's ticket
const KNOWN = { "luma.com": "Luma", "lu.ma": "Luma", "eventbrite.com": "Eventbrite", "ti.to": "Tito", "tito.io": "Tito", "pretix.eu": "pretix",
  "dice.fm": "DICE", "billyapp.live": "Billy", "universe.com": "Universe", "tixr.com": "Tixr", "ticketmaster.com": "Ticketmaster", "eventim.com": "Eventim",
  "token2049.com": "TOKEN2049", "coindesk.com": "CoinDesk", "b.tc": "Bitcoin Magazine", "btcprague.com": "BTC Prague", "devcon.org": "Devcon", "ethglobal.com": "ETHGlobal" };
const hostIn = (h, list) => (list || []).some(x => h === x || h.endsWith("." + x));
function knownPlatform(h) { for (const k of Object.keys(KNOWN)) if (h === k || h.endsWith("." + k)) return KNOWN[k]; return null; }
function checkCode(p, text) {
  const t = String(text == null ? "" : text);
  if (!p) return { ok: false, error: "event_not_listed" };
  if (!t.trim() || t.length > 2048) return { ok: false, error: "qr_unreadable" };
  // tampering / junk: control characters or leading/trailing spaces are never in a real ticket code
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(t) || t !== t.trim()) return { ok: true, review: "odd_content" };
  let u = null; if (/^https?:\/\//i.test(t)) { try { u = new URL(t); } catch (_) { return { ok: true, review: "odd_content" }; } }
  if (u) {
    const h = u.hostname.toLowerCase();
    if (/^(www\.)?(luma\.com|lu\.ma)$/.test(h) && p.platform !== "luma") return { ok: false, error: "qr_other_platform", platform: "Luma" };
    const kp = knownPlatform(h);
    if (kp && !hostIn(h, p.issuer_hosts)) return { ok: false, error: "qr_other_platform", platform: kp };
    if (u.protocol !== "https:") return { ok: true, review: "not_https" };
  }
  const re = p.code && p.code.regex ? new RegExp(p.code.regex) : null;
  if (re) return re.test(t) ? { ok: true, review: p.verify === "pattern" ? null : "format_unverified" } : { ok: true, review: "format_unexpected" };
  return { ok: true, review: "format_unverified" };
}
module.exports = { get, view, all, checkCode, KNOWN, DATA };
