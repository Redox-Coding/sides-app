// Offline test of the two custody flows (5-dic-2026, Redox; api/_flows.js, docs/custodia-dos-flujos.md):
//   A "platform" (Luma / the event's site): publish with the seller's email, transfer email -> claim -> held, sale -> deliver task
//     to the buyer's email, cancel / refund -> return task, buyer changes email, worker endpoint gated by SIDES_LUMA_AUTOMATION.
//   B "upload" (QR / PDF / Wallet pass): publish with the file -> held, duplicates, bad files, sale -> buyer gets the clean QR,
//     cancel / refund -> the file is DELETED from storage. Side-event QR listing cancelled -> its QR files deleted.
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

// ---------------- FLOW B: upload
T("B upload PNG with a QR -> live at once (held), clean QR + original kept private, no custody email", async () => {
  const { status, j } = await publish({ flow: "upload", ticket_file: dataUrl("image/png", qrPng("TICKET-B-1")), ticket_name: "t.png" });
  const l = row(j.listing.id);
  return status === 201 && j.listing.custody === "held" && j.listing.custody_email === null && l.custody_flow === "upload" && l.custody_check.proof === "qr"
    && FILES["custody/" + l.id + "/upload-0.png"] && FILES["custody/" + l.id + "/upload-orig.png"] && K.handFiles(l).length === 1 && K.handFiles(l)[0].name === "ticket-1.png"; });
T("B the same QR again (another seller) -> 409 ticket_duplicate, nothing stored", async () => {
  const n = DB.listings.length; const { status, j } = await publish({ flow: "upload", ticket_file: dataUrl("image/png", qrPng("TICKET-B-1")) }, "seller-2");
  return status === 409 && j.error === "ticket_duplicate" && DB.listings.length === n; });
T("B the same ticket as a held EMAIL ticket (same QR fingerprint as the pipeline) -> 409", async () => {
  const fp = crypto.createHash("sha256").update("custody-v1|qr|TICKET-EMAILED").digest("hex");
  DB.listings.push({ id: crypto.randomUUID(), seller_id: "seller-2", kind: "transfer", status: "active", custody: "held", custody_fp: fp });
  const { status } = await publish({ flow: "upload", ticket_file: dataUrl("image/png", qrPng("TICKET-EMAILED")) }); return status === 409; });
T("B PDF and Wallet pass accepted as they are", async () => {
  const a = await publish({ flow: "upload", ticket_file: dataUrl("application/pdf", pdf("one")), ticket_name: "ticket.pdf" });
  const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("pass.json" + "y".repeat(200))]);
  const b = await publish({ flow: "upload", ticket_file: dataUrl("application/vnd.apple.pkpass", zip), ticket_name: "t.pkpass" });
  return a.status === 201 && row(a.j.listing.id).custody_check.proof === "pdf" && b.status === 201 && row(b.j.listing.id).custody_check.proof === "pkpass"; });
T("B bad files: GIF 400 ticket_file_type · >1.6 MB 413 · image without a QR 422 · random zip 400", async () => {
  const gif = await publish({ flow: "upload", ticket_file: dataUrl("image/gif", Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(200)])) });
  const big = await publish({ flow: "upload", ticket_file: dataUrl("application/pdf", Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(1.7e6)])) });
  const blank = await publish({ flow: "upload", ticket_file: dataUrl("image/png", blankPng()) });
  const zip = await publish({ flow: "upload", ticket_file: dataUrl("application/zip", Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(300)])), ticket_name: "x.zip" });
  return gif.status === 400 && gif.j.error === "ticket_file_type" && big.status === 413 && blank.status === 422 && zip.status === 400; });
T("B sold -> buyer gets the clean QR only (never the seller's original image)", async () => {
  const { j } = await publish({ flow: "upload", ticket_file: dataUrl("image/png", qrPng("TICKET-B-SALE")) }); const l = row(j.listing.id), o = order(l);
  l.status = "sold"; await K.deliverToBuyer(l.id, o.id); const v = await K.ticketView(row(l.id), { role: "buyer", order: o.id });
  const f = await K.ticketFile(row(l.id), 0);
  return v.status === "delivered" && v.files.length === 1 && f && f.mime === "image/png" && !v.files.some(x => /orig/.test(x.name)); });
