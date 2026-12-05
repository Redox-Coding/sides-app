#!/usr/bin/env node
// Devnet battery of the OPTIONAL SELLER COLLATERAL (5-dic-2026, Redox): post_bond / withdraw_bond / lock_bond and how each
// order exit settles the collateral. Runs against the test app's program 3cUV… (devnet only) with real transactions; every
// failing case is sent with skipPreflight so it lands on-chain with a signature. Uses a TEMPORARY config (release 0 s,
// dispute timeout 25 s) and restores the original, checked field by field. Keys: ~/.config/chain-detective/sides (600).
//   NODE_PATH=<dir with @solana/web3.js + spl-token> node pruebas_devnet_colateral.cjs [--out pruebas/colateral-devnet.json]
const { W, spl, fs, ld, c, disc } = require("./_devnet_helper.cjs");
const { PublicKey, Transaction, TransactionInstruction, SystemProgram, Keypair, ComputeBudgetProgram } = W;
const PID = new PublicKey("3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH");
const MINT = new PublicKey("4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn");
const BPF = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const TOKEN = spl.TOKEN_PROGRAM_ID;
const out = { at: new Date().toISOString(), program: PID.toBase58(), results: [] };
const OUT = (() => { const i = process.argv.indexOf("--out"); return i > 0 ? process.argv[i + 1] : __dirname + "/../pruebas/colateral-devnet-" + out.at.slice(0, 10) + ".json"; })();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const M = (p, s, w) => ({ pubkey: new PublicKey(p), isSigner: s, isWritable: w });
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const i64 = n => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const pda = seeds => PublicKey.findProgramAddressSync(seeds, PID)[0];
const ata = o => spl.getAssociatedTokenAddressSync(MINT, new PublicKey(o), true);
const ERR = { Unauthorized: 6000, Paused: 6001, InvalidArgs: 6002, WrongMint: 6003, WrongOwner: 6004, WrongAccount: 6005, NotDisputed: 6006, Disputed: 6007, TooEarly: 6008, TooLate: 6009, Locked: 6010,
  ConstraintSeeds: 2006, ConstraintAddress: 2012, AccountNotInitialized: 3012, AccountDiscriminatorMismatch: 3002, AccountOwnedByWrongProgram: 3007, ConstraintHasOne: 2001 };

const op = ld("devnet-operator.json"), arb = ld("devnet-arbiter.json"), seller = ld("devnet-seller.json"), buyer = ld("devnet-buyer.json"), faucet = ld("devnet-faucet.json"), admin = ld("devnet-minimo-admin.json"), deployer = ld("devnet-deployer.json");
const att = Keypair.generate();
const configPda = pda([Buffer.from("config")]);
const programData = PublicKey.findProgramAddressSync([PID.toBuffer()], BPF)[0];
const bondL = (s, id) => pda([Buffer.from("bond"), new PublicKey(s).toBuffer(), u64(id)]);
const bondO = o => pda([Buffer.from("bond"), new PublicKey(o).toBuffer()]);
const bvault = b => pda([Buffer.from("bond_vault"), new PublicKey(b).toBuffer()]);
const orderPda = (b, id) => pda([Buffer.from("order"), new PublicKey(b).toBuffer(), u64(id)]);
const vaultPda = o => pda([Buffer.from("vault"), new PublicKey(o).toBuffer()]);

function readCfg(d) { d = d.subarray(8); const P = o => new PublicKey(d.subarray(o, o + 32));
  return { operator: P(0), arbiter: P(32), treasury: P(64), buyer_fee_bps: d.readUInt16LE(96), seller_fee_bps: d.readUInt16LE(98), release_delay: Number(d.readBigInt64LE(100)), dispute_timeout: Number(d.readBigInt64LE(108)), paused: d[116] === 1 }; }
const ixConfigure = k => new TransactionInstruction({ programId: PID, data: Buffer.concat([disc("configure"), k.operator.toBuffer(), k.arbiter.toBuffer(), k.treasury.toBuffer(), u16(k.buyer_fee_bps), u16(k.seller_fee_bps), i64(k.release_delay), i64(k.dispute_timeout), Buffer.from([k.paused ? 1 : 0])]),
  keys: [M(admin.publicKey, true, true), M(configPda, false, true), M(k.treasury, false, false), M(PID, false, false), M(programData, false, false), M(SystemProgram.programId, false, false)] });
