// Automatic ticket custody (4-dic, Redox: one custody address per listing, the check is AUTOMATIC, never manual).
// The seller transfers the ticket from the event's ticket site to t-<12 hex of the listing id>@SIDES_CUSTODY_DOMAIN; the
// inbound email provider posts the message to /api/custody-inbound/<provider> (vercel.json rewrite -> /api/listings?
// custody_inbound=<provider>: the Hobby plan allows 12 functions). api/_mail.js turns any provider into one message shape;
// processInbound() below is THE pipeline, also used by the test app's simulator (so the simulator runs the real code):
//   1. recipient alias -> listing (t-<code> = first 12 hex of the listing uuid)
//   2. authenticity: the From domain is on the event's sender allowlist AND a DKIM signature that PASSES (our own check on
//      the raw message; the provider's verdict only when there is no raw message) is aligned with it (d= From domain or parent)
//   3. right event: the email names the listing's event (rule words)
//   4. proof: QR (decoded from an image attachment), PDF / Wallet pass attachment, or a claim/accept link on the sender's domain
//      -> saved PRIVATE in the "qr" bucket under custody/<listing>/ (the link only in a private file, never in a table)
//   5. no duplicates: the ticket fingerprint (sha256 of the QR text / link / file) can only be held by one live listing
//   6. all good -> custody "held" (the listing goes live; the seller sees it in the app) · anything odd -> custody "review"
//      with a reason, never listed. Idempotent per Message-ID; every delivery is logged in custody_inbound.
// Config (env): SIDES_CUSTODY_DOMAIN (receiving domain), SIDES_CUSTODY_INBOUND_SECRET (shared secret of the webhook),
//   SIDES_CUSTODY_RULES optional JSON {event_id:{senders:[...], words:[...], links:[...]}} merged over RULES below,
//   SIDES_CUSTODY_SPF_ONLY=1 to accept an aligned SPF pass when the email has no DKIM signature at all (off by default).
const crypto = require("crypto");
const A = require("./_auth");
const C = require("./_catalog");
const M = require("./_mail");
const Q = require("./_qr");
const { net, custodyEmail } = require("./_net");

// Sender allowlist per event = the domains the organiser's ticket system sends from (see docs/custodia-automatica.md).
// TOKEN2049 delivers tickets by email from its own system; confirm with one real transfer before going live.
const RULES = {
  token27: { senders: ["token2049.com"], words: ["token2049"], links: ["token2049.com"] },
  ethdenver27: { senders: ["ethdenver.com"], words: ["ethdenver"], links: ["ethdenver.com"] }, // side events only today
  breakpoint27: { senders: ["luma-mail.com", "luma.com", "lu.ma"], words: ["breakpoint"], links: ["luma.com", "lu.ma"] }, // Luma, transfer on
};
const SAMPLE_DOMAIN = "tickets.dentro.test", FAKE_DOMAIN = "token2049-tickets.example"; // test-app simulator only
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const nowIso = () => new Date().toISOString();
function rulesFor(eventId, n, platform) {
  let r = Object.prototype.hasOwnProperty.call(RULES, eventId) ? RULES[eventId] : { senders: [], words: [], links: [] };
  try { const o = JSON.parse(process.env.SIDES_CUSTODY_RULES || "{}"); if (o && o[eventId]) r = Object.assign({}, r, o[eventId]); } catch (_) {}
  r = { senders: (r.senders || []).map(s => String(s).toLowerCase()), words: (r.words || []).map(w => String(w).toLowerCase()), links: (r.links || r.senders || []).map(s => String(s).toLowerCase()) };
  // 5-dic flow A on Luma: the transfer email comes from Luma (not the organiser); the event's words still have to match.
  // SIDES_CUSTODY_RULES {"luma":{"senders":[...],"links":[...]}} narrows it once a real transfer email is seen.
  if (platform === "luma") {
    const P = require("./_flows").PLATFORMS.luma; let o = {};
    try { o = (JSON.parse(process.env.SIDES_CUSTODY_RULES || "{}") || {}).luma || {}; } catch (_) {}
    r = { senders: (o.senders || P.senders).map(s => String(s).toLowerCase()), words: r.words, links: (o.links || P.links).map(s => String(s).toLowerCase()) };
  }
  if ((n || net()).test) { r.senders.push(SAMPLE_DOMAIN); r.links.push(SAMPLE_DOMAIN); } // sample sender: test app only
  return r;
}
const under = (host, dom) => !!host && !!dom && (host === dom || host.endsWith("." + dom));
const allowed = (host, list) => list.some(d => under(host, d));
const strip = h => String(h || "").replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");

