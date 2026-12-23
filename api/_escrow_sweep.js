// Escrow executor ("sweep"). The Sides program has two exits that anyone may trigger once a deadline has passed:
//   auto_release          no dispute, event end + 24 h reached                    -> seller paid (minus fees)
//   refund_stale_dispute  dispute not decided within 30 days of the freeze        -> buyer refunded in full (no fees)
// Nobody ran them before: this module does, signing with the Sides operator key (fee payer only, it gets no money),
// and keeps Supabase in sync with what really happened on-chain (also for orders settled outside the app).
// Called every 5 minutes by Dentro's server (both apps) and, as a safety net, once a day by Vercel Cron: GET /api/orders?action=sweep with "Authorization: Bearer $CRON_SECRET".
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
function decodeSettled(logs, orderAddr) { const r = decodeLogs(logs, orderAddr); return r.out && r.held.length ? Object.assign(r.out, { held: r.held }) : r.out; }
function decodeLogs(logs, orderAddr) {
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
  return { out, held };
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
const getTx = sig => X.conn().getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
const settledIn = (tx, orderAddr) => tx && tx.meta && !tx.meta.err ? decodeSettled(tx.meta.logMessages, orderAddr) || settledFromIx(tx, orderAddr) : null;
// the settlement of one known transaction (a node may need a moment to serve it)
async function readSettlement(sig, orderAddr) {
  for (let k = 0; k < 3; k++) { const tx = await getTx(sig).catch(() => null); if (tx) return settledIn(tx, orderAddr); await new Promise(r => setTimeout(r, 400)); }
  return null;
}
// Money of a payout that ended in Dentro's treasury because its owner's USDC account can't be used. addr: the order, or the bond of an
// unsold listing. -> [{ owner, usdc }] | null (none, or the transaction can't be read)
async function heldIn(sig, addr) {
  for (let k = 0; k < 3; k++) {
    const tx = await getTx(sig).catch(() => null);
    if (tx && tx.meta) { const ev = settledIn(tx, addr), h = ev && ev.held || decodeLogs(tx.meta.logMessages, addr).held; return h && h.length ? h : null; }
    await new Promise(r => setTimeout(r, 400));
  }
  return null;
}
// After ANY payout of an order: if part of it ended in the treasury, write the debt down (orders.resolution.held, Admin > Disputes shows
// it), and tell its owner. Without this the app said "refunded" and nobody knew. -> held | null. Never throws.
async function noteHeld(o, sig) {
  try {
    const ev = await readSettlement(sig, o.escrow_order), held = ev && ev.held || null;
    const cur = ((await A.sb("orders?id=eq." + o.id + "&select=resolution,buyer_id,seller_id,buyer_wallet,seller_wallet")) || [])[0]; if (!cur) return held;
    const res = Object.assign({}, cur.resolution || {}); delete res.held_check;
    if (held) res.held = held; else if (!ev) Object.assign(res, { held_check: "pending", sig });
    if (held || !ev || (cur.resolution || {}).held_check) await A.sb("orders?id=eq." + o.id, { method: "PATCH", body: { resolution: res } });
    if (held) await tellHeld(o.id, cur, held);
    return held;
  } catch (_) { return null; }
}
async function tellHeld(id, o, held) {
  for (const h of held) {
    const who = h.owner === o.buyer_wallet ? "buyer" : h.owner === o.seller_wallet ? "seller" : null, amt = h.usdc ? h.usdc + " USDC" : "part of the money";
    try { await A.sb("chat_messages", { method: "POST", body: { room: "order:" + id, kind: "sys", body: "The " + (who || "owner") + "'s USDC account can't receive money (frozen, or no longer theirs) · Dentro is holding " + amt + " for them and will return it by hand" } }); } catch (_) {}
    if (who) await require("./_inbox").notify(who === "buyer" ? o.buyer_id : o.seller_id, "info", "Dentro is holding your money", "Your USDC account can't receive it (frozen, or no longer yours). " + amt + " is safe with Dentro: we'll contact you to return it.", "#orders/" + id, "held:" + id);
  }
}
// The transaction that settled an escrow, newest first from "from" (a signature), one page of 40 per call: somebody may bury it under
// transactions that only mention the order. page.next = where to go on next time.
async function findSettlement(orderAddr, from, page) {
  const c = X.conn(), sigs = await c.getSignaturesForAddress(X.pk(orderAddr), Object.assign({ limit: 40 }, from ? { before: from } : {}), "confirmed");
  const ok = sigs.filter(s => !s.err);
  for (let i = 0; i < ok.length; i += 8) {
    const txs = await Promise.all(ok.slice(i, i + 8).map(s => getTx(s.signature)));
    for (let k = 0; k < txs.length; k++) { const s = ok[i + k], ev = settledIn(txs[k], orderAddr); if (ev) return Object.assign(ev, { sig: s.signature, at: s.blockTime ? new Date(s.blockTime * 1000).toISOString() : nowIso() }); }
  }
  if (page && sigs.length === 40) page.next = sigs[39].signature;
  return null;
}
// Supabase patch for a settled order.
function outcome(ev) {
  const toSeller = ev.to_seller > 0, toBuyer = ev.to_buyer > 0;
  const pct = ev.seller_share_bps !== null && ev.seller_share_bps !== undefined ? Math.round(ev.seller_share_bps / 100) : toSeller ? 100 : 0;
  const resolution = { to: toSeller && toBuyer ? "split" : toSeller ? "seller" : "buyer", pct, by: BY[ev.reason] || "chain", reason: ev.reason, at: ev.at || nowIso(), sig: ev.sig };
  if (ev.held) resolution.held = ev.held;
  if (ev.held_check) resolution.held_check = "pending"; // paid, but the transaction couldn't be read yet (sweep, step 7)
  // Arbiter decisions reconciled here (e.g. the admin's transaction confirmed after the request timed out) keep the
  // complaint outcome that the anti-abuse counter (api/orders.js lostComplaints) reads.
  if (ev.reason === "arbiter_resolved") resolution.complaint = pct === 100 ? "lost" : pct === 0 ? "won" : "split";
  return { state: toSeller ? "released" : "refunded", resolution };
}
async function syncRow(row, ev) {
  const out = outcome(ev);
  // paid second and never claimed: the escrow paid the seller. It is not a sale (the listing has another buyer): closed, with the reason.
  if (row.state === "refund_due" && out.state === "released") { out.state = "expired"; out.resolution.reason = "paid_second_not_claimed"; }
  const sigs = (row.sigs || []).filter(x => x.sig !== ev.sig && x.k !== "scan").concat([{ k: ev.reason, sig: ev.sig, st: "confirmed", at: ev.at || nowIso() }]);
  const r = await A.sb("orders?id=eq." + row.id + "&state=in.(paid,issue,dispute,refund_due)&select=id,state", { method: "PATCH", headers: { prefer: "return=representation" },
    body: { state: out.state, closed_at: ev.at || nowIso(), updated_at: nowIso(), resolution: out.resolution, sigs, pending_kind: null, pending_msg_hash: null, pending_until: null } });
  if (r && r[0]) { try { await A.sb("chat_messages", { method: "POST", body: { room: "order:" + row.id, body: CHAT[ev.reason] || "Order settled on-chain", kind: "sys" } }); } catch (_) {} }
  if (r && r[0] && ev.held) { const o = ((await A.sb("orders?id=eq." + row.id + "&select=buyer_id,seller_id,buyer_wallet,seller_wallet").catch(() => [])) || [])[0]; if (o) await tellHeld(row.id, o, ev.held); }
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
  return X.serverTx(ixs);
}

// opts: { dry: bool, max: number of payouts per run, budgetMs }
// Order matters: what is due is paid FIRST. Bookkeeping comes after, with its own time and page limits, so nobody can hold back other
// people's money by making one order slow to read (23-dic).
async function sweep(opts) {
  opts = opts || {};
  const t0 = Date.now(), budget = opts.budgetMs || 20000, max = Math.min(opts.max || 24, 40), left = () => budget - (Date.now() - t0);
  if (!X.net().escrow) return { ok: true, skipped: "escrow_coming_soon", network: X.net().network }; // main app before the program exists
  const c = X.conn(), PID = X.PROGRAM_ID, pid = X.pk(PID), O = require("./orders"), R = require("./_race");
  const slot = await c.getSlot("confirmed"); const now = await c.getBlockTime(slot); // chain clock: what the program checks
  const accs = await c.getProgramAccounts(pid, { commitment: "confirmed", filters: [{ dataSize: ORDER_SIZE }] });
  const onchain = new Map(accs.map(a => [a.pubkey.toBase58(), X.parseOrder(a.account.data)]));
  const SEL = "&select=id,state,escrow_order,sigs,pending_kind,pending_until,updated_at,listing_id";
  const rows = (await A.sb("orders?state=in.(paid,issue,dispute,refund_due)&escrow_order=not.is.null" + SEL + "&order=paid_at.asc.nullsfirst&limit=1000")) || [];
  const byAddr = new Map(rows.map(r => [r.escrow_order, r]));
  const rep = { ok: true, dry: !!opts.dry, chain_time: new Date(now * 1000).toISOString(), onchain_open: onchain.size, db_open: rows.length, done: [], reconciled: [], recovered: [], adopted: [], unmatched: [], held: [], held_by_treasury: [], skipped: [], errors: [] };
  const inFlight = r => r && r.pending_kind && (r.sigs || []).some(x => x.st === "sent" && x.k === r.pending_kind) && Date.parse(r.updated_at) > Date.now() - 600e3;
  const fail = (o, e) => rep.errors.push(Object.assign(o, { error: String(e && e.message || e).slice(0, 160), detail: e && e.detail ? String(e.detail).slice(0, 200) : undefined }));

  // 1. The chain and Supabase must tell the same story.
  // 1a. frozen on-chain by the buyer, still "paid" here: open the complaint (the seller and Dentro must know)
  for (const row of rows) {
    const on = onchain.get(row.escrow_order); if (row.state !== "paid" || !on || on.status !== "disputed" || inFlight(row) || left() < 14000) continue;
    try { if (opts.dry || await O.adoptDispute(row.id)) { rep.adopted.push(row.id); if (!opts.dry) row.state = "dispute"; } } catch (e) { fail({ id: row.id, step: "adopt" }, e); }
  }
  // 1b. money in the escrow that no open order explains: a payment whose answer got lost, or one that landed late
  const orphans = [...onchain.keys()].filter(a => !byAddr.has(a)), known = new Map();
  for (let i = 0; i < orphans.length; i += 40) for (const r of (await A.sb("orders?escrow_order=in.(" + orphans.slice(i, i + 40).join(",") + ")" + SEL + "&limit=40").catch(() => [])) || []) known.set(r.escrow_order, r);
  for (const addr of orphans) {
    const on = onchain.get(addr), r = known.get(addr);
    if (!r) { rep.unmatched.push({ order: addr, why: "not_in_db" }); continue; }
    if (r.state === "offer") continue; // step 3
    if (inFlight(r) || (r.state === "pending" && Date.parse(r.pending_until || 0) > Date.now())) continue; // being paid right now
    if (!["pending", "expired"].includes(r.state)) { rep.unmatched.push({ order: addr, id: r.id, why: "closed_in_db", state: r.state }); continue; }
    if (opts.dry) { rep.recovered.push({ id: r.id, dry: true }); continue; }
    if (left() < 12000) { rep.skipped.push({ id: r.id, why: "next_run" }); continue; }
    try {
      if (on.status === "offer") { // an offer we had given up on did lock its money: give it back
        await A.sb("orders?id=eq." + r.id + "&state=in.(pending,expired)", { method: "PATCH", body: { state: "offer", pending_kind: null, pending_msg_hash: null, pending_until: null, updated_at: nowIso() } });
        await require("./_offers").refundById(r.id); rep.recovered.push({ id: r.id, as: "offer_refunded" });
      } else {
        await O.finishIfLanded(r.id); const n = ((await A.sb("orders?id=eq." + r.id + SEL)) || [])[0] || r;
        if (["pending", "expired"].includes(n.state)) rep.unmatched.push({ order: addr, id: r.id, why: "not_recorded", state: n.state });
        else { rep.recovered.push({ id: r.id, as: n.state }); byAddr.set(addr, n); rows.push(n); if (n.state === "paid" && on.status === "disputed" && await O.adoptDispute(n.id)) { n.state = "dispute"; rep.adopted.push(n.id); } }
      }
    } catch (e) { fail({ id: r.id, step: "recover" }, e); }
  }

  // 2. Escrows whose deadline has passed: send them all, then wait once for the whole batch.
  let sent = 0; const batch = [];
  for (const [addr, on] of [...onchain].sort((a, b) => a[1].release_at - b[1].release_at)) {
    const name = due(on, now); if (!name) continue;
    if (name === "cancel_offer" && known.has(addr) && require("./_offers").live()) continue; // step 3 tells the buyer too
    const row = byAddr.get(addr) || null;
    if (row && inFlight(row)) { rep.skipped.push({ order: addr, id: row.id, why: "user_tx_in_flight" }); continue; }
    // Never pay a seller while Supabase records a complaint that (legacy) did not freeze the escrow on-chain.
    // Audit 2026-12-03: and never pay a seller automatically for an escrow that Supabase does not show as a paid order
    // (payment that landed after the buyer cancelled, orders created outside the app...). Sides looks at those by hand;
    // the exit stays permissionless on-chain, this executor just doesn't take that decision alone.
    if (name === "auto_release" && (!row || row.state !== "paid")) { rep.held.push({ order: addr, id: row ? row.id : null, state: row ? row.state : null, why: row ? (row.state === "refund_due" ? "paid_second_not_refunded" : "buyer_reported_problem") : "not_a_paid_order_in_db" }); continue; }
    const item = { order: addr, id: row ? row.id : null, action: name, release_at: new Date(on.release_at * 1000).toISOString() };
    if (opts.dry) { rep.done.push(Object.assign(item, { dry: true })); continue; }
    if (sent >= max || left() < 9000) { rep.skipped.push(Object.assign(item, { why: "next_run" })); continue; }
    try { item.sig = await execute(name, addr, on); item.url = X.explorer(item.sig); sent++; batch.push({ item, row, on, name, addr }); }
    catch (e) { fail(item, e); }
  }
  if (batch.length) {
    const st = await X.waitMany(batch.map(b => b.item.sig), 12000);
    await inParallel(batch, 6, async b => {
      b.item.st = st[b.item.sig]; rep.done.push(b.item);
      if (b.item.st !== "confirmed" || !b.row) return; // not confirmed yet: step 4 of a later run reads what happened
      try {
        const rel = b.name === "auto_release", ev = await readSettlement(b.item.sig, b.addr).catch(() => null), held = ev && ev.held;
        if (held) rep.held_by_treasury.push({ id: b.row.id, order: b.addr, sig: b.item.sig, held });
        b.item.db = await syncRow(b.row, { held: held || undefined, held_check: !ev, reason: IX_FOR[b.name], seller_share_bps: null, to_seller: rel ? b.on.price - b.on.seller_fee : 0, to_buyer: rel ? 0 : b.on.price + b.on.buyer_fee, to_treasury: rel ? b.on.buyer_fee + b.on.seller_fee : 0, sig: b.item.sig, at: nowIso() });
      } catch (e) { fail({ id: b.row.id, step: "record" }, e); }
    });
  }
  // 3. 8-dic offers known to Supabase: expired / listing gone -> refund, accepted on-chain -> finish (api/_offers.js)
  if (!opts.dry) { try { await require("./_offers").sweep(rep, Math.max(2000, left() - 6000)); } catch (e) { fail({ step: "offers" }, e); } }

  // 4. Supabase says open but the escrow account is gone: settled outside this run -> read what happened from the chain. Rows never
  // looked at go first; one that is buried under other transactions advances a page per run and never blocks the rest.
  const scan = r => (r.sigs || []).find(x => x.k === "scan");
  const gone = rows.filter(r => !onchain.has(r.escrow_order) && !inFlight(r)).sort((a, b) => (scan(a) ? 1 : 0) - (scan(b) ? 1 : 0) || Date.parse(a.updated_at || 0) - Date.parse(b.updated_at || 0));
  const until = Date.now() + Math.max(3000, Math.min(8000, left()));
  for (const row of gone) {
    if (Date.now() > until) { rep.skipped.push({ id: row.id, why: "time_budget" }); continue; }
    try {
      // Escrows of a previous program id (devnet 5ZN2… before the minimal escrow, 3-dic) are still open there: not ours.
      const acc = await c.getAccountInfo(X.pk(row.escrow_order));
      if (acc && !acc.owner.equals(pid)) {
        // 9-dic: test orders paid into a RETIRED devnet program (5ZN2…, replaced on 3-dic) were skipped forever, so the
        // app kept showing them as "complaint open" although the current program can never settle them. Close them in
        // the database as expired with the reason; the test money stays in the retired program (devnet, no value).
        // Never on mainnet, never for an unknown program.
        const owner = acc.owner.toBase58();
        if (!X.net().main && RETIRED_DEVNET.includes(owner)) { rep.reconciled.push({ id: row.id, reason: "retired_program", owner, db: opts.dry ? "dry" : await retireRow(row, owner) }); continue; }
        // SOL sent to the address of a closed order opens an empty account there: the order is still closed
        if (!acc.owner.equals(X.pk("11111111111111111111111111111111"))) { rep.skipped.push({ id: row.id, why: "other_program", owner }); continue; }
      } else if (acc) continue; // paid between the first read and now: open, nothing to read
      const page = {}, ev = await findSettlement(row.escrow_order, scan(row) && scan(row).sig, page);
      if (!ev) {
        if (page.next && !opts.dry) await A.sb("orders?id=eq." + row.id, { method: "PATCH", body: { sigs: (row.sigs || []).filter(x => x.k !== "scan").concat([{ k: "scan", st: "scan", sig: page.next, at: nowIso() }]) } });
        else if (scan(row) && !opts.dry) await A.sb("orders?id=eq." + row.id, { method: "PATCH", body: { sigs: (row.sigs || []).filter(x => x.k !== "scan") } }); // reached the end: start again
        rep.errors.push({ id: row.id, error: page.next ? "settlement_not_found_yet" : "closed_without_event" }); continue;
      }
      if (ev.held) rep.held_by_treasury.push({ id: row.id, order: row.escrow_order, sig: ev.sig, held: ev.held });
      rep.reconciled.push({ id: row.id, reason: ev.reason, sig: ev.sig, url: X.explorer(ev.sig), db: opts.dry ? "dry" : await syncRow(row, ev) });
    } catch (e) { fail({ id: row.id }, e); }
  }
  if (opts.dry) { rep.ms = Date.now() - t0; return rep; }

  // 5. Paid second (refund_due). Frozen by the buyer: Dentro's refund is retried. Not yet: remind them every day, the money must be
  // claimed before the seller's payout date.
  for (const row of rows.filter(r => r.state === "refund_due" && onchain.has(r.escrow_order) && !inFlight(r))) {
    if (left() < 1000) break; const on = onchain.get(row.escrow_order);
    try {
      const o = ((await A.sb("orders?id=eq." + row.id + "&select=*")) || [])[0]; if (!o || o.state !== "refund_due") continue;
      if (on.status === "disputed") { const u = await R.refund(o, { pending_kind: null, pending_msg_hash: null, pending_until: null }); rep.done.push({ id: row.id, action: "refund_second", db: u && u.state }); continue; }
      if (now >= on.release_at) continue;
      const ref = "race:" + o.id + ":" + nowIso().slice(0, 10), seen = (await A.sb("notifications?profile_id=eq." + o.buyer_id + "&ref=eq." + ref + "&select=id&limit=1").catch(() => [1])) || [];
      if (!seen.length) await require("./_inbox").notify(o.buyer_id, "info", "Your money is waiting · get it back", "Open the order and tap \"Get my money back\" before " + new Date(on.release_at * 1000).toISOString().slice(0, 10) + ".", "#orders/" + o.id, ref);
    } catch (e) { fail({ id: row.id, step: "refund_second" }, e); }
  }
  // 6. 22-dic: collateral of settled orders that couldn't be paid then (contract: pay_bond). Missing accounts are created.
  if (X.net().collateral) {
    try {
      const bs = (await c.getProgramAccounts(pid, { commitment: "confirmed", filters: [{ dataSize: X.BOND_SIZE }] })).filter(a => X.bondBuyer(a.account.data));
      const cfg = bs.length ? await X.config() : null; rep.bonds_pending = [];
      for (const a of bs) {
        const addr = a.pubkey.toBase58(); if (sent >= max || left() < 1000) { rep.bonds_pending.push({ bond: addr, why: "next_run" }); continue; }
        try {
          const b = await X.readBond(addr); if (!b) continue; sent++;
          const sig = await X.serverTx([...await X.ixAtas(cfg.operator, cfg.mint, [b.seller, b.buyer]), X.ixPayBond(cfg, b)]), st = await X.waitSig(sig, 12000);
          rep.done.push({ bond: addr, action: "pay_bond", sig, st }); if (st !== "confirmed") continue;
          const held = await heldIn(sig, b.order); if (held) rep.held_by_treasury.push({ bond: addr, order: b.order, sig, held });
          await require("./_collateral").onBondPaid(addr, sig);
        } catch (e) { rep.bonds_pending.push({ bond: addr, why: String(e.message || e).slice(0, 120) }); }
      }
    } catch (e) { fail({ step: "bonds" }, e); }
  }
  // 7. payouts whose transaction couldn't be read at that moment: did it all reach its owner?
  for (const o of (await A.sb("orders?resolution->>held_check=eq.pending&select=id,escrow_order,buyer_id,seller_id,buyer_wallet,seller_wallet,resolution&limit=10").catch(() => [])) || []) {
    if (left() < 1000) break; try { const h = await noteHeld(o, o.resolution.sig); if (h) rep.held_by_treasury.push({ id: o.id, order: o.escrow_order, sig: o.resolution.sig, held: h }); } catch (_) {}
  }
  // 8. checkouts nobody finished: the listing is the seller's again (it could be neither removed nor repriced)
  for (const l of (await A.sb("listings?status=eq.reserved&reserved_until=lt." + new Date(Date.now() - 60e3).toISOString() + "&select=id&limit=20").catch(() => [])) || []) {
    if (left() < 1000) break;
    try { if (!(await O.freeStale(l.id))) await A.sb("listings?id=eq." + l.id + "&status=eq.reserved&reserved_until=lt." + nowIso(), { method: "PATCH", body: { status: "active", reserved_until: null } }); } catch (e) { fail({ listing: l.id, step: "free" }, e); }
  }
  rep.ms = Date.now() - t0;
  return rep;
}
async function inParallel(xs, n, f) { const q = xs.slice(); await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await f(q.shift()); })); }
// Vercel Cron sends "Authorization: Bearer <CRON_SECRET>".
function authorized(req) {
  const s = process.env.CRON_SECRET; if (!s || s.length < 16) return false;
  const h = String((req.headers && req.headers.authorization) || "");
  const a = Buffer.from(h), b = Buffer.from("Bearer " + s);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
module.exports = { sweep, due, decodeSettled, settledFromIx, outcome, authorized, findSettlement, readSettlement, heldIn, noteHeld };
