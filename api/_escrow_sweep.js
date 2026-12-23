// Escrow executor ("sweep"). The Sides program has two exits that anyone may trigger once a deadline has passed:
//   auto_release          no dispute, event end + 24 h reached                    -> seller paid (minus fees)
//   refund_stale_dispute  dispute not decided within 30 days of the freeze        -> buyer refunded in full (no fees)
// Nobody ran them before: this module does, signing with the Sides operator key (fee payer only, it gets no money),
// and keeps Supabase in sync with what really happened on-chain (also for orders settled outside the app).
// Called by Vercel Cron once a day: GET /api/orders?action=sweep with "Authorization: Bearer $CRON_SECRET".
const crypto = require("crypto");
const A = require("./_auth");
const X = require("./_chain");
const nowIso = () => new Date().toISOString();
const REASONS = ["buyer_confirmed", "arbiter_resolved", "auto_released", "refunded_undelivered", "cancelled_by_seller", "dispute_timed_out", "offer_cancelled", "offer_expired"];
const BY = { offer_cancelled: "Dentro", offer_expired: "auto", buyer_confirmed: "buyer", arbiter_resolved: "Sides", auto_released: "auto", refunded_undelivered: "auto", cancelled_by_seller: "seller", dispute_timed_out: "auto" };
const CHAT = {
  auto_released: "24 h after the event nobody reported a problem · the escrow paid the seller automatically",
  refunded_undelivered: "The ticket wasn't delivered in time · the buyer got a full refund on-chain (no fees)",
  dispute_timed_out: "Dentro didn't decide within 30 days · the buyer got a full refund on-chain (no fees)",
  cancelled_by_seller: "The seller cancelled the sale · the buyer got a full refund on-chain (no fees)",
  buyer_confirmed: "Buyer confirmed it worked · seller paid",
  arbiter_resolved: "Dentro decision settled on-chain",
};
const IX_FOR = { auto_release: "auto_released", refund_stale_dispute: "dispute_timed_out", cancel_offer: "offer_expired" };
const ORDER_SIZE = X.ORDER_SIZE;
const EV_HELD = crypto.createHash("sha256").update("event:HeldByTreasury").digest().subarray(0, 8);
const EV_SETTLED = crypto.createHash("sha256").update("event:Settled").digest().subarray(0, 8);

