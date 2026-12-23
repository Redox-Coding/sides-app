// Inbound email for ticket custody (4-dic, Redox: one custody address per listing, AUTOMATIC check, never manual).
// Not an endpoint (Vercel ignores "_" files). Provider-independent: every inbound provider is turned into ONE shape here,
// and api/_custody.js only ever sees that shape:
//   { provider, id, from:{addr,name,domain}, mailFrom, to:[addr], subject, text, html, headers:[[name,value]],
//     attachments:[{filename,mime,buf}], auth:{ dkim:[{result,domain,by}], spf:{result,domain,by}, own:bool }, raw:Buffer|null }
// Adapters (adapt(provider, req)):
//   raw | cloudflare  the full MIME message as the body (application/octet-stream). Our Cloudflare Email Worker
//                     (docs/custodia-automatica.md) posts exactly this; any provider that forwards the raw message works too.
//   postmark          Postmark Inbound JSON (FromFull, ToFull, Subject, TextBody, HtmlBody, Headers, Attachments[].Content b64,
//                     RawEmail when "include raw email content" is on)
//   sendgrid          SendGrid Inbound Parse, multipart/form-data (from, to, subject, text, html, headers, dkim, SPF,
//                     attachmentN; or "email" = the raw MIME when "POST the raw, full MIME message" is on)
//   mailgun           Mailgun route forward(), multipart or urlencoded (sender, from, recipient, subject, body-plain,
//                     body-html, message-headers JSON, attachment-N; or body-mime)
//   normalized        JSON already in this shape (attachments[].content = base64; or raw = base64 MIME) · tests, custom bridges
// DKIM: when the raw message is available we verify the DKIM signatures OURSELVES (RFC 6376, rsa-sha256 / ed25519-sha256,
// DNS TXT lookup), so we don't depend on what the provider says. Without the raw message we fall back to the provider's
// verdict (topmost Authentication-Results, SendGrid "dkim"/"SPF", Mailgun X-Mailgun-*, Postmark X-Spam-Tests DKIM_VALID_AU).
const crypto = require("crypto");