const ixPost = (sellerPk, opPk, id, amount, bps, sellerTok) => { const b = bondL(sellerPk, id); return new TransactionInstruction({ programId: PID, data: Buffer.concat([disc("post_bond"), u64(id), u64(amount), u16(bps)]),
  keys: [M(sellerPk, true, false), M(opPk, true, true), M(configPda, false, false), M(MINT, false, false), M(sellerTok || ata(sellerPk), false, true), M(b, false, true), M(bvault(b), false, true), M(TOKEN, false, false), M(SystemProgram.programId, false, false)] }); };
const ixWithdraw = (caller, bond, sellerTok, rentPayer) => new TransactionInstruction({ programId: PID, data: disc("withdraw_bond"),
  keys: [M(caller, true, false), M(configPda, false, false), M(bond, false, true), M(bvault(bond), false, true), M(sellerTok, false, true), M(rentPayer || op.publicKey, false, true), M(TOKEN, false, false)] });
const ixLock = (opPk, order, bond, newBond) => { const nb = newBond || bondO(order); return new TransactionInstruction({ programId: PID, data: disc("lock_bond"),
  keys: [M(opPk, true, true), M(configPda, false, false), M(order, false, false), M(bond, false, true), M(bvault(bond), false, true), M(nb, false, true), M(bvault(nb), false, true), M(op.publicKey, false, true), M(MINT, false, false), M(TOKEN, false, false), M(SystemProgram.programId, false, false)] }); };
const ixCreate = (b, id, s, price, end) => { const o = orderPda(b.publicKey, id); return { o, ix: new TransactionInstruction({ programId: PID, data: Buffer.concat([disc("create_order"), u64(id), new PublicKey(s).toBuffer(), u64(price), i64(end)]),
  keys: [M(b.publicKey, true, false), M(op.publicKey, true, true), M(configPda, false, false), M(MINT, false, false), M(ata(b.publicKey), false, true), M(o, false, true), M(vaultPda(o), false, true), M(TOKEN, false, false), M(SystemProgram.programId, false, false)] }) }; };
const ixDispute = (b, o) => new TransactionInstruction({ programId: PID, data: disc("open_dispute"), keys: [M(b.publicKey, true, false), M(configPda, false, false), M(o, false, true)] });
const ixSettle = (name, caller, o, treasury, extra, bond, bondVault, sellerPk) => new TransactionInstruction({ programId: PID, data: Buffer.concat([disc(name), extra || Buffer.alloc(0)]),
  keys: [M(caller, true, false), M(configPda, false, false), M(o, false, true), M(vaultPda(o), false, true), M(ata(buyer.publicKey), false, true), M(ata(sellerPk || seller.publicKey), false, true), M(treasury, false, true), M(op.publicKey, false, true), M(TOKEN, false, false),
    M(bond || bondO(o), false, true), M(bondVault || bvault(bond || bondO(o)), false, true)] });

