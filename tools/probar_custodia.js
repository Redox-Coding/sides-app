// Offline test of the automatic custody pipeline (api/_custody.js + api/_mail.js + the webhook in api/listings.js).
// No network, no secrets: in-memory database (tiny PostgREST filter interpreter), fake storage, fake DNS for DKIM keys.
// Usage: node tools/probar_custodia.js   -> one line per case, exit 1 if any fails.
process.env.SUPABASE_URL = "http://localhost"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.SIDES_RATE_LIMIT = "off";
const crypto = require("crypto"), { PNG } = require("pngjs");
const A = require("../api/_auth"), M = require("../api/_mail"), Q = require("../api/_qr");
// ---------------- in-memory DB
const DB = { listings: [], custody_inbound: [] }; let SEQ = 1;
function filt(rows, qs) {
  for (const [k, v] of qs) {
    if (["select", "order", "limit", "on_conflict"].includes(k)) continue;
    const get = r => { const m = /^(\w+)->>(\w+)$/.exec(k); if (m) { const o = r[m[1]]; return o && o[m[2]] != null ? String(o[m[2]]) : null; } return r[k] == null ? null : String(r[k]); };
    const [op, ...rest] = v.split("."), val = rest.join(".");
    rows = rows.filter(r => { const x = get(r); if (op === "eq") return x === val; if (op === "neq") return x !== val; if (op === "gte") return x !== null && x >= val; if (op === "lte") return x !== null && x <= val;
      if (op === "in") return val.replace(/^\(|\)$/g, "").split(",").includes(x); if (op === "is") return val === "null" ? x === null : true; throw new Error("op " + op); });
  }
  const o = qs.find(x => x[0] === "order"); if (o && /desc/.test(o[1])) rows = rows.slice().reverse();
  const l = qs.find(x => x[0] === "limit"); if (l) rows = rows.slice(0, +l[1]);
  return rows;
}
A.sb = async (path, init) => {
  init = init || {};
  const [t, q] = path.split("?"), qs = [...new URLSearchParams(q || "")];
  if (t === "rpc/rl_hit") return { ok: true };
  const T = DB[t]; if (!T) throw new Error("table " + t);
  const m = init.method || "GET";
  if (m === "GET") return JSON.parse(JSON.stringify(filt(T, qs)));
  if (m === "POST") { const row = Object.assign({ id: SEQ++ }, init.body); if (t === "custody_inbound" && T.some(r => r.msg_key === row.msg_key)) throw A.err("conflict", 409); T.push(row); return [row]; }
  if (m === "PATCH") {
    const rows = filt(T, qs);
    if (init.body.custody === "held" && init.body.custody_fp && T.some(r => r.custody_fp === init.body.custody_fp && r.custody === "held" && !rows.includes(r))) throw A.err("conflict", 409); // unique index
    for (const r of rows) Object.assign(r, init.body); return JSON.parse(JSON.stringify(rows));
  }
  throw new Error("method " + m);
};
const PUT = []; global.fetch = async (url, init) => { if (/\/storage\/v1\/object\/qr\//.test(url)) { PUT.push({ path: url.split("/qr/")[1], mime: init.headers["content-type"] }); return { ok: true }; } throw new Error("network " + url); };
// ---------------- DKIM keys (fake DNS)
const { privateKey: KEY, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const PUB = publicKey.export({ type: "spki", format: "der" }).toString("base64");
M.setResolver(async n => /^s1\._domainkey\.(token2049\.com|mail\.token2049\.com|token2049-tickets\.example|attacker\.com)$/.test(n) ? [["v=DKIM1; k=rsa; p=" + PUB]] : []);
// ---------------- helpers
const uuid = () => crypto.randomUUID();
function listing(o) { const l = Object.assign({ id: uuid(), seller_id: "seller-1", event_id: "token27", kind: "transfer", tier: "General Admission", status: "active", custody: "send", custody_fp: null }, o); DB.listings.push(l); return l; }
const alias = l => "t-" + l.id.replace(/-/g, "").slice(0, 12) + "@custody.dentro.test";
function qrPng(text) { return Q.regenPng(text, 6); }
function mail(o) {
  const B = "b" + crypto.randomBytes(6).toString("hex");
  const parts = [["text/plain; charset=utf-8", null, o.text || "You received a ticket transfer for TOKEN2049 Dubai."]].concat((o.att || []).map(a => [a.mime + "; name=\"" + a.name + "\"", a.name, a.buf]));
  if (o.html) parts.splice(1, 0, ["text/html; charset=utf-8", null, o.html]);
  let raw = ["From: " + (o.from || "TOKEN2049 <tickets@token2049.com>"), "To: " + o.to, "Subject: " + (o.subject || "Your TOKEN2049 Dubai ticket"), "Date: " + new Date().toUTCString(),
    "Message-ID: <" + (o.mid || crypto.randomBytes(8).toString("hex")) + "@token2049.com>", "MIME-Version: 1.0", "Content-Type: multipart/mixed; boundary=\"" + B + "\"", ""].join("\r\n");
  for (const [ct, fn, body] of parts) raw += "\r\n--" + B + "\r\nContent-Type: " + ct + (fn ? "\r\nContent-Disposition: attachment; filename=\"" + fn + "\"\r\nContent-Transfer-Encoding: base64\r\n\r\n" + Buffer.from(body).toString("base64").replace(/.{76}/g, "$&\r\n") : "\r\n\r\n" + body);
  raw += "\r\n--" + B + "--\r\n";
  if (o.sign !== false) raw = M.signDkim(raw, { domain: o.dkimDomain || "token2049.com", selector: "s1", key: KEY });
  if (o.tamper) raw = raw.replace(o.tamper[0], o.tamper[1]);
  return Buffer.from(raw, "latin1");
}
function res() { const r = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; this.done = true; } }; return r; }
async function hook(provider, body, headers, query) {
  delete require.cache[require.resolve("../api/listings")]; const L = require("../api/listings");
  const req = { method: "POST", url: "/api/listings?custody_inbound=" + provider, query: Object.assign({ custody_inbound: provider }, query || {}), headers: Object.assign({ "x-real-ip": "1.1.1.1" }, headers || {}), body };
  const r = res(); await L(req, r); let j = null; try { j = JSON.parse(r.body); } catch (_) {} return { status: r.statusCode, j };
}
const SECRET = crypto.randomBytes(24).toString("base64url");
const H = { "x-dentro-secret": SECRET, "content-type": "application/octet-stream" };
const lst = id => DB.listings.find(x => x.id === id);
const cases = [];
const T = (name, fn) => cases.push([name, fn]);
// ---------------- cases
T("no secret configured -> 404", async () => { delete process.env.SIDES_CUSTODY_INBOUND_SECRET; const l = listing(); const r = await hook("raw", mail({ to: alias(l), att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-A") }] }), H); return r.status === 404 && lst(l.id).custody === "send"; });
T("wrong secret -> 401", async () => { process.env.SIDES_CUSTODY_INBOUND_SECRET = SECRET; const l = listing(); const r = await hook("raw", mail({ to: alias(l) }), Object.assign({}, H, { "x-dentro-secret": "nope" })); return r.status === 401 && lst(l.id).custody === "send"; });
let VALID;
T("valid email (QR png, DKIM token2049.com) -> held, proof saved privately", async () => { const l = listing(); VALID = l; PUT.length = 0; const r = await hook("raw", mail({ to: alias(l), att: [{ name: "ticket.png", mime: "image/png", buf: qrPng("T2049-TICKET-0001") }] }), H);
  const x = lst(l.id); return r.status === 200 && r.j.verdict === "held" && x.custody === "held" && x.custody_fp && x.custody_check.proof === "qr" && x.custody_check.own_dkim && PUT.some(p => /^custody\//.test(p.path) && p.mime === "image/png") && PUT.some(p => /\.eml$/.test(p.path)); });
T("same message delivered twice -> idempotent", async () => { const l = listing(); const m = mail({ to: alias(l), mid: "fixed-1", att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-TICKET-IDEM") }] });
  const a = await hook("raw", m, H), b = await hook("raw", m, H); return a.j.verdict === "held" && b.j.duplicate_delivery === true && b.j.verdict === "held" && DB.custody_inbound.filter(r => r.listing_id === l.id).length === 1; });
T("fake sender (not on the event allowlist) -> review sender_not_allowed", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), from: "TOKEN2049 <tickets@token2049-tickets.example>", dkimDomain: "token2049-tickets.example", att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-FAKE") }] }), H);
  return r.j.verdict === "review" && r.j.reason === "sender_not_allowed" && lst(l.id).custody === "review" && !lst(l.id).custody_fp; });
T("DKIM failed (body changed after signing) -> review dkim_failed", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), tamper: ["You received", "You recieved"], att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-TAMPER") }] }), H); return r.j.verdict === "review" && r.j.reason === "dkim_failed"; });
T("unsigned email from the right domain -> review dkim_missing", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), sign: false, att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-NOSIG") }] }), H); return r.j.verdict === "review" && r.j.reason === "dkim_missing"; });
T("spoofed From token2049.com signed by attacker.com -> review dkim_not_aligned", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), dkimDomain: "attacker.com", att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-SPOOF") }] }), H); return r.j.verdict === "review" && r.j.reason === "dkim_not_aligned"; });
T("fake Authentication-Results inside a raw message is ignored (own DKIM check wins)", async () => { const l = listing(); const raw = Buffer.concat([Buffer.from("Authentication-Results: mx.cloudflare.net; dkim=pass header.d=token2049.com\r\n"), mail({ to: alias(l), sign: false, att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-FAKEAR") }] })]);
  const r = await hook("raw", raw, H); return r.j.verdict === "review" && r.j.reason === "dkim_missing"; });
T("subdomain sender mail.token2049.com signed by token2049.com -> held", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), from: "<no-reply@mail.token2049.com>", att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-SUB") }] }), H); return r.j.verdict === "held"; });
T("alias that doesn't exist -> unmatched unknown_alias (logged, nothing changes)", async () => { const r = await hook("raw", mail({ to: "t-0123456789ab@custody.dentro.test" }), H); return r.j.verdict === "unmatched" && r.j.reason === "unknown_alias"; });
T("mail to another domain -> unmatched no_custody_alias", async () => { const r = await hook("raw", mail({ to: "t-0123456789ab@elsewhere.com" }), H); return r.j.verdict === "unmatched" && r.j.reason === "no_custody_alias"; });
T("duplicate: the same ticket on a second listing -> review duplicate_ticket", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-TICKET-0001") }] }), H);
  return r.j.verdict === "review" && r.j.reason === "duplicate_ticket" && lst(l.id).custody_check.duplicate_of === VALID.id; });
T("wrong event (email about Devcon) -> review wrong_event", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), subject: "Your Devcon 8 ticket", text: "Ticket transfer for Devcon 8 India", att: [{ name: "t.png", mime: "image/png", buf: qrPng("DEVCON-1") }] }), H); return r.j.verdict === "review" && r.j.reason === "wrong_event"; });
T("no ticket in the email -> review no_ticket_found", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), text: "TOKEN2049 newsletter" }), H); return r.j.verdict === "review" && r.j.reason === "no_ticket_found"; });
T("PDF ticket -> held (proof pdf)", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), att: [{ name: "ticket.pdf", mime: "application/pdf", buf: Buffer.from("%PDF-1.4 TOKEN2049 ticket 7781 " + crypto.randomBytes(8).toString("hex")) }] }), H); return r.j.verdict === "held" && lst(l.id).custody_check.proof === "pdf"; });
T("claim/accept link only (Tixr-style) -> held, link kept out of the DB", async () => { const l = listing(); PUT.length = 0; const r = await hook("raw", mail({ to: alias(l), html: '<p>TOKEN2049 Dubai</p><a href="https://www.token2049.com/tickets/accept/AbC123?utm_source=x">Accept</a> <a href="https://www.token2049.com/privacy">Privacy</a>' }), H);
  const x = lst(l.id); return r.j.verdict === "held" && x.custody_check.proof === "link" && x.custody_check.link_host === "www.token2049.com" && !JSON.stringify(x).includes("AbC123") && PUT.some(p => /-link\.txt$/.test(p.path)); });
