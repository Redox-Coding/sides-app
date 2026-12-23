// 5-dic (Redox) OPTIONAL SELLER COLLATERAL (docs/colateral.md). Test app only for now: SIDES_COLLATERAL=1 (devnet program 3cUV…).
// The seller may lock USDC for one listing to show buyers the ticket is real. It lives ON-CHAIN in the escrow program, never in
// a Dentro wallet: post_bond (seller signs, from their own wallet) -> PDA ("bond", seller, listing). Unsold: the seller or
// Dentro's operator returns it to the seller (withdraw_bond). Sold: lock_bond moves it under the order in the SAME transaction
// as the payment (atomic: if the seller pulled it out meanwhile, the purchase fails instead of selling "with collateral" that
// isn't there). The order's settlement settles it: back to the seller, except when Dentro's ARBITER decides for the buyer,
// who then gets to_buyer_bps of it, pro rata to the refund. 5-dic 22:00 (Redox): to_buyer_bps = 5000 (50 %), amount 5 USDC .. the
// listing price (MIN here + the price check in prepare; the program also refuses < 5 USDC or another bps, and computes the buyer's
// part on at most the order price).
// Database (schema_v19_collateral.sql, test DB only): listings.collateral_usdc (what buyers see; null = none) + listings.collateral
// (jsonb: state, usdc, units, to_buyer_bps, bond, sigs) and orders.collateral (jsonb: usdc, units, to_buyer_bps, bond, state, result).
//   listing states: signing -> confirming -> locked -> in_order | returned | gone (pulled out outside Dentro)
//   order states:   pending -> locked -> returned (seller) | to_buyer (all or part to the buyer)
const A = require("./_auth");
const X = require("./_chain");
const NET = require("./_net");
const nowIso = () => new Date().toISOString();
const MIN = 5, MAX = 10000; // 5-dic 22:00 (Redox): at least 5 USDC and at most the listing price (MAX = the listing cap)
const enabled = () => NET.net().collateral;
const toBuyerBps = () => NET.net().collateralToBuyerBps;
const r2 = n => Math.round(n * 100) / 100;
const units = usdc => X.units(usdc);
// what a buyer sees on a listing / order (no addresses or signatures)
function pubView(c, usdc) {
  if (!c || !(+usdc > 0)) return null;
  return { usdc: +usdc, to_buyer_pct: Math.round((c.to_buyer_bps === undefined ? 10000 : c.to_buyer_bps) / 100) };
}
function sellerView(c, usdc) {
  if (!c) return null;
  const v = { usdc: +(c.usdc || usdc || 0), state: c.state, to_buyer_pct: Math.round((c.to_buyer_bps === undefined ? 10000 : c.to_buyer_bps) / 100), at: c.at || null };
  if (c.sig) v.url = X.explorer(c.sig);
  if (c.ret_sig) v.ret_url = X.explorer(c.ret_sig);
  if (c.err) v.error = c.err;
  return v;
}
// bond -> result of a settlement (same arithmetic as settle_bond in the program; units). priceUnits: the order price (the
// buyer's part is computed on at most it; omitted = no cap, for callers that don't know it)
function split(units, bps, reason, shareBps, priceUnits) {
  const u = BigInt(units), byArb = reason === "arbiter_resolved";
  const base = priceUnits !== undefined && priceUnits !== null && BigInt(priceUnits) < u ? BigInt(priceUnits) : u;
  const toBuyer = byArb ? (base * BigInt(bps) / 10000n) * BigInt(10000 - shareBps) / 10000n : 0n;
  return { to_buyer: Number(toBuyer), to_seller: Number(u - toBuyer) };
}
async function listingRow(id, sellerId) {
  const q = "listings?id=eq." + id + (sellerId ? "&seller_id=eq." + sellerId : "") + "&select=id,seller_id,status,price_usdc,payout_wallet,collateral,collateral_usdc,kind,event_id,side_id,luma_transfer&limit=1";
  return ((await A.sb(q)) || [])[0] || null;
}
async function patchListing(id, body, cond) {
  const r = await A.sb("listings?id=eq." + id + (cond || "") + "&select=id,status,collateral,collateral_usdc", { method: "PATCH", body: Object.assign({ updated_at: nowIso() }, body), headers: { prefer: "return=representation" } });
  return r && r[0] || null;
}
const live = s => ["active", "review"].includes(s); // the seller can still add / keep collateral (custody claim listings are "active" too)

