// Offline test of the Luma-only rules (5-dic-2026, Redox; api/_luma.js, docs/luma.md): event links and the public JSON, QR keys,
// Wallet passes, flow chosen by Luma transfer, TOKEN2049 out, pasted side-event links, claim gate (Proton) + worker verification.
// No network, no secrets: in-memory PostgREST mock + fake storage + fake api.lu.ma. Usage: node tools/probar_luma.js
// No network, no secrets: in-memory PostgREST mock (+ unique indexes) and fake storage. Usage: node tools/probar_flujos.js
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
process.env.SIDES_CUSTODY_INBOUND_SECRET = "s".repeat(32);
const crypto = require("crypto");
const A = require("../api/_auth");
const DB = { listings: [], orders: [], profiles: [{ id: "seller-1", display_name: "Seller" }, { id: "seller-2", display_name: "Other" }], custody_tasks: [], custody_inbound: [], chat_messages: [] };
let SEQ = 1;
function getPath(r, k) { const parts = k.split(/->>?/); let x = r[parts[0]]; for (const p of parts.slice(1)) x = x && typeof x === "object" ? x[p] : undefined; return x === undefined || x === null ? null : typeof x === "object" ? JSON.stringify(x) : String(x); }
function filt(rows, qs) {
  for (const [k, v] of qs) {
    if (["select", "order", "limit"].includes(k)) continue;
    if (k === "and") { rows = rows.filter(r => r.status === "active" && (r.kind === "qr" || r.custody === "held")); continue; } // 15-dic public list: live + held (#665)
    if (k === "or") { rows = rows.filter(r => /^\(status\.eq\.active,/.test(v) ? r.status === "active" : require("./_mock_or").orMatch(r, v)); continue; }
    const [op, ...rest] = v.split("."), val = rest.join(".");
    rows = rows.filter(r => { const x = getPath(r, k);
      if (op === "eq") return x === val; if (op === "neq") return x !== val; if (op === "gte") return x !== null && x >= val; if (op === "lte") return x !== null && x <= val; if (op === "gt") return x !== null && x > val; if (op === "lt") return x !== null && x < val;
      if (op === "in") return val.replace(/^\(|\)$/g, "").split(",").includes(x); if (op === "is") return val === "null" ? x === null : val === "true" ? x === "true" : true;
      if (op === "not") return true; throw new Error("op " + op); });
  }
  const l = qs.find(x => x[0] === "limit"); if (l) rows = rows.slice(0, +l[1]);
  return rows;
}
const clone = x => JSON.parse(JSON.stringify(x));
function uniqueCheck(t, r) {
  if (t === "custody_tasks" && r.status !== "cancelled" && DB.custody_tasks.some(x => x !== r && x.status !== "cancelled" && x.listing_id === r.listing_id && x.action === r.action && (x.order_id || null) === (r.order_id || null))) throw new Error("conflict");
  if (t === "custody_inbound" && DB.custody_inbound.some(x => x !== r && x.msg_key === r.msg_key)) throw new Error("conflict");
  if (t === "listings" && r.custody_fp && r.custody === "held" && ["active", "reserved", "sold"].includes(r.status) && DB.listings.some(x => x !== r && x.custody_fp === r.custody_fp && x.custody === "held" && ["active", "reserved", "sold"].includes(x.status))) throw new Error("conflict");
}
A.sb = async (path, init) => {
  init = init || {}; const [t, q] = path.split("?"), qs = [...new URLSearchParams(q || "")];
  if (t === "rpc/rl_hit") return { ok: true };
  const T = DB[t]; if (!T) throw new Error("table " + t); const m = init.method || "GET";
  if (m === "GET") return clone(filt(T, qs).map(r => t === "listings" && /seller:profiles/.test(q) ? Object.assign({}, r, { seller: DB.profiles.find(p => p.id === r.seller_id) }) : r));
  if (m === "POST") {
    const rows = [].concat(init.body).map(b => Object.assign(t === "custody_tasks" ? { id: SEQ++, status: "pending", attempts: 0, created_at: new Date().toISOString() } : t === "listings" ? { id: crypto.randomUUID(), status: "active", created_at: new Date().toISOString() } : { id: SEQ++ }, clone(b)));
    for (const r of rows) { T.push(r); try { uniqueCheck(t, r); } catch (e) { T.splice(T.indexOf(r), 1); throw e; } }
    return clone(rows);
  }
  if (m === "PATCH") {
    const rows = filt(T, qs), saved = rows.map(r => clone(r));
    try { for (const r of rows) { Object.assign(r, clone(init.body)); uniqueCheck(t, r); } }
    catch (e) { rows.forEach((r, i) => { for (const k of Object.keys(r)) delete r[k]; Object.assign(r, saved[i]); }); throw e; }
    return clone(rows);
  }
  throw new Error("method " + m);
};
A.guard = async () => {}; A.limit = async () => {};
let USER = "seller-1";
A.requireUser = async () => ({ profile: { id: USER, solana_address: "So1" + USER } });
A.statsFor = async () => ({});
const FILES = {}; let DELETED = [];
global.fetch = async (url, init) => {
  init = init || {};
  if (!String(url).includes("/storage/v1/object/qr")) throw new Error("network " + url);
  const p = decodeURIComponent(String(url).split("/storage/v1/object/qr/")[1] || "");
  if ((init.method || "GET") === "DELETE") { const ps = JSON.parse(init.body).prefixes; for (const x of ps) { delete FILES[x]; DELETED.push(x); } return { ok: true, status: 200 }; }
  if (init.method === "POST") { FILES[p] = Buffer.from(init.body); return { ok: true, status: 200 }; }
  if (!FILES[p]) return { ok: false, status: 404 };
  return { ok: true, arrayBuffer: async () => FILES[p] };
};
const K = require("../api/_custody"), F = require("../api/_flows"), Q = require("../api/_qr");
const { PNG } = require("pngjs");
const row = id => DB.listings.find(x => x.id === id);
const tasks = (lid, action) => DB.custody_tasks.filter(t => t.listing_id === lid && (!action || t.action === action));
function res() { return { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } }; }
async function call(file, method, query, body, headers) { delete require.cache[require.resolve("../api/" + file)]; const H = require("../api/" + file); const r = res(); await H({ method, query: query || {}, body: body || {}, headers: Object.assign({ "x-real-ip": "1.1.1.1" }, headers || {}), url: "/api/" + file }, r); let j = null; try { j = JSON.parse(r.body); } catch (_) {} return { r, j, status: r.statusCode }; }
const dataUrl = (mime, buf) => "data:" + mime + ";base64," + buf.toString("base64");
const qrPng = t => Q.regenPng(t, 6);
const blankPng = () => { const p = new PNG({ width: 220, height: 220 }); p.data.fill(255); return PNG.sync.write(p); };
const pdf = s => Buffer.from("%PDF-1.4\n% Dentro test " + s + "\n" + "x".repeat(200) + "\n%%EOF\n");
const publish = (body, who) => { USER = who || "seller-1"; return call("listings.js", "POST", {}, Object.assign({ event_id: "token27", kind: "transfer", tier: "General Admission", price: 120 }, body)); };
let ORDN = 0;
function order(l, email) { const o = { id: crypto.randomUUID(), listing_id: l.id, buyer_id: "buyer-" + (++ORDN), seller_id: l.seller_id, state: "paid", ticket_email: email || null }; DB.orders.push(o); return o; }
const cases = []; const T = (n, f) => cases.push([n, f]);


