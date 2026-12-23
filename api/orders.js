// /api/orders · purchases with the Sides escrow on Solana (network of this deployment: api/_net.js; test app = devnet).
// GET                          -> your orders (as buyer and seller)
// GET ?stats=1                 -> public marketplace totals (also /api/stats). Paid and released orders only.
// GET ?id=<uuid>               -> one order (+ the QR image for the buyer once paid; finishes confirmations in flight)
// POST {listing_id}            -> reserve the listing, create the order, return a tx for the buyer to sign
// POST ?action=submit {id,tx}  -> send the transaction the user signed (must be exactly the one we built)
// POST ?action=prepare {id,op:"confirm"|"dispute",reason?,detail?} -> tx for "it works now" (buyer withdraws a complaint) / "ask Sides to step in"
// POST ?action=issue {id}      -> buyer: "the QR didn't work" -> tx (open_dispute) that freezes the escrow on-chain,
//                                 then the order chat opens (sign it and send it with ?action=submit, like the payment)
// POST ?action=report {id,reason,detail?,photo?} -> buyer: "Report a problem" (until 24 h after the event): tx (open_dispute)
//                                 that freezes the escrow on-chain; Sides reviews within 7 days, the seller can answer with evidence for 72 h
// POST ?action=evidence {id,body,photo?} -> seller (or buyer) adds evidence to an open dispute (seller: within 72 h of the report)
// POST ?action=qr_open {opens:[{id,source,client_at?}]} -> buyer: log that the QR was shown (proof for disputes; offline opens sent later)
// POST ?action=cancel {id}     -> buyer abandons an unpaid order (listing goes back on sale)
// POST ?action=prepare {id,op:"refund"} -> 15-dic: the buyer paid AFTER someone else (state refund_due): tx (open_dispute) that
//                                 lets the arbiter give 100 % back; Dentro signs that refund at once (api/_race.js, issue #665)
// 15-dic "the first who pays takes it" (api/_race.js, schema_v30): several buyers may open the payment of one listing; submit
//   takes a lock on the listing; the second gets 409 someone_paying (retry) or listing_sold (nothing was charged).
// GET  ?action=sweep[&dry=1]   -> escrow executor (Vercel Cron, Authorization: Bearer CRON_SECRET): runs the on-chain exits
//                                 whose deadline passed (auto release / refunds) and syncs Supabase. See api/_escrow_sweep.js
const { send } = require("./_helius");
const A = require("./_auth");
const C = require("./_catalog");
const X = require("./_chain");
const COLL = () => require("./_collateral"); // 5-dic optional seller collateral
const OCOLS = "id,order_seq,listing_id,buyer_id,seller_id,price_usdc,currency,price_fiat,fee_buyer_usdc,fee_seller_usdc,fee_network_usdc,state,tx_sig,created_at,updated_at,event_id,network,buyer_wallet,seller_wallet,escrow_order,pending_kind,pending_msg_hash,pending_until,paid_at,issue_at,dispute_at,dispute_reason,dispute_detail,resolution,closed_at,sigs,release_at,review_due,evidence_due,claim_flag" + (require("./_net").net().collateral ? ",collateral" : "");
const LCOLS = "id,event_id,kind,side_id,tier,price_usdc,currency,price_fiat,custody,note,qr_path,status";
const G = require("./_coingecko");
const QR_FAILED = "QR didn't work";
const REASONS = ["QR rejected at the door", "Seller isn't answering", "Ticket was already used", "Wrong event or ticket type", "Other"];
// v13 "Report a problem" (My tickets). Old reasons stay valid for clients that still use ?action=prepare op=dispute.
const REPORT_REASONS = ["QR rejected at the door", "Ticket was already used", "QR is unreadable or looks fake", "Wrong event or ticket type", "Event cancelled or moved", "Seller isn't answering", "Other"];
const H = 36e5, REVIEW_MS = 7 * 24 * H, EVIDENCE_MS = 72 * H, LOST_LIMIT = 2;
const OPEN_SOURCES = ["view", "full", "offline"];
const PAIDST = ["paid", "issue", "dispute", "released"]; // the buyer holds the ticket in these states
const nowIso = () => new Date().toISOString();
const r2 = n => Math.floor(n * 100 + 1e-9) / 100;
// Audit 2026-12-03 · escrow limits for the move to real money (Vercel env; defaults keep today's devnet behaviour):
//   SIDES_MAX_ORDER_USDC  max price of one purchase (recommended 50 on mainnet at launch)
//   SIDES_MAX_OPEN_USDC   max USDC (price + buyer fee) held in open escrows at once, all users (0 = no cap; e.g. 500)
// The operator key co-signs every create_order, so these server checks are binding on-chain while that key is safe.
// 3-dic: defaults per network in api/_net.js (main app 50 / 500 if unset; test app 10000 / no cap).
const LIMITS = () => { const n = X.net(); return { order: n.maxOrder, open: n.maxOpen }; };
async function openEscrowUsdc() {
  const rows = (await A.sb("orders?state=in.(pending,paid,issue,dispute,offer,refund_due)&select=state,price_usdc,fee_buyer_usdc,pending_until&limit=5000")) || [];
  return rows.filter(o => !["pending", "offer"].includes(o.state) || (o.pending_until && Date.parse(o.pending_until) > Date.now())).reduce((s, o) => s + (+o.price_usdc || 0) + (+o.fee_buyer_usdc || 0), 0);
}

