// QR reviewer · layer 1 (deterministic, no AI). Used by /api/listings (upload) and /api/admin (review queue).
// What it does with a side-event QR screenshot:
//   1. decode the QR from the image pixels (jsQR, Apache-2.0; PNG via pngjs MIT, JPEG via jpeg-js BSD-3-Clause)
//   2. require a Luma check-in link: https://luma.com/check-in/evt-…?pk=…  (lu.ma accepted, normalised to luma.com)
//   3. dedupe on a one-way hash of the DECODED content (not the file): sha256("sides-qr-v1|" + evt + "|" + pk)
//   4. regenerate a clean, sharp QR (qrcode-generator, MIT) from the EXACT decoded bytes: that is what the buyer gets
//   5. (3-dic) crop the original QR out of the screenshot (only the QR area, never the rest of the screen: no seller name or
//      email): the buyer can open it with "Show original QR". The crop must decode to the same bytes or it is not kept.
// What it can NOT know: whether the pk is still valid at the door (only the organiser's Luma key can tell).
const crypto = require("crypto");
const jsQR = require("jsqr");
const { PNG } = require("pngjs");
const jpeg = require("jpeg-js");
const qrgen = require("qrcode-generator");

const MIN_QR_PX = 90;          // decoded QR narrower than this (in the uploaded image) = too small to trust/scan
const MIN_IMG_PX = 400;        // no QR found in an image this small -> most likely a reduced screenshot: say "too small"
const MAX_PIXELS = 12e6;       // decoding cap (memory/time on a serverless function)

// 10-dic (security audit): read the declared size from the header and refuse it BEFORE decoding. A ~140 KB PNG can declare
// 12000x12000 and inflate to ~576 MB of RGBA (decompression bomb: 24 s and +870 MB in tools/probar_imagen_bomba.js).
function pngSize(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24 || buf.readUInt32BE(12) !== 0x49484452) return null; // "IHDR" right after the signature
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
function pixels(img) {
  if (img.mime === "image/png") { const z = pngSize(img.buf); if (!z || !z.w || !z.h || z.w * z.h > MAX_PIXELS) return null; }
  if (img.mime === "image/png") { const p = PNG.sync.read(img.buf); return { w: p.width, h: p.height, data: new Uint8ClampedArray(p.data.buffer, p.data.byteOffset, p.data.length) }; }
  if (img.mime === "image/jpeg") { const j = jpeg.decode(img.buf, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: MAX_PIXELS / 1e6, maxMemoryUsageInMB: 384 }); return { w: j.width, h: j.height, data: new Uint8ClampedArray(j.data.buffer, j.data.byteOffset, j.data.length) }; }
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
  return { text: String(r.data).trim(), bytes: Buffer.from(r.binaryData || []), px, version: r.version, loc: L, pix: p };
}
// Crop of the original QR (from decode()'s result): bounding box of the QR corners + 1 module of the original pixels, then a
// white quiet zone of 4 modules; at most ~1000 px wide. -> PNG buffer, or null if the crop doesn't decode to the same bytes.
function cropPng(d) {
  const L = d && d.loc, p = d && d.pix; if (!L || !p || !d.px) return null;
  const mod = d.px / ((d.version || 1) * 4 + 17);
  for (const mm of [1, 2]) {
    const mg = Math.ceil(mod * mm), C = [L.topLeftCorner, L.topRightCorner, L.bottomLeftCorner, L.bottomRightCorner];
    const x0 = Math.max(0, Math.floor(Math.min(...C.map(c => c.x))) - mg), y0 = Math.max(0, Math.floor(Math.min(...C.map(c => c.y))) - mg);
    const x1 = Math.min(p.w, Math.ceil(Math.max(...C.map(c => c.x))) + mg), y1 = Math.min(p.h, Math.ceil(Math.max(...C.map(c => c.y))) + mg);
    const w = x1 - x0, h = y1 - y0; if (w < 20 || h < 20) return null;
    const k = Math.max(1, Math.ceil(Math.max(w, h) / 1000)), pad = Math.ceil(mod * 4 / k);
    const W = Math.ceil(w / k) + 2 * pad, H = Math.ceil(h / k) + 2 * pad, out = new PNG({ width: W, height: H });
    out.data.fill(255);
    for (let y = 0; y < Math.ceil(h / k); y++) for (let x = 0; x < Math.ceil(w / k); x++) {
      const sx = Math.min(x1 - 1, x0 + x * k), sy = Math.min(y1 - 1, y0 + y * k), s = (sy * p.w + sx) * 4, t = ((y + pad) * W + x + pad) * 4;
      out.data[t] = p.data[s]; out.data[t + 1] = p.data[s + 1]; out.data[t + 2] = p.data[s + 2]; out.data[t + 3] = 255;
    }
    const buf = PNG.sync.write(out);
    const back = decode({ mime: "image/png", buf });
    if (back.bytes && back.bytes.equals(d.bytes)) return buf;
  }
  return null;
}

