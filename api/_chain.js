// Sides escrow on Solana. The network, RPC and program id come from the Vercel project (api/_net.js): the test app runs
// on devnet, the main app on mainnet (separate project, separate keys, separate database).
// Minimal escrow (3-dic, programa/README.md): create_order, open_dispute, resolve_dispute, auto_release,
// refund_stale_dispute. The token is fixed in the program binary (api/_net.js usdcMint).
// Keys live in Vercel env vars as JSON byte arrays: SIDES_OPERATOR_KEY (fee payer, rent payer, co-signer of every
// order), SIDES_ARBITER_KEY (resolves disputes), SIDES_FAUCET_KEY (devnet only: mint authority of the
// worthless "Sides test USDC" mint). The browser only ever receives transactions to co-sign.
const crypto = require("crypto");
const { err } = require("./_auth");
let W3 = null, SPL = null;
const w3 = () => W3 || (W3 = require("@solana/web3.js"));
const spl = () => SPL || (SPL = require("@solana/spl-token"));

const NETCFG = require("./_net");
const N = () => NETCFG.net();
// Main app without a deployed program -> "Coming soon": every escrow call stops here (never falls back to devnet).
function onNet() { const n = N(); if (!n.escrow) throw err("escrow_coming_soon", 503); return n; }
const DEC = 6;
const disc = n => crypto.createHash("sha256").update("global:" + n).digest().subarray(0, 8);
let CONN = null; const conn = () => CONN || (CONN = new (w3().Connection)(onNet().rpc, "confirmed"));
const keyCache = {};
function key(name) {
  if (keyCache[name]) return keyCache[name];
  const raw = process.env[name];
  if (!raw) throw err("payments_not_configured", 503);
  let arr; try { arr = JSON.parse(raw); } catch (_) { throw err("payments_not_configured", 503); }
  const kp = w3().Keypair.fromSecretKey(Uint8Array.from(arr));
  if (N().main && NETCFG.DEVNET_KEYS.includes(kp.publicKey.toBase58())) throw err("payments_misconfigured", 503); // devnet key in the main app
  return (keyCache[name] = kp);
}
const pk = a => new (w3().PublicKey)(a);
const isAddr = a => { try { return typeof a === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) && pk(a).toBytes().length === 32; } catch (_) { return false; } };
const pid = () => pk(onNet().programId);
const configPda = () => w3().PublicKey.findProgramAddressSync([Buffer.from("config")], pid())[0];
function orderPda(buyer, seq) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(seq)); return w3().PublicKey.findProgramAddressSync([Buffer.from("order"), pk(buyer).toBuffer(), b], pid())[0]; }
const vaultPda = order => w3().PublicKey.findProgramAddressSync([Buffer.from("vault"), pk(order).toBuffer()], pid())[0];

let CFG = null, CFG_AT = 0;
const accDisc = n => crypto.createHash("sha256").update("account:" + n).digest().subarray(0, 8);
// Config layout (after the 8-byte discriminator): operator, arbiter, treasury, buyer_fee_bps u16, seller_fee_bps u16,
// release_delay i64, dispute_timeout i64, paused bool. The mint is not in the config: it is fixed in the program binary.
async function config() {
  if (CFG && Date.now() - CFG_AT < 300e3) return CFG;
  const a = await conn().getAccountInfo(configPda());
  if (!a || !a.owner.equals(pid()) || !a.data.subarray(0, 8).equals(accDisc("Config"))) throw err("escrow_unavailable", 503);
  const d = a.data.subarray(8), P = o => pk(d.subarray(o, o + 32)), n = N();
  if (!n.usdcMint) throw err("payments_misconfigured", 503);
  CFG = { operator: P(0), arbiter: P(32), treasury: P(64), mint: pk(n.usdcMint), buyerFeeBps: d.readUInt16LE(96), sellerFeeBps: d.readUInt16LE(98),
    releaseDelay: Number(d.readBigInt64LE(100)), disputeTimeout: Number(d.readBigInt64LE(108)), paused: d[116] === 1 };
  // The on-chain config must pay into the treasury this project expects (main app), or nothing runs.
  if (n.treasury && CFG.treasury.toBase58() !== n.treasury) { CFG = null; throw err("payments_misconfigured", 503); }
  CFG_AT = Date.now(); return CFG;
}
const units = usdc => BigInt(Math.round(Number(usdc) * 100)) * 10000n; // 2-decimal prices -> 6-decimal base units
const ata = (mint, owner) => spl().getAssociatedTokenAddressSync(pk(mint), pk(owner), true);
const M = (pubkey, isSigner, isWritable) => ({ pubkey: pk(pubkey), isSigner, isWritable });