// ---------------- Luma fixtures (public JSON shapes measured 5-dic on api.lu.ma)
const ev = (evt, slug, name, city, start, transfer, extra) => Object.assign({ api_id: evt, event: { api_id: evt, url: slug, name, start_at: start, end_at: start, timezone: "UTC", geo_address_info: { city } }, ticket_transfer_enabled: transfer, ticket_types: [{ name: "General Admission", type: "fiat-price" }], guest_data: { email: null, name: null, approval_status: null, event_tickets: [], outgoing_transfers: [] } }, extra || {});
const LUMA = {
  "evt-7SkJQFspr9hB090": ev("evt-7SkJQFspr9hB090", "solana-breakpoint-2027", "Solana Breakpoint 2027", "San Francisco", "2027-09-08T23:00:00.000Z", true),
  "evt-DenverSide000001": ev("evt-DenverSide000001", "rwa-dinner-denver", "RWA Founders Dinner (real)", "Denver", "2027-03-24T02:00:00.000Z", false),
  "evt-LondonOther00001": ev("evt-LondonOther00001", "london-meetup", "London meetup", "London", "2027-03-24T18:00:00.000Z", false),
};
const SLUGS = { "solana-breakpoint-2027": "evt-7SkJQFspr9hB090", "rwa-dinner-denver": "evt-DenverSide000001", "london-meetup": "evt-LondonOther00001" };
let LUMA_DOWN = false, LUMA_CALLS = [];
const _fetch = global.fetch;
global.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith("https://api.lu.ma/")) {
    LUMA_CALLS.push(u); if (LUMA_DOWN) throw new Error("down");
    const q = new URL(u);
    const json = j => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(j)) });
    if (q.pathname === "/url") { const s = q.searchParams.get("url"); if (s === "ethdenver") return json({ kind: "calendar", data: {} }); const e = SLUGS[s]; return e ? json({ kind: "event", data: LUMA[e] }) : { ok: false, status: 404 }; }
    if (q.pathname === "/event/get") { const e = LUMA[q.searchParams.get("event_api_id")]; return e ? json(e) : { ok: false, status: 404 }; }
    return { ok: false, status: 404 };
  }
  return _fetch(url, init);
};
const L = require("../api/_luma");
const M = require("../api/_mail");
const zlib = require("zlib");
// a real .pkpass-like zip (stored or deflated entries) with pass.json + manifest.json (+ signature)
function zip(files, deflate) {
  const parts = [], cd = []; let off = 0;
  for (const [name, data0] of Object.entries(files)) {
    const data = Buffer.from(data0), comp = deflate ? zlib.deflateRawSync(data) : data, nb = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    parts.push(lh, nb, comp);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    cd.push(ch, nb); off += 30 + nb.length + comp.length;
  }
  const cdb = Buffer.concat(cd), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cdb.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cdb, end]);
}
const sha1 = b => crypto.createHash("sha1").update(b).digest("hex");
function pkpass(message, opts) {
  opts = opts || {};
  const pj = Buffer.from(JSON.stringify(Object.assign({ formatVersion: 1, passTypeIdentifier: "pass.com.example.luma", teamIdentifier: "TEAM123", organizationName: "Luma", webServiceURL: "https://api.lu.ma/wallet", authenticationToken: "SECRET-TOKEN-NOT-FOR-BUYERS", serialNumber: "1" },
    opts.noQr ? {} : { barcodes: [{ format: "PKBarcodeFormatQR", message, messageEncoding: "iso-8859-1" }] })));
  const man = Buffer.from(JSON.stringify({ "pass.json": opts.tamper ? "0".repeat(40) : sha1(pj) }));
  return zip(Object.assign({ "pass.json": pj, "manifest.json": man }, opts.unsigned ? {} : { signature: Buffer.from("pkcs7") }), !!opts.deflate);
}
const checkin = (evt, pk) => "https://luma.com/check-in/" + evt + "?pk=" + pk;
const BP = "evt-7SkJQFspr9hB090";
const on = () => { process.env.SIDES_LUMA_ONLY = "1"; }, off = () => { delete process.env.SIDES_LUMA_ONLY; };
const pub = (body, who) => { USER = who || "seller-1"; return call("listings.js", "POST", {}, body); };
const bpPub = b => pub(Object.assign({ event_id: "breakpoint27", kind: "transfer", tier: "General Admission", price: 90 }, b));
const sidePub = b => pub(Object.assign({ event_id: "ethdenver27", kind: "qr", side_id: "s3", price: 20 }, b));

