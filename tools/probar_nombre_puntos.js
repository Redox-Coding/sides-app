#!/usr/bin/env node
// Offline (15-dic, Redox feedback on v0.6.6): profile name changeable once (api/_names.js) and the points history in pages
// (api/_points.js summary). Runs api/me.js against an in-memory database. No network, no secrets, no Supabase.
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
process.env.SIDES_INBOX = "1";
const assert = require("assert");
const A = require("../api/_auth");
const N = require("../api/_names");
const P = require("../api/_points");
const ME = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const DB = { profiles: [], notifications: [], points_ledger: [] };
let nextId = 1;
const clone = x => JSON.parse(JSON.stringify(x));
function filt(rows, qs) {
  for (const [k, v] of qs) {
    if (["select", "order", "limit", "on_conflict"].includes(k)) continue;
    const [op, ...rest] = v.split("."), val = rest.join(".");
    rows = rows.filter(r => { const x = r[k] === undefined || r[k] === null ? null : String(r[k]);
      if (op === "eq") return x === val; if (op === "lt") return +x < +val; if (op === "is") return x === null; return true; });
  }
  return rows;
}
A.sb = async (path, init) => {
  init = init || {}; const [t, q] = path.split("?"), qs = [...new URLSearchParams(q || "")];
  const T = DB[t]; if (!T) throw new Error("table " + t); const m = init.method || "GET";
  if (m === "GET") {
    let rows = clone(filt(T, qs));
    const o = qs.find(x => x[0] === "order"), l = qs.find(x => x[0] === "limit");
    if (o && o[1] === "id.desc") rows.sort((a, b) => b.id - a.id);
    return l ? rows.slice(0, +l[1]) : rows;
  }
  if (m === "POST") { const row = Object.assign({ id: nextId++, created_at: new Date().toISOString() }, clone(init.body)); T.push(row); return clone([row]); }
  if (m === "PATCH") { const rows = filt(T, qs); for (const r of rows) Object.assign(r, clone(init.body)); return clone(rows); }
  throw new Error("method " + m);
};
A.guard = async () => {};
A.limit = async () => {};
A.verifyToken = async () => ({ sub: "wallet:Me111", wallet: "Me111" });
A.requireUser = async () => ({ profile: clone(DB.profiles.find(p => p.id === ME)), claims: { sub: "wallet:Me111", wallet: "Me111" } });
const handler = require("../api/me");
async function call(method, body, query) {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(s) { this.body = JSON.parse(s); } };
  await handler({ method, body: body || {}, query: query || {}, headers: { authorization: "Bearer test" } }, res);
  return { status: res.statusCode, body: res.body };
}

(async () => {
  // pure rule
  assert.deepStrictEqual(N.rule("user-ab12c", "Ana", false), { ok: true, record: false }); // first real name: free
  assert.deepStrictEqual(N.rule(null, "Ana", false), { ok: true, record: false });
  assert.deepStrictEqual(N.rule("Ana", "Ana B", false), { ok: true, record: true });   // the one change
  assert.strictEqual(N.rule("Ana B", "Anna", true).error, "name_locked");
  assert.strictEqual(N.rule("Ana B", "Anna", true).status, 409);
  assert.strictEqual(N.rule("Ana", "Ana", true).same, true);                            // same name: not a change
  assert.strictEqual(N.rule("Ana", "user-zzzzz", false).error, "bad_display_name");     // can't reset to an automatic name

  // through api/me.js
  DB.profiles.push({ id: ME, privy_did: "wallet:Me111", display_name: "user-k3x9q", created_at: "2026-12-01T00:00:00Z" });
  DB.notifications.push({ id: nextId++, profile_id: OTHER, kind: "info", ref: "name_change" }); // someone else's change
  let r = await call("GET");
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.name_changes_left, 1);
  r = await call("PATCH", { display_name: "Ana" });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.profile.display_name, "Ana"); assert.strictEqual(r.body.name_changes_left, 1);
  assert.strictEqual(DB.notifications.filter(n => n.profile_id === ME).length, 0);
  r = await call("PATCH", { display_name: "Ana" });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.name_changes_left, 1);
  r = await call("PATCH", { display_name: "Ana B" });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.profile.display_name, "Ana B"); assert.strictEqual(r.body.name_changes_left, 0);
  assert.strictEqual(DB.notifications.filter(n => n.profile_id === ME && n.ref === "name_change").length, 1);
  r = await call("PATCH", { display_name: "Anna" });
  assert.strictEqual(r.status, 409); assert.strictEqual(r.body.error, "name_locked"); assert.strictEqual(r.body.name_changes_left, 0);
  assert.strictEqual(DB.profiles[0].display_name, "Ana B");
  r = await call("GET");
  assert.strictEqual(r.body.name_changes_left, 0);
  r = await call("PATCH", { display_name: "<b>" });
  assert.strictEqual(r.status, 400);

  // points history pages
  assert.deepStrictEqual(P.pageOpts({}), { limit: 20, before: null });
  assert.deepStrictEqual(P.pageOpts({ limit: "500", before: "abc" }), { limit: 50, before: null });
  assert.deepStrictEqual(P.pageOpts({ limit: "0", before: "42" }), { limit: 1, before: "42" });
  for (let i = 0; i < 45; i++) DB.points_ledger.push({ id: nextId++, profile_id: ME, points: 1, reason: "sale", created_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() });
  DB.points_ledger.push({ id: nextId++, profile_id: OTHER, points: 9, reason: "sale" });
  r = await call("GET", null, { points: "1" });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.points, 45);
  assert.strictEqual(r.body.history.length, 20); assert.strictEqual(r.body.has_more, true);
  assert.ok(r.body.history[0].id > r.body.history[19].id);
  const seen = r.body.history.map(h => h.id);
  r = await call("GET", null, { points: "1", before: r.body.next_cursor });
  assert.strictEqual(r.body.history.length, 20); assert.strictEqual(r.body.has_more, true);
  seen.push(...r.body.history.map(h => h.id));
  r = await call("GET", null, { points: "1", before: r.body.next_cursor, limit: "50" });
  assert.strictEqual(r.body.history.length, 5); assert.strictEqual(r.body.has_more, false); assert.strictEqual(r.body.next_cursor, null);
  seen.push(...r.body.history.map(h => h.id));
  assert.strictEqual(new Set(seen).size, 45);
  assert.ok(r.body.history.every(h => h.points === 1));
  console.log("probar_nombre_puntos ok");
})().catch(e => { console.error(e); process.exit(1); });
