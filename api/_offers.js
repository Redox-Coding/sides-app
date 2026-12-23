// 8-dic (Redox, feedback 280de1d2) Offers with the money locked in the escrow, like OpenSea or any marketplace.
// On with SIDES_INBOX=1 on the test app; the main app also needs SIDES_OFFERS=1 (api/_net.js). The contract has them in both builds
// (programa/README.md §Ofertas).
//   make     the buyer offers: an order is created on-chain with the offer price + buyer fee locked in its vault (create_offer,
//            signed by the buyer like a purchase). 9-dic (Redox): the $0.05 network charge is locked in the same vault and only
//            charged if the seller accepts (accept_offer moves it to the treasury); otherwise it comes back with the rest.
//            The seller is told in the bell.
//   accept   the seller accepts: the operator runs accept_offer (+ lock_bond if the listing has collateral) and the offer is now
//            a normal paid order: listing sold, ticket to the buyer, seller paid 24 h after the event unless the buyer complains.
//            Every other pending offer on that listing is refunded at once.
//   decline / withdraw / expiry (24 h) / listing sold or removed: cancel_offer gives the buyer EVERYTHING back (price + buyer fee).
// DB (schema_v22_offers_escrow.sql, test DB only): orders.state 'offer' while it waits (outside the one-live-order-per-listing
// index, so many people can offer on the same listing); offers.order_id / expires_at link the offer to its order.
const A = require("./_auth");
const C = require("./_catalog");
const X = require("./_chain");
const NET = require("./_net");
const I = () => require("./_inbox");
const nowIso = () => new Date().toISOString();
const r2 = n => Math.round(n * 100) / 100;
const usd = n => { const x = Math.round(+n * 1000) / 1000; return "$" + (Number.isInteger(x) ? String(x) : x.toFixed(Math.round(x * 1000) % 10 ? 3 : 2)); }; // $9 · $10.90 · $9.225
const H = 36e5;
// 9-dic (Redox, feedback 03ff076d): notifications say the minimum in one line ("Diego A. offers $250 · General Admission");
// the details go in the body, shown when the notification is opened. Short name: the ticket tier, or the side event + "QR".
const shortItem = l => { const s = String(C.itemName(l) || "Listing").split(" · ")[0]; return l && l.kind === "qr" ? s + " QR" : s; };
// how long an offer waits for the seller (24 h; SIDES_OFFER_TTL_S only to test the expiry, 60 s .. 7 days)
const TTL = () => { const s = Number(process.env.SIDES_OFFER_TTL_S); return Number.isFinite(s) && s >= 60 && s <= 7 * 86400 ? Math.floor(s) : 86400; };
const on = () => NET.net().offers; // new offers and acceptances
const live = () => { const n = NET.net(); return n.inbox && n.escrow; }; // offers already made always settle, also after switching offers off
const LCOLS = "id,seller_id,status,price_usdc,currency,price_fiat,event_id,kind,side_id,tier,collateral_usdc,reserved_until,payout_wallet,custody,qr_path";
const OFCOLS = "id,listing_id,buyer_id,seller_id,amount_usdc,status,created_at,decided_at,order_id,expires_at";
const OCOLS = "id,order_seq,listing_id,buyer_id,seller_id,price_usdc,fee_buyer_usdc,fee_seller_usdc,fee_network_usdc,state,tx_sig,sigs,escrow_order,buyer_wallet,seller_wallet,pending_kind,pending_until,release_at,event_id" + (NET.net().collateral ? ",collateral" : "");
const one = async q => ((await A.sb(q)) || [])[0] || null;
const listing = id => one("listings?id=eq." + id + "&select=" + LCOLS);
const orderRow = id => one("orders?id=eq." + id + "&select=" + OCOLS);
async function patch(q, body) { const r = await A.sb(q, { method: "PATCH", body, headers: { prefer: "return=representation" } }); return (r || [])[0] || null; }
// Dentro pays to open a USDC account that doesn't exist. Closing it on purpose and asking again would drain that money: few per wallet and day.
async function opensAccounts(ixs, wallet) { if (!ixs.length) return ixs; await A.limit("ata:" + wallet, 2, 86400); await A.limit("ata:all", 300, 86400); return ixs; }
const total = o => Math.round(((+o.price_usdc || 0) + (+o.fee_buyer_usdc || 0) + (+o.fee_network_usdc || 0)) * 1e6) / 1e6; // what the escrow holds while it's an offer (6 decimals; 9-dic: + network charge)
async function chatSys(room, body) { try { await A.sb("chat_messages", { method: "POST", body: { room, body: body.slice(0, 1000), kind: "sys" } }); } catch (_) {} }

