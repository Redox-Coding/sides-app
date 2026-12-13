// In-app feedback (Redox 6-dic): screenshot + comment from the "Feedback" tab of the web app (web/feedback.js).
// Not an endpoint (leading "_"): POST /api/feedback is a rewrite to /api/social?feedback=1 (Hobby plan: 12 functions max),
// and the admin views live in api/admin.js (view=feedback, view=feedback_img, action feedback_status).
// Opt-in per app: SIDES_FEEDBACK=1 (test app). Without it everything here answers 404, so the main app is untouched.
// Table "feedback" + private bucket "feedback": supabase/schema_v21_feedback.sql (TEST database only).
// Telegram: the server never holds a bot token. A job on Dentro's server (tools/avisar_feedback_telegram.py) picks rows with
// notified_at null and posts them with the picture to the Dentro group, then sets notified_at.
const crypto = require("crypto");
const A = require("./_auth");
const { send } = require("./_helius");
const BUCKET = "qr"; // reuses the existing private bucket (no new bucket to create); path prefix "feedback/"
const MAX_IMG = 1.5e6;        // bytes after base64 decoding
const MAX_EXTRA = 3;          // 10-dic: up to 4 screenshots per feedback (the first one + 3)
const MAX_AUDIO = 4.5e5;      // 10-dic: voice note, about 60 s at 24 kbps
const AUDIO_EXT = { webm: "webm", ogg: "ogg", mp4: "m4a", "x-m4a": "m4a", aac: "m4a", mpeg: "mp3" };
const on = () => String(process.env.SIDES_FEEDBACK || "") === "1";
const storage = p => process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/" + BUCKET + "/" + String(p).split("/").map(encodeURIComponent).join("/");
const skey = () => process.env.SUPABASE_SERVICE_ROLE_KEY;

// data:image/jpeg|png;base64,... -> {buf, mime, ext} or null (magic bytes checked, size capped)
function parseImage(v) {
  if (v === undefined || v === null || v === "") return { none: true };
  if (typeof v !== "string" || v.length > 2.2e6) return null;
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(v);
  if (!m) return null;
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length || buf.length > MAX_IMG) return null;
  const jpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff, png = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (m[1] === "jpeg" ? !jpg : !png) return null;
  return { buf, mime: "image/" + m[1], ext: m[1] === "jpeg" ? "jpg" : "png" };
}
// data:audio/webm;codecs=opus;base64,... -> {buf, mime, ext} | {none} | null (container magic checked, size capped)
function parseAudio(v) {
  if (v === undefined || v === null || v === "") return { none: true };
  if (typeof v !== "string" || v.length > 7e5) return null;
  const m = /^data:audio\/(webm|ogg|mp4|x-m4a|aac|mpeg)(?:;codecs=[a-z0-9.,\s"-]+)?;base64,([A-Za-z0-9+/=]+)$/i.exec(v);
  if (!m) return null;
  const buf = Buffer.from(m[2], "base64"), t = m[1].toLowerCase();
  if (buf.length < 64 || buf.length > MAX_AUDIO) return null;
  const webm = buf.readUInt32BE(0) === 0x1a45dfa3, ogg = buf.slice(0, 4).toString("latin1") === "OggS", mp4 = buf.slice(4, 8).toString("latin1") === "ftyp";
  if (!(webm || ogg || mp4 || t === "mpeg" || t === "aac")) return null;
  return { buf, mime: "audio/" + (t === "x-m4a" ? "mp4" : t), ext: AUDIO_EXT[t] || "webm" };
}
const KINDS = ["bug", "idea", "text"], PRIOS = ["low", "normal", "high"];
// what the app attaches by itself (web/feedback.js): app version, account label, last errors, the element pointed at, voice length
function cleanMeta(m) {
  m = m && typeof m === "object" && !Array.isArray(m) ? m : {};
  const t = (v, n) => (A.text(v, 0, n) || "").replace(/[\u0000-\u001f]/g, " ");
  const out = { version: t(m.version, 200), account: t(m.account, 80), errors: (Array.isArray(m.errors) ? m.errors : []).slice(-5).map(x => t(x, 200)).filter(Boolean) };
  if (m.element && typeof m.element === "object") out.element = { sel: t(m.element.sel, 200), text: t(m.element.text, 120) };
  const n = Number(m.voice_s); if (Number.isFinite(n) && n > 0 && n <= 120) out.voice_s = Math.round(n);
  const s = Number(m.shots); if (Number.isFinite(s) && s >= 0 && s <= 4) out.shots = s;
  return out;
}
const put = async (path, buf, mime) => {
  let r; try { r = await fetch(storage(path), { method: "POST", headers: { apikey: skey(), authorization: "Bearer " + skey(), "content-type": mime, "x-upsert": "false" }, body: buf }); }
  catch (_) { throw A.err("storage_unreachable", 502); }
  if (!r.ok) throw A.err("storage_error", 502);
};
const del = p => fetch(storage(p), { method: "DELETE", headers: { apikey: skey(), authorization: "Bearer " + skey() } }).catch(() => {});
function cleanDevice(d) {
  d = d && typeof d === "object" && !Array.isArray(d) ? d : {};
  const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : null; };
  return { ua: A.text(d.ua, 0, 300) || "", w: num(d.w, 0, 10000), h: num(d.h, 0, 10000), dpr: num(d.dpr, 0, 10), touch: d.touch === true, standalone: d.standalone === true,
    lang: (A.text(d.lang, 0, 20) || "").replace(/[^A-Za-z0-9-]/g, ""), tz: (A.text(d.tz, 0, 60) || "").replace(/[^A-Za-z0-9_/+-]/g, "") };
}
function cleanUrl(v) {
  const s = A.text(v, 0, 500); if (!s) return "";
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.toString().slice(0, 500) : ""; } catch (_) { return ""; }
}

