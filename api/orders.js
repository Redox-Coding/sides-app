// /api/orders · purchases with the Sides escrow on Solana DEVNET (test money only).
// GET                          -> your orders (as buyer and seller)
// GET ?id=<uuid>               -> one order (+ the QR image for the buyer once paid; finishes confirmations in flight)
// POST {listing_id}            -> reserve the listing, create the order, return a devnet tx for the buyer to sign
// POST ?action=submit {id,tx}  -> send the transaction the user signed (must be exactly the one we built)
// POST ?action=prepare {id,op:"confirm"|"dispute",reason?,detail?} -> tx for "it worked" / "ask Sides to step in"
// POST ?action=issue {id}      -> buyer: "the QR didn't work" -> devnet tx (open_dispute) that freezes the escrow on-chain,
//                                 then the order chat opens (sign it and send it with ?action=submit, like the payment)
// POST ?action=cancel {id}     -> buyer abandons an unpaid order (listing goes back on sale)
// GET  ?action=sweep[&dry=1]   -> escrow executor (Vercel Cron, Authorization: Bearer CRON_SECRET): runs the on-chain exits
//                                 whose deadline passed (auto release / refunds) and syncs Supabase. See api/_escrow_sweep.js
const { send } = require("./_helius");
const A = require("./_auth");
const C = require("./_catalog");
const X = require("./_chain");
const OCOLS = "id,order_seq,listing_id,buyer_id,seller_id,price_usdc,currency,price_fiat,fee_buyer_usdc,fee_seller_usdc,state,tx_sig,created_at,updated_at,event_id,network,buyer_wallet,seller_wallet,escrow_order,pending_kind,pending_msg_hash,pending_until,paid_at,issue_at,dispute_at,dispute_reason,dispute_detail,resolution,closed_at,sigs";
const LCOLS = "id,event_id,kind,side_id,tier,price_usdc,currency,price_fiat,custody,note,qr_path,status";
const G = require("./_coingecko");
const QR_FAILED = "QR didn't work";
const REASONS = ["QR rejected at the door", "Seller isn't answering", "Ticket was already used", "Wrong event or ticket type", "Other"];
const nowIso = () => new Date().toISOString();
const r2 = n => Math.floor(n * 100 + 1e-9) / 100;