// ---------------------------------------------------------------- the buyer makes an offer -> transaction to sign
async function make(profile, id, amount, ticketEmailIn) {
  if (!I().on()) throw A.err("not_found", 404);
  if (!on()) throw A.err("offers_unavailable", 404);
  if (!A.UUID.test(String(id || ""))) throw A.err("bad_id", 400);
  const a = r2(Number(amount)); if (!Number.isFinite(a) || a < 1) throw A.err("bad_amount", 400);
  const l = await one("listings?id=eq." + id + "&select=" + LCOLS + ",seller:profiles!listings_seller_id_fkey(id,display_name,blocked_at)");
  if (!l || !l.seller || l.seller.blocked_at) throw A.err("listing_unavailable", 409);
  // 14-dic (feedback ef28b5bb): a checkout that never landed stays "reserved" after pending_until.
  // The market still shows it, but an offer required status active and died. A purchase already frees it
  // after an on-chain check (api/orders.js). Do the same here. Never free a payment that did land.
  if (l.status === "reserved" && !(l.reserved_until && Date.parse(l.reserved_until) > Date.now())) {
    let landed; // 22-dic: same check as a purchase, and it records the sale (it stayed pending with nobody to finish it)
    try { landed = await require("./orders").freeStale(id); } catch (_) { throw A.err("escrow_unavailable", 503); }
    if (landed) throw A.err("listing_unavailable", 409);
    await A.sb("listings?id=eq." + id + "&status=eq.reserved", { method: "PATCH", body: { status: "active", reserved_until: null, updated_at: nowIso() } });
    l.status = "active"; l.reserved_until = null;
  }
  if (l.status === "reserved") throw A.err("listing_reserved", 409); // someone is paying right now: it isn't gone, try again later
  if (l.status !== "active") throw A.err("listing_unavailable", 409);
  if (l.seller_id === profile.id) throw A.err("own_listing", 409);
  if (l.kind === "transfer" && l.custody !== "held") throw A.err("listing_unavailable", 409);
  if (l.kind === "transfer" && ((await one("listings?id=eq." + id + "&select=draft").catch(() => null)) || {}).draft) throw A.err("listing_unavailable", 409); // 10-dic draft (ticket first)
  if (l.kind === "qr" && !l.qr_path) throw A.err("listing_unavailable", 409);
  const price = +l.price_usdc;
  if (a >= price) throw A.err("offer_at_price", 409);
  if (a < r2(price / 2)) throw A.err("offer_too_low", 409);
  if (+l.collateral_usdc > 0 && a < +l.collateral_usdc) throw A.err("offer_under_collateral", 409);
  // flow A (ticket transferred inside Luma…): the buyer's email is needed now, as at checkout
  let ticketEmail = null;
  if (l.kind === "transfer") {
    const fl = await one("listings?id=eq." + id + "&select=custody_flow").catch(() => null);
    if (fl && fl.custody_flow === "platform") { ticketEmail = require("./_flows").normEmail(ticketEmailIn); if (!ticketEmail) throw A.err("ticket_email_needed", 400); }
  }
  if (await one("offers?listing_id=eq." + id + "&buyer_id=eq." + profile.id + "&status=eq.pending&select=id")) throw A.err("offer_pending", 409);
  if (await one("orders?listing_id=eq." + id + "&buyer_id=eq." + profile.id + "&state=eq.offer&pending_kind=eq.offer&pending_until=gt." + nowIso() + "&select=id")) throw A.err("offer_pending", 409);
  await A.limit("u:" + profile.id + ":offers", 20, 3600);
  if (!C.ev(l.event_id)) throw A.err("listing_unavailable", 409);
  const buyerW = profile.solana_address, sellerW = l.payout_wallet;
  if (!buyerW || !X.isAddr(buyerW)) throw A.err("no_wallet", 409);
  if (!sellerW || !X.isAddr(sellerW) || sellerW === buyerW) throw A.err("listing_unavailable", 409);
  const cfg = await X.config(); if (cfg.paused) throw A.err("payments_paused", 503);
  const feeOf = bps => Number(X.units(a) * BigInt(bps) / 10000n) / 1e6;
  const n = X.net(), feeN = n.networkFee || 0;
  const feeB = feeOf(cfg.buyerFeeBps), feeS = feeOf(cfg.sellerFeeBps), tot = Math.round((a + feeB + feeN) * 1e6) / 1e6;
  if (n.maxOrder > 0 && a > n.maxOrder) throw Object.assign(A.err("over_order_limit", 409), { max: n.maxOrder });
  const bal = await X.balances(buyerW);
  if (bal.usdc + 1e-9 < tot) { const e = A.err("insufficient_funds", 402); e.need = tot; e.have = bal.usdc; throw e; }
  const now = Math.floor(Date.now() / 1000), end = Math.floor(C.refEnd(l.event_id, l.kind, l.side_id) / 1000);
  if (!(end > now + 120)) throw A.err("listing_unavailable", 409);
  const expires = Math.min(now + TTL(), end - 30); // 22-dic: never past the event (the contract refuses it)
  const releaseIso = new Date((end + cfg.releaseDelay) * 1000).toISOString();
  const o = (await A.sb("orders?select=" + OCOLS, { method: "POST", headers: { prefer: "return=representation" }, body: Object.assign({ listing_id: id, buyer_id: profile.id, seller_id: l.seller_id,
    price_usdc: a, currency: null, price_fiat: null, fee_buyer_usdc: feeB, fee_network_usdc: feeN, fee_seller_usdc: feeS, state: "offer", event_id: l.event_id, network: n.network,
    buyer_wallet: buyerW, seller_wallet: sellerW, pending_kind: "offer", pending_until: new Date(Date.now() + 150e3).toISOString(), release_at: releaseIso }, ticketEmail ? { ticket_email: ticketEmail } : {}, n.collateral && +l.collateral_usdc > 0 ? { collateral: { state: "expected", usdc: +l.collateral_usdc } } : {}) }))[0]; // 22-dic: what the buyer was shown
  const { order, ix } = X.ixCreateOffer(cfg, buyerW, o.order_seq, sellerW, X.units(a), end, expires);
  const t = await X.userTx([ix].concat(feeN > 0 ? [X.ixOfferHold(cfg, buyerW, order, X.units(feeN))] : []), buyerW);
  await patch("orders?id=eq." + o.id + "&select=id", { escrow_order: order.toBase58(), pending_msg_hash: t.hash, updated_at: nowIso() });
  return { offer: { amount: a, fee_buyer: feeB, fee_network: feeN, total: tot, expires_at: new Date(expires * 1000).toISOString() }, order: { id: o.id, total: tot, escrow_order: order.toBase58() }, tx: t.tx, sign_with: buyerW };
}

