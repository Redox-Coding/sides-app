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

// POST /api/feedback {text, image?, marked?, screen, url, device, client_at}
async function post(req, res) {
  if (!on()) return send(res, 404, { ok: false, error: "not_found" });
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
  const marked = !img.none && b.marked === true;
  if (text.length < 2 && !marked) return send(res, 400, { ok: false, error: "empty_feedback" });
  const id = crypto.randomUUID(), now = new Date();
  const row = { id, profile_id: u ? u.profile.id : null, user_name: u ? (u.profile.display_name || "Dentro user") : "visitor", visitor: !u,
    body: text, screen: (A.text(b.screen, 0, 120) || "").slice(0, 120), url: cleanUrl(b.url), device: cleanDevice(b.device), marked,
    ip_hash: crypto.createHash("sha256").update("dentro-fb:" + A.ip(req)).digest("hex").slice(0, 16),
    point: (A.text(b.point, 0, 40) || "").replace(/[^a-z0-9-]/g, "") || null, // 10-dic: the Test guide point it was sent from (web/guide.js)
    client_at: (t => Number.isFinite(t) && Math.abs(t - now.getTime()) < 7 * 864e5 ? new Date(t).toISOString() : null)(Date.parse(b.client_at)) };
  if (!img.none) {
    const path = "feedback/" + now.toISOString().slice(0, 7) + "/" + id + "." + img.ext;
    let r;
    try { r = await fetch(storage(path), { method: "POST", headers: { apikey: skey(), authorization: "Bearer " + skey(), "content-type": img.mime, "x-upsert": "false" }, body: img.buf }); }
    catch (_) { throw A.err("storage_unreachable", 502); }
    if (!r.ok) throw A.err("storage_error", 502);
    row.image_path = path;
  }
  try { await A.sb("feedback", { method: "POST", body: row }); }
  catch (e) { if (row.image_path) fetch(storage(row.image_path), { method: "DELETE", headers: { apikey: skey(), authorization: "Bearer " + skey() } }).catch(() => {}); throw e; }
  return send(res, 201, { ok: true, id });
}

// ---- admin (called from api/admin.js after its admin check) ----
async function adminList(req) {
  if (!on()) throw A.err("not_found", 404);
  const st = A.q(req, "status") === "all" ? "" : "&status=eq.new";
  const rows = await A.sb("feedback?select=id,created_at,profile_id,user_name,visitor,body,screen,url,device,image_path,marked,status,notified_at" + st + "&order=created_at.desc&limit=200");
  return (rows || []).map(r => { const o = Object.assign({}, r, { has_image: !!r.image_path }); delete o.image_path; return o; });
}
async function adminImage(req) {
  if (!on()) throw A.err("not_found", 404);
  const id = A.q(req, "id"); if (!A.UUID.test(id)) throw A.err("bad_id", 400);
  const f = (await A.sb("feedback?id=eq." + id + "&select=image_path"))[0];
  if (!f || !f.image_path) throw A.err("not_found", 404);
  const r = await fetch(storage(f.image_path), { headers: { apikey: skey(), authorization: "Bearer " + skey() } });
  if (!r.ok) throw A.err("not_found", 404);
  const mime = (r.headers.get("content-type") || "").split(";")[0];
  if (!/^image\/(png|jpeg)$/.test(mime)) throw A.err("not_found", 404);
  return "data:" + mime + ";base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
}
async function adminStatus(b) {
  if (!on()) throw A.err("not_found", 404);
  if (!A.UUID.test(String(b.id || ""))) throw A.err("bad_id", 400);
  if (b.status !== "new" && b.status !== "done") throw A.err("bad_status", 400);
  const r = await A.sb("feedback?id=eq." + b.id, { method: "PATCH", body: { status: b.status }, headers: { prefer: "return=representation" } });
  if (!r || !r.length) throw A.err("not_found", 404);
}
module.exports = { post, adminList, adminImage, adminStatus, parseImage, cleanDevice, cleanUrl, on };
