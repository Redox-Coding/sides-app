#!/usr/bin/env node
// 8-dic-2026 · Offers in the DEVNET escrow (create_offer / accept_offer / cancel_offer, programa/programs/sides_escrow/src/offers.rs).
// Real transactions on devnet (program 3cUV…, test USDC). Devnet only: refuses any other genesis.
//   NODE_PATH=<dir with @solana/web3.js + @solana/spl-token> node pruebas_devnet_ofertas.cjs [--out fichero.json]
// Keys (600, never printed): ~/.config/chain-detective/sides/devnet-operator.json (fee payer + operator), devnet-arbiter.json,
// devnet-buyer.json, devnet-seller.json, devnet-faucet.json (mint authority of the test USDC).
const { W, spl, fs, ld, c, disc } = require("./_devnet_helper.cjs");
const { PublicKey, Transaction, TransactionInstruction, SystemProgram, Keypair } = W;
const PROGRAM = new PublicKey("3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH");
const MINT = new PublicKey("4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn");
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const op = ld("devnet-operator.json"), arb = ld("devnet-arbiter.json"), buyer = ld("devnet-buyer.json"), seller = ld("devnet-seller.json"), faucet = ld("devnet-faucet.json");
const stranger = Keypair.generate();
const M = (p, s, w) => ({ pubkey: p, isSigner: s, isWritable: w });
const cfgPda = PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM)[0];
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const i64 = n => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const orderPda = (b, id) => PublicKey.findProgramAddressSync([Buffer.from("order"), b.toBuffer(), u64(id)], PROGRAM)[0];
const vaultPda = o => PublicKey.findProgramAddressSync([Buffer.from("vault"), o.toBuffer()], PROGRAM)[0];
const bondPda = o => PublicKey.findProgramAddressSync([Buffer.from("bond"), o.toBuffer()], PROGRAM)[0];
const bondVault = b => PublicKey.findProgramAddressSync([Buffer.from("bond_vault"), b.toBuffer()], PROGRAM)[0];
const ata = o => spl.getAssociatedTokenAddressSync(MINT, o, true);
const res = { at: new Date().toISOString(), program: PROGRAM.toBase58(), tests: [] };
let pass = 0, fail = 0;
function rec(name, ok, x) { (ok ? pass++ : fail++); res.tests.push(Object.assign({ name, ok }, x || {})); console.log((ok ? "PASS " : "FAIL ") + name + (x && x.err ? " · " + x.err : "") + (x && x.sig ? " · " + x.sig : "")); }
async function send(ixs, signers, tries) { // RPC hiccup "Blockhash not found" -> retry with a fresh blockhash (nothing was sent)
  try { return await send1(ixs, signers); } catch (e) { if ((tries || 0) < 3 && /Blockhash not found/i.test(String(e && e.message))) { await sleep(1500); return send(ixs, signers, (tries || 0) + 1); } throw e; }
}
async function send1(ixs, signers) {
  const tx = new Transaction(); tx.add(...ixs); tx.feePayer = op.publicKey;
  const bh = await c.getLatestBlockhash("confirmed"); tx.recentBlockhash = bh.blockhash;
  const all = [op].concat(signers.filter(s => !s.publicKey.equals(op.publicKey))); tx.sign(...all);
  const sig = await c.sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: "confirmed" });
  await c.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
  return sig;
}
async function expectOk(name, ixs, signers, check) { try { const sig = await send(ixs, signers); const extra = check ? await check(sig) : null; rec(name, extra === null || extra === true, Object.assign({ sig }, extra && extra !== true ? { err: extra } : {})); return sig; } catch (e) { rec(name, false, { err: errOf(e) }); return null; } }
async function expectFail(name, ixs, signers, want) { try { const sig = await send(ixs, signers); rec(name, false, { sig, err: "SUCCEEDED (should fail)" }); } catch (e) { const er = errOf(e); rec(name, !want || er.includes(want), { err: er }); } }
function errOf(e) { const l = (e && e.logs) || (e && e.transactionLogs) || []; const m = String(e && e.message || e); const a = (l.join(" ").match(/Error Code: (\w+)/) || [])[1]; return a || (m.match(/custom program error: (0x[0-9a-f]+)/) || [])[1] || m.slice(0, 160); }
let CFG;
async function readCfg() { const a = await c.getAccountInfo(cfgPda); const d = a.data.subarray(8); return { operator: new PublicKey(d.subarray(0, 32)), arbiter: new PublicKey(d.subarray(32, 64)), treasury: new PublicKey(d.subarray(64, 96)), buyerFee: d.readUInt16LE(96), releaseDelay: Number(d.readBigInt64LE(100)) }; }
async function readOrder(o) { const a = await c.getAccountInfo(o); if (!a) return null; const d = a.data.subarray(8); return { price: Number(d.readBigUInt64LE(136)), buyer_fee: Number(d.readBigUInt64LE(144)), release_at: Number(d.readBigInt64LE(160)), refund_at: Number(d.readBigInt64LE(168)) }; }
const bal = async o => { try { return Number((await c.getTokenAccountBalance(ata(o))).value.amount); } catch (_) { return 0; } };
const chainNow = async () => c.getBlockTime(await c.getSlot("confirmed"));
function ixCreateOffer(id, price, eventEnd, expires, name) {
  const o = orderPda(buyer.publicKey, id);
  const data = Buffer.concat([disc(name || "create_offer"), u64(id), seller.publicKey.toBuffer(), u64(price), i64(eventEnd)].concat(name === "create_order" ? [] : [i64(expires)]));
  return { o, ix: new TransactionInstruction({ programId: PROGRAM, data, keys: [M(buyer.publicKey, true, false), M(op.publicKey, true, true), M(cfgPda, false, false), M(MINT, false, false), M(ata(buyer.publicKey), false, true), M(o, false, true), M(vaultPda(o), false, true), M(spl.TOKEN_PROGRAM_ID, false, false), M(SystemProgram.programId, false, false)] }) };
}
// 9-dic: accept_offer also takes the order's vault, the treasury and the token program (network charge moved on acceptance)
const ixAccept = (o, signer, treasury) => new TransactionInstruction({ programId: PROGRAM, data: disc("accept_offer"), keys: [M(signer, true, false), M(cfgPda, false, false), M(o, false, true), M(vaultPda(o), false, true), M(treasury || CFG.treasury, false, true), M(spl.TOKEN_PROGRAM_ID, false, false)] });
const NETFEE = 50_000; // $0.05 network charge (9-dic: locked with the offer, charged only if accepted)
const ixHold = (o, n) => spl.createTransferCheckedInstruction(ata(buyer.publicKey), MINT, vaultPda(o), buyer.publicKey, n === undefined ? NETFEE : n, 6);
const tbal = async () => Number((await c.getTokenAccountBalance(CFG.treasury)).value.amount);
const ixSettle = (name, o, caller, extra) => new TransactionInstruction({ programId: PROGRAM, data: Buffer.concat([disc(name), extra || Buffer.alloc(0)]), keys: [M(caller, true, false), M(cfgPda, false, false), M(o, false, true), M(vaultPda(o), false, true), M(ata(buyer.publicKey), false, true), M(ata(seller.publicKey), false, true), M(CFG.treasury, false, true), M(op.publicKey, false, true), M(spl.TOKEN_PROGRAM_ID, false, false), M(bondPda(o), false, true), M(bondVault(bondPda(o)), false, true)] });
const ixDispute = o => new TransactionInstruction({ programId: PROGRAM, data: disc("open_dispute"), keys: [M(buyer.publicKey, true, false), M(cfgPda, false, false), M(o, false, true)] });
const bps = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const rid = () => BigInt("0x" + require("crypto").randomBytes(7).toString("hex"));
function reasonOf(logs) { for (const l of logs || []) { const m = /^Program data: (.+)$/.exec(l); if (!m) continue; const b = Buffer.from(m[1], "base64"); if (b.length >= 67) return b[40]; } return null; }
async function reasonFromSig(sig) { const t = await c.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }); return reasonOf(t && t.meta && t.meta.logMessages); }