// ---------------------------------------------------------------- the offer's money landed on-chain (orders.finalize "offer")
async function confirmed(o, sig, base) {
  const onc = await X.readOrder(o.escrow_order).catch(() => null);
  const exp = onc && onc.offer_expires_at ? new Date(onc.offer_expires_at * 1000).toISOString() : new Date(Date.now() + TTL() * 1000).toISOString();
  const u = await patch("orders?id=eq." + o.id + "&state=eq.offer&select=" + OCOLS, Object.assign({}, base || {}, { tx_sig: sig || o.tx_sig || null, updated_at: nowIso() }));
  if (!u) return null;
  if (await one("offers?order_id=eq." + o.id + "&select=id")) return u; // already recorded (submit and polling both confirm)
  let off = null;
  try { off = (await A.sb("offers?select=" + OFCOLS, { method: "POST", headers: { prefer: "return=representation" }, body: { listing_id: o.listing_id, buyer_id: o.buyer_id, seller_id: o.seller_id, amount_usdc: +o.price_usdc, order_id: o.id, expires_at: exp } }))[0]; }
  catch (_) { off = null; }
  const l = await listing(o.listing_id);
  if (!off) { // could not record it (another pending offer of the same buyer): give the money back at once
    await refundOrder(u, "closed", "duplicate").catch(() => null); return u;
  }
  if (!l || l.status !== "active") { await refund(off, "closed", l ? "sold" : "gone").catch(() => null); return u; }
  const buyer = await one("profiles?id=eq." + o.buyer_id + "&select=display_name");
  await I().notify(o.seller_id, "offer", ((buyer && buyer.display_name) || "Someone") + " offers " + usd(off.amount_usdc) + " · " + shortItem(l),
    C.itemName(l) + " · your price " + usd(l.price_usdc) + ". Their money is locked. Expires in 24 h.", "l:" + l.id, off.id);
  return u;
}