// POST /api/feedback {text, image?, images?[], marked?, kind?, priority?, point?, meta?, audio?, screen, url, device, client_at}
// GET  /api/social?feedback=1&mine=1        -> my feedback with its status (signed in)
// GET  /api/social?feedback=1&ids=<uuid,…>  -> status of feedback sent from this device (visitors: ids kept on the device)
async function post(req, res) {
  if (!on()) return send(res, 404, { ok: false, error: "not_found" });
  if (req.method === "GET" && A.q(req, "team")) return team(req, res);
  if (req.method === "GET" && (A.q(req, "mine") || A.q(req, "ids"))) return mine(req, res);
  if (req.method !== "POST") return send(res, 405, { ok: false, error: "method_not_allowed" });
  // anti-spam: per IP 6 / 10 min (conference Wi-Fi: SIDES_RL_IP_FACTOR scales it), per account 20 / hour, whole app 300 / day
  await A.guard(req, "feedback", 6, 600);
  let u = null;
  try { u = await A.optionalUser(req); } catch (_) { u = null; } // expired/odd token -> counted as a visitor, never blocks feedback
  if (u) await A.limit("u:" + u.profile.id + ":feedback", 20, 3600);
  await A.limit("feedback:all", Number(process.env.SIDES_FEEDBACK_PER_DAY || 300), 86400);
  const b = A.body(req);
  const text = A.text(b.text, 0, 2000); if (text === null) return send(res, 400, { ok: false, error: "bad_text" });
  const img = parseImage(b.image); if (!img) return send(res, 400, { ok: false, error: "bad_image" });
  const extra = (Array.isArray(b.images) ? b.images : []).slice(0, MAX_EXTRA + 1).map(parseImage);
  if (extra.length > MAX_EXTRA || extra.some(x => !x || x.none) || (extra.length && img.none)) return send(res, 400, { ok: false, error: "bad_image" });
  const aud = parseAudio(b.audio); if (!aud) return send(res, 400, { ok: false, error: "bad_audio" });
  const marked = !img.none && b.marked === true;
  if (text.length < 2 && !marked && aud.none) return send(res, 400, { ok: false, error: "empty_feedback" });
  const id = crypto.randomUUID(), now = new Date();
  const row = { id, profile_id: u ? u.profile.id : null, user_name: u ? (u.profile.display_name || "Dentro user") : "visitor", visitor: !u,
    body: text, screen: (A.text(b.screen, 0, 120) || "").slice(0, 120), url: cleanUrl(b.url), device: cleanDevice(b.device), marked,
    ip_hash: crypto.createHash("sha256").update("dentro-fb:" + A.ip(req)).digest("hex").slice(0, 16),
    point: (A.text(b.point, 0, 40) || "").replace(/[^a-z0-9-]/g, "") || null, // 10-dic: the Test guide point it was sent from (web/guide.js)
    kind: KINDS.includes(b.kind) ? b.kind : null, priority: PRIOS.includes(b.priority) ? b.priority : null, meta: cleanMeta(b.meta), extra_images: [],
    client_at: (t => Number.isFinite(t) && Math.abs(t - now.getTime()) < 7 * 864e5 ? new Date(t).toISOString() : null)(Date.parse(b.client_at)) };
  const dir = "feedback/" + now.toISOString().slice(0, 7) + "/", up = [];
  try {
    if (!img.none) { const p = dir + id + "." + img.ext; await put(p, img.buf, img.mime); up.push(p); row.image_path = p; }
    for (let i = 0; i < extra.length; i++) { const p = dir + id + "-" + (i + 2) + "." + extra[i].ext; await put(p, extra[i].buf, extra[i].mime); up.push(p); row.extra_images.push(p); }
    if (!aud.none) { const p = dir + id + "." + aud.ext; await put(p, aud.buf, aud.mime); up.push(p); row.audio_path = p; }
    await A.sb("feedback", { method: "POST", body: row });
  } catch (e) { up.forEach(del); throw e; }
  return send(res, 201, { ok: true, id });
}

