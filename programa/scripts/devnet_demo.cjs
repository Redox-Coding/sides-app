// Sides escrow · devnet setup + end-to-end demo (Chain Detective, 2026-11-21).
// Usage (from a folder with @coral-xyz/anchor 0.32.1, @solana/web3.js 1.x, @solana/spl-token 0.4):
//   IDL=path/to/sides_escrow.json KEYDIR=~/.config/chain-detective/sides node devnet_demo.cjs
// Keys are read from KEYDIR (600 files, never printed). Devnet only.
// Steps: initialize_config (USDC devnet) -> switch to a mintable test mint (devnet USDC needs Circle's faucet)
// -> order A: create -> delivered -> confirm; order B: create -> delivered -> dispute -> arbiter 100 % buyer (no fee);
// order C: create -> seller cancels (no fee) -> switch config back to devnet USDC.
// Sides pays everything (Redox 2026-11-21): the operator wallet is the transaction fee payer of every
// buyer/seller/arbiter transaction and the `payer` of the order + vault rent (returned on close).
// The script checks that buyer and seller SOL balances do not move.
// Writes devnet_demo_result.json (or $OUT) with signatures and explorer links.
const anchor = require("@coral-xyz/anchor");
const { Connection, Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL, Transaction } = require("@solana/web3.js");
const spl = require("@solana/spl-token");
const fs = require("fs"), path = require("path");

const RPC = process.env.RPC || "https://api.devnet.solana.com";
const KEYDIR = process.env.KEYDIR;
const USDC_DEVNET = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const BPF = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const idl = JSON.parse(fs.readFileSync(process.env.IDL, "utf8"));
const load = (f) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(KEYDIR, f), "utf8"))));
function loadOrCreate(f) {
  const p = path.join(KEYDIR, f);
  if (!fs.existsSync(p)) { const k = Keypair.generate(); fs.writeFileSync(p, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 }); }
  return load(f);
}
const out = { cluster: "devnet", steps: [] };
const link = (sig) => "https://explorer.solana.com/tx/" + sig + "?cluster=devnet";
const addr = (a) => "https://explorer.solana.com/address/" + a + "?cluster=devnet";
function log(step, sig, extra = {}) { out.steps.push({ step, sig, url: sig ? link(sig) : undefined, ...extra }); console.log(step, sig ? link(sig) : "", JSON.stringify(extra)); save(); }
function save() { fs.writeFileSync(process.env.OUT || "devnet_demo_result.json", JSON.stringify(out, null, 1)); }