// ---------------- parsing
T("links: lu.ma / luma.com slug, ?pk dropped, event/evt-, check-in = ticket, Luma pages and other sites refused", async () => {
  const a = L.parseEventLink("lu.ma/solana-breakpoint-2027"), b = L.parseEventLink("https://luma.com/solana-breakpoint-2027?pk=g-SECRETKEY123456&utm=x");
  const c = L.parseEventLink("https://luma.com/event/evt-7SkJQFspr9hB090"), d = L.parseEventLink("https://lu.ma/e/evt-7SkJQFspr9hB090?pk=g-x");
  const e = L.parseEventLink("https://luma.com/check-in/evt-7SkJQFspr9hB090?pk=g-abc"), f = L.parseEventLink("https://luma.com/home"), g = L.parseEventLink("https://example.com/solana");
  const h = L.parseEventLink("https://luma.com/a/b"), i = L.parseEventLink("");
  return a.slug === "solana-breakpoint-2027" && b.slug === "solana-breakpoint-2027" && !JSON.stringify(b).includes("SECRET") && c.evt === BP && d.evt === BP
    && e.error === "luma_link_is_ticket" && f.error === "luma_link_bad" && g.error === "luma_link_not_luma" && h.error === "luma_link_bad" && i.error === "luma_link_needed"; });
T("resolve: slug and evt -> name, city, dates, transfer flag; calendar refused; unknown 404; Luma down -> luma_unreachable (not cached)", async () => {
  L._cache.clear();
  const a = await L.resolve("https://lu.ma/solana-breakpoint-2027"), b = await L.resolve(BP), c = await L.resolve("luma.com/ethdenver"), d = await L.resolve("luma.com/nope-nope");
  L._cache.clear(); LUMA_DOWN = true; const e = await L.resolve("luma.com/rwa-dinner-denver"); LUMA_DOWN = false; const f = await L.resolve("luma.com/rwa-dinner-denver");
  return a.ok && a.info.evt === BP && a.info.transfer === true && a.info.city === "San Francisco" && a.info.url === "https://luma.com/solana-breakpoint-2027" && a.info.paid === true
    && b.ok && b.info.name === "Solana Breakpoint 2027" && c.error === "luma_link_calendar" && d.error === "luma_link_unknown" && e.error === "luma_unreachable" && f.ok && f.info.transfer === false; });
T("fitsEvent: same city + inside the week; other city or other month -> no", async () => {
  const den = require("../api/_catalog").ev("ethdenver27");
  const a = L.fitsEvent({ city: "Denver", start_at: "2027-03-20T18:00:00Z" }, den), b = L.fitsEvent({ city: "London", start_at: "2027-03-24T18:00:00Z" }, den), c = L.fitsEvent({ city: "Denver", start_at: "2027-06-01T18:00:00Z" }, den);
  return a.ok && !b.ok && !b.city && b.date && !c.ok && c.city && !c.date; });
T("QR keys: g- = guest key (email/app/Wallet), short alnum = ticket key (CSV/badges), sample, http/extra params = odd", async () => {
  const g = Q.parseLuma(checkin(BP, "g-AB1Ht3ZZUob9HRm")), t = Q.parseLuma(checkin(BP, "v8tFXjoUc4aRJRf")), s = Q.parseLuma(checkin(BP, "dentro-sample-abc"));
  const h = Q.parseLuma("http://lu.ma/check-in/" + BP + "?pk=g-AB1Ht3ZZUob9HRm"), x = Q.parseLuma(checkin(BP, "g-AB1Ht3ZZUob9HRm") + "&utm=1"), n = Q.parseLuma("https://luma.com/solana-breakpoint-2027?pk=g-AB1Ht3ZZUob9HRm");
  return g.key_type === "guest" && t.key_type === "ticket" && s.key_type === "sample" && h.odd === "not_https" && x.odd === "extra_params" && n.error === "qr_not_checkin" && g.evt === BP; });