// 6-dic: the seller's bell says it sold (test app, SIDES_INBOX=1; never throws, nothing on the main app)
async function inboxSold(o) {
  const I = require("./_inbox"); if (!I.on()) return;
  const l = ((await A.sb("listings?id=eq." + o.listing_id + "&select=event_id,kind,side_id,tier").catch(() => null)) || [])[0];
  await I.notify(o.seller_id, "sold", "Sold · " + (l ? String(C.itemName(l)).split(" · ")[0] + (l.kind === "qr" ? " QR" : "") : "your listing"), (l ? C.itemName(l) + ". " : "") + "You get paid 24 h after the event unless the buyer reports a problem.", "#orders/" + o.id, "order:" + o.id);
}
// a transaction of the CURRENT step is on its way (a leftover "sent" of an earlier step must never block a complaint)
const inFlight = o => !!o.pending_kind && (o.sigs || []).some(x => x.st === "sent" && x.k === o.pending_kind);
async function chatSys(room, body, kind) { try { await A.sb("chat_messages", { method: "POST", body: { room, body: body.slice(0, 1000), kind: kind || "sys" } }); } catch (_) {} }
async function getOrder(id) { const o = await A.sb("orders?id=eq." + id + "&select=" + OCOLS + "&limit=1"); return o && o[0] || null; }
async function patchOrder(id, expectState, body) {
  const out = await A.sb("orders?id=eq." + id + (expectState ? "&state=in.(" + [].concat(expectState).join(",") + ")" : "") + "&select=" + OCOLS, { method: "PATCH", body: Object.assign({ updated_at: nowIso() }, body), headers: { prefer: "return=representation" } });
  return out && out[0] || null;
}
// Called once a user transaction is confirmed on-chain.
async function finalize(o, kind, sig) {
  // sig null = found on-chain without its signature at hand: the one still "sent" for this step is the one that landed
  const sigs = (o.sigs || []).map(s => s.sig === sig || (!sig && s.k === kind && s.st === "sent") ? Object.assign({}, s, { st: "confirmed" }) : s);
  const base = { pending_kind: null, pending_msg_hash: null, pending_until: null, sigs };
  const room = "order:" + o.id;
  if (kind === "create") {
    const on = await X.readOrder(o.escrow_order).catch(() => null); // exact payout time as the program computed it
    const rel = on && on.release_at ? { release_at: new Date(on.release_at * 1000).toISOString() } : {};
    const R = require("./_race"), paid = Object.assign(base, { state: "paid", paid_at: nowIso(), tx_sig: sig }, rel);
    let u;
    // the listing was taken down while this payment was on its way: there is no ticket to give, the money goes back
    if (await R.on() && (((await A.sb("listings?id=eq." + o.listing_id + "&select=status")) || [])[0] || {}).status === "removed") return R.paidSecond(o, sig, base, "gone");
    // 15-dic: one PAID order per listing (schema_v30). Paid second -> refund_due: no ticket, the buyer gets it all back
    try { u = await patchOrder(o.id, "pending", paid); if (!u && await R.on() && (await getOrder(o.id) || {}).state === "expired") u = await patchOrder(o.id, "expired", paid); }
    catch (e) { if (e.message === "conflict" && await R.on()) return R.paidSecond(o, sig, base); throw e; }
    await A.sb("listings?id=eq." + o.listing_id, { method: "PATCH", body: { status: "sold", reserved_until: null, updated_at: nowIso() } });
    // 4-dic (Redox): a General Admission ticket that Dentro holds goes to this buyer now (once; api/_custody.js)
    if (u) await require("./_custody").deliverToBuyer(o.listing_id, o.id).catch(() => null);
    if (u && u.collateral) await COLL().onPaid(u).catch(() => null); // 5-dic: the seller's collateral now belongs to this order
    if (u) await inboxSold(o);
    if (u) await require("./_offers").closeForListing(o.listing_id, null, "sold", 3).catch(() => null); // 8-dic: other offers on it get their money back
    if (u) await chatSys(room, "Paid · " + o.price_usdc + (X.net().test ? " test USDC locked in the escrow (devnet)." : " USDC locked in the escrow.") + " The ticket is in the buyer's My tickets. The seller gets paid 24 h after the event unless the buyer reports a problem.");
    return u;
  }
  if (kind === "confirm") {
    const u = await patchOrder(o.id, ["paid", "issue", "dispute"], Object.assign(base, { state: "released", closed_at: nowIso(), resolution: o.state === "dispute" ? { to: "seller", pct: 100, by: "buyer", at: nowIso() } : o.resolution }));
    if (u) await chatSys(room, o.state === "paid" ? "Buyer confirmed it worked · seller paid" : "Marked as solved · seller paid");
    if (u && u.collateral) await COLL().onSettled(o.id, "buyer_confirmed", 10000, sig).catch(() => null); // collateral back to the seller
    if (u && sig) await require("./_escrow_sweep").noteHeld(u, sig);
    if (u && u.state === "released") await require("./_points").grant(u).catch(() => null);
    return u;
  }
  if (kind === "offer") return require("./_offers").confirmed(o, sig, base); // 8-dic: the offer's money is locked on-chain
  if (kind === "refund") return require("./_race").refund(o, base); // 15-dic: paid second, open_dispute confirmed -> arbiter refunds
  if (kind === "dispute") return escalate(o, base);
  if (kind === "issue") {
    // The open_dispute instruction is confirmed: the escrow is frozen on-chain. Nobody can release it to the seller after
    // the event any more; only the buyer ("it works now"), the seller (full refund) or the Sides arbiter can move it.
    const u = await patchOrder(o.id, "paid", Object.assign(base, { state: "issue", issue_at: nowIso(), dispute_reason: QR_FAILED }));
    if (u) await chatSys(room, "Chat opened · the buyer says the QR didn't work · the payment is frozen on-chain: the seller can't be paid until you sort it out here or Dentro decides");
    return u;
  }
  return o;
}
// Buyer asks Sides to step in. Also used without a transaction when "QR didn't work" already froze the escrow on-chain.
// v13: Sides promises a decision within 7 days; the seller can send evidence for 72 h.
async function escalate(o, base) {
  const room = "order:" + o.id, t = Date.now();
  const due = { review_due: new Date(t + REVIEW_MS).toISOString(), evidence_due: new Date(t + EVIDENCE_MS).toISOString() };
  const u = await patchOrder(o.id, ["paid", "issue"], Object.assign(base || {}, { state: "dispute", dispute_at: nowIso() }, due, base ? {} : { dispute_reason: o.dispute_reason, dispute_detail: o.dispute_detail }));
  if (!u) return u; // already finalized by a parallel request (submit + order polling both confirm the same signature)
  await require("./_inbox").notify(o.seller_id, "info", "Buyer reported a problem · add evidence", "The payment is frozen while Dentro checks. Add your evidence on the order within 72 h.", "#orders/" + o.id, "dispute:" + o.id);
  await chatSys(room, "⚠️ The buyer reported a problem · " + (o.dispute_reason || "Other") + (o.dispute_detail ? " — " + o.dispute_detail : ""));
  await chatSys(room, "Hi both, Dentro here. The payment is frozen in the escrow, so nobody can move it while we check. Seller: you can add your evidence on the order page for the next 72 h. We decide within 7 days. If Dentro hasn't decided within 30 days of the freeze, the buyer gets a full refund on-chain.", "sides");
  return u;
}
// The buyer froze the payment directly on Solana (open_dispute only needs their signature): Dentro treats it like any complaint, so the
// seller can answer and Dentro can decide, instead of finding out when the 30 days are over.
async function adoptDispute(id) {
  const o = await getOrder(id); if (!o || o.state !== "paid" || !o.escrow_order) return null;
  const on = await X.readOrder(o.escrow_order); if (!on || on.status !== "disputed") return null;
  const sigs = (o.sigs || []).map(s => ["dispute", "issue"].includes(s.k) && s.st === "sent" ? Object.assign({}, s, { st: "confirmed" }) : s);
  const why = { dispute_reason: o.dispute_reason || "Other", dispute_detail: o.dispute_detail || "The buyer froze the payment directly on Solana, without saying why." };
  return escalate(Object.assign({}, o, why), Object.assign({ pending_kind: null, pending_msg_hash: null, pending_until: null, sigs }, why));
}
async function lostComplaints(profileId) {
  const r = await A.sb("orders?buyer_id=eq." + profileId + "&resolution->>complaint=eq.lost&select=id&limit=20");
  return (r || []).length;
}
async function storagePut(path, img) {
  const url = process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr/" + path, k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(url, { method: "POST", headers: { apikey: k, authorization: "Bearer " + k, "content-type": img.mime, "x-upsert": "true" }, body: img.buf });
  if (!r.ok) throw A.err("upload_failed", 502);
}
async function savePhoto(orderId, dataUrl) {
  if (dataUrl === undefined || dataUrl === null || dataUrl === "") return null;
  const img = require("./listings").parseImage(dataUrl); if (!img) throw A.err("bad_photo", 400);
  const path = "claims/" + orderId + "/" + require("crypto").randomUUID() + (img.mime === "image/png" ? ".png" : img.mime === "image/webp" ? ".webp" : ".jpg");
  await storagePut(path, img); return path;
}
// Audit 2026-12-03: is the escrow of this purchase already on-chain? (the buyer's payment landed even if Supabase never
// saw the signature: sent outside the app, or confirmed after a cancel). true / false; throws if the chain can't be read,
// so callers never free a listing on a guess.
async function paidOnChain(o) {
  if (!o || !o.escrow_order) return false;
  const on = await X.readOrder(o.escrow_order);
  return !!(on && on.buyer.toBase58() === o.buyer_wallet && String(on.order_id) === String(o.order_seq));
}
// 22-dic (review of #634): a checkout whose time ran out but whose payment DID land is finished here, for a purchase or an offer that
// finds it. true = it was paid (now recorded) · false = it never landed · throws if the chain can't be read.
async function finishIfLanded(id) {
  const o = await getOrder(id);
  if (!o || !(await paidOnChain(o))) return false; // the chain decides, not the state
  if (["pending", "expired"].includes(o.state)) await finalize(o, "create", null); // otherwise another request has just recorded it
  return true;
}
// Checkouts of a listing whose time ran out: a payment that did land is recorded (-> true, the listing is not free), the others expire.
async function freeStale(lid) {
  const stale = (await A.sb("orders?listing_id=eq." + lid + "&state=eq.pending&pending_until=lt." + nowIso() + "&select=id")) || [];
  for (const so of stale) if (await finishIfLanded(so.id)) return true; // throws if the chain can't be read
  if (stale.length) await A.sb("orders?id=in.(" + stale.map(x => x.id).join(",") + ")&state=eq.pending", { method: "PATCH", body: { state: "expired", pending_kind: null, updated_at: nowIso() } });
  return false;
}
// This buyer's earlier checkouts of the same listing: never charge twice. -> { error, id } to answer, or null (they may pay)
async function ownEarlier(lid, buyerId) {
  for (let mo of (await A.sb("orders?listing_id=eq." + lid + "&buyer_id=eq." + buyerId + "&state=in.(pending,paid,issue,dispute)&select=" + OCOLS)) || []) {
    if (PAIDST.includes(mo.state)) return { error: "already_paid", id: mo.id };
    if (inFlight(mo)) { mo = await settleInFlight(mo); if (inFlight(mo)) return { error: "payment_confirming", id: mo.id }; if (PAIDST.includes(mo.state)) return { error: "already_paid", id: mo.id }; continue; }
    if (await finishIfLanded(mo.id)) return { error: "already_paid", id: mo.id };
    await patchOrder(mo.id, "pending", { state: "expired", pending_kind: null, pending_msg_hash: null, pending_until: null });
  }
  return null;
}
// Fallback for orders without release_at: reference end of what was sold (side event: end of its local day) + 24 h.
const releaseAt = (o, l) => { if (o.release_at) return o.release_at; const e = C.refEnd(o.event_id, l && l.kind, l && l.side_id); return e ? new Date(e + 24 * H).toISOString() : null; };
// Finishes a transaction that was still confirming when the user left.
async function settleInFlight(o) {
  const s = (o.sigs || []).filter(x => x.st === "sent" && x.k === o.pending_kind).pop();
  if (!s || !o.pending_kind) return o;
  const st = await X.sigStatus(s.sig).catch(() => "pending");
  if (st === "confirmed") return (await finalize(o, s.k, s.sig)) || await getOrder(o.id);
  if (st === "failed" || (o.pending_until && Date.parse(o.pending_until) < Date.now() - 120e3)) {
    if (o.pending_kind === "create" || o.pending_kind === "offer") { let landed; try { landed = await paidOnChain(o); } catch (_) { return o; } if (landed) return (await finalize(o, o.pending_kind, s.sig)) || await getOrder(o.id); }
    const sigs = o.sigs.map(x => x.sig === s.sig ? Object.assign({}, x, { st: st === "failed" ? "failed" : "dropped" }) : x);
    if (o.pending_kind === "create" && await require("./_race").on()) await require("./_race").release(o); // the next buyer may pay
    return (await patchOrder(o.id, null, { sigs, pending_kind: null, pending_msg_hash: null, pending_until: null, state: o.pending_kind === "create" || o.pending_kind === "offer" ? "expired" : o.state })) || o;
  }
  return o;
}
function view(o, me, l, other, st, extra) {
  const role = o.buyer_id === me.id ? "buyer" : "seller";
  const v = { id: o.id, role, state: o.state, price: +o.price_usdc, currency: o.currency || null, price_fiat: o.price_fiat === null || o.price_fiat === undefined ? null : +o.price_fiat, fee_buyer: +o.fee_buyer_usdc, fee_seller: +o.fee_seller_usdc, fee_network: +o.fee_network_usdc || 0, created_at: o.created_at, paid_at: o.paid_at,
    network: o.network, tx_sig: o.tx_sig, escrow_order: o.escrow_order, issue_at: o.issue_at, dispute_at: o.dispute_at, dispute_reason: o.dispute_reason, dispute_detail: o.dispute_detail,
    resolution: o.resolution ? { to: o.resolution.to, pct: o.resolution.pct, by: o.resolution.by, at: o.resolution.at, reason: o.resolution.reason } : null, closed_at: o.closed_at,
    release_at: releaseAt(o, l), review_due: o.review_due || null, evidence_due: o.evidence_due || null, confirming: inFlight(o),
    sigs: (o.sigs || []).filter(x => x.st === "confirmed").map(x => ({ k: x.k, sig: x.sig, url: X.explorer(x.sig) })),
    listing: l ? { id: l.id, event_id: l.event_id, kind: l.kind, side_id: l.side_id, tier: l.tier, note: l.note, custody: l.custody } : null,
    collateral: o.collateral && o.collateral.state !== "expected" ? { usdc: +o.collateral.usdc, to_buyer_pct: Math.round((o.collateral.to_buyer_bps === undefined ? 10000 : o.collateral.to_buyer_bps) / 100), state: o.collateral.state, result: o.collateral.result ? { to_buyer_usdc: o.collateral.result.to_buyer_usdc, to_seller_usdc: o.collateral.result.to_seller_usdc, reason: o.collateral.result.reason } : null } : null,
    other: other ? Object.assign(A.pubUser(other), st || {}) : null };
  return Object.assign(v, extra || {});
}
async function loadQr(path) {
  const url = process.env.SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/qr/" + encodeURIComponent(path), k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(url, { headers: { apikey: k, authorization: "Bearer " + k } });
  if (!r.ok) return null;
  const mime = (r.headers.get("content-type") || "image/png").split(";")[0];
  if (!/^image\/(png|jpeg|webp)$/.test(mime)) return null;
  return "data:" + mime + ";base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
}
// The server's own note that it handed the QR to the buyer (the "opens" are what the buyer's phone says). One row per order.
const SERVED = "dentro:qr-served";
async function logServed(orderId, profileId) {
  try { if (!((await A.sb("qr_opens?order_id=eq." + orderId + "&ua=eq." + SERVED + "&select=id&limit=1")) || []).length) await A.sb("qr_opens", { method: "POST", body: { order_id: orderId, profile_id: profileId, source: "view", ua: SERVED } }); } catch (_) {}
}
async function mineOrder(req, id, opts) {
  if (!A.UUID.test(String(id || ""))) throw A.err("bad_id", 400);
  const u = await A.requireUser(req, opts);
  const o = await getOrder(id);
  if (!o || (o.buyer_id !== u.profile.id && o.seller_id !== u.profile.id)) throw A.err("not_found", 404);
  return { u, o };
}