(async () => {
  const conn = new Connection(RPC, "confirmed");
  const admin = load("devnet-deployer.json");
  const operator = loadOrCreate("devnet-operator.json");
  const arbiter = loadOrCreate("devnet-arbiter.json");
  const buyer = loadOrCreate("devnet-buyer.json");
  const seller = loadOrCreate("devnet-seller.json");
  const provider = new anchor.AnchorProvider(conn, new anchor.Wallet(admin), { commitment: "confirmed", preflightCommitment: "confirmed" });
  const program = new anchor.Program(idl, provider);
  const pid = program.programId;
  out.program = pid.toBase58(); out.programUrl = addr(out.program);
  out.roles = { admin: admin.publicKey.toBase58(), operator: operator.publicKey.toBase58(), arbiter: arbiter.publicKey.toBase58(), buyer: buyer.publicKey.toBase58(), seller: seller.publicKey.toBase58() };
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], pid);
  const [programData] = PublicKey.findProgramAddressSync([pid.toBuffer()], BPF);
  out.config = config.toBase58();

  // Only the Sides operator needs SOL: it pays tx fees and rent for everybody.
  if ((await conn.getBalance(operator.publicKey)) < 0.03 * LAMPORTS_PER_SOL)
    log("fund Sides operator (0.05 SOL)", await provider.sendAndConfirm(new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: operator.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL })), []));
  // Every user transaction is built by Sides, fee payer = operator, then signed by the user.
  let sidesFees = 0;
  async function sendAsSides(builder, signers) {
    const tx = await builder.transaction();
    tx.feePayer = operator.publicKey;
    const bh = await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = bh.blockhash;
    tx.sign(operator, ...signers.filter((k) => !k.publicKey.equals(operator.publicKey)));
    const sig = await conn.sendRawTransaction(tx.serialize());
    await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
    let t = null;
    for (let i = 0; i < 40 && !t; i++) { t = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }); if (!t) await new Promise((r) => setTimeout(r, 500)); }
    if (!t || t.meta.err) throw new Error("tx failed " + sig);
    const payer = t.transaction.message.staticAccountKeys ? t.transaction.message.staticAccountKeys[0] : t.transaction.message.accountKeys[0];
    if (!payer.equals(operator.publicKey)) throw new Error("fee payer is not Sides: " + sig);
    sidesFees += t.meta.fee;
    return sig;
  }
  const sol = (k) => conn.getBalance(k.publicKey, "confirmed");
  const solStart = { buyer: await sol(buyer), seller: await sol(seller), operator: await sol(operator) };

  const treasuryUsdc = (await spl.getOrCreateAssociatedTokenAccount(conn, admin, USDC_DEVNET, admin.publicKey)).address;
  out.treasuryUsdc = treasuryUsdc.toBase58();
  const args = (o = {}) => ({ operator: operator.publicKey, arbiter: arbiter.publicKey, buyerFeeBps: 250, sellerFeeBps: 250,
    releaseDelaySecs: new anchor.BN(86400), disputeSlaSecs: new anchor.BN(72 * 3600), disputeTimeoutSecs: new anchor.BN(30 * 86400), ...o });

  if (!(await conn.getAccountInfo(config))) {
    const sig = await program.methods.initializeConfig(args()).accountsStrict({ admin: admin.publicKey, config, mint: USDC_DEVNET, treasury: treasuryUsdc,
      program: pid, programData, systemProgram: SystemProgram.programId }).rpc();
    log("initialize_config (admin=deployer, operator, arbiter, treasury=USDC devnet ATA, fees 2.5%+2.5%, release 24 h, SLA 72 h, safety net 30 d)", sig);
  } else log("config already initialized", null);

  // test mint (devnet USDC can only be obtained from Circle's faucet)
  let tmint;
  const tPath = path.join(KEYDIR, "devnet-test-mint.json");
  if (fs.existsSync(tPath)) tmint = new PublicKey(JSON.parse(fs.readFileSync(tPath, "utf8")).mint);
  else { tmint = await spl.createMint(conn, admin, admin.publicKey, null, 6); fs.writeFileSync(tPath, JSON.stringify({ mint: tmint.toBase58() }), { mode: 0o600 }); }
  out.testMint = tmint.toBase58();
  const tTreasury = (await spl.getOrCreateAssociatedTokenAccount(conn, admin, tmint, admin.publicKey)).address;
  const buyerT = (await spl.getOrCreateAssociatedTokenAccount(conn, admin, tmint, buyer.publicKey)).address;
  const sellerT = (await spl.getOrCreateAssociatedTokenAccount(conn, admin, tmint, seller.publicKey)).address;
  log("mint 100 test USDC to buyer", await spl.mintTo(conn, admin, tmint, buyerT, admin, 100_000_000));
  log("update_config -> test mint (demo only)", await program.methods.updateConfig(args(), admin.publicKey, false)
    .accountsStrict({ admin: admin.publicKey, config, mint: tmint, treasury: tTreasury }).rpc());

  const bal = async (a) => Number((await spl.getAccount(conn, a)).amount) / 1e6;
  const orderPda = (id) => PublicKey.findProgramAddressSync([Buffer.from("order"), buyer.publicKey.toBuffer(), new anchor.BN(id).toArrayLike(Buffer, "le", 8)], pid)[0];
  const vaultPda = (o) => PublicKey.findProgramAddressSync([Buffer.from("vault"), o.toBuffer()], pid)[0];
  const base = Math.floor(Date.now() / 1000) % 1_000_000_000;
  async function create(id, price) {
    const now = Math.floor(Date.now() / 1000), order = orderPda(id);
    const sig = await sendAsSides(program.methods.createOrder(new anchor.BN(id), seller.publicKey, new anchor.BN(price * 1e6), new anchor.BN(now + 3600), new anchor.BN(now + 7200))
      .accountsStrict({ buyer: buyer.publicKey, operator: operator.publicKey, payer: operator.publicKey, config, mint: tmint, buyerToken: buyerT, order,
        vault: vaultPda(order), tokenProgram: spl.TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }), [buyer]);
    return { order, sig };
  }
  const settleAcc = (order, caller) => ({ caller, config, order, vault: vaultPda(order), mint: tmint, buyerToken: buyerT, sellerToken: sellerT,
    treasuryToken: tTreasury, rentPayer: operator.publicKey, tokenProgram: spl.TOKEN_PROGRAM_ID });

  // Order A: happy path
  const s0 = { b: await bal(buyerT), s: await bal(sellerT), t: await bal(tTreasury) };
  const A = await create(base * 10 + 1, 10);
  log("order A · create_order 10 USDC (buyer pays 10.25 into the vault; Sides pays fee + rent)", A.sig, { order: A.order.toBase58(), orderUrl: addr(A.order.toBase58()) });
  log("order A · mark_delivered (seller signs, Sides pays)", await sendAsSides(program.methods.markDelivered().accountsStrict({ authority: seller.publicKey, config, order: A.order }), [seller]));
  log("order A · confirm_received (buyer signs, Sides pays)", await sendAsSides(program.methods.confirmReceived().accountsStrict(settleAcc(A.order, buyer.publicKey)), [buyer]));
  const s1 = { b: await bal(buyerT), s: await bal(sellerT), t: await bal(tTreasury) };
  out.orderA = { buyer: +(s1.b - s0.b).toFixed(6), seller: +(s1.s - s0.s).toFixed(6), treasury: +(s1.t - s0.t).toFixed(6), closed: !(await conn.getAccountInfo(A.order)) };

  // Order B: dispute resolved 100 % for the buyer -> full refund, no Sides fee
  const B = await create(base * 10 + 2, 20);
  log("order B · create_order 20 USDC", B.sig, { order: B.order.toBase58(), orderUrl: addr(B.order.toBase58()) });
  log("order B · mark_delivered (seller)", await sendAsSides(program.methods.markDelivered().accountsStrict({ authority: seller.publicKey, config, order: B.order }), [seller]));
  log("order B · open_dispute (buyer) -> DisputeOpened", await sendAsSides(program.methods.openDispute().accountsStrict({ buyer: buyer.publicKey, config, order: B.order }), [buyer]));
  log("order B · resolve_dispute 0 % seller (arbiter) -> full refund, no fee", await sendAsSides(program.methods.resolveDispute(0).accountsStrict(settleAcc(B.order, arbiter.publicKey)), [arbiter]));
  const s2 = { b: await bal(buyerT), s: await bal(sellerT), t: await bal(tTreasury) };
  out.orderB = { buyer: +(s2.b - s1.b).toFixed(6), seller: +(s2.s - s1.s).toFixed(6), treasury: +(s2.t - s1.t).toFixed(6), closed: !(await conn.getAccountInfo(B.order)) };

  // Order C: seller cancels -> full refund, no Sides fee
  const C = await create(base * 10 + 3, 5);
  log("order C · create_order 5 USDC", C.sig, { order: C.order.toBase58(), orderUrl: addr(C.order.toBase58()) });
  log("order C · cancel_by_seller -> full refund, no fee", await sendAsSides(program.methods.cancelBySeller().accountsStrict(settleAcc(C.order, seller.publicKey)), [seller]));
  const s3 = { b: await bal(buyerT), s: await bal(sellerT), t: await bal(tTreasury) };
  out.orderC = { buyer: +(s3.b - s2.b).toFixed(6), seller: +(s3.s - s2.s).toFixed(6), treasury: +(s3.t - s2.t).toFixed(6), closed: !(await conn.getAccountInfo(C.order)) };

  const solEnd = { buyer: await sol(buyer), seller: await sol(seller), operator: await sol(operator) };
  out.sol = { start: solStart, end: solEnd, sidesTxFeesLamports: sidesFees,
    buyerPaidLamports: solStart.buyer - solEnd.buyer, sellerPaidLamports: solStart.seller - solEnd.seller,
    sidesSpentLamports: solStart.operator - solEnd.operator, rentReturnedToSides: solStart.operator - solEnd.operator === sidesFees };
  if (out.sol.buyerPaidLamports !== 0 || out.sol.sellerPaidLamports !== 0) throw new Error("buyer or seller paid SOL");
  if (out.orderB.treasury !== 0 || out.orderC.treasury !== 0) throw new Error("Sides charged a fee on a refund");

  log("update_config -> back to devnet USDC", await program.methods.updateConfig(args(), admin.publicKey, false)
    .accountsStrict({ admin: admin.publicKey, config, mint: USDC_DEVNET, treasury: treasuryUsdc }).rpc());
  const c = await program.account.config.fetch(config);
  out.finalConfig = { mint: c.mint.toBase58(), treasury: c.treasury.toBase58(), operator: c.operator.toBase58(), arbiter: c.arbiter.toBase58(),
    fees: [c.buyerFeeBps, c.sellerFeeBps], releaseDelaySecs: c.releaseDelaySecs.toNumber(), disputeSlaSecs: c.disputeSlaSecs.toNumber(), disputeTimeoutSecs: c.disputeTimeoutSecs.toNumber() };
  save(); console.log("DONE");
})().catch((e) => { out.error = String(e).slice(0, 2000); save(); console.error("FAILED", String(e).slice(0, 2000)); process.exit(1); });
