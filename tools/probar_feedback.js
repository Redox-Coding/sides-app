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

T("10-dic v2: up to 4 screenshots, voice note, type, priority, guide point and auto context are stored; 5 screenshots or a bad voice note -> 400", async () => {
  CUR_USER = { profile: { id: "u2", display_name: "redox_test" } }; LIMITS = {};
  const webm = "data:audio/webm;codecs=opus;base64," + Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 7)]).toString("base64");
  const r = res(); await F.post(req("POST", { text: "two screens", image: JPG, images: [JPG, JPG], audio: webm, kind: "bug", priority: "high", point: "offer-make",
    meta: { version: "app 253", account: "redox_test", errors: ["TypeError: x @ app.js:1"], element: { sel: "button[data-ofr]", text: "Make offer" }, voice_s: 7, shots: 3 }, screen: "market", device: {} }), r);
  if (r.statusCode !== 201) throw new Error("expected 201, got " + r.statusCode + " " + r.body);
  const row = DB.feedback.find(x => x.id === JSON.parse(r.body).id);
  if (row.kind !== "bug" || row.priority !== "high" || row.point !== "offer-make") throw new Error("type/priority/point not stored: " + JSON.stringify(row));
  if (row.extra_images.length !== 2 || !row.extra_images.every(p => STORE[p] && /-[23]\.jpg$/.test(p))) throw new Error("extra screenshots not stored: " + JSON.stringify(row.extra_images));
  if (!row.audio_path || !/\.webm$/.test(row.audio_path) || !STORE[row.audio_path]) throw new Error("voice note not stored");
  if (row.meta.element.sel !== "button[data-ofr]" || row.meta.errors.length !== 1 || row.meta.voice_s !== 7) throw new Error("meta not cleaned/stored: " + JSON.stringify(row.meta));
  const r2 = res(); await F.post(req("POST", { text: "x too many", image: JPG, images: [JPG, JPG, JPG, JPG], device: {} }), r2);
  if (r2.statusCode !== 400 || JSON.parse(r2.body).error !== "bad_image") throw new Error("5 screenshots should be refused: " + r2.body);
  const r3 = res(); await F.post(req("POST", { text: "bad audio", audio: "data:audio/webm;base64," + Buffer.from("hello world, not a webm file at all.................................................").toString("base64"), device: {} }), r3);
  if (r3.statusCode !== 400 || JSON.parse(r3.body).error !== "bad_audio") throw new Error("a fake voice note should be refused: " + r3.body);
  const r4 = res(); await F.post(req("POST", { text: "odd kind", kind: "rant", priority: "urgent", device: {} }), r4);
  const row4 = DB.feedback.find(x => x.id === JSON.parse(r4.body).id); if (row4.kind !== null || row4.priority !== null) throw new Error("unknown type/priority must be dropped");
});

T("10-dic v2: My feedback lists only my own rows (signed in) or the ids kept on this phone, with the team's status, never ip/device", async () => {
  CUR_USER = { profile: { id: "u2", display_name: "redox_test" } };
  const mineRow = DB.feedback.find(x => x.profile_id === "u2"); mineRow.state_text = "aplicado (PR #400)";
  const r = res(); await F.post(Object.assign(req("GET"), { query: { feedback: "1", mine: "1" } }), r);
  const L = JSON.parse(r.body).feedback;
  if (!L.length || L.some(f => !DB.feedback.find(x => x.id === f.id && x.profile_id === "u2"))) throw new Error("someone else's feedback listed");
  if (!L.some(f => f.state === "aplicado (PR #400)")) throw new Error("status not returned");
  if (L.some(f => "ip_hash" in f || "device" in f || "profile_id" in f)) throw new Error("private fields leaked");
  CUR_USER = null; const vis = DB.feedback.find(x => x.visitor);
  const r2 = res(); await F.post(Object.assign(req("GET"), { query: { feedback: "1", mine: "1", ids: vis.id + ",not-a-uuid" } }), r2);
  const L2 = JSON.parse(r2.body).feedback; if (L2.length !== 1 || L2[0].id !== vis.id) throw new Error("visitor ids lookup wrong: " + r2.body);
});

