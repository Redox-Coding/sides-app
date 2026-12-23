#!/usr/bin/env node
// Devnet battery of the OPTIONAL SELLER COLLATERAL (5-dic-2026, Redox; v2 22:00: >= 5 USDC, buyer gets 50 %, buyer part capped at the price): post_bond / withdraw_bond / lock_bond and how each
// order exit settles the collateral. Runs against the test app's program 3cUV… (devnet only) with real transactions; every
// failing case is sent with skipPreflight so it lands on-chain with a signature. Uses a TEMPORARY config (release 0 s,
// dispute timeout 150 s) and restores the original, checked field by field. Keys: ~/.config/chain-detective/sides (600).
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
const ixPost = (sellerPk, opPk, id, amount, bps, sellerTok) => { const b = bondL(sellerPk, id); return new TransactionInstruction({ programId: PID, data: Buffer.concat([disc("post_bond"), u64(id), u64(amount), u16(bps), u64(Math.floor(Date.now() / 1000) + 30 * 86400)]), // 22-dic: + latest release time
 
  keys: [M(sellerPk, true, false), M(opPk, true, true), M(configPda, false, false), M(MINT, false, false), M(sellerTok || ata(sellerPk), false, true), M(b, false, true), M(bvault(b), false, true), M(TOKEN, false, false), M(SystemProgram.programId, false, false)] }); };
let TRE = null; // config treasury, read at the start
const ixWithdraw = (caller, bond, sellerTok, rentPayer) => new TransactionInstruction({ programId: PID, data: disc("withdraw_bond"),
  keys: [M(caller, true, false), M(configPda, false, false), M(bond, false, true), M(bvault(bond), false, true), M(sellerTok, false, true), M(rentPayer || op.publicKey, false, true), M(TOKEN, false, false), M(TRE, false, true)] }); // 22-dic: + treasury
const ixLock = (opPk, order, bond, newBond) => { const nb = newBond || bondO(order); return new TransactionInstruction({ programId: PID, data: Buffer.concat([disc("lock_bond"), u64(0)]), // 22-dic: + minimum amount
 
  keys: [M(opPk, true, true), M(configPda, false, false), M(order, false, false), M(bond, false, true), M(bvault(bond), false, true), M(nb, false, true), M(bvault(nb), false, true), M(op.publicKey, false, true), M(MINT, false, false), M(TOKEN, false, false), M(SystemProgram.programId, false, false)] }); };
const ixCreate = (b, id, s, price, end) => { const o = orderPda(b.publicKey, id); return { o, ix: new TransactionInstruction({ programId: PID, data: Buffer.concat([disc("create_order"), u64(id), new PublicKey(s).toBuffer(), u64(price), i64(end)]),
  keys: [M(b.publicKey, true, false), M(op.publicKey, true, true), M(configPda, false, false), M(MINT, false, false), M(ata(b.publicKey), false, true), M(o, false, true), M(vaultPda(o), false, true), M(TOKEN, false, false), M(SystemProgram.programId, false, false)] }) }; };
const ixDispute = (b, o) => new TransactionInstruction({ programId: PID, data: disc("open_dispute"), keys: [M(b.publicKey, true, false), M(configPda, false, false), M(o, false, true)] });
const ixSettle = (name, caller, o, treasury, extra, bond, bondVault, sellerPk, sw) => { sw = sw || {}; return new TransactionInstruction({ programId: PID, data: Buffer.concat([disc(name), extra || Buffer.alloc(0)]),
  keys: [M(caller, true, false), M(configPda, false, false), M(o, false, true), M(vaultPda(o), false, true), M(sw.buyerTok || ata(buyer.publicKey), false, true), M(sw.sellerTok || ata(sellerPk || seller.publicKey), false, true), M(treasury, false, true), M(sw.rentPayer || op.publicKey, false, true), M(TOKEN, false, false),
    M(bond || bondO(o), false, true), M(bondVault || bvault(bond || bondO(o)), false, true)] }); };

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
// 6-dic review: a USDC account OWNED by owner that is not their associated account (anyone can open one in their name)
const nonAta = async (owner, tag) => { const kp = Keypair.generate(), rent = await c.getMinimumBalanceForRentExemption(165);
  await test(tag, "a third party opens a USDC account owned by " + new PublicKey(owner).toBase58().slice(0, 4) + "… that is NOT their ATA", [SystemProgram.createAccount({ fromPubkey: att.publicKey, newAccountPubkey: kp.publicKey, lamports: rent, space: 165, programId: TOKEN }),
    spl.createInitializeAccount3Instruction(kp.publicKey, MINT, new PublicKey(owner))], [att, kp], "SUCCESS"); return kp.publicKey; };