// ---------------------------------------------------------------- refunds (decline / withdraw / expiry / listing gone)
// Runs cancel_offer (operator signs; after the expiry anyone could) and records it. -> { sig } ; throws if the chain can't be read.
async function refundOrder(o, status, why) {
  if (!o || o.state !== "offer") return { skipped: true };
  const onc = await X.readOrder(o.escrow_order);
  let sig = null;
  if (onc && onc.status === "offer") {
    const op = X.key("SIDES_OPERATOR_KEY");
    const full = { escrow_order: o.escrow_order, mint: onc.mint, treasury: onc.treasury, rent_payer: onc.rent_payer, buyer_wallet: onc.buyer.toBase58(), seller_wallet: onc.seller.toBase58() };
    // The seller gets nothing here, and the final contract doesn't need their account for a refund: opening it spent the buyer's daily
    // limit, and from the third offer on the buyer's own money waited until the next day. Test network: its contract still asks for both
    // accounts, and that limit protects no real money.
    const main = X.net().main, open = await X.ixAtas(op.publicKey, onc.mint, main ? [full.buyer_wallet] : [full.seller_wallet, full.buyer_wallet]);
    sig = await X.serverTx([...main ? await opensAccounts(open, full.buyer_wallet) : open, X.ixSettle(null, "cancel_offer", op.publicKey, full)]);
    const st = await X.waitSig(sig, 20000);
    if (st === "failed") throw A.err("tx_failed", 502);
    if (st === "pending") return { pending: true, sig }; // the sweep finishes it (the account will be gone, the Settled event says why)
  } else if (onc) {
    await finishAccept(o, null, null, null).catch(() => null); // accepted on-chain: never refund it as an offer, record the sale
    return { mismatch: true, status: onc.status };
  } else {
    if (!o.escrow_order) { await patch("orders?id=eq." + o.id + "&state=eq.offer&select=id", { state: "expired", pending_kind: null, pending_msg_hash: null, pending_until: null, updated_at: nowIso() }); return { never_paid: true }; }
    const ev = await require("./_escrow_sweep").findSettlement(o.escrow_order).catch(() => null);
    if (!ev) { // the offer never landed on-chain (the buyer didn't sign): nothing to refund
      await patch("orders?id=eq." + o.id + "&state=eq.offer&select=id", { state: "expired", pending_kind: null, pending_msg_hash: null, pending_until: null, updated_at: nowIso() });
      return { never_paid: true };
    }
    sig = ev.sig;
  }
  const sigs = (o.sigs || []).concat(sig ? [{ k: "offer_refund", sig, st: "confirmed", at: nowIso() }] : []);
  await patch("orders?id=eq." + o.id + "&state=eq.offer&select=id", { state: "cancelled", closed_at: nowIso(), updated_at: nowIso(), sigs, pending_kind: null, pending_msg_hash: null, pending_until: null,
    resolution: { to: "buyer", pct: 0, by: why || status, reason: "offer_" + status, at: nowIso(), sig } });
  return { sig, held: sig ? await require("./_escrow_sweep").noteHeld(o, sig) : null };
}
async function refund(off, status, why) {
  const o = off.order_id ? await orderRow(off.order_id) : null;
  const r = o ? await refundOrder(o, status, why) : {};
  if (r.pending || r.mismatch) return r;
  if (r.skipped) { await patch("offers?id=eq." + off.id + "&status=eq.pending&select=id", { status: "closed", decided_at: nowIso() }); return r; } // no money moved here: nothing to announce
  const done = await patch("offers?id=eq." + off.id + "&status=eq.pending&select=id", { status, decided_at: nowIso() });
  if (!done || r.never_paid || r.held) return r; // held: noteHeld already told the buyer where the money is
  const l = await listing(off.listing_id), item = l ? C.itemName(l) : "the listing", sh = l ? shortItem(l) : "Listing", back = o ? usd(total(o)) : usd(off.amount_usdc);
  const seller = await one("profiles?id=eq." + off.seller_id + "&select=display_name");
  const sname = (seller && seller.display_name) || "The seller";
  if (status === "declined") await I().notify(off.buyer_id, "offer_declined", "Offer declined · " + back + " back · " + sh, sname + " declined your " + usd(off.amount_usdc) + " offer on " + item + ". Everything is back in your wallet" + (X.net().test ? " (test USDC)" : "") + ".", l ? "l:" + l.id : null, off.id);
  else if (status === "expired") await I().notify(off.buyer_id, "offer_expired", "Offer expired · " + back + " back · " + sh, "No answer in 24 h on " + item + ". Everything is back in your wallet" + (X.net().test ? " (test USDC)" : "") + ".", l ? "l:" + l.id : null, off.id);
  else if (status === "closed") await I().notify(off.buyer_id, "offer_expired", (why === "sold" ? "Sold to someone else" : why === "collateral_gone" ? "The seller took the collateral back" : "No longer for sale") + " · " + back + " back", "Your " + usd(off.amount_usdc) + " offer on " + item + " is cancelled. Everything is back in your wallet" + (X.net().test ? " (test USDC)" : "") + ".", null, off.id);
  return r;
}
// Every pending offer on a listing that is no longer for sale (sold / removed): refunded. At most max now; the sweep does the rest.
async function closeForListing(listingId, exceptOfferId, why, max) {
  if (!live()) return 0;
  const os = (await A.sb("offers?listing_id=eq." + listingId + "&status=eq.pending&select=" + OFCOLS + "&order=created_at.asc&limit=20").catch(() => [])) || [];
  let n = 0;
  for (const off of os) {
    if (off.id === exceptOfferId) continue;
    if (n >= (max || 4)) break;
    try { await refund(off, "closed", why || "sold"); n++; } catch (_) {}
  }
  return n;
}