// create_order(order_id, seller, price, event_end): buyer signs, the operator co-signs and pays the rent.
function ixCreateOrder(c, buyer, seq, seller, priceUnits, eventEnd) {
  const order = orderPda(buyer, seq), d = Buffer.alloc(8 + 32 + 8 + 8);
  d.writeBigUInt64LE(BigInt(seq), 0); pk(seller).toBuffer().copy(d, 8); d.writeBigUInt64LE(priceUnits, 40); d.writeBigInt64LE(BigInt(eventEnd), 48);
  return { order, ix: new (w3().TransactionInstruction)({ programId: pid(), data: Buffer.concat([disc("create_order"), d]), keys: [
    M(buyer, true, false), M(c.operator, true, true), M(configPda(), false, false), M(c.mint, false, false),
    M(ata(c.mint, buyer), false, true), M(order, false, true), M(vaultPda(order), false, true),
    M(spl().TOKEN_PROGRAM_ID, false, false), M(w3().SystemProgram.programId, false, false)] }) };
}
// 8-dic offers (api/_offers.js; 22-dic: also in the mainnet build): create_offer = create_order + expires_at (the buyer signs, the
// operator co-signs); accept_offer (operator) turns it into a normal order; cancel_offer = a Settle exit (ixSettle) to the buyer.
function ixCreateOffer(c, buyer, seq, seller, priceUnits, eventEnd, expiresAt) {
  const order = orderPda(buyer, seq), d = Buffer.alloc(8 + 32 + 8 + 8 + 8);
  d.writeBigUInt64LE(BigInt(seq), 0); pk(seller).toBuffer().copy(d, 8); d.writeBigUInt64LE(priceUnits, 40); d.writeBigInt64LE(BigInt(eventEnd), 48); d.writeBigInt64LE(BigInt(expiresAt), 56);
  return { order, ix: new (w3().TransactionInstruction)({ programId: pid(), data: Buffer.concat([disc("create_offer"), d]), keys: [
    M(buyer, true, false), M(c.operator, true, true), M(configPda(), false, false), M(c.mint, false, false),
    M(ata(c.mint, buyer), false, true), M(order, false, true), M(vaultPda(order), false, true),
    M(spl().TOKEN_PROGRAM_ID, false, false), M(w3().SystemProgram.programId, false, false)] }) };
}
// 9-dic (Redox): accept_offer also gets the order's vault, its treasury and the token program: the $0.05 network charge locked with
// the offer moves to the treasury only when it is accepted (programa/.../offers.rs). An older devnet build ignores the extra accounts.
const ixAcceptOffer = (c, order, treasury) => new (w3().TransactionInstruction)({ programId: pid(), data: disc("accept_offer"), keys: [M(c.operator, true, false), M(configPda(), false, false), M(order, false, true),
  M(vaultPda(order), false, true), M(pk(treasury || c.treasury), false, true), M(spl().TOKEN_PROGRAM_ID, false, false)] });
