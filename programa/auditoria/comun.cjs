// Entorno propio de la auditoria (no comparte codigo con bateria.cjs). LiteSVM: sin red, sin claves reales.
const fs = require("fs"), crypto = require("crypto"), path = require("path");
const req = n => { try { return require(n); } catch (_) { return require(path.join(__dirname, "..", "bateria", "node_modules", n)); } };
const { LiteSVM } = req("litesvm"), W = req("@solana/web3.js"), spl = req("@solana/spl-token");
const { PublicKey: PK, Keypair, Transaction, TransactionInstruction: TI, SystemProgram, ComputeBudgetProgram } = W;
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const MAIN = arg("--red", "mainnet") === "mainnet", SO = fs.readFileSync(arg("--so"));
const PID = new PK(MAIN ? "D6xpwqfm3hgZ6ZKNy5BqiLN4Co4LACB5bPYZcvtEKFk5" : "3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH");
const MINT = new PK(MAIN ? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" : "4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn");
const LOADER = new PK("BPFLoaderUpgradeab1e11111111111111111111111"), TOK = spl.TOKEN_PROGRAM_ID, SYS = SystemProgram.programId;
const D = 86400, U = 1000000n, ZERO = PK.default, START = 1900000000;
const sha = s => crypto.createHash("sha256").update(s).digest();
const ixd = n => sha("global:" + n).subarray(0, 8), acd = n => sha("account:" + n).subarray(0, 8), evd = n => sha("event:" + n).subarray(0, 8);
const n16 = v => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; }, n64 = v => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt.asUintN(64, BigInt(v))); return b; };
const memo = new Map(), cached = (k, f) => { let v = memo.get(k); if (!v) memo.set(k, v = f()); return v; };
const pda = (tag, ...rest) => cached("p" + tag + rest.map(r => r.toString("hex")).join("."), () => PK.findProgramAddressSync([Buffer.from(tag), ...rest], PID));
const at = (tag, ...rest) => pda(tag, ...rest)[0], bumpOf = (tag, ...rest) => pda(tag, ...rest)[1];
const CONF = at("config"), PDATA = PK.findProgramAddressSync([PID.toBuffer()], LOADER)[0];
const ata = o => cached("a" + o.toBase58(), () => spl.getAssociatedTokenAddressSync(MINT, o, true));
const ordA = (b, id) => at("order", b.toBuffer(), n64(id)), vauA = o => at("vault", o.toBuffer());
const lisA = (s, id) => at("bond", s.toBuffer(), n64(id)), obA = o => at("bond", o.toBuffer()), bvA = b => at("bond_vault", b.toBuffer());
const k = (p, s, w) => ({ pubkey: p, isSigner: !!s, isWritable: !!w });
const ix = (name, args, keys) => new TI({ programId: PID, data: Buffer.concat([ixd(name), ...args]), keys });
const IX = {
  configure: (c, admin, o = {}) => ix("configure", [c.op.toBuffer(), c.arb.toBuffer(), c.treas.toBuffer(), n16(c.bf), n16(c.sf), n64(c.delay), n64(c.timeout), Buffer.from([c.paused ? 1 : 0])], [k(admin, 1, 1), k(CONF, 0, 1), k(o.treas || c.treas), k(PID), k(PDATA), k(SYS)]),
  pause: who => ix("pause", [], [k(who, 1), k(CONF, 0, 1)]),
  unpause: who => ix("unpause", [], [k(who, 1), k(CONF, 0, 1), k(PID), k(PDATA)]),
  replace: (ord, old, now) => ix("replace_treasury", [], [k(CONF), k(ord, 0, 1), k(old), k(now)]),
  create: (op, b, id, s, price, end, exp, from) => { const o = ordA(b, id); return ix(exp === undefined ? "create_order" : "create_offer", [n64(id), s.toBuffer(), n64(price), n64(end)].concat(exp === undefined ? [] : [n64(exp)]), [k(b, 1), k(op, 1, 1), k(CONF), k(MINT), k(from || ata(b), 0, 1), k(o, 0, 1), k(vauA(o), 0, 1), k(TOK), k(SYS)]); },
  dispute: (b, o) => ix("open_dispute", [], [k(b, 1), k(CONF), k(o, 0, 1)]),
  settle: (name, who, ord, x, share) => ix(name, share === undefined ? [] : [n16(share)], [k(who, 1), k(CONF), k(ord, 0, 1), k(vauA(ord), 0, 1), k(ata(x.buyer), 0, 1), k(ata(x.seller), 0, 1), k(x.treas, 0, 1), k(x.rent, 0, 1), k(TOK), k(obA(ord), 0, 1), k(bvA(obA(ord)), 0, 1)]),
  accept: (op, ord, treas) => ix("accept_offer", [], [k(op, 1), k(CONF), k(ord, 0, 1), k(vauA(ord), 0, 1), k(treas, 0, 1), k(TOK)]),
  post: (op, s, id, amt, bps, until) => { const b = lisA(s, id); return ix("post_bond", [n64(id), n64(amt), n16(bps), n64(until)], [k(s, 1), k(op, 1, 1), k(CONF), k(MINT), k(ata(s), 0, 1), k(b, 0, 1), k(bvA(b), 0, 1), k(TOK), k(SYS)]); },
  withdraw: (who, b, s, rent, treas) => ix("withdraw_bond", [], [k(who, 1), k(CONF), k(b, 0, 1), k(bvA(b), 0, 1), k(ata(s), 0, 1), k(rent, 0, 1), k(TOK), k(treas, 0, 1)]),
  lock: (op, ord, b, rent, min) => { const n = obA(ord); return ix("lock_bond", [n64(min)], [k(op, 1, 1), k(CONF), k(ord), k(b, 0, 1), k(bvA(b), 0, 1), k(n, 0, 1), k(bvA(n), 0, 1), k(rent, 0, 1), k(MINT), k(TOK), k(SYS)]); },
  paybond: (ord, x, treas) => { const b = obA(ord); return ix("pay_bond", [], [k(CONF), k(b, 0, 1), k(bvA(b), 0, 1), k(ata(x.buyer), 0, 1), k(ata(x.seller), 0, 1), k(treas, 0, 1), k(x.rent, 0, 1), k(TOK)]); },
};
class Net {
  constructor() { this.vm = new LiteSVM(); this.payer = Keypair.generate(); this.fund(this.payer.publicKey, 10n ** 15n); this.maxCU = {};
    this.vm.addProgramWithLoader(PID.toBase58(), SO, LOADER.toBase58()); this.admin = Keypair.generate(); this.fund(this.admin.publicKey, 10n ** 12n);
    const pd = Buffer.alloc(45 + SO.length); pd.writeUInt32LE(3, 0); pd[12] = 1; this.admin.publicKey.toBuffer().copy(pd, 13); SO.copy(pd, 45); this.put(PDATA, LOADER, pd, 10n ** 10n);
    this.circle = Keypair.generate(); const m = Buffer.alloc(82); m.writeUInt32LE(1, 0); this.circle.publicKey.toBuffer().copy(m, 4); m[44] = 6; m[45] = 1; m.writeUInt32LE(1, 46); this.circle.publicKey.toBuffer().copy(m, 50); this.put(MINT, TOK, m, 10n ** 9n); this.time(START); }
  fund(a, n) { const x = this.acc(a); this.put(a, SYS, Buffer.alloc(0), (x ? x.lam : 0n) + BigInt(n)); }
  put(a, owner, data, lam) { this.vm.setAccount({ address: a.toBase58(), programAddress: owner.toBase58(), data: new Uint8Array(data), executable: false, lamports: BigInt(lam), space: BigInt(data.length) }); }
  acc(a) { const x = this.vm.getAccount(a.toBase58()); return x && x.exists !== false && BigInt(x.lamports) > 0n ? { owner: x.programAddress, data: Buffer.from(x.data), lam: BigInt(x.lamports) } : null; }
  time(t) { const c = this.vm.getClock(); c.unixTimestamp = BigInt(t); this.vm.setClock(c); this.now = t; }
  tok(a) { const x = this.acc(a); if (!x || x.owner !== TOK.toBase58() || x.data.length !== 165) return null; return { owner: new PK(x.data.subarray(32, 64)), amount: x.data.readBigUInt64LE(64), frozen: x.data[108] === 2 }; }
  tx(ixs, signers = [], name) { const t = new Transaction(); t.add(...ixs); t.feePayer = this.payer.publicKey; this.vm.expireBlockhash(); t.recentBlockhash = this.vm.latestBlockhash();
    const seen = new Set([this.payer.publicKey.toBase58()]), ss = [this.payer]; for (const s of signers) if (!seen.has(s.publicKey.toBase58())) { seen.add(s.publicKey.toBase58()); ss.push(s); } t.sign(...ss);
    const r = this.vm.inner.sendLegacyTransaction(new Uint8Array(t.serialize())), bad = typeof r.err === "function", me = bad ? r.meta() : r, logs = me.logs(), cu = Number(me.computeUnitsConsumed()); if (name && !bad) this.maxCU[name] = Math.max(this.maxCU[name] || 0, cu);
    const j = logs.join("\n"); return { ok: !bad, logs, cu, err: bad ? (/Error Code: (\w+)/.exec(j) || /custom program error: (0x[0-9a-f]+)/.exec(j) || [0, r.toString().slice(0, 160)])[1] : null }; }
  ok(ixs, signers, name) { const r = this.tx(ixs, signers, name); if (!r.ok) throw new Error("debia funcionar " + (name || "") + ": " + r.err + "\n" + r.logs.slice(-5).join("\n")); return r; }
  no(ixs, signers, want) { const r = this.tx(ixs, signers); if (r.ok) throw new Error("ACEPTADO, se esperaba " + want); if (want && ![].concat(want).includes(r.err)) throw new Error("rechazado con " + r.err + ", se esperaba " + want); return r; }
  mkAta(o) { return spl.createAssociatedTokenAccountIdempotentInstruction(this.payer.publicKey, ata(o), o, MINT); }
  mint(o, n) { this.ok([this.mkAta(o), spl.createMintToInstruction(MINT, ata(o), this.circle.publicKey, n)], [this.circle]); }
  freeze(a) { this.ok([spl.createFreezeAccountInstruction(a, MINT, this.circle.publicKey)], [this.circle]); }
  thaw(a) { this.ok([spl.createThawAccountInstruction(a, MINT, this.circle.publicKey)], [this.circle]); }
}
const events = (r, name) => r.logs.filter(l => l.startsWith("Program data: ")).map(l => Buffer.from(l.slice(14), "base64")).filter(b => b.subarray(0, 8).equals(evd(name))).map(b => b.subarray(8));
module.exports = { LiteSVM, arg, MAIN, SO, PID, MINT, LOADER, TOK, SYS, D, U, ZERO, START, n16, n64, CONF, PDATA, ata, ordA, vauA, lisA, obA, bvA, bumpOf, k, ix, IX, Net, events, acd, PK, Keypair, TI, W, spl, SystemProgram, ComputeBudgetProgram };