const HOSTS = { "luma.com": 1, "lu.ma": 1, "www.luma.com": 1, "www.lu.ma": 1 };
// -> { ok:false, error } | { ok:true, evt, odd:false|"reason", canonical, hash }
function parseLuma(text) {
  let u; try { u = new URL(String(text || "").trim()); } catch (_) { return { ok: false, error: "qr_not_luma" }; }
  if (!HOSTS[u.hostname.toLowerCase()]) return { ok: false, error: "qr_not_luma" };
  const m = /^\/check-in\/(evt-[A-Za-z0-9]{6,40})\/?$/.exec(u.pathname);
  if (!m) return { ok: false, error: "qr_not_checkin" };
  const evt = m[1], pk = u.searchParams.get("pk");
  // 5-dic (help.luma.com/p/external-check-in-integration): the key is a GUEST key "g-…" (the QR in the email, the ticket page,
  // the app and the Wallet pass: all the same) or a TICKET key (shorter, no prefix: CSV exports / pre-printed badges). No
  // signature: the QR is just this URL; only the organiser's Luma key can tell if it's still valid.
  const keyType = !pk ? null : /^dentro-sample-/.test(pk) ? "sample" : /^g-[A-Za-z0-9]{6,40}$/.test(pk) ? "guest" : /^[A-Za-z0-9]{4,40}$/.test(pk) ? "ticket" : "other";
  const extra = [...u.searchParams.keys()].filter(k => k !== "pk");
  let odd = false;
  if (!pk || !/^[A-Za-z0-9_-]{4,80}$/.test(pk) || u.searchParams.getAll("pk").length > 1) odd = "odd_key"; // two keys in one QR: which one is the ticket?
  else if (u.protocol !== "https:") odd = "not_https";
  else if (extra.length) odd = "extra_params";
  const canonical = odd ? String(text).trim() : "https://luma.com/check-in/" + evt + "?pk=" + pk;
  const hash = crypto.createHash("sha256").update("sides-qr-v1|" + evt + "|" + (odd ? canonical : pk)).digest("hex");
  return { ok: true, evt, odd, canonical, hash, key_type: keyType, pk: odd ? null : pk, suspect: suspectKey(keyType, pk) };
}
// 5-dic 16:37 (Redox: side events go by QR; keep the anti-fake checker strict): a key that LOOKS odd for Luma is not refused
// (Luma may change its keys) but goes to a person first. Guest keys seen so far are "g-" + 15 characters (help.luma.com, real
// emails); ticket keys are short alphanumerics. -> null | reason
function suspectKey(kt, pk) {
  if (kt === "other") return "odd_key_type";
  if (kt === "guest" && pk.length !== 17) return "unusual_key_length";
  if (kt === "ticket" && (pk.length < 6 || pk.length > 16)) return "unusual_key_length";
  return null;
}

