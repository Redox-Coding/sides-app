// Offline test of in-app feedback (6-dic-2026, Redox "como en el juego Hookthrone"; api/_feedback.js, web/feedback.js):
// anti-spam limits, image validation (reused "qr" bucket, path prefix "feedback/"), visitor vs signed-in, admin list/image/status.
// No network, no secrets, no Supabase. Usage: node tools/probar_feedback.js
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
process.env.SIDES_FEEDBACK = "1";
const crypto = require("crypto");
const A = require("../api/_auth");
const DB = { feedback: [] };
const clone = x => JSON.parse(JSON.stringify(x));
function filt(rows, qs) {
  for (const [k, v] of qs) {
    if (["select", "order", "limit"].includes(k)) continue;
    const [op, ...rest] = v.split("."), val = rest.join(".");
    rows = rows.filter(r => { const x = r[k] === undefined || r[k] === null ? null : String(r[k]);
      if (op === "eq") return x === val; if (op === "in") return val.replace(/^\(|\)$/g, "").split(",").includes(x); return true; });
  }
  return rows;
}
A.sb = async (path, init) => {
  init = init || {}; const [t, q] = path.split("?"), qs = [...new URLSearchParams(q || "")];
  const T = DB[t]; if (!T) throw new Error("table " + t); const m = init.method || "GET";
  if (m === "GET") return clone(filt(T, qs));
  if (m === "POST") { const row = Object.assign({ id: crypto.randomUUID(), created_at: new Date().toISOString(), status: "new" }, clone(init.body)); T.push(row); return clone([row]); }
  if (m === "PATCH") { const rows = filt(T, qs); for (const r of rows) Object.assign(r, clone(init.body)); return clone(rows); }
  throw new Error("method " + m);
};
let GUARD_CALLS = 0, LIMITS = {};
A.guard = async () => { GUARD_CALLS++; };
A.limit = async (key, max) => { LIMITS[key] = (LIMITS[key] || 0) + 1; if (LIMITS[key] > max) { const e = new Error("rate_limited"); e.code = 429; throw e; } };
A.optionalUser = async () => CUR_USER;
let CUR_USER = null;
const STORE = {}; // fake "qr" bucket contents, keyed by path
global.fetch = async (url, init) => {
  init = init || {};
  if (init.method === "POST" && /\/storage\/v1\/object\/qr\//.test(url)) { const p = decodeURIComponent(url.split("/object/qr/")[1]); STORE[p] = { buf: init.body, mime: init.headers["content-type"] }; return { ok: true }; }
  if (init.method === "DELETE" && /\/storage\/v1\/object\/qr\//.test(url)) { const p = decodeURIComponent(url.split("/object/qr/")[1]); delete STORE[p]; return { ok: true }; }
  if ((!init.method || init.method === "GET") && /\/storage\/v1\/object\/qr\//.test(url)) { const p = decodeURIComponent(url.split("/object/qr/")[1]); const f = STORE[p]; if (!f) return { ok: false, status: 404 };
    return { ok: true, headers: { get: () => f.mime }, arrayBuffer: async () => f.buf.buffer ? f.buf : Buffer.from(f.buf) }; }
  throw new Error("unexpected fetch " + url);
};
const F = require("../api/_feedback");
function res() { return { statusCode: 200, body: "", setHeader() {}, end(b) { this.body = b; } }; }
function req(method, body, headers) { return { method, body: body || {}, headers: Object.assign({ "x-real-ip": "1.1.1.1" }, headers || {}) }; }
const JPG1PX = Buffer.from("/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMDAwMDAwQEBAQFBQUGBgYHBwcICAgKCgoLCwwMDA0NDQ4ODg8PDxAQEBESEhMTFBQVFRYWGBgZGRoaHBwdHR4eICAhISMjJCQlJScnKCgpKSssLC0tLy8wMDI0NDY2ODg6Ojw8Pj5AQEJCRERGRkhISkpMTE5OUFBSUlRUVlZYWFpaXFxeXmBgYmJkZGZmaGhqamxsbm5wcHJydHR2dnh4enp8fH5+gICCgoSEhoaIiIqKjIyOjpCQkpKUlJaWmJiampqcnKCgpKSoqKysrq6wsLKytLS2tri4urq8vL6+wMDCwsTExsbIyMrKzMzOztDQ0tLU1NbW2NjY2tjc3NyA//EABQBAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL+KKKK//9k=", "base64");
const JPG = "data:image/jpeg;base64," + JPG1PX.toString("base64");

const cases = []; const T = (n, f) => cases.push([n, f]);

T("visitor sends text-only feedback -> stored, visitor=true", async () => {
  CUR_USER = null;
  const r = res(); await F.post(req("POST", { text: "the buy button overlaps the price on iPhone SE", screen: "market", url: "https://sides-preview.vercel.app/#market", device: { ua: "iPhoneTest", w: 375, h: 667 } }), r);
  if (r.statusCode !== 201) throw new Error("expected 201, got " + r.statusCode + " " + r.body);
  const row = DB.feedback[DB.feedback.length - 1];
  if (!row.visitor || row.user_name !== "visitor") throw new Error("visitor row wrong: " + JSON.stringify(row));
  if (row.screen !== "market" || !row.body.includes("overlaps")) throw new Error("fields not saved: " + JSON.stringify(row));
});

T("signed-in user sends feedback with screenshot -> stored, image uploaded to qr/feedback/", async () => {
  CUR_USER = { profile: { id: "u1", display_name: "alex_test" } };
  const r = res(); await F.post(req("POST", { text: "", marked: true, image: JPG, screen: "sell", url: "https://x/", device: {} }), r);
  if (r.statusCode !== 201) throw new Error("expected 201, got " + r.statusCode + " " + r.body);
  const row = DB.feedback.find(x => x.id === JSON.parse(r.body).id);
  if (row.visitor || row.user_name !== "alex_test") throw new Error("signed-in row wrong: " + JSON.stringify(row));
  if (!row.image_path || !row.image_path.startsWith("feedback/")) throw new Error("image_path not prefixed: " + row.image_path);
  if (!STORE[row.image_path]) throw new Error("image not actually stored");
});

T("empty text + no screenshot -> 400 empty_feedback, nothing stored", async () => {
  CUR_USER = null; const before = DB.feedback.length;
  const r = res(); await F.post(req("POST", { text: "  ", screen: "market", device: {} }), r);
  if (r.statusCode !== 400 || JSON.parse(r.body).error !== "empty_feedback") throw new Error("expected empty_feedback, got " + r.body);
  if (DB.feedback.length !== before) throw new Error("a row was stored on an empty feedback");
});

T("bad image (not jpeg/png magic bytes) -> 400 bad_image", async () => {
  CUR_USER = null;
  const fake = "data:image/jpeg;base64," + Buffer.from("not a real jpeg").toString("base64");
  const r = res(); await F.post(req("POST", { text: "ok", image: fake, screen: "market", device: {} }), r);
  if (r.statusCode !== 400 || JSON.parse(r.body).error !== "bad_image") throw new Error("expected bad_image, got " + r.body);
});

T("GET method -> 405", async () => {
  const r = res(); await F.post(req("GET"), r);
  if (r.statusCode !== 405) throw new Error("expected 405, got " + r.statusCode);
});

T("per-IP rate limit (6/10min, A.guard) trips -> later sends rejected with their real error, not swallowed", async () => {
  CUR_USER = null; LIMITS = {};
  let saw429 = false;
  const origGuard = A.guard; A.guard = async () => { const e = new Error("rate_limited"); e.code = 429; throw e; };
  try { const r = res(); await F.post(req("POST", { text: "spam?", screen: "market", device: {} }), r).catch(e => { saw429 = e.code === 429; });
    // post() doesn't catch guard's throw itself: callers (api/social.js) wrap it in their try/catch -> A.fail
  } finally { A.guard = origGuard; }
  if (!saw429) throw new Error("A.guard rejection did not propagate out of post()");
});

T("per-account limit (20/h): 21st feedback from the same signed-in user is rejected", async () => {
  CUR_USER = { profile: { id: "u2", display_name: "heavy_user" } }; LIMITS = {};
  let rejected = 0;
  for (let i = 0; i < 21; i++) {
    const r = res();
    try { await F.post(req("POST", { text: "msg " + i, screen: "market", device: {} }), r); if (r.statusCode !== 201) rejected++; }
    catch (e) { if (e.code === 429) rejected++; else throw e; }
  }
  if (rejected < 1) throw new Error("21 feedbacks from one user, none rate-limited");
});

T("admin: list defaults to status=new, image can be fetched back, status can be marked done", async () => {
  CUR_USER = null; const r = res(); await F.post(req("POST", { text: "admin flow check", image: JPG, marked: true, screen: "market", device: {} }), r);
  const id = JSON.parse(r.body).id;
  const list = await F.adminList({ query: {} });
  const row = list.find(x => x.id === id);
  if (!row) throw new Error("new feedback not in default (status=new) admin list");
  if (row.image_path !== undefined) throw new Error("adminList leaked image_path (should be has_image only)");
  if (!row.has_image) throw new Error("has_image should be true");
  const img = await F.adminImage({ query: { id } });
  if (!img.startsWith("data:image/jpeg;base64,")) throw new Error("adminImage did not return the jpeg: " + img.slice(0, 40));
  await F.adminStatus({ id, status: "done" });
  const list2 = await F.adminList({ query: {} });
  if (list2.some(x => x.id === id)) throw new Error("done feedback still shows under status=new");
  const listAll = await F.adminList({ query: { status: "all" } });
  if (!listAll.some(x => x.id === id)) throw new Error("done feedback missing from status=all");
});

T("off (SIDES_FEEDBACK unset) -> 404 everywhere, main app untouched", async () => {
  const prev = process.env.SIDES_FEEDBACK; delete process.env.SIDES_FEEDBACK;
  try {
    const r = res(); await F.post(req("POST", { text: "x" }), r);
    if (r.statusCode !== 404) throw new Error("post() should 404 when off, got " + r.statusCode);
    let threw = false; try { await F.adminList({ query: {} }); } catch (e) { threw = e.code === 404; }
    if (!threw) throw new Error("adminList() should throw not_found when off");
  } finally { process.env.SIDES_FEEDBACK = prev; }
});

T("schema: every column the API writes exists in supabase/schema_v21_feedback.sql, and RLS is on", async () => {
  // 6-dic: the first run of the schema lacked client_at -> every real POST failed with db_error (mock DB accepted anything)
  const fs = require("fs"), path = require("path");
  const sql = fs.readFileSync(path.join(__dirname, "..", "supabase", "schema_v21_feedback.sql"), "utf8");
  const m = /create table if not exists public\.feedback \(([\s\S]*?)\n\);/.exec(sql); if (!m) throw new Error("create table not found");
  const cols = new Set(m[1].split("\n").map(l => (/^\s*([a-z_]+)\s+[a-z]/.exec(l) || [])[1]).filter(Boolean));
  for (const a of sql.matchAll(/add column if not exists ([a-z_]+)/g)) cols.add(a[1]);
  CUR_USER = { profile: { id: "u-schema", display_name: "schema" } };
  const r = res(); await F.post(req("POST", { text: "schema check", image: JPG, marked: true, screen: "s", url: "https://x/", device: { w: 1 }, client_at: new Date().toISOString() }, { "x-real-ip": "9.9.9.9" }), r);
  if (r.statusCode !== 201) throw new Error("expected 201, got " + r.statusCode + " " + r.body);
  const row = DB.feedback[DB.feedback.length - 1];
  const missing = Object.keys(row).filter(k => !cols.has(k));
  if (missing.length) throw new Error("API writes columns missing from the schema: " + missing.join(", "));
  if (!/alter table public\.feedback enable row level security/.test(sql)) throw new Error("RLS not enabled on public.feedback");
});

T("web: the only way in is the speech bubble in the top bar (no floating tab) and the screenshot leaves it out", async () => {
  // 7-dic (Redox): feedback = speech-bubble icon in the top bar on every screen; the right-edge "Feedback" tab is gone
  const fs = require("fs"), path = require("path");
  const js = fs.readFileSync(path.join(__dirname, "..", "web", "feedback.js"), "utf8");
  const html = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");
  if (/\.fbtab\s*\{|className\s*=\s*"fbtab"/.test(js)) throw new Error("the floating Feedback tab is still there");
  if (!/getElementById\("acctBtn"\)[\s\S]{0,1500}insertBefore\(b, before\)/.test(js)) throw new Error("the bubble is not mounted in the top bar next to the account button");
  if (!/class="i-fb"/.test(js) || !/\.i-fb\{--m:/.test(js)) throw new Error("the bubble must be an i-* SVG icon like the rest");
  if (!/el\.id === "fbRoot"/.test(js) || !/getElementById\("fbBtn"\); if \(fb\) fb\.style\.setProperty\("visibility", "hidden"/.test(js)) throw new Error("the screenshot must leave out the bubble (keeping its place) and the dialog");
  if (!/What should change\?/.test(js)) throw new Error("text box must ask: What should change?");
  if (!/onclone:[\s\S]{0,600}fixClone/.test(js)) throw new Error("screenshot fixes (mask icons, gradient text) not applied");
  if (!/body:has\(\.modal\.on:not\(\.lite\)\) nav\.top\{z-index:1001/.test(js)) throw new Error("bubble must stay reachable above open sheets");
  if (!/body:has\(\.modal\.on:not\(\.lite\)\) \.modal\{top:var\(--fbnav/.test(js)) throw new Error("an open sheet must start below the top bar (its title/close hid under the raised bar)");
  if (!/<nav class="top"[\s\S]*?<span id="acctBtn"><\/span>/.test(html)) throw new Error("top bar without #acctBtn: the bubble has nowhere to go");
  if (!/feedback\.js\?v=\d+/.test(html)) throw new Error("feedback.js not loaded");
});

(async () => {
  let ok = 0, fail = 0;
  for (const [name, fn] of cases) {
    try { await fn(); console.log("OK   · " + name); ok++; }
    catch (e) { console.error("FAIL · " + name + " -> " + (e && e.message || e)); fail++; }
  }
  console.log(ok + " ok, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})();