// Which permissionless exit is due for an on-chain order at chain time `now` (seconds), if any.
function due(on, now) {
  if (on.status === "delivered" && now >= on.release_at) return "auto_release";
  if (on.status === "disputed" && on.dispute_refund_at > 0 && now >= on.dispute_refund_at) return "refund_stale_dispute";
  if (on.status === "offer" && on.offer_expires_at > 0 && now >= on.offer_expires_at) return "cancel_offer"; // 8-dic: unanswered offer -> buyer refunded
  return null;
}
// Settled event (Anchor "Program data:" log): order (32), reason u8, share_bps u16, to_seller, to_buyer, to_treasury (u64 LE).
// reason: 0 buyer withdrew the complaint, 1 arbiter, 2 auto release, 5 dispute timed out (3/4 were exits of the old program).
// Audit 2026-12-03: only trust "Program data:" lines emitted while the Sides escrow program is the running program.
// Any program can print a "Program data:" line, so a transaction that merely mentions the order address (after it
// was settled) could otherwise plant a fake OrderSettled and make Supabase record the wrong outcome.
function decodeSettled(logs, orderAddr) {
  const stack = [], held = []; let out = null;
  for (const l of logs || []) {
    let inv = /^Program (\w+) invoke \[\d+\]$/.exec(l); if (inv) { stack.push(inv[1]); continue; }
    if (/^Program \w+ (success|failed)/.test(l)) { stack.pop(); continue; }
    const m = /^Program data: ([A-Za-z0-9+/=]+)$/.exec(l); if (!m) continue;
    if (stack[stack.length - 1] !== X.PROGRAM_ID) continue; // (getter: program id of this deployment's network)
    const b = Buffer.from(m[1], "base64");
    // 22-dic: part of the money went to the treasury because its owner's USDC account can't be used -> Dentro returns it by hand
    if (b.length >= 80 && b.subarray(0, 8).equals(EV_HELD)) { if (!orderAddr || X.pk(b.subarray(8, 40)).toBase58() === orderAddr) held.push({ owner: X.pk(b.subarray(40, 72)).toBase58(), usdc: Number(b.readBigUInt64LE(72)) / 1e6 }); continue; }
    if (out || b.length < 8 + 32 + 1 + 2 + 24 || !b.subarray(0, 8).equals(EV_SETTLED)) continue;
    const order = X.pk(b.subarray(8, 40)).toBase58(); if (orderAddr && order !== orderAddr) continue;
    const ri = b[40], share = ri === 1 ? b.readUInt16LE(41) : null;
    out = { order, reason: REASONS[ri] || "unknown", seller_share_bps: share, to_seller: Number(b.readBigUInt64LE(43)), to_buyer: Number(b.readBigUInt64LE(51)), to_treasury: Number(b.readBigUInt64LE(59)) };
  }
  return out && held.length ? Object.assign(out, { held }) : out;
}
// 22-dic (contract review): Solana cuts a transaction's log at 10 KB, and anyone may send the final payout with enough junk before it
// to lose the event. The instruction itself is always there: read the outcome from it and from the token balances.
const SETTLE_IX = { resolve_dispute: 1, auto_release: 2, refund_stale_dispute: 5, cancel_offer: 6 };
const DISC = Object.fromEntries(Object.keys(SETTLE_IX).map(n => [crypto.createHash("sha256").update("global:" + n).digest().subarray(0, 8).toString("hex"), n]));
function settledFromIx(tx, orderAddr) {
  const m = tx.transaction.message, meta = tx.meta, ks = m.getAccountKeys ? m.getAccountKeys({ accountKeysFromLookups: meta.loadedAddresses }) : null; if (!ks) return null;
  const key = i => { const k = ks.get(i); return k ? k.toBase58() : null; };
  const ixs = (m.compiledInstructions || []).map(x => ({ p: x.programIdIndex, a: [...x.accountKeyIndexes], d: Buffer.from(x.data) }));
  for (const g of meta.innerInstructions || []) for (const x of g.instructions) ixs.push({ p: x.programIdIndex, a: [...x.accounts], d: Buffer.from(require("bs58").decode(x.data)) });
  for (const x of ixs) {
    if (key(x.p) !== X.PROGRAM_ID || x.a.length < 9 || key(x.a[2]) !== orderAddr) continue;
    const name = DISC[x.d.subarray(0, 8).toString("hex")]; if (!name) continue;
    const bal = (l, i) => { const b = (l || []).find(z => z.accountIndex === i); return b ? Number(b.uiTokenAmount.amount) : 0; }, got = i => Math.max(0, bal(meta.postTokenBalances, i) - bal(meta.preTokenBalances, i));
    const byBuyer = name === "resolve_dispute" && x.d.readUInt16LE(8) === 10000 && !!spl_ata(key(x.a[0]), key(x.a[4])), share = name === "resolve_dispute" ? x.d.readUInt16LE(8) : name === "auto_release" ? 10000 : 0;
    const out = { order: orderAddr, reason: REASONS[byBuyer ? 0 : SETTLE_IX[name]], seller_share_bps: name === "resolve_dispute" && !byBuyer ? share : null, to_seller: share > 0 ? Math.max(1, got(x.a[5])) : 0, to_buyer: share < 10000 ? Math.max(1, got(x.a[4])) : 0, to_treasury: got(x.a[6]), log_lost: true };
    // somebody who had to be paid received nothing: it is in the treasury
    if ((share > 0 && !got(x.a[5])) || (share < 10000 && !got(x.a[4]))) out.held = [{ owner: null, usdc: null, check: "log lost: compare the treasury in this transaction" }];
    return out;
  }
  return null;
}
const spl_ata = (owner, acc) => { try { return X.ata(X.pk(X.net().usdcMint), X.pk(owner)).toBase58() === acc; } catch (_) { return false; } };
async function findSettlement(orderAddr) {
  const c = X.conn();
  const sigs = await c.getSignaturesForAddress(X.pk(orderAddr), { limit: 40 }, "confirmed"); // deeper: spam after the settlement can't hide it
  for (const s of sigs) {
    if (s.err) continue;
    const tx = await c.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    const ev = tx && tx.meta && (decodeSettled(tx.meta.logMessages, orderAddr) || settledFromIx(tx, orderAddr));
    if (ev) return Object.assign(ev, { sig: s.signature, at: s.blockTime ? new Date(s.blockTime * 1000).toISOString() : nowIso() });
  }
  return null;
}
// Supabase patch for a settled order.
function outcome(ev) {
  const toSeller = ev.to_seller > 0, toBuyer = ev.to_buyer > 0;
  const pct = ev.seller_share_bps !== null && ev.seller_share_bps !== undefined ? Math.round(ev.seller_share_bps / 100) : toSeller ? 100 : 0;
  const resolution = { to: toSeller && toBuyer ? "split" : toSeller ? "seller" : "buyer", pct, by: BY[ev.reason] || "chain", reason: ev.reason, at: ev.at || nowIso(), sig: ev.sig };
  if (ev.held) resolution.held = ev.held;
  // Arbiter decisions reconciled here (e.g. the admin's transaction confirmed after the request timed out) keep the
  // complaint outcome that the anti-abuse counter (api/orders.js lostComplaints) reads.
  if (ev.reason === "arbiter_resolved") resolution.complaint = pct === 100 ? "lost" : pct === 0 ? "won" : "split";
  return { state: toSeller ? "released" : "refunded", resolution };
}
async function syncRow(row, ev) {
  const out = outcome(ev);
  const sigs = (row.sigs || []).filter(x => x.sig !== ev.sig).concat([{ k: ev.reason, sig: ev.sig, st: "confirmed", at: ev.at || nowIso() }]);
  const r = await A.sb("orders?id=eq." + row.id + "&state=in.(paid,issue,dispute,refund_due)&select=id,state", { method: "PATCH", headers: { prefer: "return=representation" },
    body: { state: out.state, closed_at: ev.at || nowIso(), updated_at: nowIso(), resolution: out.resolution, sigs, pending_kind: null, pending_msg_hash: null, pending_until: null } });
  if (r && r[0]) { try { await A.sb("chat_messages", { method: "POST", body: { room: "order:" + row.id, body: CHAT[ev.reason] || "Order settled on-chain", kind: "sys" } }); } catch (_) {} }
  // 15-dic: a payment that came second (refund_due) never had the ticket or the collateral: nothing else to undo
  if (row.state === "refund_due") return r && r[0] ? out.state : null;
  // 4-dic (Redox): refunded -> the ticket Dentro held goes back to the seller (once; api/_custody.js)
  if (r && r[0] && out.state === "refunded" && row.listing_id) await require("./_custody").returnToSeller(row.listing_id, "refunded", row.id).catch(() => null);
  // 5-dic: the order's collateral settled in the same instruction (back to the seller unless the arbiter decided for the buyer)
  if (r && r[0]) await require("./_collateral").onSettled(row.id, ev.reason, ev.seller_share_bps, ev.sig).catch(() => null);
  if (r && r[0] && out.state === "released") await require("./_points").grant(row.id).catch(() => null);
  return r && r[0] ? out.state : null;
}
// Devnet programs Dentro used before (escrows there can't be settled by the current program).
const RETIRED_DEVNET = ["5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2"];
async function retireRow(row, owner) {
  const at = nowIso();
  const r = await A.sb("orders?id=eq." + row.id + "&state=in.(paid,issue,dispute)&select=id,state", { method: "PATCH", headers: { prefer: "return=representation" },
    body: { state: "expired", closed_at: at, updated_at: at, pending_kind: null, pending_msg_hash: null, pending_until: null,
      resolution: { to: "none", by: "Dentro", reason: "retired_program", program: owner, at } } });
  if (r && r[0]) { try { await A.sb("chat_messages", { method: "POST", body: { room: "order:" + row.id, body: "This test order used an old version of the escrow, retired on 3 Dec · it's closed now and nothing can move on it", kind: "sys" } }); } catch (_) {} }
  return r && r[0] ? "expired" : null;
}
async function execute(name, addr, on) {
  const op = X.key("SIDES_OPERATOR_KEY");
  const o = { escrow_order: addr, mint: on.mint, treasury: on.treasury, rent_payer: on.rent_payer, buyer_wallet: on.buyer.toBase58(), seller_wallet: on.seller.toBase58() };
  // Settle needs both token accounts to exist, even for refunds: create them if missing (idempotent, paid by the operator).
  const ixs = [...await X.ixAtas(op.publicKey, on.mint, [o.seller_wallet, o.buyer_wallet]), X.ixSettle(null, name, op.publicKey, o)];
  const sig = await X.serverTx(ixs);
  return { sig, st: await X.waitSig(sig, 12000) };
}

