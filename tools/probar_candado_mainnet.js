#!/usr/bin/env node
// Offline (23-dic, issue #103): real-money escrow needs the program id in the code (api/_net.js APPROVED_MAINNET_PROGRAMS), not only
// in Vercel. No network, no secrets.
const assert = require("assert");
for (const k of Object.keys(process.env)) if (/^(SIDES_|HELIUS)/.test(k)) delete process.env[k];
const N = require("../api/_net");
const MAIN_ID = "D6xpwqfm3hgZ6ZKNy5BqiLN4Co4LACB5bPYZcvtEKFk5", list = N.APPROVED_MAINNET_PROGRAMS;
const withEnv = (e, f) => { Object.assign(process.env, e); try { return f(); } finally { for (const k of Object.keys(e)) delete process.env[k]; } };
const MAIN = { SIDES_NETWORK: "mainnet", HELIUS_API_KEY: "test" };
let n = 0; const t = (name, f) => { f(); n++; console.log("PASS " + name); };
try {
  t("test app: as before, escrow on with the default devnet program", () => { const x = N.net(); assert.strictEqual(x.network, "devnet"); assert.strictEqual(x.escrow, true); assert.strictEqual(N.publicNet().program_id, N.DEVNET_PROGRAM); });
  t("test app: its own program id needs no approval", () => withEnv({ SIDES_PROGRAM_ID: MAIN_ID }, () => assert.strictEqual(N.net().escrow, true)));
  t("main app without a program: Coming soon", () => withEnv(MAIN, () => assert.strictEqual(N.net().escrow, false)));
  t("main app with SIDES_PROGRAM_ID set in Vercel but not approved in the code: still Coming soon, no id published", () => withEnv(Object.assign({ SIDES_PROGRAM_ID: MAIN_ID }, MAIN), () => {
    if (list.includes(MAIN_ID)) return; // once both sides approve it this case is the next one
    assert.strictEqual(N.net().escrow, false); assert.strictEqual(N.publicNet().escrow, false); assert.strictEqual(N.publicNet().program_id, null);
  }));
  t("the devnet program is never approved for the main app", () => { assert(!list.includes(N.DEVNET_PROGRAM)); withEnv(Object.assign({ SIDES_PROGRAM_ID: N.DEVNET_PROGRAM }, MAIN), () => assert.strictEqual(N.net().escrow, false)); });
  t("approved: only that id turns it on, and SIDES_ESCROW_ENABLED=0 still switches it off", () => {
    N.APPROVED_MAINNET_PROGRAMS = [MAIN_ID];
    withEnv(Object.assign({ SIDES_PROGRAM_ID: MAIN_ID }, MAIN), () => { assert.strictEqual(N.net().escrow, true); withEnv({ SIDES_ESCROW_ENABLED: "0" }, () => assert.strictEqual(N.net().escrow, false)); });
    withEnv(Object.assign({ SIDES_PROGRAM_ID: "11111111111111111111111111111111" }, MAIN), () => assert.strictEqual(N.net().escrow, false));
    N.APPROVED_MAINNET_PROGRAMS = list;
  });
  t("the list can't be changed at run time by mistake", () => assert(Object.isFrozen(list)));
  console.log(n + "/7 OK");
} catch (e) { console.log("FAIL " + (e && e.stack || e)); process.exit(1); }