T("Wallet pass: QR message read from pass.json (stored and deflated), manifest SHA-1 checked, signature noted; no QR -> error", async () => {
  const m = checkin(BP, "g-PASS00000000001");
  const a = Q.passMessage(pkpass(m)), b = Q.passMessage(pkpass(m, { deflate: true })), c = Q.passMessage(pkpass(m, { tamper: true, unsigned: true })), d = Q.passMessage(pkpass(m, { noQr: true })), e = Q.passMessage(Buffer.from("PK\x03\x04garbage".padEnd(300, "x")));
  return a.message === m && a.manifest_ok && a.signed && a.web_service_host === "api.lu.ma" && b.message === m && b.manifest_ok && c.message === m && !c.manifest_ok && !c.signed && d.error === "pass_without_qr" && e.error === "pass_unreadable"; });

// ---------------- Luma only OFF: nothing changes
T("Luma-only OFF (main app): TOKEN2049 GA still publishes with any QR file; luma_info says luma_only false", async () => {
  off(); const a = await pub({ event_id: "token27", kind: "transfer", tier: "General Admission", price: 50, flow: "upload", ticket_file: dataUrl("image/png", qrPng("NOT-LUMA-1")) });
  const i = await call("listings.js", "GET", { luma_info: "1", event: "token27", kind: "transfer" });
  return a.status === 201 && !row(a.j.listing.id).luma_evt && i.j.luma_only === false; });

// ---------------- Luma only ON
// 10-dic (#390): main-ticket resale is closed (resale_open false) for TOKEN2049 / Devcon until their tickets are issued.
// The upload / verify machinery below is tested as if resale had opened; the real closed state has its own test.
const withResale = (ids, fn) => async () => { const PRD = require("../api/_profiles").DATA.events, was = ids.map(id => PRD[id].resale_open);
  ids.forEach(id => { PRD[id].resale_open = true; }); try { return await fn(); } finally { ids.forEach((id, k) => { if (was[k] === undefined) delete PRD[id].resale_open; else PRD[id].resale_open = was[k]; }); } };
T("ON · TOKEN2049 GA (not on Luma, Redox 16:37) -> its ticket profile: QR upload taken, waits for Admin (format not known yet), card says who issues it", withResale(["token27"], async () => {
  on(); const i = await call("listings.js", "GET", { luma_info: "1", event: "token27", kind: "transfer" });
  const a = await pub({ event_id: "token27", kind: "transfer", tier: "General Admission", price: 50, flow: "upload", ticket_file: dataUrl("image/png", qrPng("T2049-REF-000222")) });
  const r = a.j.listing && row(a.j.listing.id);
  return i.j.ok && i.j.luma === null && i.j.flow === "upload" && i.j.profile && i.j.profile.platform === "own" && a.status === 201 && r.custody === "review" && r.custody_reason === "format_unverified"
    && a.j.listing.luma && a.j.listing.luma.evt === null && /TOKEN2049/.test(a.j.listing.luma.platform) && a.j.review === true && !r.luma_evt; }));
T("ON · TOKEN2049: a Luma QR / an Eventbrite QR -> 422 qr_other_platform; a Wallet pass (not issued) -> ticket_file_type_event; PDF -> review pdf_unchecked; same QR twice -> 409", withResale(["token27"], async () => {
  on(); const n = DB.listings.length;
  const a = await pub({ event_id: "token27", kind: "transfer", tier: "General Admission", price: 50, flow: "upload", ticket_file: dataUrl("image/png", qrPng(checkin(BP, "g-AB1Ht3ZZUob9HRm"))) });
  const b = await pub({ event_id: "token27", kind: "transfer", tier: "General Admission", price: 50, flow: "upload", ticket_file: dataUrl("image/png", qrPng("https://www.eventbrite.com/checkin/123456")) });
  const c = await pub({ event_id: "token27", kind: "transfer", tier: "General Admission", price: 50, flow: "upload", ticket_file: dataUrl("application/vnd.apple.pkpass", pkpass("T2049-REF-9")), ticket_name: "t.pkpass" });
  const okN = DB.listings.length === n;
  const d = await pub({ event_id: "token27", kind: "transfer", tier: "General Admission", price: 50, flow: "upload", ticket_file: dataUrl("application/pdf", pdf("t2049")) });
  const e = await pub({ event_id: "token27", kind: "transfer", tier: "VIP", price: 70, flow: "upload", ticket_file: dataUrl("image/png", qrPng("T2049-REF-000222")) }, "seller-2");
  const f = await pub({ event_id: "token27", kind: "transfer", tier: "VIP", price: 70 });
  return a.status === 422 && a.j.error === "qr_other_platform" && a.j.platform === "Luma" && b.j.error === "qr_other_platform" && b.j.platform === "Eventbrite"
    && c.j.error === "ticket_file_type_event" && okN && d.status === 201 && row(d.j.listing.id).custody_reason === "pdf_unchecked" && e.status === 409 && e.j.error === "ticket_duplicate"
    && f.status === 409 && f.j.error === "ticket_upload_needed" && f.j.profile && f.j.profile.event === "token27"; }));
