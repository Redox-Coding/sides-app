// Email and Luma account of a profile (POST /api/me, Seeker app dentro-seeker#15/#17). Tickets are transferred to the linked
// address, so it is saved only after its owner sends back a 6-digit code (Redox review of #585, feedback e47c7681).
//   {action:"link", email?, luma_email?}  a value -> a code goes to that address, NOTHING is saved yet: {pending:{address, expires_at,
//                                         resend_at}}. "" or null -> unlinked at once, no code.
//   {action:"link_confirm", code}         the right code -> saved: {profile, linked}
// Rules: 10 min per code, 5 attempts, one code waiting per profile, 60 s between codes, one address per profile and one profile
// per address. That an address is already linked to someone else is said only to who proved it is theirs (never on "link").
// A code nobody used is deleted once it expires (purge), so its address isn't kept.
// email: wallet (SIWS) accounts only; a Privy account's email is the one it signs in with.
// Needs supabase/schema_v31_profile_link.sql. Sending is OFF until api/_codemail.js has a mailbox: "link" answers 503 then.
const crypto = require("crypto");
const A = require("./_auth");
const M = require("./_codemail");
const TTL_MS = 10 * 60e3, RESEND_MS = 60e3, MAX_TRIES = 5;
const has = (b, k) => Object.prototype.hasOwnProperty.call(b, k);
const mac = data => crypto.createHmac("sha256", require("./_walletauth").secret()).update(data).digest("hex");
const hashOf = (pid, address, code) => mac("link-code|" + pid + "|" + address + "|" + code);
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const row = async q => ((await A.sb(q)) || [])[0] || null;
const unavailable = e => { throw e && e.message === "db_error" ? A.err("luma_link_unavailable", 503) : e; }; // schema_v31 not applied yet

// luma_email is read apart so a database without schema_v31 still answers.
async function linked(profile) {
  if (!profile || !profile.id) return { email: null, luma_email: null };
  const r = await row("profiles?id=eq." + profile.id + "&select=luma_email&limit=1").catch(() => null);
  return { email: profile.email || null, luma_email: (r && r.luma_email) || null };
}
async function save(profile, body) {
  const r = await A.sb("profiles?id=eq." + profile.id + "&select=" + A.PUB_PROFILE, { method: "PATCH", body: Object.assign({ updated_at: new Date().toISOString() }, body), headers: { prefer: "return=representation" } });
  const p = (r && r[0]) || profile;
  return { profile: p, linked: await linked(p) };
}
async function start(profile, claims, b, ip) {
  const asked = ["email", "luma_email"].filter(k => has(b, k));
  if (!asked.length) throw A.err("nothing_to_link", 400);
  if (asked.includes("email") && !claims.wallet) throw A.err("email_from_login", 400);
  const off = asked.filter(k => b[k] === null || b[k] === ""), fields = asked.filter(k => !off.includes(k));
  const vals = fields.map(k => typeof b[k] === "string" ? require("./_flows").normEmail(b[k]) : null);
  if (vals.some(v => !v)) throw A.err("bad_email", 400);
  if (new Set(vals).size > 1 || (off.length && fields.length)) throw A.err("one_address", 400); // link one address, or unlink; not both at once
  if (off.length) {
    await A.sb("link_codes?profile_id=eq." + profile.id, { method: "DELETE" }).catch(() => null); // a code still waiting must not bring it back
    return save(profile, Object.fromEntries(off.map(k => [k, null]))).catch(unavailable);
  }
  const address = vals[0], now = await linked(profile);
  if (fields.every(k => now[k] === address)) return { profile, linked: now }; // already linked and proved
  if (!M.on()) throw A.err("link_code_off", 503);
  const prev = await row("link_codes?profile_id=eq." + profile.id + "&select=sent_at&limit=1").catch(unavailable);
  const wait = prev ? Date.parse(prev.sent_at) + RESEND_MS - Date.now() : 0;
  if (wait > 0) throw Object.assign(A.err("code_just_sent", 429), { retryAfter: Math.ceil(wait / 1000) });
  await A.limit("u:" + profile.id + ":linkcode", 5, 3600);
  await A.limit("ip:" + ip + ":linkcode", 30, 3600);
  await A.limit("to:" + mac("link-to|" + address).slice(0, 32) + ":linkcode", 5, 3600); // nobody's inbox gets flooded from many accounts
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, "0"), t = Date.now();
  const w = { address, fields, code_hash: hashOf(profile.id, address, code), attempts: 0, sent_at: new Date(t).toISOString(), expires_at: new Date(t + TTL_MS).toISOString() };
  await A.sb("link_codes?on_conflict=profile_id", { method: "POST", body: Object.assign({ profile_id: profile.id }, w), headers: { prefer: "resolution=merge-duplicates" } }).catch(unavailable);
  try { await M.send(address, code, TTL_MS / 60e3); }
  catch (_) { // it never left: don't make the user wait 60 s for nothing
    await A.sb("link_codes?profile_id=eq." + profile.id + "&code_hash=eq." + w.code_hash, { method: "DELETE" }).catch(() => null);
    throw A.err("code_not_sent", 502);
  }
  return { pending: { address, expires_at: w.expires_at, resend_at: new Date(t + RESEND_MS).toISOString() } };
}
async function confirm(profile, claims, b) {
  const code = String(b.code === undefined || b.code === null ? "" : b.code).replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) throw A.err("bad_code", 400);
  const mine = "link_codes?profile_id=eq." + profile.id;
  const w = await row(mine + "&select=address,fields,code_hash,attempts,expires_at&limit=1").catch(unavailable);
  if (!w || Date.parse(w.expires_at) <= Date.now()) throw A.err("code_expired", 410);
  if (w.attempts >= MAX_TRIES) throw A.err("too_many_attempts", 429);
  // the attempt is counted BEFORE looking at the code, and only one request can take each number: parallel guesses don't get extra tries
  const got = await A.sb(mine + "&code_hash=eq." + w.code_hash + "&attempts=eq." + w.attempts + "&select=attempts", { method: "PATCH", body: { attempts: w.attempts + 1 }, headers: { prefer: "return=representation" } });
  if (!got || !got.length) throw A.err("try_again", 409);
  if (!same(hashOf(profile.id, w.address, code), w.code_hash)) throw w.attempts + 1 >= MAX_TRIES ? A.err("too_many_attempts", 429) : A.err("wrong_code", 400);
  const used = await A.sb(mine + "&code_hash=eq." + w.code_hash + "&select=profile_id", { method: "DELETE", headers: { prefer: "return=representation" } }); // one use
  if (!used || !used.length) throw A.err("try_again", 409);
  const body = Object.fromEntries(w.fields.filter(k => k === "luma_email" || claims.wallet).map(k => [k, w.address]));
  // one address per profile: on a wallet account the new one also replaces an older one in the other field
  if (claims.wallet) { const now = await linked(profile); for (const k of ["email", "luma_email"]) if (now[k] && now[k] !== w.address) body[k] = w.address; }
  try { return await save(profile, body); }
  catch (e) { throw e && e.message === "conflict" ? A.err("email_taken", 409) : e; } // unique indexes of schema_v31
}
// Codes that expired unused (GET /api/orders?action=sweep, every 5 min). Never throws: without schema_v31 there is nothing to delete.
async function purge() {
  await A.sb("link_codes?expires_at=lt." + new Date().toISOString(), { method: "DELETE" }).catch(() => null);
}
module.exports = { linked, start, confirm, purge, TTL_MS, RESEND_MS, MAX_TRIES };