// ---------------------------------------------------------------- the seller decides / the buyer withdraws
async function decide(profile, offerId, accept) {
  if (!I().on()) throw A.err("not_found", 404);
  if (!A.UUID.test(String(offerId || ""))) throw A.err("bad_id", 400);
  const off = await one("offers?id=eq." + offerId + "&seller_id=eq." + profile.id + "&select=" + OFCOLS);
  if (!off) throw A.err("not_found", 404);
  if (off.status !== "pending") throw A.err("offer_closed", 409);
  if (!off.order_id) { // an old offer from before the escrow (no money locked): just close it
    await patch("offers?id=eq." + off.id + "&status=eq.pending&select=id", { status: accept ? "expired" : "declined", decided_at: nowIso() });
    if (accept) throw A.err("offer_closed", 409);
    return { offer: { id: off.id, status: "declined" } };
  }
  if (!accept) { const r = await refund(off, "declined", "seller"); if (r.mismatch || r.skipped) throw A.err("offer_closed", 409); return { offer: { id: off.id, status: r.pending ? "declining" : "declined" } }; }
  return acceptOffer(profile, off);
}
async function withdraw(profile, offerId) {
  if (!I().on()) throw A.err("not_found", 404);
  if (!A.UUID.test(String(offerId || ""))) throw A.err("bad_id", 400);
  const off = await one("offers?id=eq." + offerId + "&buyer_id=eq." + profile.id + "&select=" + OFCOLS);
  if (!off) throw A.err("not_found", 404);
  if (off.status !== "pending") throw A.err("offer_closed", 409);
  const r = await refund(off, "withdrawn", "buyer");
  if (r.mismatch || r.skipped) throw A.err("offer_closed", 409); // accepted meanwhile: the money did not come back, never say it did
  const o = off.order_id ? await orderRow(off.order_id) : null;
  return { offer: { id: off.id, status: r.pending ? "withdrawing" : r.held ? "held" : "withdrawn", refunded: o && !r.held && !r.never_paid ? total(o) : 0, sig: r.sig || null } };
}
async function acceptOffer(profile, off) {
  if (!on()) throw A.err("offers_unavailable", 404);
  const RACE = require("./_race");
  const l = await listing(off.listing_id);
  if (l && l.status === "reserved" && !(l.reserved_until && Date.parse(l.reserved_until) > Date.now())) l.status = "active"; // a checkout nobody finished
  if (l && l.status === "reserved") throw A.err("listing_reserved", 409);
  if (!l || l.status !== "active") { await refund(off, "closed", l && l.status === "sold" ? "sold" : "gone").catch(() => null); throw A.err("listing_unavailable", 409); }
  if (l.reserved_until && Date.parse(l.reserved_until) > Date.now()) throw A.err("listing_reserved", 409); // someone is paying right now
  if (+l.collateral_usdc > 0 && +off.amount_usdc < +l.collateral_usdc) throw A.err("offer_under_collateral", 409);
  const o = await orderRow(off.order_id);
  if (!o || o.state !== "offer" || o.pending_kind) throw A.err("offer_closed", 409);
  const onc = await X.readOrder(o.escrow_order); // throws if the chain can't be read
  if (!onc || onc.status !== "offer") throw A.err("offer_closed", 409);
  if (Date.now() / 1000 >= onc.offer_expires_at - 30) { await refund(off, "expired", "auto").catch(() => null); throw A.err("offer_expired", 409); }
  // nobody else holds this listing (a purchase being paid, or paid)
  const live = (await A.sb("orders?listing_id=eq." + l.id + "&state=in.(pending,paid,issue,dispute,released)&select=id,state,pending_until,escrow_order,buyer_wallet,order_seq")) || [];
  for (const x of live) {
    if (x.state !== "pending") throw A.err("listing_unavailable", 409);
    if (x.pending_until && Date.parse(x.pending_until) > Date.now()) throw A.err("listing_reserved", 409);
    const landed = x.escrow_order ? await X.readOrder(x.escrow_order) : null;
    if (landed && landed.buyer.toBase58() === x.buyer_wallet && String(landed.order_id) === String(x.order_seq)) throw A.err("listing_unavailable", 409);
    await A.sb("orders?id=eq." + x.id + "&state=eq.pending", { method: "PATCH", body: { state: "expired", pending_kind: null, updated_at: nowIso() } });
  }
  // the same lock a payment takes: while the acceptance is on its way nobody can pay for the listing, and the other way round
  if (await RACE.on()) { const lk0 = await RACE.lock(o, 150e3); if (!lk0.ok) throw A.err(lk0.body.error === "someone_paying" ? "listing_reserved" : "listing_unavailable", 409); }
  const until = new Date(Date.now() + 150e3).toISOString();
  const held = await patch("listings?id=eq." + l.id + "&status=in.(active,reserved)&or=(reserved_until.is.null,reserved_until.lt." + nowIso() + ")&select=id", { status: "reserved", reserved_until: until, updated_at: nowIso() });
  if (!held) { if (await RACE.on()) await RACE.release(o); throw A.err("listing_reserved", 409); }
  const unhold = async () => { await A.sb("listings?id=eq." + l.id + "&status=eq.reserved", { method: "PATCH", body: { status: "active", reserved_until: null } }).catch(() => null); if (await RACE.on()) await RACE.release(o); };
  let cfg; try { cfg = await X.config(); if (cfg.paused) throw A.err("payments_paused", 503); } catch (e) { await unhold(); throw e; }
  let lk = null, lkErr = false;
  try { lk = await require("./_collateral").lockFor(l.id, cfg, X.pk(o.escrow_order), o.seller_wallet, +o.price_usdc, onc.release_at); } catch (_) { lkErr = true; }
  if (lkErr) { await unhold(); throw A.err("escrow_unavailable", 503); }
  if (lk && lk.gone) { await unhold(); throw A.err("collateral_changed", 409); }
  // 22-dic: the offer was made on a listing WITH collateral: never accepted without it, or with less
  const want = o.collateral && o.collateral.state === "expected" ? +o.collateral.usdc : 0;
  if (want > 0 && (!lk || +lk.info.usdc + 1e-9 < want)) { await unhold(); await refund(off, "closed", "collateral_gone").catch(() => null); throw A.err("collateral_changed", 409); }
  let sig, st;
  try {
    // written down before sending: if the answer gets lost, the listing stays held and nobody can buy it (api/_race.js acceptedOffer)
    sig = await X.serverTx([X.ixAcceptOffer(cfg, X.pk(o.escrow_order), onc.treasury)].concat(lk ? [lk.ix] : []), null, async s => {
      const r = await patch("orders?id=eq." + o.id + "&state=eq.offer&select=id,sigs", { sigs: (o.sigs || []).concat([{ k: "offer_accept", sig: s, st: "sent", at: nowIso() }]), updated_at: nowIso() });
      if (!r) throw A.err("offer_closed", 409);
      o.sigs = r.sigs || o.sigs;
    });
  } catch (e) { await dropAccept(o); await unhold(); throw e; } // refused, or never sent: the listing is free again
  st = await X.waitSig(sig, 20000);
  if (st === "failed") { await dropAccept(o); await unhold(); throw A.err("tx_failed", 502); }
  if (lk) await patch("orders?id=eq." + o.id + "&select=id", { collateral: lk.info });
  const u = await finishAccept(Object.assign({}, o, lk ? { collateral: lk.info } : {}), off, sig, profile).catch(() => null);
  return { offer: { id: off.id, status: u && u.state === "paid" ? "accepted" : "accepting" }, order: { id: o.id, state: u ? u.state : "confirming" }, price: +off.amount_usdc, sig, url: X.explorer(sig) };
}
const dropAccept = o => patch("orders?id=eq." + o.id + "&state=eq.offer&select=id", { sigs: (o.sigs || []).filter(x => x.k !== "offer_accept") }).catch(() => null);
const refundById = async id => { const o = await orderRow(id); return o ? refundOrder(o, "closed", "late") : null; };
const finishById = async id => { const o = await orderRow(id); return o && o.state === "offer" ? finishAccept(o, null, null, null) : null; };
// accept_offer confirmed (or seen on-chain later by the sweep): the offer is a normal paid order from here on.
async function finishAccept(o, off, sig, sellerProfile) {
  const onc = await X.readOrder(o.escrow_order).catch(() => null);
  if (!onc || !["delivered", "disputed"].includes(onc.status)) return null; // not confirmed yet: the sweep finishes it
  const as = (o.sigs || []).find(x => x.k === "offer_accept"), asig = sig || (as && as.sig) || null;
  const sigs = (o.sigs || []).filter(x => x.k !== "offer_accept").concat(asig ? [{ k: "offer_accept", sig: asig, st: "confirmed", at: nowIso() }] : []);
  let u;
  // somebody else is already the buyer (or the listing was taken down): this money goes back, and the buyer is told so
  const second = async why => { const r = await require("./_race").paidSecond(o, null, { sigs }, why); if (r) await A.sb("offers?order_id=eq." + o.id + "&status=eq.pending", { method: "PATCH", body: { status: "closed", decided_at: nowIso() } }).catch(() => null); return r; };
  if (await require("./_race").on() && ((await listing(o.listing_id)) || {}).status === "removed") return second("gone");
  try { u = await patch("orders?id=eq." + o.id + "&state=eq.offer&select=" + OCOLS, { state: "paid", paid_at: nowIso(), updated_at: nowIso(), sigs, release_at: new Date(onc.release_at * 1000).toISOString() }); }
  catch (e) { if (e.message === "conflict" && await require("./_race").on()) return second(); throw e; }
  if (!u) return null;
  await A.sb("listings?id=eq." + o.listing_id, { method: "PATCH", body: { status: "sold", reserved_until: null, price_usdc: +o.price_usdc, currency: null, price_fiat: null, updated_at: nowIso() } });
  await require("./_custody").deliverToBuyer(o.listing_id, o.id).catch(() => null);
  if (u.collateral) await require("./_collateral").onPaid(u).catch(() => null);
  if (!off) off = await one("offers?order_id=eq." + o.id + "&select=" + OFCOLS);
  if (off) await A.sb("offers?id=eq." + off.id + "&status=eq.pending", { method: "PATCH", body: { status: "accepted", decided_at: nowIso() } }).catch(() => null);
  const l = await listing(o.listing_id), item = l ? C.itemName(l) : "the ticket", sh = l ? shortItem(l) : "Ticket";
  const sname = (sellerProfile && sellerProfile.display_name) || ((await one("profiles?id=eq." + o.seller_id + "&select=display_name")) || {}).display_name || "The seller";
  await I().notify(o.buyer_id, "offer_accepted", "Offer accepted · " + sh + " is yours", sname + " accepted " + usd(o.price_usdc) + " for " + item + ". It's in My tickets. Your money stays in the escrow until 24 h after the event.", "#orders/" + o.id, off ? off.id : null);
  await I().notify(o.seller_id, "sold", "Sold · " + sh + " · " + usd(o.price_usdc), item + ". You get paid 24 h after the event unless the buyer reports a problem.", "#orders/" + o.id, "order:" + o.id);
  await chatSys("order:" + o.id, "Offer accepted · " + o.price_usdc + (X.net().test ? " test USDC locked in the escrow (devnet)." : " USDC locked in the escrow.") + " The ticket is in the buyer's My tickets. The seller gets paid 24 h after the event unless the buyer reports a problem.");
  await closeForListing(o.listing_id, off ? off.id : null, "sold");
  return u;
}