T("ON · Devcon IX (pretix profile, verify pattern): a pretix-like secret goes live at once; other text -> review; ETHDenver main ticket -> event_tickets_not_open", withResale(["devcon9"], async () => {
  on(); const ok = await pub({ event_id: "devcon9", kind: "transfer", tier: "General Admission", price: 400, flow: "upload", ticket_file: dataUrl("image/png", qrPng("abcdefghjkmnpqrstuvwxyz2345678a")) });
  const odd = await pub({ event_id: "devcon9", kind: "transfer", tier: "General Admission", price: 400, flow: "upload", ticket_file: dataUrl("image/png", qrPng("Hello there 42")) });
  const ed = await call("listings.js", "GET", { luma_info: "1", event: "ethdenver27", kind: "transfer" });
  return ok.status === 201 && row(ok.j.listing.id).custody === "held" && odd.status === 201 && row(odd.j.listing.id).custody === "review" && row(odd.j.listing.id).custody_reason === "format_unexpected"
    && ed.j.error === "event_tickets_not_open" && /registration/.test(ed.j.reason || ""); }));
T("ON · real data (#390): TOKEN2049 and Devcon main-ticket resale closed -> 409 event_tickets_not_open with the reason; nothing stored", async () => {
  on(); const n = DB.listings.length;
  const a = await pub({ event_id: "token27", kind: "transfer", tier: "General Admission", price: 50, flow: "upload", ticket_file: dataUrl("image/png", qrPng("T2049-REF-777777")) });
  const b = await pub({ event_id: "devcon9", kind: "transfer", tier: "General Admission", price: 400, flow: "upload", ticket_file: dataUrl("image/png", qrPng("abcdefghjkmnpqrstuvwxyz2345678b")) });
  return a.status === 409 && a.j.error === "event_tickets_not_open" && /TOKEN2049/.test(a.j.reason || "") && b.status === 409 && b.j.error === "event_tickets_not_open" && DB.listings.length === n; });
T("ON · DAS NYC (Luma, transfer on) and HK Web3 Festival (Luma, transfer off) come from the catalogue with their profile", async () => {
  on(); L._cache.clear(); LUMA_DOWN = true;
  const a = await call("listings.js", "GET", { luma_info: "1", event: "dasnyc27", kind: "transfer" }), b = await call("listings.js", "GET", { luma_info: "1", event: "hkweb3fest27", kind: "transfer" });
  LUMA_DOWN = false;
  return a.j.flow === "platform" && a.j.luma.evt === "evt-6CeDyFqcz5G2g3z" && a.j.profile.platform === "luma" && b.j.flow === "upload" && b.j.luma.evt === "evt-Nzz8w4yNDczQJtN"; });
T("profiles data: every catalogue event has one; Luma ones match LUMA_MAIN, others are false; sources, accept and receive are sane", async () => {
  const C = require("../api/_catalog"), PR = require("../api/_profiles"); let bad = [];
  for (const id of Object.keys(C.EVENTS)) { const p = PR.get(id), m = C.LUMA_MAIN[id];
    if (!p) { bad.push(id + ":none"); continue; }
    if (!["luma", "upload", "closed"].includes(p.receive) || !["luma", "pattern", "review"].includes(p.verify)) bad.push(id + ":receive");
    if (!(p.sources || []).length || !(p.accept || []).every(x => ["image", "pdf", "pkpass"].includes(x))) bad.push(id + ":data");
    if ((p.receive === "luma") !== !!(m && m.evt)) bad.push(id + ":luma");
    if (p.code && p.code.regex) try { new RegExp(p.code.regex); } catch (_) { bad.push(id + ":regex"); } }
  if (bad.length) console.log("   bad:", bad.join(" ")); return !bad.length; });
T("CONSENSUS OUT (Redox 5-dic 22:00): not in the catalogue -> publish 400 bad_listing; no profile; research kept under retired", async () => {
  on(); const C = require("../api/_catalog"), PR = require("../api/_profiles"); const n = DB.listings.length;
  const a = await pub({ event_id: "consensus27", kind: "transfer", tier: "Conference pass", price: 50, flow: "upload", ticket_file: dataUrl("image/png", qrPng("CONS-REF-1")) });
  const b = await pub({ event_id: "consensushk27", kind: "transfer", tier: "Conference pass", price: 50, flow: "upload", ticket_file: dataUrl("application/pdf", pdf("c")) });
  return a.status === 400 && a.j.error === "bad_listing" && b.status === 400 && DB.listings.length === n && !C.ev("consensus27") && !C.ev("consensushk27") && !PR.get("consensus27") && !PR.get("consensushk27")
    && PR.DATA.retired && PR.DATA.retired.events.consensus27 && PR.all().every(p => !/consensus/.test(p.event)); });
T("ETHCONF ONLY LUMA (Redox 5-dic 22:00): an ETHGlobal checkout QR / a PDF are refused, never sent to review; checkCode says another platform", async () => {
  on(); L._cache.clear(); LUMA_DOWN = true; const n = DB.listings.length;
  const a = await pub({ event_id: "ethconf27", kind: "transfer", tier: "General Pass", price: 50, flow: "upload", ticket_file: dataUrl("image/png", qrPng("https://checkout.ethglobal.com/tickets/ETHCONF-ABC123")) });
  const b = await pub({ event_id: "ethconf27", kind: "transfer", tier: "General Pass", price: 50, flow: "upload", ticket_file: dataUrl("application/pdf", pdf("eg")), ticket_name: "t.pdf" });
  LUMA_DOWN = false; const PR = require("../api/_profiles"), p = PR.get("ethconf27"), c = PR.checkCode(p, "https://checkout.ethglobal.com/tickets/ETHCONF-ABC123");
  return a.status === 422 && b.status === 422 && DB.listings.length === n && c.ok === false && c.error === "qr_other_platform" && c.platform === "ETHGlobal" && p.receive === "luma" && !(p.issuer_hosts || []).some(h => /ethglobal/.test(h)); });
