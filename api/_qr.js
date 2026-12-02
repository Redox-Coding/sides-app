// QR reviewer · layer 1 (deterministic, no AI). Used by /api/listings (upload) and /api/admin (review queue).
// What it does with a side-event QR screenshot:
//   1. decode the QR from the image pixels (jsQR, Apache-2.0; PNG via pngjs MIT, JPEG via jpeg-js BSD-3-Clause)
//   2. require a Luma check-in link: https://luma.com/check-in/evt-…?pk=…  (lu.ma accepted, normalised to luma.com)
//   3. dedupe on a one-way hash of the DECODED content (not the file): sha256("sides-qr-v1|" + evt + "|" + pk)
//   4. regenerate a clean, sharp QR (qrcode-generator, MIT) from the decoded text: that is what the buyer gets
// What it can NOT know: whether the pk is still valid at the door (only the organiser's Luma key can tell).
const crypto = require("crypto");
const jsQR = require("jsqr");
const { PNG } = require("pngjs");
const jpeg = require("jpeg-js");
const qrgen = require("qrcode-generator");

const MIN_QR_PX = 90;          // decoded QR narrower than this (in the uploaded image) = too small to trust/scan
const MIN_IMG_PX = 400;        // no QR found in an image this small -> most likely a reduced screenshot: say "too small"
const MAX_PIXELS = 12e6;       // decoding cap (memory/time on a serverless function)

function pixels(img) {
  if (img.mime === "image/png") { const p = PNG.sync.read(img.buf); return { w: p.width, h: p.height, data: new Uint8ClampedArray(p.data.buffer, p.data.byteOffset, p.data.length) }; }
  if (img.mime === "image/jpeg") { const j = jpeg.decode(img.buf, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 40, maxMemoryUsageInMB: 384 }); return { w: j.width, h: j.height, data: new Uint8ClampedArray(j.data.buffer, j.data.byteOffset, j.data.length) }; }
  return null; // webp: the web app always converts to PNG/JPEG before upload
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// -> { text, px, version } | { error: "qr_unreadable" | "qr_too_small" }
function decode(img) {
  let p; try { p = pixels(img); } catch (_) { return { error: "qr_unreadable" }; }
  if (!p || !p.w || !p.h || p.w * p.h > MAX_PIXELS) return { error: "qr_unreadable" };
  const r = jsQR(p.data, p.w, p.h, { inversionAttempts: "attemptBoth" });
  if (!r || !r.data) return { error: Math.min(p.w, p.h) < MIN_IMG_PX ? "qr_too_small" : "qr_unreadable" };
  const L = r.location, mods = (r.version || 1) * 4 + 17;
  // finder-pattern centres are (modules - 7) modules apart
  const fin = (dist(L.topLeftFinderPattern, L.topRightFinderPattern) + dist(L.topLeftFinderPattern, L.bottomLeftFinderPattern)) / 2;
  const px = Math.round(fin * mods / (mods - 7));
  if (px < MIN_QR_PX) return { error: "qr_too_small", px };
  return { text: String(r.data).trim(), px, version: r.version };
}

const HOSTS = { "luma.com": 1, "lu.ma": 1, "www.luma.com": 1, "www.lu.ma": 1 };
// -> { ok:false, error } | { ok:true, evt, odd:false|"reason", canonical, hash }
function parseLuma(text) {
  let u; try { u = new URL(String(text || "").trim()); } catch (_) { return { ok: false, error: "qr_not_luma" }; }
  if (!HOSTS[u.hostname.toLowerCase()]) return { ok: false, error: "qr_not_luma" };
  const m = /^\/check-in\/(evt-[A-Za-z0-9]{6,40})\/?$/.exec(u.pathname);
  if (!m) return { ok: false, error: "qr_not_checkin" };
  const evt = m[1], pk = u.searchParams.get("pk");
  const extra = [...u.searchParams.keys()].filter(k => k !== "pk");
  let odd = false;
  if (!pk || !/^[A-Za-z0-9_-]{4,80}$/.test(pk)) odd = "odd_key";
  else if (u.protocol !== "https:") odd = "not_https";
  else if (extra.length) odd = "extra_params";
  const canonical = odd ? String(text).trim() : "https://luma.com/check-in/" + evt + "?pk=" + pk;
  const hash = crypto.createHash("sha256").update("sides-qr-v1|" + evt + "|" + (odd ? canonical : pk)).digest("hex");
  return { ok: true, evt, odd, canonical, hash };
}

// Clean QR (black on white, 4-module quiet zone) as a PNG buffer.
function regenPng(text, scale) {
  const q = qrgen(0, "M"); q.addData(text, "Byte"); q.make();
  const n = q.getModuleCount(), s = scale || 12, m = 4, size = (n + 2 * m) * s;
  const png = new PNG({ width: size, height: size });
  const out = Buffer.alloc(size * size * 4, 255);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!q.isDark(r, c)) continue;
    for (let y = (r + m) * s; y < (r + m + 1) * s; y++) for (let x = (c + m) * s; x < (c + m + 1) * s; x++) { const i = (y * size + x) * 4; out[i] = out[i + 1] = out[i + 2] = 0; }
  }
  png.data = out;
  return PNG.sync.write(png, { colorType: 0 });
}

// Public Luma web API (no key): event name/dates for messages and the admin queue. Best effort, cached, 2.5 s timeout.
const CACHE = new Map();
async function lumaEvent(evt) {
  if (!/^evt-[A-Za-z0-9]{6,40}$/.test(String(evt || ""))) return null;
  const c = CACHE.get(evt); if (c && Date.now() - c.t < 3600e3) return c.v;
  let v = null;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 2500);
  try {
    const r = await fetch("https://api.lu.ma/event/get?event_api_id=" + encodeURIComponent(evt), { signal: ctl.signal, headers: { accept: "application/json" } });
    if (r.ok) { const j = await r.json(); const e = j && j.event; if (e && e.name) v = { name: String(e.name).slice(0, 140), start_at: e.start_at || null, end_at: e.end_at || null, city: ((e.geo_address_info || {}).city || null) }; }
  } catch (_) {} finally { clearTimeout(t); }
  CACHE.set(evt, { t: Date.now(), v });
  return v;
}

function storageUrl(path) { return process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr/" + path; }
async function storageGet(path) {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(storageUrl(encodeURIComponent(path)), { headers: { apikey: k, authorization: "Bearer " + k } });
  if (!r.ok) return null;
  const mime = (r.headers.get("content-type") || "image/png").split(";")[0];
  if (!/^image\/(png|jpeg|webp)$/.test(mime)) return null;
  return "data:" + mime + ";base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
}

module.exports = { decode, parseLuma, regenPng, lumaEvent, storageGet, MIN_QR_PX, MIN_IMG_PX };
