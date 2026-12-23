#!/usr/bin/env node
// Offline (23-dic, Redox review of #585): an email / Luma account is linked only with the 6-digit code sent to it (api/_link.js).
// Runs api/me.js against an in-memory database and a fake mailbox. No network, no secrets, no Supabase, no email leaves.
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off"; const CRON = process.env.CRON_SECRET = "c".repeat(16);
delete process.env.SIDES_LINK_CODES;
const assert = require("assert");
const fs = require("fs"), path = require("path");
const A = require("../api/_auth");
const M = require("../api/_codemail");
const L = require("../api/_link");
const ANA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", BOB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", EVE = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const DB = { profiles: [], link_codes: [], notifications: [] };
let V31 = true, WHO = ANA, SENT = [], MAILFAIL = false;
const clone = x => JSON.parse(JSON.stringify(x));
const filt = (rows, qs) => { for (const [k, v] of qs) { if (["select", "limit", "on_conflict"].includes(k)) continue; const m = /^(eq|lt)\.(.*)$/.exec(v); if (!m) throw new Error("op " + v); rows = rows.filter(r => m[1] === "eq" ? String(r[k]) === m[2] : Date.parse(r[k]) < Date.parse(m[2])); } return rows; };
const wallet = p => /^wallet:/.test(p.privy_did);
A.sb = async (q0, init) => {
  init = init || {}; const [t, q] = q0.split("?"), qs = [...new URLSearchParams(q || "")], m = init.method || "GET";
  if (!V31 && (t === "link_codes" || /luma_email/.test(q || "") || (init.body && "luma_email" in init.body))) throw A.err("db_error", 502);
  const T = DB[t]; if (!T) throw new Error("table " + t);
  await new Promise(r => setImmediate(r)); // requests interleave, as on the real database
  if (m === "GET") return clone(filt(T, qs));
  if (m === "POST") { const i = T.findIndex(r => r.profile_id === init.body.profile_id); if (i >= 0) T[i] = Object.assign(T[i], clone(init.body)); else T.push(clone(init.body)); return null; }
  if (m === "DELETE") { const rows = filt(T, qs); for (const r of rows) T.splice(T.indexOf(r), 1); return clone(rows); }
  if (m === "PATCH") {
    const rows = filt(T, qs), b = init.body;
    if (t === "profiles") for (const r of rows) for (const x of T) if (x !== r && ((b.luma_email && x.luma_email === b.luma_email) || (b.email && wallet(r) && wallet(x) && x.email === b.email))) throw A.err("conflict", 409);
    for (const r of rows) Object.assign(r, clone(b)); return clone(rows);
  }
  throw new Error("method " + m);
};
A.guard = async () => {}; A.limit = async () => {};
const prof = () => DB.profiles.find(p => p.id === WHO), claims = () => ({ sub: prof().privy_did, wallet: wallet(prof()) ? "W" : undefined });
A.verifyToken = async () => claims();
A.requireUser = async () => ({ profile: clone(prof()), claims: claims() });
A.privyUser = async () => ({}); A.summarize = () => ({ wallet_kind: "embedded" }); A.upsertProfile = async () => clone(prof());
const handler = require("../api/me");
async function call(method, body, who) {
  WHO = who || ANA; const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(s) { this.body = JSON.parse(s); } };
  await handler({ method, body: body || {}, query: {}, headers: { authorization: "Bearer test" } }, res);
  return { status: res.statusCode, body: res.body, headers: res.headers };
}
let SWEEP; require("../api/_escrow_sweep").sweep = o => SWEEP(o); // the payouts have their own tests (probar_primero_paga)
const orders = require("../api/orders");
async function sweep(key, dry) {
  const res = { setHeader() {}, end(s) { this.body = JSON.parse(s); } };
  await orders({ method: "GET", query: Object.assign({ action: "sweep" }, dry ? { dry } : {}), headers: { authorization: "Bearer " + key } }, res);
  return { status: res.statusCode, body: res.body };
}
const link = (v, who) => call("POST", Object.assign({ action: "link" }, v), who), confirm = (code, who) => call("POST", { action: "link_confirm", code }, who);
const lastCode = () => /is (\d{6})\./.exec(SENT[SENT.length - 1].text)[1], wrong = c => String((+c + 1) % 1e6).padStart(6, "0");
const is = (r, status, error) => { assert.strictEqual(r.status, status, JSON.stringify(r.body)); if (error) assert.strictEqual(r.body.error, error); };
function reset() {
  DB.profiles = [{ id: ANA, privy_did: "wallet:Ana", email: null, luma_email: null }, { id: BOB, privy_did: "wallet:Bob", email: null, luma_email: null }, { id: EVE, privy_did: "did:privy:eve", email: "eve@login.com", luma_email: null }];
  DB.link_codes = []; DB.notifications = []; SENT = []; MAILFAIL = false; V31 = true; process.env.SIDES_LINK_CODES = "1"; SWEEP = async () => ({ ok: true });
  M.use(async m => { if (MAILFAIL) throw new Error("smtp"); SENT.push(m); });
}
const age = ms => { for (const c of DB.link_codes) { c.sent_at = new Date(Date.parse(c.sent_at) - ms).toISOString(); c.expires_at = new Date(Date.parse(c.expires_at) - ms).toISOString(); } };
const both = e => ({ email: e, luma_email: e });
const T = [];
const t = (n, f) => T.push([n, f]);

