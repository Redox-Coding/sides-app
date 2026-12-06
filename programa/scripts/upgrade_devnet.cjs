#!/usr/bin/env node
// Upgrades the DEVNET escrow (test app) in place with a CI binary. Devnet only: refuses any other cluster or program id.
// 5-dic-2026 (collateral): the new instructions need a bigger program, so it first extends ProgramData (rent paid by the
// payer, permanent) and then writes a temporary buffer (its rent comes back to the payer in the Upgrade itself).
//
//   NODE_PATH=<dir with @solana/web3.js> node upgrade_devnet.cjs --so sides_escrow_devnet.so --sha256 <hex> [--dry]
//        [--cerrar-programa <keypair.json of its authority>:<program id>]   recover the rent of a finished devnet rehearsal
//        [--prestamo-operador <SOL>]                                         borrow SOL from the devnet operator, returned at the end
//
// Keys (files 600, never printed): ~/.config/chain-detective/sides/devnet-deployer.json (payer) and
// devnet-minimo-admin.json (upgrade authority of 3cUV…). Writes a JSON log next to the binary.
const { W, fs, crypto, ld, c, RPC } = require("./_devnet_helper.cjs");
const { PublicKey, Transaction, SystemProgram, TransactionInstruction, SYSVAR_RENT_PUBKEY, SYSVAR_CLOCK_PUBKEY, ComputeBudgetProgram, Keypair } = W;
const PROGRAM = new PublicKey("3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH");
const DEVNET_USDC = new PublicKey("4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn");
const BPF = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const DRY = process.argv.includes("--dry");
const die = m => { console.error("ERROR: " + m); process.exit(1); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sol = l => (l / 1e9).toFixed(6);
const TROZO = 800, CONC = 12; // a Write with 2 signatures + 800 B fits in the 1232 B packet (950 B did not)
const log = { at: new Date().toISOString(), program: PROGRAM.toBase58(), steps: [] };
const step = (n, sig, x) => { log.steps.push(Object.assign({ n, sig: sig || null, url: sig ? "https://explorer.solana.com/tx/" + sig + "?cluster=devnet" : null }, x || {})); console.log("  OK " + n + (sig ? " · " + sig : "")); };

(async () => {
  const soPath = arg("--so"), want = arg("--sha256");
  if (!soPath || !want) die("uso: --so <fichero> --sha256 <hex>");
  const gh = await c.getGenesisHash();
  if (gh !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") die("no es devnet (genesis " + gh + ")");
  const so = fs.readFileSync(soPath);
  const sha = crypto.createHash("sha256").update(so).digest("hex");
  if (sha !== want) die("sha256 no coincide: " + sha);
  if (so.readUInt32BE(0) !== 0x7f454c46 || so.readUInt32LE(48) !== 3) die("no es un ELF SBPF v3 (devnet solo acepta v3)");
  if (so.indexOf(PROGRAM.toBuffer()) < 0 || so.indexOf(DEVNET_USDC.toBuffer()) < 0) die("el binario no lleva el program id / mint de devnet");
  const payer = ld("devnet-deployer.json"), auth = ld("devnet-minimo-admin.json"), operator = ld("devnet-operator.json");
  const pd = PublicKey.findProgramAddressSync([PROGRAM.toBuffer()], BPF)[0];
  const pdAcc = await c.getAccountInfo(pd);
  if (!pdAcc || !pdAcc.owner.equals(BPF)) die("ProgramData no encontrado");
  const curAuth = pdAcc.data[12] ? new PublicKey(pdAcc.data.subarray(13, 45)) : null;
  if (!curAuth || !curAuth.equals(auth.publicKey)) die("la upgrade authority no es " + auth.publicKey.toBase58());
  // the loader refuses ExtendProgram below 10,240 B (devnet, 5-dic 22:14): grow by at least that much
  const curLen = pdAcc.data.length - 45, extra = (d => d > 0 ? Math.max(d, 10240) : 0)(so.length - curLen);
  const bufSize = 37 + so.length;
  const rBuf = await c.getMinimumBalanceForRentExemption(bufSize);
  const rExt = extra ? (await c.getMinimumBalanceForRentExemption(45 + curLen + extra)) - pdAcc.lamports : 0;
  const nW = Math.ceil(so.length / TROZO), feeW = 10000; // 2 signatures (payer + buffer authority)
  const need = Math.max(0, rExt) + rBuf + nW * feeW + 50000;
  let bal = await c.getBalance(payer.publicKey);
  Object.assign(log, { binario: { bytes: so.length, sha256: sha }, antes: { bytes: curLen, rentaProgramData: sol(pdAcc.lamports) }, extender: extra, rentaExtraPermanente: sol(Math.max(0, rExt)), bufferTemporal: sol(rBuf), feesEscritura: sol(nW * feeW), necesario: sol(need), saldoPagador: sol(bal) });
  console.log(JSON.stringify(log, null, 1));
  if (DRY) return;

  const build = async (ixs, signers, cu, bh) => {
    const tx = new Transaction(); tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: cu || 200000 }), ...ixs);
    tx.feePayer = payer.publicKey; bh = bh || await c.getLatestBlockhash("confirmed");
    tx.recentBlockhash = bh.blockhash; tx.lastValidBlockHeight = bh.lastValidBlockHeight;
    tx.sign(payer, ...signers.filter(s => !s.publicKey.equals(payer.publicKey))); return tx;
  };
  const one = async (n, ixs, signers, cu) => {
    for (let k = 0; k < 4; k++) {
      const tx = await build(ixs, signers, cu);
      const sim = await c.simulateTransaction(tx);
      if (sim.value.err) throw new Error(n + ": simulación " + JSON.stringify(sim.value.err) + "\n" + (sim.value.logs || []).slice(-8).join("\n"));
      const sig = await c.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
      for (let t = 0; t < 60; t++) { const s = (await c.getSignatureStatuses([sig])).value[0]; if (s && s.err) throw new Error(n + " falló " + JSON.stringify(s.err)); if (s && /confirmed|finalized/.test(s.confirmationStatus)) { step(n, sig); return sig; } await sleep(1000); }
    }
    throw new Error(n + ": no se confirmó");
  };

  // optional: recover a finished devnet rehearsal program (Close, loader ix 5) -> payer
  const cp = arg("--cerrar-programa");
  if (cp) {
    const [kf, pid] = cp.split(":"); const a2 = ld(kf), P2 = new PublicKey(pid);
    if (P2.equals(PROGRAM)) die("no se cierra el programa de la app de pruebas");
    const pd2 = PublicKey.findProgramAddressSync([P2.toBuffer()], BPF)[0], acc2 = await c.getAccountInfo(pd2);
    if (acc2) {
      const d = Buffer.alloc(4); d.writeUInt32LE(5);
      await one("cerrar programa de ensayo " + pid + " (+" + sol(acc2.lamports) + " SOL)", [new TransactionInstruction({ programId: BPF, data: d, keys: [
        { pubkey: pd2, isSigner: false, isWritable: true }, { pubkey: payer.publicKey, isSigner: false, isWritable: true },
        { pubkey: a2.publicKey, isSigner: true, isWritable: false }, { pubkey: P2, isSigner: false, isWritable: true }] })], [a2], 50000);
    }
  }
  const loan = Math.round(Number(arg("--prestamo-operador") || 0) * 1e9);
  if (loan > 0) await one("préstamo del operator " + sol(loan) + " SOL", [SystemProgram.transfer({ fromPubkey: operator.publicKey, toPubkey: payer.publicKey, lamports: loan })], [operator], 20000);
  bal = await c.getBalance(payer.publicKey);
  if (!arg("--buffer") && bal < need) die("saldo insuficiente: " + sol(bal) + " < " + sol(need));

  // 1. extend ProgramData (ExtendProgramChecked = 9, signed by the upgrade authority; older clusters: ExtendProgram = 6)
  if (extra > 0 && !arg("--buffer")) {
    const mk = (ix, withAuth) => { const d = Buffer.alloc(8); d.writeUInt32LE(ix, 0); d.writeUInt32LE(extra, 4);
      const keys = [{ pubkey: pd, isSigner: false, isWritable: true }, { pubkey: PROGRAM, isSigner: false, isWritable: true }];
      if (withAuth) keys.push({ pubkey: auth.publicKey, isSigner: true, isWritable: false });
      keys.push({ pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, { pubkey: payer.publicKey, isSigner: true, isWritable: true });
      return new TransactionInstruction({ programId: BPF, data: d, keys }); };
    try { await one("ExtendProgramChecked +" + extra + " B", [mk(9, true)], [auth], 100000); }
    catch (e) { console.log("  ExtendProgramChecked no disponible: " + String(e.message).split("\n")[0]); await one("ExtendProgram +" + extra + " B", [mk(6, false)], [], 100000); }
  }
  // 2. buffer (authority = upgrade authority) + writes
  const bf = arg("--buffer"); // resume: keypair file of a buffer created by a previous run (its rent is already paid)
  const buf = bf ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(bf)))) : Keypair.generate();
  const ini = Buffer.alloc(4); ini.writeUInt32LE(0);
  if (!bf) await one("crear buffer " + bufSize + " B", [SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: buf.publicKey, lamports: rBuf, space: bufSize, programId: BPF }),
    new TransactionInstruction({ programId: BPF, data: ini, keys: [{ pubkey: buf.publicKey, isSigner: false, isWritable: true }, { pubkey: auth.publicKey, isSigner: false, isWritable: false }] })], [buf], 50000);
  log.buffer = buf.publicKey.toBase58();
  if (!bf) fs.writeFileSync(soPath + ".buffer.json", JSON.stringify(Array.from(buf.secretKey)), { mode: 0o600 }); // to recover its rent if this run dies
  const ixWrite = (o, bytes) => { const d = Buffer.alloc(4 + 4 + 8 + bytes.length); d.writeUInt32LE(1, 0); d.writeUInt32LE(o, 4); d.writeBigUInt64LE(BigInt(bytes.length), 8); bytes.copy(d, 16);
    return new TransactionInstruction({ programId: BPF, data: d, keys: [{ pubkey: buf.publicKey, isSigner: false, isWritable: true }, { pubkey: auth.publicKey, isSigner: true, isWritable: false }] }); };
  const offs = []; for (let o = 0; o < so.length; o += TROZO) offs.push(o);
  for (let ronda = 1; ronda <= 8; ronda++) {
    const a = await c.getAccountInfo(buf.publicKey, "confirmed"), d = a.data.subarray(37);
    const pend = offs.filter(o => !d.subarray(o, o + TROZO).equals(so.subarray(o, o + TROZO)));
    if (!pend.length) break;
    console.log("  ronda " + ronda + ": " + pend.length + " trozos");
    for (let w = 0; w < pend.length; w += 120) {
      const ola = pend.slice(w, w + 120), bh = await c.getLatestBlockhash("confirmed"); let i = 0;
      await Promise.all(Array.from({ length: CONC }, async () => { while (i < ola.length) { const o = ola[i++]; const tx = await build([ixWrite(o, so.subarray(o, o + TROZO))], [auth], 20000, bh);
        for (let k = 0; k < 4; k++) { try { await c.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 3 }); break; } catch (e) { if (!log.writeError) { log.writeError = String(e.message || e).slice(0, 200); console.log("  error de envío: " + log.writeError); } await sleep(700 * (k + 1)); } } } }));
      await sleep(6000);
    }
  }
  const fin = (await c.getAccountInfo(buf.publicKey, "confirmed")).data.subarray(37);
  if (!fin.equals(so)) die("el buffer no coincide con el binario tras 8 rondas (buffer " + buf.publicKey.toBase58() + ")");
  step("buffer escrito y verificado byte a byte", null, { escrituras: offs.length });
  // 3. Upgrade (loader ix 3): the buffer's rent goes back to the payer (spill)
  const up = Buffer.alloc(4); up.writeUInt32LE(3);
  await one("Upgrade 3cUV…", [new TransactionInstruction({ programId: BPF, data: up, keys: [
    { pubkey: pd, isSigner: false, isWritable: true }, { pubkey: PROGRAM, isSigner: false, isWritable: true }, { pubkey: buf.publicKey, isSigner: false, isWritable: true },
    { pubkey: payer.publicKey, isSigner: false, isWritable: true }, { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false }, { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
    { pubkey: auth.publicKey, isSigner: true, isWritable: false }] })], [auth], 400000);
  const after = await c.getAccountInfo(pd, "confirmed");
  const ok = after.data.subarray(45, 45 + so.length).equals(so) && after.data.subarray(45 + so.length).every(b => b === 0);
  step("ProgramData = binario nuevo", null, { ok, bytes: after.data.length - 45, renta: sol(after.lamports) });
  if (!ok) die("ProgramData no coincide");
  if (loan > 0) await one("devolver préstamo al operator", [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: operator.publicKey, lamports: loan })], [], 20000);
  log.saldoPagadorFinal = sol(await c.getBalance(payer.publicKey));
  fs.writeFileSync(soPath + ".upgrade.json", JSON.stringify(log, null, 1));
  console.log("FIN · log " + soPath + ".upgrade.json");
})().catch(e => { console.error(e.message || e); try { fs.writeFileSync(arg("--so") + ".upgrade-error.json", JSON.stringify(log, null, 1)); } catch (_) {} process.exit(1); });