// what the sender may see of their own feedback (never the IP hash, device or other people's rows)
const MINE = "id,created_at,body,screen,point,kind,priority,status,state_text,state_at,image_path,extra_images,audio_path";
const pub = r => ({ id: r.id, created_at: r.created_at, body: String(r.body || "").slice(0, 400), screen: r.screen, point: r.point, kind: r.kind, priority: r.priority,
  status: r.status, state: r.state_text || null, state_at: r.state_at || null, shots: (r.image_path ? 1 : 0) + (Array.isArray(r.extra_images) ? r.extra_images.length : 0), voice: !!r.audio_path });
async function mine(req, res) {
  await A.guard(req, "feedback_mine", 60, 600);
  let u = null; try { u = await A.optionalUser(req); } catch (_) { u = null; }
  const ids = String(A.q(req, "ids") || "").split(",").map(s => s.trim()).filter(s => A.UUID.test(s)).slice(0, 50);
  let rows = [];
  if (u) rows = await A.sb("feedback?profile_id=eq." + u.profile.id + "&select=" + MINE + "&order=created_at.desc&limit=50") || [];
  if (ids.length) { const more = await A.sb("feedback?id=in.(" + ids.join(",") + ")&select=" + MINE + "&order=created_at.desc&limit=50") || []; for (const r of more) if (!rows.some(x => x.id === r.id)) rows.push(r); }
  rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return send(res, 200, { ok: true, feedback: rows.slice(0, 50).map(pub) });
}