// alias -> listing: t-<12 hex> is the start of the uuid, so a uuid range finds it without an extra column.
// domain mode: t-<code>@<domain> · plus mode: <local>+t-<code>@<mailbox domain> (Gmail: dots in the local part and
// googlemail.com don't matter, exactly like Gmail delivers them; Proton: proton.me, protonmail.com, protonmail.ch and pm.me
// reach the same mailbox)
const GMAIL = ["gmail.com", "googlemail.com"], PROTON = ["proton.me", "protonmail.com", "protonmail.ch", "pm.me"];
const gmailLocal = s => s.replace(/\./g, "");
function aliasOf(m, n) {
  n = n || net(); const d = n.custodyDomain; if (!d) return null;
  if (n.custodyMode === "plus") {
    if (!n.custodyMailbox) return null;
    const [ml] = n.custodyMailbox.split("@"), gm = GMAIL.includes(d), fam = PROTON.includes(d) ? PROTON : [d];
    for (const a of m.to || []) {
      const x = /^([^@+\s]+)\+t-([0-9a-f]{12})@([a-z0-9.-]+)$/.exec(a); if (!x) continue;
      if (gm ? GMAIL.includes(x[3]) && gmailLocal(x[1]) === gmailLocal(ml) : fam.includes(x[3]) && x[1] === ml) return { alias: a, code: x[2] };
    }
    return null;
  }
  for (const a of m.to || []) { const x = new RegExp("^t-([0-9a-f]{12})@" + d.replace(/\./g, "\\.") + "$").exec(a); if (x) return { alias: a, code: x[1] }; }
  return null;
}
// Extra signal in plus mode: the mailbox provider's own verdict (Gmail prepends "Authentication-Results: mx.google.com" on
// delivery, so the TOPMOST one is Gmail's, never the sender's). Our own DKIM check stays the rule; a DMARC "fail" from the
// mailbox sends the email to review even if our check passed (e.g. DNS changed between delivery and our check).
// Proton (read through hydroxide): its MX block, see M.protonAuth(); "trust" = what SIDES_CUSTODY_TRUST_MAILBOX=1 may accept.
function mailboxAuth(prov, n, m) {
  if (n.custodyMode === "plus" && PROTON.includes(n.custodyDomain)) {
    const p = M.protonAuth((m && m.headers) || []); if (!p) return null;
    return { by: p.by, origin: p.origin || null, dkim: p.dkim.map(x => x.result + ":" + (x.domain || "?") + (x.result === "pass" && !x.confirmed ? "(unconfirmed)" : "")).join(",").slice(0, 200) || "none",
      spf: p.spf ? p.spf.result : null, dmarc: p.dmarc ? p.dmarc.result + ":" + p.dmarc.domain : null, dmarcFail: !!(p.dmarc && p.dmarc.result === "fail"),
      trust: (fromDomain, senders) => p.origin === "external" && !!p.dmarc && p.dmarc.result === "pass" && p.dmarc.domain === fromDomain &&
        p.dkim.some(x => x.confirmed && allowed(x.domain, senders) && under(fromDomain, x.domain)) && !p.dkim.some(x => x.result !== "pass" && x.result !== "none" && under(fromDomain, x.domain)) };
  }
  if (n.custodyMode !== "plus" || !prov || !GMAIL.includes(n.custodyDomain) || prov.by !== "mx.google.com") return null;
  return { by: prov.by, dkim: (prov.dkim || []).map(x => x.result + ":" + (x.domain || "?")).join(",").slice(0, 200) || "none",
    spf: prov.spf ? prov.spf.result : null, dmarc: prov.dmarc ? prov.dmarc.result + ":" + prov.dmarc.domain : null, dmarcFail: !!(prov.dmarc && prov.dmarc.result === "fail") };
}
async function listingFor(code) {
  const p = code.slice(0, 8) + "-" + code.slice(8, 12) + "-";
  const q = "listings?id=gte." + p + "0000-0000-000000000000&id=lte." + p + "ffff-ffff-ffffffffffff&select=id,seller_id,event_id,kind,tier,status,custody,custody_fp";
  // custody_flow/custody_platform come with schema_v17; a database without it still answers (legacy flow)
  const r = await A.sb(q + ",custody_flow,custody_platform,return_email&limit=2").catch(e => { if (e.message === "db_error") return A.sb(q + "&limit=2"); throw e; });
  return r || [];
}
function links(m, hosts) {
  const set = new Set();
  for (const x of String(m.html || "").matchAll(/href\s*=\s*["']([^"']+)["']/gi)) set.add(x[1].replace(/&amp;/g, "&"));
  for (const x of String(m.text || "").matchAll(/https?:\/\/[^\s<>"')]+/g)) set.add(x[0]);
  const out = [];
  for (const s of set) {
    let u; try { u = new URL(s); } catch (_) { continue; }
    if (u.protocol !== "https:" || !allowed(u.hostname.toLowerCase(), hosts)) continue;
    if (!/claim|accept|transfer|ticket|order|wallet|pass|redeem|download/i.test(u.pathname + u.search) || /unsubscribe|privacy|terms|help|support|faq/i.test(u.pathname)) continue;
    for (const k of [...u.searchParams.keys()]) if (/^utm_|^mc_|^fbclid$|^gclid$/i.test(k)) u.searchParams.delete(k);
    u.hash = ""; out.push(u.toString());
  }
  return out.slice(0, 5);
}
// -> { kind: qr|pdf|pkpass|link, fp, files:[{name,mime,buf}], qr_text?, link? } | null
function proofOf(m, r) {
  const files = [];
  let qr = null;
  for (const a of m.attachments || []) {
    if (a.buf.length > 3e6) continue;
    const mime = /^image\/(png|jpeg)$/.test(a.mime) ? a.mime : /\.png$/i.test(a.filename) ? "image/png" : /\.jpe?g$/i.test(a.filename) ? "image/jpeg" : a.mime;
    if (mime === "image/png" || mime === "image/jpeg") { const d = Q.decode({ mime, buf: a.buf }); if (d.text) { files.push({ ext: mime === "image/png" ? "png" : "jpg", mime, buf: a.buf }); if (!qr) qr = d.text; } }
    else if (mime === "application/pdf" || /\.pdf$/i.test(a.filename)) files.push({ ext: "pdf", mime: "application/pdf", buf: a.buf, kind: "pdf" });
    else if (/pkpass/.test(mime) || /\.pkpass$/i.test(a.filename)) files.push({ ext: "pkpass", mime: "application/vnd.apple.pkpass", buf: a.buf, kind: "pkpass" });
  }
  const ls = links(m, r.links);
  if (qr) return { kind: "qr", ...require("./_flows").qrFp(qr), files, qr_text: qr, link: ls[0] || null };
  const f = files.find(x => x.kind);
  if (f) return { kind: f.kind, fp: sha("custody-v1|file|" + crypto.createHash("sha256").update(f.buf).digest("hex")), files, link: ls[0] || null };
  if (ls.length) return { kind: "link", fp: sha("custody-v1|link|" + ls[0]), files, link: ls[0] };
  return null;
}
async function put(path, buf, mime) {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr/" + path, { method: "POST", headers: { apikey: k, authorization: "Bearer " + k, "content-type": mime, "x-upsert": "true" }, body: buf });
  if (!r.ok) throw A.err("upload_failed", 502);
}
async function log(row) {
  try { await A.sb("custody_inbound", { method: "POST", body: row, headers: { prefer: "return=minimal" } }); return true; }
  catch (e) { if (e.message === "conflict") return false; throw e; }
}
// The whole pipeline. m = normalised message from api/_mail.js. -> { verdict, reason, listing_id?, duplicate_delivery? }
async function processInbound(m, opts) {
  const n = net();
  const prov = { by: ((m.auth.dkim || [])[0] || m.auth.spf || m.auth.dmarc || {}).by || "", dkim: (m.auth.dkim || []).slice(), spf: m.auth.spf, dmarc: m.auth.dmarc };
  await M.authenticate(m);
  const mbox = mailboxAuth(prov, n, m);
  const key = sha("custody-msg-v1|" + (m.id ? m.id.toLowerCase() : sha((m.raw ? m.raw.toString("latin1") : "") + "|" + m.from.addr + "|" + m.subject + "|" + m.date + "|" + m.text)));
  const prev = await A.sb("custody_inbound?msg_key=eq." + key + "&select=verdict,reason,listing_id&limit=1");
  if (prev && prev[0]) return Object.assign({ duplicate_delivery: true }, prev[0]);
  const base = { msg_key: key, provider: String(m.provider || "").slice(0, 30), from_addr: m.from.addr.slice(0, 200), from_domain: m.from.domain.slice(0, 200), subject: String(m.subject || "").slice(0, 200),
    dkim: (m.auth.dkim || []).map(x => x.result + ":" + (x.domain || "?") + (x.reason ? "(" + x.reason + ")" : "")).join(",").slice(0, 200) || "none", spf: m.auth.spf ? m.auth.spf.result + ":" + (m.auth.spf.domain || "?") : null };
  const done = async (verdict, reason, extra) => { const row = Object.assign({}, base, { verdict, reason: reason || null }, extra || {}); const fresh = await log(row); return Object.assign({ verdict, reason: reason || null, listing_id: row.listing_id || null }, fresh ? {} : { duplicate_delivery: true }); };
  const al = aliasOf(m, n);
  if (!al) return done("unmatched", "no_custody_alias");
  base.alias = al.alias;
  const ls = await listingFor(al.code);
  if (ls.length !== 1) return done("unmatched", ls.length ? "alias_ambiguous" : "unknown_alias");
  const l = ls[0]; base.listing_id = l.id;
  if (l.kind !== "transfer" || !["active", "reserved"].includes(l.status)) return done("ignored", "listing_closed");
  if (l.custody === "held" || l.custody === "claim") return done("ignored", "already_held");
  const r = rulesFor(l.event_id, n, l.custody_flow === "platform" ? l.custody_platform : null), detail = Object.assign({ own_dkim: !!m.auth.own }, mbox ? { mailbox_auth: Object.assign({ by: mbox.by, dkim: mbox.dkim, spf: mbox.spf, dmarc: mbox.dmarc }, mbox.origin ? { origin: mbox.origin } : {}) } : {}, (opts && opts.detail) || {});
  // ---- checks (first failing one is the reason)
  let reason = null;
  const fromOk = allowed(m.from.domain, r.senders);
  const dk = (m.auth.dkim || []).filter(x => x.result === "pass" && allowed(x.domain, r.senders) && under(m.from.domain, x.domain));
  if (!fromOk) reason = "sender_not_allowed";
  else if (!dk.length) {
    const spfOk = process.env.SIDES_CUSTODY_SPF_ONLY === "1" && !(m.auth.dkim || []).length && m.auth.spf && m.auth.spf.result === "pass" && under(m.auth.spf.domain, m.from.domain);
    // Proton through hydroxide: the body is rebuilt, so our own DKIM can't pass; with SIDES_CUSTODY_TRUST_MAILBOX=1 (opt-in, per
    // app) Proton's own verdict (DMARC pass + a confirmed, aligned, allowlisted DKIM pass, external origin) stands in for it.
    const mbOk = process.env.SIDES_CUSTODY_TRUST_MAILBOX === "1" && !!(mbox && mbox.trust) && mbox.trust(m.from.domain, r.senders);
    if (mbOk) detail.auth_via = "mailbox";
    else if (!spfOk) reason = (m.auth.dkim || []).some(x => x.result === "pass") ? "dkim_not_aligned" : (m.auth.dkim || []).length ? "dkim_failed" : "dkim_missing";
  }
  // 5-dic (Redox: Proton, no Gmail) · LUMA CLAIM GATE (SIDES_LUMA_CLAIM_GATE=1): for a Luma transfer the strong proof is not the
  // email's signature but ACCEPTING the ticket on luma.com with Dentro's account and seeing it there (the claim task only ends
  // "done" with that check, api/listings.js). So a missing/broken DKIM (always the case through hydroxide) no longer blocks: it is
  // kept as a secondary signal (custody_check.auth_secondary) and the listing waits in "claim" - NOT on sale - until the ticket
  // is verified in Dentro's Luma account. Sender domain, Proton's DMARC fail, event words, a luma.com link and duplicates still block.
  if (reason && /^dkim_(missing|failed|not_aligned)$/.test(reason) && process.env.SIDES_LUMA_CLAIM_GATE === "1" && l.custody_flow === "platform" && l.custody_platform === "luma") {
    detail.auth_secondary = reason; detail.gate = "luma_claim"; reason = null;
  }
  // 23-dic: a signed email can be re-sent with a second Subject/From/To on top: the signature covers the original, we would read the new one
  if (m.dup && m.dup.length) reason = "duplicated_headers";
  if (!reason && mbox && mbox.dmarcFail) reason = "mailbox_auth_failed";
  const hay = (m.subject + " " + m.text + " " + strip(m.html)).toLowerCase();
  if (!reason && r.words.length && !r.words.some(w => hay.includes(w))) reason = "wrong_event";
  const pf = proofOf(m, r);
  if (!reason && !pf) reason = "no_ticket_found";
  // real money: a link in an email is not a ticket (a newsletter has "Buy tickets" too). Only a Luma transfer Dentro accepts itself, or a file.
  if (!reason && n.main && pf.kind === "link" && l.custody_flow !== "platform") reason = "link_unverified";
  if (!reason && detail.gate === "luma_claim" && pf.kind !== "link") reason = detail.auth_secondary; // unverified email + a file: no gate
  if (!reason) {
    const dup = await require("./_flows").duplicateOf(pf.fp, l.id, pf.alt);
    if (dup) { reason = "duplicate_ticket"; detail.duplicate_of = dup.id; }
  }
  // ---- private evidence: proof files, claim link (private file), raw message
  const dir = "custody/" + l.id + "/" + key.slice(0, 10), saved = [];
  if (pf) {
    for (let i = 0; i < pf.files.length && i < 4; i++) { const f = pf.files[i]; await put(dir + "-" + i + "." + f.ext, f.buf, f.mime); saved.push(dir + "-" + i + "." + f.ext); }
    if (pf.link) { await put(dir + "-link.txt", Buffer.from(pf.link + "\n"), "text/plain"); saved.push(dir + "-link.txt"); }
  }
  if (m.raw && m.raw.length <= 4e6) { await put(dir + ".eml", m.raw, "message/rfc822"); saved.push(dir + ".eml"); }
  const check = Object.assign({ v: 1, at: nowIso(), provider: base.provider, from: base.from_addr, dkim: base.dkim, spf: base.spf, proof: pf ? pf.kind : null,
    link_host: pf && pf.link ? new URL(pf.link).hostname : null, files: saved, reason }, detail);
  // 5-dic flow A: a claim link (Luma) means Dentro still has to ACCEPT the ticket before it is Dentro's -> "claim" + a task;
  // a ticket that arrives as a file (e-ticket) is already Dentro's. Legacy / no flow: as before.
  const verdict = reason ? "review" : l.custody_flow === "platform" && pf.kind === "link" ? "claim" : "held";
  const body = { custody: verdict, custody_reason: reason, custody_check: check, custody_at: nowIso(), updated_at: nowIso() };
  if (!reason) body.custody_fp = pf.fp;
  let upd;
  try { upd = await A.sb("listings?id=eq." + l.id + "&kind=eq.transfer&custody=in.(send,check,review)&select=id,custody", { method: "PATCH", body, headers: { prefer: "return=representation" } }); }
  catch (e) {
    if (e.message !== "conflict") throw e; // unique index on held fingerprints: another listing won the race
    upd = await A.sb("listings?id=eq." + l.id + "&kind=eq.transfer&custody=in.(send,check,review)&select=id,custody", { method: "PATCH", body: { custody: "review", custody_reason: "duplicate_ticket", custody_check: Object.assign(check, { reason: "duplicate_ticket" }), custody_at: nowIso(), updated_at: nowIso() }, headers: { prefer: "return=representation" } });
    return done("review", "duplicate_ticket", { fp: pf.fp, detail: check });
  }
  if (!upd || !upd.length) return done("ignored", "listing_changed", { fp: pf ? pf.fp : null });
  if (verdict === "claim") await require("./_flows").addTask(Object.assign({}, l, { custody: "claim", custody_check: check }), "claim", null, null);
  return done(verdict, reason, { fp: pf ? pf.fp : null, detail: check });
}
// Shared secret of the webhook: header x-dentro-secret, Authorization Bearer/Basic (password) or ?key= (providers that only
// take a URL). Constant-time compare. No secret configured -> the endpoint doesn't exist (404).
function authorized(req) {
  const want = String(process.env.SIDES_CUSTODY_INBOUND_SECRET || "").trim(); if (want.length < 24) return null;
  const h = req.headers || {}, a = String(h.authorization || "");
  let got = String(h["x-dentro-secret"] || "");
  if (!got && /^Bearer\s+/i.test(a)) got = a.replace(/^Bearer\s+/i, "");
  if (!got && /^Basic\s+/i.test(a)) { const d = Buffer.from(a.replace(/^Basic\s+/i, ""), "base64").toString("utf8"); got = d.slice(d.indexOf(":") + 1); }
  if (!got) got = A.q(req, "key");
  const x = crypto.createHash("sha256").update(got.trim()).digest(), y = crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(x, y);
}

// ---------------------------------------------------------------- TEST APP ONLY: sample transfer emails
// Builds a real MIME email (DKIM-signed with an in-memory key whose public half is published only to this process) and
// sends it through processInbound(), exactly like a provider webhook would. Scenarios: valid | fake_sender | dkim_fail |
// wrong_event | duplicate (re-sends the ticket of your last held sample listing).
let SIMKEY = null;
function simKey() {
  if (SIMKEY) return SIMKEY;
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const p = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  for (const d of [SAMPLE_DOMAIN, FAKE_DOMAIN]) M.OVERRIDES.set("dentro-sim._domainkey." + d, [["v=DKIM1; k=rsa; p=" + p]]);
  return (SIMKEY = privateKey);
}
function sampleEmail(l, to, scenario, code) {
  const e = C.ev(l.event_id) || { name: "the event" }, evName = scenario === "wrong_event" ? "Devcon 8 India" : e.name;
  const dom = scenario === "fake_sender" ? FAKE_DOMAIN : SAMPLE_DOMAIN, B = "dentro-" + crypto.randomBytes(8).toString("hex");
  const claim = "https://" + dom + "/claim/" + code, png = Q.regenPng("DENTRO-SAMPLE-TICKET:" + code, 6).toString("base64").replace(/.{76}/g, "$&\r\n");
  // 4-dic: "link" = only a claim link (Tixr/Luma style), "pdf" = the ticket as a PDF attachment (pretix style)
  const only = scenario === "link" ? "link" : scenario === "pdf" ? "pdf" : "qr";
  const text = "Hi,\r\n\r\nYou have received a ticket transfer for " + evName + " (" + (l.tier || "Ticket") + ").\r\n" + (only === "link" ? "Accept your ticket here: " : (only === "pdf" ? "Your ticket (PDF) is attached." : "Your ticket QR code is attached.") + "\r\nView it here: ") + claim + "\r\n\r\nThis is a SAMPLE email made by the Dentro test app.\r\n";
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj 4 0 obj<</Length 60>>stream\nBT /F1 14 Tf 20 120 Td (DENTRO SAMPLE TICKET " + code + ") Tj ET\nendstream endobj 5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n").toString("base64").replace(/.{76}/g, "$&\r\n");
  const raw = ["From: " + evName + " Tickets (sample) <tickets@" + dom + ">", "To: " + to, "Subject: Ticket Transfer: " + evName + " - " + (l.tier || "Ticket"),
    "Date: " + new Date().toUTCString(), "Message-ID: <" + crypto.randomBytes(12).toString("hex") + "@" + dom + ">", "MIME-Version: 1.0",
    "Content-Type: multipart/mixed; boundary=\"" + B + "\"", "", "--" + B, "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: 7bit", "", text,
    ...(only === "link" ? [] : only === "pdf" ? ["--" + B, "Content-Type: application/pdf; name=\"ticket.pdf\"", "Content-Disposition: attachment; filename=\"ticket.pdf\"", "Content-Transfer-Encoding: base64", "", pdf]
      : ["--" + B, "Content-Type: image/png; name=\"ticket.png\"", "Content-Disposition: attachment; filename=\"ticket.png\"", "Content-Transfer-Encoding: base64", "", png]), "--" + B + "--", ""].join("\r\n");
  let signed = M.signDkim(raw, { domain: dom, selector: "dentro-sim", key: simKey() });
  if (scenario === "dkim_fail") signed = signed.replace("You have received", "You have recieved"); // changed after signing
  return Buffer.from(signed, "latin1");
}
async function simulate(profile, listingId, scenario) {
  const n = net(); if (!n.custodySim) throw A.err("not_found", 404);
  scenario = ["valid", "link", "pdf", "fake_sender", "dkim_fail", "wrong_event", "duplicate"].includes(scenario) ? scenario : "valid";
  const lq = "listings?id=eq." + listingId + "&seller_id=eq." + profile.id + "&kind=eq.transfer&status=eq.active&select=id,event_id,tier,custody";
  const ls = await A.sb(lq + ",custody_flow").catch(e => { if (e.message === "db_error") return A.sb(lq); throw e; });
  const l = ls && ls[0]; if (!l) throw A.err("not_found", 404);
  if (l.custody_flow === "upload") throw A.err("not_found", 404); // nothing to send: the file was uploaded
  if (l.custody_flow === "platform" && scenario === "valid") scenario = "link"; // a platform transfer (Luma) = a claim link
  const to = custodyEmail(l.id, n); if (!to) throw A.err("custody_not_open", 409);
  let code = crypto.randomBytes(9).toString("base64url");
  if (scenario === "duplicate") {
    const last = await A.sb("custody_inbound?verdict=eq.held&detail->>sample=eq.true&detail->>seller=eq." + profile.id + "&listing_id=neq." + l.id + "&select=detail&order=id.desc&limit=1");
    if (!last || !last[0] || !last[0].detail.sample_code) throw A.err("no_held_sample_yet", 409);
    code = last[0].detail.sample_code;
  }
  const m = M.adaptRaw(sampleEmail(l, to, scenario, code), "test-simulator");
  // the sample ticket code goes into the log so "duplicate" can re-send it (sample codes are not secrets)
  const out = await processInbound(m, { detail: { sample: true, seller: profile.id, sample_code: code, scenario } });
  return Object.assign({ scenario }, out);
}
// ---------------------------------------------------------------- delivery of the held ticket (4-dic, Redox)
// Dentro keeps the seller's ticket until ONE of two things happens: someone buys it -> it goes to the BUYER (My tickets), or
// the seller cancels the listing -> it goes back to the SELLER ("Returned to you"). If the order is refunded (seller refund,
// Dentro's decision, 30-day timeout) it goes back to the seller and the buyer loses access. The current destination lives in
// custody_check.out = {to:"buyer"|"seller", order?, why:"sold"|"cancelled"|"refunded", at}; every step is a conditional
// PATCH (PostgREST filter on custody_check->out), so a ticket is delivered once and only to one person at a time. No migration:
// custody_check (jsonb) comes with schema_v16.
// What is handed over: the proof files the pipeline saved (QR image / PDF / Wallet pass) and the claim link (private file).
// The raw .eml is never handed over (it is evidence for Dentro and may carry other people's addresses).
const OUT_EXT = { png: "image/png", jpg: "image/jpeg", pdf: "application/pdf", pkpass: "application/vnd.apple.pkpass" };
const objUrl = p => process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr/" + String(p).split("/").map(encodeURIComponent).join("/");
async function getObj(path) {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(objUrl(path), { headers: { apikey: k, authorization: "Bearer " + k } });
  if (!r.ok) return null;
  return Buffer.from(await r.arrayBuffer());
}
async function custodyRow(id) {
  const q = "listings?id=eq." + id + "&select=id,seller_id,event_id,tier,kind,status,custody,custody_check";
  const r = await A.sb(q + ",custody_flow,custody_platform,return_email&limit=1").catch(e => { if (e.message === "db_error") return A.sb(q + "&limit=1"); throw e; });
  return r && r[0] || null;
}
// files that can be handed over: [{i, name, ext, mime, path}] (order of custody_check.files, .eml and the link file excluded)
function handFiles(l) {
  const ck = (l && l.custody_check) || {}, out = [];
  if (l && l.custody_flow === "platform") return out; // flow A: the ticket moves inside the platform, never as a file
  for (const p of ck.files || []) {
    const m = /-(\d+)\.(png|jpg|pdf|pkpass)$/.exec(p); if (!m || !String(p).startsWith("custody/" + l.id + "/")) continue;
    out.push({ i: out.length, name: "ticket-" + (out.length + 1) + "." + m[2], ext: m[2], mime: OUT_EXT[m[2]], path: p });
  }
  return out;
}
const hasLink = l => !(l && l.custody_flow === "platform") && ((l && l.custody_check && l.custody_check.files) || []).some(p => /-link\.txt$/.test(p));
const hasProof = l => !!(handFiles(l).length || hasLink(l));
async function setOut(l, out, filter) {
  const ck = Object.assign({}, l.custody_check || {}), hist = (ck.outs || []).concat([out]).slice(-10);
  const r = await A.sb("listings?id=eq." + l.id + filter + "&select=id", { method: "PATCH", body: { custody_check: Object.assign(ck, { out, outs: hist }), updated_at: nowIso() }, headers: { prefer: "return=representation" } });
  return !!(r && r.length);
}
// paid order -> the buyer. Returns the destination now in force for this order, or null (not a custody ticket / already
// with someone else).
async function deliverToBuyer(listingId, orderId) {
  const l = await custodyRow(listingId);
  if (!l || l.kind !== "transfer" || l.custody !== "held") return null;
  const cur = (l.custody_check || {}).out;
  if (cur) return cur.to === "buyer" && cur.order === orderId ? cur : null;
  const out = { to: "buyer", order: orderId, why: "sold", at: nowIso() };
  if (await setOut(l, out, "&custody=eq.held&custody_check->out=is.null")) {
    if (l.custody_flow === "platform") { // flow A: Dentro transfers it inside the platform to the email the buyer gave
      const o = ((await A.sb("orders?id=eq." + orderId + "&select=ticket_email&limit=1").catch(() => [])) || [])[0];
      await require("./_flows").addTask(l, "deliver", orderId, (o && o.ticket_email) || null);
    } else await emailChannel(l, out);
    return out;
  }
  const again = ((await custodyRow(listingId)) || {}).custody_check;
  return again && again.out && again.out.to === "buyer" && again.out.order === orderId ? again.out : null;
}
// back to the seller: why "cancelled" (listing removed unsold; orderId null) or "refunded" (orderId = the refunded order)
async function returnToSeller(listingId, why, orderId) {
  const l = await custodyRow(listingId);
  if (l && l.kind === "transfer" && l.custody_flow === "platform") return returnPlatform(l, why, orderId);
  if (!l || l.kind !== "transfer" || !["held", "review"].includes(l.custody) || !hasProof(l)) return null;
  const cur = (l.custody_check || {}).out;
  if (cur && cur.to === "seller") return cur;
  if (cur && !(cur.to === "buyer" && orderId && cur.order === orderId)) return null; // with another order's buyer: not this call
  const filter = cur ? "&custody_check->out->>to=eq.buyer&custody_check->out->>order=eq." + orderId : "&custody_check->out=is.null";
  const out = { to: "seller", why, at: nowIso() }; if (orderId) out.order = orderId;
  if (l.custody_flow === "upload") out.deleted = true; // flow B: the seller has the file; Dentro deletes its copy
  if (await setOut(l, out, filter)) {
    if (l.custody_flow === "upload") {
      const gone = await require("./_flows").deleteUpload(l);
      const ck = Object.assign({}, l.custody_check || {}, { out, outs: ((l.custody_check || {}).outs || []).concat([out]).slice(-10), files: [], files_deleted: { n: gone.length, at: nowIso() } });
      await A.sb("listings?id=eq." + l.id, { method: "PATCH", body: { custody_check: ck, updated_at: nowIso() } }).catch(() => null);
    } else await emailChannel(l, out);
    return out;
  }
  const again = ((await custodyRow(listingId)) || {}).custody_check;
  return again && again.out && again.out.to === "seller" ? again.out : null;
}
// 5-dic flow A: give it back = a transfer inside the platform to the seller's email (never a file). If Dentro never accepted it
// (claim pending / review) the seller still owns it on the platform: just stop. If the buyer already got it, it can't be pulled
// back: a failed "return" task tells the admin (refund decided after the transfer).
async function returnPlatform(l, why, orderId) {
  const F = require("./_flows"), cur = (l.custody_check || {}).out;
  if (cur && cur.to === "seller") return cur;
  if (!["held", "review", "claim"].includes(l.custody)) return null;
  if (cur && !(cur.to === "buyer" && orderId && cur.order === orderId)) return null;
  if (cur) {
    const d = await F.findTask(l.id, "deliver", orderId);
    if (d && (d.status === "done" || d.status === "working")) { await F.addTask(l, "return", orderId, l.return_email || null, { status: "failed", error: "already_transferred_to_buyer" }); return null; }
    await F.cancelTasks(l.id, "deliver", orderId);
  }
  const unclaimed = l.custody !== "held";
  const out = { to: "seller", why, at: nowIso() }; if (orderId) out.order = orderId; if (unclaimed) out.unclaimed = true;
  const filter = cur ? "&custody_check->out->>to=eq.buyer&custody_check->out->>order=eq." + orderId : "&custody_check->out=is.null";
  if (!(await setOut(l, out, filter))) { const again = ((await custodyRow(l.id)) || {}).custody_check; return again && again.out && again.out.to === "seller" ? again.out : null; }
  if (unclaimed) await F.cancelTasks(l.id, "claim");
  else await F.addTask(l, "return", orderId || null, l.return_email || null, l.return_email ? null : { status: "failed", error: "no_return_email" });
  return out;
}
// What the holder sees (no file bytes): {status, kind, files:[{i,name,mime}], link, link_host, why, at}
//   status: "delivered" (with this buyer) · "returned" (with the seller) · "held" (still with Dentro) · "manual" (held before
//   the automatic custody: Dentro hands it over by hand) · "elsewhere" (not for this viewer)
async function ticketView(l, viewer) {
  if (!l || l.kind !== "transfer") return null;
  if (l.custody_flow === "platform") return require("./_flows").platformView(l, viewer);
  const ck = l.custody_check || {}, out = ck.out || null;
  const base = { kind: ck.proof || null, why: out ? out.why : null, at: out ? out.at : null, flow: l.custody_flow || null, deleted: !!(out && out.deleted) };
  const mineNow = out && ((viewer.role === "buyer" && out.to === "buyer" && out.order === viewer.order) || (viewer.role === "seller" && out.to === "seller"));
  if (!mineNow) return Object.assign(base, { status: !out ? (hasProof(l) ? "held" : "manual") : viewer.role === "seller" && out.to === "buyer" ? "delivered" : "elsewhere" });
  let link = null;
  if (hasLink(l)) { const p = ck.files.find(x => /-link\.txt$/.test(x)); const b = await getObj(p).catch(() => null); if (b) { const s = b.toString("utf8").trim(); if (/^https:\/\/\S+$/.test(s)) link = s; } }
  let host = null; try { host = link ? new URL(link).hostname : null; } catch (_) {}
  return Object.assign(base, { status: viewer.role === "buyer" ? "delivered" : "returned", files: handFiles(l).map(f => ({ i: f.i, name: f.name, mime: f.mime })), link, link_host: host });
}
// flow A: the private claim link Dentro received (admin / automation worker only; never handed to buyers or sellers)
async function claimLink(l) {
  const ck = (l && l.custody_check) || {}, p = (ck.files || []).find(x => /-link\.txt$/.test(x));
  if (!p) return null; const b = await getObj(p); if (!b) return null; const s = b.toString("utf8").trim();
  return /^https:\/\/\S+$/.test(s) ? s : null;
}
async function ticketFile(l, i) {
  const f = handFiles(l)[Number(i)]; if (!f) return null;
  const buf = await getObj(f.path); return buf ? { buf, mime: f.mime, name: f.name } : null;
}
function sendFile(res, f) {
  res.statusCode = 200;
  res.setHeader("content-type", f.mime); res.setHeader("content-length", f.buf.length);
  res.setHeader("content-disposition", "attachment; filename=\"" + f.name + "\"");
  res.setHeader("cache-control", "private, no-store"); res.setHeader("x-content-type-options", "nosniff");
  res.end(f.buf);
}
// Optional e-mail copy to whoever now has the ticket. Prepared but OFF: there is no outbound mail provider yet (Redox 4-dic,
// all free). Turning it on later = SIDES_TICKET_EMAIL=1 + a provider adapter here; the in-app delivery stays the main channel.
async function emailChannel(l, out) {
  if (process.env.SIDES_TICKET_EMAIL !== "1") return { sent: false, reason: "email_off" };
  return { sent: false, reason: "no_provider" };
}
module.exports = { custodyRow, claimLink, deliverToBuyer, returnToSeller, returnPlatform, ticketView, ticketFile, sendFile, handFiles, hasProof, emailChannel, processInbound, authorized, simulate, rulesFor, aliasOf, proofOf, links, RULES, SAMPLE_DOMAIN, FAKE_DOMAIN, sampleEmail };