async function chatSys(room, body, kind) { try { await A.sb("chat_messages", { method: "POST", body: { room, body: body.slice(0, 1000), kind: kind || "sys" } }); } catch (_) {} }
async function getOrder(id) { const o = await A.sb("orders?id=eq." + id + "&select=" + OCOLS + "&limit=1"); return o && o[0] || null; }
async function patchOrder(id, expectState, body) {
  const out = await A.sb("orders?id=eq." + id + (expectState ? "&state=in.(" + [].concat(expectState).join(",") + ")" : "") + "&select=" + OCOLS, { method: "PATCH", body: Object.assign({ updated_at: nowIso() }, body), headers: { prefer: "return=representation" } });
  return out && out[0] || null;
}
// Called once a user transaction is confirmed on devnet.
async function finalize(o, kind, sig) {
  const sigs = (o.sigs || []).map(s => s.sig === sig ? Object.assign({}, s, { st: "confirmed" }) : s);
  const base = { pending_kind: null, pending_msg_hash: null, pending_until: null, sigs };
  const room = "order:" + o.id;
  if (kind === "create") {
    const u = await patchOrder(o.id, "pending", Object.assign(base, { state: "paid", paid_at: nowIso(), tx_sig: sig }));
    await A.sb("listings?id=eq." + o.listing_id, { method: "PATCH", body: { status: "sold", reserved_until: null, updated_at: nowIso() } });
    if (u) await chatSys(room, "Paid · " + o.price_usdc + " test USDC locked in the escrow (devnet). QR unlocked for the buyer.");
    return u;
  }
  if (kind === "confirm") {
    const u = await patchOrder(o.id, ["paid", "issue", "dispute"], Object.assign(base, { state: "released", closed_at: nowIso(), resolution: o.state === "dispute" ? { to: "seller", pct: 100, by: "buyer", at: nowIso() } : o.resolution }));
    if (u) await chatSys(room, o.state === "paid" ? "Buyer confirmed it worked · seller paid" : "Marked as solved · seller paid");
    return u;
  }
  if (kind === "dispute") return escalate(o, base);
  if (kind === "issue") {
    // The open_dispute instruction is confirmed: the escrow is frozen on-chain. Nobody can release it to the seller after
    // the event any more; only the buyer ("it works now"), the seller (full refund) or the Sides arbiter can move it.
    const u = await patchOrder(o.id, "paid", Object.assign(base, { state: "issue", issue_at: nowIso(), dispute_reason: QR_FAILED }));
    if (u) await chatSys(room, "Chat opened · the buyer says the QR didn't work · the payment is frozen on-chain: the seller can't be paid until you sort it out here or Sides decides");
    return u;
  }
  return o;
}
// Buyer asks Sides to step in. Also used without a transaction when "QR didn't work" already froze the escrow on-chain.
async function escalate(o, base) {
  const room = "order:" + o.id;
  const u = await patchOrder(o.id, ["paid", "issue"], Object.assign(base || {}, { state: "dispute", dispute_at: nowIso() }, base ? {} : { dispute_reason: o.dispute_reason, dispute_detail: o.dispute_detail }));
  if (!u) return u; // already finalized by a parallel request (submit + order polling both confirm the same signature)
  await chatSys(room, "Buyer asked Sides to step in · " + (o.dispute_reason || "Other") + (o.dispute_detail ? " — " + o.dispute_detail : ""));
  await chatSys(room, "Hi both, Sides here. The payment is frozen in the escrow and we'll answer within 72 h. If we haven't decided within 30 days of the freeze, the buyer gets a full refund on-chain.", "sides");
  return u;
}
// Finishes a transaction that was still confirming when the user left.
async function settleInFlight(o) {
  const s = (o.sigs || []).filter(x => x.st === "sent").pop();
  if (!s || !o.pending_kind) return o;
  const st = await X.sigStatus(s.sig).catch(() => "pending");
  if (st === "confirmed") return (await finalize(o, s.k, s.sig)) || await getOrder(o.id);
  if (st === "failed" || (o.pending_until && Date.parse(o.pending_until) < Date.now() - 120e3)) {
    const sigs = o.sigs.map(x => x.sig === s.sig ? Object.assign({}, x, { st: st === "failed" ? "failed" : "dropped" }) : x);
    return (await patchOrder(o.id, null, { sigs, pending_kind: null, pending_msg_hash: null, pending_until: null, state: o.pending_kind === "create" ? "expired" : o.state })) || o;
  }
  return o;
}
function view(o, me, l, other, st, extra) {
  const role = o.buyer_id === me.id ? "buyer" : "seller";
  const v = { id: o.id, role, state: o.state, price: +o.price_usdc, currency: o.currency || null, price_fiat: o.price_fiat === null || o.price_fiat === undefined ? null : +o.price_fiat, fee_buyer: +o.fee_buyer_usdc, fee_seller: +o.fee_seller_usdc, created_at: o.created_at, paid_at: o.paid_at,
    network: o.network, tx_sig: o.tx_sig, escrow_order: o.escrow_order, issue_at: o.issue_at, dispute_at: o.dispute_at, dispute_reason: o.dispute_reason, dispute_detail: o.dispute_detail,
    resolution: o.resolution, closed_at: o.closed_at, confirming: !!(o.pending_kind && (o.sigs || []).some(x => x.st === "sent")),
    sigs: (o.sigs || []).filter(x => x.st === "confirmed").map(x => ({ k: x.k, sig: x.sig, url: X.explorer(x.sig) })),
    listing: l ? { id: l.id, event_id: l.event_id, kind: l.kind, side_id: l.side_id, tier: l.tier, note: l.note, custody: l.custody } : null,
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
      return send(res, 200, await S.sweep({ dry: A.q(req, "dry") === "1" }));
    }
    if (req.method === "GET") {
      await A.guard(req, "orders_get", 300, 60);
      const id = A.q(req, "id");
      if (id) {
        const { u, o: o0 } = await mineOrder(req, id, { allowBlocked: true });
        const o = await settleInFlight(o0);
        const l = (await A.sb("listings?id=eq." + o.listing_id + "&select=" + LCOLS))[0];
        const otherId = o.buyer_id === u.profile.id ? o.seller_id : o.buyer_id;
        const other = (await A.sb("profiles?id=eq." + otherId + "&select=id,display_name,created_at"))[0];
        const st = (await A.statsFor([otherId]))[otherId];
        const extra = {};
        const isBuyer = o.buyer_id === u.profile.id;
        if (A.q(req, "qr") && l && l.qr_path && ((isBuyer && ["paid", "issue", "dispute", "released"].includes(o.state)) || !isBuyer)) extra.qr = await loadQr(l.qr_path);
        const rv = await A.sb("reviews?order_id=eq." + o.id + "&reviewer_id=eq." + u.profile.id + "&select=thumbs");
        extra.rated = rv && rv[0] ? rv[0].thumbs : null;
        return send(res, 200, { ok: true, order: view(o, u.profile, l, other, st, extra) });
      }
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      const rows = await A.sb("orders?or=(buyer_id.eq." + profile.id + ",seller_id.eq." + profile.id + ")&state=in.(paid,issue,dispute,released,refunded,pending)&select=" + OCOLS + "&order=created_at.desc&limit=200");
      const os = [];
      for (let o of rows || []) {
        if (o.state === "pending" && o.buyer_id !== profile.id) continue;
        if (o.pending_kind && (o.sigs || []).some(x => x.st === "sent")) o = await settleInFlight(o);
        if (o.state === "pending" && o.pending_until && Date.parse(o.pending_until) < Date.now()) continue;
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
      const lid = String(b.listing_id || "");
      if (!A.UUID.test(lid)) return send(res, 400, { ok: false, error: "bad_listing" });
      const l = (await A.sb("listings?id=eq." + lid + "&select=" + LCOLS + ",seller_id,payout_wallet,reserved_until,seller:profiles(id,display_name,blocked_at,solana_address)"))[0];
      if (!l || l.status === "removed" || l.status === "sold") return send(res, 404, { ok: false, error: "listing_unavailable" });
      if (l.seller_id === profile.id) return send(res, 400, { ok: false, error: "own_listing" });
      if (!l.seller || l.seller.blocked_at) return send(res, 404, { ok: false, error: "listing_unavailable" });
      if (l.kind === "transfer" && l.custody !== "held") return send(res, 409, { ok: false, error: "ticket_not_in_custody" });
      if (l.kind === "qr" && !l.qr_path) return send(res, 409, { ok: false, error: "listing_unavailable" });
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
      const total = price + r2(price * cfg.buyerFeeBps / 10000);
      const bal = await X.balances(buyerW);
      if (bal.usdc + 1e-9 < total) return send(res, 402, { ok: false, error: "insufficient_funds", need: total, have: bal.usdc });
      const pend = await A.sb("orders?buyer_id=eq." + profile.id + "&state=eq.pending&pending_until=gt." + nowIso() + "&select=id&limit=4");
      if ((pend || []).length >= 3) return send(res, 429, { ok: false, error: "too_many_pending" });
      await A.sb("orders?listing_id=eq." + lid + "&state=eq.pending&pending_until=lt." + nowIso(), { method: "PATCH", body: { state: "expired", pending_kind: null, updated_at: nowIso() } });
      const until = new Date(Date.now() + 150e3).toISOString();
      let o;
      try {
        o = (await A.sb("orders?select=" + OCOLS, { method: "POST", headers: { prefer: "return=representation" }, body: { listing_id: lid, buyer_id: profile.id, seller_id: l.seller_id, price_usdc: price, currency: l.currency || null, price_fiat: l.currency ? +l.price_fiat : null, usdc_rate: rate,
          fee_buyer_usdc: r2(price * cfg.buyerFeeBps / 10000), fee_seller_usdc: r2(price * cfg.sellerFeeBps / 10000), state: "pending", event_id: l.event_id, network: "devnet",
          buyer_wallet: buyerW, seller_wallet: sellerW, pending_kind: "create", pending_until: until } }))[0];
      } catch (er) { if (er.code === 409) return send(res, 409, { ok: false, error: "listing_unavailable" }); throw er; }
      await A.sb("listings?id=eq." + lid, { method: "PATCH", body: { status: "reserved", reserved_until: until } });
      const end = Math.floor(Date.parse(e.end) / 1000);
      const { order, ix } = X.ixCreateOrder(cfg, buyerW, o.order_seq, sellerW, X.units(price), end, end);
      const t = await X.userTx([ix, X.ixMarkDelivered(cfg, order)], buyerW);
      await patchOrder(o.id, "pending", { escrow_order: order.toBase58(), pending_msg_hash: t.hash });
      return send(res, 201, { ok: true, order: { id: o.id, state: "pending", price, fee_buyer: +o.fee_buyer_usdc, total, currency: l.currency || null, price_fiat: l.currency ? +l.price_fiat : null, network: "devnet", escrow_order: order.toBase58(), expires_at: until }, tx: t.tx, sign_with: buyerW });
    }

    if (action === "submit") {
      await A.guard(req, "orders_submit", 30, 60);
      const { u, o } = await mineOrder(req, b.id);
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if (!o.pending_kind || !o.pending_msg_hash) return send(res, 409, { ok: false, error: "nothing_to_submit" });
      if ((o.sigs || []).some(x => x.st === "sent")) return send(res, 409, { ok: false, error: "already_submitted" });
      if (!o.pending_until || Date.parse(o.pending_until) < Date.now()) return send(res, 409, { ok: false, error: "tx_expired" });
      let sig;
      try { sig = await X.submitUserTx(b.tx, o.pending_msg_hash, o.buyer_wallet); }
      catch (er) { if (er.code === 400 && o.pending_kind !== "create" && ["tx_expired", "tx_failed", "insufficient_funds"].includes(er.message)) await patchOrder(o.id, null, { pending_kind: null, pending_msg_hash: null, pending_until: null }); throw er; }
      const kind = o.pending_kind;
      const o2 = await patchOrder(o.id, null, { sigs: (o.sigs || []).concat([{ k: kind, sig, st: "sent", at: nowIso() }]) });
      const st = await X.waitSig(sig, 18000);
      if (st === "confirmed") { const f = await finalize(o2, kind, sig); return send(res, 200, { ok: true, state: f ? f.state : o2.state, sig, url: X.explorer(sig) }); }
      if (st === "failed") { await settleInFlight(o2); return send(res, 400, { ok: false, error: "tx_failed", sig, url: X.explorer(sig) }); }
      return send(res, 202, { ok: true, state: "confirming", sig, url: X.explorer(sig) });
    }

    if (action === "prepare") {
      await A.guard(req, "orders_prepare", 30, 60);
      const { u, o } = await mineOrder(req, b.id);
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if ((o.sigs || []).some(x => x.st === "sent")) return send(res, 409, { ok: false, error: "already_submitted" });
      const op = b.op;
      const on = await X.readOrder(o.escrow_order);
      if (!on) return send(res, 409, { ok: false, error: "escrow_closed" });
      const cfg = await X.config();
      const full = Object.assign({}, o, { mint: on.mint, treasury: on.treasury, rent_payer: on.rent_payer });
      let ixs, patch = {};
      if (op === "confirm") {
        if (!["paid", "issue", "dispute"].includes(o.state)) return send(res, 409, { ok: false, error: "bad_state" });
        ixs = [X.ixAta(cfg, o.seller_wallet), X.ixSettle(cfg, "confirm_received", o.buyer_wallet, full)];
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
      } else return send(res, 400, { ok: false, error: "bad_op" });
      const t = await X.userTx(ixs, o.buyer_wallet);
      await patchOrder(o.id, null, Object.assign(patch, { pending_kind: op, pending_msg_hash: t.hash, pending_until: new Date(Date.now() + 150e3).toISOString() }));
      return send(res, 200, { ok: true, tx: t.tx, sign_with: o.buyer_wallet, op });
    }

    if (action === "issue") { // "QR didn't work": freeze the escrow on-chain (open_dispute), then talk in the chat
      await A.guard(req, "orders_issue", 20, 60);
      const { u, o } = await mineOrder(req, b.id);
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if (o.state !== "paid") return send(res, 409, { ok: false, error: "bad_state" });
      if ((o.sigs || []).some(x => x.st === "sent")) return send(res, 409, { ok: false, error: "already_submitted" });
      const on = await X.readOrder(o.escrow_order);
      if (!on) return send(res, 409, { ok: false, error: "escrow_closed" });
      if (on.status === "disputed") { const f = await finalize(o, "issue", null); return send(res, 200, { ok: true, tx: null, state: f ? f.state : o.state }); }
      if (Date.now() / 1000 >= on.release_at - 60) return send(res, 409, { ok: false, error: "dispute_window_closed" });
      const t = await X.userTx([X.ixOpenDispute(o.buyer_wallet, o.escrow_order)], o.buyer_wallet);
      await patchOrder(o.id, "paid", { pending_kind: "issue", pending_msg_hash: t.hash, pending_until: new Date(Date.now() + 150e3).toISOString() });
      return send(res, 200, { ok: true, tx: t.tx, sign_with: o.buyer_wallet, op: "issue" });
    }

    if (action === "cancel") {
      await A.guard(req, "orders_cancel", 20, 60);
      const { u, o } = await mineOrder(req, b.id);
      if (o.buyer_id !== u.profile.id) return send(res, 403, { ok: false, error: "forbidden" });
      if ((o.sigs || []).some(x => x.st === "sent")) return send(res, 409, { ok: false, error: "already_submitted" });
      const x = await patchOrder(o.id, "pending", { state: "expired", pending_kind: null, pending_msg_hash: null, pending_until: null });
      if (!x) return send(res, 409, { ok: false, error: "bad_state" });
      await A.sb("listings?id=eq." + o.listing_id + "&status=eq.reserved", { method: "PATCH", body: { status: "active", reserved_until: null } });
      return send(res, 200, { ok: true, state: "expired" });
    }
    send(res, 400, { ok: false, error: "bad_action" });
  } catch (e) { A.fail(res, e); }
};
module.exports.REASONS = REASONS;
module.exports.chatSys = chatSys;
