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
  // 5-dic (Redox, corrects "Luma only"): the big events are ALL taken; how Dentro receives each ticket follows its ticket profile
  // (api/_ticket_profiles.json). Dates checked on the official site / public Luma page on 5-dic (docs/perfiles-entrada.md);
  // start = local 00:00 of day 1, end = local 00:00 after the last day. Tiers = the public ticket types (generic when not public).
  // 5-dic 22:00 (Redox): Consensus Hong Kong + Miami are OUT of the catalogue (resale banned in its terms, photo ID): an event that
  // is not here can't be listed (bad_listing) or bought (listing_unavailable). Their research stays in _ticket_profiles.json "retired".
  dasnyc27: { name: "Digital Asset Summit NYC 2027", sideOnly: false, city: "New York", start: "2027-03-30T04:00:00Z", end: "2027-04-02T04:00:00Z", tiers: ["General Admission", "GA Plus", "VIP"], sides: {} },
  ethcc27: { name: "EthCC[10]", sideOnly: false, city: "Cannes", start: "2027-04-11T22:00:00Z", end: "2027-04-15T22:00:00Z", tiers: ["Full Pass", "Day Pass"], sides: {} },
  hkweb3fest27: { name: "Hong Kong Web3 Festival 2027", sideOnly: false, city: "Hong Kong", start: "2027-04-18T16:00:00Z", end: "2027-04-21T16:00:00Z", tiers: ["Three Day Pass"], sides: {} },
  btcprague27: { name: "BTC Prague 2027", sideOnly: false, city: "Prague", start: "2027-05-05T22:00:00Z", end: "2027-05-08T22:00:00Z", tiers: ["Bitcoin Expo", "2-day All Access", "3-day All Access", "VIP"], sides: {} },
  ethprague27: { name: "ETHPrague 2027", sideOnly: false, city: "Prague", start: "2027-05-27T22:00:00Z", end: "2027-05-30T22:00:00Z", tiers: ["Standard"], sides: {} },
  ethconf27: { name: "ETHConf 2027", sideOnly: false, city: "New York", start: "2027-06-14T04:00:00Z", end: "2027-06-17T04:00:00Z", tiers: ["General Pass", "Pro Pass", "VIP Pass"], sides: {} },
  bitcoin27: { name: "Bitcoin 2027", sideOnly: false, city: "Nashville", start: "2027-07-15T05:00:00Z", end: "2027-07-18T05:00:00Z", tiers: ["Conference pass"], sides: {} },
  token2049sg27: { name: "TOKEN2049 Singapore 2027", sideOnly: false, city: "Singapore", start: "2027-10-05T16:00:00Z", end: "2027-10-07T16:00:00Z", tiers: ["General Admission", "VIP"], sides: {} },
  devcon9: { name: "Devcon IX", sideOnly: false, city: "Lisbon", start: "2027-10-11T23:00:00Z", end: "2027-10-14T23:00:00Z", tiers: ["General Admission"], sides: {} },
};
// 5-dic (Redox; 16:37 correction: non-Luma events are IN, see api/_profiles.js). net().lumaOnly = SIDES_LUMA_ONLY=1 (test app). Per event, the
// Luma page of its MAIN ticket: { evt, url, transfer } (transfer = ticket_transfer_enabled of the public page; re-read live when
// publishing, this is the fallback) or false = the main ticket is NOT on Luma (its ticket profile says what the seller uploads).
// Side events: LUMA below. docs/eventos-luma.md is the catalogue; tools/comprobar_luma_catalogo.js re-checks it.
const LUMA_MAIN = {
  ethdenver27: false, // ETHDenver: free admission on its own site (side events only)
  token27: false,     // TOKEN2049: its own ticketing system, not Luma -> ticket profile (upload the e-ticket QR/PDF)
  breakpoint27: { evt: "evt-7SkJQFspr9hB090", url: "https://luma.com/solana-breakpoint-2027", transfer: true, checked: "2026-12-05" },
  dasnyc27: { evt: "evt-6CeDyFqcz5G2g3z", url: "https://luma.com/dasnyc2027", transfer: true, checked: "2026-12-05" },
  hkweb3fest27: { evt: "evt-Nzz8w4yNDczQJtN", url: "https://luma.com/hkweb3festival_2027", transfer: false, checked: "2026-12-05" },
  ethconf27: { evt: "evt-r6tADv4L8KdncKD", url: "https://luma.com/ethconf2027", transfer: false, checked: "2026-12-05" },
  ethprague27: { evt: "evt-LGmKOaBYFAGc1Er", url: "https://luma.com/5buoxqr1", transfer: false, checked: "2026-12-05" },
  // not on Luma: the ticket profile says how the ticket is received (api/_ticket_profiles.json)
  ethcc27: false, btcprague27: false, bitcoin27: false, token2049sg27: false, devcon9: false,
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
  dasnyc27: { tz: "America/New_York" }, ethcc27: { tz: "Europe/Paris" }, hkweb3fest27: { tz: "Asia/Hong_Kong" },
  btcprague27: { tz: "Europe/Prague" }, ethprague27: { tz: "Europe/Prague" }, ethconf27: { tz: "America/New_York" },
  bitcoin27: { tz: "America/Chicago" }, token2049sg27: { tz: "Asia/Singapore" }, devcon9: { tz: "Europe/Lisbon" },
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
// 23-dic · made-up side events (placeholder names of real companies) until the official lists are out. The test app uses them; the main app
// (real money) refuses to list, chat or join a waitlist on them. Same marks as "sample:true" in web/app.js. When a real one goes in, take it out of here.
const SAMPLE_SIDES = new Set(["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"].map(x => "ethdenver27:" + x).concat(["t1", "t2", "t3", "t4"].map(x => "token27:" + x)));
const hasSide = (e, s) => { const x = ev(e); return !!(x && Object.prototype.hasOwnProperty.call(x.sides, s)) && !(SAMPLE_SIDES.has(e + ":" + s) && require("./_net").net().main); };
function itemName(l) { const e = ev(l.event_id); if (!e) return "Listing"; return l.kind === "qr" ? (e.sides[l.side_id] || "Side event") + " · QR" : (l.tier || "Ticket") + " · " + e.name; }
// Chat rooms: ev:<event> · side:<event>:<side> · order:<uuid>
function parseRoom(room) {
  const s = String(room || "");
  let m = /^ev:([A-Za-z0-9_-]{1,40})$/.exec(s); if (m) return ev(m[1]) ? { type: "ev", event: m[1] } : null;
  m = /^side:([A-Za-z0-9_-]{1,40}):([A-Za-z0-9_-]{1,40})$/.exec(s); if (m) return hasSide(m[1], m[2]) ? { type: "side", event: m[1], side: m[2] } : null;
  m = /^order:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(s); if (m) return { type: "order", order: m[1] };
  // dentro-seeker#31: 1:1 chat between two profiles, ids sorted so each pair has one room
  m = /^dm:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(s); if (m && m[1] < m[2]) return { type: "dm", a: m[1], b: m[2] };
  return null;
}
function dmRoom(x, y) { x = String(x || ""); y = String(y || ""); return x < y ? "dm:" + x + ":" + y : "dm:" + y + ":" + x; }
module.exports = { dmRoom, lumaFor, LUMA_MAIN, EVENTS, LUMA, SIDE_WHEN, sideLuma, ev, hasSide, SAMPLE_SIDES, itemName, parseRoom, sideWhen, endOfDay, refEnd };
