// Two custody flows (5-dic-2026, Redox). docs/custodia-dos-flujos.md
//   FLOW A "platform": the ticket lives in an account tied to an email (Luma; the event's own ticket site). The seller TRANSFERS
//     it inside that platform to the listing's Dentro address (api/_custody.js processInbound detects and checks the transfer
//     email). If the email is a claim link (Luma), Dentro still has to ACCEPT it: custody "claim" + a "claim" task; once accepted
//     the ticket is Dentro's (custody "held") and the listing goes live. Sold -> a "deliver" task: Dentro transfers it inside the
//     platform to the email the buyer gave. Cancelled / refunded before that -> a "return" task to the seller's email.
//     Dentro NEVER forwards the original email or its link: for this flow no file or link is ever handed to anyone.
//     Who does the tasks: the automation worker (tools/custodio_luma.py, only with SIDES_LUMA_AUTOMATION=1; OFF today) or an
//     admin (Admin > Transfers, one button per task). Test app: sample tickets are done at once by the "simulator".
//   FLOW B "upload": a loose QR / PDF / Wallet pass. The seller uploads it when publishing (no email involved); Dentro keeps it
//     private; sold -> the buyer gets it in My tickets (same delivery as api/_custody.js §2c); cancelled or refunded -> the file is
//     DELETED from Dentro's storage (the seller still has their copy).
// Tables/columns: schema_v17_custody_flows.sql (listings.custody_flow/custody_platform/return_email, orders.ticket_email,
// custody_tasks).
const crypto = require("crypto");
const A = require("./_auth");
const Q = require("./_qr");
const { net } = require("./_net");

const PLATFORMS = {
  // Luma's own senders: noreply@luma-mail.com (event notifications) and support@luma.com (codes, account). The exact sender of
  // the TRANSFER email is not verified with a real one yet: confirm and narrow with SIDES_CUSTODY_RULES before opening.
  luma: { name: "Luma", senders: ["luma-mail.com", "luma.com", "lu.ma"], links: ["luma.com", "lu.ma"] },
  event: { name: "the event's ticket site", senders: null, links: null }, // = the event's own rules (api/_custody.js RULES)
};
const env = k => String(process.env[k] == null ? "" : process.env[k]).trim();
const automation = p => p === "luma" && env("SIDES_LUMA_AUTOMATION") === "1"; // OFF: no Luma account wired in yet
const nowIso = () => new Date().toISOString();
const sha = s => crypto.createHash("sha256").update(s).digest("hex");

// e-mail given by a person (buyer's / seller's account email on the platform). Lowercase, sane, and never a Dentro address.
const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
function normEmail(s, n) {
  const e = String(s == null ? "" : s).trim().toLowerCase();
  if (e.length < 6 || e.length > 200 || !EMAIL.test(e) || /\.\./.test(e)) return null;
  n = n || net();
  const [lp, dom] = e.split("@");
  if (n.custodyMode === "plus" && n.custodyMailbox) { const [ml, md] = n.custodyMailbox.split("@"); if (dom === md && lp.split("+")[0].replace(/\./g, "") === ml.replace(/\./g, "")) return null; }
  if (n.custodyDomain && n.custodyMode !== "plus" && (dom === n.custodyDomain || dom.endsWith("." + n.custodyDomain))) return null;
  return e;
}
const mask = e => { if (!e) return null; const [a, d] = e.split("@"); return (a.length <= 2 ? a[0] + "*" : a.slice(0, 2) + "***") + "@" + d; };

// ---------------------------------------------------------------- storage (private bucket "qr")
const base = () => process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr";
const keyH = () => { const k = process.env.SUPABASE_SERVICE_ROLE_KEY; return { apikey: k, authorization: "Bearer " + k }; };
async function put(path, buf, mime) {
  const r = await fetch(base() + "/" + path, { method: "POST", headers: Object.assign(keyH(), { "content-type": mime, "x-upsert": "true" }), body: buf });
  if (!r.ok) throw A.err("upload_failed", 502);
}
// delete objects (Supabase: DELETE /object/<bucket> {prefixes:[...]}); never throws, returns how many were asked
async function del(paths) {
  paths = (paths || []).filter(p => typeof p === "string" && p && !p.includes(".."));
  if (!paths.length) return 0;
  try { await fetch(base(), { method: "DELETE", headers: Object.assign(keyH(), { "content-type": "application/json" }), body: JSON.stringify({ prefixes: paths }) }); } catch (_) {}
  return paths.length;
}

