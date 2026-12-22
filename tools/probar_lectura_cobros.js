// Offline test (22-dic-2026, contract review): how the app reads a payout from the chain (api/_escrow_sweep.js). Even when the log of
// the transaction was cut on purpose the outcome is right, and money left in the treasury because its owner's account can't be
// used is always reported. Usage: node tools/probar_lectura_cobros.js
const crypto = require("crypto"), W = require("@solana/web3.js"), X = require("../api/_chain"), S = require("../api/_escrow_sweep");
const k = () => W.Keypair.generate().publicKey, buyer = k(), seller = k(), op = k(), arb = k(), treasury = k(), mint = X.pk(X.net().usdcMint), order = X.orderPda(buyer, 77), addr = order.toBase58();
const o = { escrow_order: addr, mint, treasury, rent_payer: op, buyer_wallet: buyer.toBase58(), seller_wallet: seller.toBase58() };
const h8 = s => crypto.createHash("sha256").update(s).digest().subarray(0, 8), u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; }, u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const log = (...evs) => ["Program " + X.PROGRAM_ID + " invoke [1]", ...evs.map(e => "Program data: " + e.toString("base64")), "Program " + X.PROGRAM_ID + " success"];
const settled = (r, sh, a, b, c) => Buffer.concat([h8("event:Settled"), order.toBuffer(), Buffer.from([r]), u16(sh), u64(a), u64(b), u64(c)]);
const held = (who, n, ord) => Buffer.concat([h8("event:HeldByTreasury"), (ord || order).toBuffer(), who.toBuffer(), u64(n)]);
function tx(name, caller, bps, gets, inner) { // gets: [buyer, seller, treasury] base units received
  const t = new W.Transaction({ feePayer: op, recentBlockhash: "11111111111111111111111111111111" }), ix = X.ixSettle(null, name, caller, o, bps === undefined ? undefined : X.bpsArg(bps));
  t.add(inner ? new W.TransactionInstruction({ programId: k(), keys: ix.keys.concat([{ pubkey: ix.programId, isSigner: false, isWritable: false }]), data: Buffer.alloc(1) }) : ix);
  const message = t.compileMessage(), at = a => message.accountKeys.findIndex(z => z.equals(a)), accs = [X.ata(mint, buyer), X.ata(mint, seller), treasury].map(at), B = d => accs.map((i, n) => ({ accountIndex: i, uiTokenAmount: { amount: String(1000 + (d ? gets[n] : 0)) } }));
  const innerInstructions = inner ? [{ index: 0, instructions: [{ programIdIndex: at(ix.programId), accounts: ix.keys.map(z => at(z.pubkey)), data: require("bs58").encode(ix.data) }] }] : [];
  return { transaction: { message }, meta: { preTokenBalances: B(false), postTokenBalances: B(true), innerInstructions, logMessages: ["Log truncated"] } };
}
let fail = 0; const t = (n, ok) => { if (!ok) fail++; console.log((ok ? "PASS " : "FAIL ") + n); };
const e = S.decodeSettled(log(held(seller, 9750000), settled(2, 10000, 9750000, 0, 500000)), addr);
t("money held by the treasury is reported with its owner and amount", e.reason === "auto_released" && e.held.length === 1 && e.held[0].owner === seller.toBase58() && e.held[0].usdc === 9.75 && S.outcome(e).resolution.held.length === 1);
t("the collateral's part, logged after Settled, too", S.decodeSettled(log(settled(1, 0, 0, 10250000, 0), held(seller, 20000000)), addr).held[0].usdc === 20);
t("another order's event is ignored", !S.decodeSettled(log(held(seller, 5, k()), settled(2, 10000, 1, 0, 0)), addr).held);
t("a normal payout reports nothing held", !S.decodeSettled(log(settled(2, 10000, 1, 0, 0)), addr).held);
const f = (...a) => { const x = tx(...a); if (S.decodeSettled(x.meta.logMessages, addr)) throw new Error("log not cut"); return S.settledFromIx(x, addr); };
let r = f("auto_release", op, undefined, [0, 9750000, 500000]); t("log cut · automatic payout -> released", r.reason === "auto_released" && S.outcome(r).state === "released" && r.to_seller === 9750000 && !r.held);
r = f("refund_stale_dispute", op, undefined, [10250000, 5000000, 0]); t("log cut · refund, with the seller's collateral back -> refunded, not released", r.reason === "dispute_timed_out" && S.outcome(r).state === "refunded" && !r.held);
r = f("resolve_dispute", arb, 0, [10250000, 0, 0]); t("log cut · Dentro refunds -> refunded, complaint won", r.reason === "arbiter_resolved" && S.outcome(r).state === "refunded" && S.outcome(r).resolution.complaint === "won");
r = f("resolve_dispute", arb, 5000, [5, 5, 1]); t("log cut · Dentro splits 50 %", S.outcome(r).resolution.to === "split" && S.outcome(r).resolution.pct === 50);
r = f("resolve_dispute", buyer, 10000, [0, 9750000, 500000]); t("log cut · the buyer withdrew the complaint", r.reason === "buyer_confirmed" && S.outcome(r).state === "released");
r = f("auto_release", op, undefined, [0, 0, 10250000]); t("log cut · the seller received nothing -> reported to look at", r.held.length === 1 && S.outcome(r).state === "released");
r = f("auto_release", op, undefined, [0, 9750000, 500000], true); t("log cut · payout called from inside another program", r && r.reason === "auto_released");
t("a transaction of another order says nothing about this one", S.settledFromIx(tx("auto_release", op, undefined, [0, 1, 0]), k().toBase58()) === null);
(async () => { // which accounts a payout creates first (api/_chain.js ixAtas)
  const TOK = X.pk("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), SYS = W.SystemProgram.programId, G = W.Connection.prototype.getMultipleAccountsInfo, n = async infos => { W.Connection.prototype.getMultipleAccountsInfo = async () => { if (!infos) throw new Error("rpc"); return infos; }; return (await X.ixAtas(op, mint, [seller, buyer])).length; };
  t("accounts: missing -> created; open or given away (token program) -> not touched", await n([null, { owner: TOK }]) === 1 && await n([{ owner: TOK }, { owner: TOK }]) === 0);
  t("accounts: SOL sent by a stranger to an address not open yet -> still created", await n([{ owner: SYS, lamports: 890880 }, { owner: TOK }]) === 1);
  t("accounts: the chain can't be read -> both, as before", await n(null) === 2); W.Connection.prototype.getMultipleAccountsInfo = G;
console.log(fail ? fail + " FAILED" : "all OK"); process.exit(fail ? 1 : 0); })();
