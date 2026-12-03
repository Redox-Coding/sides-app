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
  const MINT = kp(), BUY = kp(), TRE = kp(), RULE = { units: 50000n, treasury: TRE.toBase58() };
  const fee = (units, to, dec) => SPL.createTransferCheckedInstruction(SPL.getAssociatedTokenAddressSync(MINT, BUY), MINT, to || TRE, BUY, units, dec === undefined ? 6 : dec);
  const withRule = [
    ["devnet purchase + exact network charge to the treasury", legacy([ix(ESC, 64), fee(50000n)]), "solana:devnet", true],
    ["devnet purchase + charge of the wrong amount", legacy([ix(ESC, 64), fee(50001n)]), "solana:devnet", false],
    ["devnet purchase + charge to another account", legacy([ix(ESC, 64), fee(50000n, kp())]), "solana:devnet", false],
    ["devnet purchase + two charges", legacy([ix(ESC, 64), fee(50000n), fee(50000n)]), "solana:devnet", false],
    ["devnet purchase + charge with wrong decimals", legacy([ix(ESC, 64), fee(50000n, null, 9)]), "solana:devnet", false],
    ["devnet: the charge alone (no escrow)", legacy([fee(50000n)]), "solana:devnet", false],
    ["mainnet purchase + transfer out of the wallet", legacy([ix(ESC, 64), fee(5000000n, kp())]), "solana:mainnet", false],
    ["mainnet purchase + exact network charge", legacy([ix(ESC, 64), fee(50000n)]), "solana:mainnet", true],
  ];
  const noRule = [["devnet purchase + charge, but no treasury/fee published", legacy([ix(ESC, 64), fee(50000n)]), "solana:devnet", false]];
  const cases = [
    ["devnet escrow purchase (create_order)", legacy([ix(ESC, 64)]), "solana:devnet", true],
    ["devnet \"it works now\" (ATA idempotent + resolve_dispute)", legacy([ix(ATA, 1), ix(ESC, 10)]), "solana:devnet", true],
    ["devnet: the retired escrow 5ZN2…", legacy([ix("5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2", 72)]), "solana:devnet", false],
    ["devnet: plain SPL transfer out of the wallet", legacy([ix(TOK, 9)]), "solana:devnet", false],
    ["devnet: escrow + hidden SOL transfer", legacy([ix(ESC), ix(SYS, 12)]), "solana:devnet", false],
    ["devnet: unknown program", legacy([ix(kp().toBase58())]), "solana:devnet", false],
    ["mainnet v0 Jupiter swap shape", v0([ix("ComputeBudget111111111111111111111111111111", 5), ix(ATA, 1), ix(JUP, 40), ix(TOK, 1)]), "solana:mainnet", true],
    ["mainnet v0 with unknown program", v0([ix(JUP, 40), ix(kp().toBase58())]), "solana:mainnet", false],
    ["unknown chain", legacy([ix(ESC)]), "solana:testnet", false],
    ["garbage bytes", new Uint8Array([1, 2, 3]), "solana:devnet", false],
    ["empty transaction (no instructions)", Uint8Array.from([1, ...new Array(64).fill(0), 1, 0, 0, 1, ...new Array(32).fill(7), ...new Array(32).fill(9), 0]), "solana:devnet", false],
  ];
  let fail = 0;
  const all = cases.map(c => c.concat([undefined])).concat(withRule.map(c => c.concat([RULE]))).concat(noRule.map(c => c.concat([null])));
  for (const [name, bytes, chain, want, rule] of all) {
    let ok; try { G.assertAllowed(bytes, chain, rule); ok = true; } catch (_) { ok = false; }
    console.log((ok === want ? "ok  " : "FAIL") + " " + name + " -> " + (ok ? "signs" : "refused")); if (ok !== want) fail++;
  }
  // same rule on the server (api/_chain.js hasExactNetworkFee, checked before a purchase is sent)
  const X = require(path.join(__dirname, "../api/_chain.js")), cfg = { mint: MINT, treasury: TRE };
  const tx = ixs => { const t = new W.Transaction({ feePayer: kp(), recentBlockhash: bh }); t.add(...ixs); return t; };
  const srv = [["server: exact charge", tx([ix(ESC, 64), fee(50000n)]), 50000n, true], ["server: wrong amount", tx([ix(ESC, 64), fee(40000n)]), 50000n, false],
    ["server: wrong destination", tx([ix(ESC, 64), fee(50000n, kp())]), 50000n, false], ["server: charge missing", tx([ix(ESC, 64)]), 50000n, false],
    ["server: two charges", tx([ix(ESC, 64), fee(50000n), fee(50000n)]), 50000n, false], ["server: fee 0 and no charge (old orders)", tx([ix(ESC, 64)]), 0n, true]];
  for (const [name, t, u, want] of srv) { const ok = X.hasExactNetworkFee(t, cfg, BUY.toBase58(), u); console.log((ok === want ? "ok  " : "FAIL") + " " + name + " -> " + (ok ? "accepted" : "refused")); if (ok !== want) fail++; }
  console.log(fail ? fail + " FAILED" : "all " + (all.length + srv.length) + " ok"); process.exit(fail ? 1 : 0);
})();