t("off by default: no variable or no mailbox -> 503, nothing stored; GET and unlink still work", async () => {
  delete process.env.SIDES_LINK_CODES; is(await link(both("me@example.com")), 503, "link_code_off");
  process.env.SIDES_LINK_CODES = "1"; M.use(null); is(await link(both("me@example.com")), 503, "link_code_off");
  assert.strictEqual(DB.link_codes.length, 0); prof().luma_email = "old@example.com";
  is(await call("GET"), 200); const r = await link({ luma_email: "" }); is(r, 200); assert.strictEqual(r.body.linked.luma_email, null);
});
t("typing an address saves nothing; the code does", async () => {
  const r = await link(both(" Me@Example.com ")); is(r, 200);
  assert.strictEqual(r.body.pending.address, "me@example.com"); assert.strictEqual(r.body.linked, undefined); assert.strictEqual(prof().email, null); assert.strictEqual(prof().luma_email, null);
  assert.strictEqual(SENT.length, 1); assert.strictEqual(SENT[0].to, "me@example.com");
  assert(!JSON.stringify(r.body).includes(lastCode()), "the answer carries the code"); assert(!JSON.stringify(DB.link_codes).includes(lastCode()), "the code is stored in clear");
  const c = await confirm(lastCode().replace(/(...)/, "$1 ")); is(c, 200);
  assert.deepStrictEqual(c.body.linked, { email: "me@example.com", luma_email: "me@example.com" });
  assert.deepStrictEqual((await call("GET")).body.linked, { email: "me@example.com", luma_email: "me@example.com" });
});
t("a code works once", async () => { await link(both("me@example.com")); const c = lastCode(); is(await confirm(c), 200); is(await confirm(c), 410, "code_expired"); });
t("it expires after 10 minutes", async () => { await link(both("me@example.com")); age(L.TTL_MS + 1000); is(await confirm(lastCode()), 410, "code_expired"); assert.strictEqual(prof().luma_email, null); });
t("5 attempts, then not even the right code", async () => {
  await link(both("me@example.com")); const c = lastCode();
  for (let i = 0; i < 4; i++) is(await confirm(wrong(c)), 400, "wrong_code");
  is(await confirm(wrong(c)), 429, "too_many_attempts"); is(await confirm(c), 429, "too_many_attempts"); assert.strictEqual(prof().luma_email, null);
});
t("40 guesses in parallel don't get more than 5 attempts", async () => {
  await link(both("me@example.com")); const c = lastCode(), rs = await Promise.all(Array.from({ length: 40 }, () => confirm(wrong(c))));
  const looked = rs.filter(r => ["wrong_code"].includes(r.body.error) || (r.body.error === "too_many_attempts")).length; assert(looked >= 1);
  assert(rs.filter(r => r.body.error === "wrong_code").length <= 4); assert(DB.link_codes[0].attempts <= 5);
});
t("malformed codes are refused without using an attempt", async () => { await link(both("me@example.com")); for (const c of ["", "12345", "1234567", "abcdef", null]) is(await confirm(c), 400, "bad_code"); assert.strictEqual(DB.link_codes[0].attempts, 0); });
t("60 s between codes; a new one replaces the old one", async () => {
  await link(both("me@example.com")); const c1 = lastCode(), r = await link(both("other@example.com")); is(r, 429, "code_just_sent"); assert(+r.headers["retry-after"] > 0 && +r.headers["retry-after"] <= 60);
  age(L.RESEND_MS + 1000); is(await link(both("other@example.com")), 200); const c2 = lastCode(); if (c1 !== c2) is(await confirm(c1), 400, "wrong_code");
  is(await confirm(c2), 200); assert.strictEqual(prof().luma_email, "other@example.com"); assert.strictEqual(DB.link_codes.length, 0);
});
t("a code is only good for the profile that asked for it", async () => { await link(both("me@example.com"), ANA); is(await confirm(lastCode(), BOB), 410, "code_expired"); });
t("one profile per address: said only after proving the inbox is yours", async () => {
  await link(both("me@example.com"), ANA); is(await confirm(lastCode(), ANA), 200);
  is(await link(both("me@example.com"), BOB), 200); is(await confirm(lastCode(), BOB), 409, "email_taken"); WHO = BOB; assert.strictEqual(prof().luma_email, null);
});
t("one address per profile: two different ones are refused; a new one replaces the old one in both fields", async () => {
  is(await link({ email: "a@example.com", luma_email: "b@example.com" }), 400, "one_address");
  await link(both("a@example.com")); await confirm(lastCode()); is(await link({ luma_email: "b@example.com" }), 200);
  assert.strictEqual(prof().luma_email, "a@example.com"); await confirm(lastCode()); assert.deepStrictEqual([prof().email, prof().luma_email], ["b@example.com", "b@example.com"]);
});
t("Privy account: its login email can't be changed here, its Luma email can", async () => {
  is(await link({ email: "x@example.com" }, EVE), 400, "email_from_login"); is(await link({ luma_email: "x@example.com" }, EVE), 200); is(await confirm(lastCode(), EVE), 200);
  assert.deepStrictEqual([prof().email, prof().luma_email], ["eve@login.com", "x@example.com"]);
});
t("already linked: no new code", async () => { await link(both("me@example.com")); await confirm(lastCode()); const n = SENT.length, r = await link(both("me@example.com")); is(r, 200); assert.strictEqual(r.body.linked.email, "me@example.com"); assert.strictEqual(SENT.length, n); });
t("unlinking needs no code and drops the one waiting", async () => { await link(both("me@example.com")); const c = lastCode(); is(await link({ email: null, luma_email: "" }), 200); is(await confirm(c), 410, "code_expired"); });
t("the email didn't leave -> 502 and you can ask again at once", async () => { MAILFAIL = true; is(await link(both("me@example.com")), 502, "code_not_sent"); MAILFAIL = false; is(await link(both("me@example.com")), 200); });
t("bad input", async () => { is(await link({}), 400, "nothing_to_link"); for (const v of ["bad", 5, {}, ["a@example.com"], "t-1@custody.dentro.test"]) is(await link({ luma_email: v }), 400, "bad_email"); assert.strictEqual(SENT.length, 0); });
t("database without schema_v31: 503 on link, GET /api/me as before", async () => { V31 = false; is(await link(both("me@example.com")), 503, "luma_link_unavailable"); is(await confirm("123456"), 503, "luma_link_unavailable"); const g = await call("GET"); is(g, 200); assert.deepStrictEqual(g.body.linked, { email: null, luma_email: null }); });
t("a code nobody used: the sweep deletes it, address included, once it expires; one still alive is kept and works", async () => {
  await link(both("me@example.com"), ANA); age(L.TTL_MS + 1000); await link({ luma_email: "eve.luma@example.com" }, EVE); const c = lastCode();
  is(await sweep("wrong"), 401); is(await sweep(CRON, "1"), 200); assert.strictEqual(DB.link_codes.length, 2, "without the key, or in a dry run, nothing is deleted");
  is(await sweep(CRON), 200); assert.deepStrictEqual(DB.link_codes.map(x => x.profile_id), [EVE]); assert(!JSON.stringify(DB).includes("me@example.com"), "the address is still stored");
  is(await confirm(c, EVE), 200); assert.strictEqual(prof().luma_email, "eve.luma@example.com"); is(await confirm("123456", ANA), 410, "code_expired");
});
t("the clean-up and the payouts don't depend on each other", async () => {
  V31 = false; is(await sweep(CRON), 200); V31 = true;
  await link(both("me@example.com")); age(L.TTL_MS + 1000); SWEEP = async () => { throw A.err("rpc_down", 502); }; is(await sweep(CRON), 502, "rpc_down"); assert.strictEqual(DB.link_codes.length, 0);
});
t("the migration number is free and unique", async () => { const n = fs.readdirSync(path.join(__dirname, "../supabase")).filter(f => /^schema_v31_/.test(f)); assert.deepStrictEqual(n, ["schema_v31_profile_link.sql"]); });

(async () => {
  let fail = 0;
  for (const [n, f] of T) { reset(); WHO = ANA; try { await f(); console.log("PASS " + n); } catch (e) { fail++; console.log("FAIL " + n + " · " + String(e && e.stack || e).split("\n").slice(0, 4).join(" | ")); } }
  console.log((T.length - fail) + "/" + T.length + " OK"); process.exit(fail ? 1 : 0);
})();
