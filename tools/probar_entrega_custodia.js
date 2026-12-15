// Offline test of the delivery of held tickets (4-dic, Redox): api/_custody.js deliverToBuyer / returnToSeller / ticketView /
// ticketFile + api/listings.js (cancel -> returned, "mine" with returned listings, public read without private fields).
// No network, no secrets: in-memory database with the PostgREST filters used (incl. custody_check->out=is.null), fake storage.
// Usage: node tools/probar_entrega_custodia.js   -> one line per case, exit 1 if any fails.
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
const crypto = require("crypto");
const A = require("../api/_auth");
const DB = { listings: [], orders: [], profiles: [] };
function getPath(r, k) { // col | col->a | col->a->>b | col->>a
  const parts = k.split(/->>?/); let x = r[parts[0]];
  for (const p of parts.slice(1)) x = x && typeof x === "object" ? x[p] : undefined;
  return x === undefined || x === null ? null : typeof x === "object" ? JSON.stringify(x) : String(x);
}
function filt(rows, qs) {
  for (const [k, v] of qs) {
    if (["select", "order", "limit"].includes(k)) continue;
    if (k === "and") { rows = rows.filter(r => r.status === "active" && (r.kind === "qr" || r.custody === "held")); continue; } // 15-dic public list: live + held (#665)
    if (k === "or") { if (!/^\(status\.eq\.active,/.test(v)) throw new Error("or not supported in this mock"); rows = rows.filter(r => r.status === "active"); continue; } // public list: live = active
    const [op, ...rest] = v.split("."), val = rest.join(".");
    rows = rows.filter(r => { const x = getPath(r, k); if (op === "eq") return x === val; if (op === "neq") return x !== val;
      if (op === "in") return val.replace(/^\(|\)$/g, "").split(",").includes(x); if (op === "is") return val === "null" ? x === null : true; throw new Error("op " + op); });
  }
  const l = qs.find(x => x[0] === "limit"); if (l) rows = rows.slice(0, +l[1]);
  return rows;
}
const clone = x => JSON.parse(JSON.stringify(x));
A.sb = async (path, init) => {
  init = init || {}; const [t, q] = path.split("?"), qs = [...new URLSearchParams(q || "")];
  if (t === "rpc/rl_hit") return { ok: true };
  const T = DB[t]; if (!T) throw new Error("table " + t); const m = init.method || "GET";
  if (m === "GET") { // honours ?select= (top-level columns + the seller embed), like PostgREST
    const sel = (qs.find(x => x[0] === "select") || [, ""])[1].replace(/\([^)]*\)/g, "").split(",").map(x => x.trim()).filter(x => /^\w+$/.test(x));
    return clone(filt(T, qs).map(r => { const o = {}; for (const c of sel.length ? sel : Object.keys(r)) if (c in r) o[c] = r[c]; if (t === "listings" && /seller:profiles/.test(q)) { o.seller = DB.profiles.find(p => p.id === r.seller_id); o.seller_id = r.seller_id; } return o; }));
  }
  if (m === "PATCH") { const rows = filt(T, qs); for (const r of rows) Object.assign(r, clone(init.body)); return clone(rows); }
  throw new Error("method " + m);
};
A.guard = async () => {}; A.limit = async () => {};
A.requireUser = async () => ({ profile: { id: "seller-1", solana_address: "So1" } });
A.statsFor = async () => ({});
const FILES = {};
global.fetch = async (url, init) => {
  const p = decodeURIComponent(url.split("/storage/v1/object/qr/")[1] || "");
  if (!p) throw new Error("network " + url);
  if (!FILES[p]) return { ok: false, status: 404 };
  return { ok: true, arrayBuffer: async () => FILES[p] };
};
const K = require("../api/_custody");
const uuid = () => crypto.randomUUID();
function held(o) {
  const id = uuid(), dir = "custody/" + id + "/abc";
  const files = [dir + "-0.png", dir + "-1.pdf", dir + "-link.txt", dir + ".eml"];
  FILES[dir + "-0.png"] = Buffer.from("PNGDATA"); FILES[dir + "-1.pdf"] = Buffer.from("%PDF-1.4"); FILES[dir + "-link.txt"] = Buffer.from("https://tickets.dentro.test/claim/X1\n"); FILES[dir + ".eml"] = Buffer.from("raw");
  const l = Object.assign({ id, client_id: "c1", seller_id: "seller-1", event_id: "token27", kind: "transfer", tier: "General Admission", status: "active", custody: "held", custody_fp: "fp" + id,
    custody_check: { v: 1, proof: "qr", files }, price_usdc: 100, created_at: new Date().toISOString(), payout_wallet: "So1", qr_path: null, note: null }, o || {});
  DB.listings.push(l); return l;
}
const row = id => DB.listings.find(x => x.id === id);
function res() { return { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } }; }
async function L(method, query) { delete require.cache[require.resolve("../api/listings")]; const H = require("../api/listings"); const r = res(); await H({ method, query, headers: { "x-real-ip": "1.1.1.1" }, url: "/api/listings" }, r); let j = null; try { j = JSON.parse(r.body); } catch (_) {} return { r, j }; }
const cases = []; const T = (n, f) => cases.push([n, f]);

T("paid -> delivered to that buyer (once; same order again = same, other order = nothing)", async () => {
  const l = held(); const a = await K.deliverToBuyer(l.id, "o-1"), b = await K.deliverToBuyer(l.id, "o-1"), c = await K.deliverToBuyer(l.id, "o-2");
  return a && a.to === "buyer" && a.order === "o-1" && b && b.order === "o-1" && c === null && row(l.id).custody_check.out.order === "o-1" && row(l.id).custody_check.outs.length === 1; });
