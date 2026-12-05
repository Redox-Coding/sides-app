// Re-checks the Luma side of the catalogue against Luma's PUBLIC pages (no key, no account): for each event with a Luma page
// (api/_catalog.js LUMA_MAIN; side events with a real id in LUMA) prints name, dates, city and ticket_transfer_enabled, and
// flags any change of the transfer flag (it decides the custody flow). 1 request/s. Usage: node tools/comprobar_luma_catalogo.js
const C = require("../api/_catalog"), L = require("../api/_luma");
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const rows = [];
  for (const [e, m] of Object.entries(C.LUMA_MAIN)) rows.push({ id: e, what: "main", m });
  for (const [e, sides] of Object.entries(C.LUMA)) for (const [s, evt] of Object.entries(sides)) rows.push({ id: e + "/" + s, what: "side", m: /^evt-SidesSample/.test(evt) ? "sample" : { evt, transfer: false } });
  let changed = 0;
  for (const r of rows) {
    if (r.m === false) { console.log("—  " + r.id + " (" + r.what + "): not on Luma"); continue; }
    if (r.m === "sample") { console.log("·  " + r.id + " (" + r.what + "): sample id (test app), not a real Luma event"); continue; }
    const x = await L.resolve(r.m.evt, { fresh: true }); await sleep(1000);
    if (!x.ok) { console.log("!! " + r.id + ": " + x.error); changed++; continue; }
    const i = x.info, diff = i.transfer !== !!r.m.transfer; if (diff) changed++;
    console.log((diff ? "!! " : "ok ") + r.id + " · " + i.name + " · " + (i.start_at || "?").slice(0, 10) + " · " + (i.city || "?") + " · transfer " + (i.transfer ? "ON" : "off") + (diff ? " (catalogue says " + (r.m.transfer ? "ON" : "off") + ")" : "") + " · " + i.url);
  }
  process.exit(changed ? 1 : 0);
})();