// ---------------------------------------------------------------- FLOW B: the uploaded ticket file
const MAGIC = { png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8, 0xff], pdf: [0x25, 0x50, 0x44, 0x46], pkpass: [0x50, 0x4b, 0x03, 0x04] };
const MIME = { png: "image/png", jpg: "image/jpeg", pdf: "application/pdf", pkpass: "application/vnd.apple.pkpass" };
const MAX_UPLOAD = 1.6e6; // bytes of the file (base64 ~2.2 MB: inside Vercel's 4.5 MB body limit)
// data URL -> {ext, mime, buf} | {error}
function parseTicketFile(dataUrl, name) {
  const m = /^data:([a-z0-9.+\/-]*);base64,([A-Za-z0-9+/=]+)$/i.exec(String(dataUrl || ""));
  if (!m) return { error: "bad_ticket_file" };
  const buf = Buffer.from(m[2], "base64");
  if (buf.length < 100) return { error: "bad_ticket_file" };
  if (buf.length > MAX_UPLOAD) return { error: "ticket_file_too_big" };
  const is = k => MAGIC[k].every((b, i) => buf[i] === b);
  let ext = is("png") ? "png" : is("jpg") ? "jpg" : is("pdf") ? "pdf" : null;
  if (!ext && is("pkpass")) { // a zip: only a Wallet pass (pass.json inside, by name/type) is accepted
    if (/pkpass/i.test(m[1]) || /\.pkpass$/i.test(String(name || "")) || buf.includes(Buffer.from("pass.json"))) ext = "pkpass";
  }
  if (!ext) return { error: "ticket_file_type" };
  return { ext, mime: MIME[ext], buf };
}
// the proof of one upload: images must contain a readable QR (the buyer gets a clean copy of it); PDF/pass as they are.
// fingerprints are the SAME as the email pipeline's (api/_custody.js proofOf) so a ticket can't be both uploaded and emailed.
// 5-dic (Redox: Luma only) opts.luma = { evt }: the ticket must be THAT Luma event's check-in QR (image or Wallet pass); PDFs are
// out (Luma tickets are a QR). A Wallet pass is reduced to its QR: the buyer gets a clean QR, never the pass (it carries the
// seller's name and a token for Luma's pass service). Same fingerprint for the image and the pass of one ticket.
// 5-dic 16:37 (Redox) opts.profile = the event's ticket profile (api/_ticket_profiles.json) when its ticket is NOT on Luma: only
// the file types it lists; a QR (image or Wallet pass) must not be another platform's ticket (a Luma QR for TOKEN2049 -> no) and
// goes live only if it matches the profile's known format; otherwise (format not known yet, PDF that Dentro can't read) the
// listing waits in custody "review" for Admin. Same fingerprints as below (duplicates across sellers/flows are caught).
function proofOfProfile(f, prof) {
  const PR = require("./_profiles"), acc = prof.accept || [], kindOk = f.ext === "pdf" ? acc.includes("pdf") : f.ext === "pkpass" ? acc.includes("pkpass") : acc.includes("image");
  if (!kindOk) return { error: "ticket_file_type_event" };
  let text = null, via = null, d = null;
  if (f.ext === "pdf") return { kind: "pdf", fp: sha("custody-v1|file|" + sha256hex(f.buf)), review: "pdf_unchecked", code: { platform: prof.platform } };
  if (f.ext === "pkpass") { const pm = Q.passMessage(f.buf); if (pm.error) return { error: pm.error }; text = pm.message; via = "pkpass"; }
  else { d = Q.decode({ mime: f.mime, buf: f.buf }); if (!d.text) return { error: d.error || "ticket_unreadable" }; text = d.text; via = "image"; }
  const c = PR.checkCode(prof, text); if (!c.ok) return { error: c.error, platform: c.platform };
  return Object.assign({ kind: "qr", fp: sha("custody-v1|qr|" + text), clean: Q.regenPng(d && d.bytes && d.bytes.length ? d.bytes : text), review: c.review || null,
    code: { platform: prof.platform, via, len: text.length, url: /^https?:\/\//i.test(text) ? (() => { try { return new URL(text).hostname; } catch (_) { return null; } })() : null } }, d ? { d } : {});
}
function proofOfUpload(f, opts) {
  if (opts && !opts.luma && opts.profile) return proofOfProfile(f, opts.profile);
  const want = opts && opts.luma && opts.luma.evt;
  if (want && f.ext === "pdf") return { error: "ticket_not_luma_qr" };
  if (want && f.ext === "pkpass") {
    const pm = Q.passMessage(f.buf); if (pm.error) return { error: pm.error };
    const p = Q.parseLuma(pm.message); if (!p.ok) return { error: p.error };
    if (p.evt !== want) return { error: "qr_wrong_event", evt: p.evt };
    return { kind: "qr", ...qrFp(pm.message), clean: Q.regenPng(pm.message), review: p.odd || p.suspect || null, luma: { evt: p.evt, key_type: p.key_type, odd: p.odd || null, via: "pkpass", pass: { manifest_ok: pm.manifest_ok, signed: pm.signed, pass_type: pm.pass_type, web_service_host: pm.web_service_host } } };
  }
  if (f.ext === "png" || f.ext === "jpg") {
    const d = Q.decode({ mime: f.mime, buf: f.buf });
    if (!d.text) return { error: d.error || "ticket_unreadable" };
    let luma = null;
    let review = null;
    if (want) { const p = Q.parseLuma(d.text); if (!p.ok) return { error: p.error }; if (p.evt !== want) return { error: "qr_wrong_event", evt: p.evt }; luma = { evt: p.evt, key_type: p.key_type, odd: p.odd || null, via: "image" }; review = p.odd || p.suspect || null; }
    return Object.assign({ kind: "qr", ...qrFp(d.text), clean: Q.regenPng(d.bytes && d.bytes.length ? d.bytes : d.text), d, review }, luma ? { luma } : {});
  }
  return { kind: f.ext, fp: sha("custody-v1|file|" + sha256hex(f.buf)) };
}
// Fingerprint of a ticket's QR. The same Luma ticket can be written in many ways (lu.ma, www., a slash, "#x"): what counts is its event
// and key, never the text. alt = how the same ticket may already be stored (text fingerprints before 23-dic, side-event QRs).
function qrFp(text) {
  const p = Q.parseLuma(text), old = sha("custody-v1|qr|" + text); if (!p.ok) return { fp: old };
  let key = null; try { key = new URL(String(text).trim()).searchParams.get("pk"); } catch (_) {}
  return { fp: sha("custody-v1|luma|" + p.evt + "|" + (key || p.canonical)), alt: { fp: old, qr_hash: p.hash } };
}
const sha256hex = b => crypto.createHash("sha256").update(b).digest("hex");
async function duplicateOf(fp, exceptId, alt) {
  const rest = (exceptId ? "&id=neq." + exceptId : "") + "&status=in.(active,reserved,sold,review)&select=id,seller_id&limit=1";
  const r = await A.sb("listings?custody_fp=" + (alt ? "in.(" + fp + "," + alt.fp + ")" : "eq." + fp) + rest);
  return r && r[0] || (alt && ((await A.sb("listings?qr_hash=eq." + alt.qr_hash + rest)) || [])[0]) || null;
}
// store the upload of a just-created listing and put it live (custody held). Returns the listing patch or throws.
async function storeUpload(listingId, f, pf) {
  const dir = "custody/" + listingId + "/upload", files = [];
  if (pf.kind === "qr") {
    await put(dir + "-0.png", pf.clean, "image/png"); files.push(dir + "-0.png");          // what the buyer gets: a clean QR
    await put(dir + "-orig." + f.ext, f.buf, f.mime); files.push(dir + "-orig." + f.ext);  // the seller's image: evidence only
  } else { await put(dir + "-0." + f.ext, f.buf, f.mime); files.push(dir + "-0." + f.ext); }
  const check = Object.assign({ v: 1, flow: "upload", at: nowIso(), proof: pf.kind, files, bytes: f.buf.length }, pf.luma ? { luma: pf.luma } : {}, pf.code ? { code: pf.code } : {}, pf.review ? { review: pf.review } : {});
  const custody = pf.review ? "review" : "held"; // 5-dic: format not known yet / PDF -> Admin checks it before it goes live
  let r;
  try {
    r = await A.sb("listings?id=eq." + listingId + "&custody=eq.send&select=id,custody", { method: "PATCH", body: { custody, custody_fp: pf.fp, custody_check: check, custody_at: nowIso(), custody_reason: pf.review || null, updated_at: nowIso() }, headers: { prefer: "return=representation" } });
  } catch (e) { if (e.message === "conflict") { await del(files); throw A.err("ticket_duplicate", 409); } throw e; }
  return { ok: !!(r && r.length), check, custody, reason: pf.review || null };
}
// FLOW B cancelled / refunded: delete the files from storage. -> the paths deleted
async function deleteUpload(l) {
  const ck = l.custody_check || {}, files = (ck.files || []).filter(p => String(p).startsWith("custody/" + l.id + "/"));
  await del(files);
  return files;
}

// ---------------------------------------------------------------- FLOW A: the transfer tasks
const TCOLS = "id,listing_id,order_id,action,platform,to_email,status,attempts,last_error,done_by,created_at,updated_at,done_at";
async function chat(orderId, body) { if (!orderId) return; try { await A.sb("chat_messages", { method: "POST", body: { room: "order:" + orderId, body: body.slice(0, 1000), kind: "sys" } }); } catch (_) {} }
// test app only: tickets that came from the sample email (the simulator's link host) are "transferred" at once
function simulated(l) {
  const K = require("./_custody"), ck = (l && l.custody_check) || {};
  return !!net().custodySim && (ck.sample === true || ck.link_host === K.SAMPLE_DOMAIN);
}
async function findTask(listingId, action, orderId) {
  const r = await A.sb("custody_tasks?listing_id=eq." + listingId + "&action=eq." + action + (orderId ? "&order_id=eq." + orderId : "&order_id=is.null") + "&status=neq.cancelled&select=" + TCOLS + "&order=id.desc&limit=1");
  return r && r[0] || null;
}
// one live task per (listing, action, order); a second call returns the same task. opts {status, error}
async function addTask(l, action, orderId, toEmail, opts) {
  opts = opts || {};
  const row = { listing_id: l.id, order_id: orderId || null, action, platform: l.custody_platform || "luma", to_email: toEmail || null, status: opts.status || "pending", last_error: opts.error || null, updated_at: nowIso() };
  let t;
  try { const r = await A.sb("custody_tasks?select=" + TCOLS, { method: "POST", body: row, headers: { prefer: "return=representation" } }); t = r && r[0]; }
  catch (e) { if (e.message !== "conflict") throw e; return findTask(l.id, action, orderId); }
  if (!t) return null;
  if (action === "deliver") await chat(orderId, toEmail ? "Dentro is transferring your ticket on " + pname(t.platform) + " to " + mask(toEmail) + ". You'll get an email from " + pname(t.platform) + " to claim it." : "Dentro needs the email where you want this ticket: open the ticket in My tickets and add it.");
  if (t.status === "pending" && (t.action !== "deliver" || t.to_email) && simulated(l)) t = await completeTask(t.id, "simulator") || t;
  return t;
}
const pname = p => (PLATFORMS[p] || PLATFORMS.luma).name;
// a task is done (worker or admin): its effects on the listing / the order chat
async function completeTask(id, by) {
  const r = await A.sb("custody_tasks?id=eq." + id + "&status=in.(pending,working,failed)&select=" + TCOLS, { method: "PATCH", body: { status: "done", done_by: String(by || "admin").slice(0, 60), done_at: nowIso(), updated_at: nowIso(), last_error: null }, headers: { prefer: "return=representation" } });
  const t = r && r[0]; if (!t) return null;
  if (t.action === "claim") { // Dentro owns the ticket now: the listing goes live
    try { await A.sb("listings?id=eq." + t.listing_id + "&custody=eq.claim", { method: "PATCH", body: { custody: "held", custody_at: nowIso(), updated_at: nowIso() } }); }
    catch (e) { if (e.message !== "conflict") throw e; await A.sb("listings?id=eq." + t.listing_id + "&custody=eq.claim", { method: "PATCH", body: { custody: "review", custody_reason: "duplicate_ticket", updated_at: nowIso() } }); }
    // the seller cancelled while Dentro was accepting it: Dentro owns it now, so it goes straight back
    const l = await require("./_custody").custodyRow(t.listing_id);
    const out = l && l.custody_check && l.custody_check.out;
    if (l && (l.status === "removed" || (out && out.to === "seller"))) {
      if (out && out.unclaimed) { const ck = Object.assign({}, l.custody_check, { out: Object.assign({}, out, { unclaimed: false }) }); await A.sb("listings?id=eq." + l.id, { method: "PATCH", body: { custody_check: ck } }).catch(() => null); }
      await addTask(l, "return", null, l.return_email || null, l.return_email ? null : { status: "failed", error: "no_return_email" });
    }
  }
  if (t.action === "deliver") await chat(t.order_id, "Done: " + pname(t.platform) + " has sent the ticket to " + mask(t.to_email) + ". Open the email from " + pname(t.platform) + " and claim it (\"Claim your tickets\", sign in with any account). Until you claim it, it isn't in your name.");
  return t;
}
async function failTask(id, by, error) {
  const cur = (await A.sb("custody_tasks?id=eq." + id + "&select=attempts&limit=1")) || [];
  if (!cur[0]) return null;
  const r = await A.sb("custody_tasks?id=eq." + id + "&status=in.(pending,working)&select=" + TCOLS, { method: "PATCH", body: { status: "failed", attempts: (cur[0].attempts || 0) + 1, last_error: String(error || "failed").slice(0, 300), done_by: String(by || "admin").slice(0, 60), updated_at: nowIso() }, headers: { prefer: "return=representation" } });
  return r && r[0] || null;
}
async function retryTask(id) {
  const r = await A.sb("custody_tasks?id=eq." + id + "&status=eq.failed&select=" + TCOLS, { method: "PATCH", body: { status: "pending", updated_at: nowIso() }, headers: { prefer: "return=representation" } });
  return r && r[0] || null;
}
async function cancelTasks(listingId, action, orderId) {
  return (await A.sb("custody_tasks?listing_id=eq." + listingId + "&action=eq." + action + (orderId ? "&order_id=eq." + orderId : "") + "&status=in.(pending,working,failed)&select=id", { method: "PATCH", body: { status: "cancelled", updated_at: nowIso() }, headers: { prefer: "return=representation" } })) || [];
}
// the buyer sets / changes the email before the transfer is done
async function setBuyerEmail(o, email, l) {
  await A.sb("orders?id=eq." + o.id, { method: "PATCH", body: { ticket_email: email, updated_at: nowIso() } });
  const t = await findTask(l.id, "deliver", o.id);
  if (!t) return null;
  if (t.status === "done") throw A.err("ticket_already_transferred", 409);
  if (t.to_email === email) return t;
  if (t.status === "working") throw A.err("transfer_in_progress", 409);
  await A.sb("custody_tasks?id=eq." + t.id + "&status=in.(pending,failed)", { method: "PATCH", body: { status: "cancelled", updated_at: nowIso() } });
  return addTask(l, "deliver", o.id, email);
}
// what the holder sees for a FLOW A ticket (no file, no link: the ticket moves inside the platform)
async function platformView(l, viewer) {
  const out = (l.custody_check || {}).out || null, P = l.custody_platform || "luma";
  const tasks = (await A.sb("custody_tasks?listing_id=eq." + l.id + "&status=neq.cancelled&select=" + TCOLS + "&order=id.desc&limit=20").catch(() => [])) || [];
  const v = { flow: "platform", platform: P, platform_name: pname(P), kind: "transfer", why: out ? out.why : null, at: out ? out.at : null, files: [], link: null };
  const tv = t => t ? { state: t.status === "pending" && !t.to_email ? "need_email" : t.status, to: t.to_email, at: t.done_at || t.updated_at, by: t.done_by === "simulator" ? "simulator" : t.done_by ? "dentro" : null } : null;
  if (viewer.role === "buyer") {
    if (!(out && out.to === "buyer" && out.order === viewer.order)) return Object.assign(v, { status: "elsewhere" });
    return Object.assign(v, { status: "delivered", transfer: tv(tasks.find(t => t.action === "deliver" && t.order_id === viewer.order)) || { state: "need_email" } });
  }
  if (out && out.to === "seller") { const t = tasks.find(x => x.action === "return"); return Object.assign(v, { status: "returned", unclaimed: !!out.unclaimed, transfer: t ? Object.assign(tv(t), { to: t.to_email }) : null }); }
  if (out && out.to === "buyer") { const t = tasks.find(x => x.action === "deliver" && x.order_id === out.order); return Object.assign(v, { status: "delivered", transfer: t ? Object.assign(tv(t), { to: mask(t.to_email) }) : null }); }
  const c = tasks.find(t => t.action === "claim");
  return Object.assign(v, { status: l.custody === "held" ? "held" : l.custody === "claim" ? "claiming" : "waiting", claim: c ? tv(c) : null });
}

const claimGate = () => env("SIDES_LUMA_CLAIM_GATE") === "1";
module.exports = { qrFp, claimGate, PLATFORMS, automation, normEmail, mask, put, del, parseTicketFile, proofOfUpload, duplicateOf, storeUpload, deleteUpload,
  addTask, findTask, completeTask, failTask, retryTask, cancelTasks, setBuyerEmail, platformView, simulated, pname, TCOLS, MAX_UPLOAD };