const cuOf = async (id, r) => { try { const t = r && r.sig && await c.getTransaction(r.sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }); if (t && t.meta) (out.cu = out.cu || {})[id] = t.meta.computeUnitsConsumed; } catch (_) {} };

(async () => {
  const cfgAcc = await c.getAccountInfo(configPda); const orig = readCfg(cfgAcc.data); out.configBefore = Object.fromEntries(Object.entries(orig).map(([k, v]) => [k, v && v.toBase58 ? v.toBase58() : v]));
  const T = orig.treasury; TRE = T;
  // setup: USDC for seller + buyer, ATAs, SOL for the attacker
  const mint = (o, n) => spl.createMintToCheckedInstruction(MINT, ata(o), faucet.publicKey, BigInt(U(n)), 6);
  await test("setup", "faucet 300 test USDC to seller and buyer, 10 to the attacker (donations) + attacker ATA + 0.02 SOL", [
    spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ata(seller.publicKey), seller.publicKey, MINT), spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ata(buyer.publicKey), buyer.publicKey, MINT),
    spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ata(att.publicKey), att.publicKey, MINT), mint(seller.publicKey, 300), mint(buyer.publicKey, 300), mint(att.publicKey, 10),
    SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: att.publicKey, lamports: 20000000 })], [faucet], "SUCCESS");
  const base = BigInt(Date.now()) * 1000n; let n = 0; const nid = () => (base + BigInt(++n)).toString();

  // ---- P: post_bond (Redox 5-dic 22:00: >= 5 USDC, to_buyer_bps exactly 5000)
  const L1 = nid();
  await test("P1", "post_bond 10 USDC, bps 5000 (seller signs, operator co-signs) for listing L1", [ixPost(seller.publicKey, op.publicKey, L1, U(10), 5000)], [seller], "SUCCESS");
  check("P1b", "bond vault holds exactly 10 USDC", Number((await c.getTokenAccountBalance(bvault(bondL(seller.publicKey, L1)))).value.amount) === U(10));
  await test("P2", "post_bond again for the same listing (PDA in use)", [ixPost(seller.publicKey, op.publicKey, L1, U(5), 5000)], [seller], 0);
  await test("P3", "post_bond co-signed by a non-operator", [ixPost(seller.publicKey, att.publicKey, nid(), U(5), 5000)], [seller, att], "Unauthorized");
  await test("P4", "post_bond amount 0", [ixPost(seller.publicKey, op.publicKey, nid(), 0, 5000)], [seller], "InvalidArgs");
  await test("P4b", "MINIMO: post_bond 4.999999 USDC (1 unit under 5)", [ixPost(seller.publicKey, op.publicKey, nid(), U(5) - 1, 5000)], [seller], "InvalidArgs");
  await test("P4c", "MINIMO: post_bond 1 USDC (the old minimum)", [ixPost(seller.publicKey, op.publicKey, nid(), U(1), 5000)], [seller], "InvalidArgs");
  const L5 = nid(); await test("P4d", "MINIMO: exactly 5 USDC is accepted", [ixPost(seller.publicKey, op.publicKey, L5, U(5), 5000)], [seller], "SUCCESS");
  await test("P5", "50 %: post_bond with to_buyer_bps 10000 (the old 100 %)", [ixPost(seller.publicKey, op.publicKey, nid(), U(5), 10000)], [seller], "InvalidArgs");
  await test("P5b", "50 %: post_bond with to_buyer_bps 4999", [ixPost(seller.publicKey, op.publicKey, nid(), U(5), 4999)], [seller], "InvalidArgs");
  await test("P5c", "50 %: post_bond with to_buyer_bps 0", [ixPost(seller.publicKey, op.publicKey, nid(), U(5), 0)], [seller], "InvalidArgs");
  await test("P5d", "post_bond to_buyer_bps 10001", [ixPost(seller.publicKey, op.publicKey, nid(), U(5), 10001)], [seller], "InvalidArgs");
  await test("P6", "post_bond paid from someone else's USDC account (token program OwnerMismatch)", [ixPost(seller.publicKey, op.publicKey, nid(), U(5), 5000, ata(buyer.publicKey))], [seller], 4);
  // ---- W: withdraw (unsold listing)
  const b1 = bondL(seller.publicKey, L1);
  await test("W1", "ROBO: withdraw_bond signed by an attacker", [ixWithdraw(att.publicKey, b1, ata(seller.publicKey))], [att], "Unauthorized");
  await test("W2", "ROBO: withdraw_bond to the attacker's USDC account", [ixWithdraw(seller.publicKey, b1, ata(att.publicKey))], [seller], "WrongOwner");
  await test("W2b", "ROBO: the OPERATOR withdraws to the attacker's USDC account", [ixWithdraw(op.publicKey, b1, ata(att.publicKey))], [], "WrongOwner");
  await test("W3", "ROBO: withdraw_bond with an attacker as rent receiver", [ixWithdraw(seller.publicKey, b1, ata(seller.publicKey), att.publicKey)], [seller], "WrongAccount");
  const L6 = nid(); await test("W2c-post", "post_bond 5 USDC (L6)", [ixPost(seller.publicKey, op.publicKey, L6, U(5), 5000)], [seller], "SUCCESS");
  const naW = await nonAta(seller.publicKey, "W2c-mk");
  await test("W2c", "ATA: the operator returns the collateral to a USDC account the seller owns but that is NOT their ATA", [ixWithdraw(op.publicKey, bondL(seller.publicKey, L6), naW)], [], "WrongOwner");
  await test("W2d", "the operator returns L6 to the seller's ATA", [ixWithdraw(op.publicKey, bondL(seller.publicKey, L6), ata(seller.publicKey))], [], "SUCCESS");
  let s0 = await bal(seller.publicKey);
  await test("W4", "RETIRADO: seller takes the collateral back (unsold listing)", [ixWithdraw(seller.publicKey, b1, ata(seller.publicKey))], [seller], "SUCCESS");
  check("W4b", "seller +10 USDC, bond and its vault closed", (await bal(seller.publicKey)) - s0 === U(10) && !(await exists(b1)) && !(await exists(bvault(b1))));
  await test("W5", "DOBLE: withdraw_bond again", [ixWithdraw(seller.publicKey, b1, ata(seller.publicKey))], [seller], "AccountNotInitialized");
  s0 = await bal(seller.publicKey);
  await test("W6", "RETIRADO by Dentro: the operator returns the 5 USDC one (listing cancelled), money to the seller", [ixWithdraw(op.publicKey, bondL(seller.publicKey, L5), ata(seller.publicKey))], [], "SUCCESS");
  check("W6b", "seller +5 USDC", (await bal(seller.publicKey)) - s0 === U(5));

  // ---- temporary config: release 0 s after event end, dispute timeout 25 s
  const tmp = Object.assign({}, orig, { release_delay: 0, dispute_timeout: 150 }); // 150 s: room for the attacks before each decision
  await test("cfg", "temporary config (release 0 s, dispute timeout 150 s)", [ixConfigure(tmp)], [admin], "SUCCESS");
  let restored = false;
  const restore = async () => { if (restored) return; restored = true; await test("cfg-restore", "restore the original config", [ixConfigure(orig)], [admin], "SUCCESS");
    const now = readCfg((await c.getAccountInfo(configPda)).data); check("cfg-check", "config restored field by field", JSON.stringify(Object.entries(now).map(([k, v]) => [k, v && v.toBase58 ? v.toBase58() : v])) === JSON.stringify(Object.entries(orig).map(([k, v]) => [k, v && v.toBase58 ? v.toBase58() : v]))); };
  try {
    // helper: listing bond (bps 5000) + order (create_order + lock_bond in ONE transaction). Price 10 USDC unless given.
    const mk = async (tag, coll, endIn, price, before) => {
      const lid = nid(), oid = nid(); await test(tag + "-post", "post_bond " + coll + " USDC (bps 5000)", [ixPost(seller.publicKey, op.publicKey, lid, U(coll), 5000)], [seller], "SUCCESS");
      if (before) await before(bondL(seller.publicKey, lid));
      const end = (await chainNow()) + endIn; const { o, ix } = ixCreate(buyer, oid, seller.publicKey, U(price || 10), end);
      await cuOf(tag + "-buy", await test(tag + "-buy", "create_order (" + (price || 10) + " USDC) + lock_bond in the same transaction", [ix, ixLock(op.publicKey, o, bondL(seller.publicKey, lid))], [buyer], "SUCCESS"));
      return { lid, oid, o, lb: bondL(seller.publicKey, lid), ob: bondO(o) };
    };
    // L: lock
    const A = await mk("A", 10, 8);
    const G = await mk("G", 5, 8);       // 6-dic: auto_release by a third party into a non-ATA account of the seller
    check("L1", "listing bond closed, order bond holds 10 USDC", !(await exists(A.lb)) && Number((await c.getTokenAccountBalance(bvault(A.ob))).value.amount) === U(10));
    await test("L2", "ROBO: seller tries to withdraw the locked collateral (listing PDA gone)", [ixWithdraw(seller.publicKey, A.lb, ata(seller.publicKey))], [seller], "AccountNotInitialized");
    await test("L3", "ROBO: seller tries withdraw_bond on the ORDER's bond", [ixWithdraw(seller.publicKey, A.ob, ata(seller.publicKey))], [seller], ["Locked", "ConstraintSeeds"]);
    const L9 = nid(); await test("L4a", "post_bond 5 USDC (L9)", [ixPost(seller.publicKey, op.publicKey, L9, U(5), 5000)], [seller], "SUCCESS");
    const oY = nid(), cy = ixCreate(buyer, oY, seller.publicKey, U(10), (await chainNow()) + 600);
    await test("L4a2", "order Y of the seller without collateral", [cy.ix], [buyer], "SUCCESS");
    await test("L4", "ROBO: lock_bond by a non-operator (attacker pays the rent and signs as operator)", [ixLock(att.publicKey, cy.o, bondL(seller.publicKey, L9))], [att], "Unauthorized");
    await test("L5", "lock a second collateral into an order that already has one", [ixLock(op.publicKey, A.o, bondL(seller.publicKey, L9))], [], 0);
    const oX = nid(), endX = (await chainNow()) + 600, cx = ixCreate(buyer, oX, att.publicKey, U(10), endX);
    await test("L6a", "order X from the buyer to another seller (no collateral)", [cx.ix], [buyer], "SUCCESS");
    await test("L6", "ROBO: lock the seller's collateral into another seller's order", [ixLock(op.publicKey, cx.o, bondL(seller.publicKey, L9))], [], "WrongOwner");
    await test("L7", "ROBO: settle passing ANOTHER order's bond (A's) for X", [ixSettle("auto_release", att.publicKey, cx.o, T, null, A.ob, bvault(A.ob), att.publicKey)], [att], "ConstraintSeeds");
    await test("L8", "Dentro returns L9's collateral (listing cancelled)", [ixWithdraw(op.publicKey, bondL(seller.publicKey, L9), ata(seller.publicKey))], [], "SUCCESS");

    // settlement cases (price 10 USDC, fees 2.5 % + 2.5 %: the buyer paid 10.25, the seller nets 9.75)
    const B = await mk("S2", 10, 300);   // buyer wins
    const C2 = await mk("S3", 7, 300);   // seller wins
    const D = await mk("S4", 8, 300);    // split 50 %
    const D2 = await mk("S4b", 10, 300); // split 70 % to the seller
    const E = await mk("S5", 6, 300);    // buyer withdraws the complaint
    const F = await mk("S6", 5, 300);    // dispute timed out
    const G3 = await mk("G3", 5, 300);   // 6-dic: refund_stale_dispute by a third party into a non-ATA account of the buyer
    // 22-dic: collateral above the price can't be locked any more; it can still grow over it with a donation -> buyer's part on the price
    const H = await mk("S12", 6, 300, 6, async lb => { await test("S12-don", "a third party donates 4 USDC into the listing's collateral vault (10 on a 6 USDC sale)", [spl.createTransferCheckedInstruction(ata(att.publicKey), MINT, bvault(lb), att.publicKey, BigInt(U(4)), 6)], [att], "SUCCESS"); });
    const I = await mk("S13", 10, 300);  // donation into the ORDER's collateral vault
    const J = await mk("S14", 5, 300, 10, async lb => { await test("S14-don", "a third party donates 1 USDC into the LISTING's collateral vault", [spl.createTransferCheckedInstruction(ata(att.publicKey), MINT, bvault(lb), att.publicKey, BigInt(U(1)), 6)], [att], "SUCCESS"); });
    await test("S13-don", "a third party donates 3 USDC into order S13's collateral vault", [spl.createTransferCheckedInstruction(ata(att.publicKey), MINT, bvault(I.ob), att.publicKey, BigInt(U(3)), 6)], [att], "SUCCESS");
    check("S14b", "the donated listing vault was locked whole: order bond holds 6", Number((await c.getTokenAccountBalance(bvault(J.ob))).value.amount) === U(6));
    for (const [k, x] of [["S2", B], ["S3", C2], ["S4", D], ["S4b", D2], ["S5", E], ["S6", F], ["G3", G3], ["S12", H], ["S13", I], ["S14", J]]) await test(k + "-dsp", "buyer opens a dispute", [ixDispute(buyer, x.o)], [buyer], "SUCCESS");
    const run = async (id, name, x, ixs, signers, exp) => { const sb = await bal(seller.publicKey), bb = await bal(buyer.publicKey); await cuOf(id, await test(id, name, ixs, signers, "SUCCESS"));
      const ds = (await bal(seller.publicKey)) - sb, db = (await bal(buyer.publicKey)) - bb; const gone = !(await exists(x.ob)) && !(await exists(bvault(x.ob))) && !(await exists(x.o));
      check(id + "b", "seller " + (ds / 1e6) + " / buyer " + (db / 1e6) + " USDC; order + collateral accounts closed", ds === exp[0] && db === exp[1] && gone, { seller: ds, buyer: db, expected: exp }); };
    // attacks before any decision
    await test("R1", "ROBO: an attacker signs resolve_dispute 0 % as if arbiter", [ixSettle("resolve_dispute", att.publicKey, C2.o, T, u16(0))], [att], "Unauthorized");
    await test("R2", "ROBO: arbiter decision but the BUYER's account swapped for the attacker's", [ixSettle("resolve_dispute", arb.publicKey, C2.o, T, u16(0), null, null, null, { buyerTok: ata(att.publicKey) })], [arb], "WrongOwner");
    await test("R3", "ROBO: arbiter decision but the SELLER's account swapped for the attacker's", [ixSettle("resolve_dispute", arb.publicKey, C2.o, T, u16(10000), null, null, null, { sellerTok: ata(att.publicKey) })], [arb], "WrongOwner");
    await test("R4", "ROBO: rent receiver swapped for the attacker", [ixSettle("resolve_dispute", arb.publicKey, C2.o, T, u16(10000), null, null, null, { rentPayer: att.publicKey })], [arb], ["WrongAccount", "ConstraintHasOne"]);
    await test("R5", "ROBO: settle S3 passing S2's collateral accounts", [ixSettle("resolve_dispute", arb.publicKey, C2.o, T, u16(0), B.ob, bvault(B.ob))], [arb], "ConstraintSeeds");
    await test("S9", "ROBO: the buyer can't refund themselves (0 %)", [ixSettle("resolve_dispute", buyer.publicKey, F.o, T, u16(0))], [buyer], "Unauthorized");
    await test("S9b", "ROBO: the buyer can't split in their favour (50 %)", [ixSettle("resolve_dispute", buyer.publicKey, F.o, T, u16(5000))], [buyer], "Unauthorized");
    await run("S2", "QUEJA GANADA POR EL COMPRADOR: arbiter 0 % -> refund 10.25 + 50 % of the collateral (5); the other 5 back to the seller", B, [ixSettle("resolve_dispute", arb.publicKey, B.o, T, u16(0))], [arb], [U(5), U(10.25) + U(5)]);
    await run("S3", "QUEJA GANADA POR EL VENDEDOR: arbiter 100 % -> seller 9.75 + collateral 7 back", C2, [ixSettle("resolve_dispute", arb.publicKey, C2.o, T, u16(10000))], [arb], [U(9.75) + U(7), 0]);
    await run("S4", "REPARTO 50 %: seller 4.875 + 6 of the collateral, buyer 5.125 + 2 (50 % x 50 % of 8)", D, [ixSettle("resolve_dispute", arb.publicKey, D.o, T, u16(5000))], [arb], [U(4.875) + U(6), U(5.125) + U(2)]);
    await run("S4b", "REPARTO 70 % to the seller: seller 6.825 + 8.5, buyer 3.075 + 1.5 (50 % x 30 % of 10)", D2, [ixSettle("resolve_dispute", arb.publicKey, D2.o, T, u16(7000))], [arb], [U(6.825) + U(8.5), U(3.075) + U(1.5)]);
    await run("S5", "buyer withdraws the complaint ('it works now'): seller 9.75 + collateral 6 back", E, [ixSettle("resolve_dispute", buyer.publicKey, E.o, T, u16(10000))], [buyer], [U(9.75) + U(6), 0]);
    await run("S12", "TOPE: 10 USDC (6 + 4 donated) on a 6 USDC order, buyer wins -> refund 6.15 + 3 (50 % of the PRICE), seller 7 back", H, [ixSettle("resolve_dispute", arb.publicKey, H.o, T, u16(0))], [arb], [U(7), U(6.15) + U(3)]);
    await run("S13", "DONACION: 13 USDC in the vault (10 + 3 donated), buyer wins -> buyer 10.25 + 5 (50 % of the price), seller 8", I, [ixSettle("resolve_dispute", arb.publicKey, I.o, T, u16(0))], [arb], [U(8), U(10.25) + U(5)]);
    await run("S14", "donated listing vault (6), seller wins -> seller 9.75 + 6", J, [ixSettle("resolve_dispute", arb.publicKey, J.o, T, u16(10000))], [arb], [U(9.75) + U(6), 0]);
    await test("S8", "DOBLE EJECUCION: arbiter settles S2 again", [ixSettle("resolve_dispute", arb.publicKey, B.o, T, u16(0))], [arb], "AccountNotInitialized");
    await test("S8b", "DOBLE EJECUCION: arbiter settles S3 again the other way (0 %)", [ixSettle("resolve_dispute", arb.publicKey, C2.o, T, u16(0))], [arb], "AccountNotInitialized");
    // S1 sold OK: A's event end was +8 s
    while ((await chainNow()) < (await c.getAccountInfo(A.o)).data.readBigInt64LE(8 + 160) + 1n) await sleep(2000);
    await test("S1a", "ROBO: an arbiter decision on an order WITHOUT a dispute", [ixSettle("resolve_dispute", arb.publicKey, A.o, T, u16(0))], [arb], "NotDisputed");
    await run("S1", "VENDIDO OK: anyone runs auto_release after the event -> seller 9.75 + collateral 10 back", A, [ixSettle("auto_release", att.publicKey, A.o, T)], [att], [U(9.75) + U(10), 0]);
    await test("S1c", "DOBLE EJECUCION: auto_release again", [ixSettle("auto_release", att.publicKey, A.o, T)], [att], "AccountNotInitialized");
    // G (6-dic review): anyone can run auto_release; the seller's payout + collateral must go to the seller's ATA only
    while ((await chainNow()) < (await c.getAccountInfo(G.o)).data.readBigInt64LE(8 + 160) + 1n) await sleep(2000);
    const naS = await nonAta(seller.publicKey, "G1-mk");
    await test("G1", "ATA: a third party runs auto_release paying the SELLER into a non-ATA account the seller owns", [ixSettle("auto_release", att.publicKey, G.o, T, null, null, null, null, { sellerTok: naS })], [att], "WrongOwner");
    await test("G1b", "ATA: auto_release with the BUYER's account swapped for a non-ATA account the buyer owns", [ixSettle("auto_release", att.publicKey, G.o, T, null, null, null, null, { buyerTok: await nonAta(buyer.publicKey, "G1b-mk") })], [att], "WrongOwner");
    await run("G2", "auto_release to the seller's ATA: seller 9.75 + collateral 5 back", G, [ixSettle("auto_release", att.publicKey, G.o, T)], [att], [U(9.75) + U(5), 0]);
    // S6 dispute timed out (150 s): buyer refunded in full, collateral back to the seller (only an arbiter decision moves it)
    const refAt = Number((await c.getAccountInfo(F.o)).data.readBigInt64LE(8 + 168)); while ((await chainNow()) < refAt + 1) await sleep(2000);
    await test("S6a", "after the timeout the arbiter can't decide any more", [ixSettle("resolve_dispute", arb.publicKey, F.o, T, u16(0))], [arb], "TooLate");
    await run("S6", "dispute timed out: anyone refunds the buyer 10.25; collateral 5 back to the seller", F, [ixSettle("refund_stale_dispute", att.publicKey, F.o, T)], [att], [U(5), U(10.25)]);
    await test("S6c", "DOBLE EJECUCION: refund_stale_dispute again", [ixSettle("refund_stale_dispute", att.publicKey, F.o, T)], [att], "AccountNotInitialized");
    const refG3 = Number((await c.getAccountInfo(G3.o)).data.readBigInt64LE(8 + 168)); while ((await chainNow()) < refG3 + 1) await sleep(2000);
    const naB = await nonAta(buyer.publicKey, "G3-mk");
    await test("G3", "ATA: a third party runs refund_stale_dispute paying the BUYER into a non-ATA account the buyer owns", [ixSettle("refund_stale_dispute", att.publicKey, G3.o, T, null, null, null, null, { buyerTok: naB })], [att], "WrongOwner");
    await run("G4", "refund_stale_dispute to the buyer's ATA: buyer 10.25, collateral 5 back to the seller", G3, [ixSettle("refund_stale_dispute", att.publicKey, G3.o, T)], [att], [U(5), U(10.25)]);
    // S10 order WITHOUT collateral still settles (empty bond PDAs): order X to the attacker
    const ab = await bal(att.publicKey);
    await test("S10-early", "auto_release before the event end (X)", [ixSettle("auto_release", att.publicKey, cx.o, T, null, null, null, att.publicKey)], [att], "TooEarly");
    await test("S11-dsp", "dispute on Y (cleanup)", [ixDispute(buyer, cy.o)], [buyer], "SUCCESS");
    await test("S11", "Y without collateral: arbiter refunds the buyer (cleanup, empty bond accounts)", [ixSettle("resolve_dispute", arb.publicKey, cy.o, T, u16(0))], [arb], "SUCCESS");
    await test("S10-dsp", "dispute on X", [ixDispute(buyer, cx.o)], [buyer], "SUCCESS");
    await test("S10", "order without collateral settles with the empty bond accounts (arbiter 100 % to seller)", [ixSettle("resolve_dispute", arb.publicKey, cx.o, T, u16(10000), null, null, att.publicKey)], [arb], "SUCCESS");
    check("S10b", "seller of X got 9.75", (await bal(att.publicKey)) - ab === U(9.75));
  } finally { await restore(); }
  const p = out.results.filter(r => r.pass).length; out.summary = p + "/" + out.results.length;
  fs.mkdirSync(require("path").dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log("RESULT " + out.summary + " -> " + OUT);
})().catch(async e => { console.error("ABORT", e.stack || e); out.abort = String(e.message || e); try { fs.writeFileSync(OUT, JSON.stringify(out, null, 1)); } catch (_) {} process.exit(1); });