// 9-dic: an offer's network charge is locked in the order's own vault (next to offer + buyer fee), not paid to the treasury
const ixOfferHold = (c, buyer, order, feeUnits) => spl().createTransferCheckedInstruction(ata(c.mint, buyer), c.mint, vaultPda(order), pk(buyer), feeUnits, DEC);
// Network charge (3-dic, Redox): fixed USDC amount from the buyer to the treasury token account in the same transaction
// as create_order. Not part of the escrow (the program is unchanged), so it is never refunded by it.
const ixNetworkFee = (c, buyer, feeUnits) => spl().createTransferCheckedInstruction(ata(c.mint, buyer), c.mint, c.treasury, pk(buyer), feeUnits, DEC);
// Server-side check of the purchase transaction the buyer returns: exactly one SPL token instruction, a TransferChecked of
// feeUnits from the buyer's USDC account to the configured treasury (none at all when feeUnits is 0). -> true/false
function hasExactNetworkFee(tx, c, buyer, feeUnits, dest) { // dest: 9-dic offers lock it in the order's vault instead of the treasury
  const T = spl().TOKEN_PROGRAM_ID, T22 = spl().TOKEN_2022_PROGRAM_ID;
  const tok = tx.instructions.filter(i => i.programId.equals(T) || i.programId.equals(T22));
  if (!feeUnits) return tok.length === 0;
  if (tok.length !== 1) return false;
  const i = tok[0], d = i.data;
  if (!i.programId.equals(T) || d.length !== 10 || d[0] !== 12 || d[9] !== DEC || d.readBigUInt64LE(1) !== BigInt(feeUnits)) return false;
  const k = i.keys.map(x => x.pubkey);
  return k.length === 4 && k[0].equals(ata(c.mint, buyer)) && k[1].equals(c.mint) && k[2].equals(dest ? pk(dest) : c.treasury) && k[3].equals(pk(buyer));
}
const ixOpenDispute = (buyer, order) => new (w3().TransactionInstruction)({ programId: pid(), data: disc("open_dispute"), keys: [M(buyer, true, false), M(configPda(), false, false), M(order, false, true)] });
// resolve_dispute(seller_share_bps) | auto_release | refund_stale_dispute (o: order row + on-chain mint/treasury/rent_payer).
function ixSettle(c, name, caller, o, extra) {
  const order = pk(o.escrow_order);
  return new (w3().TransactionInstruction)({ programId: pid(), data: Buffer.concat([disc(name), extra || Buffer.alloc(0)]), keys: [
    M(caller, true, false), M(configPda(), false, false), M(order, false, true), M(vaultPda(order), false, true),
    M(ata(o.mint, o.buyer_wallet), false, true), M(ata(o.mint, o.seller_wallet), false, true), M(o.treasury, false, true), M(o.rent_payer, false, true),
    M(spl().TOKEN_PROGRAM_ID, false, false),
    // 5-dic: the order's collateral PDA + its vault, always passed (empty when the order has no collateral; the program settles it)
    M(bondOrderPda(order), false, true), M(bondVaultPda(bondOrderPda(order)), false, true)] });
}
const bpsArg = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const ixAtaFor = (payer, mint, owner) => spl().createAssociatedTokenAccountIdempotentInstruction(pk(payer), ata(mint, owner), pk(owner), pk(mint));
// 22-dic: the accounts a payout may need, only those that don't exist yet. "Create if missing" on an account whose owner gave it away
// fails and would take the whole payout down with it; the contract handles that account by itself (programa/, payee()).
async function ixAtas(payer, mint, owners) {
  let infos; try { infos = await conn().getMultipleAccountsInfo(owners.map(o => ata(mint, o)), "confirmed"); } catch (_) { infos = []; }
  // SOL sent to the address of an account that isn't open yet makes it "exist" (System Program): it still has to be created
  return owners.filter((o, i) => !infos[i] || !infos[i].owner.equals(spl().TOKEN_PROGRAM_ID)).map(o => ixAtaFor(payer, mint, o));
}
const ixAta = (c, owner) => spl().createAssociatedTokenAccountIdempotentInstruction(c.operator, ata(c.mint, owner), pk(owner), c.mint);