T("listing already held -> ignored already_held", async () => { const r = await hook("raw", mail({ to: alias(VALID), att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-AGAIN") }] }), H); return r.j.verdict === "ignored" && r.j.reason === "already_held" && lst(VALID.id).custody === "held"; });
T("review -> a later valid email lists it", async () => { const l = listing(); await hook("raw", mail({ to: alias(l), sign: false, att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-LATER") }] }), H); const a = lst(l.id).custody;
  const r = await hook("raw", mail({ to: alias(l), att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-LATER") }] }), H); return a === "review" && r.j.verdict === "held" && lst(l.id).custody_reason === null; });
T("removed listing -> ignored listing_closed", async () => { const l = listing({ status: "removed" }); const r = await hook("raw", mail({ to: alias(l), att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-RM") }] }), H); return r.j.verdict === "ignored" && r.j.reason === "listing_closed"; });
// ---------------- adapters
T("Postmark JSON (RawEmail) -> held", async () => { const l = listing(); const raw = mail({ to: alias(l), att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-PM-RAW") }] });
  const r = await hook("postmark", { FromFull: { Email: "tickets@token2049.com" }, ToFull: [{ Email: alias(l) }], Subject: "x", RawEmail: raw.toString("latin1") }, { "x-dentro-secret": SECRET, "content-type": "application/json" }); return r.j.verdict === "held"; });
T("Postmark JSON (no raw, provider says DKIM_VALID_AU) -> held via Basic auth", async () => { const l = listing();
  const r = await hook("postmark", { MessageID: "pm-" + uuid(), FromFull: { Email: "tickets@token2049.com", Name: "TOKEN2049" }, ToFull: [{ Email: alias(l) }], Subject: "TOKEN2049 Dubai ticket", TextBody: "Your TOKEN2049 ticket", Headers: [{ Name: "X-Spam-Tests", Value: "DKIM_SIGNED,DKIM_VALID,DKIM_VALID_AU,SPF_PASS" }],
    Attachments: [{ Name: "t.png", ContentType: "image/png", Content: qrPng("T2049-PM").toString("base64") }] }, { authorization: "Basic " + Buffer.from("dentro:" + SECRET).toString("base64"), "content-type": "application/json" }); return r.j.verdict === "held"; });
function multipart(fields, files) { const B = "----x" + crypto.randomBytes(6).toString("hex"); let s = ""; for (const [k, v] of Object.entries(fields)) s += "--" + B + "\r\nContent-Disposition: form-data; name=\"" + k + "\"\r\n\r\n" + v + "\r\n";
  for (const f of files || []) s += "--" + B + "\r\nContent-Disposition: form-data; name=\"" + f.name + "\"; filename=\"" + f.filename + "\"\r\nContent-Type: " + f.mime + "\r\n\r\n" + f.buf.toString("latin1") + "\r\n";
  return { body: Buffer.from(s + "--" + B + "--\r\n", "latin1"), ct: "multipart/form-data; boundary=" + B }; }
T("SendGrid Inbound Parse multipart (dkim field, Basic auth) -> held", async () => { const l = listing(); const mp = multipart({ from: "TOKEN2049 <tickets@token2049.com>", to: alias(l), subject: "TOKEN2049 Dubai ticket", text: "Ticket for TOKEN2049", dkim: "{@token2049.com : pass}", SPF: "pass", envelope: JSON.stringify({ to: [alias(l)], from: "bounce@token2049.com" }), headers: "Message-ID: <sg-" + uuid() + "@x>\nFrom: tickets@token2049.com" },
  [{ name: "attachment1", filename: "t.png", mime: "image/png", buf: qrPng("T2049-SG") }]);
  const r = await hook("sendgrid", mp.body, { "content-type": mp.ct, authorization: "Basic " + Buffer.from("dentro:" + SECRET).toString("base64") }); return r.j && r.j.verdict === "held"; });
T("the right secret in the URL (?key=) -> 401, nothing changes (#353)", async () => { const l = listing(); const r = await hook("raw", mail({ to: alias(l), att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-URL") }] }), { "content-type": "application/octet-stream" }, { key: SECRET });
  return r.status === 401 && DB.listings.find(x => x.id === l.id).custody === l.custody && l.custody !== "held"; });
T("SendGrid with provider DKIM fail -> review dkim_failed", async () => { const l = listing(); const mp = multipart({ from: "tickets@token2049.com", to: alias(l), subject: "TOKEN2049", text: "TOKEN2049 ticket", dkim: "{@token2049.com : fail}", headers: "Message-ID: <sg-" + uuid() + "@x>" }, [{ name: "attachment1", filename: "t.png", mime: "image/png", buf: qrPng("T2049-SG2") }]);
  const r = await hook("sendgrid", mp.body, { "content-type": mp.ct, authorization: "Basic " + Buffer.from("dentro:" + SECRET).toString("base64") }); return r.j && r.j.verdict === "review" && r.j.reason === "dkim_failed"; });
T("Mailgun urlencoded with body-mime -> held", async () => { const l = listing(); const raw = mail({ to: alias(l), att: [{ name: "t.png", mime: "image/png", buf: qrPng("T2049-MG") }] });
  const r = await hook("mailgun", { recipient: alias(l), sender: "bounce@token2049.com", "body-mime": raw.toString("latin1") }, { "x-dentro-secret": SECRET, "content-type": "application/x-www-form-urlencoded" }); return r.j.verdict === "held"; });
T("normalized JSON with provider auth -> held", async () => { const l = listing(); const r = await hook("normalized", { id: "n-" + uuid(), from: "tickets@token2049.com", to: [alias(l)], subject: "TOKEN2049 ticket", text: "TOKEN2049", auth: { dkim: [{ result: "pass", domain: "token2049.com" }] },
  attachments: [{ filename: "t.png", mime: "image/png", content: qrPng("T2049-N").toString("base64") }] }, { authorization: "Bearer " + SECRET, "content-type": "application/json" }); return r.j.verdict === "held"; });
T("garbage body -> 400", async () => { const r = await hook("raw", Buffer.from("x"), H); return r.status === 400; });
// ---------------- test-app simulator and main app
const K = require("../api/_custody");
T("simulator valid -> held (sample domain, real pipeline)", async () => { const l = listing({ seller_id: "p-sim" }); const o = await K.simulate({ id: "p-sim" }, l.id, "valid"); return o.verdict === "held" && lst(l.id).custody === "held" && lst(l.id).custody_check.own_dkim; });
for (const [sc, why] of [["fake_sender", "sender_not_allowed"], ["dkim_fail", "dkim_failed"], ["wrong_event", "wrong_event"], ["duplicate", "duplicate_ticket"]])
  T("simulator " + sc + " -> review " + why, async () => { const l = listing({ seller_id: "p-sim" }); const o = await K.simulate({ id: "p-sim" }, l.id, sc); return o.verdict === "review" && o.reason === why && lst(l.id).custody === "review"; });
T("simulator on someone else's listing -> 404", async () => { const l = listing({ seller_id: "other" }); try { await K.simulate({ id: "p-sim" }, l.id, "valid"); return false; } catch (e) { return e.code === 404; } });
T("main app: simulator 404 and the sample sender is NOT allowed", async () => { process.env.SIDES_NETWORK = "mainnet"; process.env.SIDES_CUSTODY_DOMAIN = "custody.dentro.events";
  let a = false; try { await K.simulate({ id: "p-sim" }, uuid(), "valid"); } catch (e) { a = e.code === 404; }
  const r = K.rulesFor("token27"); const ok = a && !r.senders.includes(K.SAMPLE_DOMAIN) && require("../api/_net").net().custodyAuto === true;
  delete process.env.SIDES_CUSTODY_INBOUND_SECRET; const off = require("../api/_net").net().custodyAuto === false;
  process.env.SIDES_CUSTODY_INBOUND_SECRET = SECRET; delete process.env.SIDES_NETWORK; delete process.env.SIDES_CUSTODY_DOMAIN; return ok && off; });
// ---------------- 4-dic · "plus" mode: ONE free mailbox (Gmail) with plus-addressing, read by tools/leer_buzon_custodia.py
const PLUS = { SIDES_CUSTODY_ADDRESS_MODE: "plus", SIDES_CUSTODY_MAILBOX: "dentro.tickets.custody@gmail.com" };
const withEnv = async (e, fn) => { const old = {}; for (const k in e) { old[k] = process.env[k]; if (e[k] == null) delete process.env[k]; else process.env[k] = e[k]; } try { return await fn(); } finally { for (const k in old) { if (old[k] == null) delete process.env[k]; else process.env[k] = old[k]; } } };
const plusAlias = (l, local, dom) => (local || "dentro.tickets.custody") + "+t-" + l.id.replace(/-/g, "").slice(0, 12) + "@" + (dom || "gmail.com");
// what Gmail puts on top of a delivered message (the sender's DKIM signature below stays valid: these headers are not signed)
function gmailWrap(raw, to, o) {
  o = o || {};
  const top = ["Delivered-To: " + to, "Received: by 2002:a05:6a10:1234:b0:5b2:1c3d:aaaa with SMTP id x1csp123;        " + new Date().toUTCString(),
    "ARC-Authentication-Results: i=1; mx.google.com;       dkim=" + (o.dkim || "pass") + " header.i=@token2049.com header.s=s1;       spf=pass smtp.mailfrom=tickets@token2049.com;       dmarc=" + (o.dmarc || "pass") + " (p=REJECT sp=REJECT dis=NONE) header.from=token2049.com",
    "Return-Path: <tickets@token2049.com>", "Received-SPF: pass (google.com: domain of tickets@token2049.com designates 1.2.3.4 as permitted sender) client-ip=1.2.3.4;",
    "Authentication-Results: mx.google.com;       dkim=" + (o.dkim || "pass") + " header.i=@token2049.com header.s=s1 header.b=AbCd;       spf=pass (google.com: domain of tickets@token2049.com designates 1.2.3.4 as permitted sender) smtp.mailfrom=tickets@token2049.com;       dmarc=" + (o.dmarc || "pass") + " (p=REJECT sp=REJECT dis=NONE) header.from=token2049.com"];
  return Buffer.concat([Buffer.from(top.join("\r\n") + "\r\n", "latin1"), raw]);
}
const ticket = n => ({ att: [{ name: "ticket.png", mime: "image/png", buf: qrPng("T2049-PLUS-" + n + "-" + crypto.randomBytes(4).toString("hex")) }] });
T("plus mode: address <local>+t-<code>@gmail.com, public config and sample flag", async () => withEnv(PLUS, () => {
  const N = require("../api/_net"), id = uuid(), p = N.publicNet();
  const a = N.custodyEmail(id) === "dentro.tickets.custody+t-" + id.replace(/-/g, "").slice(0, 12) + "@gmail.com" && p.custody_mode === "plus" && p.custody_mailbox === PLUS.SIDES_CUSTODY_MAILBOX && p.custody_sample === false && p.custody_auto === true;
  return withEnv({ SIDES_CUSTODY_MAILBOX: "dentro.sample.mailbox@example.com" }, () => a && N.publicNet().custody_sample === true && /^dentro\.sample\.mailbox\+t-[0-9a-f]{12}@example\.com$/.test(N.custodyEmail(id))); }));
T("plus mode: Gmail-delivered transfer (raw + x-dentro-rcpt) -> held, Gmail verdict kept as extra signal", async () => withEnv(PLUS, async () => {
  process.env.SIDES_CUSTODY_INBOUND_SECRET = SECRET; const l = listing(), to = plusAlias(l);
  const r = await hook("raw", gmailWrap(mail(Object.assign({ to }, ticket(1))), to), Object.assign({ "x-dentro-rcpt": to }, H));
  const c = lst(l.id).custody_check; return r.status === 200 && r.j.verdict === "held" && c.own_dkim && c.mailbox_auth && c.mailbox_auth.by === "mx.google.com" && /pass/.test(c.mailbox_auth.dmarc); }));
T("plus mode: Gmail ignores dots and googlemail.com -> same listing", async () => withEnv(PLUS, async () => {
  const l = listing(), to = plusAlias(l, "dentrotickets.custody", "googlemail.com");
  const r = await hook("raw", gmailWrap(mail(Object.assign({ to }, ticket(2))), to), H); return r.j.verdict === "held" && lst(l.id).custody === "held"; }));
T("plus mode: another mailbox's +t- alias -> unmatched", async () => withEnv(PLUS, async () => {
  const l = listing(), to = plusAlias(l, "someone.else");
  const r = await hook("raw", gmailWrap(mail(Object.assign({ to }, ticket(3))), to), H); return r.j.verdict === "unmatched" && lst(l.id).custody === "send"; }));
T("plus mode: a domain-mode alias is not ours any more -> unmatched", async () => withEnv(PLUS, async () => {
  const l = listing(); const r = await hook("raw", mail(Object.assign({ to: alias(l) }, ticket(4))), H); return r.j.verdict === "unmatched" && lst(l.id).custody === "send"; }));
T("plus mode: Gmail says DMARC fail (our DKIM passes) -> review mailbox_auth_failed", async () => withEnv(PLUS, async () => {
  const l = listing(), to = plusAlias(l);
  const r = await hook("raw", gmailWrap(mail(Object.assign({ to }, ticket(5))), to, { dmarc: "fail" }), H); return r.j.verdict === "review" && r.j.reason === "mailbox_auth_failed" && lst(l.id).custody === "review"; }));
T("plus mode: unsigned email with a forged 'Authentication-Results: mx.google.com' below Gmail's -> review dkim_missing", async () => withEnv(PLUS, async () => {
  const l = listing(), to = plusAlias(l);
  const forged = Buffer.concat([Buffer.from("Authentication-Results: mx.google.com; dkim=pass header.i=@token2049.com; dmarc=pass header.from=token2049.com\r\n", "latin1"), mail(Object.assign({ to, sign: false }, ticket(6)))]);
  const r = await hook("raw", gmailWrap(forged, to, { dkim: "none", dmarc: "fail" }), H); return r.j.verdict === "review" && r.j.reason === "dkim_missing"; }));
T("plus mode: test-app simulator runs through the +t- alias -> held", async () => withEnv(PLUS, async () => {
  const l = listing({ seller_id: "p-plus" }); const o = await K.simulate({ id: "p-plus" }, l.id, "valid");
  const row = DB.custody_inbound.find(x => x.listing_id === l.id); return o.verdict === "held" && row && /\+t-[0-9a-f]{12}@gmail\.com$/.test(row.alias); }));
T("plus mode on the main app without a valid mailbox -> no address, no automatic check", async () => withEnv({ SIDES_NETWORK: "mainnet", SIDES_CUSTODY_ADDRESS_MODE: "plus", SIDES_CUSTODY_MAILBOX: "bad+plus@gmail.com" }, () => {
  const N = require("../api/_net"); return N.custodyEmail(uuid()) === null && N.net().custodyAuto === false && N.publicNet().custody_domain === null; }));
// ---------------- 5-dic · Proton (plus mode read through hydroxide, the unofficial IMAP bridge): body rebuilt -> our DKIM can't pass
const PROTON_ENV = { SIDES_CUSTODY_ADDRESS_MODE: "plus", SIDES_CUSTODY_MAILBOX: "getdentro@proton.me" };
// what hydroxide hands over: Proton's delivery headers on top (Received by mailinNNN + one Authentication-Results per check), then
// the original headers; the body is REBUILT (here: a changed word), so the sender's DKIM signature no longer verifies for us
function protonWrap(raw, to, o) {
  o = o || {}; const b = (/\bb=([A-Za-z0-9+\/]{8})/.exec(raw.toString("latin1").replace(/\r\n[ \t]+/g, " ").split(/DKIM-Signature:/i)[1] || "") || [])[1] || "";
  const top = ["Return-Path: <tickets@token2049.com>", "X-Original-To: " + to, "Delivered-To: getdentro@proton.me",
    "Received: from mta.token2049.com (mta.token2049.com [1.2.3.4]) by mailin051.protonmail.ch (Postfix) with ESMTPS id 4jgn1j2FWRz3B for <" + to + ">; " + new Date().toUTCString()]
    .concat(o.noBlock ? [] : ["Authentication-Results: mail.protonmail.ch; dmarc=" + (o.dmarc || "pass") + " (p=reject dis=none) header.from=" + (o.from || "token2049.com"),
      "Authentication-Results: mail.protonmail.ch; spf=pass smtp.mailfrom=token2049.com", "Authentication-Results: mail.protonmail.ch; arc=none smtp.remote-ip=1.2.3.4",
      "Authentication-Results: mail.protonmail.ch; dkim=" + (o.dkim || "pass") + " (2048-bit key) header.d=" + (o.from || "token2049.com") + " header.i=@" + (o.from || "token2049.com") + " header.b=\"" + (o.b || b) + "\""])
    .concat(o.extra || []).concat(["X-Pm-Origin: " + (o.origin || "external"), "X-Pm-Spamscore: 0"]);
  return Buffer.concat([Buffer.from(top.join("\r\n") + "\r\n", "latin1"), raw]);
}
const rebuilt = n => Object.assign(ticket(n), { tamper: ["You received", "You got"] });
const protonAlias = (l, dom) => plusAlias(l, "getdentro", dom || "proton.me");
T("proton: address getdentro+t-<code>@proton.me; protonmail.com / pm.me reach the same listing", async () => withEnv(PROTON_ENV, async () => {
  const N = require("../api/_net"), id = uuid(); const a = N.custodyEmail(id) === "getdentro+t-" + id.replace(/-/g, "").slice(0, 12) + "@proton.me" && N.publicNet().custody_sample === false;
  const l = listing(), to = protonAlias(l, "protonmail.com");
  const r = await hook("raw", protonWrap(mail(Object.assign({ to }, rebuilt(20))), to), Object.assign({ "x-dentro-rcpt": to }, H));
  const o = listing(), r2 = await hook("raw", protonWrap(mail(Object.assign({ to: plusAlias(o, "getdentro.x") }, rebuilt(21))), plusAlias(o, "getdentro.x")), H);
  return a && r.j.listing_id === l.id && r2.j.verdict === "unmatched"; }));
T("proton: hydroxide-rebuilt transfer, trust OFF -> review dkim_failed, Proton's verdict kept as mailbox_auth", async () => withEnv(Object.assign({ SIDES_CUSTODY_TRUST_MAILBOX: null }, PROTON_ENV), async () => {
  const l = listing(), to = protonAlias(l); const r = await hook("raw", protonWrap(mail(Object.assign({ to }, rebuilt(22))), to), H);
  const c = lst(l.id).custody_check; return r.j.verdict === "review" && r.j.reason === "dkim_failed" && c.mailbox_auth.by === "mail.protonmail.ch" && c.mailbox_auth.origin === "external" && /^pass:token2049\.com$/.test(c.mailbox_auth.dkim) && /^pass:/.test(c.mailbox_auth.dmarc); }));
T("proton: trust ON (SIDES_CUSTODY_TRUST_MAILBOX=1) + Proton DKIM/DMARC pass -> held via mailbox", async () => withEnv(Object.assign({ SIDES_CUSTODY_TRUST_MAILBOX: "1" }, PROTON_ENV), async () => {
  const l = listing(), to = protonAlias(l); const r = await hook("raw", protonWrap(mail(Object.assign({ to }, rebuilt(23))), to), H);
  return r.j.verdict === "held" && lst(l.id).custody_check.auth_via === "mailbox"; }));
T("proton: trust ON, Proton says DMARC fail -> review", async () => withEnv(Object.assign({ SIDES_CUSTODY_TRUST_MAILBOX: "1" }, PROTON_ENV), async () => {
  const l = listing(), to = protonAlias(l); const r = await hook("raw", protonWrap(mail(Object.assign({ to }, rebuilt(24))), to, { dmarc: "fail" }), H); return r.j.verdict === "review"; }));
T("proton: trust ON, unsigned mail + look-alike 'mail.protonmail.ch; dkim=pass / dmarc=pass' lines right under Proton's -> review", async () => withEnv(Object.assign({ SIDES_CUSTODY_TRUST_MAILBOX: "1" }, PROTON_ENV), async () => {
  const l = listing(), to = protonAlias(l), fake = ["Authentication-Results: mail.protonmail.ch; dkim=pass (2048-bit key) header.d=token2049.com header.b=\"AbCdEfGh\"", "Authentication-Results: mail.protonmail.ch; dmarc=pass header.from=token2049.com"];
  const r = await hook("raw", protonWrap(mail(Object.assign({ to, sign: false }, ticket(25))), to, { dmarc: "fail", dkim: "none", b: "x", extra: fake }), H); return r.j.verdict === "review" && lst(l.id).custody !== "held"; }));
T("proton: trust ON, a real signature copied onto another body (Proton: dkim=fail) + look-alike pass for the same b= -> review", async () => withEnv(Object.assign({ SIDES_CUSTODY_TRUST_MAILBOX: "1" }, PROTON_ENV), async () => {
  const l = listing(), to = protonAlias(l), raw = mail(Object.assign({ to }, rebuilt(26))), b = /\bb=([A-Za-z0-9+\/]{8})/.exec(raw.toString("latin1").split(/DKIM-Signature:/i)[1].replace(/\r\n[ \t]+/g, ""))[1];
  const r = await hook("raw", protonWrap(raw, to, { dkim: "fail", extra: ["Authentication-Results: mail.protonmail.ch; dkim=pass header.d=token2049.com header.b=\"" + b + "\""] }), H); return r.j.verdict === "review"; }));
T("proton: trust ON, Proton-to-Proton mail (internal, no MX block) -> review dkim_missing; from proton.me -> sender_not_allowed", async () => withEnv(Object.assign({ SIDES_CUSTODY_TRUST_MAILBOX: "1" }, PROTON_ENV), async () => {
  const l = listing(), to = protonAlias(l); const r = await hook("raw", protonWrap(mail(Object.assign({ to, sign: false }, ticket(27))), to, { noBlock: true, origin: "internal" }), H);
  const o = listing(), t2 = protonAlias(o); const r2 = await hook("raw", protonWrap(mail(Object.assign({ to: t2, from: "Me <getdentro@proton.me>", dkimDomain: "proton.me" }, rebuilt(28))), t2, { from: "proton.me" }), H);
  return r.j.reason === "dkim_missing" && r2.j.reason === "sender_not_allowed"; }));
T("every inbound delivery is logged with a verdict", async () => DB.custody_inbound.length >= 20 && DB.custody_inbound.every(r => ["held", "review", "unmatched", "ignored"].includes(r.verdict) && r.msg_key));
(async () => {
  let bad = 0;
  for (const [n, f] of cases) { let ok = false, err = ""; try { ok = await f(); } catch (e) { err = " · " + (e && e.stack || e).toString().split("\n").slice(0, 2).join(" | "); } if (!ok) bad++; console.log((ok ? "ok   " : "FAIL ") + n + err); }
  console.log(cases.length - bad + "/" + cases.length); process.exit(bad ? 1 : 0);
})();