T("checkCode: control characters / spaces -> review odd_content; plain http -> review; issuer host is fine", async () => {
  const PR = require("../api/_profiles"), p = PR.get("token27");
  const a = PR.checkCode(p, "REF\u0007123"), b = PR.checkCode(p, " REF123"), c = PR.checkCode(p, "http://checkout.token2049.com/t/ABC"), d = PR.checkCode(p, "https://checkout.token2049.com/t/ABC"), e = PR.checkCode(PR.get("ethcc27"), "https://lu.ma/check-in/evt-x?pk=g-1");
  return a.review === "odd_content" && b.review === "odd_content" && c.review === "not_https" && d.ok && d.review === "format_unverified" && e.error === "qr_other_platform"; });
T("ON · Breakpoint (Luma transfer ON, read live) -> flow forced to the Luma transfer even if the seller asked for a file", async () => {
  on(); L._cache.clear();
  const i = await call("listings.js", "GET", { luma_info: "1", event: "breakpoint27", kind: "transfer" });
  const a = await bpPub({ flow: "upload", ticket_file: dataUrl("image/png", qrPng(checkin(BP, "g-SHOULDNOTSTORE1"))), return_email: "seller@example.org" });
  const l = a.j && row(a.j.listing.id);
  return i.j.flow === "platform" && i.j.luma.transfer === true && i.j.luma.name === "Solana Breakpoint 2027" && a.status === 201 && l.custody_flow === "platform" && l.custody_platform === "luma" && l.luma_evt === BP && l.luma_transfer === true && l.luma_url === "https://luma.com/solana-breakpoint-2027" && a.j.listing.luma.flow === "platform" && !Object.keys(FILES).some(k => k.startsWith("custody/" + l.id)); });
T("ON · Breakpoint with transfer turned OFF on Luma -> QR flow: no file 409 luma_needs_qr · PDF refused · QR of another event 422", async () => {
  on(); L._cache.clear(); LUMA[BP].ticket_transfer_enabled = false;
  const a = await bpPub({}), b = await bpPub({ flow: "upload", ticket_file: dataUrl("application/pdf", pdf("bp")), ticket_name: "t.pdf" });
  const c = await bpPub({ flow: "upload", ticket_file: dataUrl("image/png", qrPng(checkin("evt-LondonOther00001", "g-OTHEREVENT00001"))) });
  const d = await bpPub({ flow: "upload", ticket_file: dataUrl("image/png", qrPng("https://example.com/ticket/123")) });
  return a.status === 409 && a.j.error === "luma_needs_qr" && b.status === 422 && b.j.error === "ticket_not_luma_qr" && c.status === 422 && c.j.error === "qr_wrong_event" && c.j.evt === "evt-LondonOther00001" && d.status === 422 && d.j.error === "qr_not_luma"; });
T("ON · Breakpoint QR flow: the right Luma QR -> live; buyer copy = clean QR with the SAME content; the pk is not in the row", async () => {
  on(); const m = checkin(BP, "g-RIGHTEVENT00001");
  const a = await bpPub({ flow: "upload", ticket_file: dataUrl("image/png", qrPng(m)) }); const l = row(a.j.listing.id);
  const clean = FILES["custody/" + l.id + "/upload-0.png"], back = clean && Q.decode({ mime: "image/png", buf: clean });
  return a.status === 201 && l.custody === "held" && l.luma_evt === BP && l.luma_transfer === false && l.custody_check.luma.key_type === "guest" && back && back.text === m && !JSON.stringify(l).includes("g-RIGHTEVENT00001"); });
T("ON · Breakpoint QR flow with a Wallet pass -> live; the buyer gets a clean QR (never the pass with its token); same ticket as image = duplicate", async () => {
  on(); const m = checkin(BP, "g-WALLETPASS00001");
  const a = await bpPub({ flow: "upload", ticket_file: dataUrl("application/vnd.apple.pkpass", pkpass(m, { deflate: true })), ticket_name: "Luma.pkpass" }); const l = row(a.j.listing.id);
  const hf = K.handFiles(l), f = await K.ticketFile(l, 0), back = f && Q.decode({ mime: f.mime, buf: f.buf });
  const dup = await bpPub({ flow: "upload", ticket_file: dataUrl("image/png", qrPng(m)) }, "seller-2");
  const bad = await bpPub({ flow: "upload", ticket_file: dataUrl("application/vnd.apple.pkpass", pkpass(checkin("evt-LondonOther00001", "g-X0000000000001"))), ticket_name: "x.pkpass" });
  LUMA[BP].ticket_transfer_enabled = true; L._cache.clear();
  return a.status === 201 && l.custody_check.luma.via === "pkpass" && l.custody_check.luma.pass.manifest_ok === true && hf.length === 1 && hf[0].ext === "png" && back && back.text === m && !f.buf.includes(Buffer.from("SECRET-TOKEN"))
    && dup.status === 409 && dup.j.error === "ticket_duplicate" && bad.status === 422 && bad.j.error === "qr_wrong_event"; });