// ---------------------------------------------------------------- 5-dic (Redox) optional seller collateral ("bond")
// Program instructions post_bond / withdraw_bond / lock_bond (programa/README.md §Colateral). Listing phase: PDA
// ("bond", seller, listing u64); locked to an order: PDA ("bond", order); its USDC in PDA ("bond_vault", bond).
const u64le = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt.asUintN(64, BigInt(n))); return b; };
// listing uuid -> u64 seed (first 16 hex digits). Unique per seller in practice; the PDA also contains the seller.
const listingSeq = id => BigInt("0x" + String(id).replace(/-/g, "").slice(0, 16));
const bondListingPda = (seller, lseq) => w3().PublicKey.findProgramAddressSync([Buffer.from("bond"), pk(seller).toBuffer(), u64le(lseq)], pid())[0];
const bondOrderPda = order => w3().PublicKey.findProgramAddressSync([Buffer.from("bond"), pk(order).toBuffer()], pid())[0];
const bondVaultPda = bond => w3().PublicKey.findProgramAddressSync([Buffer.from("bond_vault"), pk(bond).toBuffer()], pid())[0];
// post_bond(listing_id, amount, to_buyer_bps): the seller signs (USDC out of their wallet), the operator co-signs and pays the rent.
// 22-dic: maxReleaseAt (seconds) = latest release time of the sale that may lock it, signed by the seller. The escrow before 22-dic
// ignores extra data at the end, so this works with both.
function ixPostBond(c, seller, lseq, units, toBuyerBps, maxReleaseAt) {
  const bond = bondListingPda(seller, lseq), d = Buffer.alloc(8 + 8 + 2 + 8);
  u64le(lseq).copy(d, 0); d.writeBigUInt64LE(BigInt(units), 8); d.writeUInt16LE(toBuyerBps, 16); d.writeBigInt64LE(BigInt(maxReleaseAt), 18);
  return { bond, ix: new (w3().TransactionInstruction)({ programId: pid(), data: Buffer.concat([disc("post_bond"), d]), keys: [
    M(seller, true, false), M(c.operator, true, true), M(configPda(), false, false), M(c.mint, false, false), M(ata(c.mint, seller), false, true),
    M(bond, false, true), M(bondVaultPda(bond), false, true), M(spl().TOKEN_PROGRAM_ID, false, false), M(w3().SystemProgram.programId, false, false)] }) };
}
// withdraw_bond: the seller or the operator; the money always goes to the seller's USDC account.
const ixWithdrawBond = (c, caller, bond, seller, rentPayer) => new (w3().TransactionInstruction)({ programId: pid(), data: disc("withdraw_bond"), keys: [
  M(caller, true, false), M(configPda(), false, false), M(bond, false, true), M(bondVaultPda(bond), false, true), M(ata(c.mint, seller), false, true),
  M(rentPayer, false, true), M(spl().TOKEN_PROGRAM_ID, false, false),
  M(c.treasury, false, true)] }); // 22-dic: used by the contract only if the seller's account can't be; the escrow before 22-dic ignores it
