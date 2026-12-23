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
  console.log(n + "/7 OK");
} catch (e) { console.log("FAIL " + (e && e.stack || e)); process.exit(1); }