// ---------------------------------------------------------------- sweep (api/_escrow_sweep.js, every 5 min from the server cron)
async function sweep(rep, budgetLeft) {
  if (!live()) return;
  const t0 = Date.now(), out = { expired: [], closed: [], signing: [], accepted: [], errors: [] };
  try {
    const os = (await A.sb("offers?status=eq.pending&order_id=not.is.null&select=" + OFCOLS + "&order=expires_at.asc&limit=40")) || [];
    for (const off of os) {
      if (Date.now() - t0 > budgetLeft) break;
      try {
        const o = await orderRow(off.order_id);
        if (o && o.state === "paid") { await A.sb("offers?id=eq." + off.id + "&status=eq.pending", { method: "PATCH", body: { status: "accepted", decided_at: nowIso() } }); continue; }
        if (o && o.state === "offer" && o.escrow_order) {
          const onc = await X.readOrder(o.escrow_order);
          if (onc && onc.status !== "offer") { await finishAccept(o, off, null, null); out.accepted.push(off.id); continue; }
        }
        if (off.expires_at && Date.parse(off.expires_at) <= Date.now()) { await refund(off, "expired", "auto"); out.expired.push(off.id); continue; }
        const l = await listing(off.listing_id);
        if (!l || ["sold", "removed"].includes(l.status)) { await refund(off, "closed", l && l.status === "sold" ? "sold" : "gone"); out.closed.push(off.id); }
      } catch (e) { out.errors.push({ id: off.id, error: String(e.message || e).slice(0, 120) }); }
    }
    // offers whose signing never finished (the buyer left): landed -> record it, otherwise drop it
    const stuck = (await A.sb("orders?state=eq.offer&pending_kind=eq.offer&pending_until=lt." + new Date(Date.now() - 120e3).toISOString() + "&select=" + OCOLS + "&limit=20")) || [];
    for (const o of stuck) {
      if (Date.now() - t0 > budgetLeft) break;
      try {
        const onc = o.escrow_order ? await X.readOrder(o.escrow_order) : null;
        if (onc && onc.buyer.toBase58() === o.buyer_wallet) { await confirmed(o, null, { sigs: (o.sigs || []).map(x => x.k === "offer" && x.st === "sent" ? Object.assign({}, x, { st: "confirmed" }) : x), pending_kind: null, pending_msg_hash: null, pending_until: null }); out.signing.push({ id: o.id, landed: true }); }
        else { await patch("orders?id=eq." + o.id + "&state=eq.offer&select=id", { state: "expired", pending_kind: null, pending_msg_hash: null, pending_until: null, updated_at: nowIso() }); out.signing.push({ id: o.id, landed: false }); }
      } catch (e) { out.errors.push({ order: o.id, error: String(e.message || e).slice(0, 120) }); }
    }
  } catch (e) { out.errors.push({ error: String(e.message || e).slice(0, 120) }); }
  if (rep) rep.offers = out;
  return out;
}

// the buyer's own pending offers (bell + listing sheet)
async function mine(profile) {
  if (!live()) return [];
  const os = (await A.sb("offers?buyer_id=eq." + profile.id + "&status=eq.pending&order_id=not.is.null&select=" + OFCOLS + "&order=created_at.desc&limit=30").catch(() => [])) || [];
  const ords = os.length ? ((await A.sb("orders?id=in.(" + os.map(x => x.order_id).join(",") + ")&select=id,price_usdc,fee_buyer_usdc,fee_network_usdc,escrow_order").catch(() => [])) || []) : [];
  const O = Object.fromEntries(ords.map(x => [x.id, x]));
  return os.map(x => ({ id: x.id, listing: x.listing_id, amount: +x.amount_usdc, locked: O[x.order_id] ? total(O[x.order_id]) : null, expires_at: x.expires_at, order: x.order_id, escrow_order: O[x.order_id] ? O[x.order_id].escrow_order : null }));
}
module.exports = { on, make, confirmed, decide, withdraw, refund, refundOrder, closeForListing, finishAccept, finishById, refundById, live, sweep, mine, TTL };