// 5-dic · Wallet pass (.pkpass = zip): the QR message of pass.json (barcodes[0].message, or the legacy barcode). Integrity:
// manifest.json must list pass.json with its SHA-1 (what Wallet checks too). The Apple signature (file "signature", PKCS#7) is
// only noted, not verified. The pass also carries the holder's name and an authenticationToken for Luma's pass web service
// (api.lu.ma): it is NEVER handed to a buyer; Dentro gives a clean QR rebuilt from the message instead.
const zlib = require("zlib");
function unzip(buf, want) { // tiny zip reader: {name: Buffer} for the wanted names (stored or deflated; no zip64)
  const out = {}; if (!Buffer.isBuffer(buf) || buf.length < 22 || buf.length > 6e6) return out;
  let e = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) return out;
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16);
  for (let k = 0; k < n && p + 46 <= buf.length; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString("utf8"); p += 46 + nl + xl + cl;
    if (!want.includes(name) || usize > 2e6 || off + 30 > buf.length || buf.readUInt32LE(off) !== 0x04034b50) continue;
    const ds = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), data = buf.subarray(ds, ds + csize);
    try { out[name] = method === 0 ? Buffer.from(data) : method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: 2e6 }) : null; } catch (_) {}
    if (!out[name]) delete out[name];
  }
  return out;
}
// -> { message, format, pass_type, team, org, web_service_host, manifest_ok, signed } | { error }
function passMessage(buf) {
  const f = unzip(buf, ["pass.json", "manifest.json", "signature"]);
  if (!f["pass.json"]) return { error: "pass_unreadable" };
  let j; try { j = JSON.parse(f["pass.json"].toString("utf8").replace(/^\uFEFF/, "")); } catch (_) { return { error: "pass_unreadable" }; }
  const bc = (Array.isArray(j.barcodes) && j.barcodes[0]) || j.barcode || null;
  if (!bc || typeof bc.message !== "string" || !bc.message) return { error: "pass_without_qr" };
  let manifestOk = false; try { const m = JSON.parse(f["manifest.json"].toString("utf8")); manifestOk = m["pass.json"] === crypto.createHash("sha1").update(f["pass.json"]).digest("hex"); } catch (_) {}
  let ws = null; try { ws = j.webServiceURL ? new URL(j.webServiceURL).hostname : null; } catch (_) {}
  return { message: bc.message.trim(), format: String(bc.format || ""), pass_type: String(j.passTypeIdentifier || "").slice(0, 120), team: String(j.teamIdentifier || "").slice(0, 40),
    org: String(j.organizationName || "").slice(0, 80), web_service_host: ws, manifest_ok: manifestOk, signed: !!f.signature };
}

// Clean QR (black on white, 4-module quiet zone) as a PNG buffer. data = decoded bytes (Buffer: encoded byte for byte, so the
// clean QR carries exactly the original content) or a string.
function regenPng(data, scale) {
  const q = qrgen(0, "M"); q.addData(Buffer.isBuffer(data) ? data.toString("latin1") : data, "Byte"); q.make(); // default stringToBytes = charCode & 0xff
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

async function storagePut(path, buf, mime) {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(storageUrl(path), { method: "POST", headers: { apikey: k, authorization: "Bearer " + k, "content-type": mime, "x-upsert": "true" }, body: buf });
  if (!r.ok) throw new Error("upload_failed");
}
// Crop of the original QR of a listing for its buyer / Admin (private bucket "qr", <id>-crop.png). Listings published before
// 3-dic don't have it yet: it is cut from the private screenshot on first request and saved. -> data URL or null.
async function cropFor(id, origPath) {
  if (!/^[0-9a-f-]{36}$/.test(String(id || ""))) return null;
  const have = await storageGet(id + "-crop.png"); if (have) return have;
  if (!origPath) return null;
  const o = await storageGet(origPath); const m = o && /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(o); if (!m) return null;
  const d = decode({ mime: m[1], buf: Buffer.from(m[2], "base64") }); if (!d.text) return null;
  const buf = cropPng(d); if (!buf) return null;
  await storagePut(id + "-crop.png", buf, "image/png").catch(() => {});
  return "data:image/png;base64," + buf.toString("base64");
}

module.exports = { passMessage, unzip, decode, parseLuma, regenPng, cropPng, cropFor, lumaEvent, storageGet, MIN_QR_PX, MIN_IMG_PX };