T("schema: every column the API writes exists in supabase/schema_v21_feedback.sql, and RLS is on", async () => {
  // 6-dic: the first run of the schema lacked client_at -> every real POST failed with db_error (mock DB accepted anything)
  const fs = require("fs"), path = require("path");
  const sql = fs.readFileSync(path.join(__dirname, "..", "supabase", "schema_v21_feedback.sql"), "utf8")
    + fs.readFileSync(path.join(__dirname, "..", "supabase", "schema_v23_feedback_v2.sql"), "utf8"); // 10-dic: point, kind, priority, meta, extra images, voice note, state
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

T("web: zoom maths: a stroke drawn at 2x lands on the right image pixel, and back again (Redox 7-dic)", async () => {
  const fs = require("fs"), path = require("path");
  const js = fs.readFileSync(path.join(__dirname, "..", "web", "feedback.js"), "utf8");
  const m = /\/\*ZOOM-MATH-BEGIN\*\/([\s\S]*?)\/\*ZOOM-MATH-END\*\//.exec(js);
  if (!m) throw new Error("zoom maths block not found in web/feedback.js");
  const ZM = new Function(m[1] + "\nreturn ZM;")();
  const near = (a, b, what) => { if (Math.abs(a[0] - b[0]) > 1e-6 || Math.abs(a[1] - b[1]) > 1e-6) throw new Error(what + ": got " + a + " expected " + b); };
  // 1000x500 picture in a 500x250 view: fit = 0.5. Zoom 2x at the centre -> 1 view px = 1 image px
  const v = { iw: 1000, ih: 500, vw: 500, vh: 250, z: 1, cx: 500, cy: 250 };
  near(ZM.toImg(v, 0, 0), [0, 0], "fit: top-left"); near(ZM.toImg(v, 500, 250), [1000, 500], "fit: bottom-right");
  ZM.zoomAt(v, 2, 250, 125);
  if (v.z !== 2 || ZM.scale(v) !== 1) throw new Error("zoom 2x: scale " + ZM.scale(v));
  near(ZM.toImg(v, 100, 50), [350, 175], "2x at centre: view (100,50)");
  // zoom 2x at a corner point keeps that point still
  const w = { iw: 1080, ih: 2338, vw: 300, vh: 400, z: 1, cx: 540, cy: 1169 };
  const before = ZM.toImg(w, 120, 90); ZM.zoomAt(w, 2, 120, 90); near(ZM.toImg(w, 120, 90), before, "zoom keeps the point under the finger");
  // round trip and pan stay inside the picture
  const p = ZM.toImg(w, 33, 77); near(ZM.toView(w, p[0], p[1]), [33, 77], "round trip");
  ZM.panBy(w, 1e6, 1e6); const tl = ZM.toImg(w, 0, 0); if (tl[0] < -1e-6 || tl[1] < -1e-6) throw new Error("pan went past the top-left edge");
  ZM.fitAll(w); ZM.clamp(w); if (w.z !== 1 || w.cx !== 540 || w.cy !== 1169) throw new Error("Fit does not go back to the whole picture");
  ZM.zoomAt(w, 1000, 0, 0); if (w.z !== ZM.MAX) throw new Error("zoom not capped"); ZM.zoomAt(w, 1e-6, 0, 0); if (w.z !== ZM.MIN) throw new Error("zoom below 1");
  const wv = { iw: 1080, ih: 675, vw: 480, vh: 300, z: 1, cx: 540, cy: 337.5 }, w1 = ZM.width(wv); wv.z = 2; if (!(ZM.width(wv) < w1) || Math.abs(ZM.width(wv) * ZM.scale(wv) - 3.5) > 1e-9) throw new Error("strokes should keep ~3.5 px on screen (thinner on the picture when zoomed in)");
  // the sent picture is the full-size export (strokes at full resolution), with undo, +/-, Fit and a move mode
  if (!/image = full\.toDataURL/.test(js) || !/function exportCanvas\(sh?\)[\s\S]{0,300}ST\.base\.width/.test(js)) throw new Error("send must use the full-size export");
  for (const id of ["fbZin", "fbZout", "fbZfit", "fbHand", "fbUndo"]) if (!js.includes('id="' + id + '"')) throw new Error("missing control #" + id);
  if (!/addEventListener\("wheel"/.test(js) || !/k: "pinch"/.test(js)) throw new Error("wheel zoom / pinch missing");
});

T("web: the bubble icon is gold (Redox 7-dic)", async () => {
  const fs = require("fs"), path = require("path");
  const js = fs.readFileSync(path.join(__dirname, "..", "web", "feedback.js"), "utf8");
  if (!/--fbgold:#f2c14e/.test(js) || !/\.fbbub\{[^}]*color:var\(--fbgold/.test(js)) throw new Error("bubble icon not gold");
  // contrast of the gold on the bar background (#1b1b1f) must be well above 4.5:1
  const L = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const cr = (L("#f2c14e") + 0.05) / (L("#1b1b1f") + 0.05); if (cr < 7) throw new Error("gold contrast " + cr.toFixed(2));
});

T("10-dic Feedback section: team list needs a session, never leaks ip/device/profile, carries track + audit", async () => {
  DB.feedback_audit = [{ id: 1, at: "2026-12-10T22:00:00Z", alerts: [{ kind: "stalled", ids: ["abcd1234"], es: "x", en: "⚠️ 1 stalled >24 h" }], info: { total: 1 } }];
  const row = DB.feedback[0]; row.track = { stage: "applied", owner: "Direction", prs: [{ n: 389, state: "merged" }], history: [{ at: "x", stage: "received", text: "y" }] };
  CUR_USER = null;
  const r0 = res(); await F.post(Object.assign(req("GET"), { query: { feedback: "1", team: "1" } }), r0);
  if (r0.statusCode !== 401) throw new Error("visitor must get 401, got " + r0.statusCode);
  CUR_USER = { profile: { id: "u9", display_name: "Vacas" } };
  const r = res(); await F.post(Object.assign(req("GET"), { query: { feedback: "1", team: "1" } }), r);
  const j = JSON.parse(r.body);
  if (r.statusCode !== 200 || !j.ok || j.feedback.length !== DB.feedback.length) throw new Error("team list: " + r.statusCode + " " + r.body.slice(0, 200));
  const s = JSON.stringify(j);
  if (/ip_hash|"device"|profile_id|"meta"|image_path|audio_path/.test(s)) throw new Error("team list leaks private fields");
  const f = j.feedback.find(x => x.id === row.id);
  if (!f.track || f.track.stage !== "applied" || f.track.prs[0].n !== 389) throw new Error("track missing");
  if (!j.audit || j.audit.alerts[0].kind !== "stalled") throw new Error("audit missing");
  const withImg = DB.feedback.find(x => x.image_path);
  const r2 = res(); await F.post(Object.assign(req("GET"), { query: { feedback: "1", team: "1", img: withImg.id, n: "0" } }), r2);
  if (r2.statusCode !== 200 || !/^data:image\/(jpeg|png);base64,/.test(JSON.parse(r2.body).image)) throw new Error("team image: " + r2.statusCode);
  const r3 = res(); let code = 0; try { await F.post(Object.assign(req("GET"), { query: { feedback: "1", team: "1", img: "nope" } }), r3); } catch (e) { code = e.code; }
  if (code !== 400 && r3.statusCode !== 400) throw new Error("bad id must be 400");
  process.env.SIDES_FEEDBACK = ""; const r4 = res(); await F.post(Object.assign(req("GET"), { query: { feedback: "1", team: "1" } }), r4); process.env.SIDES_FEEDBACK = "1";
  if (r4.statusCode !== 404) throw new Error("main app (no SIDES_FEEDBACK) must answer 404, got " + r4.statusCode);
  CUR_USER = null;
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