T("cancelled unsold -> back to the seller, never delivered afterwards", async () => {
  const l = held(); const a = await K.returnToSeller(l.id, "cancelled", null), b = await K.deliverToBuyer(l.id, "o-3");
  return a && a.to === "seller" && a.why === "cancelled" && b === null && row(l.id).custody_check.out.to === "seller"; });
T("refund of the order that has it -> back to the seller; buyer view is no longer the ticket", async () => {
  const l = held(); await K.deliverToBuyer(l.id, "o-4"); const a = await K.returnToSeller(l.id, "refunded", "o-4");
  const vb = await K.ticketView(row(l.id), { role: "buyer", order: "o-4" }), vs = await K.ticketView(row(l.id), { role: "seller" });
  return a && a.why === "refunded" && a.order === "o-4" && vb.status === "elsewhere" && !vb.files && vs.status === "returned" && vs.files.length === 2; });
T("refund of ANOTHER order cannot take the ticket from its buyer", async () => {
  const l = held(); await K.deliverToBuyer(l.id, "o-5"); const a = await K.returnToSeller(l.id, "refunded", "o-6"), b = await K.returnToSeller(l.id, "cancelled", null);
  return a === null && b === null && row(l.id).custody_check.out.order === "o-5"; });
T("buyer view: QR + PDF (no raw .eml), claim link read from the private file", async () => {
  const l = held(); await K.deliverToBuyer(l.id, "o-7"); const v = await K.ticketView(row(l.id), { role: "buyer", order: "o-7" });
  return v.status === "delivered" && v.kind === "qr" && v.files.length === 2 && v.files.every(f => !/eml|txt/.test(f.name)) && v.link === "https://tickets.dentro.test/claim/X1" && v.link_host === "tickets.dentro.test"; });
T("seller view while delivered: knows it was delivered, gets no files; other buyers see nothing", async () => {
  const l = held(); await K.deliverToBuyer(l.id, "o-8"); const s = await K.ticketView(row(l.id), { role: "seller" }), o = await K.ticketView(row(l.id), { role: "buyer", order: "o-9" });
  return s.status === "delivered" && !s.files && !s.link && o.status === "elsewhere" && !o.link; });
T("ticketFile: bytes of file i, nothing out of range", async () => {
  const l = held(); const f0 = await K.ticketFile(row(l.id), 0), f1 = await K.ticketFile(row(l.id), "1"), f9 = await K.ticketFile(row(l.id), 9);
  return f0 && f0.mime === "image/png" && f0.buf.toString() === "PNGDATA" && f1.mime === "application/pdf" && f9 === null; });
T("files of another listing's folder are never handed over", async () => {
  const l = held(); row(l.id).custody_check.files.push("custody/" + uuid() + "/zzz-2.pdf"); return K.handFiles(row(l.id)).length === 2; });
T("held before automatic custody (no proof): delivery noted, nothing to return", async () => {
  const l = held({ custody_check: null }); const a = await K.deliverToBuyer(l.id, "o-10"); const v = await K.ticketView(row(l.id), { role: "buyer", order: "o-10" }); const b = await K.returnToSeller(l.id, "refunded", "o-10");
  return a && v.status === "delivered" && v.files.length === 0 && !v.link && b === null; });
T("not a held ticket (send / QR listing) -> no delivery", async () => {
  const a = held({ custody: "send" }), b = held({ kind: "qr", custody: null }); return (await K.deliverToBuyer(a.id, "o-11")) === null && (await K.deliverToBuyer(b.id, "o-12")) === null; });
T("e-mail copy is prepared but off", async () => { const r = await K.emailChannel({}, {}); process.env.SIDES_TICKET_EMAIL = "1"; const r2 = await K.emailChannel({}, {}); delete process.env.SIDES_TICKET_EMAIL; return r.sent === false && r.reason === "email_off" && r2.sent === false && r2.reason === "no_provider"; });
T("DELETE (seller cancels) a held listing -> removed + returned:true", async () => {
  const l = held(); const { r, j } = await L("DELETE", { id: l.id }); return r.statusCode === 200 && j.returned === true && row(l.id).status === "removed" && row(l.id).custody_check.out.why === "cancelled"; });
T("DELETE of a sold listing -> 404, ticket stays with its buyer", async () => {
  const l = held({ status: "sold" }); await K.deliverToBuyer(l.id, "o-13"); const { r } = await L("DELETE", { id: l.id }); return r.statusCode === 404 && row(l.id).custody_check.out.to === "buyer"; });
T("public list: no client_id, payout wallet, QR path, custody email or custody detail", async () => {
  DB.profiles.push({ id: "seller-1", display_name: "Test", created_at: "2026-11-01T00:00:00Z", blocked_at: null });
  const l = held(); const { j } = await L("GET", {}); const x = j.listings.find(y => y.id === l.id), s = JSON.stringify(j.listings);
  return x && !("client_id" in x) && !("payout_wallet" in x) && !("qr_path" in x) && !("custody_email" in x) && !("custody_check" in x) && !/custody\/|claim|So1/.test(s) && x.seller && !("solana_address" in x.seller); });
(async () => {
  let bad = 0;
  for (const [n, f] of cases) { let ok = false, err = ""; try { ok = await f(); } catch (e) { err = " · " + String(e && e.stack || e).split("\n").slice(0, 2).join(" | "); } if (!ok) bad++; console.log((ok ? "ok   " : "FAIL ") + n + err); }
  console.log(cases.length - bad + "/" + cases.length); process.exit(bad ? 1 : 0);
})();