// ---------------------------------------------------------------- MIME parsing (latin1 strings keep bytes 1:1)
const L1 = b => Buffer.isBuffer(b) ? b.toString("latin1") : String(b == null ? "" : b);
function splitHead(s) {
  const m = /\r?\n\r?\n/.exec(s);
  return m ? [s.slice(0, m.index), s.slice(m.index + m[0].length)] : [s, ""];
}
function parseHeaders(h) {
  const out = [];
  for (const line of String(h || "").split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && out.length) out[out.length - 1][1] += " " + line.trim();
    else { const i = line.indexOf(":"); if (i > 0) out.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]); }
  }
  return out;
}
const hget = (H, n) => { n = n.toLowerCase(); const x = H.find(h => h[0].toLowerCase() === n); return x ? x[1] : ""; };
const hall = (H, n) => { n = n.toLowerCase(); return H.filter(h => h[0].toLowerCase() === n).map(h => h[1]); };
function charsetDecode(bin, cs) {
  const buf = Buffer.from(bin, "latin1"); cs = String(cs || "utf-8").toLowerCase().replace(/^"|"$/g, "");
  try { return new TextDecoder(cs === "us-ascii" ? "utf-8" : cs).decode(buf); } catch (_) { return buf.toString("utf8"); }
}
function qp(s) { return s.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); }
// RFC 2047 encoded words (subjects, names, filenames)
function words(s) {
  return String(s || "").replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=(\s+(?==\?))?/g, (_, cs, enc, t) =>
    charsetDecode(enc.toUpperCase() === "B" ? Buffer.from(t, "base64").toString("latin1") : qp(t.replace(/_/g, " ")), cs));
}
// "type/sub; a=b; c="d"" -> { value, params }   (RFC 2231 name*=utf-8''... supported)
function params(v) {
  const parts = []; let cur = "", q = false;
  for (const ch of String(v || "")) { if (ch === '"') q = !q; if (ch === ";" && !q) { parts.push(cur); cur = ""; } else cur += ch; }
  parts.push(cur);
  const out = { value: parts.shift().trim().toLowerCase(), params: {} };
  for (const p of parts) {
    const i = p.indexOf("="); if (i < 0) continue;
    let k = p.slice(0, i).trim().toLowerCase(), val = p.slice(i + 1).trim().replace(/^"|"$/g, "");
    if (k.endsWith("*")) { k = k.slice(0, -1); const m = /^([^']*)'[^']*'(.*)$/.exec(val); if (m) { try { val = charsetDecode(unescape(m[2]), m[1] || "utf-8"); } catch (_) {} } }
    out.params[k] = words(val);
  }
  return out;
}
function decodeBody(bin, cte) {
  cte = String(cte || "").toLowerCase();
  if (cte === "base64") return Buffer.from(bin.replace(/[^A-Za-z0-9+/=]/g, ""), "base64").toString("latin1");
  if (cte === "quoted-printable") return qp(bin);
  return bin;
}
// -> { headers, text, html, attachments:[{filename,mime,buf,name?}], fields } ; multipart/form-data text fields go to "fields"
function parseMime(input, depth) {
  const s = L1(input), [h, body] = splitHead(s), H = parseHeaders(h);
  const ctRaw = hget(H, "content-type"), ct = params(ctRaw || "text/plain"), cd = params(hget(H, "content-disposition"));
  const out = { headers: H, text: "", html: "", attachments: [], fields: {} };
  if (ct.value.startsWith("multipart/") && ct.params.boundary && (depth || 0) < 6) {
    const chunks = body.split("--" + ct.params.boundary);
    for (let i = 1; i < chunks.length; i++) {
      let c = chunks[i]; if (c.startsWith("--")) break;
      c = c.replace(/^[ \t]*\r?\n/, "").replace(/\r?\n$/, "");
      const p = parseMime(c, (depth || 0) + 1);
      out.text = out.text || p.text; out.html = out.html || p.html;
      out.attachments.push(...p.attachments); Object.assign(out.fields, p.fields);
    }
    return out;
  }
  const bin = decodeBody(body, hget(H, "content-transfer-encoding"));
  const fname = cd.params.filename || ct.params.name || "";
  if (cd.value === "form-data" && cd.params.name) { // multipart/form-data field (SendGrid / Mailgun)
    if (fname) out.attachments.push({ name: cd.params.name, filename: fname, mime: ctRaw ? ct.value : "application/octet-stream", buf: Buffer.from(bin, "latin1") });
    else out.fields[cd.params.name] = charsetDecode(bin, ct.params.charset || "utf-8");
    return out;
  }
  if (!fname && cd.value !== "attachment" && ct.value === "text/plain") out.text = charsetDecode(bin, ct.params.charset);
  else if (!fname && cd.value !== "attachment" && ct.value === "text/html") out.html = charsetDecode(bin, ct.params.charset);
  else if (ct.value !== "message/delivery-status") out.attachments.push({ filename: fname || "part", mime: ct.value, buf: Buffer.from(bin, "latin1") });
  return out;
}
function parseAddr(v) {
  v = words(v || "");
  const m = /<([^<>@\s]+@[^<>\s]+)>/.exec(v) || /([^\s<>"',;:]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/.exec(v);
  const addr = m ? m[1].toLowerCase() : "";
  return { addr, name: m ? v.slice(0, m.index).replace(/["<>]/g, "").trim() : "", domain: addr.split("@")[1] || "" };
}
const addrList = v => (String(words(v || "")).match(/[^\s<>"',;:()]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).map(x => x.toLowerCase());

// ---------------------------------------------------------------- authentication reported by the receiving server
// Only the TOPMOST Authentication-Results header counts (the receiver prepends its own above anything the sender wrote).
function authResults(H) {
  const res = { dkim: [], spf: null, dmarc: null };
  const ar = hall(H, "authentication-results")[0] || hall(H, "arc-authentication-results")[0] || "";
  if (ar) {
    const by = ar.replace(/^i=\d+;\s*/, "").split(";")[0].trim().split(/\s/)[0].toLowerCase();
    for (const m of ar.matchAll(/\bdkim=(\w+)([^;]*)/gi)) { const d = /header\.(?:d|i)=@?([A-Za-z0-9.-]+)/i.exec(m[2]); res.dkim.push({ result: m[1].toLowerCase(), domain: d ? d[1].toLowerCase() : "", by }); }
    const spf = /\bspf=(\w+)([^;]*)/i.exec(ar); if (spf) { const d = /smtp\.mailfrom=(?:[^@;\s]*@)?([A-Za-z0-9.-]+)/i.exec(spf[2]); res.spf = { result: spf[1].toLowerCase(), domain: d ? d[1].toLowerCase() : "", by }; }
    const dm = /\bdmarc=(\w+)[^;]*header\.from=([A-Za-z0-9.-]+)/i.exec(ar); if (dm) res.dmarc = { result: dm[1].toLowerCase(), domain: dm[2].toLowerCase(), by };
  }
  if (!res.spf) { const rs = hall(H, "received-spf")[0]; if (rs) { const d = /envelope-from=<?(?:[^@>;\s]*@)?([A-Za-z0-9.-]+)/i.exec(rs); res.spf = { result: rs.split(/\s/)[0].toLowerCase(), domain: d ? d[1].toLowerCase() : "", by: "received-spf" }; } }
  return res;
}

// Proton (plus mode through the hydroxide bridge, 5-dic): Proton's MX writes ONE Authentication-Results per check
// ("mail.protonmail.ch; dmarc=pass ... header.from=x.com", spf, arc, "dkim=pass ... header.d=x.com header.b=\"WL02kCyF\"")
// right under its own "Received: ... by mailinNNN.protonmail.ch". Only that contiguous block counts. A sender could put
// look-alike lines at the top of its own headers (they would follow the block), so: the FIRST dmarc/spf line wins (Proton's
// come first), and a dkim pass is "confirmed" only if a DKIM-Signature with that d= and that b= prefix is in the message and
// no other line gives a different result for that same signature. hydroxide rebuilds the body, so our own DKIM check can't
// pass on Proton mail: this is the mailbox's verdict, used as evidence only when SIDES_CUSTODY_TRUST_MAILBOX=1.
function protonAuth(H) {
  const i = H.findIndex(h => h[0].toLowerCase() === "received");
  if (i < 0 || !/\bby\s+mailin\d*\.protonmail\.ch\b/i.test(H[i][1])) return null;
  const res = { by: "mail.protonmail.ch", origin: String(hall(H, "x-pm-origin")[0] || "").trim().toLowerCase().slice(0, 20), dkim: [], spf: null, dmarc: null };
  const seen = {};
  for (let j = i + 1; j < H.length; j++) {
    if (H[j][0].toLowerCase() !== "authentication-results") break;
    const v = H[j][1].replace(/\s+/g, " ").trim();
    if (!/^mail\.protonmail\.ch\s*;/i.test(v)) break;
    const t = v.replace(/^mail\.protonmail\.ch\s*;\s*/i, "");
    let m;
    if ((m = /^dkim=(\w+)(.*)$/i.exec(t))) {
      const d = /header\.d=([A-Za-z0-9.-]+)/i.exec(m[2]), bb = /header\.b="?([A-Za-z0-9+\/]+)/i.exec(m[2]);
      const x = { result: m[1].toLowerCase(), domain: d ? d[1].toLowerCase() : "", b: bb ? bb[1] : "" };
      const k = x.domain + "|" + x.b; (seen[k] = seen[k] || new Set()).add(x.result); res.dkim.push(x);
    } else if ((m = /^spf=(\w+)(.*)$/i.exec(t))) { if (!res.spf) { const d = /smtp\.mailfrom=(?:[^@;\s]*@)?([A-Za-z0-9.-]+)/i.exec(m[2]); res.spf = { result: m[1].toLowerCase(), domain: d ? d[1].toLowerCase() : "" }; } }
    else if ((m = /^dmarc=(\w+).*?header\.from=([A-Za-z0-9.-]+)/i.exec(t))) { if (!res.dmarc) res.dmarc = { result: m[1].toLowerCase(), domain: m[2].toLowerCase() }; }
  }
  const sigs = hall(H, "dkim-signature").map(tags);
  for (const x of res.dkim) x.confirmed = x.result === "pass" && x.b.length >= 6 && seen[x.domain + "|" + x.b].size === 1 &&
    sigs.some(g => String(g.d || "").toLowerCase() === x.domain && String(g.b || "").startsWith(x.b));
  return res;
}

// ---------------------------------------------------------------- DKIM (RFC 6376): our own verification
const canonBodyRelaxed = b => { let x = b.replace(/\r?\n/g, "\r\n").split("\r\n").map(l => l.replace(/[ \t]+/g, " ").replace(/ $/, "")).join("\r\n"); x = x.replace(/(\r\n)*$/, ""); return x ? x + "\r\n" : ""; };
const canonBodySimple = b => b.replace(/\r?\n/g, "\r\n").replace(/(\r\n)*$/, "") + "\r\n";
const canonHeadRelaxed = (n, v) => n.toLowerCase().trim() + ":" + v.replace(/\r?\n/g, "").replace(/[ \t]+/g, " ").trim();
function rawHeaderLines(head) { // [[name, raw text without the final CRLF]]
  const out = [];
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && out.length) out[out.length - 1][1] += "\r\n" + line;
    else { const i = line.indexOf(":"); if (i > 0) out.push([line.slice(0, i).trim(), line]); }
  }
  return out;
}
function tags(v) { const o = {}; for (const p of String(v).split(";")) { const i = p.indexOf("="); if (i > 0) o[p.slice(0, i).trim().toLowerCase()] = p.slice(i + 1).replace(/\s+/g, ""); } return o; }
function dkimSignedData(raw, sigLine, t) {
  const [head, body] = splitHead(raw);
  const [hc, bc] = String(t.c || "simple/simple").toLowerCase().split("/");
  const cb = (bc || "simple") === "relaxed" ? canonBodyRelaxed(body) : canonBodySimple(body);
  const bh = crypto.createHash("sha256").update(Buffer.from(cb, "latin1")).digest("base64");
  const lines = rawHeaderLines(head).filter(l => l[1] !== sigLine[1]), used = new Map(), parts = [];
  for (const name of String(t.h || "").split(":").map(x => x.trim()).filter(Boolean)) {
    const lc = name.toLowerCase(), idx = lines.map((l, i) => l[0].toLowerCase() === lc ? i : -1).filter(i => i >= 0);
    const k = used.get(lc) || 0; used.set(lc, k + 1);
    const pick = idx[idx.length - 1 - k]; if (pick === undefined) continue; // signed but absent: contributes nothing
    const [n, full] = lines[pick];
    parts.push(hc === "relaxed" ? canonHeadRelaxed(n, full.slice(full.indexOf(":") + 1)) : full);
  }
  const sigNoB = sigLine[1].replace(/(\bb=)[^;]*/, "$1");
  parts.push(hc === "relaxed" ? canonHeadRelaxed(sigLine[0], sigNoB.slice(sigNoB.indexOf(":") + 1)) : sigNoB);
  return { bh, data: Buffer.from(parts.join("\r\n") + (hc === "relaxed" ? "" : ""), "latin1") };
}
let RESOLVE = null; // tests may inject (name) -> [["v=DKIM1; p=..."]]
const OVERRIDES = new Map(); // test-app simulator: its sample domains' keys (never consulted for real domains on the main app)
async function txt(name) {
  if (OVERRIDES.has(name)) return OVERRIDES.get(name);
  if (RESOLVE) return RESOLVE(name);
  const dns = require("dns").promises;
  let t; try { return await Promise.race([dns.resolveTxt(name), new Promise((_, no) => { t = setTimeout(() => no(new Error("dns_timeout")), 4000); })]); } finally { clearTimeout(t); }
}
function pubKey(p, k) {
  const der = Buffer.from(p, "base64");
  if (k === "ed25519") return crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), der]), format: "der", type: "spki" });
  try { return crypto.createPublicKey({ key: der, format: "der", type: "spki" }); } catch (_) { return crypto.createPublicKey({ key: der, format: "der", type: "pkcs1" }); }
}
// -> [{ result: pass|fail|neutral|temperror|permerror, domain, selector, reason }]
async function verifyDkim(rawInput) {
  const raw = L1(rawInput).replace(/\r?\n/g, "\r\n"), [head] = splitHead(raw);
  const sigs = rawHeaderLines(head).filter(l => l[0].toLowerCase() === "dkim-signature");
  const out = [];
  for (const sl of sigs.slice(0, 5)) {
    const t = tags(sl[1].slice(sl[1].indexOf(":") + 1)), d = String(t.d || "").toLowerCase(), s = String(t.s || "");
    const r = { result: "permerror", domain: d, selector: s, reason: "" };
    try {
      const alg = String(t.a || "").toLowerCase();
      if (!d || !s || !t.b || !t.bh || !/^(rsa|ed25519)-sha256$/.test(alg)) { r.reason = "bad_signature_tags"; out.push(r); continue; }
      if (!/(^|:)\s*from\s*(:|$)/i.test(t.h || "")) { r.reason = "from_not_signed"; out.push(r); continue; }
      if (t.l != null) { r.result = "neutral"; r.reason = "body_length_limit"; out.push(r); continue; } // l= lets anyone append content
      if (t.x && +t.x < Date.now() / 1000) { r.result = "fail"; r.reason = "expired"; out.push(r); continue; }
      const { bh, data } = dkimSignedData(raw, sl, t);
      if (bh !== t.bh) { r.result = "fail"; r.reason = "body_hash_mismatch"; out.push(r); continue; }
      let rec; try { rec = (await txt(s + "._domainkey." + d)).map(x => Array.isArray(x) ? x.join("") : String(x)).find(x => /(^|;)\s*p=/.test(x)); } catch (e) { r.result = "temperror"; r.reason = "dns"; out.push(r); continue; }
      if (!rec) { r.reason = "no_key"; out.push(r); continue; }
      const kt = tags(rec); if (!kt.p) { r.reason = "key_revoked"; out.push(r); continue; }
      const kind = alg.startsWith("ed25519") ? "ed25519" : "rsa";
      if ((kt.k || "rsa").toLowerCase() !== kind) { r.reason = "key_type"; out.push(r); continue; }
      const key = pubKey(kt.p, kind), sig = Buffer.from(t.b, "base64");
      const ok = kind === "rsa" ? crypto.verify("sha256", data, key, sig) : crypto.verify(null, crypto.createHash("sha256").update(data).digest(), key, sig);
      r.result = ok ? "pass" : "fail"; if (!ok) r.reason = "signature_mismatch";
    } catch (e) { r.reason = "error:" + String(e && e.message || e).slice(0, 60); }
    out.push(r);
  }
  return out;
}
// Sign rsa-sha256 relaxed/relaxed. Used ONLY by the test-app simulator and the tests (never for real mail).
function signDkim(rawInput, o) {
  const raw = L1(rawInput).replace(/\r?\n/g, "\r\n");
  const t = { v: "1", a: "rsa-sha256", c: "relaxed/relaxed", d: o.domain, s: o.selector, t: String(Math.floor(Date.now() / 1000)), h: (o.headers || ["from", "to", "subject", "date", "message-id", "mime-version", "content-type"]).join(":") };
  t.bh = crypto.createHash("sha256").update(Buffer.from(canonBodyRelaxed(splitHead(raw)[1]), "latin1")).digest("base64");
  const val = Object.entries(t).map(([k, v]) => k + "=" + v).join("; ") + "; b=", line = "DKIM-Signature: " + val;
  const { data } = dkimSignedData(raw, ["DKIM-Signature", line], t);
  return line + crypto.sign("sha256", data, o.key).toString("base64") + "\r\n" + raw;
}

// ---------------------------------------------------------------- adapters -> one normalised message
function fromParsed(provider, p, raw, extraTo) {
  const H = p.headers, from = parseAddr(hget(H, "from"));
  const to = [...new Set([...addrList(hget(H, "to")), ...addrList(hget(H, "cc")), ...addrList(hget(H, "delivered-to")), ...addrList(hget(H, "x-original-to")), ...(extraTo || [])])];
  const dup = ["from", "subject", "to", "message-id"].filter(k => hall(H, k).length > 1); // a normal email has one of each
  return { provider, dup, id: hget(H, "message-id").replace(/[<>\s]/g, "").slice(0, 300), from, mailFrom: parseAddr(hget(H, "return-path")).addr,
    to, subject: words(hget(H, "subject")).slice(0, 500), text: p.text || "", html: p.html || "", headers: H, date: hget(H, "date"),
    attachments: (p.attachments || []).filter(a => a.buf && a.buf.length).slice(0, 10), auth: Object.assign(authResults(H), { own: false }), raw: raw || null };
}
function adaptRaw(buf, provider, extraTo) { const b = Buffer.isBuffer(buf) ? buf : Buffer.from(L1(buf), "latin1"); return fromParsed(provider || "raw", parseMime(b), b, extraTo); }
function adaptPostmark(j) {
  const rcpt = [...(j.ToFull || []), ...(j.CcFull || [])].map(x => String(x.Email || "").toLowerCase()).concat(addrList(j.OriginalRecipient || ""));
  if (j.RawEmail) return adaptRaw(Buffer.from(String(j.RawEmail), "utf8"), "postmark", rcpt);
  const H = (j.Headers || []).map(h => [String(h.Name), String(h.Value)]);
  const m = fromParsed("postmark", { headers: H, text: String(j.TextBody || ""), html: String(j.HtmlBody || ""),
    attachments: (j.Attachments || []).slice(0, 10).map(a => ({ filename: String(a.Name || "part"), mime: String(a.ContentType || "application/octet-stream").toLowerCase(), buf: Buffer.from(String(a.Content || ""), "base64") })) }, null, rcpt);
  m.from = parseAddr((j.FromFull && j.FromFull.Email) || j.From || ""); m.subject = String(j.Subject || "").slice(0, 500);
  if (j.MessageID && !m.id) m.id = String(j.MessageID);
  const st = hget(H, "x-spam-tests"); // SpamAssassin: DKIM_VALID_AU = valid DKIM signature from the author's (From) domain
  if (!m.auth.dkim.length && /\bDKIM_VALID_AU\b/.test(st)) m.auth.dkim.push({ result: "pass", domain: m.from.domain, by: "postmark-spamassassin" });
  else if (!m.auth.dkim.length && /\bDKIM_INVALID\b/.test(st)) m.auth.dkim.push({ result: "fail", domain: "", by: "postmark-spamassassin" });
  return m;
}
function envTo(f) { try { const e = JSON.parse(f.envelope || "{}"); return addrList([].concat(e.to || []).join(",")); } catch (_) { return []; } }
function adaptSendgrid(f, files) {
  if (f.email) return adaptRaw(Buffer.from(f.email, "utf8"), "sendgrid", envTo(f));
  const m = fromParsed("sendgrid", { headers: parseHeaders(String(f.headers || "")), text: f.text || "", html: f.html || "", attachments: files || [] }, null, envTo(f).concat(addrList(f.to || "")));
  if (f.subject) m.subject = String(f.subject).slice(0, 500); if (f.from) m.from = parseAddr(f.from);
  const dk = [...String(f.dkim || "").matchAll(/@([A-Za-z0-9.-]+)\s*:\s*(\w+)/g)].map(x => ({ result: x[2].toLowerCase(), domain: x[1].toLowerCase(), by: "sendgrid" })); // "{@tixr.com : pass}"
  if (dk.length) m.auth.dkim = dk;
  if (f.SPF) { let from = ""; try { from = JSON.parse(f.envelope || "{}").from || ""; } catch (_) {} m.auth.spf = { result: String(f.SPF).toLowerCase(), domain: String(from).split("@")[1] || "", by: "sendgrid" }; }
  return m;
}
function adaptMailgun(f, files) {
  if (f["body-mime"]) return adaptRaw(Buffer.from(f["body-mime"], "utf8"), "mailgun", addrList(f.recipient || ""));
  let H = []; try { H = (JSON.parse(f["message-headers"] || "[]") || []).map(x => [String(x[0]), String(x[1])]); } catch (_) {}
  const m = fromParsed("mailgun", { headers: H, text: f["body-plain"] || "", html: f["body-html"] || "", attachments: (files || []).filter(a => /^attachment/.test(a.name || "")) }, null, addrList(f.recipient || ""));
  if (f.from) m.from = parseAddr(f.from); if (f.subject) m.subject = String(f.subject).slice(0, 500);
  const dk = hget(H, "x-mailgun-dkim-check-result"), sp = hget(H, "x-mailgun-spf");
  if (dk) m.auth.dkim = [{ result: dk.toLowerCase(), domain: String(tags(hget(H, "dkim-signature")).d || "").toLowerCase(), by: "mailgun" }];
  if (sp) m.auth.spf = { result: sp.toLowerCase(), domain: String(f.sender || "").split("@")[1] || "", by: "mailgun" };
  return m;
}
function adaptNormalized(j) {
  if (j.raw) return adaptRaw(Buffer.from(String(j.raw), "base64"), String(j.provider || "normalized").slice(0, 30), (j.to || []).map(x => String(x).toLowerCase()));
  const H = (j.headers || []).map(h => Array.isArray(h) ? [String(h[0]), String(h[1])] : [String(h.name), String(h.value)]);
  const m = fromParsed(String(j.provider || "normalized").slice(0, 30), { headers: H, text: String(j.text || ""), html: String(j.html || ""),
    attachments: (j.attachments || []).slice(0, 10).map(a => ({ filename: String(a.filename || "part"), mime: String(a.mime || a.content_type || "application/octet-stream").toLowerCase(), buf: Buffer.from(String(a.content || ""), "base64") })) }, null, (j.to || []).map(x => String(x).toLowerCase()));
  m.from = parseAddr(j.from || ""); m.subject = String(j.subject || "").slice(0, 500); m.id = String(j.id || j.message_id || m.id || "").slice(0, 300);
  if (j.auth) { m.auth.dkim = (j.auth.dkim || []).map(x => ({ result: String(x.result || "").toLowerCase(), domain: String(x.domain || "").toLowerCase(), by: "normalized" })); m.auth.spf = j.auth.spf || null; }
  return m;
}
// Webhook body as a Buffer (Vercel parses json/urlencoded/text itself; octet-stream arrives as a Buffer, multipart unparsed).
async function rawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") return Buffer.from(req.body, "utf8");
  if (req.body && typeof req.body === "object") return null;
  if (!req.on || req.readableEnded) return Buffer.alloc(0);
  const chunks = []; let n = 0;
  await new Promise((ok, no) => {
    const t = setTimeout(ok, 8000);
    req.on("data", c => { n += c.length; if (n > 6e6) { clearTimeout(t); no(Object.assign(new Error("body_too_large"), { code: 413 })); } else chunks.push(c); });
    req.on("end", () => { clearTimeout(t); ok(); }); req.on("error", e => { clearTimeout(t); no(e); });
  });
  return Buffer.concat(chunks);
}
// req -> normalised message (throws {code:400} on garbage)
async function adapt(provider, req) {
  provider = String(provider || "").toLowerCase();
  const ct = String((req.headers && req.headers["content-type"]) || "").toLowerCase();
  const bad = m => Object.assign(new Error(m), { code: 400 });
  if (provider === "raw" || provider === "cloudflare") {
    const b = await rawBody(req); if (!b || b.length < 20) throw bad("empty_message");
    return adaptRaw(b, provider, addrList(String((req.query && req.query.rcpt) || (req.headers && req.headers["x-dentro-rcpt"]) || "")));
  }
  let obj = req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body) ? req.body : null, files = [];
  if (!obj) {
    const b = await rawBody(req); if (!b || !b.length) throw bad("empty_body");
    if (ct.includes("multipart/form-data")) { const p = parseMime("Content-Type: " + req.headers["content-type"] + "\r\n\r\n" + b.toString("latin1")); obj = p.fields; files = p.attachments; }
    else if (ct.includes("application/x-www-form-urlencoded")) obj = Object.fromEntries(new URLSearchParams(b.toString("utf8")));
    else { try { obj = JSON.parse(b.toString("utf8")); } catch (_) { throw bad("bad_json"); } }
  }
  if (provider === "postmark") return adaptPostmark(obj);
  if (provider === "sendgrid") return adaptSendgrid(obj, files);
  if (provider === "mailgun") return adaptMailgun(obj, files);
  if (provider === "normalized" || provider === "json") return adaptNormalized(obj);
  throw bad("unknown_provider");
}
// With the raw message we check DKIM ourselves and ignore what the provider claimed.
async function authenticate(m) {
  if (m.raw && m.raw.length) { m.auth.dkim = (await verifyDkim(m.raw)).map(x => Object.assign(x, { by: "dentro" })); m.auth.own = true; }
  return m;
}
module.exports = { parseMime, parseHeaders, parseAddr, addrList, authResults, protonAuth, verifyDkim, signDkim, adapt, adaptRaw, adaptPostmark, adaptSendgrid, adaptMailgun,
  adaptNormalized, authenticate, rawBody, words, hget, OVERRIDES, setResolver: f => { RESOLVE = f; } };
