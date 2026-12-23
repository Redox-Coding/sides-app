// /api/listings
// GET                    -> active listings, public fields + seller {id,name,since,u,d,sales}  [?event=<id>]
// GET ?mine=1            -> your listings (auth) · 15-dic + custody_state: pending_custody | review | ready (draft, ticket held:
//                           set the price) | live | sold | removed
// 15-dic (Redox, feedback 92cf4ade, issue #665) "no custody, no listing": the public market and Activity only show a ticket
//   Dentro holds (custody held) or a side-event QR already checked and stored. The rest is only in the seller's My listings.
// GET ?activity=1 [&event=<id>] -> 9-dic public Activity: sales, sales from accepted offers and new listings (public names only)
// POST {client_id,event_id,kind,side_id|tier,price,currency?,note?,qr?}  -> create (auth); idempotent per client_id.
//      v12: currency = USD|EUR|AED|GBP -> price is in that currency (stored as price_fiat); price_usdc is the CoinGecko
//      equivalent at publish time and is recomputed live when someone buys.
//      qr = data URL (png/jpeg, <= 1.2 MB) for side-event QRs. QR reviewer (api/_qr.js): the server decodes it, requires a
//      Luma check-in link for the chosen side event and rejects duplicates (hash of the decoded content). Optional
//      qr_crop (the QR area at full resolution) and qr_text (what the browser decoded) help but are never trusted alone.
//      Stored in the PRIVATE bucket: <id>.png = clean regenerated QR (what the buyer gets; same bytes as the original),
//      <id>-crop.png = crop of the original QR only (buyer's "Show original QR" and Admin), <id>-orig.<ext> = the
//      screenshot (evidence for Sides admins only). Side events without a known Luma id -> status "review" (Admin queue).
//      In the database: qr_hash (one-way), qr_luma_evt (public event id), qr_verdict, qr_check (reason, QR size, Luma
//      event name). The check-in key (pk) itself is never stored in a table.
// POST ?check=1 {event_id, side_id, qr, qr_crop?, qr_text?} -> dry run of the QR reviewer (nothing is saved)
// Main-event listings carry custody_email = t-<code>@SIDES_CUSTODY_DOMAIN (api/_net.js), null when no domain is set.
// 4-dic (Redox) AUTOMATIC custody (api/_custody.js, docs/custodia-automatica.md): the ticket email that arrives at that address is
// checked by the server and the listing goes live by itself (custody held) or waits in custody "review" with a reason.
// POST ?custody_inbound=<raw|cloudflare|postmark|sendgrid|mailgun|normalized>  -> inbound email webhook (shared secret
//      SIDES_CUSTODY_INBOUND_SECRET; no secret = 404). Public path: /api/custody-inbound/<provider> (vercel.json rewrite).
// POST ?custody_sim=1 {id, scenario?} -> TEST APP ONLY: a sample transfer email for your listing goes through the SAME
//      pipeline (scenario valid | link | pdf | fake_sender | dkim_fail | wrong_event | duplicate). The main app answers 404.
// PATCH ?id= {price} -> 9-dic: change the price of my active listing (same currency; not while reserved or under a pending offer >= price).
// PATCH ?id= {custody:"check"} -> "I've sent it". With automatic custody it changes nothing (just returns the listing: the app
//      re-checks); only on an app without automatic custody (main app before its domain exists) it flags "check" for an admin.
// DELETE ?id=<uuid>      -> remove your listing (only if not sold); its collateral, if any, goes back to the seller on-chain
// POST ?collateral=prepare {id, amount} -> 5-dic optional seller collateral: post_bond tx for the seller to sign (SIDES_COLLATERAL=1)
// POST ?collateral=submit {id, tx} | ?collateral=withdraw {id}  -> send it / take it back while unsold (api/_collateral.js)
// POST ?offer=1 {id, amount, ticket_email?} -> tx to sign (money locked) | ?offer=decide {offer_id, accept} | ?offer=withdraw {offer_id}
//                          -> 8-dic offers with the money in the escrow (api/_offers.js; SIDES_INBOX=1, test app / devnet program)
// POST ?sample_qr=1 {event_id, side_id} -> TEST APP ONLY (net().sampleQr): a valid sample Luma check-in QR (PNG data URL)
//      for that side event, with a fresh key "dentro-sample-…" so it passes the reviewer once and is never a duplicate.
//      The main app answers 404 and its reviewer rejects any QR whose key starts with "dentro-sample-".
const { send } = require("./_helius");
const A = require("./_auth");
const C = require("./_catalog");
const COLS = "id,client_id,event_id,kind,side_id,tier,price_usdc,currency,price_fiat,custody,status,note,created_at,reserved_until,qr_verdict";
const Q = require("./_qr");
const G = require("./_coingecko");
const CURS = ["USD", "EUR", "AED", "GBP"];
const SAMPLE_PK = /[?&]pk=dentro-sample-/i; // sample QRs of the test app (never accepted on the main app)
const nowIso = () => new Date().toISOString();
const IMG = { "image/png": [0x89, 0x50, 0x4e, 0x47], "image/jpeg": [0xff, 0xd8, 0xff], "image/webp": [0x52, 0x49, 0x46, 0x46] };
function parseImage(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return null;
  const buf = Buffer.from(m[2], "base64");
  if (buf.length < 100 || buf.length > 1.2e6) return null;
  const sig = IMG[m[1]]; if (!sig.every((b, i) => buf[i] === b)) return null;
  if (m[1] === "image/webp" && buf.subarray(8, 12).toString("ascii") !== "WEBP") return null;
  return { mime: m[1], buf };
}
// QR reviewer for one upload. -> { status, body } to send back as an error, or { ok, verdict, reason, p, d, img }
const FROM_QR = "from_qr"; // reviewQr: no Luma link given -> the QR's own Luma event must match the Dentro event's city + week
async function reviewQr(b, eventId, sideId, sellerId, wantEvt) {
  const img = parseImage(b.qr); if (!img) return { status: 400, body: { ok: false, error: "bad_qr_image" } };
  let d = Q.decode(img);
  if (!d.text && b.qr_crop) { const c = parseImage(b.qr_crop); if (c) { const d2 = Q.decode(c); if (d2.text) d = d2; } }
  if (!d.text) return { status: 422, body: { ok: false, error: d.error || "qr_unreadable" } };
  if (typeof b.qr_text === "string" && b.qr_text.trim() && b.qr_text.trim() !== d.text) return { status: 422, body: { ok: false, error: "qr_mismatch" } };
  const p = Q.parseLuma(d.text); if (!p.ok) return { status: 422, body: { ok: false, error: p.error } };
  if (SAMPLE_PK.test(d.text) && !require("./_net").net().sampleQr) return { status: 422, body: { ok: false, error: "qr_sample_not_allowed" } };
  const fromQr = wantEvt === FROM_QR, want = fromQr ? null : wantEvt !== undefined ? wantEvt : C.sideLuma(eventId, sideId);
  let verdict = "match", reason = null, luma = null;
  // 5-dic 16:37: another event's QR is refused first, whatever its key looks like
  if (want && want !== p.evt) { const le = await Q.lumaEvent(p.evt); return { status: 422, body: { ok: false, error: "qr_wrong_event", luma_name: le ? le.name : null } }; }
  if (p.odd) { verdict = "review"; reason = p.odd; }
  else if (p.suspect) { verdict = "review"; reason = p.suspect; }
  else if (!want && fromQr) {
    const L = require("./_luma"), r = await L.resolve(p.evt).catch(() => null), fit = r && r.ok ? L.fitsEvent(r.info, C.ev(eventId)) : null;
    if (fit && fit.ok) luma = { evt: r.info.evt, url: r.info.url, name: r.info.name, transfer: r.info.transfer, sample: false, source: "qr", live: true };
    else { verdict = "review"; reason = r && r.ok ? "qr_event_other_city_or_week" : "side_without_luma_id"; }
  }
  else if (!want) { verdict = "review"; reason = "side_without_luma_id"; }
  // 5-dic capa 1b (OFF unless SIDES_LUMA_PK_CHECK=1, UNVERIFIED with a real key): Luma's public JSON asked with the QR's key
  if (verdict === "match" && p.pk) { const ps = await require("./_luma").pkStatus(p.evt, p.pk).catch(() => null);
    if (ps && (!ps.approved || !ps.tickets)) return { status: 422, body: { ok: false, error: "qr_not_valid_on_luma" } };
    if (ps && ps.transfers_out) { verdict = "review"; reason = "luma_transfer_pending"; } }
  // duplicates: same decoded QR live, in review or sold anywhere on Sides (or removed by a moderator)
  const dup = await A.sb("listings?qr_hash=eq." + p.hash + "&or=(status.in.(active,reserved,review,sold),removed_reason.in.(moderation,review_rejected))&select=id,seller_id,status&limit=5");
  if (dup && dup.length) return { status: 409, body: { ok: false, error: dup.some(x => x.seller_id === sellerId && x.status !== "sold") ? "qr_duplicate_mine" : "qr_duplicate" } };
  return { ok: true, verdict, reason, p, d, img, luma };
}
// 5-dic (Redox: Dentro only admits events that work with Luma; net().lumaOnly) -> which Luma event a listing is for and which
// custody flow it takes: Luma transfer ON (Enterprise) -> "platform" (the seller transfers it to Dentro's address); OFF -> the
// seller uploads the Luma QR / Wallet pass ("upload"; side events: "qr"), checked against that event and rebuilt clean.
// Known events come from the catalogue (LUMA_MAIN / LUMA); otherwise the seller pastes the event's Luma link, read from its
// PUBLIC page (same city + same week as the Dentro event). -> { ok, luma, flow } | { status, body }
// 5-dic 16:37 (Redox corrects "Luma only"): events whose ticket is NOT on Luma are taken too. Their ticket profile
// (api/_ticket_profiles.json via api/_profiles.js) says what the seller uploads and how it is checked -> flow "upload",
// luma null, profile set. receive "closed" (e.g. ETHDenver before its registration opens) -> 409 event_tickets_not_open.
// 9-dic (Vacas): the Luma link is OPTIONAL when publishing (opt.optional): without it a side-event QR names its own Luma event
// (checked against the Dentro event's city + week in reviewQr) and a main ticket goes to the upload flow.
async function lumaPlan(b, eid, kind, sid, opt) {
  const L = require("./_luma"), PR = require("./_profiles"), e = C.ev(eid), known = C.lumaFor(eid, kind, sid);
  if (known === false) {
    const pv = PR.view(eid);
    if (!pv) return { status: 409, body: { ok: false, error: "event_not_on_luma" } };
    if (pv.receive === "closed") return { status: 409, body: { ok: false, error: "event_tickets_not_open", reason: pv.closed_reason, profile: pv } };
    // 10-dic (Redox, feedback d44d6911): resale only once the tickets are issued and their format is known (resale_open in the profile)
    if (!pv.resale_open) return { status: 409, body: { ok: false, error: "event_tickets_not_open", reason: pv.resale_closed_reason, profile: pv } };
    return { ok: true, luma: null, profile: pv, flow: "upload" };
  }
  let info;
  if (known) {
    info = { evt: known.evt, url: known.url, name: null, transfer: !!known.transfer, sample: !!known.sample, source: "catalog" };
    if (!known.sample) { const r = await L.resolve(known.evt); if (r.ok) Object.assign(info, { name: r.info.name, url: r.info.url, transfer: r.info.transfer, live: true }); }
  } else {
    const link = String(b.luma_url || "").trim();
    if (!link) {
      if (!(opt && opt.optional)) return { status: 409, body: { ok: false, error: "luma_link_needed" } };
      return { ok: true, luma: null, flow: kind === "qr" ? "qr" : "upload", profile: kind === "qr" ? null : PR.view(eid), noLink: true };
    }
    const r = await L.resolve(link);
    if (!r.ok) return { status: r.error === "luma_unreachable" ? 503 : 422, body: { ok: false, error: r.error } };
    const fit = L.fitsEvent(r.info, e);
    if (!fit.ok) return { status: 422, body: { ok: false, error: "luma_link_other_event", luma_name: r.info.name, luma_city: r.info.city, luma_start: r.info.start_at, city_ok: fit.city, date_ok: fit.date } };
    info = { evt: r.info.evt, url: r.info.url, name: r.info.name, transfer: r.info.transfer, sample: false, source: "seller", live: true, start_at: r.info.start_at, city: r.info.city };
  }
  // side-event QRs stay QRs even with transfer on (pending decision, docs/luma.md); main tickets follow the Luma setting
  const flow = kind === "qr" ? "qr" : info.transfer ? "platform" : "upload";
  return { ok: true, luma: info, flow, profile: kind === "qr" ? null : PR.view(eid) };
}
// what buyers/sellers see about Luma for a listing row (lumaOnly apps): {evt,name,url,transfer,source} or false (= not on Luma)
function lumaView(r) {
  if (r.luma_evt) return { evt: r.luma_evt, name: r.luma_name || null, url: r.luma_url || null, transfer: !!r.luma_transfer };
  const k = C.lumaFor(r.event_id, r.kind, r.side_id);
  if (k) return { evt: k.evt, name: null, url: k.url, transfer: !!k.transfer, sample: !!k.sample };
  if (r.kind === "qr" && r.qr_luma_evt) return { evt: r.qr_luma_evt, name: null, url: null, transfer: false }; // a Luma QR by construction
  // 5-dic 16:37: not on Luma but with an open ticket profile -> sellable, the card says who issues it
  const pv = r.kind !== "qr" && k === false ? require("./_profiles").view(r.event_id) : null;
  if (pv && pv.receive !== "closed") return { evt: null, platform: pv.platform_name, receive: pv.receive };
  return false;
}
const LUMA_COLS = ",luma_evt,luma_name,luma_url,luma_transfer";
// the Luma event id of a listing: its own (set at publish) or the catalogue's
async function listingLumaEvt(l) {
  const r = await A.sb("listings?id=eq." + l.id + "&select=luma_evt&limit=1").catch(() => null);
  if (r && r[0] && r[0].luma_evt) return r[0].luma_evt;
  const k = C.lumaFor(l.event_id, l.kind || "transfer", l.side_id); return k && k.evt ? k.evt : null;
}
async function storagePut(path, img) {
  const url = process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr/" + path, k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(url, { method: "POST", headers: { apikey: k, authorization: "Bearer " + k, "content-type": img.mime, "x-upsert": "true" }, body: img.buf });
  if (!r.ok) throw A.err("upload_failed", 502);
}
// 10-dic (Redox, feedback 230ba61b) «ticket first» for Luma transfers: the listing is born as a DRAFT (schema_v25 listings.draft)
// so the seller gets their own Dentro address before setting a price. A draft is never public, never buyable and never offered on;
// it is published (price + currency + note, draft=false) only once Dentro holds the ticket. Older databases (no column) -> off.
let HAS_DRAFT = null;
async function hasDraft() {
  if (HAS_DRAFT !== null) return HAS_DRAFT;
  try { await A.sb("listings?select=draft&limit=1"); HAS_DRAFT = true; } catch (e) { if (e.message !== "db_error") return false; HAS_DRAFT = false; }
  return HAS_DRAFT;
}
// 15-dic "no custody, no listing" (issue #665): main tickets only once Dentro holds them; QRs were checked when published
const HELD = "or(kind.eq.qr,custody.eq.held)";
function custodyState(r) {
  if (r.status === "sold") return "sold";
  if (r.status === "removed") return "removed";
  if (r.status === "review" || r.custody === "review") return "review";
  if (r.kind !== "qr" && r.custody !== "held") return "pending_custody";
  return r.draft ? "ready" : "live";
}
async function publicList(evq) {
  // 15-dic: with schema_v30 a listing someone is paying for stays on sale (the first payment confirmed wins, api/_race.js)
  const open = (await require("./_race").on()) ? "status.in.(active,reserved)" : "or(status.eq.active,and(status.eq.reserved,reserved_until.lt." + nowIso() + "))";
  const live = "and=(" + open + "," + HELD + ")";
  const ND = (await hasDraft()) ? "&draft=is.false" : "";
  const pq = c => "listings?" + live + ND + (evq ? "&event_id=eq." + evq : "") + "&select=" + COLS + c + ",seller_id,seller:profiles!listings_seller_id_fkey(id,display_name,created_at,blocked_at)&order=created_at.desc&limit=300";
  // 5-dic: custody_flow / custody_platform (schema_v17) tell the buyer how the ticket reaches them (flow A asks for an email)
  const CC = require("./_collateral").enabled() ? ",collateral_usdc,collateral" : ""; // 5-dic collateral (schema_v19)
  const rows = await A.sb(pq(",custody_flow,custody_platform,qr_luma_evt" + LUMA_COLS + CC)).catch(e => { if (e.message === "db_error" && CC) return A.sb(pq(",custody_flow,custody_platform,qr_luma_evt" + LUMA_COLS)); throw e; }).catch(e => { if (e.message === "db_error") return A.sb(pq(",custody_flow,custody_platform")); throw e; }).catch(e => { if (e.message === "db_error") return A.sb(pq("")); throw e; });
  const LO = require("./_net").net().lumaOnly;
  const ok = (rows || []).filter(r => r.seller && !r.seller.blocked_at);
  const st = await A.statsFor(ok.map(r => r.seller_id));
  // public read (also for visitors without an account): no client_id, QR, custody email, custody detail or payout wallet
  return ok.map(r => { const s = r.seller; delete r.seller_id; delete r.reserved_until; delete r.client_id; r.status = "active";
    r.seller = Object.assign(A.pubUser(s), st[s.id] || { u: 0, d: 0, sales: 0 });
    if (CC) { r.collateral = require("./_collateral").pubView(r.collateral, r.collateral_usdc); delete r.collateral_usdc; }
    if (LO) r.luma = lumaView(r); delete r.luma_evt; delete r.luma_name; delete r.luma_url; delete r.luma_transfer; delete r.qr_luma_evt; return r; });
}
// 9-dic (feedback 7c814ae0) public market Activity, like OpenSea's: sales, sales from an accepted offer and new listings.
// Names are the public profile names (same as on listings); no wallets, emails, QR or order detail. Blocked users show as "Dentro user".
async function activity(evq) {
  const P = "(id,display_name,blocked_at)";
  const who = p => p ? { id: p.id, name: p.blocked_at ? "Dentro user" : (p.display_name || "Dentro user") } : null;
  const [ords, lsts, offs] = await Promise.all([
    A.sb("orders?state=in.(paid,issue,dispute,released)" + (evq ? "&event_id=eq." + evq : "") + "&select=id,price_usdc,currency,price_fiat,paid_at,created_at,event_id,listing:listings!orders_listing_id_fkey(id,kind,side_id,tier,event_id),buyer:profiles!orders_buyer_id_fkey" + P + ",seller:profiles!orders_seller_id_fkey" + P + "&order=created_at.desc&limit=150").catch(() => []),
    A.sb("listings?status=in.(active,reserved,sold)&" + HELD.replace(/^or/, "or=") + ((await hasDraft()) ? "&draft=is.false" : "") + (evq ? "&event_id=eq." + evq : "") + "&select=id,kind,side_id,tier,event_id,price_usdc,currency,price_fiat,created_at,seller:profiles!listings_seller_id_fkey" + P + "&order=created_at.desc&limit=150").catch(() => []),
    A.sb("offers?status=eq.accepted&order_id=not.is.null&select=order_id&order=decided_at.desc&limit=1000").catch(() => [])]);
  const viaOffer = new Set((offs || []).map(x => x.order_id));
  const item = (t, at, r, l, from, to) => ({ t, at, price: +r.price_usdc, cur: r.currency && +r.price_fiat > 0 ? r.currency : null, fiat: r.currency && +r.price_fiat > 0 ? +r.price_fiat : null,
    ev: l.event_id, kind: l.kind, side: l.kind === "qr" ? l.side_id : null, tier: l.kind === "qr" ? null : l.tier, lid: l.id, from: who(from), to: who(to) });
  const out = [];
  for (const o of ords || []) if (o.listing && o.seller && o.buyer) out.push(item(viaOffer.has(o.id) ? "offer" : "sale", o.paid_at || o.created_at, o, Object.assign({}, o.listing, { event_id: o.event_id || o.listing.event_id }), o.seller, o.buyer));
  for (const l of lsts || []) if (l.seller && !l.seller.blocked_at) out.push(item("list", l.created_at, l, l, l.seller, null));
  return out.filter(x => C.ev(x.ev)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 200);
}
// Everything a listing holds goes back when it leaves the market, whoever takes it down (its seller, or Dentro's moderation):
// collateral, pending offers and the ticket. keepFiles: moderation keeps the QR files, they are the evidence.
async function takeDown(x, why, keepFiles) {
  const out = { collateral: null, returned: false, deleted: 0 };
  // 5-dic (Redox) collateral: an unsold listing that is cancelled gives the seller their collateral back (operator signs)
  if (require("./_collateral").enabled()) { const Co = require("./_collateral"), lc = ((await A.sb("listings?id=eq." + x.id + "&select=id,seller_id,status,collateral,collateral_usdc").catch(() => [])) || [])[0];
    if (lc && lc.collateral && lc.collateral.bond) out.collateral = await Co.withdraw(lc, why === "moderation" ? "moderation" : "listing_removed").then(c => c ? Co.sellerView(c.collateral, c.collateral_usdc) : null).catch(() => ({ state: "return_failed" })); }
  // 8-dic: pending offers on it give the buyers their money back (on-chain cancel_offer; the sweep finishes any left)
  await require("./_offers").closeForListing(x.id, null, "gone", 3).catch(() => null);
  if (x.kind === "qr") {
    if (keepFiles) return out;
    // 5-dic (Redox) flow B for side-event QRs too: unsold and cancelled -> the seller still has it, Dentro deletes its copies
    out.deleted = await require("./_flows").del([x.qr_path, x.qr_path ? x.id + "-crop.png" : null, x.qr_orig_path]);
    if (out.deleted) await A.sb("listings?id=eq." + x.id, { method: "PATCH", body: { qr_path: null, qr_orig_path: null } }).catch(() => null);
    return out;
  }
  // 4-dic (Redox): unsold and Dentro held the ticket -> it goes back to the seller ("Returned to you", downloadable)
  out.returned = !!(await require("./_custody").returnToSeller(x.id, "cancelled", null).catch(() => null));
  return out;
}
// A payment for this listing is on its way to Solana right now (api/_race.js lock)
const paying = async id => { if (!(await require("./_race").on())) return false; const l = ((await A.sb("listings?id=eq." + id + "&select=paying_order,paying_until")) || [])[0]; return !!(l && l.paying_order && Date.parse(l.paying_until || 0) > Date.now()); };
// "active", or "reserved" by a checkout that ran out (nobody finished it), and nobody paying at this instant: the seller's to change
const freeNow = async () => "&status=in.(active,reserved)&or=(reserved_until.is.null,reserved_until.lt." + nowIso() + ")" + (await require("./_race").on() ? "&or=(paying_order.is.null,paying_until.lt." + nowIso() + ")" : "");
module.exports = async (req, res) => {
  try {
    // 5-dic flow A automation worker (tools/custodio_luma.py on the server; only with SIDES_LUMA_AUTOMATION=1, OFF today).
    // Same shared secret as the inbound webhook. GET ?custody_tasks=1 -> open tasks (+ the private claim link of claim tasks)
    // POST ?custody_task=working|done|fail {id, error?}
    if (A.q(req, "custody_tasks") || A.q(req, "custody_task")) {
      const K = require("./_custody"), F = require("./_flows"), ok = K.authorized(req);
      if (ok === null || !F.automation("luma")) return send(res, 404, { ok: false, error: "not_found" });
      await A.guard(req, "custody_worker", 120, 60);
      if (!ok) return send(res, 401, { ok: false, error: "unauthorized" });
      if (req.method === "GET") {
        const ts = (await A.sb("custody_tasks?status=in.(pending,working)&platform=eq.luma&select=" + F.TCOLS + "&order=id.asc&limit=20")) || [];
        for (const t of ts) { const l = await K.custodyRow(t.listing_id).catch(() => null); if (t.action === "claim") t.claim_link = await K.claimLink(l).catch(() => null); else t.platform_ref = (l && l.custody_check && l.custody_check.platform_ref) || null;
          t.luma_evt = l ? await listingLumaEvt(l) : null; } // 5-dic: the worker checks the ticket is THIS event's in Dentro's account
        return send(res, 200, { ok: true, tasks: ts.filter(t => t.action !== "claim" || t.claim_link).filter(t => t.action === "claim" || t.to_email) });
      }
      const b = A.body(req), tid = Number(b.id), act = A.q(req, "custody_task");
      if (!(tid > 0)) return send(res, 400, { ok: false, error: "bad_id" });
      if (act === "working") { const r = await A.sb("custody_tasks?id=eq." + tid + "&status=eq.pending&select=id", { method: "PATCH", body: { status: "working", updated_at: nowIso() }, headers: { prefer: "return=representation" } }); return send(res, r && r.length ? 200 : 409, { ok: !!(r && r.length) }); }
      if (act === "done") {
        // 5-dic LUMA CLAIM GATE: a claim is only done when the worker SAW the ticket in Dentro's Luma account for this event
        // (b.verified + b.evt from the logged-in public JSON, tools/custodio_luma.py). Otherwise it goes to Admin > Transfers.
        if (F.claimGate()) {
          const cur = ((await A.sb("custody_tasks?id=eq." + tid + "&select=" + F.TCOLS)) || [])[0];
          if (cur && cur.action === "claim") {
            const l0 = await K.custodyRow(cur.listing_id), want = l0 ? await listingLumaEvt(l0) : null;
            const why = b.verified !== true ? "claim_not_verified" : !want ? "listing_without_luma_event" : String(b.evt || "") !== want ? "claim_wrong_event" : null;
            if (why) { const ft = await F.failTask(tid, "worker", why); return send(res, 409, { ok: false, error: why, task: ft }); }
          }
        }
        const t = await F.completeTask(tid, "worker");
        // after a claim the worker reports where the ticket lives in Dentro's account (event page), needed to send it on later
        if (t && t.action === "claim" && /^https:\/\/(luma\.com|lu\.ma)\/[A-Za-z0-9_\/?=&.-]{1,180}$/.test(String(b.ref || ""))) {
          const l = await K.custodyRow(t.listing_id); if (l) await A.sb("listings?id=eq." + l.id, { method: "PATCH", body: { custody_check: Object.assign({}, l.custody_check || {}, { platform_ref: String(b.ref) }) } }).catch(() => null);
        }
        return send(res, t ? 200 : 409, { ok: !!t, task: t });
      }
      if (act === "fail") { const t = await F.failTask(tid, "worker", A.text(b.error, 0, 300) || "failed"); return send(res, t ? 200 : 409, { ok: !!t, task: t }); }
      return send(res, 400, { ok: false, error: "bad_action" });
    }
    if (req.method === "POST" && A.q(req, "offer")) { // 6-dic: offers between users (api/_inbox.js, test app: SIDES_INBOX=1)
      await A.guard(req, "offers", 120, 3600);
      const { profile } = await A.requireUser(req);
      const b = A.body(req), I = require("./_inbox");
      if (A.q(req, "offer") === "decide") return send(res, 200, Object.assign({ ok: true }, await I.decide(profile, b.offer_id, b.accept === true)));
      if (A.q(req, "offer") === "withdraw") return send(res, 200, Object.assign({ ok: true }, await I.withdraw(profile, b.offer_id)));
      return send(res, 201, Object.assign({ ok: true }, await I.makeOffer(profile, b.id, b.amount, b.ticket_email)));
    }
    if (req.method === "POST" && A.q(req, "collateral")) { // 5-dic (Redox) optional seller collateral (api/_collateral.js)
      const Co = require("./_collateral");
      if (!Co.enabled()) return send(res, 404, { ok: false, error: "not_found" });
      await A.guard(req, "listings_collateral", 60, 60);
      const { profile } = await A.requireUser(req);
      await A.limit("u:" + profile.id + ":collateral", 40, 3600);
      const b = A.body(req), id = String(b.id || ""), act = A.q(req, "collateral");
      if (!A.UUID.test(id)) return send(res, 400, { ok: false, error: "bad_id" });
      try {
        if (act === "prepare") return send(res, 200, Object.assign({ ok: true }, await Co.prepare(profile, id, b.amount)));
        if (act === "submit") return send(res, 200, Object.assign({ ok: true }, await Co.submit(profile, id, b.tx)));
        if (act === "withdraw") return send(res, 200, Object.assign({ ok: true }, await Co.withdrawMine(profile, id)));
      } catch (e) { if (e.extra) return send(res, e.code || 400, Object.assign({ ok: false, error: e.message }, e.extra)); throw e; }
      return send(res, 400, { ok: false, error: "bad_action" });
    }
    if (req.method === "GET" && A.q(req, "luma_info")) { // 5-dic: Sell form · is this event on Luma, and which flow (public)
      await A.guard(req, "luma_info", 120, 60);
      if (!require("./_net").net().lumaOnly) return send(res, 200, { ok: true, luma_only: false });
      const eid = String(A.q(req, "event") || ""), kind = A.q(req, "kind") === "qr" ? "qr" : "transfer", sid = String(A.q(req, "side") || "");
      if (!C.ev(eid) || (kind === "qr" && !C.hasSide(eid, sid))) return send(res, 400, { ok: false, error: "bad_event" });
      const pl = await lumaPlan({}, eid, kind, sid);
      return send(res, 200, pl.ok ? { ok: true, luma_only: true, luma: pl.luma, flow: pl.flow, profile: pl.profile || null } : Object.assign({ luma_only: true }, pl.body));
    }
    if (req.method === "GET" && A.q(req, "ticket_profiles")) { // 5-dic: every event's ticket profile (public data; My tickets / Sell texts)
      await A.guard(req, "ticket_profiles", 120, 60);
      return send(res, 200, { ok: true, checked: require("./_profiles").DATA.checked, profiles: require("./_profiles").all() });
    }
    if (req.method === "GET" && A.q(req, "activity")) { // 9-dic (feedback 7c814ae0) public Activity tab: sales, accepted offers, new listings
      await A.guard(req, "activity", 120, 60);
      const evq = A.q(req, "event");
      if (evq && !C.ev(evq)) return send(res, 400, { ok: false, error: "bad_event" });
      return send(res, 200, { ok: true, activity: await activity(evq) }, "public, s-maxage=15, stale-while-revalidate=60");
    }
    if (req.method === "GET") {
      if (A.q(req, "mine")) {
        await A.guard(req);
        const { profile } = await A.requireUser(req, { allowBlocked: true });
        const q = "listings?seller_id=eq." + profile.id + "&status=neq.removed&order=created_at.desc&limit=200&select=" + COLS + ((await hasDraft()) ? ",draft" : "") + ",payout_wallet,qr_path";
        // custody_reason/custody_at come with schema_v16; a database without it (main app before migrating) still answers
        // 5-dic: + custody_flow/custody_platform/return_email (schema_v17); older databases still answer
        const CC = require("./_collateral").enabled() ? ",collateral_usdc,collateral" : ""; // 5-dic collateral (schema_v19)
        let rows = await A.sb(q + ",custody_reason,custody_at,custody_check,custody_flow,custody_platform,return_email,qr_luma_evt" + LUMA_COLS + CC).catch(e => { if (e.message === "db_error" && CC) return A.sb(q + ",custody_reason,custody_at,custody_check,custody_flow,custody_platform,return_email,qr_luma_evt" + LUMA_COLS); throw e; }).catch(e => { if (e.message === "db_error") return A.sb(q + ",custody_reason,custody_at,custody_check,custody_flow,custody_platform,return_email"); throw e; }).catch(e => { if (e.message === "db_error") return A.sb(q + ",custody_reason,custody_at,custody_check"); throw e; }).catch(e => { if (e.message === "db_error") return A.sb(q); throw e; });
        const N = require("./_net").net(), K = require("./_custody");
        // 4-dic (Redox): a listing cancelled while Dentro held the ticket stays in the seller's list as "Returned to you"
        const bq = "listings?seller_id=eq." + profile.id + "&status=eq.removed&kind=eq.transfer&custody_check->out->>to=eq.seller&order=updated_at.desc&limit=50&select=" + COLS + ",payout_wallet,qr_path,custody_reason,custody_at,custody_check";
        const back = await A.sb(bq + ",custody_flow,custody_platform,return_email").catch(() => A.sb(bq)).catch(() => []);
        rows = (rows || []).concat(back || []);
        // safety net: a refunded order's ticket must be back with the seller (the sweep and Admin already do it)
        const withBuyer = rows.filter(r => r.kind === "transfer" && r.status === "sold" && r.custody_check && r.custody_check.out && r.custody_check.out.to === "buyer");
        if (withBuyer.length) {
          const ref = (await A.sb("orders?listing_id=in.(" + withBuyer.map(r => r.id).join(",") + ")&state=eq.refunded&select=id,listing_id").catch(() => [])) || [];
          for (const x of ref) { const out = await K.returnToSeller(x.listing_id, "refunded", x.id).catch(() => null); const r = withBuyer.find(y => y.id === x.listing_id); if (out && r) r.custody_check = Object.assign({}, r.custody_check, { out }); }
        }
        const tk = A.q(req, "ticket"); // seller downloads a ticket that came back: ?mine=1&ticket=<listing>&file=<i>
        if (tk) {
          const r = rows.find(x => x.id === tk), out = r && r.custody_check && r.custody_check.out;
          const f = out && out.to === "seller" ? await K.ticketFile(r, A.q(req, "file") || "0") : null;
          if (!f) return send(res, 404, { ok: false, error: "not_found" });
          return K.sendFile(res, f);
        }
        for (let r of rows) {
          if (CC && r.collateral) { // 5-dic: finish a collateral that was confirming / pulled out outside Dentro (chain = truth)
            const Co = require("./_collateral");
            if (["signing", "confirming", "returning"].includes(r.collateral.state)) { const x = await Co.reconcile({ id: r.id, status: r.status, collateral: r.collateral, collateral_usdc: r.collateral_usdc }).catch(() => null); if (x) { r.collateral = x.collateral; r.collateral_usdc = x.collateral_usdc; } }
            r.collateral = Co.sellerView(r.collateral, r.collateral_usdc); delete r.collateral_usdc;
          } else if (CC) delete r.collateral_usdc;
          r.has_qr = !!r.qr_path; delete r.qr_path;
          if (N.lumaOnly) r.luma = lumaView(r); delete r.luma_evt; delete r.luma_name; delete r.luma_url; delete r.luma_transfer;
          if (r.kind === "transfer") {
            r.custody_email = r.custody_flow === "upload" ? null : require("./_net").custodyEmail(r.id, N); // flow B: nothing to send
            const out = r.custody_check && r.custody_check.out;
            r.custody_out = out ? { to: out.to, why: out.why, at: out.at, deleted: !!out.deleted } : null;
            if (out && out.to === "seller") r.ticket = await K.ticketView(r, { role: "seller" }).catch(() => null);
          }
          delete r.custody_check; // private: file paths, sender, DKIM detail
          r.custody_state = custodyState(r);
        }
        return send(res, 200, { ok: true, listings: rows });
      }
      await A.guard(req, "listings_get", 300, 60);
      const evq = A.q(req, "event");
      if (evq && !C.ev(evq)) return send(res, 400, { ok: false, error: "bad_event" });
      return send(res, 200, { ok: true, listings: await publicList(evq) }, "public, s-maxage=5, stale-while-revalidate=20");
    }
    if (req.method === "POST" && A.q(req, "custody_inbound")) { // inbound email webhook (no user: shared secret)
      const K = require("./_custody"), ok = K.authorized(req);
      if (ok === null || !require("./_net").net().custodyDomain) return send(res, 404, { ok: false, error: "not_found" });
      await A.guard(req, "custody_inbound", 600, 60);
      if (!ok) return send(res, 401, { ok: false, error: "unauthorized" });
      let m; try { m = await require("./_mail").adapt(A.q(req, "custody_inbound"), req); } catch (e) { return send(res, e.code === 413 ? 413 : 400, { ok: false, error: e.message || "bad_message" }); }
      const out = await K.processInbound(m);
      return send(res, 200, Object.assign({ ok: true }, out)); // 200 even for review/unmatched: the provider must not retry
    }
    if (req.method === "POST" && A.q(req, "custody_sim")) { // test app only: sample transfer email through the real pipeline
      if (!require("./_net").net().custodySim) return send(res, 404, { ok: false, error: "not_found" });
      await A.guard(req, "custody_sim", 60, 3600);
      const { profile } = await A.requireUser(req);
      const b = A.body(req), id = String(b.id || "");
      if (!A.UUID.test(id)) return send(res, 400, { ok: false, error: "bad_id" });
      await A.limit("u:" + profile.id + ":custodysim", 40, 3600);
      return send(res, 200, Object.assign({ ok: true }, await require("./_custody").simulate(profile, id, String(b.scenario || "valid"))));
    }
    if (req.method === "POST" && A.q(req, "sample_qr")) { // test app only: sample QR so the whole side-event flow can be tried
      if (!require("./_net").net().sampleQr) return send(res, 404, { ok: false, error: "not_found" });
      await A.guard(req, "listings_sample", 60, 3600);
      await A.requireUser(req);
      const b = A.body(req), eid = String(b.event_id || ""), sid = String(b.side_id || "");
      if (!C.hasSide(eid, sid)) return send(res, 400, { ok: false, error: "bad_side" });
      // 5-dic: a side event linked by its pasted Luma link (no catalogue id) -> the sample QR is for that evt (test app only)
      const evt = C.sideLuma(eid, sid) || (require("./_luma").EVT.test(String(b.evt || "")) ? String(b.evt) : null);
      if (!evt) return send(res, 409, { ok: false, error: "no_sample_for_side", sides: Object.keys((C.LUMA || {})[eid] || {}) });
      const text = "https://luma.com/check-in/" + evt + "?pk=dentro-sample-" + require("crypto").randomBytes(9).toString("base64url");
      return send(res, 200, { ok: true, text, qr: "data:image/png;base64," + Q.regenPng(text, 8).toString("base64"), sample: true });
    }
    if (req.method === "POST" && A.q(req, "luma_link")) { // 5-dic: the seller pasted the event's Luma link -> read its public page
      await A.guard(req, "luma_link", 60, 60);
      const { profile } = await A.requireUser(req);
      await A.limit("u:" + profile.id + ":lumalink", 60, 3600);
      const b = A.body(req), eid = String(b.event_id || ""), kind = b.kind === "qr" ? "qr" : "transfer", sid = String(b.side_id || "");
      if (!C.ev(eid) || (kind === "qr" && !C.hasSide(eid, sid))) return send(res, 400, { ok: false, error: "bad_event" });
      const pl = await lumaPlan({ luma_url: b.url }, eid, kind, sid);
      return send(res, pl.ok ? 200 : pl.status, pl.ok ? { ok: true, luma: pl.luma, flow: pl.flow, profile: pl.profile || null } : pl.body);
    }
    if (req.method === "POST" && A.q(req, "check")) { // dry run: instant feedback in the Sell form
      await A.guard(req, "listings_check", 120, 3600);
      const { profile } = await A.requireUser(req);
      const b = A.body(req);
      if (!C.hasSide(String(b.event_id || ""), String(b.side_id || ""))) return send(res, 400, { ok: false, error: "bad_side" });
      await A.limit("u:" + profile.id + ":qrcheck", 60, 3600);
      let wantEvt; if (require("./_net").net().lumaOnly) { const pl = await lumaPlan(b, String(b.event_id), "qr", String(b.side_id), { optional: true }); if (!pl.ok) return send(res, pl.status, pl.body); wantEvt = pl.luma ? pl.luma.evt : FROM_QR; }
      const r = await reviewQr(b, String(b.event_id), String(b.side_id), profile.id, wantEvt);
      if (!r.ok) return send(res, r.status, r.body);
      return send(res, 200, { ok: true, verdict: r.verdict, reason: r.reason, evt: r.p.evt });
    }
    if (req.method === "POST") {
      await A.guard(req, "listings_post", 200, 3600);
      const { profile } = await A.requireUser(req);
      const b = A.body(req);
      const kind = b.kind === "transfer" ? "transfer" : b.kind === "qr" ? "qr" : null;
      // 10-dic ticket first: a draft has no price yet (placeholder 1, never shown); it must be a Luma/platform transfer (below)
      const DRAFT = b.draft === true && kind === "transfer" && await hasDraft();
      if (b.draft === true && !DRAFT) return send(res, 400, { ok: false, error: "draft_unavailable" });
      if (DRAFT) { b.price = 1; b.currency = null; b.note = ""; }
      const pr = Number(b.price), cur = b.currency === undefined || b.currency === null || b.currency === "" ? null : String(b.currency).toUpperCase();
      if (cur !== null && !CURS.includes(cur)) return send(res, 400, { ok: false, error: "bad_currency" });
      const fiat = Math.round(pr * 100) / 100;
      let price = fiat;
      if (cur && Number.isFinite(pr) && fiat >= 1 && fiat <= 40000) price = Math.round(fiat / (await G.usdcRates())[cur.toLowerCase()] * 100) / 100;
      const e = C.ev(String(b.event_id || ""));
      if (!kind || !e || !Number.isFinite(pr) || !(fiat >= 1) || !(price >= 1 && price <= 10000) || (b.client_id !== undefined && b.client_id !== null && !A.ID.test(String(b.client_id))))
        return send(res, 400, { ok: false, error: "bad_listing" });
      const maxOrder = require("./_net").net().maxOrder; // same cap as api/orders.js (audit 2026-12-03; per network since 3-dic)
      if (maxOrder > 0 && price > maxOrder) return send(res, 409, { ok: false, error: "over_order_limit", max: maxOrder });
      const note = A.text(b.note, 0, 280); if (note === null) return send(res, 400, { ok: false, error: "bad_note" });
      if (!profile.solana_address) return send(res, 409, { ok: false, error: "no_wallet" });
      const row = { seller_id: profile.id, client_id: b.client_id ? String(b.client_id) : null, event_id: String(b.event_id), kind, price_usdc: price, currency: cur, price_fiat: cur ? fiat : null, payout_wallet: profile.solana_address, note: note || null, updated_at: nowIso() };
      let img = null, rq = null, up = null, plan = null;
      const LO = require("./_net").net().lumaOnly;
      if (kind === "qr") {
        if (!C.hasSide(row.event_id, String(b.side_id || ""))) return send(res, 400, { ok: false, error: "bad_side" });
        row.side_id = String(b.side_id);
        if (row.client_id) { const ex = await A.sb("listings?seller_id=eq." + profile.id + "&client_id=eq." + row.client_id + "&select=" + COLS); if (ex && ex[0]) return send(res, 200, { ok: true, listing: ex[0], existing: true }); }
        let wantEvt;
        if (LO) { plan = await lumaPlan(b, row.event_id, "qr", row.side_id, { optional: true }); if (!plan.ok) return send(res, plan.status, plan.body); wantEvt = plan.luma ? plan.luma.evt : FROM_QR; }
        rq = await reviewQr(b, row.event_id, row.side_id, profile.id, wantEvt);
        if (!rq.ok) return send(res, rq.status, rq.body);
        img = rq.img; if (plan && !plan.luma && rq.luma) plan.luma = rq.luma;
        row.qr_hash = rq.p.hash; row.qr_luma_evt = rq.p.evt; row.qr_verdict = rq.verdict;
        row.qr_check = { v: 1, reason: rq.reason, qr_px: rq.d.px, at: nowIso(), key_type: rq.p.key_type || null };
        if (plan && plan.luma && plan.luma.transfer) row.qr_check.luma_transfer_on = true; // side event with Luma transfer on: still a QR (pending decision)
        if (rq.verdict === "review") { row.status = "review"; const le = await Q.lumaEvent(rq.p.evt); if (le) row.qr_check.luma = le; }
      } else {
        if (e.sideOnly) return send(res, 400, { ok: false, error: "tickets_not_sold_for_this_event" });
        const t = String(b.tier || ""); if (!e.tiers.includes(t)) return send(res, 400, { ok: false, error: "bad_tier" });
        row.tier = t; row.custody = "send";
        // 5-dic (Redox) two custody flows (api/_flows.js). A "platform": the ticket is tied to an email account (Luma, the event's
        // site): the seller transfers it there to the listing's Dentro address and tells us their own email for a return.
        // B "upload": a loose QR / PDF / Wallet pass uploaded now; it goes live at once. No flow = legacy email custody.
        const F = require("./_flows");
        if (LO) { // 5-dic: the flow is not the seller's choice any more: Luma's own setting decides it
          plan = await lumaPlan(b, row.event_id, "transfer", null, { optional: true }); if (!plan.ok) return send(res, plan.status, plan.body);
          if (plan.flow === "platform") { b.flow = "platform"; b.platform = "luma"; }
          else if (b.flow !== "upload") return send(res, 409, plan.luma ? { ok: false, error: "luma_needs_qr", luma: plan.luma } : { ok: false, error: "ticket_upload_needed", profile: plan.profile });
        }
        if (b.flow === "platform") {
          const P = String(b.platform || "luma"); if (!Object.prototype.hasOwnProperty.call(F.PLATFORMS, P)) return send(res, 400, { ok: false, error: "bad_platform" });
          const re = F.normEmail(b.return_email); if (!re) return send(res, 400, { ok: false, error: "bad_return_email" });
          row.custody_flow = "platform"; row.custody_platform = P; row.return_email = re;
        } else if (b.flow === "upload") {
          const tf = F.parseTicketFile(b.ticket_file, b.ticket_name);
          if (tf.error) return send(res, tf.error === "ticket_file_too_big" ? 413 : 400, { ok: false, error: tf.error, max: F.MAX_UPLOAD });
          const pf = F.proofOfUpload(tf, plan ? { luma: plan.luma, profile: plan.luma ? null : plan.profile && require("./_profiles").get(row.event_id) } : null);
          if (pf.error) return send(res, 422, { ok: false, error: pf.error, evt: pf.evt || undefined, platform: pf.platform || undefined });
          if (await F.duplicateOf(pf.fp, null, pf.alt)) return send(res, 409, { ok: false, error: "ticket_duplicate" });
          row.custody_flow = "upload"; up = { tf, pf };
        } else if (b.flow !== undefined && b.flow !== null && b.flow !== "") return send(res, 400, { ok: false, error: "bad_flow" });
        if (DRAFT) { if (row.custody_flow !== "platform") return send(res, 409, { ok: false, error: "draft_only_transfer" }); row.draft = true; }
      }
      await A.limit("u:" + profile.id + ":listings", 15, 3600); // counted only for valid requests
      // live listings cap per user (anti-spam)
      const live = await A.sb("listings?seller_id=eq." + profile.id + "&status=in.(active,reserved,review)&select=id&limit=51");
      if ((live || []).length >= 50) return send(res, 429, { ok: false, error: "too_many_listings" });
      // 4-dic (Redox, "mercado libre"): no new-seller price/listing cap any more. Only the per-network order caps of api/_net.js apply.
      if (row.client_id) { const ex = await A.sb("listings?seller_id=eq." + profile.id + "&client_id=eq." + row.client_id + "&select=" + COLS); if (ex && ex[0]) return send(res, 200, { ok: true, listing: ex[0], existing: true }); }
      let out;
      if (plan && plan.luma) Object.assign(row, { luma_evt: plan.luma.evt, luma_name: plan.luma.name || null, luma_url: plan.luma.url || null, luma_transfer: !!plan.luma.transfer });
      const ins = body => A.sb("listings?select=" + COLS, { method: "POST", body, headers: { prefer: "return=representation" } });
      try { out = await ins(row).catch(e => { if (e.message === "db_error" && plan) { const r2 = Object.assign({}, row); delete r2.luma_evt; delete r2.luma_name; delete r2.luma_url; delete r2.luma_transfer; return ins(r2); } throw e; }); } // schema_v18 or not
      catch (e) { if (e.message === "conflict" && row.qr_hash) return send(res, 409, { ok: false, error: "qr_duplicate" }); throw e; } // unique index on live qr_hash (race)
      const l = out && out[0];
      if (img) {
        // the buyer only ever gets the clean regenerated QR; the screenshot stays private as evidence for Sides
        const orig = l.id + "-orig" + (img.mime === "image/png" ? ".png" : ".jpg");
        await storagePut(orig, img);
        // 3-dic: the clean QR carries exactly the decoded bytes of the original (no normalisation), and the crop of the original
        // QR (only the QR, so the buyer never sees the seller's name/email on the screenshot) is kept for "Show original QR".
        await storagePut(l.id + ".png", { mime: "image/png", buf: Q.regenPng(rq.d.bytes && rq.d.bytes.length ? rq.d.bytes : rq.d.text) });
        const crop = Q.cropPng(rq.d);
        if (crop) await storagePut(l.id + "-crop.png", { mime: "image/png", buf: crop });
        await A.sb("listings?id=eq." + l.id, { method: "PATCH", body: { qr_path: l.id + ".png", qr_orig_path: orig, qr_check: Object.assign({}, row.qr_check, { crop: !!crop }) } });
      }
      if (l && up) { // flow B: keep the file private and go live (a race on the same ticket -> 409 and the listing is withdrawn)
        try { const st = await require("./_flows").storeUpload(l.id, up.tf, up.pf); l.custody = st.custody || "held"; if (st.reason) l.custody_reason = st.reason; }
        catch (e) { await A.sb("listings?id=eq." + l.id, { method: "PATCH", body: { status: "removed", removed_reason: "duplicate", updated_at: nowIso() } }).catch(() => null); if (e.code === 409 || e.message === "ticket_duplicate") return send(res, 409, { ok: false, error: "ticket_duplicate" }); throw e; }
      }
      if (l && l.kind === "transfer") l.custody_email = up ? null : require("./_net").custodyEmail(l.id);
      if (l && plan && !plan.luma && plan.profile) l.luma = { evt: null, platform: plan.profile.platform_name, receive: plan.profile.receive, flow: plan.flow };
      if (l && plan && plan.luma) l.luma = { evt: plan.luma.evt, name: plan.luma.name || null, url: plan.luma.url || null, transfer: !!plan.luma.transfer, flow: plan.flow, source: plan.luma.source };
      return send(res, 201, { ok: true, listing: l, review: !!(rq && rq.verdict === "review") || !!(l && l.custody === "review") });
    }
    if (req.method === "PATCH") {
      await A.guard(req, "listings_patch", 30, 60);
      const { profile } = await A.requireUser(req);
      const id = A.q(req, "id"); if (!A.UUID.test(id)) return send(res, 400, { ok: false, error: "bad_id" });
      const b = A.body(req);
      // 9-dic (QA M15): the seller changes the price of an active listing without removing it and uploading the QR again.
      // Same limits as when publishing (1..10,000 USDC, per-order cap, same currency as the listing). Refused while
      // someone is paying (reservation), and when a pending offer is already at or above the new price (accept it instead).
      // 10-dic ticket first, step 3: publish a draft once Dentro holds the ticket (same price rules as publishing)
      if (b.publish === true) {
        if (!(await hasDraft())) return send(res, 400, { ok: false, error: "bad_update" });
        const own = (await A.sb("listings?id=eq." + id + "&seller_id=eq." + profile.id + "&status=eq.active&draft=is.true&select=id,custody,kind")) || [];
        const l0 = own[0]; if (!l0) return send(res, 404, { ok: false, error: "not_found" });
        if (l0.custody !== "held") return send(res, 409, { ok: false, error: "ticket_not_in_custody" });
        const pr = Number(b.price), cur = b.currency === undefined || b.currency === null || b.currency === "" ? null : String(b.currency).toUpperCase();
        if (cur !== null && !CURS.includes(cur)) return send(res, 400, { ok: false, error: "bad_currency" });
        const fiat = Math.round(pr * 100) / 100; let price = fiat;
        if (cur && Number.isFinite(pr) && fiat >= 1 && fiat <= 40000) price = Math.round(fiat / (await G.usdcRates())[cur.toLowerCase()] * 100) / 100;
        if (!Number.isFinite(pr) || !(fiat >= 1) || !(price >= 1 && price <= 10000)) return send(res, 400, { ok: false, error: "bad_price" });
        const maxOrder = require("./_net").net().maxOrder;
        if (maxOrder > 0 && price > maxOrder) return send(res, 409, { ok: false, error: "over_order_limit", max: maxOrder });
        const note = A.text(b.note, 0, 280); if (note === null) return send(res, 400, { ok: false, error: "bad_note" });
        const out = await A.sb("listings?id=eq." + id + "&seller_id=eq." + profile.id + "&status=eq.active&draft=is.true&custody=eq.held&select=" + COLS,
          { method: "PATCH", body: { price_usdc: price, currency: cur, price_fiat: cur ? fiat : null, note: note || null, draft: false, created_at: nowIso(), updated_at: nowIso() }, headers: { prefer: "return=representation" } });
        if (!out || !out.length) return send(res, 409, { ok: false, error: "ticket_not_in_custody" });
        return send(res, 200, { ok: true, listing: out[0], published: true });
      }
      if (b.price !== undefined && b.custody === undefined) {
        const own = (await A.sb("listings?id=eq." + id + "&seller_id=eq." + profile.id + "&status=in.(active,reserved)&select=id,status,currency,price_usdc,price_fiat,reserved_until")) || [];
        const l0 = own[0]; if (!l0) return send(res, 404, { ok: false, error: "not_found" });
        if ((l0.reserved_until && Date.parse(l0.reserved_until) > Date.now()) || await paying(id)) return send(res, 409, { ok: false, error: "reserved" });
        if (l0.status === "reserved" && await require("./orders").freeStale(id)) return send(res, 409, { ok: false, error: "reserved" }); // that checkout did pay
        const pr = Number(b.price), fiat = Math.round(pr * 100) / 100, cur = l0.currency && +l0.price_fiat > 0 ? l0.currency : null;
        let price = fiat;
        if (cur && Number.isFinite(pr) && fiat >= 1 && fiat <= 40000) price = Math.round(fiat / (await G.usdcRates())[cur.toLowerCase()] * 100) / 100;
        if (!Number.isFinite(pr) || !(fiat >= 1) || !(price >= 1 && price <= 10000)) return send(res, 400, { ok: false, error: "bad_price" });
        const maxOrder = require("./_net").net().maxOrder;
        if (maxOrder > 0 && price > maxOrder) return send(res, 409, { ok: false, error: "over_order_limit", max: maxOrder });
        const Co = require("./_collateral"), col = Co.enabled() ? +(((await A.sb("listings?id=eq." + id + "&select=collateral_usdc")) || [])[0] || {}).collateral_usdc || 0 : 0; // 22-dic: the contract doesn't lock a collateral above the price
        if (col > 0 && price < col) return send(res, 409, { ok: false, error: "price_under_collateral", collateral: col });
        const offs = (await A.sb("offers?listing_id=eq." + id + "&status=eq.pending&select=amount_usdc").catch(() => [])) || [];
        const best = offs.reduce((m, o) => Math.max(m, +o.amount_usdc || 0), 0);
        if (best > 0 && best >= price) return send(res, 409, { ok: false, error: "offer_at_or_above", offer: best });
        const out = await A.sb("listings?id=eq." + id + "&seller_id=eq." + profile.id + await freeNow() + "&select=" + COLS,
          { method: "PATCH", body: { status: "active", reserved_until: null, price_usdc: price, price_fiat: cur ? fiat : null, updated_at: nowIso() }, headers: { prefer: "return=representation" } });
        if (!out || !out.length) return send(res, 409, { ok: false, error: "reserved" });
        return send(res, 200, { ok: true, listing: out[0], was: +l0.price_usdc });
      }
      if (b.custody !== "check") return send(res, 400, { ok: false, error: "bad_update" }); // "held" only comes from the custody pipeline
      const N = require("./_net").net(), sel = "listings?id=eq." + id + "&seller_id=eq." + profile.id + "&kind=eq.transfer&status=eq.active";
      let out;
      if (N.custodyAuto) out = await A.sb(sel + "&select=" + COLS + ",custody_reason,custody_at"); // automatic: "I've sent it" only re-checks
      else out = await A.sb(sel + "&custody=eq.send&select=" + COLS, { method: "PATCH", body: { custody: "check", updated_at: nowIso() }, headers: { prefer: "return=representation" } });
      if (!out || !out.length) return send(res, 404, { ok: false, error: "not_found" });
      out[0].custody_email = require("./_net").custodyEmail(out[0].id, N);
      return send(res, 200, { ok: true, listing: out[0], auto: !!N.custodyAuto });
    }
    if (req.method === "DELETE") {
      await A.guard(req, "listings_del", 30, 60);
      const { profile } = await A.requireUser(req);
      const id = A.q(req, "id");
      if (!A.UUID.test(id)) return send(res, 400, { ok: false, error: "bad_id" });
      const cur = ((await A.sb("listings?id=eq." + id + "&seller_id=eq." + profile.id + "&select=status,reserved_until")) || [])[0];
      if (cur && ["active", "reserved"].includes(cur.status)) {
        // somebody is paying for it: taking the ticket away now would leave them paid and without it
        if (await paying(id) || (cur.status === "reserved" && cur.reserved_until && Date.parse(cur.reserved_until) > Date.now())) return send(res, 409, { ok: false, error: "reserved" });
        if (cur.status === "reserved" && await require("./orders").freeStale(id)) return send(res, 409, { ok: false, error: "not_found_or_sold" });
      }
      const out = await A.sb("listings?id=eq." + id + "&seller_id=eq." + profile.id + await freeNow() + "&select=id,status,kind,qr_path,qr_orig_path", { method: "PATCH", body: { status: "removed", removed_reason: "seller", updated_at: nowIso() }, headers: { prefer: "return=representation" } });
      if (!out || !out.length) return send(res, 404, { ok: false, error: "not_found_or_sold" });
      const x = out[0], td = await takeDown(x, "seller");
      if (x.kind === "qr") return send(res, 200, { ok: true, listing: { id: x.id, status: x.status }, returned: false, deleted: td.deleted, collateral: td.collateral });
      return send(res, 200, { ok: true, listing: { id: x.id, status: x.status, kind: x.kind }, returned: td.returned, collateral: td.collateral });
    }
    send(res, 405, { ok: false, error: "method_not_allowed" });
  } catch (e) { A.fail(res, e); }
};
module.exports.takeDown = takeDown;
module.exports.custodyState = custodyState;
module.exports.parseImage = parseImage;
module.exports.reviewQr = reviewQr;