// opts: { dry: bool, max: number of transactions per run, budgetMs }
async function sweep(opts) {
  opts = opts || {};
  const t0 = Date.now(), budget = opts.budgetMs || 20000, max = Math.min(opts.max || 8, 20);
  if (!X.net().escrow) return { ok: true, skipped: "escrow_coming_soon", network: X.net().network }; // main app before the program exists
  const c = X.conn(), PID = X.PROGRAM_ID, pid = X.pk(PID);
  const slot = await c.getSlot("confirmed"); const now = await c.getBlockTime(slot); // chain clock: what the program checks
  const accs = await c.getProgramAccounts(pid, { commitment: "confirmed", filters: [{ dataSize: ORDER_SIZE }] });
  const onchain = new Map(accs.map(a => [a.pubkey.toBase58(), X.parseOrder(a.account.data)]));
  const rows = (await A.sb("orders?state=in.(paid,issue,dispute,refund_due)&escrow_order=not.is.null&select=id,state,escrow_order,sigs,pending_kind,updated_at,listing_id&order=paid_at.asc.nullsfirst&limit=500")) || [];
  const byAddr = new Map(rows.map(r => [r.escrow_order, r]));
  const rep = { ok: true, dry: !!opts.dry, chain_time: new Date(now * 1000).toISOString(), onchain_open: onchain.size, db_open: rows.length, done: [], reconciled: [], held: [], held_by_treasury: [], skipped: [], errors: [] };
  const inFlight = r => r && r.pending_kind && (r.sigs || []).some(x => x.st === "sent") && Date.parse(r.updated_at) > Date.now() - 600e3;

  // 1. Supabase says open but the escrow account is gone: settled outside this run -> read the OrderSettled event.
  for (const row of rows) {
    if (onchain.has(row.escrow_order) || inFlight(row)) continue;
    if (Date.now() - t0 > budget) { rep.skipped.push({ id: row.id, why: "time_budget" }); continue; }
    try {
      // Escrows of a previous program id (devnet 5ZN2… before the minimal escrow, 3-dic) are still open there: not ours.
      const acc = await c.getAccountInfo(X.pk(row.escrow_order));
      if (acc && !acc.owner.equals(pid)) {
        // 9-dic: test orders paid into a RETIRED devnet program (5ZN2…, replaced on 3-dic) were skipped forever, so the
        // app kept showing them as "complaint open" although the current program can never settle them. Close them in
        // the database as expired with the reason; the test money stays in the retired program (devnet, no value).
        // Never on mainnet, never for an unknown program.
        const owner = acc.owner.toBase58();
        if (!X.net().main && RETIRED_DEVNET.includes(owner)) {
          rep.reconciled.push({ id: row.id, reason: "retired_program", owner, db: opts.dry ? "dry" : await retireRow(row, owner) });
          continue;
        }
        rep.skipped.push({ id: row.id, why: "other_program", owner }); continue;
      }
      const ev = await findSettlement(row.escrow_order);
      if (!ev) { rep.errors.push({ id: row.id, error: "closed_without_event" }); continue; }
      if (ev.held) rep.held_by_treasury.push({ id: row.id, order: row.escrow_order, sig: ev.sig, held: ev.held });
      rep.reconciled.push({ id: row.id, reason: ev.reason, sig: ev.sig, url: X.explorer(ev.sig), db: opts.dry ? "dry" : await syncRow(row, ev) });
    } catch (e) { rep.errors.push({ id: row.id, error: String(e.message || e).slice(0, 120) }); }
  }
  // 1b. 8-dic offers known to Supabase: expired / listing gone -> refund, accepted on-chain -> finish (api/_offers.js)
  if (!opts.dry) { try { await require("./_offers").sweep(rep, Math.max(2000, budget - (Date.now() - t0) - 4000)); } catch (e) { rep.errors.push({ offers: String(e.message || e).slice(0, 120) }); } }
  // 2. Open escrows whose deadline has passed (also orders not in Supabase: the exits are permissionless anyway).
  let sent = 0;
  for (const [addr, on] of onchain) {
    const name = due(on, now); if (!name) continue;
    if (name === "cancel_offer" && rep.offers && !(await c.getAccountInfo(X.pk(addr)).catch(() => null))) continue; // refunded a moment ago (1b)
    const row = byAddr.get(addr) || null;
    if (row && inFlight(row)) { rep.skipped.push({ order: addr, id: row.id, why: "user_tx_in_flight" }); continue; }
    // Never pay a seller while Supabase records a complaint that (legacy) did not freeze the escrow on-chain.
    // Audit 2026-12-03: and never pay a seller automatically for an escrow that Supabase does not show as a paid order
    // (payment that landed after the buyer cancelled, orders created outside the app...). Sides looks at those by hand;
    // the exit stays permissionless on-chain, this executor just doesn't take that decision alone.
    if (name === "auto_release" && (!row || row.state !== "paid")) { rep.held.push({ order: addr, id: row ? row.id : null, state: row ? row.state : null, why: row ? "buyer_reported_problem" : "not_a_paid_order_in_db" }); continue; }
    const item = { order: addr, id: row ? row.id : null, action: name, release_at: new Date(on.release_at * 1000).toISOString() };
    if (opts.dry) { rep.done.push(Object.assign(item, { dry: true })); continue; }
    if (sent >= max || Date.now() - t0 > budget) { rep.skipped.push(Object.assign(item, { why: "next_run" })); continue; }
    sent++;
    try {
      const { sig, st } = await execute(name, addr, on);
      Object.assign(item, { sig, url: X.explorer(sig), st });
      if (st === "confirmed" && row) {
        const toSeller = name === "auto_release" ? on.price - on.seller_fee : 0;
        const ev = await findSettlement(addr).catch(() => null), held = ev && ev.held; if (held) rep.held_by_treasury.push({ id: row.id, order: addr, sig, held });
        item.db = await syncRow(row, { held: held || undefined, reason: IX_FOR[name], seller_share_bps: null, to_seller: toSeller, to_buyer: name === "auto_release" ? 0 : on.price + on.buyer_fee, to_treasury: name === "auto_release" ? on.buyer_fee + on.seller_fee : 0, sig, at: nowIso() });
      }
      rep.done.push(item);
    } catch (e) { rep.errors.push(Object.assign(item, { error: String(e.message || e).slice(0, 160), detail: e.detail ? String(e.detail).slice(0, 200) : undefined })); }
  }
  // 3. 22-dic: collateral of settled orders that couldn't be paid then (contract: pay_bond). Missing accounts are created.
  if (X.net().collateral && !opts.dry) {
    try {
      const bs = (await c.getProgramAccounts(pid, { commitment: "confirmed", filters: [{ dataSize: X.BOND_SIZE }] })).filter(a => X.bondBuyer(a.account.data));
      const cfg = bs.length ? await X.config() : null; rep.bonds_pending = [];
      for (const a of bs) {
        const addr = a.pubkey.toBase58(); if (sent >= max || Date.now() - t0 > budget) { rep.bonds_pending.push({ bond: addr, why: "next_run" }); continue; }
        try { sent++; const b = await X.readBond(addr); if (!b) continue; const sig = await X.serverTx([...await X.ixAtas(cfg.operator, cfg.mint, [b.seller, b.buyer]), X.ixPayBond(cfg, b)]); rep.done.push({ bond: addr, action: "pay_bond", sig, st: await X.waitSig(sig, 12000) }); }
        catch (e) { rep.bonds_pending.push({ bond: addr, why: String(e.message || e).slice(0, 120) }); }
      }
    } catch (e) { rep.errors.push({ bonds: String(e.message || e).slice(0, 120) }); }
  }
  rep.ms = Date.now() - t0;
  return rep;
}
// Vercel Cron sends "Authorization: Bearer <CRON_SECRET>".
function authorized(req) {
  const s = process.env.CRON_SECRET; if (!s || s.length < 16) return false;
  const h = String((req.headers && req.headers.authorization) || "");
  const a = Buffer.from(h), b = Buffer.from("Bearer " + s);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
module.exports = { sweep, due, decodeSettled, settledFromIx, outcome, authorized, findSettlement };
