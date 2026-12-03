// Offline test (3-dic): reference date of side events. Run: node tools/probar_fechas_side.js
// Checks api/_catalog.js refEnd (escrow event_end) against known values (DST, other zones) and that the web mirror in
// web/app.js (tzOff/endOfDay/refEnd + EVENTS[].sides[].day/tz) gives exactly the same instant for every listing type.
const fs = require("fs"), path = require("path"), vm = require("vm");
const C = require("../api/_catalog.js");
let fail = 0; const ok = (c, m) => { console.log((c ? "ok  " : "FAIL") + " " + m); if (!c) fail++; };
const iso = t => new Date(t).toISOString();
// known instants: 23:59:59 local
ok(iso(C.endOfDay("2027-03-20", "America/Denver")) === "2027-03-21T05:59:59.000Z", "Denver after DST start (MDT, -6)");
ok(iso(C.endOfDay("2027-03-13", "America/Denver")) === "2027-03-14T06:59:59.000Z", "Denver before DST start (MST, -7)");
ok(iso(C.endOfDay("2027-03-14", "America/Denver")) === "2027-03-15T05:59:59.000Z", "Denver on the DST change day");
ok(iso(C.endOfDay("2026-11-01", "America/Denver")) === "2026-11-02T06:59:59.000Z", "Denver on the fall-back day");
ok(iso(C.endOfDay("2027-04-22", "Asia/Dubai")) === "2027-04-22T19:59:59.000Z", "Dubai (+4)");
ok(iso(C.endOfDay("2026-12-08", "Europe/London")) === "2026-12-08T23:59:59.000Z", "London winter (GMT)");
ok(iso(C.endOfDay("2027-06-08", "Europe/London")) === "2027-06-08T22:59:59.000Z", "London summer (BST)");
// every side event: inside its event week, never after the main event end + 1 day; main tickets keep the conference end
for (const [eid, e] of Object.entries(C.EVENTS)) {
  for (const sid of Object.keys(e.sides)) {
    const w = C.sideWhen(eid, sid); ok(!!w, eid + "/" + sid + " has a day and time zone");
    const t = C.refEnd(eid, "qr", sid), end = Date.parse(e.end);
    ok(t > end - 10 * 864e5 && t <= end + 864e5, eid + "/" + sid + " " + w.day + " -> event_end " + iso(t) + " (payout " + iso(t + 864e5) + ")");
  }
  ok(C.refEnd(eid, "transfer", null) === Date.parse(e.end), eid + " main ticket -> conference end " + e.end);
}
ok(C.sideWhen("ethdenver27", "tz") === null && C.sideWhen("x", "s1") === null && C.sideWhen("ethdenver27", "__proto__") === null, "no lookups outside the table");
// web mirror
const src = fs.readFileSync(path.join(__dirname, "../web/app.js"), "utf8");
const pick = (start, endMark) => { const i = src.indexOf(start); const j = src.indexOf(endMark, i); if (i < 0 || j < 0) throw new Error("not found: " + start); return src.slice(i, j); };
const code = "const EVENTS=" + pick("const EVENTS=", "\nconst SELLERS=").slice("const EVENTS=".length) + "\nthis.refEnd=refEnd;this.EVENTS=EVENTS;";
const ctx = { Intl, Date, Math, String, Number }; vm.createContext(ctx); vm.runInContext(code, ctx);
for (const e of ctx.EVENTS) {
  ok(e.end === C.EVENTS[e.id].end && e.tz === C.SIDE_WHEN[e.id].tz, "web " + e.id + " end/tz = server");
  for (const sd of e.sides) {
    ok(sd.day === C.SIDE_WHEN[e.id][sd.id] && sd.time.startsWith(new Date(sd.day + "T12:00:00Z").toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })), "web " + e.id + "/" + sd.id + " day " + sd.day + " matches server and label '" + sd.time + "'");
    ok(ctx.refEnd({ ev: e.id, kind: "qr", side: sd.id }) === C.refEnd(e.id, "qr", sd.id), "web refEnd = server for " + sd.id);
  }
  ok(ctx.refEnd({ ev: e.id, kind: "transfer" }) === C.refEnd(e.id, "transfer"), "web refEnd = server for " + e.id + " main ticket");
}
console.log(fail ? fail + " FAILED" : "all ok"); process.exit(fail ? 1 : 0);
