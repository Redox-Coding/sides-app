// Offline test of privy-login/src/txguard.js (audit 2026-12-03). Needs @solana/web3.js (repo root dependency).
// Run: node tools/probar_txguard.cjs   -> builds real escrow / swap-like / malicious transactions and checks the verdicts.
const W = require("@solana/web3.js"), SPL = require("@solana/spl-token"), path = require("path");
(async () => {
  const G = await import(path.join(__dirname, "../privy-login/src/txguard.js"));
  const kp = () => W.Keypair.generate().publicKey, bh = "11111111111111111111111111111111";
  const ix = (pid, n) => new W.TransactionInstruction({ programId: new W.PublicKey(pid), keys: [{ pubkey: kp(), isSigner: false, isWritable: true }], data: Buffer.alloc(n || 8, 1) });
  const legacy = (ixs, payer) => { const t = new W.Transaction({ feePayer: payer || kp(), recentBlockhash: bh }); t.add(...ixs); return new Uint8Array(t.serialize({ requireAllSignatures: false, verifySignatures: false })); };
  const v0 = ixs => { const m = new W.TransactionMessage({ payerKey: kp(), recentBlockhash: bh, instructions: ixs }).compileToV0Message(); return new W.VersionedTransaction(m).serialize(); };
  const ESC = "3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", TOK = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", JUP = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", SYS = "11111111111111111111111111111111";
  // 3-dic · network charge: escrow purchase + one TransferChecked of exactly 0.05 USDC (50000 units) to the treasury
  const crypto = require("crypto"), dsc = n => crypto.createHash("sha256").update("global:" + n).digest().subarray(0, 8);
  const order = (data, who) => new W.TransactionInstruction({ programId: new W.PublicKey(ESC), data: data || Buffer.concat([dsc("create_order"), Buffer.alloc(56)]), keys: [who || BUY, kp(), kp(), MINT, kp(), kp(), kp()].map((p, i) => ({ pubkey: p, isSigner: i < 2, isWritable: i >= 4 })) });
  const MINT = kp(), BUY = kp(), TRE = kp(), RULE = { units: 50000n, treasury: TRE.toBase58() };
  const fee = (units, to, dec) => SPL.createTransferCheckedInstruction(SPL.getAssociatedTokenAddressSync(MINT, BUY), MINT, to || TRE, BUY, units, dec === undefined ? 6 : dec);
  const withRule = [
    ["devnet purchase + exact network charge to the treasury", legacy([order(), fee(50000n)]), "solana:devnet", true],
    ["devnet purchase + charge of the wrong amount", legacy([order(), fee(50001n)]), "solana:devnet", false],
    ["devnet purchase + charge to another account", legacy([order(), fee(50000n, kp())]), "solana:devnet", false],
    ["devnet purchase + two charges", legacy([order(), fee(50000n), fee(50000n)]), "solana:devnet", false],
    ["devnet purchase + charge with wrong decimals", legacy([order(), fee(50000n, null, 9)]), "solana:devnet", false],
    ["devnet: the charge alone (no escrow)", legacy([fee(50000n)]), "solana:devnet", false],
    ["mainnet purchase + transfer out of the wallet", legacy([order(), fee(5000000n, kp())]), "solana:mainnet", false],
    ["mainnet: the devnet escrow is refused", legacy([order(), fee(50000n)]), "solana:mainnet", false],
  ];
  // 9-dic (Redox) offers: the $0.05 is locked in the order's own vault (index 6 of create_offer), charged only if accepted
  const VAULT = kp();
  const esc9 = name => new W.TransactionInstruction({ programId: new W.PublicKey(ESC), data: Buffer.concat([dsc(name), Buffer.alloc(56)]), keys: [BUY, kp(), kp(), MINT, kp(), kp(), VAULT, new W.PublicKey(TOK), SYS ? new W.PublicKey(SYS) : kp()].map((p, i) => ({ pubkey: p, isSigner: i < 2, isWritable: i >= 4 && i <= 6 })) });
  withRule.push(
    ["devnet offer + exact charge into ITS vault", legacy([esc9("create_offer"), fee(50000n, VAULT)]), "solana:devnet", true],
    ["devnet offer + charge into another account", legacy([esc9("create_offer"), fee(50000n, kp())]), "solana:devnet", false],
    ["devnet offer + 1 USDC into its vault", legacy([esc9("create_offer"), fee(1000000n, VAULT)]), "solana:devnet", false],
    ["devnet purchase (create_order) + charge into the order vault", legacy([esc9("create_order"), fee(50000n, VAULT)]), "solana:devnet", false],
    ["devnet offer + two charges into its vault", legacy([esc9("create_offer"), fee(50000n, VAULT), fee(50000n, VAULT)]), "solana:devnet", false]);
  const noRule = [["devnet purchase + charge, but no treasury/fee published", legacy([order(), fee(50000n)]), "solana:devnet", false]];
  // a Jupiter swap that wraps SOL: create your account, move SOL into it, sync, swap, unwrap
  const WS = new W.PublicKey("So11111111111111111111111111111111111111112"), ws = SPL.getAssociatedTokenAddressSync(WS, BUY);
  const swap = extra => { const m = new W.TransactionMessage({ payerKey: BUY, recentBlockhash: bh, instructions: [ix("ComputeBudget111111111111111111111111111111", 5), SPL.createAssociatedTokenAccountIdempotentInstruction(BUY, ws, BUY, WS), W.SystemProgram.transfer({ fromPubkey: BUY, toPubkey: ws, lamports: 1e9 }), SPL.createSyncNativeInstruction(ws), ix(JUP, 40), SPL.createCloseAccountInstruction(ws, BUY, BUY)].concat(extra) }).compileToV0Message(); return new W.VersionedTransaction(m).serialize(); };
  const cases = [
    ["devnet escrow purchase (create_order)", legacy([order()]), "solana:devnet", true],
    ["devnet \"it works now\" (ATA idempotent + resolve_dispute)", legacy([ix(ATA, 1), order(Buffer.concat([dsc("resolve_dispute"), Buffer.from([0x10, 0x27])]))]), "solana:devnet", true],
    ["devnet: the retired escrow 5ZN2…", legacy([ix("5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2", 72)]), "solana:devnet", false],
    ["devnet: plain SPL transfer out of the wallet", legacy([ix(TOK, 9)]), "solana:devnet", false],
    ["devnet: escrow + hidden SOL transfer", legacy([order(), ix(SYS, 12)]), "solana:devnet", false],
    ["devnet: unknown program", legacy([ix(kp().toBase58())]), "solana:devnet", false],
    ["mainnet v0 Jupiter swap shape", swap([]), "solana:mainnet", true],
    ["mainnet v0 with unknown program", v0([ix(JUP, 40), ix(kp().toBase58())]), "solana:mainnet", false],
    ["unknown chain", legacy([ix(ESC)]), "solana:testnet", false],
    ["garbage bytes", new Uint8Array([1, 2, 3]), "solana:devnet", false],
    ["empty transaction (no instructions)", Uint8Array.from([1, ...new Array(64).fill(0), 1, 0, 0, 1, ...new Array(32).fill(7), ...new Array(32).fill(9), 0]), "solana:devnet", false],
  ];
  let fail = 0;
  // 23-dic (audit): what the signature DOES must be what the page said, action by action
  const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; }, me = BUY.toBase58();
  const buy = (usdc, seller) => order(Buffer.concat([dsc("create_order"), u64(1), (seller || kp()).toBuffer(), u64(Math.round(usdc * 1e6)), u64(2e9)])), lockb = usdc => order(Buffer.concat([dsc("lock_bond"), u64(usdc * 1e6)]), kp());
  const pay = (price, x) => Object.assign({ op: "pay", price, total: price * 1.025 + 0.05, shown: price * 1.025 + 0.05, collateral: 0 }, x);
  const drain = W.SystemProgram.transfer({ fromPubkey: BUY, toPubkey: kp(), lamports: 5e9 }), acc = SPL.getAssociatedTokenAddressSync(MINT, BUY), thief = kp();
  const nonce = W.SystemProgram.nonceAdvance({ noncePubkey: kp(), authorizedPubkey: BUY });
  const audit = [
    ["pay $50: the $50 order", legacy([buy(50), fee(50000n)]), pay(50), true],
    ["pay $50: a $5,000 order", legacy([buy(5000), fee(50000n)]), pay(50), false],
    ["pay $50: the API says $5,000 but the button said $51.30", legacy([buy(5000), fee(50000n)]), pay(5000, { shown: 51.3 }), false],
    ["pay with 50 of collateral shown: locked in the same transaction", legacy([buy(50), lockb(50), fee(50000n)]), pay(50, { collateral: 50 }), true],
    ["pay with 50 of collateral shown: not there", legacy([buy(50), fee(50000n)]), pay(50, { collateral: 50 }), false],
    ["pay with 50 of collateral shown: only 5", legacy([buy(50), lockb(5), fee(50000n)]), pay(50, { collateral: 50 }), false],
    ["pay: two orders in one signature", legacy([buy(50), buy(50), fee(50000n)]), pay(50), false],
    ["pay: with a durable nonce (never expires)", legacy([nonce, buy(50), fee(50000n)]), pay(50), false],
    ["pay: + 5 SOL to somebody", legacy([buy(50), drain, fee(50000n)]), pay(50), false],
    ["pay: from another wallet", legacy([order(Buffer.concat([dsc("create_order"), u64(1), kp().toBuffer(), u64(50e6), u64(2e9)]), kp()), fee(50000n)]), pay(50), false],
    ["complaint: open_dispute", legacy([order(dsc("open_dispute"))]), { op: "complaint" }, true],
    ["complaint swapped for paying the seller", legacy([order(Buffer.concat([dsc("resolve_dispute"), Buffer.from([0x10, 0x27])]))]), { op: "complaint" }, false],
    ["complaint + paying the seller in one signature", legacy([order(dsc("open_dispute")), order(Buffer.concat([dsc("resolve_dispute"), Buffer.from([0x10, 0x27])]))]), { op: "complaint" }, false],
    ["paying swapped for locking collateral", legacy([order(Buffer.concat([dsc("post_bond"), u64(1), u64(50e6), Buffer.from([0x88, 0x13]), u64(2e9)]))]), pay(50), false],
    ["collateral of 50", legacy([order(Buffer.concat([dsc("post_bond"), u64(1), u64(50e6), Buffer.from([0x88, 0x13]), u64(2e9)]))]), { op: "collateral", amount: 50 }, true],
    ["collateral of 50: 5,000 taken", legacy([order(Buffer.concat([dsc("post_bond"), u64(1), u64(5000e6), Buffer.from([0x88, 0x13]), u64(2e9)]))]), { op: "collateral", amount: 50 }, false],
  ].map(c => [c[0], c[1], "solana:devnet", c[3], RULE, c[2], me]).concat([
    ["a 9,999 USDC network charge published by a hacked API", legacy([buy(1), fee(9999000000n)]), "solana:devnet", false, { units: 9999000000n, treasury: TRE.toBase58() }, pay(1), me],
    ...[["the swap", []], ["all the SOL", [drain]], ["a token transfer", [SPL.createTransferCheckedInstruction(acc, MINT, thief, BUY, 1n, 6)]], ["an unlimited approve", [SPL.createApproveInstruction(acc, thief, BUY, 2n ** 64n - 1n)]], ["giving the account away", [SPL.createSetAuthorityInstruction(acc, BUY, SPL.AuthorityType.AccountOwner, thief)]],
      ["closing an account to somebody else", [SPL.createCloseAccountInstruction(acc, thief, BUY)]], ["a Token-2022 transfer", [SPL.createTransferCheckedInstruction(acc, MINT, thief, BUY, 1n, 6, [], SPL.TOKEN_2022_PROGRAM_ID)]], ["handing the wallet to a program", [W.SystemProgram.assign({ accountPubkey: BUY, programId: thief })]], ["a durable nonce", [nonce]]]
      .map(([n, x], i) => ["mainnet swap" + (i ? " + " : ": ") + n, swap(x), "solana:mainnet", i === 0, null, { op: "swap" }, me]),
    ["mainnet: all the SOL, without any swap", legacy([drain], BUY), "solana:mainnet", false, null, { op: "swap" }, me],
    ["mainnet: a swap when the page said 'pay'", swap([]), "solana:mainnet", false, null, pay(50), me]]);
  const all = cases.map(c => c.concat([undefined])).concat(withRule.map(c => c.concat([RULE]))).concat(noRule.map(c => c.concat([null]))).concat(audit);
  for (const [name, bytes, chain, want, rule, said, who] of all) {
    let ok; try { G.assertAllowed(bytes, chain, rule, said, who); ok = true; } catch (_) { ok = false; }
    console.log((ok === want ? "ok  " : "FAIL") + " " + name + " -> " + (ok ? "signs" : "refused")); if (ok !== want) fail++;
  }
  // same rule on the server (api/_chain.js hasExactNetworkFee, checked before a purchase is sent)
  const X = require(path.join(__dirname, "../api/_chain.js")), cfg = { mint: MINT, treasury: TRE };
  const tx = ixs => { const t = new W.Transaction({ feePayer: kp(), recentBlockhash: bh }); t.add(...ixs); return t; };
  const srv = [["server: exact charge", tx([order(), fee(50000n)]), 50000n, true], ["server: wrong amount", tx([order(), fee(40000n)]), 50000n, false],
    ["server: wrong destination", tx([order(), fee(50000n, kp())]), 50000n, false], ["server: charge missing", tx([ix(ESC, 64)]), 50000n, false],
    ["server: two charges", tx([order(), fee(50000n), fee(50000n)]), 50000n, false], ["server: fee 0 and no charge (old orders)", tx([ix(ESC, 64)]), 0n, true]];
  // 9-dic offers: the server checks the charge goes into this order's vault
  for (const [name, t, dest, want] of [["server: offer charge into its vault", tx([order(), fee(50000n, VAULT)]), VAULT, true], ["server: offer charge to the treasury instead", tx([order(), fee(50000n)]), VAULT, false]]) {
    const ok = X.hasExactNetworkFee(t, cfg, BUY.toBase58(), 50000n, dest); console.log((ok === want ? "ok  " : "FAIL") + " " + name + " -> " + (ok ? "accepted" : "refused")); if (ok !== want) fail++; }
  for (const [name, t, u, want] of srv) { const ok = X.hasExactNetworkFee(t, cfg, BUY.toBase58(), u); console.log((ok === want ? "ok  " : "FAIL") + " " + name + " -> " + (ok ? "accepted" : "refused")); if (ok !== want) fail++; }
  console.log(fail ? fail + " FAILED" : "all " + (all.length + srv.length) + " ok"); process.exit(fail ? 1 : 0);
})();