async function send(ixs, signers) {
  for (let k = 0; k < 4; k++) {
    const bh = await c.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: op.publicKey, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight });
    tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }), ...ixs);
    const all = [op].concat(signers || []).filter((s, i, a) => a.findIndex(x => x.publicKey.equals(s.publicKey)) === i);
    tx.sign(...all);
    let sig; try { sig = await c.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 }); } catch (e) { return { err: "send:" + String(e.message).slice(0, 120) }; }
    for (let t = 0; t < 45; t++) { const s = (await c.getSignatureStatuses([sig])).value[0]; if (s && (s.err || /confirmed|finalized/.test(s.confirmationStatus))) return { sig, err: s.err }; await sleep(1000); }
  }
  return { err: "not_confirmed" };
}
const codeOf = err => { const ie = err && err.InstructionError; if (!ie) return null; const x = ie[1]; return typeof x === "object" && x.Custom !== undefined ? x.Custom : x; };
async function test(id, name, ixs, signers, expect) {
  const r = await send(ixs, signers);
  const got = r.err ? codeOf(r.err) : "SUCCESS";
  const one = e => e === "SUCCESS" ? "SUCCESS" : typeof e === "string" ? (ERR[e] !== undefined ? ERR[e] : e) : e;
  const want = Array.isArray(expect) ? expect.map(one) : one(expect);
  const pass = r.sig && (Array.isArray(want) ? want.includes(got) : got === want);
  out.results.push({ id, name, expected: expect, got: r.err ? (Object.keys(ERR).find(k => ERR[k] === got) || JSON.stringify(got)) : "SUCCESS", pass: !!pass, sig: r.sig || null, url: r.sig ? "https://explorer.solana.com/tx/" + r.sig + "?cluster=devnet" : null, raw: r.err && !r.sig ? r.err : undefined });
  console.log((pass ? "PASS " : "FAIL ") + id + " " + name + " -> " + out.results[out.results.length - 1].got);
  return r;
}
function check(id, name, ok, detail) { out.results.push({ id, name, expected: true, got: ok, pass: !!ok, detail }); console.log((ok ? "PASS " : "FAIL ") + id + " " + name + (detail ? " " + JSON.stringify(detail) : "")); }
const bal = async o => { try { return Number((await c.getTokenAccountBalance(ata(o))).value.amount); } catch (_) { return 0; } };
const exists = async a => !!(await c.getAccountInfo(new PublicKey(a)));
const chainNow = async () => c.getBlockTime(await c.getSlot("confirmed"));
const U = n => Math.round(n * 1e6);