// lock_bond: operator, right after create_order in the same transaction.
// 22-dic: minUnits = the collateral the buyer is shown; if the seller changed it for a smaller one meanwhile, the purchase fails.
function ixLockBond(c, order, listingBond, rentPayer, minUnits) {
  const min = Buffer.alloc(8); min.writeBigUInt64LE(BigInt(minUnits || 0));
  const nb = bondOrderPda(order);
  return { bond: nb, ix: new (w3().TransactionInstruction)({ programId: pid(), data: Buffer.concat([disc("lock_bond"), min]), keys: [
    M(c.operator, true, true), M(configPda(), false, false), M(order, false, false), M(listingBond, false, true), M(bondVaultPda(listingBond), false, true),
    M(nb, false, true), M(bondVaultPda(nb), false, true), M(rentPayer, false, true), M(c.mint, false, false),
    M(spl().TOKEN_PROGRAM_ID, false, false), M(w3().SystemProgram.programId, false, false)] }) };
}
// 22-dic: collateral of an order already settled that couldn't be paid at that moment (contract: pay_bond). Anyone can send it.
const ixPayBond = (c, b) => new (w3().TransactionInstruction)({ programId: pid(), data: disc("pay_bond"), keys: [
  M(configPda(), false, false), M(pk(b.address), false, true), M(bondVaultPda(b.address), false, true), M(ata(c.mint, b.buyer), false, true), M(ata(c.mint, b.seller), false, true),
  M(c.treasury, false, true), M(pk(b.rent_payer), false, true), M(spl().TOKEN_PROGRAM_ID, false, false)] });
// Bond layout (after the discriminator, 172 B in total; 116 B if posted before 22-dic, without the last four fields): seller, listing_id u64, order (default = listing phase), to_buyer_bps u16,
// rent_payer, bump, vault_bump. amount = balance of its vault (base units). -> null if it doesn't exist.
const BOND_SIZE = 172, BOND_SIZE_OLD = 116;
const bondBuyer = data => { if (data.length !== BOND_SIZE) return null; const p = pk(data.subarray(132, 164)); return p.equals(w3().PublicKey.default) ? null : p.toBase58(); }; // set = settled, waiting for pay_bond
async function readBond(addr) {
  const a = await conn().getAccountInfo(pk(addr));
  if (!a || !a.owner.equals(pid()) || ![BOND_SIZE, BOND_SIZE_OLD].includes(a.data.length) || !a.data.subarray(0, 8).equals(accDisc("Bond"))) return null;
  const d = a.data.subarray(8), P = o => pk(d.subarray(o, o + 32));
  // 6-dic review: an RPC error here used to read as "0 USDC" (the purchase then marked the collateral "gone"); now it throws.
  // The bond's vault always exists while the bond exists (created and closed together by the program).
  const amount = Number((await conn().getTokenAccountBalance(bondVaultPda(addr))).value.amount);
  const order = P(40);
  return { address: pk(addr).toBase58(), seller: P(0).toBase58(), listing_id: d.readBigUInt64LE(32).toString(), order: order.equals(w3().PublicKey.default) ? null : order.toBase58(),
    to_buyer_bps: d.readUInt16LE(72), rent_payer: P(74).toBase58(), amount, posted: a.data.length === BOND_SIZE ? Number(d.readBigUInt64LE(108)) : 0, max_release_at: a.data.length === BOND_SIZE ? Number(d.readBigInt64LE(116)) : 0, buyer: bondBuyer(a.data) };
}

// Reads the on-chain order (treasury / rent payer / fees / release time are fixed per order at creation).
// Layout (after the 8-byte discriminator, 186 bytes in total): order_id, buyer, seller, treasury, rent_payer, price, buyer_fee,
// seller_fee, release_at, refund_at (0 = no dispute), bump, vault_bump. The ticket is delivered at payment, so an open
// order is either "delivered" (no dispute) or "disputed" (22-dic: then release_at is when the complaint was opened). mint = the token of this deployment (fixed in the program).
const ORDER_SIZE = 186;
function parseOrder(data) {
  const d = data.subarray(8), P = o => pk(d.subarray(o, o + 32)), I = o => Number(d.readBigInt64LE(o)), U = o => Number(d.readBigUInt64LE(o));
  const refundAt = I(168);
  // 8-dic: refund_at < 0 = an offer waiting for the seller until -refund_at (devnet program only)
  return { offer_expires_at: refundAt < 0 ? -refundAt : 0, order_id: U(0), buyer: P(8), seller: P(40), treasury: P(72), rent_payer: P(104), price: U(136), buyer_fee: U(144), seller_fee: U(152),
    release_at: I(160), dispute_refund_at: refundAt, status: refundAt < 0 ? "offer" : refundAt ? "disputed" : "delivered", mint: pk(N().usdcMint) };
}
async function readOrder(addr) {
  const a = await conn().getAccountInfo(pk(addr));
  if (!a || !a.owner.equals(pid()) || a.data.length !== ORDER_SIZE || !a.data.subarray(0, 8).equals(accDisc("Order"))) return null;
  return parseOrder(a.data);
}

