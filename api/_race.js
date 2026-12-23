// "The first who pays takes it" (15-dic-2026, issue #665, feedback 92b95f9f). Several buyers may open the payment of one
// listing at once; the first payment CONFIRMED on-chain wins. Dentro's server is the one that sends the buyer's signed
// transaction to Solana, so before sending it takes a lock on the listing (listings.paying_order/paying_until, schema_v30):
// only one payment per listing is on its way at a time. A buyer who comes second is told "sold" and their transaction is
// NEVER sent: nothing is charged. Safety net: unique index "one PAID order per listing" (schema_v30); a payment that still
// lands second (sent outside Dentro, lock failure) becomes state "refund_due": no ticket, the seller is not paid for it, and
// the buyer gets 100 % back (open_dispute signed by the buyer -> resolve_dispute(0) signed by the arbiter; the current
// program has no instruction for Dentro to refund an undisputed order alone).
// Without schema_v30 on() is false and everything works as before (the first who opens the payment reserves the listing).
const A = require("./_auth");
const X = require("./_chain");
const nowIso = () => new Date().toISOString();
const SAFETY_MS = 30e3; // the lock outlives the order's own deadline: by then its transaction can no longer land

let ON = null;
async function on() {
  if (ON !== null) return ON;
  try { await A.sb("listings?select=paying_order&limit=1"); ON = true; } catch (e) { if (e.message !== "db_error") return false; ON = false; }
  return ON;
}
async function chat(orderId, body) { try { await A.sb("chat_messages", { method: "POST", body: { room: "order:" + orderId, body: body.slice(0, 1000), kind: "sys" } }); } catch (_) {} }
// the buyer came second before anything was sent: the order closes, nothing was charged
async function lost(o, why) {
  const r = await A.sb("orders?id=eq." + o.id + "&state=eq.pending&select=id", { method: "PATCH", headers: { prefer: "return=representation" },
    body: { state: "expired", pending_kind: null, pending_msg_hash: null, pending_until: null, updated_at: nowIso(), race: { lost: true, charged: false, why, at: nowIso() } } });
  if (r && r[0]) await chat(o.id, why === "sold" ? "Someone else paid first · this ticket is sold · nothing was charged" : "This listing is no longer for sale · nothing was charged");
  return { status: 409, body: { ok: false, error: why === "sold" ? "listing_sold" : "listing_unavailable", charged: false } };
}
// An accept_offer sent for this listing whose result nobody saw (the node didn't answer): it may have sold it already.
// -> "sold" | "maybe" | null ; throws if the chain can't be read (then nobody pays)
async function acceptedOffer(listingId, exceptId) {
  const os = (await A.sb("orders?listing_id=eq." + listingId + "&state=eq.offer&id=neq." + exceptId + "&select=id,sigs,escrow_order")) || [];
  for (const x of os) {
    const s = (x.sigs || []).find(z => z.k === "offer_accept" && z.st === "sent"); if (!s) continue;
    const on = await X.readOrder(x.escrow_order);
    if (on && on.status !== "offer") { await require("./_offers").finishById(x.id).catch(() => null); return "sold"; }
    if (on && Date.now() - Date.parse(s.at) < 150e3) return "maybe";
  }
  return null;
}
// -> { ok: true } (this order may send its payment now) | { status, body } to answer the buyer
// Also taken to accept an offer (o = the offer's order): a purchase and an acceptance can never be on their way at once.
async function lock(o, minMs) {
  const L = ((await A.sb("listings?id=eq." + o.listing_id + "&select=id,status,paying_order,paying_until")) || [])[0];
  if (!L || L.status === "sold") return lost(o, "sold");
  if (!["active", "reserved"].includes(L.status)) return lost(o, "gone");
  const won = ((await A.sb("orders?listing_id=eq." + o.listing_id + "&state=in.(paid,issue,dispute,released)&select=id&limit=1")) || [])[0];
  if (won) return lost(o, "sold");
  const acc = await acceptedOffer(o.listing_id, o.id);
  if (acc === "sold") return lost(o, "sold");
  if (acc) return { status: 409, body: { ok: false, error: "someone_paying", retry_after: 10 } };
  const until = new Date(Math.max(Date.now() + (minMs || 60e3), Date.parse(o.pending_until || 0) + SAFETY_MS)).toISOString();
  const got = await A.sb("listings?id=eq." + o.listing_id + "&status=in.(active,reserved)&or=(paying_order.is.null,paying_until.lt." + nowIso() + ",paying_order.eq." + o.id + ")&select=id",
    { method: "PATCH", headers: { prefer: "return=representation" }, body: { paying_order: o.id, paying_until: until } });
  if (got && got.length) return { ok: true };
  const L2 = ((await A.sb("listings?id=eq." + o.listing_id + "&select=status,paying_until")) || [])[0];
  if (!L2 || L2.status === "sold") return lost(o, "sold");
  if (!["active", "reserved"].includes(L2.status)) return lost(o, "gone");
  const wait = Math.max(2, Math.min(10, Math.ceil((Date.parse(L2.paying_until || 0) - Date.now()) / 1000)));
  return { status: 409, body: { ok: false, error: "someone_paying", retry_after: wait } };
}
// the payment of this order failed / expired: the next buyer may pay (never throws)
async function release(o) {
  try { await A.sb("listings?id=eq." + o.listing_id + "&paying_order=eq." + o.id, { method: "PATCH", body: { paying_order: null, paying_until: null } }); } catch (_) {}
}
// the payment landed but another order of the listing is already paid (or why = "gone": the listing was taken down): keep the money
// safe, no ticket, refund to the buyer
async function paidSecond(o, sig, base, why) {
  const sigs = (base && base.sigs) || o.sigs || [];
  const r = await A.sb("orders?id=eq." + o.id + "&state=in.(pending,expired,offer)&select=*", { method: "PATCH", headers: { prefer: "return=representation" },
    body: { state: "refund_due", pending_kind: null, pending_msg_hash: null, pending_until: null, sigs, tx_sig: sig || o.tx_sig || null, paid_at: nowIso(), updated_at: nowIso(),
      race: { lost: true, charged: true, refund: "buyer", why: why || "sold", at: nowIso() } } });
  const u = r && r[0];
  if (u) {
    await chat(o.id, (why === "gone" ? "The seller took the listing down" : "Someone else paid first") + " · your money is safe in the escrow and comes back to you in full · open the order and tap \"Get my money back\"");
    await require("./_inbox").notify(o.buyer_id, "info", why === "gone" ? "Listing taken down · get your money back" : "Paid after someone else · get your money back", "Your payment is safe in the escrow. Open the order and tap \"Get my money back\".", "#orders/" + o.id, "race:" + o.id).catch(() => null);
  }
  return u || null;
}
// the buyer's open_dispute confirmed: the arbiter gives 100 % back (no fees). Without the arbiter key -> pending for the arbiter.
async function refund(o, base) {
  const done = st => A.sb("orders?id=eq." + o.id + "&state=eq.refund_due&select=*", { method: "PATCH", headers: { prefer: "return=representation" }, body: Object.assign({}, base || {}, st, { updated_at: nowIso() }) }).then(r => r && r[0] || null);
  let sig = null, st = null, err = null;
  try {
    const on = await X.readOrder(o.escrow_order);
    if (!on) err = "escrow_closed";
    else {
      const cfg = await X.config(), arb = X.key("SIDES_ARBITER_KEY");
      const full = Object.assign({}, o, { mint: on.mint, treasury: on.treasury, rent_payer: on.rent_payer });
      sig = await X.serverTx([...await X.ixAtas(cfg.operator, on.mint, [o.seller_wallet, o.buyer_wallet]), X.ixSettle(cfg, "resolve_dispute", arb.publicKey, full, X.bpsArg(0))], [arb]);
      st = await X.waitSig(sig, 15000);
    }
  } catch (e) { err = e.message || "arbiter_failed"; }
  if (st === "confirmed") {
    const sigs = ((base && base.sigs) || o.sigs || []).concat([{ k: "refund", sig, st: "confirmed", at: nowIso() }]);
    const u = await done({ state: "refunded", closed_at: nowIso(), sigs, resolution: { to: "buyer", pct: 0, by: "Dentro", reason: "paid_second", at: nowIso(), sig } });
    const held = u && await require("./_escrow_sweep").noteHeld(u, sig);
    if (u && !held) await chat(o.id, "Refunded · 100 % back to your wallet, no fees");
    return u;
  }
  const u = await done({ race: Object.assign({}, o.race || {}, { refund: "arbiter", error: err || st || "pending", at: nowIso() }) });
  if (u) await chat(o.id, "Your money is frozen in the escrow for you · Dentro sends it back · if not within 30 days, the escrow refunds you automatically");
  return u;
}
// a closed order that lost the race: did its payment land anyway (sent outside Dentro)? -> refund_due
async function recheck(o) {
  if (o.state !== "expired" || !o.race || !o.race.lost || o.race.charged || !o.escrow_order) return o;
  const on = await X.readOrder(o.escrow_order).catch(() => null);
  if (!on || on.buyer.toBase58() !== o.buyer_wallet) return o;
  return (await paidSecond(o, null)) || o;
}
module.exports = { on, lock, release, lost, paidSecond, refund, recheck };