T("B seller cancels -> the file is DELETED from storage, seller sees 'deleted', nothing to download", async () => {
  const { j } = await publish({ flow: "upload", ticket_file: dataUrl("application/pdf", pdf("cancel")) }); const id = j.listing.id; DELETED = [];
  USER = "seller-1"; const d = await call("listings.js", "DELETE", { id });
  const l = row(id), v = await K.ticketView(l, { role: "seller" });
  return d.status === 200 && d.j.returned === true && DELETED.includes("custody/" + id + "/upload-0.pdf") && !FILES["custody/" + id + "/upload-0.pdf"] && l.custody_check.files.length === 0 && l.custody_check.out.deleted === true && v.status === "returned" && v.deleted === true && v.files.length === 0; });
T("B refund after delivery -> deleted too; the buyer can't open it any more", async () => {
  const { j } = await publish({ flow: "upload", ticket_file: dataUrl("image/png", qrPng("TICKET-B-REF")) }); const l = row(j.listing.id), o = order(l); l.status = "sold";
  await K.deliverToBuyer(l.id, o.id); DELETED = []; const back = await K.returnToSeller(l.id, "refunded", o.id);
  const vb = await K.ticketView(row(l.id), { role: "buyer", order: o.id }), f = await K.ticketFile(row(l.id), 0);
  return back && back.deleted && DELETED.length === 2 && vb.status === "elsewhere" && f === null; });
T("B side-event QR listing cancelled -> its QR files (clean, crop, screenshot) deleted", async () => {
  const id = crypto.randomUUID(); DB.listings.push({ id, seller_id: "seller-1", kind: "qr", status: "active", qr_path: id + ".png", qr_orig_path: id + "-orig.png" });
  FILES[id + ".png"] = Buffer.from("a"); FILES[id + "-crop.png"] = Buffer.from("b"); FILES[id + "-orig.png"] = Buffer.from("c"); DELETED = [];
  USER = "seller-1"; const d = await call("listings.js", "DELETE", { id });
  return d.status === 200 && d.j.deleted === 3 && !FILES[id + ".png"] && !FILES[id + "-crop.png"] && !FILES[id + "-orig.png"] && row(id).qr_path === null; });

// ---------------- FLOW A: platform
T("A publish needs a valid seller email (bad / Dentro's own address -> 400) and a known platform", async () => {
  const a = await publish({ flow: "platform", platform: "luma", return_email: "nope" });
  const b = await publish({ flow: "platform", platform: "luma", return_email: "t-abc@custody.dentro.test" });
  const c = await publish({ flow: "platform", platform: "ticketmaster", return_email: "me@example.org" });
  const d = await publish({ flow: "platform", platform: "luma", return_email: "Seller.One@Example.org" });
  const l = d.j && row(d.j.listing.id);
  return a.status === 400 && a.j.error === "bad_return_email" && b.status === 400 && c.status === 400 && c.j.error === "bad_platform" && d.status === 201 && l.custody === "send" && l.custody_flow === "platform" && l.custody_platform === "luma" && l.return_email === "seller.one@example.org" && /@custody\.dentro\.test$/.test(d.j.listing.custody_email); });
T("A test app: sample Luma transfer email -> claim -> accepted by the simulator -> held (live)", async () => {
  const { j } = await publish({ flow: "platform", platform: "luma", return_email: "seller@example.org" }); USER = "seller-1";
  const s = await call("listings.js", "POST", { custody_sim: "1" }, { id: j.listing.id, scenario: "valid" });
  const l = row(j.listing.id), c = tasks(l.id, "claim");
  return s.status === 200 && s.j.verdict === "claim" && s.j.scenario === "link" && l.custody === "held" && c.length === 1 && c[0].status === "done" && c[0].done_by === "simulator"; });
T("A a real (non-sample) claim waits for Dentro: claim task pending, listing not live; admin marks it done -> held", async () => {
  const l = { id: crypto.randomUUID(), seller_id: "seller-1", kind: "transfer", event_id: "token27", status: "active", custody: "claim", custody_flow: "platform", custody_platform: "luma", return_email: "s@example.org", custody_check: { link_host: "luma.com", files: [] } };
  DB.listings.push(l); const t = await F.addTask(l, "claim", null, null);
  const before = row(l.id).custody, done = await F.completeTask(t.id, "Redox");
  return t.status === "pending" && before === "claim" && done && done.status === "done" && row(l.id).custody === "held"; });