// ---- the Feedback section for the team (web/fbstatus.js, #feedback) · 10-dic (Redox 22:13) ----
// GET /api/feedback?team=1          -> every feedback (newest first) with its tracked status + the last "nothing got lost" check
// GET /api/feedback?team=1&img=<id>&n=0..3 -> one screenshot (data URL)
// Who: anyone signed in on the TEST app (SIDES_FEEDBACK=1; the main app answers 404). Its accounts are the team (Redox, Vacas,
// Mano and the test accounts); the simulated sellers can't sign in. Status, owner, PRs, CEO verdicts, history, one-line summary
// and thumbnail come from feedback.track, written every 5 min by the server job tools/estado_feedback.py (no AI); the alerts
// from feedback_audit (tools/auditar_feedback.py, every 10 min). Never sent: IP hash, device, profile ids, errors, audio.
const TEAM = "id,created_at,profile_id,user_name,visitor,body,screen,url,point,kind,priority,image_path,extra_images,audio_path,state_text,track";
const sameOrigin = (u, req) => { try { const x = new URL(u); return /^(sides-preview\.vercel\.app|(www\.)?dentro\.cloud|localhost|127\.0\.0\.1)(:\d+)?$/.test(x.host) || x.host === String(req.headers && req.headers.host || "") ? x.pathname + x.search + x.hash : ""; } catch (_) { return ""; } };
async function team(req, res) {
  await A.guard(req, "feedback_team", 120, 600);
  let u = null; try { u = await A.optionalUser(req); } catch (_) { u = null; }
  if (!u) return send(res, 401, { ok: false, error: "sign_in_required" });
  if (A.q(req, "img")) return send(res, 200, { ok: true, image: await imageOf(A.q(req, "img"), A.q(req, "n")) });
  const rows = await A.sb("feedback?select=" + TEAM + "&order=created_at.desc&limit=300") || [];
  // the sender's CURRENT name (an account renamed «Test» → «Morlito» shows as one person in the filter)
  const pids = [...new Set(rows.map(r => r.profile_id).filter(x => A.UUID.test(String(x || ""))))], names = {};
  if (pids.length) { try { for (const p of (await A.sb("profiles?id=in.(" + pids.join(",") + ")&select=id,display_name")) || []) if (p.display_name) names[p.id] = p.display_name; } catch (_) {} }
  let audit = null; try { audit = ((await A.sb("feedback_audit?id=eq.1&select=at,alerts,info")) || [])[0] || null; } catch (_) { audit = null; }
  const out = rows.map(r => ({ id: r.id, created_at: r.created_at, who: r.visitor ? "Visitor" : (names[r.profile_id] || r.user_name || "User"), body: String(r.body || "").slice(0, 2000),
    screen: r.screen || "", path: sameOrigin(r.url, req), point: r.point || null, kind: r.kind || null, priority: r.priority || null,
    shots: (r.image_path ? 1 : 0) + (Array.isArray(r.extra_images) ? r.extra_images.length : 0), voice: !!r.audio_path,
    state: r.state_text || null, track: r.track && typeof r.track === "object" ? r.track : {} }));
  return send(res, 200, { ok: true, feedback: out, audit });
}
async function imageOf(id, nq) {
  if (!A.UUID.test(String(id || ""))) throw A.err("bad_id", 400);
  const n = Math.max(0, Math.min(MAX_EXTRA, parseInt(nq || "0", 10) || 0)); // 0 = first screenshot, 1..3 = the others
  const f = (await A.sb("feedback?id=eq." + id + "&select=image_path,extra_images"))[0];
  const path = f && (n ? (f.extra_images || [])[n - 1] : f.image_path);
  if (!path) throw A.err("not_found", 404);
  const r = await fetch(storage(path), { headers: { apikey: skey(), authorization: "Bearer " + skey() } });
  if (!r.ok) throw A.err("not_found", 404);
  const mime = (r.headers.get("content-type") || "").split(";")[0];
  if (!/^image\/(png|jpeg)$/.test(mime)) throw A.err("not_found", 404);
  return "data:" + mime + ";base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
}

// ---- admin (called from api/admin.js after its admin check) ----
async function adminList(req) {
  if (!on()) throw A.err("not_found", 404);
  const st = A.q(req, "status") === "all" ? "" : "&status=eq.new";
  const rows = await A.sb("feedback?select=id,created_at,profile_id,user_name,visitor,body,screen,url,device,image_path,marked,status,notified_at,point,kind,priority,meta,extra_images,audio_path,state_text" + st + "&order=created_at.desc&limit=200");
  return (rows || []).map(r => { const o = Object.assign({}, r, { has_image: !!r.image_path, extra: Array.isArray(r.extra_images) ? r.extra_images.length : 0, has_audio: !!r.audio_path }); delete o.image_path; delete o.extra_images; delete o.audio_path; return o; });
}
async function adminImage(req) {
  if (!on()) throw A.err("not_found", 404);
  return imageOf(A.q(req, "id"), A.q(req, "n"));
}
async function adminStatus(b) {
  if (!on()) throw A.err("not_found", 404);
  if (!A.UUID.test(String(b.id || ""))) throw A.err("bad_id", 400);
  if (b.status !== "new" && b.status !== "done") throw A.err("bad_status", 400);
  const r = await A.sb("feedback?id=eq." + b.id, { method: "PATCH", body: { status: b.status }, headers: { prefer: "return=representation" } });
  if (!r || !r.length) throw A.err("not_found", 404);
}
module.exports = { post, mine, team, imageOf, adminList, adminImage, adminStatus, parseImage, parseAudio, cleanMeta, cleanDevice, cleanUrl, on };