(async () => {
  const cfgAcc = await c.getAccountInfo(configPda); const orig = readCfg(cfgAcc.data); out.configBefore = Object.fromEntries(Object.entries(orig).map(([k, v]) => [k, v && v.toBase58 ? v.toBase58() : v]));
  const T = orig.treasury;
  // setup: USDC for seller + buyer, ATAs, SOL for the attacker
  const mint = (o, n) => spl.createMintToCheckedInstruction(MINT, ata(o), faucet.publicKey, BigInt(U(n)), 6);
  await test("setup", "faucet 200 test USDC to seller and buyer + attacker ATA + 0.02 SOL to attacker", [
    spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ata(seller.publicKey), seller.publicKey, MINT), spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ata(buyer.publicKey), buyer.publicKey, MINT),
    spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ata(att.publicKey), att.publicKey, MINT), mint(seller.publicKey, 200), mint(buyer.publicKey, 200),
    SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: att.publicKey, lamports: 20000000 })], [faucet], "SUCCESS");
  const base = BigInt(Date.now()) * 1000n; let n = 0; const nid = () => (base + BigInt(++n)).toString();

  // ---- P: post_bond
  const L1 = nid();
  await test("P1", "post_bond 10 USDC (seller signs, operator co-signs) for listing L1", [ixPost(seller.publicKey, op.publicKey, L1, U(10), 10000)], [seller], "SUCCESS");
  check("P1b", "bond vault holds exactly 10 USDC", Number((await c.getTokenAccountBalance(bvault(bondL(seller.publicKey, L1)))).value.amount) === U(10));
  await test("P2", "post_bond again for the same listing (PDA in use)", [ixPost(seller.publicKey, op.publicKey, L1, U(1), 10000)], [seller], 0);
  await test("P3", "post_bond co-signed by a non-operator", [ixPost(seller.publicKey, att.publicKey, nid(), U(1), 10000)], [seller, att], "Unauthorized");
  await test("P4", "post_bond amount 0", [ixPost(seller.publicKey, op.publicKey, nid(), 0, 10000)], [seller], "InvalidArgs");
  await test("P5", "post_bond to_buyer_bps 10001", [ixPost(seller.publicKey, op.publicKey, nid(), U(1), 10001)], [seller], "InvalidArgs");
  await test("P6", "post_bond paid from someone else's USDC account (token program OwnerMismatch)", [ixPost(seller.publicKey, op.publicKey, nid(), U(1), 10000, ata(buyer.publicKey))], [seller], 4);
  // ---- W: withdraw (unsold listing)
  const b1 = bondL(seller.publicKey, L1);
  await test("W1", "withdraw_bond signed by an attacker", [ixWithdraw(att.publicKey, b1, ata(seller.publicKey))], [att], "Unauthorized");
  await test("W2", "withdraw_bond to the attacker's USDC account", [ixWithdraw(seller.publicKey, b1, ata(att.publicKey))], [seller], "WrongOwner");
  await test("W3", "withdraw_bond with an attacker as rent receiver", [ixWithdraw(seller.publicKey, b1, ata(seller.publicKey), att.publicKey)], [seller], "WrongAccount");
  let s0 = await bal(seller.publicKey);
  await test("W4", "RETIRADO: seller takes the collateral back (unsold listing)", [ixWithdraw(seller.publicKey, b1, ata(seller.publicKey))], [seller], "SUCCESS");
  check("W4b", "seller +10 USDC, bond and its vault closed", (await bal(seller.publicKey)) - s0 === U(10) && !(await exists(b1)) && !(await exists(bvault(b1))));
  await test("W5", "DOUBLE: withdraw_bond again", [ixWithdraw(seller.publicKey, b1, ata(seller.publicKey))], [seller], "AccountNotInitialized");
  const L2 = nid(); await test("W6a", "post_bond 5 USDC for listing L2", [ixPost(seller.publicKey, op.publicKey, L2, U(5), 10000)], [seller], "SUCCESS");
  s0 = await bal(seller.publicKey);
  await test("W6", "RETIRADO by Dentro: the operator returns it (listing cancelled), money to the seller", [ixWithdraw(op.publicKey, bondL(seller.publicKey, L2), ata(seller.publicKey))], [], "SUCCESS");
  check("W6b", "seller +5 USDC", (await bal(seller.publicKey)) - s0 === U(5));

  // ---- temporary config: release 0 s after event end, dispute timeout 25 s
  const tmp = Object.assign({}, orig, { release_delay: 0, dispute_timeout: 25 });
  await test("cfg", "temporary config (release 0 s, dispute timeout 25 s)", [ixConfigure(tmp)], [admin], "SUCCESS");
  let restored = false;
  const restore = async () => { if (restored) return; restored = true; await test("cfg-restore", "restore the original config", [ixConfigure(orig)], [admin], "SUCCESS");
    const now = readCfg((await c.getAccountInfo(configPda)).data); check("cfg-check", "config restored field by field", JSON.stringify(Object.entries(now).map(([k, v]) => [k, v && v.toBase58 ? v.toBase58() : v])) === JSON.stringify(Object.entries(orig).map(([k, v]) => [k, v && v.toBase58 ? v.toBase58() : v]))); };
  try {
    // helper: listing bond + order (create_order + lock_bond in ONE transaction)
    const mk = async (tag, coll, bps, endIn, price) => {
      const lid = nid(), oid = nid(); await test(tag + "-post", "post_bond " + coll + " USDC (bps " + bps + ")", [ixPost(seller.publicKey, op.publicKey, lid, U(coll), bps)], [seller], "SUCCESS");
      const end = (await chainNow()) + endIn; const { o, ix } = ixCreate(buyer, oid, seller.publicKey, U(price || 2), end);
      await test(tag + "-buy", "create_order + lock_bond in the same transaction", [ix, ixLock(op.publicKey, o, bondL(seller.publicKey, lid))], [buyer], "SUCCESS");
      return { lid, oid, o, lb: bondL(seller.publicKey, lid), ob: bondO(o) };
    };
    // L: lock
    const A = await mk("A", 10, 10000, 8);
    check("L1", "listing bond closed, order bond holds 10 USDC", !(await exists(A.lb)) && Number((await c.getTokenAccountBalance(bvault(A.ob))).value.amount) === U(10));
    await test("L2", "seller tries to withdraw the locked collateral (listing PDA gone)", [ixWithdraw(seller.publicKey, A.lb, ata(seller.publicKey))], [seller], "AccountNotInitialized");
    await test("L3", "seller tries withdraw_bond on the ORDER's bond", [ixWithdraw(seller.publicKey, A.ob, ata(seller.publicKey))], [seller], ["Locked", "ConstraintSeeds"]);
    const L9 = nid(); await test("L4a", "post_bond 3 USDC (L9)", [ixPost(seller.publicKey, op.publicKey, L9, U(3), 10000)], [seller], "SUCCESS");
    const oY = nid(), cy = ixCreate(buyer, oY, seller.publicKey, U(1), (await chainNow()) + 600);
    await test("L4a2", "order Y of the seller without collateral", [cy.ix], [buyer], "SUCCESS");
    await test("L4", "lock_bond by a non-operator (attacker pays the rent and signs as operator)", [ixLock(att.publicKey, cy.o, bondL(seller.publicKey, L9))], [att], "Unauthorized");
    await test("L5", "lock a second collateral into an order that already has one", [ixLock(op.publicKey, A.o, bondL(seller.publicKey, L9))], [], 0);
    // order of ANOTHER seller (buyer sells to attacker): the seller's bond can't be locked into it
    const oX = nid(), endX = (await chainNow()) + 600, cx = ixCreate(buyer, oX, att.publicKey, U(1), endX);
    await test("L6a", "order X from the buyer to another seller (no collateral)", [cx.ix], [buyer], "SUCCESS");
    await test("L6", "lock the seller's collateral into another seller's order", [ixLock(op.publicKey, cx.o, bondL(seller.publicKey, L9))], [], "WrongOwner");
    await test("L7", "settle passing ANOTHER order's bond (A's) for X", [ixSettle("auto_release", att.publicKey, cx.o, T, null, A.ob, bvault(A.ob), att.publicKey)], [att], "ConstraintSeeds");
    await test("L8", "Dentro returns L9's collateral (listing cancelled)", [ixWithdraw(op.publicKey, bondL(seller.publicKey, L9), ata(seller.publicKey))], [], "SUCCESS");

    // S1 VENDIDO OK: auto release with collateral -> back to the seller
    const B = await mk("S2", 6, 10000, 300); // dispute won by the buyer
    const C2 = await mk("S3", 7, 10000, 300); // dispute won by the seller
    const D = await mk("S4", 8, 10000, 300);  // split 50 %
    const E = await mk("S5", 4, 10000, 300);  // buyer withdraws the complaint
    const F = await mk("S6", 5, 10000, 300);  // dispute timed out
    const G = await mk("S7", 10, 5000, 300);  // to_buyer_bps 5000, full refund
    for (const [k, x] of [["S2", B], ["S3", C2], ["S4", D], ["S5", E], ["S6", F], ["S7", G]]) await test(k + "-dsp", "buyer opens a dispute", [ixDispute(buyer, x.o)], [buyer], "SUCCESS");
    const run = async (id, name, x, ixs, signers, exp) => { const sb = await bal(seller.publicKey), bb = await bal(buyer.publicKey); await test(id, name, ixs, signers, "SUCCESS");
      const ds = (await bal(seller.publicKey)) - sb, db = (await bal(buyer.publicKey)) - bb; const gone = !(await exists(x.ob)) && !(await exists(bvault(x.ob))) && !(await exists(x.o));
      check(id + "b", "seller " + (ds / 1e6) + " / buyer " + (db / 1e6) + " USDC; order + collateral accounts closed", ds === exp[0] && db === exp[1] && gone, { seller: ds, buyer: db, expected: exp }); };
    // fees 2.5 % + 2.5 % on price 2 USDC: seller gets 1.95 of the price, buyer paid 2.05
    await run("S2", "QUEJA GANADA POR EL COMPRADOR: arbiter 0 % to seller -> refund 2.05 + collateral 6", B, [ixSettle("resolve_dispute", arb.publicKey, B.o, T, u16(0))], [arb], [0, U(2.05) + U(6)]);
    await run("S3", "QUEJA GANADA POR EL VENDEDOR: arbiter 100 % -> seller 1.95 + collateral 7 back", C2, [ixSettle("resolve_dispute", arb.publicKey, C2.o, T, u16(10000))], [arb], [U(1.95) + U(7), 0]);
    await run("S4", "split 50 %: seller 0.975 + 4 of the collateral, buyer 1.025 + 4", D, [ixSettle("resolve_dispute", arb.publicKey, D.o, T, u16(5000))], [arb], [U(0.975) + U(4), U(1.025) + U(4)]);
    await run("S5", "buyer withdraws the complaint ('it works now'): collateral back to the seller", E, [ixSettle("resolve_dispute", buyer.publicKey, E.o, T, u16(10000))], [buyer], [U(1.95) + U(4), 0]);
    await run("S7", "to_buyer_bps 5000 + full refund: buyer 2.05 + 5, seller gets 5 back", G, [ixSettle("resolve_dispute", arb.publicKey, G.o, T, u16(0))], [arb], [U(5), U(2.05) + U(5)]);
    await test("S8", "DOUBLE: arbiter settles S2 again", [ixSettle("resolve_dispute", arb.publicKey, B.o, T, u16(0))], [arb], "AccountNotInitialized");
    await test("S9", "the buyer can't refund themselves (0 %)", [ixSettle("resolve_dispute", buyer.publicKey, F.o, T, u16(0))], [buyer], "Unauthorized");
    // S1 sold OK: A's event end was +8 s
    while ((await chainNow()) < (await c.getAccountInfo(A.o)).data.readBigInt64LE(8 + 160) + 1n) await sleep(2000);
    await run("S1", "VENDIDO OK: anyone runs auto_release after the event -> seller 1.95 + collateral 10 back", A, [ixSettle("auto_release", att.publicKey, A.o, T)], [att], [U(1.95) + U(10), 0]);
    await test("S1c", "DOUBLE: auto_release again", [ixSettle("auto_release", att.publicKey, A.o, T)], [att], "AccountNotInitialized");
    // S6 dispute timed out (25 s): buyer refunded in full, collateral back to the seller (only an arbiter decision moves it)
    await sleep(26000);
    await run("S6", "dispute timed out: anyone refunds the buyer 2.05; collateral 5 back to the seller", F, [ixSettle("refund_stale_dispute", att.publicKey, F.o, T)], [att], [U(5), U(2.05)]);
    // S10 order WITHOUT collateral still settles (empty bond PDAs): order X to the attacker
    const ab = await bal(att.publicKey);
    while ((await chainNow()) < endX) { await test("S10-early", "auto_release before the event end (X)", [ixSettle("auto_release", att.publicKey, cx.o, T, null, null, null, att.publicKey)], [att], "TooEarly"); break; }
    await test("S11-dsp", "dispute on Y (cleanup)", [ixDispute(buyer, cy.o)], [buyer], "SUCCESS");
    await test("S11", "Y without collateral: arbiter refunds the buyer (cleanup, empty bond accounts)", [ixSettle("resolve_dispute", arb.publicKey, cy.o, T, u16(0))], [arb], "SUCCESS");
    await test("S10-dsp", "dispute on X", [ixDispute(buyer, cx.o)], [buyer], "SUCCESS");
    const r10 = await test("S10", "order without collateral settles with the empty bond accounts (arbiter 100 % to seller)", [new TransactionInstruction({ programId: PID, data: Buffer.concat([disc("resolve_dispute"), u16(10000)]),
      keys: [M(arb.publicKey, true, false), M(configPda, false, false), M(cx.o, false, true), M(vaultPda(cx.o), false, true), M(ata(buyer.publicKey), false, true), M(ata(att.publicKey), false, true), M(T, false, true), M(op.publicKey, false, true), M(TOKEN, false, false), M(bondO(cx.o), false, true), M(bvault(bondO(cx.o)), false, true)] })], [arb], "SUCCESS");
    check("S10b", "seller of X got 0.975", (await bal(att.publicKey)) - ab === U(0.975));
  } finally { await restore(); }
  const p = out.results.filter(r => r.pass).length; out.summary = p + "/" + out.results.length;
  fs.mkdirSync(require("path").dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log("RESULT " + out.summary + " -> " + OUT);
})().catch(async e => { console.error("ABORT", e.stack || e); out.abort = String(e.message || e); try { fs.writeFileSync(OUT, JSON.stringify(out, null, 1)); } catch (_) {} process.exit(1); });
