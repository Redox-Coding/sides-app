// Server-side catalog: the only events/side events/tiers the API accepts (mirrors EVENTS in web/app.js).
// end = when the event is over (escrow event_end; auto-release 24 h later).
const EVENTS = {
  ethdenver27: { name: "ETHDenver 2027", sideOnly: true, city: "Denver", start: "2027-03-24T07:00:00Z", end: "2027-03-26T07:00:00Z", tiers: ["General Admission", "VIP", "Builder pass"],
    sides: { s1: "Solana Builders Breakfast", s2: "AI Agents Night", s3: "RWA Founders Dinner", s4: "DePIN Rooftop", s5: "Restaking Coffee", s6: "Stablecoins & Payments Lunch", s7: "Robotics Demo Day", s8: "Tokenized Stocks Panel" } },
  token27: { name: "TOKEN2049 Dubai", sideOnly: false, city: "Dubai", start: "2027-04-20T20:00:00Z", end: "2027-04-23T00:00:00Z", tiers: ["General Admission", "VIP", "Builder pass"],
    sides: { t1: "Stablecoin Summit Afterparty", t2: "Robotics x Crypto Brunch", t3: "Agents Hack Night", t4: "RWA Breakfast" } },
  // 5-dic (Redox: Luma only) · a real Luma event WITH ticket transfer on (Enterprise): the transfer flow end to end. Tiers = the
  // public ticket types of its Luma page (checked 5-dic). Dates/venue from the same page (Pier 48, San Francisco).
  breakpoint27: { name: "Solana Breakpoint 2027", sideOnly: false, city: "San Francisco", start: "2027-09-08T23:00:00Z", end: "2027-09-11T07:00:00Z", tiers: ["General Admission"], sides: {} },
};
// 5-dic (Redox): Dentro ONLY admits events that work with Luma (net().lumaOnly = SIDES_LUMA_ONLY=1, test app). Per event, the
// Luma page of its MAIN ticket: { evt, url, transfer } (transfer = ticket_transfer_enabled of the public page; re-read live when
// publishing, this is the fallback) or false = the main ticket is NOT on Luma (it can't be sold on Dentro; its side events can).
// Side events: LUMA below. docs/eventos-luma.md is the catalogue; tools/comprobar_luma_catalogo.js re-checks it.
const LUMA_MAIN = {
  ethdenver27: false, // ETHDenver: free admission on its own site (side events only)
  token27: false,     // TOKEN2049: its own ticketing system, not Luma -> main tickets out (existing listings are marked, not deleted)
  breakpoint27: { evt: "evt-7SkJQFspr9hB090", url: "https://luma.com/solana-breakpoint-2027", transfer: true, checked: "2026-12-05" },
};
// 3-dic (Redox) · reference date of a side event = ITS OWN day, not the main conference's. Each side event has a day and the
// time zone where it happens; the escrow's event_end for a side-event QR is the END of that local day (23:59:59), so a time
// change on the same day doesn't move the payout. Main-event tickets keep EVENTS[].end. Payout = event_end + 24 h (program
// release_delay). Sample side events until the official lists are out; dates are plausible for the week (some days before
// the main event, like the London side events before Breakpoint). Mirror: EVENTS[].sides[].day/tz in web/app.js.
const SIDE_WHEN = {
  ethdenver27: { tz: "America/Denver", s5: "2027-03-20", s1: "2027-03-21", s6: "2027-03-22", s7: "2027-03-22", s2: "2027-03-23", s8: "2027-03-24", s3: "2027-03-24", s4: "2027-03-25" },
  token27: { tz: "Asia/Dubai", t4: "2027-04-19", t2: "2027-04-20", t3: "2027-04-21", t1: "2027-04-22" },
  breakpoint27: { tz: "America/Los_Angeles" }, // no side events in the catalogue yet
};
// ms offset of time zone tz at instant utcMs (local wall clock - UTC)
function tzOffset(tz, utcMs) {
  const p = {}; for (const x of new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(utcMs))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(utcMs / 1000) * 1000;
}
// UTC ms of 23:59:59 local time on day "YYYY-MM-DD" in tz
function endOfDay(day, tz) {
  const [y, m, d] = String(day).split("-").map(Number), wall = Date.UTC(y, m - 1, d, 23, 59, 59);
  let t = wall - tzOffset(tz, wall); t = wall - tzOffset(tz, t); return t;
}
const sideWhen = (e, s) => { const w = Object.prototype.hasOwnProperty.call(SIDE_WHEN, e) ? SIDE_WHEN[e] : null; return w && s !== "tz" && Object.prototype.hasOwnProperty.call(w, s) ? { day: w[s], tz: w.tz } : null; };
// Reference end (UTC ms) of what a listing sells: side-event QR -> end of the side event's local day; else the main event end.
function refEnd(eventId, kind, sideId) {
  const e = ev(eventId); if (!e) return null;
  const w = kind === "qr" ? sideWhen(eventId, sideId) : null;
  return w ? endOfDay(w.day, w.tz) : Date.parse(e.end);
}
// Luma event id (evt-…) of each side event, when known. The QR reviewer checks that an uploaded check-in QR belongs to
// that event; side events without an id here go to the Admin "QR review" queue instead of going live.
// The current side events are SAMPLES until the official lists are out, so their ids are sample ids too (they don't
// exist on Luma): replace them with the real evt-… of each event (luma.com/<slug> -> api.lu.ma/url?url=<slug>).
const LUMA = {
  ethdenver27: { s1: "evt-SidesSampleS1", s2: "evt-SidesSampleS2" },
  token27: { t1: "evt-SidesSampleT1", t3: "evt-SidesSampleT3" },
};
// -> { evt, url, transfer, sample } | null (not linked to Luma yet: the seller must paste its Luma link) | false (not on Luma)
function lumaFor(e, kind, s) {
  if (kind === "qr") { const id = sideLuma(e, s); return id ? { evt: id, url: null, transfer: false, sample: /^evt-SidesSample/.test(id) } : null; }
  if (!Object.prototype.hasOwnProperty.call(LUMA_MAIN, e)) return null;
  const m = LUMA_MAIN[e]; return m ? Object.assign({ sample: false }, m) : false;
}
const sideLuma = (e, s) => (LUMA[e] && Object.prototype.hasOwnProperty.call(LUMA[e], s) && LUMA[e][s]) || null;
const ev = id => Object.prototype.hasOwnProperty.call(EVENTS, id) ? EVENTS[id] : null;
const hasSide = (e, s) => { const x = ev(e); return !!(x && Object.prototype.hasOwnProperty.call(x.sides, s)); };
function itemName(l) { const e = ev(l.event_id); if (!e) return "Listing"; return l.kind === "qr" ? (e.sides[l.side_id] || "Side event") + " · QR" : (l.tier || "Ticket") + " · " + e.name; }
// Chat rooms: ev:<event> · side:<event>:<side> · order:<uuid>
function parseRoom(room) {
  const s = String(room || "");
  let m = /^ev:([A-Za-z0-9_-]{1,40})$/.exec(s); if (m) return ev(m[1]) ? { type: "ev", event: m[1] } : null;
  m = /^side:([A-Za-z0-9_-]{1,40}):([A-Za-z0-9_-]{1,40})$/.exec(s); if (m) return hasSide(m[1], m[2]) ? { type: "side", event: m[1], side: m[2] } : null;
  m = /^order:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(s); if (m) return { type: "order", order: m[1] };
  return null;
}
module.exports = { lumaFor, LUMA_MAIN, EVENTS, LUMA, SIDE_WHEN, sideLuma, ev, hasSide, itemName, parseRoom, sideWhen, endOfDay, refEnd };