function heldPlatform(extra) { const l = Object.assign({ id: crypto.randomUUID(), seller_id: "seller-1", kind: "transfer", event_id: "token27", tier: "General Admission", status: "active", custody: "held", custody_flow: "platform", custody_platform: "luma", return_email: "seller@example.org", custody_check: { proof: "link", link_host: "luma.com", files: ["custody/x/abc-link.txt"] } }, extra || {}); DB.listings.push(l); return l; }
T("A sold -> a deliver task to the buyer's email; the buyer gets NO file and NO link (never the original email)", async () => {
  const l = heldPlatform(), o = order(l, "buyer@example.org"); l.status = "sold";
  await K.deliverToBuyer(l.id, o.id); const d = tasks(l.id, "deliver"), v = await K.ticketView(row(l.id), { role: "buyer", order: o.id });
  return d.length === 1 && d[0].to_email === "buyer@example.org" && d[0].status === "pending" && v.flow === "platform" && v.status === "delivered" && v.transfer.state === "pending" && v.files.length === 0 && v.link === null && K.handFiles(row(l.id)).length === 0 && DB.chat_messages.some(m => m.room === "order:" + o.id && /transferring your ticket on Luma to bu\*\*\*@example.org/.test(m.body)); });
T("A buyer without an email yet -> task waits ('need_email'); giving it starts the transfer; changing it later re-targets; after done -> 409", async () => {
  const l = heldPlatform(), o = order(l, null); l.status = "sold"; await K.deliverToBuyer(l.id, o.id);
  const v0 = await K.ticketView(row(l.id), { role: "buyer", order: o.id });
  await F.setBuyerEmail(o, "first@example.org", row(l.id)); const t2 = await F.setBuyerEmail(o, "second@example.org", row(l.id));
  const live = tasks(l.id, "deliver").filter(t => t.status !== "cancelled");
  await F.completeTask(t2.id, "Redox"); let err = null; try { await F.setBuyerEmail(o, "third@example.org", row(l.id)); } catch (e) { err = e.message; }
  return v0.transfer.state === "need_email" && live.length === 1 && live[0].to_email === "second@example.org" && err === "ticket_already_transferred"; });
T("A seller cancels a held ticket -> a return task to the seller's email (transfer back inside the platform)", async () => {
  const l = heldPlatform(); USER = "seller-1"; const d = await call("listings.js", "DELETE", { id: l.id }); const r = tasks(l.id, "return");
  const v = await K.ticketView(row(l.id), { role: "seller" });
  return d.status === 200 && d.j.returned === true && r.length === 1 && r[0].to_email === "seller@example.org" && r[0].status === "pending" && v.status === "returned" && v.transfer.to === "seller@example.org" && !v.files.length; });
T("A seller cancels while Dentro is still accepting it -> claim cancelled, nothing to return (the seller still owns it)", async () => {
  const l = heldPlatform({ custody: "claim" }); await F.addTask(l, "claim", null, null); USER = "seller-1"; await call("listings.js", "DELETE", { id: l.id });
  return tasks(l.id, "claim")[0].status === "cancelled" && tasks(l.id, "return").length === 0 && row(l.id).custody_check.out.unclaimed === true; });
T("A claim finished AFTER the seller cancelled -> it goes straight back (return task)", async () => {
  const l = heldPlatform({ custody: "claim" }); const c = await F.addTask(l, "claim", null, null);
  await A.sb("custody_tasks?id=eq." + c.id, { method: "PATCH", body: { status: "working" } }); // the worker is on it
  USER = "seller-1"; await call("listings.js", "DELETE", { id: l.id }); // working tasks are cancelled too…
  await A.sb("custody_tasks?id=eq." + c.id, { method: "PATCH", body: { status: "working" } }); // …but the browser already accepted it
  await F.completeTask(c.id, "worker");
  return tasks(l.id, "return").length === 1 && tasks(l.id, "return")[0].to_email === "seller@example.org" && row(l.id).custody_check.out.unclaimed === false; });
T("A refund BEFORE the transfer to the buyer -> deliver cancelled + return to the seller", async () => {
  const l = heldPlatform(), o = order(l, "b1@example.org"); l.status = "sold"; await K.deliverToBuyer(l.id, o.id);
  const back = await K.returnToSeller(l.id, "refunded", o.id);
  return back && back.to === "seller" && tasks(l.id, "deliver")[0].status === "cancelled" && tasks(l.id, "return")[0].status === "pending"; });
T("A refund AFTER the buyer got it on the platform -> can't be pulled back: failed return task for the admin, buyer keeps it", async () => {
  const l = heldPlatform(), o = order(l, "b2@example.org"); l.status = "sold"; await K.deliverToBuyer(l.id, o.id);
  await F.completeTask(tasks(l.id, "deliver")[0].id, "Redox"); const back = await K.returnToSeller(l.id, "refunded", o.id);
  const r = tasks(l.id, "return");
  return back === null && r.length === 1 && r[0].status === "failed" && r[0].last_error === "already_transferred_to_buyer" && row(l.id).custody_check.out.to === "buyer"; });