(async () => {
  if ((await c.getGenesisHash()) !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("not devnet");
  CFG = await readCfg();
  if (!CFG.operator.equals(op.publicKey) || !CFG.arbiter.equals(arb.publicKey)) throw new Error("config keys differ from the local devnet keys");
  const setup = [spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ata(buyer.publicKey), buyer.publicKey, MINT), spl.createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ata(seller.publicKey), seller.publicKey, MINT),
    spl.createMintToCheckedInstruction(MINT, ata(buyer.publicKey), faucet.publicKey, 50_000_000n, 6)];
  await send(setup, [faucet]);
  const PRICE = 4_000_000, now0 = await chainNow(), END = now0 + 30 * 86400;
  // O1 · lock, every other exit closed, the buyer withdraws -> all back
  const id1 = rid(), b0 = await bal(buyer.publicKey);
  const { o: o1, ix: c1 } = ixCreateOffer(id1, PRICE, END, now0 + 3600);
  await expectOk("O1 create_offer locks price + buyer fee", [c1], [buyer], async () => { const r = await readOrder(o1), v = Number((await c.getTokenAccountBalance(vaultPda(o1))).value.amount); return r && r.refund_at === -(now0 + 3600) && v === PRICE + r.buyer_fee && (await bal(buyer.publicKey)) === b0 - v ? true : "vault " + v + " refund_at " + (r && r.refund_at); });
  await expectFail("O1 auto_release blocked", [ixSettle("auto_release", o1, stranger.publicKey)], [stranger], "Disputed");
  await expectFail("O1 open_dispute blocked", [ixDispute(o1)], [buyer], "Disputed");
  await expectFail("O1 refund_stale_dispute blocked", [ixSettle("refund_stale_dispute", o1, stranger.publicKey)], [stranger], "NotDisputed");
  await expectFail("O1 resolve_dispute 100% by buyer blocked", [ixSettle("resolve_dispute", o1, buyer.publicKey, bps(10000))], [buyer], "NotDisputed");
  await expectFail("O1 resolve_dispute by arbiter blocked", [ixSettle("resolve_dispute", o1, arb.publicKey, bps(0))], [arb], "NotDisputed");
  await expectFail("O1 cancel_offer by a stranger before expiry", [ixSettle("cancel_offer", o1, stranger.publicKey)], [stranger], "Unauthorized");
  await expectFail("O1 accept_offer by a stranger", [ixAccept(o1, stranger.publicKey)], [stranger], "Unauthorized");
  await expectFail("O1 accept_offer by the buyer", [ixAccept(o1, buyer.publicKey)], [buyer], "Unauthorized");
  await expectOk("O1 cancel_offer by the buyer -> everything back", [ixSettle("cancel_offer", o1, buyer.publicKey)], [buyer], async sig => (await bal(buyer.publicKey)) === b0 && !(await c.getAccountInfo(o1)) && (await reasonFromSig(sig)) === 6 ? true : "balance " + (await bal(buyer.publicKey)) + " vs " + b0);
  // O2 · accepted -> a normal order (complaints work, offer exits closed)
  const id2 = rid(), n2 = await chainNow();
  const { o: o2, ix: c2 } = ixCreateOffer(id2, PRICE, END, n2 + 3600);
  await expectOk("O2 create_offer", [c2], [buyer]);
  await expectOk("O2 accept_offer by the operator -> refund_at 0, release time kept", [ixAccept(o2, op.publicKey)], [], async () => { const r = await readOrder(o2); return r && r.refund_at === 0 && r.release_at === END + CFG.releaseDelay ? true : JSON.stringify(r); });
  await expectFail("O2 cancel_offer after acceptance blocked (buyer)", [ixSettle("cancel_offer", o2, buyer.publicKey)], [buyer], "NotDisputed");
  await expectFail("O2 cancel_offer after acceptance blocked (operator)", [ixSettle("cancel_offer", o2, op.publicKey)], [], "NotDisputed");
  await expectFail("O2 accept_offer twice", [ixAccept(o2, op.publicKey)], [], "NotDisputed");
  await expectFail("O2 auto_release before release time", [ixSettle("auto_release", o2, stranger.publicKey)], [stranger], "TooEarly");
  await expectOk("O2 buyer can report a problem like any purchase (open_dispute)", [ixDispute(o2)], [buyer]);
  const b2 = await bal(buyer.publicKey);
  await expectOk("O2 cleanup: arbiter refunds 100 %", [ixSettle("resolve_dispute", o2, arb.publicKey, bps(0))], [arb], async () => (await bal(buyer.publicKey)) === b2 + PRICE + Math.floor(PRICE * CFG.buyerFee / 10000) ? true : "refund");
  // O3 · declined by Dentro (operator) and by the arbiter
  for (const [nm, k] of [["operator", op], ["arbiter", arb]]) {
    const id = rid(), n = await chainNow(), { o, ix } = ixCreateOffer(id, PRICE, END, n + 3600); const bb = await bal(buyer.publicKey);
    await expectOk("O3 create_offer (" + nm + ")", [ix], [buyer]);
    await expectOk("O3 cancel_offer by the " + nm + " -> everything back", [ixSettle("cancel_offer", o, k.publicKey)], [k], async () => (await bal(buyer.publicKey)) === bb ? true : "balance");
  }
  // O4 · bad arguments
  const n4 = await chainNow();
  await expectFail("O4 expiry beyond 7 days refused", [ixCreateOffer(rid(), PRICE, END, n4 + 8 * 86400).ix], [buyer], "InvalidArgs");
  await expectFail("O4 expiry in the past refused", [ixCreateOffer(rid(), PRICE, END, n4 - 5).ix], [buyer], "InvalidArgs");
  await expectFail("O4 offer to yourself refused", [(() => { const x = ixCreateOffer(rid(), PRICE, END, n4 + 600); x.ix.data.set(buyer.publicKey.toBuffer(), 16); return x.ix; })()], [buyer], "InvalidArgs");
  // O5 · expiry: nobody answers -> anyone refunds; the seller can no longer accept
  const id5 = rid(), n5 = await chainNow(), { o: o5, ix: c5 } = ixCreateOffer(id5, PRICE, END, n5 + 25); const b5 = await bal(buyer.publicKey);
  await expectOk("O5 create_offer (expires in 25 s)", [c5], [buyer]);
  await expectFail("O5 stranger can't cancel before expiry", [ixSettle("cancel_offer", o5, stranger.publicKey)], [stranger], "Unauthorized");
  while ((await chainNow()) < n5 + 27) await sleep(3000);
  await expectFail("O5 accept after expiry refused", [ixAccept(o5, op.publicKey)], [], "TooLate");
  await expectFail("O5 refund_stale_dispute still refused after expiry", [ixSettle("refund_stale_dispute", o5, stranger.publicKey)], [stranger], "NotDisputed");
  await expectOk("O5 ANYONE refunds an expired offer (reason 7)", [ixSettle("cancel_offer", o5, stranger.publicKey)], [stranger], async sig => (await bal(buyer.publicKey)) === b5 && (await reasonFromSig(sig)) === 7 ? true : "balance/reason");
  // O6 · regression: a normal purchase still can't be cancelled as an offer
  const id6 = rid(), n6 = await chainNow(), { o: o6, ix: c6 } = ixCreateOffer(id6, PRICE, END, 0, "create_order");
  await expectOk("O6 create_order (normal purchase)", [c6], [buyer]);
  await expectFail("O6 cancel_offer on a normal purchase refused", [ixSettle("cancel_offer", o6, op.publicKey)], [], "NotDisputed");
  await expectFail("O6 accept_offer on a normal purchase refused", [ixAccept(o6, op.publicKey)], [], "NotDisputed");
  await send([ixDispute(o6)], [buyer]); await send([ixSettle("resolve_dispute", o6, arb.publicKey, bps(0))], [arb]);
  rec("O6 cleanup (dispute + full refund)", true);
  // O7 · 9-dic: the $0.05 network charge is locked with the offer and charged ONLY when accepted
  const id7 = rid(), n7 = await chainNow(), { o: o7, ix: c7 } = ixCreateOffer(id7, PRICE, END, n7 + 3600); const b7 = await bal(buyer.publicKey);
  await expectOk("O7 create_offer + $0.05 into the vault (one transaction)", [c7, ixHold(o7)], [buyer], async () => { const r = await readOrder(o7), v = Number((await c.getTokenAccountBalance(vaultPda(o7))).value.amount); return v === PRICE + r.buyer_fee + NETFEE && (await bal(buyer.publicKey)) === b7 - v ? true : "vault " + v; });
  await expectFail("O7 accept_offer with a wrong treasury refused", [ixAccept(o7, op.publicKey, ata(stranger.publicKey))], [], "WrongAccount");
  const t7 = await tbal();
  await expectOk("O7 accept_offer -> $0.05 to the treasury, vault = price + buyer fee", [ixAccept(o7, op.publicKey)], [], async () => { const r = await readOrder(o7), v = Number((await c.getTokenAccountBalance(vaultPda(o7))).value.amount), t = await tbal(); return r.refund_at === 0 && v === PRICE + r.buyer_fee && t === t7 + NETFEE ? true : "vault " + v + " treasury +" + (t - t7); });
  const b7b = await bal(buyer.publicKey);
  await send([ixDispute(o7)], [buyer]);
  await expectOk("O7 cleanup: full refund after acceptance = price + buyer fee (the $0.05 stays charged)", [ixSettle("resolve_dispute", o7, arb.publicKey, bps(0))], [arb], async () => (await bal(buyer.publicKey)) === b7b + PRICE + Math.floor(PRICE * CFG.buyerFee / 10000) ? true : "refund " + ((await bal(buyer.publicKey)) - b7b));
  // O8 · declined / withdrawn -> the $0.05 comes back too
  const id8 = rid(), n8 = await chainNow(), { o: o8, ix: c8 } = ixCreateOffer(id8, PRICE, END, n8 + 3600); const b8 = await bal(buyer.publicKey), t8 = await tbal();
  await expectOk("O8 create_offer + $0.05", [c8, ixHold(o8)], [buyer]);
  await expectOk("O8 cancel_offer (declined) -> everything back, $0.05 included, treasury untouched", [ixSettle("cancel_offer", o8, op.publicKey)], [], async () => (await bal(buyer.publicKey)) === b8 && (await tbal()) === t8 ? true : "balance " + ((await bal(buyer.publicKey)) - b8));
  // O9 · more than 1 USDC extra in the vault: only 1 USDC is taken, the rest goes back to the buyer with the order
  const id9 = rid(), n9 = await chainNow(), { o: o9, ix: c9 } = ixCreateOffer(id9, PRICE, END, n9 + 3600);
  await expectOk("O9 create_offer + 1.5 USDC extra", [c9, ixHold(o9, 1_500_000)], [buyer]);
  const t9 = await tbal();
  await expectOk("O9 accept_offer takes at most 1 USDC", [ixAccept(o9, op.publicKey)], [], async () => { const v = Number((await c.getTokenAccountBalance(vaultPda(o9))).value.amount), t = await tbal(); return t === t9 + 1_000_000 ? true : "treasury +" + (t - t9) + " vault " + v; });
  await send([ixDispute(o9)], [buyer]); await send([ixSettle("resolve_dispute", o9, arb.publicKey, bps(0))], [arb]);
  rec("O9 cleanup (dispute + full refund)", true);
  res.pass = pass; res.fail = fail;
  const out = arg("--out"); if (out) fs.writeFileSync(out, JSON.stringify(res, null, 1));
  console.log("\n" + pass + "/" + (pass + fail) + " OK");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("ERROR", e && e.message || e); process.exit(2); });