// POST ?collateral=prepare {id, amount} -> tx for the seller to sign (post_bond)
async function prepare(profile, id, amount) {
  if (!enabled()) throw A.err("not_found", 404);
  const l = await listingRow(id, profile.id); if (!l) throw A.err("not_found", 404);
  if (!live(l.status)) throw A.err("listing_not_live", 409);
  // 10-dic (Redox, feedback 230ba61b): a ticket transferred to Dentro on Luma is known to be legit -> no collateral
  if (l.kind === "transfer" && (l.luma_transfer || ((require("./_catalog").lumaFor(l.event_id, "transfer") || {}).transfer))) throw A.err("collateral_not_needed", 409);
  const c = l.collateral || {};
  if (["locked", "confirming", "in_order"].includes(c.state)) throw A.err("collateral_exists", 409);
  const usdc = r2(Number(amount)), top = r2(Math.min(MAX, +l.price_usdc || 0));
  if (!(usdc >= MIN && usdc <= top)) { const e = A.err(top < MIN ? "collateral_price_too_low" : "bad_collateral", 400); e.extra = { min: MIN, max: top }; throw e; }
  const seller = profile.solana_address;
  if (!seller || !X.isAddr(seller) || seller !== l.payout_wallet) throw A.err("no_wallet", 409);
  const cfg = await X.config(); if (cfg.paused) throw A.err("payments_paused", 503);
  const bal = await X.balances(seller);
  if (bal.usdc + 1e-9 < usdc) { const e = A.err("insufficient_funds", 402); e.extra = { need: usdc, have: bal.usdc }; throw e; }
  const lseq = X.listingSeq(l.id), bps = toBuyerBps();
  const exist = await X.readBond(X.bondListingPda(seller, lseq));
  if (exist) { await patchListing(l.id, { collateral: { state: "locked", usdc: exist.amount / 1e6, units: String(exist.amount), to_buyer_bps: exist.to_buyer_bps, bond: exist.address, at: nowIso() }, collateral_usdc: exist.amount / 1e6 }); throw A.err("collateral_exists", 409); }
  // the seller signs until when a sale may keep it: when this event's money is released + 2 days of margin
  const end = Math.floor(require("./_catalog").refEnd(l.event_id, l.kind, l.side_id) / 1000); if (!(end > Date.now() / 1000)) throw A.err("listing_not_live", 409);
  const { bond, ix } = X.ixPostBond(cfg, seller, lseq, units(usdc), bps, end + (cfg.releaseDelay || 86400) + 2 * 86400);
  const t = await X.userTx([ix], seller);
  await patchListing(l.id, { collateral: { state: "signing", usdc, units: String(units(usdc)), to_buyer_bps: bps, bond: bond.toBase58(), hash: t.hash, until: new Date(Date.now() + 150e3).toISOString() }, collateral_usdc: null });
  return { tx: t.tx, sign_with: seller, usdc, to_buyer_pct: bps / 100 };
}
// what the chain says about a listing's bond -> listing patch (idempotent). Also returns a bond that is still in the listing
// phase on a listing that can't take it any more (sold without it, removed) to the seller.
async function reconcile(l) {
  const c = l.collateral; if (!c || !c.bond) return l;
  const b = await X.readBond(c.bond).catch(() => undefined); if (b === undefined) return l;
  if (b && !live(l.status) && l.status !== "reserved") return (await withdraw(l, l.status === "sold" ? "sold_without_lock" : "listing_removed").catch(() => null)) || l;
  if (b && c.state !== "locked") return (await patchListing(l.id, { collateral: Object.assign({}, c, { state: "locked", usdc: b.amount / 1e6, units: String(b.amount), hash: undefined, until: undefined, at: c.at || nowIso() }), collateral_usdc: b.amount / 1e6 })) || l;
  if (!b && c.state === "locked" && live(l.status)) return (await patchListing(l.id, { collateral: Object.assign({}, c, { state: "gone", at: nowIso() }), collateral_usdc: null })) || l;
  if (!b && ["signing", "confirming"].includes(c.state) && Date.parse(c.until || 0) < Date.now() - 60e3) return (await patchListing(l.id, { collateral: null, collateral_usdc: null })) || l;
  return l;
}
// POST ?collateral=submit {id, tx}
async function submit(profile, id, b64) {
  if (!enabled()) throw A.err("not_found", 404);
  const l = await listingRow(id, profile.id); if (!l) throw A.err("not_found", 404);
  const c = l.collateral || {};
  if (c.state !== "signing" || !c.hash) throw A.err("nothing_to_submit", 409);
  if (Date.parse(c.until || 0) < Date.now()) throw A.err("tx_expired", 409);
  // exactly the transaction we built (same message, operator as fee payer, the seller's signature)
  const sig = await X.submitUserTx(b64, c.hash, profile.solana_address);
  await patchListing(l.id, { collateral: Object.assign({}, c, { state: "confirming", sig, hash: null }) }, "&collateral->>state=eq.signing");
  const st = await X.waitSig(sig, 18000);
  if (st === "failed") { await patchListing(l.id, { collateral: null, collateral_usdc: null }); throw A.err("tx_failed", 400); }
  const l2 = await reconcile(Object.assign({}, l, { collateral: Object.assign({}, c, { state: "confirming", sig }) }));
  return { state: st === "confirmed" ? (l2.collateral && l2.collateral.state) || "confirming" : "confirming", sig, url: X.explorer(sig), collateral: sellerView(l2.collateral, l2.collateral_usdc) };
}
// returns an unsold listing's collateral to the seller (operator signs: the seller doesn't need to be online). why: seller |
// listing_removed | sold_without_lock. Idempotent: a bond that no longer exists just marks the listing.
async function withdraw(l, why) {
  const c = l.collateral; if (!c || !c.bond) return null;
  if (c.state === "in_order") return null; // belongs to an order now: it settles with it
  const b = await X.readBond(c.bond);
  if (!b) return patchListing(l.id, { collateral: Object.assign({}, c, { state: c.state === "returned" ? "returned" : "gone", at: nowIso() }), collateral_usdc: null });
  if (b.order) return null;
  const cfg = await X.config(), op = X.key("SIDES_OPERATOR_KEY");
  const open = await X.ixAtas(cfg.operator, cfg.mint, [b.seller]);
  if (open.length) { await A.limit("ata:" + b.seller, 2, 86400); await A.limit("ata:all", 300, 86400); } // Dentro pays to open it: not again and again
  const sig = await X.serverTx([...open, X.ixWithdrawBond(cfg, op.publicKey, X.pk(b.address), b.seller, X.pk(b.rent_payer))]);
  const st = await X.waitSig(sig, 15000);
  if (st === "failed") throw A.err("tx_failed", 502);
  // the seller's USDC account can't be used: the contract sent it to Dentro's treasury. Say so; Dentro returns it by hand.
  const held = st === "confirmed" ? await require("./_escrow_sweep").heldIn(sig, b.address) : null;
  if (held) await require("./_inbox").notify(l.seller_id, "info", "Your collateral is with Dentro", "Your USDC account can't receive money (closed to you or frozen), so Dentro is holding " + b.amount / 1e6 + " USDC for you. We'll contact you to return it.", "#orders", "held:" + l.id).catch(() => null);
  return patchListing(l.id, { collateral: Object.assign({}, c, { state: held ? "held" : st === "confirmed" ? "returned" : "returning", ret_sig: sig, ret_why: why, at: nowIso() }, held ? { held } : {}), collateral_usdc: null });
}
// POST ?collateral=withdraw {id} (seller): take it back while unsold
async function withdrawMine(profile, id) {
  if (!enabled()) throw A.err("not_found", 404);
  const l = await listingRow(id, profile.id); if (!l) throw A.err("not_found", 404);
  if (l.status === "reserved") { // a buyer is paying right now, unless that checkout ran out
    const ru = (((await A.sb("listings?id=eq." + id + "&select=reserved_until")) || [])[0] || {}).reserved_until; if (ru && Date.parse(ru) > Date.now()) throw A.err("listing_reserved", 409);
    let landed; try { landed = await require("./orders").freeStale(id); } catch (_) { throw A.err("escrow_unavailable", 503); }
    if (landed) throw A.err("listing_reserved", 409);
  }
  if (!l.collateral || !["locked", "gone", "returning", "held"].includes(l.collateral.state)) throw A.err("no_collateral", 409);
  const out = await withdraw(l, "seller");
  return { collateral: out ? sellerView(out.collateral, out.collateral_usdc) : null };
}
// Purchase (api/orders.js): the lock_bond instruction for this listing's collateral, or null if it has none.
// -> { ix, info } | { gone: true } (the bond the buyer saw is not on-chain any more: the order is refused, the listing updated)
// Throws if the chain can't be read: the caller must then refuse the purchase (never sell "with collateral" without lock_bond).
// sellerW: the payout wallet of the order. 6-dic review: a bond posted from another wallet (the seller changed wallet) can't be
// locked by the program (WrongOwner) and would make every purchase fail -> it goes back to its owner and the purchase is refused.
// price (USDC): 22-dic · the contract only locks a collateral up to the price of the sale; a listing in another currency can drop below it.
// releaseAt (seconds): 22-dic · an event postponed beyond what the seller signed; the collateral goes back once and the listing goes on without it.
async function lockFor(lid, cfg, orderPda, sellerW, price, releaseAt) {
  if (!enabled()) return null;
  const l = await listingRow(lid); const c = l && l.collateral;
  if (!c || c.state !== "locked" || !c.bond) return null;
  const b = await X.readBond(c.bond);
  if (b && !b.order && sellerW && String(b.seller) !== String(sellerW)) { await withdraw(l, "wallet_changed"); return { gone: true }; }
  if (!b || b.order || !(b.amount > 0)) { await patchListing(l.id, { collateral: Object.assign({}, c, { state: "gone", at: nowIso() }), collateral_usdc: null }); return { gone: true }; }
  if (price > 0 && b.posted > Number(units(price))) { await withdraw(l, "price_under_collateral"); return { gone: true }; }
  if (releaseAt > 0 && b.max_release_at > 0 && releaseAt > b.max_release_at) { await withdraw(l, "event_postponed"); return { gone: true }; }
  if (b.amount / 1e6 + 1e-9 < +l.collateral_usdc) { await patchListing(l.id, { collateral: Object.assign({}, c, { usdc: b.amount / 1e6, units: String(b.amount), at: nowIso() }), collateral_usdc: b.amount / 1e6 }); return { gone: true }; } // 22-dic: smaller than what buyers see
  const { bond, ix } = X.ixLockBond(cfg, orderPda, X.pk(b.address), X.pk(b.rent_payer), b.amount);
  return { ix, info: { usdc: b.amount / 1e6, units: String(b.amount), to_buyer_bps: b.to_buyer_bps, bond: bond.toBase58(), from: b.address, state: "pending" } };
}
// Payment confirmed: the collateral now sits under the order (checked on-chain).
async function onPaid(o) {
  if (!enabled() || !o || !o.collateral || o.collateral.state !== "pending") return;
  const b = await X.readBond(o.collateral.bond).catch(() => null);
  const st = b && b.order === o.escrow_order ? "locked" : "missing";
  await A.sb("orders?id=eq." + o.id, { method: "PATCH", body: { collateral: Object.assign({}, o.collateral, { state: st, at: nowIso() }) } }).catch(() => null);
  const l = await listingRow(o.listing_id);
  if (l && l.collateral) await patchListing(l.id, { collateral: Object.assign({}, l.collateral, { state: st === "locked" ? "in_order" : l.collateral.state, order: o.id, at: nowIso() }) }).catch(() => null);
}
// The order settled on-chain (sweep, Admin decision, buyer "it works now"): record what happened to its collateral.
// reason: buyer_confirmed | arbiter_resolved | auto_released | dispute_timed_out ; shareBps: seller share of the price.
async function onSettled(orderId, reason, shareBps, sig) {
  if (!enabled()) return null;
  const o = ((await A.sb("orders?id=eq." + orderId + "&select=id,listing_id,price_usdc,collateral").catch(() => [])) || [])[0];
  const c = o && o.collateral; if (!c || !["locked", "pending", "missing"].includes(c.state) || !c.units) return null;
  const sp = split(c.units, c.to_buyer_bps, reason, shareBps === null || shareBps === undefined ? (reason === "dispute_timed_out" ? 0 : 10000) : shareBps, +o.price_usdc > 0 ? units(+o.price_usdc) : null);
  const result = { to_buyer_usdc: sp.to_buyer / 1e6, to_seller_usdc: sp.to_seller / 1e6, reason, share_bps: shareBps, sig: sig || null, at: nowIso() };
  // the contract couldn't pay it in that same transaction: it waits on-chain and the sweep pays it (pay_bond). Don't say "returned" yet.
  const wait = c.bond ? await X.readBond(c.bond).catch(() => null) : null, left = wait && wait.buyer ? wait : null; // buyer set = settled, not paid
  const nc = Object.assign({}, c, { state: left ? "paying" : sp.to_buyer > 0 ? "to_buyer" : "returned", result });
  await A.sb("orders?id=eq." + o.id, { method: "PATCH", body: { collateral: nc } }).catch(() => null);
  const l = await listingRow(o.listing_id);
  if (l && l.collateral) await patchListing(l.id, { collateral: Object.assign({}, l.collateral, { state: nc.state === "to_buyer" ? "to_buyer" : nc.state === "paying" ? "paying" : "returned_after_sale", result }) }).catch(() => null);
  try { await A.sb("chat_messages", { method: "POST", body: { room: "order:" + o.id, kind: "sys", body: left ? "Seller's collateral: decided, but it couldn't be paid yet. It stays safe in the escrow and goes out automatically." : sp.to_buyer > 0
    ? "Seller's collateral: " + result.to_buyer_usdc + " USDC to the buyer" + (sp.to_seller > 0 ? ", " + result.to_seller_usdc + " back to the seller" : "") + " (Dentro's decision)."
    : "Seller's collateral: " + result.to_seller_usdc + " USDC back to the seller." } }); } catch (_) {}
  return nc;
}
// pay_bond confirmed (sweep): the collateral that was waiting has been paid
async function onBondPaid(bond, sig) {
  const o = ((await A.sb("orders?collateral->>bond=eq." + bond + "&select=id,listing_id,escrow_order,collateral&limit=1").catch(() => [])) || [])[0]; const c = o && o.collateral;
  if (!c || c.state !== "paying") return;
  const r = c.result || {}, st = +r.to_buyer_usdc > 0 ? "to_buyer" : "returned";
  const held = await require("./_escrow_sweep").heldIn(sig, o.escrow_order);
  await A.sb("orders?id=eq." + o.id, { method: "PATCH", body: { collateral: Object.assign({}, c, { state: st, paid_sig: sig }, held ? { held } : {}) } });
  const l = await listingRow(o.listing_id); if (l && l.collateral && l.collateral.state === "paying") await patchListing(l.id, { collateral: Object.assign({}, l.collateral, { state: st === "returned" ? "returned_after_sale" : st }) });
  try { await A.sb("chat_messages", { method: "POST", body: { room: "order:" + o.id, kind: "sys", body: held ? "Seller's collateral: paid out, but one of the accounts can't receive USDC. Dentro holds that part and will return it by hand." : "Seller's collateral: paid out." } }); } catch (_) {}
}
module.exports = { onBondPaid, enabled, toBuyerBps, prepare, submit, reconcile, withdraw, withdrawMine, lockFor, onPaid, onSettled, split, pubView, sellerView, MIN, MAX };
