#!/usr/bin/env node
// Offline (23-dic): the made-up side events exist only in the test app. Main app: not in the web's list, and the server refuses them.
// No network, no secrets. Usage: node tools/probar_sin_ejemplos_main.js
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
for (const k of Object.keys(process.env)) if (/^(SIDES_|HELIUS)/.test(k)) delete process.env[k];
const C = require("../api/_catalog"), src = fs.readFileSync(path.join(__dirname, "../web/app.js"), "utf8");
const main = f => { process.env.SIDES_NETWORK = "mainnet"; try { return f(); } finally { delete process.env.SIDES_NETWORK; } };
// the real code of web/app.js, from the NET block to the end of the catalogue
const a = src.indexOf("const NET="), z = src.indexOf("const FACEV="); assert(a > 0 && z > a);
const web = network => JSON.parse(vm.runInNewContext(src.slice(a, z) + "\n;JSON.stringify(EVENTS)", { window: { SIDES_NET: network && { network } }, matchMedia: () => ({ matches: false }) }));
// what a signed-out visitor starts with (demo listings, saved state), same code up to loadS(); `saved` = what an older visit left on the phone
const start = (network, saved) => JSON.parse(vm.runInNewContext(src.slice(a, src.indexOf("let S=loadS(")) + "\n;const s=loadS(false);JSON.stringify({ev:s.ev,listings:s.listings,orders:s.orders,sales:Object.keys(SALES).length})",
  { window: { SIDES_NET: { network } }, matchMedia: () => ({ matches: false }), localStorage: { getItem: () => saved ? JSON.stringify(saved) : null } }));
const ids = evs => evs.flatMap(e => e.sides.map(x => e.id + ":" + x.id)).sort();
let n = 0; const t = (name, f) => { f(); n++; console.log("PASS " + name); };
try {
  t("test app: every event and side event as before, in the web and on the server", () => {
    for (const net of [null, "devnet"]) { const E = web(net); assert.deepStrictEqual(E.map(e => e.id).sort(), Object.keys(C.EVENTS).sort()); assert(ids(E).length > 0); for (const k of ids(E)) assert(C.hasSide(...k.split(":")), k); }
  });
  t("the web's sample marks and the server's list are the same", () => assert.deepStrictEqual(web("devnet").flatMap(e => e.sides.filter(x => x.sample).map(x => e.id + ":" + x.id)).sort(), [...C.SAMPLE_SIDES].sort()));
  t("every id with a sample Luma link is on the list", () => { for (const [e, m] of Object.entries(C.LUMA)) for (const [s, evt] of Object.entries(m)) if (/^evt-SidesSample/.test(evt)) assert(C.SAMPLE_SIDES.has(e + ":" + s), e + ":" + s); });
  t("main app: the web has no sample side event", () => { const E = web("mainnet"); assert(!E.some(e => e.sides.some(x => x.sample))); assert(E.length > 0); });
  t("main app: no event is left with nothing to sell, and the others stay", () => { const E = web("mainnet"), gone = web("devnet").filter(e => !E.some(x => x.id === e.id)); assert(!E.some(e => e.sideOnly && !e.sides.length)); assert(gone.every(e => e.sideOnly)); });
  t("main app: the server refuses them for listings, chats and waitlists", () => main(() => { for (const k of C.SAMPLE_SIDES) { const [e, s] = k.split(":"); assert.strictEqual(C.hasSide(e, s), false); assert.strictEqual(C.parseRoom("side:" + k), null); } }));
  t("main app: a real side event would be accepted", () => { C.EVENTS.token27.sides.real1 = "Real one"; try { main(() => assert.strictEqual(C.hasSide("token27", "real1"), true)); } finally { delete C.EVENTS.token27.sides.real1; } });
  t("test app: a visitor still gets the demo listings", () => { const s = start("devnet"); assert(s.listings.length > 0); assert(s.sales > 0); });
  t("main app: a visitor never gets demo listings or made-up sales, and starts on an event that exists", () => { const s = start("mainnet"); assert.strictEqual(s.listings.length, 0); assert.strictEqual(s.sales, 0); assert(web("mainnet").some(e => e.id === s.ev)); });
  t("main app: demo listings and orders saved by an older visit go; real ones saved for an offline start stay", () => {
    const old = start("devnet"), tk = old.listings.find(l => l.ev === "token27" && l.kind === "transfer"); assert(tk);
    const s = start("mainnet", { v: 10, real: 0, ev: "ethdenver27", kind: "qr", f: {}, listings: old.listings.concat({ ...tk, id: "real-1", pub: 1 }), orders: [{ id: "o1", listing: tk.id }] });
    assert.deepStrictEqual(s.listings.map(l => l.id), ["real-1"]); assert.strictEqual(s.orders.length, 0); assert.notStrictEqual(s.ev, "ethdenver27"); });
  console.log(n + "/10 OK");
} catch (e) { console.log("FAIL " + (e && e.stack || e)); process.exit(1); }