module.exports = async (req, res) => {
  try {
    const action = A.q(req, "action");
    if (action === "sweep" && (req.method === "GET" || req.method === "POST")) {
      await A.guard(req, "orders_sweep", 20, 60);
      const S = require("./_escrow_sweep");
      if (!S.authorized(req)) return send(res, 401, { ok: false, error: "unauthorized" });
      const dry = A.q(req, "dry") === "1", clean = dry ? null : require("./_link").purge(); // expired email codes. Together: payouts don't wait for it
      let rep; try { rep = await S.sweep({ dry }); } finally { await clean; }
      return send(res, 200, rep);
    }
    if (req.method === "GET" && A.q(req, "stats") === "1") {
      await A.guard(req, "orders_stats", 60, 60);
      return send(res, 200, await require("./_market_stats").load(), "public, max-age=60");
    }
    if (req.method === "GET") {
      await A.guard(req, "orders_get", 300, 60);
      const id = A.q(req, "id");
      if (id) {
        const { u, o: o0 } = await mineOrder(req, id, { allowBlocked: true });
        let o = await settleInFlight(o0);
        const R = require("./_race");
        if (await R.on()) { o.race = (((await A.sb("orders?id=eq." + o.id + "&select=race").catch(() => null)) || [])[0] || {}).race || null; o = await R.recheck(o); }
        const l = (await A.sb("listings?id=eq." + o.listing_id + "&select=" + LCOLS))[0];
        const otherId = o.buyer_id === u.profile.id ? o.seller_id : o.buyer_id;
        const other = (await A.sb("profiles?id=eq." + otherId + "&select=id,display_name,created_at"))[0];
        const st = (await A.statsFor([otherId]))[otherId];
        const extra = {};
        const isBuyer = o.buyer_id === u.profile.id;
        // 4-dic (Redox) ticket custody: the ticket Dentro holds is the buyer's once paid; a refund sends it back to the seller.
        // Both steps are idempotent and happen once (api/_custody.js); the sweep and Admin do the same when they refund.
        if (l && l.kind === "transfer") {
          const K = require("./_custody");
          if (o.state === "refunded") await K.returnToSeller(l.id, "refunded", o.id).catch(() => null);
          else if (isBuyer && PAIDST.includes(o.state)) await K.deliverToBuyer(l.id, o.id).catch(() => null);
          const cl = await K.custodyRow(l.id).catch(() => null); // null on a database without schema_v16
          const out = cl && cl.custody_check && cl.custody_check.out, forMe = !!(isBuyer && out && out.to === "buyer" && out.order === o.id && PAIDST.includes(o.state));
          const tf = A.q(req, "ticket_file");
          if (tf) { const f = forMe ? await K.ticketFile(cl, tf) : null; if (!f) return send(res, 404, { ok: false, error: "not_found" }); return K.sendFile(res, f); }
          if (cl) extra.custody_ticket = await K.ticketView(cl, { role: isBuyer ? "buyer" : "seller", order: o.id });
          // a QR image is shown like any QR in My tickets (saved on the phone, full screen, open log)
          if (forMe && A.q(req, "qr") && cl.custody_check.proof === "qr") { const f0 = K.handFiles(cl).find(f => f.ext === "png" || f.ext === "jpg"); const b = f0 ? await K.ticketFile(cl, f0.i) : null; if (b) extra.qr = "data:" + b.mime + ";base64," + b.buf.toString("base64"); }
        }
        if (A.q(req, "qr") && l && l.qr_path && ((isBuyer && ["paid", "issue", "dispute", "released"].includes(o.state)) || !isBuyer)) extra.qr = await loadQr(l.qr_path);
        // 3-dic: crop of the original QR (only the QR area of the seller's screenshot): this order's buyer only (Admin: /api/admin)
        if (A.q(req, "orig") && l && l.qr_path && isBuyer && ["paid", "issue", "dispute", "released"].includes(o.state)) {
          const lo = ((await A.sb("listings?id=eq." + l.id + "&select=qr_orig_path")) || [])[0];
          extra.qr_orig = await require("./_qr").cropFor(l.id, lo && lo.qr_orig_path).catch(() => null);
        }
        if (isBuyer && (extra.qr || extra.qr_orig)) await logServed(o.id, u.profile.id);
        const rv = await A.sb("reviews?order_id=eq." + o.id + "&reviewer_id=eq." + u.profile.id + "&select=thumbs");
        extra.rated = rv && rv[0] ? rv[0].thumbs : null;
        // v13: QR open log and the complaint / evidence (text only; photos are for Sides)
        const op = (await A.sb("qr_opens?order_id=eq." + o.id + "&select=at,client_at,source,ua&order=at.desc&limit=50")) || [];
        const got = op.filter(x => x.ua === SERVED).pop(); if (got) extra.qr_served_at = got.at; // from then on the buyer has the QR, opened or not
        const real = op.filter(x => x.source !== "view"); // 9-dic (QA M3): page visits were logged as "view"; only real QR opens count
        extra.opens = { n: real.length, list: real.slice(0, 20).map(x => ({ at: x.at, client_at: x.client_at, source: x.source })) };
        extra.claims = ((await A.sb("order_claims?order_id=eq." + o.id + "&select=role,kind,reason,body,photo_path,created_at&order=created_at.asc&limit=30")) || [])
          .filter(c => c.kind === "evidence" || o.dispute_at).map(c => ({ role: c.role, kind: c.kind, reason: c.reason, body: c.body, photo: !!c.photo_path, at: c.created_at }));
        if (isBuyer) extra.lost = await lostComplaints(u.profile.id);
        if (o.race) extra.race = { lost: !!o.race.lost, charged: !!o.race.charged, refund: o.race.refund || null }; // 15-dic paid / came second
        return send(res, 200, { ok: true, order: view(o, u.profile, l, other, st, extra) });
      }
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      const rows = await A.sb("orders?or=(buyer_id.eq." + profile.id + ",seller_id.eq." + profile.id + ")&state=in.(paid,issue,dispute,released,refunded,pending,refund_due)&select=" + OCOLS + "&order=created_at.desc&limit=200");
      const os = [];
      for (let o of rows || []) {
        if ((o.state === "pending" || o.state === "refund_due") && o.buyer_id !== profile.id) continue; // refund_due: paid second, not the seller's sale
        if (inFlight(o)) o = await settleInFlight(o);
        if (o.state === "pending" && o.pending_until && Date.parse(o.pending_until) < Date.now()) continue;
        if (o.state === "pending" && !o.pending_kind) continue; // abandoned by the buyer, held until its payment can no longer land
        if (o.state === "expired") continue;
        os.push(o);
      }
      const lids = [...new Set(os.map(o => o.listing_id))], pids = [...new Set(os.map(o => o.buyer_id === profile.id ? o.seller_id : o.buyer_id))];
      const ls = lids.length ? await A.sb("listings?id=in.(" + lids.join(",") + ")&select=" + LCOLS) : [];
      const ps = pids.length ? await A.sb("profiles?id=in.(" + pids.join(",") + ")&select=id,display_name,created_at") : [];
      const st = await A.statsFor(pids);
      const rv = os.length ? await A.sb("reviews?reviewer_id=eq." + profile.id + "&order_id=in.(" + os.map(o => o.id).join(",") + ")&select=order_id,thumbs") : [];
      const L = Object.fromEntries((ls || []).map(x => [x.id, x])), P = Object.fromEntries((ps || []).map(x => [x.id, x])), R = Object.fromEntries((rv || []).map(x => [x.order_id, x.thumbs]));
      return send(res, 200, { ok: true, orders: os.map(o => { const oid = o.buyer_id === profile.id ? o.seller_id : o.buyer_id; return view(o, profile, L[o.listing_id], P[oid], st[oid], { rated: R[o.id] || null }); }) });
    }
    if (req.method !== "POST") return send(res, 405, { ok: false, error: "method_not_allowed" });
    const b = A.body(req);

    if (!action) { // ---- create order + tx to sign ----
      await A.guard(req, "orders_post", 300, 3600);
      const { profile } = await A.requireUser(req);
      await A.limit("u:" + profile.id + ":orders", 20, 3600);
      if (!X.net().escrow) return send(res, 503, { ok: false, error: "escrow_coming_soon" }); // main app before the mainnet program exists
      const lid = String(b.listing_id || "");
      if (!A.UUID.test(lid)) return send(res, 400, { ok: false, error: "bad_listing" });
      const l = (await A.sb("listings?id=eq." + lid + "&select=" + LCOLS + ",seller_id,payout_wallet,reserved_until,seller:profiles!listings_seller_id_fkey(id,display_name,blocked_at,solana_address)"))[0];
      if (l && l.status === "sold") { const own = ((await A.sb("orders?listing_id=eq." + lid + "&buyer_id=eq." + profile.id + "&state=in.(" + PAIDST.join(",") + ")&select=id&limit=1")) || [])[0]; if (own) return send(res, 409, { ok: false, error: "already_paid", order_id: own.id }); } // sold to them
      if (!l || l.status === "removed" || l.status === "sold" || l.status === "review") return send(res, 404, { ok: false, error: "listing_unavailable" }); // "review" = QR waiting for Sides
      if (l.seller_id === profile.id) return send(res, 400, { ok: false, error: "own_listing" });
      // a first payment of this buyer whose answer got lost is recorded here; it is never charged again
      let mine; try { mine = await ownEarlier(lid, profile.id); } catch (_) { return send(res, 503, { ok: false, error: "escrow_unavailable" }); }
      if (mine) return send(res, 409, { ok: false, error: mine.error, order_id: mine.id });
      if (!l.seller || l.seller.blocked_at) return send(res, 404, { ok: false, error: "listing_unavailable" });
      if (l.kind === "transfer" && l.custody !== "held") return send(res, 409, { ok: false, error: "ticket_not_in_custody" });
      if (l.kind === "transfer" && (((await A.sb("listings?id=eq." + lid + "&select=draft").catch(() => [])) || [])[0] || {}).draft) return send(res, 404, { ok: false, error: "listing_unavailable" }); // 10-dic draft (ticket first, no price yet)
      if (l.kind === "qr" && !l.qr_path) return send(res, 409, { ok: false, error: "listing_unavailable" });
      // 5-dic (Redox: Luma only, net().lumaOnly): a main ticket of an event that is not on Luma (listed before the rule, e.g.
      // TOKEN2049 General Admission) stays visible and marked, but can't be bought. Side-event QRs are Luma QRs by construction.
      if (X.net().lumaOnly && l.kind === "transfer") {
        const k = require("./_catalog").lumaFor(l.event_id, "transfer"), own = ((await A.sb("listings?id=eq." + lid + "&select=luma_evt").catch(() => [])) || [])[0];
        // 5-dic 16:37 (Redox): not on Luma is fine when the event has an open ticket profile (api/_profiles.js)
        const pv = !k && !(own && own.luma_evt) ? require("./_profiles").view(l.event_id) : null;
        if (!(own && own.luma_evt) && !k && !(pv && pv.receive !== "closed")) return send(res, 409, { ok: false, error: "event_not_on_luma" });
      }
      // 5-dic (Redox) flow A: the ticket is transferred inside the platform (Luma…) to the email the buyer gives here
      let ticketEmail = null;
      if (l.kind === "transfer") {
        const fl = ((await A.sb("listings?id=eq." + lid + "&select=custody_flow,custody_platform").catch(() => [])) || [])[0];
        if (fl && fl.custody_flow === "platform") { ticketEmail = require("./_flows").normEmail(b.ticket_email); if (!ticketEmail) return send(res, 400, { ok: false, error: "ticket_email_needed" }); }
      }
      const e = C.ev(l.event_id); if (!e) return send(res, 409, { ok: false, error: "listing_unavailable" });
      const buyerW = profile.solana_address, sellerW = l.payout_wallet;
      if (!buyerW || !X.isAddr(buyerW)) return send(res, 409, { ok: false, error: "no_wallet" });
      if (!sellerW || !X.isAddr(sellerW) || sellerW === buyerW) return send(res, 409, { ok: false, error: "listing_unavailable" });
      const cfg = await X.config(); if (cfg.paused) return send(res, 503, { ok: false, error: "payments_paused" });
      // v12: listings priced in a local currency are converted at the live CoinGecko USDC rate when the order is created
      let price = +l.price_usdc, rate = null;
      if (l.currency && +l.price_fiat > 0) {
        rate = (await G.usdcRates())[l.currency.toLowerCase()];
        price = Math.round(+l.price_fiat / rate * 100) / 100;
        if (!(price >= 1 && price <= 10000)) return send(res, 409, { ok: false, error: "listing_unavailable" });
        if (price !== +l.price_usdc) await A.sb("listings?id=eq." + lid, { method: "PATCH", body: { price_usdc: price } }).catch(() => {});
      }
      // 3-dic (Redox): fixed network charge (SIDES_NETWORK_FEE_USDC, default 0.05) to the treasury in the same transaction; the
      // price the buyer sees already includes it ("Total $X"). It is not escrowed, so the escrow caps below don't count it.
      // fees exactly as the program computes them (base units, rounded down): a $1 purchase pays 0.025, not 0.02
      const feeOf = bps => Number(X.units(price) * BigInt(bps) / 10000n) / 1e6;
      const feeB = feeOf(cfg.buyerFeeBps), feeS = feeOf(cfg.sellerFeeBps), feeN = X.net().networkFee;
      const total = Math.round((price + feeB + feeN) * 1e6) / 1e6;
      // the buyer pays what their screen says: "total" and "collateral" are what it showed. The seller may have changed them meanwhile.
      // Required on the main app; the test app still accepts older apps that don't send them.
      const shown = Number(b.total), slack = l.currency ? Math.max(0.01, shown * 0.005) : 0.005; // another currency: its rate moves
      if (b.total === undefined ? X.net().main : !(total <= shown + slack)) return send(res, 409, { ok: false, error: "price_changed", price, total });
      const lim = LIMITS();
      if (lim.order > 0 && price > lim.order) return send(res, 409, { ok: false, error: "over_order_limit", max: lim.order });
      if (lim.open > 0 && (await openEscrowUsdc()) + price + feeB > lim.open) return send(res, 503, { ok: false, error: "escrow_cap_reached" });
      const bal = await X.balances(buyerW);
      if (bal.usdc + 1e-9 < total) return send(res, 402, { ok: false, error: "insufficient_funds", need: total, have: bal.usdc });
      const pend = await A.sb("orders?buyer_id=eq." + profile.id + "&state=eq.pending&pending_kind=not.is.null&pending_until=gt." + nowIso() + "&select=id&limit=4");
      if ((pend || []).length >= 3) return send(res, 429, { ok: false, error: "too_many_pending" });
      // Audit 2026-12-03: before freeing the listing from a stale purchase, make sure that purchase's payment did not land
      // on-chain (it would otherwise be sold twice, and the first buyer's money would sit in an escrow nobody tracks).
      let landed; try { landed = await freeStale(lid); } catch (_) { return send(res, 503, { ok: false, error: "escrow_unavailable" }); }
      if (landed) return send(res, 409, { ok: false, error: "listing_unavailable" });
      const until = new Date(Date.now() + 150e3).toISOString();
      // 3-dic: event_end = end of the side event's own day in its local time (main-event tickets: end of the conference);
      // the program pays out release_delay (24 h) later. release_at is stored now and re-read from chain once paid.
      const end = Math.floor(C.refEnd(l.event_id, l.kind, l.side_id) / 1000);
      const releaseIso = new Date((end + cfg.releaseDelay) * 1000).toISOString();
      let o;
      try {
        o = (await A.sb("orders?select=" + OCOLS, { method: "POST", headers: { prefer: "return=representation" }, body: Object.assign({ listing_id: lid, buyer_id: profile.id, seller_id: l.seller_id, price_usdc: price, currency: l.currency || null, price_fiat: l.currency ? +l.price_fiat : null, usdc_rate: rate,
          fee_buyer_usdc: feeB, fee_network_usdc: feeN, fee_seller_usdc: feeS, state: "pending", event_id: l.event_id, network: X.net().network,
          buyer_wallet: buyerW, seller_wallet: sellerW, pending_kind: "create", pending_until: until, release_at: releaseIso }, ticketEmail ? { ticket_email: ticketEmail } : {}) }))[0];
      } catch (er) { if (er.code === 409) return send(res, 409, { ok: false, error: "listing_unavailable" }); throw er; }
      await A.sb("listings?id=eq." + lid + "&status=in.(active,reserved)", { method: "PATCH", body: { status: "reserved", reserved_until: until } });
      const { order, ix } = X.ixCreateOrder(cfg, buyerW, o.order_seq, sellerW, X.units(price), end); // QR delivered at payment
      // 5-dic (Redox) seller collateral: lock_bond in the SAME transaction (atomic). If the bond the buyer saw is gone, refuse.
      // 6-dic review: fail CLOSED. Before, an RPC error while reading the bond sold the ticket WITHOUT lock_bond although the
      // buyer had been shown the collateral (and the bond then went back to the seller as "sold without lock").
      let lk = null, lkErr = false; try { lk = await COLL().lockFor(lid, cfg, order, sellerW, price, end + cfg.releaseDelay); } catch (_) { lkErr = true; }
      if (!lkErr && +b.collateral > 0 && !(lk && lk.info && +lk.info.usdc + 1e-9 >= +b.collateral)) lk = { gone: true }; // less than what the buyer was shown
      if (lkErr || (lk && lk.gone)) {
        await patchOrder(o.id, "pending", { state: "expired", pending_kind: null, pending_until: null });
        await A.sb("listings?id=eq." + lid + "&status=eq.reserved", { method: "PATCH", body: { status: "active", reserved_until: null } });
        return lkErr ? send(res, 503, { ok: false, error: "escrow_unavailable" }) : send(res, 409, { ok: false, error: "collateral_changed" });
      }
      const ixs = [ix].concat(lk ? [lk.ix] : [], feeN > 0 ? [X.ixNetworkFee(cfg, buyerW, X.units(feeN))] : []);
      const t = await X.userTx(ixs, buyerW);
      await patchOrder(o.id, "pending", Object.assign({ escrow_order: order.toBase58(), pending_msg_hash: t.hash }, lk ? { collateral: lk.info } : {}));
      return send(res, 201, { ok: true, collateral: lk ? { usdc: lk.info.usdc, to_buyer_pct: lk.info.to_buyer_bps / 100 } : null, order: { id: o.id, state: "pending", price, fee_buyer: +o.fee_buyer_usdc, fee_network: feeN, total, currency: l.currency || null, price_fiat: l.currency ? +l.price_fiat : null, network: X.net().network, escrow_order: order.toBase58(), expires_at: until, release_at: releaseIso }, tx: t.tx, sign_with: buyerW });
    }

    if (action === "submit") {
      await A.guard(req, "orders_submit", 30, 60);
      const { u, o } = await mineOrder(req, b.id, { allowBlocked: true });
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if (u.profile.blocked_at && ["create", "offer"].includes(o.pending_kind)) return send(res, 403, { ok: false, error: "account_blocked" }); // no new purchases; complaints about paid ones go on
      if (inFlight(o)) return send(res, 409, { ok: false, error: "already_submitted" });
      if (!o.pending_kind || !o.pending_msg_hash) return send(res, 409, { ok: false, error: "nothing_to_submit" });
      if (!o.pending_until || Date.parse(o.pending_until) < Date.now()) return send(res, 409, { ok: false, error: "tx_expired" });
      // 15-dic (api/_race.js): one payment per listing on its way to Solana; the second waits or is told "sold" (not charged)
      const race = o.pending_kind === "create" && await require("./_race").on();
      if (race) { const lk = await require("./_race").lock(o); if (!lk.ok) return send(res, lk.status, lk.body); }
      let sig;
      // purchase: besides being exactly the transaction we built, it must carry exactly this order's network charge to the treasury
      // 9-dic offers: the network charge goes into the order's own vault (charged only if accepted), exactly this order's amount
      const chk = o.pending_kind === "offer" ? async tx => X.hasExactNetworkFee(tx, await X.config(), o.buyer_wallet, X.units(+o.fee_network_usdc || 0), o.escrow_order ? X.vaultPda(X.pk(o.escrow_order)) : "11111111111111111111111111111111") : o.pending_kind === "create" ? async tx => X.hasExactNetworkFee(tx, await X.config(), o.buyer_wallet, X.units(+o.fee_network_usdc || 0)) : null;
      // the signature is written down BEFORE sending: whatever fails later, the payment can be found (and is never charged twice)
      const kind = o.pending_kind, sent = (o.sigs || []).filter(x => !(x.st === "sent" && x.k === kind)); let o2 = null;
      const before = async s => {
        const r = await A.sb("orders?id=eq." + o.id + "&pending_msg_hash=eq." + o.pending_msg_hash + "&select=" + OCOLS, { method: "PATCH", headers: { prefer: "return=representation" }, body: { pending_msg_hash: null, sigs: sent.concat([{ k: kind, sig: s, st: "sent", at: nowIso() }]), updated_at: nowIso() } });
        o2 = r && r[0]; if (!o2) throw A.err("already_submitted", 409); // a second request with the same payment: the first one sends it
      };
      try { sig = await X.submitUserTx(b.tx, o.pending_msg_hash, o.buyer_wallet, chk, before); }
      catch (er) { if (er.message === "already_submitted") throw er; if (o2) await patchOrder(o.id, null, { sigs: o.sigs || [], pending_msg_hash: o.pending_msg_hash }).catch(() => null); if (race) await require("./_race").release(o); if (er.code === 400 && o.pending_kind !== "create" && o.pending_kind !== "offer" && ["tx_expired", "tx_failed", "insufficient_funds"].includes(er.message)) await patchOrder(o.id, null, { pending_kind: null, pending_msg_hash: null, pending_until: null }); throw er; }
      const st = await X.waitSig(sig, 18000);
      if (st === "confirmed") {
        let f; try { f = await finalize(o2, kind, sig); } catch (_) { return send(res, 202, { ok: true, state: "confirming", sig, url: X.explorer(sig) }); } // it is paid: opening the order or the sweep records it
        return send(res, 200, { ok: true, state: f ? f.state : o2.state, sig, url: X.explorer(sig) });
      }
      if (st === "failed") { await settleInFlight(o2); if (race) await require("./_race").release(o); return send(res, 400, { ok: false, error: "tx_failed", sig, url: X.explorer(sig) }); }
      return send(res, 202, { ok: true, state: "confirming", sig, url: X.explorer(sig) });
    }

    if (action === "prepare") {
      await A.guard(req, "orders_prepare", 30, 60);
      const { u, o } = await mineOrder(req, b.id, { allowBlocked: true });
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if (inFlight(o)) return send(res, 409, { ok: false, error: "already_submitted" });
      const op = b.op;
      const on = await X.readOrder(o.escrow_order);
      if (!on) return send(res, 409, { ok: false, error: "escrow_closed" });
      const cfg = await X.config();
      const full = Object.assign({}, o, { mint: on.mint, treasury: on.treasury, rent_payer: on.rent_payer });
      let ixs, patch = {};
      if (op === "confirm") { // "Solved, it works now": the buyer withdraws the complaint -> resolve_dispute at 100 % to the seller
        if (!["issue", "dispute"].includes(o.state) || on.status !== "disputed") return send(res, 409, { ok: false, error: "bad_state" });
        if (Date.now() / 1000 >= on.dispute_refund_at - 60) return send(res, 409, { ok: false, error: "bad_state" });
        ixs = [...await X.ixAtas(cfg.operator, on.mint, [o.seller_wallet, o.buyer_wallet]), X.ixSettle(cfg, "resolve_dispute", o.buyer_wallet, full, X.bpsArg(10000))]; // 6-dic: both USDC ATAs must exist (the program only pays to ATAs)
      } else if (op === "dispute") {
        if (!["paid", "issue"].includes(o.state)) return send(res, 409, { ok: false, error: "bad_state" });
        const reason = REASONS.includes(b.reason) ? b.reason : null; if (!reason) return send(res, 400, { ok: false, error: "bad_reason" });
        const detail = A.text(b.detail, 0, 1000); if (detail === null) return send(res, 400, { ok: false, error: "bad_detail" });
        if (on.status === "disputed") { // already frozen on-chain by "QR didn't work": nothing to sign, Sides just joins
          const u2 = await escalate(Object.assign({}, o, { dispute_reason: reason, dispute_detail: detail || null }));
          if (!u2) return send(res, 409, { ok: false, error: "bad_state" });
          return send(res, 200, { ok: true, tx: null, state: "dispute", op });
        }
        if (Date.now() / 1000 >= on.release_at - 60) return send(res, 409, { ok: false, error: "dispute_window_closed" });
        ixs = [X.ixOpenDispute(o.buyer_wallet, o.escrow_order)]; patch = { dispute_reason: reason, dispute_detail: detail || null };
      } else if (op === "refund") { // 15-dic: paid after someone else -> the buyer opens the dispute, Dentro's arbiter refunds 100 %
        if (o.state !== "refund_due") return send(res, 409, { ok: false, error: "bad_state" });
        if (on.status === "disputed") { const u2 = await require("./_race").refund(o); return send(res, 200, { ok: true, tx: null, state: u2 ? u2.state : o.state, op }); }
        if (Date.now() / 1000 >= on.release_at - 60) return send(res, 409, { ok: false, error: "dispute_window_closed" });
        ixs = [X.ixOpenDispute(o.buyer_wallet, o.escrow_order)];
      } else return send(res, 400, { ok: false, error: "bad_op" });
      const t = await X.userTx(ixs, o.buyer_wallet);
      await patchOrder(o.id, null, Object.assign(patch, { pending_kind: op, pending_msg_hash: t.hash, pending_until: new Date(Date.now() + 150e3).toISOString() }));
      return send(res, 200, { ok: true, tx: t.tx, sign_with: o.buyer_wallet, op });
    }

    if (action === "issue") { // "QR didn't work": freeze the escrow on-chain (open_dispute), then talk in the chat
      await A.guard(req, "orders_issue", 20, 60);
      const { u, o } = await mineOrder(req, b.id, { allowBlocked: true });
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if (o.state !== "paid") return send(res, 409, { ok: false, error: "bad_state" });
      if (inFlight(o)) return send(res, 409, { ok: false, error: "already_submitted" });
      const on = await X.readOrder(o.escrow_order);
      if (!on) return send(res, 409, { ok: false, error: "escrow_closed" });
      if (on.status === "disputed") { const f = await finalize(o, "issue", null); return send(res, 200, { ok: true, tx: null, state: f ? f.state : o.state }); }
      if (Date.now() / 1000 >= on.release_at - 60) return send(res, 409, { ok: false, error: "dispute_window_closed" });
      const t = await X.userTx([X.ixOpenDispute(o.buyer_wallet, o.escrow_order)], o.buyer_wallet);
      await patchOrder(o.id, "paid", { pending_kind: "issue", pending_msg_hash: t.hash, pending_until: new Date(Date.now() + 150e3).toISOString() });
      return send(res, 200, { ok: true, tx: t.tx, sign_with: o.buyer_wallet, op: "issue" });
    }

    if (action === "report") { // v13 "⚠️ Report a problem": freeze the escrow on-chain (open_dispute) and hand the case to Sides
      await A.guard(req, "orders_report", 20, 60);
      const { u, o } = await mineOrder(req, b.id, { allowBlocked: true });
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if (!["paid", "issue"].includes(o.state)) return send(res, 409, { ok: false, error: "bad_state" });
      if (inFlight(o)) return send(res, 409, { ok: false, error: "already_submitted" });
      const reason = REPORT_REASONS.includes(b.reason) ? b.reason : null; if (!reason) return send(res, 400, { ok: false, error: "bad_reason" });
      const detail = A.text(b.detail, 0, 1000); if (detail === null) return send(res, 400, { ok: false, error: "bad_detail" });
      // Anti-abuse: after 2 complaints lost (Sides paid the seller in full) a new one still freezes the money, but it needs a photo
      // and is flagged for Sides as "repeat complainer" (see web/NOTAS-TECNICAS.md §v13).
      const lost = await lostComplaints(u.profile.id);
      const hasPhoto = !!(b.photo && String(b.photo).length > 100);
      if (lost >= LOST_LIMIT && !hasPhoto) return send(res, 400, { ok: false, error: "photo_required", lost });
      const on = await X.readOrder(o.escrow_order);
      if (!on) return send(res, 409, { ok: false, error: "escrow_closed" });
      if (on.status !== "disputed" && Date.now() / 1000 >= on.release_at - 60) return send(res, 409, { ok: false, error: "dispute_window_closed" });
      await A.limit("u:" + u.profile.id + ":reports", 6, 86400);
      const photo = await savePhoto(o.id, b.photo);
      await A.sb("order_claims?order_id=eq." + o.id + "&kind=eq.report", { method: "DELETE" }); // a report retried before it was confirmed
      await A.sb("order_claims", { method: "POST", body: { order_id: o.id, author_id: u.profile.id, role: "buyer", kind: "report", reason, body: detail || null, photo_path: photo } });
      const patch = { dispute_reason: reason, dispute_detail: detail || null, claim_flag: lost >= LOST_LIMIT ? "repeat_complainer" : null };
      if (on.status === "disputed") { // legacy "QR didn't work" already froze it: nothing to sign
        const u2 = await escalate(Object.assign({}, o, patch)); if (!u2) return send(res, 409, { ok: false, error: "bad_state" });
        await patchOrder(o.id, null, { claim_flag: patch.claim_flag });
        return send(res, 200, { ok: true, tx: null, state: "dispute" });
      }
      const t = await X.userTx([X.ixOpenDispute(o.buyer_wallet, o.escrow_order)], o.buyer_wallet);
      await patchOrder(o.id, "paid", Object.assign(patch, { pending_kind: "dispute", pending_msg_hash: t.hash, pending_until: new Date(Date.now() + 150e3).toISOString() }));
      return send(res, 200, { ok: true, tx: t.tx, sign_with: o.buyer_wallet, op: "report", flagged: lost >= LOST_LIMIT });
    }

    if (action === "evidence") { // v13: either side adds evidence to an open dispute; the seller has 72 h from the report
      await A.guard(req, "orders_evidence", 20, 60);
      const { u, o } = await mineOrder(req, b.id, { allowBlocked: true });
      if (o.state !== "dispute") return send(res, 409, { ok: false, error: "bad_state" });
      const role = o.buyer_id === u.profile.id ? "buyer" : "seller";
      const due = Date.parse(o.evidence_due || "") || (Date.parse(o.dispute_at) + EVIDENCE_MS);
      if (Date.now() > due) return send(res, 409, { ok: false, error: "evidence_window_closed" });
      const body = A.text(b.body, 0, 1000); if (body === null) return send(res, 400, { ok: false, error: "bad_body" });
      if (!body && !b.photo) return send(res, 400, { ok: false, error: "bad_body" });
      const prev = await A.sb("order_claims?order_id=eq." + o.id + "&author_id=eq." + u.profile.id + "&kind=eq.evidence&select=id&limit=6");
      if ((prev || []).length >= 5) return send(res, 429, { ok: false, error: "too_much_evidence" });
      const photo = await savePhoto(o.id, b.photo);
      await A.sb("order_claims", { method: "POST", body: { order_id: o.id, author_id: u.profile.id, role, kind: "evidence", body: body || null, photo_path: photo } });
      await chatSys("order:" + o.id, (role === "seller" ? "The seller" : "The buyer") + " added evidence for Dentro" + (photo ? " (with a photo)" : "") + (body ? ": " + body : ""));
      return send(res, 201, { ok: true });
    }

    if (action === "qr_open") { // v13: proof that the buyer had the QR (server time; client time for opens made offline)
      await A.guard(req, "orders_qr_open", 60, 60);
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      const list = Array.isArray(b.opens) ? b.opens.slice(0, 20) : [{ id: b.id, source: b.source, client_at: b.client_at }];
      await A.limit("u:" + profile.id + ":qr_open", 200, 3600);
      const ids = [...new Set(list.map(x => String(x && x.id || "")).filter(x => A.UUID.test(x)))];
      if (!ids.length) return send(res, 400, { ok: false, error: "bad_id" });
      const mine = (await A.sb("orders?id=in.(" + ids.join(",") + ")&buyer_id=eq." + profile.id + "&state=in.(paid,issue,dispute,released)&select=id")) || [];
      const okIds = new Set(mine.map(x => x.id)), ua = String(req.headers["user-agent"] || "").replace(/^(dentro:)+/i, "").slice(0, 160) || null;
      const rows = list.filter(x => x && okIds.has(String(x.id))).map(x => {
        const ca = Date.parse(x.client_at || ""); const cOk = Number.isFinite(ca) && ca > Date.now() - 30 * 864e5 && ca < Date.now() + 300e3;
        return { order_id: String(x.id), profile_id: profile.id, source: OPEN_SOURCES.includes(x.source) ? x.source : "view", client_at: cOk ? new Date(ca).toISOString() : null, ua };
      });
      if (rows.length) await A.sb("qr_opens", { method: "POST", body: rows });
      return send(res, 201, { ok: true, logged: rows.length });
    }

    if (action === "ticket_email") { // 5-dic flow A: the buyer sets / changes where Dentro transfers the ticket (until it is done)
      await A.guard(req, "orders_ticket_email", 30, 60);
      const { u, o } = await mineOrder(req, b.id);
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if (!["pending", ...PAIDST].includes(o.state)) return send(res, 409, { ok: false, error: "bad_state" });
      const F = require("./_flows"), email = F.normEmail(b.email); if (!email) return send(res, 400, { ok: false, error: "bad_email" });
      const l = await require("./_custody").custodyRow(o.listing_id);
      if (!l || l.custody_flow !== "platform") return send(res, 409, { ok: false, error: "not_a_platform_ticket" });
      const t = await F.setBuyerEmail(o, email, l);
      return send(res, 200, { ok: true, email, transfer: t ? { state: t.status, to: t.to_email } : null });
    }
    if (action === "cancel") {
      await A.guard(req, "orders_cancel", 20, 60);
      const { u, o } = await mineOrder(req, b.id);
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if (inFlight(o)) return send(res, 409, { ok: false, error: "already_submitted" });
      if (o.state === "offer" && o.pending_kind === "offer") { // 8-dic: the buyer didn't sign the offer
        let landed; try { landed = await paidOnChain(o); } catch (_) { return send(res, 503, { ok: false, error: "escrow_unavailable" }); }
        if (landed) { const f = await finalize(o, "offer", null); return send(res, 200, { ok: true, state: f ? f.state : "offer" }); }
        await patchOrder(o.id, "offer", { state: "expired", pending_kind: null, pending_msg_hash: null });
        return send(res, 200, { ok: true, state: "expired" });
      }
      if (o.state !== "pending") return send(res, 409, { ok: false, error: "bad_state" });
      // Audit 2026-12-03: the buyer already holds a transaction signed by Sides; if it reached Solana anyway, the purchase is paid.
      let landed; try { landed = await paidOnChain(o); } catch (_) { return send(res, 503, { ok: false, error: "escrow_unavailable" }); }
      if (landed) { const f = await finalize(o, "create", null); return send(res, 200, { ok: true, state: f ? f.state : "paid" }); }
      // While that transaction could still land (its blockhash lives ~1-2 min; we keep it until pending_until), the purchase
      // can't be submitted through Sides any more but the listing stays held; it is freed (after another on-chain check)
      // by the next buyer once pending_until has passed.
      const stillValid = o.pending_until && Date.parse(o.pending_until) > Date.now();
      const x = await patchOrder(o.id, "pending", stillValid ? { pending_kind: null, pending_msg_hash: null } : { state: "expired", pending_kind: null, pending_msg_hash: null, pending_until: null });
      if (!x) return send(res, 409, { ok: false, error: "bad_state" });
      // only if nobody else holds it: another buyer may be paying for it right now
      if (!stillValid) await A.sb("listings?id=eq." + o.listing_id + "&status=eq.reserved&or=(reserved_until.is.null,reserved_until.lt." + nowIso() + ")", { method: "PATCH", body: { status: "active", reserved_until: null } });
      return send(res, 200, { ok: true, state: "expired" });
    }
    send(res, 400, { ok: false, error: "bad_action" });
  } catch (e) { A.fail(res, e); }
};
module.exports.REASONS = REASONS;
module.exports.REPORT_REASONS = REPORT_REASONS;
module.exports.lostComplaints = lostComplaints;
module.exports.chatSys = chatSys;
module.exports.settleInFlight = settleInFlight;
module.exports.finishIfLanded = finishIfLanded;
module.exports.freeStale = freeStale;
module.exports.adoptDispute = adoptDispute;