T("ON · side event without a Luma id: link optional (9-dic) -> the QR names its Luma event (same city+week: on sale; London QR: review); bad link -> 422", async () => {
  on(); const q = dataUrl("image/png", qrPng(checkin("evt-DenverSide000001", "g-SIDEQR000000001")));
  const b = await sidePub({ qr: q, luma_url: "https://lu.ma/london-meetup" }), c = await sidePub({ qr: q, luma_url: "luma.com/ethdenver" });
  const a = await sidePub({ qr: q }), la = a.j && a.j.listing && row(a.j.listing.id);
  const o = await sidePub({ qr: dataUrl("image/png", qrPng(checkin("evt-LondonOther00001", "g-SIDEQR000000009"))) }), lo = o.j && o.j.listing && row(o.j.listing.id);
  return a.status === 201 && la.status !== "review" && la.luma_evt === "evt-DenverSide000001" && o.status === 201 && lo.status === "review" && lo.qr_check.reason === "qr_event_other_city_or_week" && b.status === 422 && b.j.error === "luma_link_other_event" && b.j.city_ok === false && c.status === 422 && c.j.error === "luma_link_calendar"; });
T("ON · side event + its pasted Luma link (Denver, same week) -> QR checked against THAT event; a QR of another event -> 422", async () => {
  on(); const lk = await (USER = "seller-1", call("listings.js", "POST", { luma_link: "1" }, { event_id: "ethdenver27", kind: "qr", side_id: "s3", url: "https://lu.ma/rwa-dinner-denver" }));
  const a = await sidePub({ qr: dataUrl("image/png", qrPng(checkin("evt-DenverSide000001", "g-SIDEQR000000002"))), luma_url: "https://lu.ma/rwa-dinner-denver" });
  const b = await sidePub({ qr: dataUrl("image/png", qrPng(checkin("evt-LondonOther00001", "g-SIDEQR000000003"))), luma_url: "https://lu.ma/rwa-dinner-denver" });
  const l = a.j && row(a.j.listing.id);
  return lk.status === 200 && lk.j.luma.evt === "evt-DenverSide000001" && lk.j.flow === "qr" && a.status === 201 && l.status !== "review" && l.qr_luma_evt === "evt-DenverSide000001" && l.luma_evt === "evt-DenverSide000001" && l.luma_name === "RWA Founders Dinner (real)" && l.qr_check.key_type === "guest"
    && b.status === 422 && b.j.error === "qr_wrong_event"; });
T("ON · public list: legacy TOKEN2049 GA is sellable again (Redox 16:37) and says who issues it; Breakpoint and side QRs carry their Luma event", async () => {
  on(); const legacy = { id: crypto.randomUUID(), seller_id: "seller-2", event_id: "token27", kind: "transfer", tier: "General Admission", status: "active", custody: "held", price_usdc: 10, created_at: new Date().toISOString() }; DB.listings.push(legacy);
  const g = await call("listings.js", "GET", {}); const ls = g.j.listings, lg = ls.find(x => x.id === legacy.id), bp = ls.find(x => x.event_id === "breakpoint27"), sd = ls.find(x => x.kind === "qr" && x.side_id === "s3");
  return lg && lg.luma && lg.luma.evt === null && /TOKEN2049/.test(lg.luma.platform) && bp && bp.luma && bp.luma.evt === BP && sd && sd.luma && sd.luma.evt === "evt-DenverSide000001" && !("luma_evt" in bp) && !("qr_luma_evt" in sd); });
T("ON · side-event QR: a Luma guest key of an unusual length goes to a person (review), another event's QR is refused even with an odd key", async () => {
  on(); const a = await sidePub({ luma_url: "lu.ma/rwa-dinner-denver", qr: dataUrl("image/png", qrPng(checkin("evt-DenverSide000001", "g-SHORT1"))) });
  const b = await sidePub({ luma_url: "lu.ma/rwa-dinner-denver", qr: dataUrl("image/png", qrPng(checkin("evt-LondonOther00001", "g-x_y"))) });
  return a.status === 201 && a.j.review === true && row(a.j.listing.id).qr_check.reason === "unusual_key_length" && b.status === 422 && b.j.error === "qr_wrong_event"; });

// ---------------- Task A: Luma claim gate (Proton: no DKIM we can check) + worker verification
function lumaMail(l, opts) {
  opts = opts || {}; const to = require("../api/_net").custodyEmail(l.id);
  const body = "You have been sent tickets to Solana Breakpoint 2027.\r\nClaim Your Tickets: " + (opts.link || "https://luma.com/claim/" + crypto.randomBytes(6).toString("hex")) + "\r\n";
  const raw = "From: Luma <" + (opts.from || "noreply@luma-mail.com") + ">\r\nTo: " + to + "\r\nSubject: You've received tickets to Solana Breakpoint 2027\r\nMessage-ID: <" + crypto.randomUUID() + "@luma-mail.com>\r\nDate: " + new Date().toUTCString() + "\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n" + body;
  return M.adaptRaw(Buffer.from(raw), "raw", [to]);
}
async function bpPlatform() { on(); const a = await bpPub({ return_email: "seller@example.org" }); return row(a.j.listing.id); }
T("A gate OFF: a Luma transfer email we can't verify (no DKIM, as always through Proton/hydroxide) -> review dkim_missing", async () => {
  delete process.env.SIDES_LUMA_CLAIM_GATE; const l = await bpPlatform(); const r = await K.processInbound(lumaMail(l));
  return r.verdict === "review" && r.reason === "dkim_missing" && row(l.id).custody === "review"; });
