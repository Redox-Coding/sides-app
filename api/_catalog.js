// Server-side catalog: the only events/side events/tiers the API accepts (mirrors EVENTS in web/app.js).
// end = when the event is over (escrow event_end; auto-release 24 h later).
const EVENTS = {
  ethdenver27: { name: "ETHDenver 2027", sideOnly: true, end: "2027-03-26T07:00:00Z", tiers: ["General Admission", "VIP", "Builder pass"],
    sides: { s1: "Solana Builders Breakfast", s2: "AI Agents Night", s3: "RWA Founders Dinner", s4: "DePIN Rooftop", s5: "Restaking Coffee", s6: "Stablecoins & Payments Lunch", s7: "Robotics Demo Day", s8: "Tokenized Stocks Panel" } },
  token27: { name: "TOKEN2049 Dubai", sideOnly: false, end: "2027-04-23T00:00:00Z", tiers: ["General Admission", "VIP", "Builder pass"],
    sides: { t1: "Stablecoin Summit Afterparty", t2: "Robotics x Crypto Brunch", t3: "Agents Hack Night", t4: "RWA Breakfast" } },
};
// Luma event id (evt-…) of each side event, when known. The QR reviewer checks that an uploaded check-in QR belongs to
// that event; side events without an id here go to the Admin "QR review" queue instead of going live.
// The current side events are SAMPLES until the official lists are out, so their ids are sample ids too (they don't
// exist on Luma): replace them with the real evt-… of each event (luma.com/<slug> -> api.lu.ma/url?url=<slug>).
const LUMA = {
  ethdenver27: { s1: "evt-SidesSampleS1", s2: "evt-SidesSampleS2" },
  token27: { t1: "evt-SidesSampleT1", t3: "evt-SidesSampleT3" },
};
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
module.exports = { EVENTS, LUMA, sideLuma, ev, hasSide, itemName, parseRoom };