T("A sample ticket (test app) sold -> the simulator transfers it at once + both chat messages", async () => {
  const l = heldPlatform({ custody_check: { proof: "link", link_host: "tickets.dentro.test", sample: true, files: [] } }), o = order(l, "b3@example.org"); l.status = "sold";
  await K.deliverToBuyer(l.id, o.id); const d = tasks(l.id, "deliver")[0], v = await K.ticketView(row(l.id), { role: "buyer", order: o.id });
  return d.status === "done" && d.done_by === "simulator" && v.transfer.state === "done" && v.transfer.by === "simulator" && DB.chat_messages.filter(m => m.room === "order:" + o.id).length === 2; });
T("A idempotent: deliver twice -> one task; the seller sees the buyer's email masked", async () => {
  const l = heldPlatform(), o = order(l, "longname@example.org"); l.status = "sold"; await K.deliverToBuyer(l.id, o.id); await K.deliverToBuyer(l.id, o.id);
  const v = await K.ticketView(row(l.id), { role: "seller" });
  return tasks(l.id, "deliver").length === 1 && v.status === "delivered" && v.transfer.to === "lo***@example.org"; });
T("A emails: normalised, plus-addressing of the Dentro mailbox refused", async () => {
  process.env.SIDES_CUSTODY_ADDRESS_MODE = "plus"; process.env.SIDES_CUSTODY_MAILBOX = "send.dentro@gmail.com";
  const a = F.normEmail(" Me@Gmail.com "), b = F.normEmail("senddentro+t-123456789012@gmail.com"), c = F.normEmail("a..b@x.com"), d = F.normEmail("x@y");
  delete process.env.SIDES_CUSTODY_ADDRESS_MODE; delete process.env.SIDES_CUSTODY_MAILBOX;
  return a === "me@gmail.com" && b === null && c === null && d === null; });
T("A worker endpoint: 404 while SIDES_LUMA_AUTOMATION is off; on + secret -> open tasks with the claim link; done -> held", async () => {
  const off = await call("listings.js", "GET", { custody_tasks: "1" }, null, { "x-dentro-secret": process.env.SIDES_CUSTODY_INBOUND_SECRET });
  process.env.SIDES_LUMA_AUTOMATION = "1";
  const l = heldPlatform({ custody: "claim", custody_check: { proof: "link", link_host: "luma.com", files: ["custody/w/abc-link.txt"] } }); FILES["custody/w/abc-link.txt"] = Buffer.from("https://luma.com/claim/XYZ\n");
  await F.addTask(l, "claim", null, null);
  const bad = await call("listings.js", "GET", { custody_tasks: "1" }, null, { "x-dentro-secret": "wrong-secret-wrong-secret-wrong" });
  const ok = await call("listings.js", "GET", { custody_tasks: "1" }, null, { "x-dentro-secret": process.env.SIDES_CUSTODY_INBOUND_SECRET });
  const mine = ok.j && ok.j.tasks.find(t => t.listing_id === l.id);
  const done = mine && await call("listings.js", "POST", { custody_task: "done" }, { id: mine.id }, { "x-dentro-secret": process.env.SIDES_CUSTODY_INBOUND_SECRET });
  delete process.env.SIDES_LUMA_AUTOMATION;
  return off.status === 404 && bad.status === 401 && mine && mine.claim_link === "https://luma.com/claim/XYZ" && done.status === 200 && row(l.id).custody === "held"; });
T("legacy listings (no flow) keep the old behaviour: files + link handed over", async () => {
  const id = crypto.randomUUID(), dir = "custody/" + id + "/m"; FILES[dir + "-0.pdf"] = pdf("legacy"); FILES[dir + "-link.txt"] = Buffer.from("https://tickets.dentro.test/claim/L\n");
  DB.listings.push({ id, seller_id: "seller-1", kind: "transfer", status: "sold", custody: "held", custody_check: { proof: "pdf", files: [dir + "-0.pdf", dir + "-link.txt"] } });
  const o = order(row(id)); await K.deliverToBuyer(id, o.id); const v = await K.ticketView(row(id), { role: "buyer", order: o.id });
  return v.status === "delivered" && v.files.length === 1 && v.link === "https://tickets.dentro.test/claim/L" && !v.flow; });

(async () => {
  let ok = 0;
  for (const [n, f] of cases) { let r = false, err = ""; try { r = await f(); } catch (e) { err = " · " + (e.stack || e.message).split("\n").slice(0, 3).join(" | "); } console.log((r ? "ok   " : "FAIL ") + n + err); if (r) ok++; }
  console.log(ok + "/" + cases.length); process.exit(ok === cases.length ? 0 : 1);
})();