T("A gate ON: same email -> claim (NOT on sale), DKIM kept as secondary signal, a claim task; other sender still review", async () => {
  process.env.SIDES_LUMA_CLAIM_GATE = "1"; const l = await bpPlatform(); const r = await K.processInbound(lumaMail(l));
  const l2 = await bpPlatform(); const r2 = await K.processInbound(lumaMail(l2, { from: "tickets@evil.example" }));
  const l3 = await bpPlatform(); const r3 = await K.processInbound(lumaMail(l3, { link: "https://evil.example/claim/1" }));
  return r.verdict === "claim" && row(l.id).custody === "claim" && row(l.id).custody_check.auth_secondary === "dkim_missing" && row(l.id).custody_check.gate === "luma_claim" && tasks(l.id, "claim").length === 1
    && r2.verdict === "review" && r2.reason === "sender_not_allowed" && r3.verdict === "review" && r3.reason === "no_ticket_found"; });
T("A gate ON: worker 'done' without seeing the ticket in Dentro's Luma account -> 409, task failed (Admin), listing stays off sale", async () => {
  process.env.SIDES_LUMA_CLAIM_GATE = "1"; process.env.SIDES_LUMA_AUTOMATION = "1";
  const l = await bpPlatform(); await K.processInbound(lumaMail(l)); const t = tasks(l.id, "claim")[0], S = { "x-dentro-secret": process.env.SIDES_CUSTODY_INBOUND_SECRET };
  const ls = await call("listings.js", "GET", { custody_tasks: "1" }, null, S); const lt = ls.j.tasks.find(x => x.id === t.id);
  const a = await call("listings.js", "POST", { custody_task: "done" }, { id: t.id, ref: "https://luma.com/solana-breakpoint-2027" }, S);
  delete process.env.SIDES_LUMA_AUTOMATION;
  return lt && lt.luma_evt === BP && /^https:\/\/luma\.com\/claim\//.test(lt.claim_link) && a.status === 409 && a.j.error === "claim_not_verified" && tasks(l.id, "claim")[0].status === "failed" && row(l.id).custody === "claim"; });
T("A gate ON: verified but another event -> 409 claim_wrong_event; verified + this event -> done, held, on sale", async () => {
  process.env.SIDES_LUMA_CLAIM_GATE = "1"; process.env.SIDES_LUMA_AUTOMATION = "1"; const S = { "x-dentro-secret": process.env.SIDES_CUSTODY_INBOUND_SECRET };
  const l = await bpPlatform(); await K.processInbound(lumaMail(l)); const t = tasks(l.id, "claim")[0];
  const a = await call("listings.js", "POST", { custody_task: "done" }, { id: t.id, verified: true, evt: "evt-LondonOther00001" }, S);
  const l2 = await bpPlatform(); await K.processInbound(lumaMail(l2)); const t2 = tasks(l2.id, "claim")[0];
  const b = await call("listings.js", "POST", { custody_task: "done" }, { id: t2.id, verified: true, evt: BP, ref: "https://luma.com/solana-breakpoint-2027" }, S);
  delete process.env.SIDES_LUMA_AUTOMATION; delete process.env.SIDES_LUMA_CLAIM_GATE;
  return a.status === 409 && a.j.error === "claim_wrong_event" && row(l.id).custody === "claim" && b.status === 200 && row(l2.id).custody === "held" && row(l2.id).custody_check.platform_ref === "https://luma.com/solana-breakpoint-2027"; });
T("A gate ON: an e-ticket FILE from an unverifiable email is not let through by the gate (review)", async () => {
  process.env.SIDES_LUMA_CLAIM_GATE = "1"; const l = await bpPlatform(); const to = require("../api/_net").custodyEmail(l.id);
  const png = qrPng(checkin(BP, "g-ATTACHED0000001")).toString("base64");
  const raw = "From: Luma <noreply@luma-mail.com>\r\nTo: " + to + "\r\nSubject: Your Solana Breakpoint 2027 ticket\r\nMessage-ID: <" + crypto.randomUUID() + "@x>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B\r\n\r\n--B\r\nContent-Type: text/plain\r\n\r\nBreakpoint ticket attached\r\n--B\r\nContent-Type: image/png; name=t.png\r\nContent-Disposition: attachment; filename=t.png\r\nContent-Transfer-Encoding: base64\r\n\r\n" + png + "\r\n--B--\r\n";
  const r = await K.processInbound(M.adaptRaw(Buffer.from(raw), "raw", [to])); delete process.env.SIDES_LUMA_CLAIM_GATE;
  return r.verdict === "review" && r.reason === "dkim_missing"; });
T("pk check (capa 1b) is OFF by default and never runs without SIDES_LUMA_PK_CHECK", async () => {
  LUMA_CALLS = []; const a = await L.pkStatus(BP, "g-ANY0000000000001"); const b = await L.pkStatus(BP, "g-ANY0000000000001", { force: true });
  return a === null && b === null && LUMA_CALLS.length === 1 && /pk=g-ANY/.test(LUMA_CALLS[0]); });

(async () => {
  let ok = 0; for (const [n, f] of cases) { let r = false, err = null; try { r = await f(); } catch (e) { err = e; } console.log((r ? "ok  " : "FAIL") + " · " + n + (err ? " · " + (err.stack || err).toString().split("\n").slice(0, 3).join(" | ") : "")); if (r) ok++; }
  console.log(ok + "/" + cases.length); process.exit(ok === cases.length ? 0 : 1);
})();