// Transaction for the user to co-sign: fee payer = Sides operator (already signed).
async function userTx(ixs, userPk) {
  const W = w3(), op = key("SIDES_OPERATOR_KEY");
  const c = await config(); if (!c.operator.equals(op.publicKey)) throw err("payments_misconfigured", 503);
  const bh = await conn().getLatestBlockhash("confirmed");
  const tx = new W.Transaction({ feePayer: op.publicKey, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight });
  tx.add(...ixs);
  tx.partialSign(op);
  const msg = tx.serializeMessage();
  return { tx: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), hash: crypto.createHash("sha256").update(msg).digest("hex"), user: userPk, lastValidBlockHeight: bh.lastValidBlockHeight };
}
// Verifies the user returned exactly the transaction we built (same message) with valid signatures, then sends it.
// check(tx) (optional): extra content check of the decoded transaction (purchase: the network charge to the treasury).
// before(sig) (optional): runs right before sending. The signature is known as soon as the transaction is signed, so the caller writes it
// down first: if anything dies afterwards, the payment can still be found. If before() throws, nothing is sent.
async function submitUserTx(b64, expectedHash, userPk, check, before) {
  const W = w3();
  if (typeof b64 !== "string" || b64.length > 3000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) throw err("bad_tx", 400);
  let tx; try { tx = W.Transaction.from(Buffer.from(b64, "base64")); } catch (_) { throw err("bad_tx", 400); }
  const h = crypto.createHash("sha256").update(tx.serializeMessage()).digest("hex");
  if (!expectedHash || h !== expectedHash) throw err("tx_mismatch", 400);
  const op = key("SIDES_OPERATOR_KEY").publicKey;
  if (!tx.feePayer || !tx.feePayer.equals(op)) throw err("tx_mismatch", 400);
  const us = tx.signatures.find(s => s.publicKey.equals(pk(userPk)));
  if (!us || !us.signature) throw err("not_signed", 400);
  if (!tx.verifySignatures(true)) throw err("bad_signature", 400);
  if (check && !(await check(tx))) throw err("tx_mismatch", 400);
  const sig = sigOf(tx); if (before) await before(sig);
  return sendRaw(tx.serialize(), sig);
}
const sigOf = tx => { const b = require("bs58"); return (b.default || b).encode(tx.signature); }; // = the fee payer's signature
// Throws only when the node REFUSED the transaction before broadcasting it (its simulation failed). A timeout, a 5xx or "already
// processed" say nothing about that: it may be on its way, so the signature is returned and the caller waits for it.
const REFUSED = /simulation failed|blockhash not found|custom program error|insufficient (funds|lamports)|signature verification fail/i;
async function sendRaw(raw, sig) {
  try { return await conn().sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 }); }
  catch (e) {
    const m = String(e && e.message || e);
    if (!REFUSED.test(m) || /already (been )?processed/i.test(m)) { console.error("send_unknown", sig, m.slice(0, 160)); return sig; }
    const er = err(/blockhash/i.test(m) ? "tx_expired" : /insufficient|0x1\b/i.test(m) ? "insufficient_funds" : "tx_failed", 400); er.detail = m.slice(0, 300); throw er;
  }
}
// Waits up to ms for confirmation. Returns "confirmed" | "failed" | "pending".
async function waitSig(sig, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 15000)) {
    let st = null; try { st = (await conn().getSignatureStatuses([sig])).value[0]; } catch (_) {} // the node didn't answer: unknown, ask again
    if (st && st.err) return "failed";
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return "confirmed";
    await new Promise(r => setTimeout(r, 700));
  }
  return "pending";
}
// The same for many at once (the sweep). -> { sig: "confirmed" | "failed" | "pending" }
async function waitMany(sigs, ms) {
  const out = Object.fromEntries(sigs.map(s => [s, "pending"])), t0 = Date.now();
  while (sigs.length) {
    const left = sigs.filter(s => out[s] === "pending"); if (!left.length) break;
    try { const v = (await conn().getSignatureStatuses(left)).value; left.forEach((s, i) => { const x = v[i]; if (x && x.err) out[s] = "failed"; else if (x && ["confirmed", "finalized"].includes(x.confirmationStatus)) out[s] = "confirmed"; }); } catch (_) {}
    if (Date.now() - t0 >= (ms || 12000)) break;
    await new Promise(r => setTimeout(r, 700));
  }
  return out;
}
async function sigStatus(sig) { const st = (await conn().getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0]; if (!st) return "pending"; if (st.err) return "failed"; return st.confirmationStatus === "processed" ? "pending" : "confirmed"; }
// Server-only transactions (Sides signs everything: arbiter decisions, faucet).
async function serverTx(ixs, extraSigners, before) {
  const W = w3(), op = key("SIDES_OPERATOR_KEY");
  const bh = await conn().getLatestBlockhash("confirmed");
  const tx = new W.Transaction({ feePayer: op.publicKey, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight });
  tx.add(...ixs); tx.sign(op, ...(extraSigners || []));
  const sig = sigOf(tx); if (before) await before(sig);
  return sendRaw(tx.serialize(), sig);
}
async function balances(owner) {
  const n = N();
  // Main app before the escrow exists: read the real USDC balance straight from the mint (no program needed).
  const c = n.escrow ? await config() : { mint: n.usdcMint ? pk(n.usdcMint) : null };
  if (!c.mint || !n.rpc) throw err("escrow_coming_soon", 503);
  const cn = n.escrow ? conn() : new (w3().Connection)(n.rpc, "confirmed");
  let usdc = 0; try { const b = await cn.getTokenAccountBalance(ata(c.mint, owner)); usdc = Number(b.value.uiAmount || 0); } catch (_) {}
  return { usdc, sol: (await cn.getBalance(pk(owner))) / 1e9, mint: c.mint.toBase58() };
}
async function faucet(owner, amount) {
  if (!N().faucet) throw err("faucet_unavailable", 403); // test app only
  const c = await config(), f = key("SIDES_FAUCET_KEY");
  return serverTx([ixAta(c, owner), spl().createMintToCheckedInstruction(c.mint, ata(c.mint, owner), f.publicKey, BigInt(amount) * 1000000n, DEC)], [f]);
}
const explorer = sig => "https://explorer.solana.com/tx/" + sig + (N().cluster ? "?cluster=" + N().cluster : "");
module.exports = { get PROGRAM_ID() { return onNet().programId; }, net: N, conn, key, pk, isAddr, config, units, ata, orderPda, vaultPda, ixCreateOrder, ixCreateOffer, ixAcceptOffer, ixOfferHold, ixNetworkFee, hasExactNetworkFee, ixOpenDispute, ixSettle, bpsArg, ixAta, ixAtas, ixAtaFor, ORDER_SIZE, accDisc,
  listingSeq, bondListingPda, bondOrderPda, bondVaultPda, ixPostBond, ixWithdrawBond, ixLockBond, ixPayBond, readBond, bondBuyer, BOND_SIZE,
  readOrder, parseOrder, userTx, submitUserTx, waitSig, waitMany, sigStatus, serverTx, balances, faucet, explorer };
