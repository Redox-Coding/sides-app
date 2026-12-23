// Secuencias al azar: el binario frente a un modelo escrito desde la documentacion. Tras CADA paso se comparan todas las cuentas de
// token, todos los campos de config, pedidos y colaterales, los eventos y la renta de cada operador.
//   node modelo.cjs --so X.so --red mainnet --n 1000 --desde 1 --pasos 60
const C = require("./comun.cjs"), { MAIN, D, U, ZERO, START, CONF, ata, ordA, vauA, lisA, obA, bvA, bumpOf, IX, Net, events, acd, PK, Keypair, spl, arg, n64 } = C;
const RULE = MAIN ? 3 * D : 0, MIND = MAIN ? D : 0, MINT_TO = MAIN ? 7 * D : 1;
const RENT = n => BigInt(new (require("./comun.cjs").LiteSVM)().minimumBalanceForRentExemption(BigInt(n))), R_ORD = RENT(186), R_BOND = RENT(172), R_TOK = RENT(165);
const cuenta = {}, suma = t => { cuenta[t] = (cuenta[t] || 0) + 1; };
function azar(seed) { let a = seed >>> 0, b = 0x9E3779B9; const f = () => { a = (Math.imul(a ^ (a >>> 13), 0x5bd1e995) + b) >>> 0; b = (b + 0x6D2B79F5) >>> 0; let t = a ^ (a >>> 15); t = Math.imul(t, 0x2c1b3c6d); t ^= t >>> 12; t = Math.imul(t, 0x297a2d39); return (t ^ (t >>> 15)) >>> 0; }; for (let i = 0; i < 5; i++) f(); return n => f() % n; }
function partida(seed, pasos) {
  const r = azar(seed), pick = a => a[r(a.length)], one = n => r(n) === 0, N = new Net(), P = {};
  for (const x of ["op1", "op2", "arb1", "arb2", "b1", "b2", "s1", "s2", "evil", "t1", "t2", "t3"]) { P[x] = Keypair.generate(); }
  const pk = x => P[x].publicKey, name = {}; for (const x in P) name[pk(x).toBase58()] = x;
  for (const x of ["op1", "op2"]) N.fund(pk(x), 10n ** 13n);
  const T = new Map(), key = a => a.toBase58(); // direccion -> {owner, amount, frozen}
  const setT = (a, owner, amount) => T.set(key(a), { a, owner, amount, frozen: false });
  for (const x of ["b1", "b2", "s1", "s2", "evil"]) { N.mint(pk(x), 50000n * U); setT(ata(pk(x)), pk(x), 50000n * U); }
  for (const x of ["t1", "t2", "t3"]) { N.mint(pk(x), 0n); setT(ata(pk(x)), pk(x), 0n); }
  let cfg = null, now = START; const orders = new Map(), bonds = new Map(), rent = { op1: 0n, op2: 0n }, ini = { op1: N.acc(pk("op1")).lam, op2: N.acc(pk("op2")).lam };
  const g = a => T.get(key(a)), open = a => { const t = g(a); return !!t && !t.frozen; };
  const dest = (who, treas) => { const t = g(ata(who)); if (!t) return null; if (!t.frozen && t.owner.equals(who)) return t; return open(treas) ? g(treas) : null; };
  const fl = (n, b) => n * BigInt(b) / 10000n;
  const usable = who => { const t = g(ata(who)); return !!t && !t.frozen && t.owner.equals(who); };
  const trail = [];
  // ---- liquidacion del modelo: devuelve null si no se puede, o la lista de pagos
  function liquida(o, share, arbitro) {
    const v = g(vauA(o.k)), pagos = [], ev = { held: [] }; if (v.frozen) return null;
    const sf = fl(o.sfee, share); let s = fl(o.price, share) - sf, t = open(o.treas) ? sf + fl(o.bfee, share) : 0n, b = v.amount - s - t; if (share === 10000) { s += b; b = 0n; }
    for (const [who, n] of [[o.seller, s], [o.buyer, b]]) if (n > 0n) { const d = dest(who, o.treas); if (!d) return null; pagos.push([d, n]); if (!d.a.equals(ata(who)) || !d.owner.equals(who) || d.frozen) ev.held.push([who, n]); }
    if (t > 0n) pagos.push([g(o.treas), t]);
    return { pagos, s, b, t, ev };
  }
  function pagaBond(b, toBuyer, treas) { const v = g(bvA(b.k)); if (v.frozen) return null; const out = [];
    for (const [who, n] of [[b.seller, v.amount - toBuyer], [b.buyerW, toBuyer]]) if (n > 0n) { const d = dest(who, treas); if (!d) return null; out.push([d, n]); } return out; }
  const cierraBond = b => { T.delete(key(bvA(b.k))); bonds.delete(key(b.k)); rent[name[key(b.rent)]] -= R_BOND + R_TOK; };
  function aplica(o, L, share, arbitro) { for (const [d, n] of L.pagos) d.amount += n; T.delete(key(vauA(o.k))); orders.delete(key(o.k)); rent[name[key(o.rent)]] -= R_ORD + R_TOK;
    const b = bonds.get(key(obA(o.k))); if (!b) return; if (b.decidido) { suma("cierre con colateral viejo pendiente"); return; }
    const v = g(bvA(b.k)).amount, base = v < o.price ? v : o.price, tb = arbitro ? fl(fl(base, 5000), 10000 - share) : 0n; b.buyerW = o.buyer;
    const p = pagaBond(b, tb, o.treas); if (p) { for (const [d, n] of p) d.amount += n; cierraBond(b); suma("colateral liquidado"); } else { b.decidido = true; b.toBuyer = tb; suma("colateral pendiente"); } }
  // ---- comparacion completa
  function compara(tag) {
    const mal = m => { throw new Error("semilla " + seed + " · " + tag + ": " + m + " · " + trail.slice(-14).join(" ")); };
    for (const x of ["b1", "b2", "s1", "s2", "evil", "t1", "t2", "t3"]) { const a = ata(pk(x)), m = g(a), c = N.tok(a); if (!!m !== !!c) mal(x + " existe=" + !!c); if (m && (m.amount !== c.amount || m.frozen !== c.frozen || !m.owner.equals(c.owner))) mal(x + " tiene " + c.amount + ", modelo " + m.amount); }
    const c = N.acc(CONF).data, w = [cfg.op, cfg.arb, cfg.treas]; w.forEach((p, i) => { if (!c.subarray(8 + 32 * i, 40 + 32 * i).equals(p.toBuffer())) mal("config " + i); });
    if (c.readUInt16LE(104) !== cfg.bf || c.readUInt16LE(106) !== cfg.sf || Number(c.readBigInt64LE(108)) !== cfg.delay || Number(c.readBigInt64LE(116)) !== cfg.timeout || (c[124] === 1) !== cfg.paused) mal("config valores");
    for (const o of orders.values()) { const x = N.acc(o.k); if (!x || x.data.length !== 186) mal("falta pedido"); const e = Buffer.concat([acd("Order"), n64(o.id), o.buyer.toBuffer(), o.seller.toBuffer(), o.treas.toBuffer(), o.rent.toBuffer(), n64(o.price), n64(o.bfee), n64(o.sfee), n64(o.release), n64(o.refund), Buffer.from([bumpOf("order", o.buyer.toBuffer(), n64(o.id)), bumpOf("vault", o.k.toBuffer())])]); if (!x.data.equals(e)) mal("pedido distinto"); const v = N.tok(vauA(o.k)), m = g(vauA(o.k)); if (!v || v.amount !== m.amount || !v.owner.equals(o.k)) mal("boveda " + (v && v.amount) + " modelo " + m.amount); }
    for (const b of bonds.values()) { const x = N.acc(b.k); if (!x || x.data.length !== 172) mal("falta colateral"); const seeds = b.order.equals(ZERO) ? [b.seller.toBuffer(), n64(b.id)] : [b.order.toBuffer()]; const e = Buffer.concat([acd("Bond"), b.seller.toBuffer(), n64(b.id), b.order.toBuffer(), C.n16(5000), b.rent.toBuffer(), Buffer.from([bumpOf("bond", ...seeds), bumpOf("bond_vault", b.k.toBuffer())]), n64(b.amount), n64(b.until), (b.decidido ? b.buyerW : ZERO).toBuffer(), n64(b.decidido ? b.toBuyer : 0n)]); if (!x.data.equals(e)) mal("colateral distinto"); const v = N.tok(bvA(b.k)), m = g(bvA(b.k)); if (!v || v.amount !== m.amount) mal("boveda colateral"); }
    for (const x of ["op1", "op2"]) { const l = N.acc(pk(x)).lam; if (l !== ini[x] - rent[x]) mal("renta de " + x + ": " + (ini[x] - l) + " modelo " + rent[x]); }
  }
  const muertos = []; // direcciones ya cerradas: tienen que seguir vacias salvo que el modelo las reabra
  function paso(tag, ixs, sg, vale, efecto) { const x = N.tx(ixs, sg, tag); trail.push(tag + (x.ok ? "+" : "-" + x.err)); suma(tag + (x.ok ? " si" : " no")); if (x.ok !== !!vale) throw new Error("semilla " + seed + " · " + tag + ": contrato " + (x.ok ? "ACEPTA" : "rechaza (" + x.err + ")") + ", modelo " + (vale ? "acepta" : "rechaza") + " · " + trail.slice(-14).join(" ")); if (x.ok && efecto) efecto(x); compara(tag); return x.ok; }
  // ---- acciones
  const nuevaCfg = () => { const c = { op: pk(pick(["op1", "op1", "op2"])), arb: pk(pick(["arb1", "arb2"])), treas: ata(pk(pick(["t1", "t2", "t3", "t1", "s1"]))), bf: r(1001), sf: r(1001), delay: MIND + r(5) * D, timeout: Math.max(MINT_TO, pick([7, 8, 30, 90]) * D), paused: one(12) };
    if (one(8)) { const m = r(7); if (m === 0) c.bf = 1001 + r(9000); if (m === 1) c.sf = 1001 + r(9000); if (m === 2) c.delay = pick([MIND - 1, 30 * D + 1]); if (m === 3) c.timeout = pick([MINT_TO - 1, 90 * D + 1]); if (m === 4) c.op = c.arb; if (m === 5) c.op = ZERO; if (m === 6) c.arb = ZERO; } if (one(10)) { c.delay = 30 * D; c.timeout = MINT_TO; } return c; };
  function configura() { const c = nuevaCfg(), t = g(c.treas), quien = cfg && one(8) ? pick([P.op1, P.arb1, P.evil]) : N.admin; if (quien !== N.admin) N.fund(quien.publicKey, 0n + 10n ** 10n), ini[name[key(quien.publicKey)]] !== undefined && (ini[name[key(quien.publicKey)]] += 10n ** 10n);
    const v = quien === N.admin && t && !t.frozen && ata(t.owner).equals(c.treas) && !c.op.equals(ZERO) && !c.arb.equals(ZERO) && !c.op.equals(c.arb) && c.bf <= 1000 && c.sf <= 1000 && c.delay >= MIND && c.delay <= 30 * D && c.timeout >= MINT_TO && c.timeout <= 90 * D;
    if (!cfg) { if (!v) return; N.ok([IX.configure(c, N.admin.publicKey)], [N.admin]); cfg = c; compara("inicio"); return; }
    paso("configure", [IX.configure(c, quien.publicKey)], [quien], v, () => { cfg = Object.assign({}, c, { paused: cfg.paused || c.paused }); }); }
  while (!cfg) configura(); if (cfg.paused) { N.ok([IX.unpause(N.admin.publicKey)], [N.admin]); cfg.paused = false; }
  const opK = () => one(15) ? pick([P.op1, P.op2, P.evil]) : P[name[key(cfg.op)]];
  let ids = 0, lids = 0; const usados = [];
  const donde = () => { const L = []; for (const o of orders.values()) { L.push(o.release); if (o.refund) L.push(Math.abs(o.refund)); if (o.refund > 0) L.push(o.release + RULE); } for (const b of bonds.values()) L.push(b.until); return L; };
  function crea(oferta) {
    const libres = [...bonds.values()].filter(x => x.order.equals(ZERO)), guia = !oferta && libres.length && r(5) ? pick(libres) : null, b = P[pick(["b1", "b1", "b2", guia ? "b2" : "s2"])], s = guia ? guia.seller : one(25) ? b.publicKey : pk(pick(["s1", "s1", "s2"])), op = opK(), otra = usados.length && one(3) ? pick(usados) : null, id = otra && otra.b === b ? otra.id : ++ids, K = ordA(b.publicKey, id);
    let price = pick([1n, 3n, 9999n, BigInt(1 + r(3000000)), BigInt(1 + r(2000000000)), BigInt(1 + r(2000000000)), BigInt(1 + r(2000000000))]), end = now + pick([1, 60, D, 5 * D, 5 * D, 30 * D, 400 * D]), exp; if (one(20)) price = pick([0n, 1000000000001n]); if (one(20)) end = pick([now, now - 1, now + 400 * D + 1]);
    if (guia && r(8)) { price = guia.amount + pick([0n, 0n, 1n, -1n, BigInt(r(90000000))]); end = Math.max(now + 1, Math.min(end, guia.until - cfg.delay + pick([0, 0, 0, 1, -5]))); }
    if (oferta) { exp = Math.min(end, now + pick([1, 60, D, D, 7 * D])); if (one(12)) exp = pick([now, end + 1, now + 7 * D + 1]); }
    const bf = fl(price, cfg.bf), src = g(ata(b.publicKey)), ixs = [IX.create(op.publicKey, b.publicKey, id, s, price, end, exp)], sg = [b, op];
    let v = !cfg.paused && price > 0n && price <= 1000000n * U && !s.equals(b.publicKey) && end > now && end <= now + 400 * D && op.publicKey.equals(cfg.op) && !orders.has(key(K)) && usable(b.publicKey) && src.amount >= price + bf; if (oferta) v = v && exp > now && exp <= now + 7 * D && exp <= end;
    const o = { k: K, id, buyer: b.publicKey, seller: s, treas: cfg.treas, rent: op.publicKey, price, bfee: bf, sfee: fl(price, cfg.sf), release: end + cfg.delay, refund: oferta ? -exp : 0 };
    let extra = 0n; if (v && one(2) && oferta) { extra = pick([50000n, 1n, U, U + 1n, 3n * U]); if (src.amount < price + bf + extra) extra = 0n; else ixs.push(spl.createTransferInstruction(ata(b.publicKey), vauA(K), b.publicKey, extra)); }
    let lb = null; if (!oferta && r(2)) { const L = [...bonds.values()].filter(x => x.order.equals(ZERO) && (one(4) || x.seller.equals(s))); if (L.length) lb = guia && r(9) ? guia : pick(L); }
    let min = 0n; if (lb) { const am = g(bvA(lb.k)).amount; min = pick([0n, am, am, am, am, am - 1n, one(2) ? am + 1n : am]); ixs.push(IX.lock(op.publicKey, K, lb.k, lb.rent, min)); v = v && puedeLock(o, lb, min, op.publicKey); }
    paso((oferta ? "offer" : "create") + (lb ? "+lock" : ""), ixs, sg, v, () => { src.amount -= price + bf + extra; orders.set(key(K), o); setT(vauA(K), K, price + bf + extra); rent[name[key(o.rent)]] += R_ORD + R_TOK; if (bonds.has(key(obA(K)))) suma("pedido nuevo sobre colateral pendiente"); if (!usados.some(u => u.b === b && u.id === id)) usados.push({ b, id }); else suma("identificador reutilizado"); if (lb) hazLock(o, lb); });
  }
  const puedeLock = (o, b, min, op) => !cfg.paused && op.equals(cfg.op) && o.rent.equals(op) && o.seller.equals(b.seller) && o.refund === 0 && g(bvA(b.k)).amount >= min && o.price >= b.amount && o.release <= b.until && !g(bvA(b.k)).frozen && !bonds.has(key(obA(o.k)));
  function hazLock(o, b) { const am = g(bvA(b.k)).amount, n = Object.assign({}, b, { k: obA(o.k), order: o.k, rent: o.rent }); cierraBond(b); bonds.set(key(n.k), n); setT(bvA(n.k), n.k, am); rent[name[key(n.rent)]] += R_BOND + R_TOK; }
  function lockSuelto() { const os = [...orders.values()], bs = [...bonds.values()].filter(x => x.order.equals(ZERO)); if (!os.length || !bs.length) return; const o = pick(os), b = pick(bs), op = opK(), min = pick([0n, g(bvA(b.k)).amount]); paso("lock", [IX.lock(op.publicKey, o.k, b.k, b.rent, min)], [op], puedeLock(o, b, min, op.publicKey), () => hazLock(o, b)); }
  function post() { const s = P[pick(["s1", "s1", "s2"])], op = opK(), id = ++lids, src = g(ata(s.publicKey)); let am = 5n * U + BigInt(r(200000000)), bps = 5000, until = now + pick([D, 10 * D, 60 * D, 430 * D]); if (one(3)) am = 5n * U; if (one(12)) am = pick([5n * U - 1n, 0n, 1000000n * U + 1n]); if (one(20)) bps = pick([0, 4999, 5001, 10000]); if (one(15)) until = pick([now, now + 430 * D + 1]);
    const v = !cfg.paused && op.publicKey.equals(cfg.op) && am >= 5n * U && am <= 1000000n * U && bps === 5000 && until > now && until <= now + 430 * D && usable(s.publicKey) && src.amount >= am, K = lisA(s.publicKey, id);
    paso("post", [IX.post(op.publicKey, s.publicKey, id, am, bps, until)], [s, op], v, () => { src.amount -= am; bonds.set(key(K), { k: K, id, seller: s.publicKey, order: ZERO, rent: op.publicKey, amount: am, until, decidido: false }); setT(bvA(K), K, am); rent[name[key(op.publicKey)]] += R_BOND + R_TOK; }); }
  function retira() { const bs = [...bonds.values()].filter(x => x.order.equals(ZERO)); if (!bs.length) return; const b = pick(bs), w = pick([P[name[key(b.seller)]], P[name[key(cfg.op)]], P.evil, P[name[key(cfg.arb)]]]), v = g(bvA(b.k)), d = dest(b.seller, cfg.treas); paso("withdraw", [IX.withdraw(w.publicKey, b.k, b.seller, b.rent, cfg.treas)], [w], (w.publicKey.equals(b.seller) || w.publicKey.equals(cfg.op)) && d && !v.frozen, () => { d.amount += v.amount; cierraBond(b); }); }
  function acepta(o) { const op = opK(), v = g(vauA(o.k)); let x = v.amount - o.price - o.bfee; if (x > U) x = U; if (!open(o.treas)) x = 0n; const vale = !cfg.paused && op.publicKey.equals(cfg.op) && o.rent.equals(op.publicKey) && o.refund < 0 && now < -o.refund && !(v.frozen && x > 0n); paso("accept", [IX.accept(op.publicKey, o.k, o.treas)], [op], vale, () => { v.amount -= x; if (x > 0n) g(o.treas).amount += x; o.refund = 0; }); }
  function queja(o) { const w = one(8) ? pick([P.evil, P[name[key(o.seller)]], P[name[key(cfg.arb)]]]) : P[name[key(o.buyer)]]; paso("dispute", [IX.dispute(w.publicKey, o.k)], [w], w.publicKey.equals(o.buyer) && o.refund === 0 && now < o.release, () => { o.refund = now + cfg.timeout; o.release = now; }); }
  const X = o => ({ buyer: o.buyer, seller: o.seller, treas: o.treas, rent: o.rent });
  function mira(o, L, x, reason, share) { const e = events(x, "Settled")[0]; if (!e || !e.subarray(0, 32).equals(o.k.toBuffer()) || e[32] !== reason || e.readUInt16LE(33) !== share || e.readBigUInt64LE(35) !== L.s || e.readBigUInt64LE(43) !== L.b || e.readBigUInt64LE(51) !== L.t) throw new Error("semilla " + seed + ": evento Settled distinto"); const h = events(x, "HeldByTreasury").map(z => new PK(z.subarray(32, 64)).toBase58() + z.readBigUInt64LE(64)); for (const [w, n] of L.ev.held) if (!h.includes(key(w) + n)) throw new Error("semilla " + seed + ": falta HeldByTreasury"); }
  function cierra(tag, o, w, share, reason, vale, arbitro) { const L = liquida(o, share, arbitro); paso(tag, [IX.settle(tag, w.publicKey, o.k, X(o), tag === "resolve_dispute" ? share : undefined)], [w], vale && L, x => { mira(o, L, x, reason, share); aplica(o, L, share, arbitro); }); }
  function decide(o) { const share = pick([0, 0, 10000, 5000, 1, 9999, r(10001), one(10) ? 10001 : 0]), w = pick([P[name[key(cfg.arb)]], P[name[key(cfg.arb)]], P[name[key(cfg.arb)]], P[name[key(o.buyer)]], P[name[key(o.seller)]], P[name[key(cfg.op)]], P.arb1]), esA = w.publicKey.equals(cfg.arb), esB = w.publicKey.equals(o.buyer);
    let v = o.refund > 0 && now < o.refund && share <= 10000 && (esA || esB && share === 10000); if (v && esA && share < 10000 && bonds.has(key(obA(o.k))) && now < o.release + RULE) v = false; if (share > 10000) { paso("resolve_dispute", [IX.settle("resolve_dispute", w.publicKey, o.k, X(o), share)], [w], false); return; } cierra("resolve_dispute", o, w, share, esA ? 1 : 0, v, esA); }
  const libera = o => cierra("auto_release", o, pick([P.evil, P.s1, P.op1]), 10000, 2, o.refund === 0 && now >= o.release, false);
  const vence = o => cierra("refund_stale_dispute", o, pick([P.evil, P.b1, P.op1]), 0, 5, o.refund > 0 && now >= o.refund, false);
  const anula = o => { const w = pick([P[name[key(o.buyer)]], P[name[key(cfg.op)]], P[name[key(cfg.arb)]], P.evil, P[name[key(o.seller)]]]), cad = o.refund < 0 && now >= -o.refund; cierra("cancel_offer", o, w, 0, cad ? 7 : 6, o.refund < 0 && (cad || [o.buyer, cfg.op, cfg.arb].some(z => z.equals(w.publicKey))), false); };
  function pagaPend(todo) { const L = [...bonds.values()].filter(b => !b.order.equals(ZERO) && (todo || b.decidido || one(3))); if (!L.length) return; const b = pick(L), p = b.decidido ? pagaBond(b, b.toBuyer, cfg.treas) : null, o = orders.get(key(b.order)); paso("pay_bond", [IX.paybond(b.order, { buyer: b.decidido ? b.buyerW : o.buyer, seller: b.seller, rent: b.rent }, cfg.treas)], [], p, () => { for (const [d, n] of p) d.amount += n; cierraBond(b); }); }
  function cambiaT() { const os = [...orders.values()]; if (!os.length) return; const o = os.find(z => !open(z.treas)) || pick(os); paso("replace_treasury", [IX.replace(o.k, o.treas, cfg.treas)], [], !open(o.treas) && open(cfg.treas), () => { o.treas = cfg.treas; }); }
  function rompe() { const w = pick(["b1", "b2", "s1", "s2", "s1", "b1", name[key((g(cfg.treas) || { owner: pk("t1") }).owner)] || "t1", "t1", "t2"]), a = ata(pk(w)), t = g(a), m = r(5); if (!t) return;
    if (m === 0 && !t.frozen) { N.freeze(a); t.frozen = true; suma("congela"); } else if (m === 1 && t.frozen) { N.thaw(a); t.frozen = false; suma("descongela"); }
    else if (m === 2 && !t.frozen && t.owner.equals(pk(w))) { N.ok([spl.createSetAuthorityInstruction(a, pk(w), spl.AuthorityType.AccountOwner, pk("evil"))], [P[w]]); t.owner = pk("evil"); suma("regala"); }
    else if (m === 3 && !t.frozen) { const e = g(ata(pk("evil"))); if (e.frozen || t === e) return; const du = P[name[key(t.owner)]]; const ii = []; if (t.amount > 0n) ii.push(spl.createTransferInstruction(a, ata(pk("evil")), du.publicKey, t.amount)); ii.push(spl.createCloseAccountInstruction(a, N.payer.publicKey, du.publicKey)); N.ok(ii, [du]); e.amount += t.amount; T.delete(key(a)); suma("cierra cuenta"); } }
  function arregla() { for (const w of ["b1", "b2", "s1", "s2", "t1", "t2", "t3"]) if (!g(ata(pk(w)))) { N.mint(pk(w), 1000n * U); setT(ata(pk(w)), pk(w), 1000n * U); suma("recrea cuenta"); if (one(2)) return; } }
  function congelaBoveda() { const L = [...orders.values()].map(o => vauA(o.k)).concat([...bonds.values()].map(b => bvA(b.k))); if (!L.length) return; const a = pick(L), t = g(a); if (t.frozen) { N.thaw(a); t.frozen = false; } else { N.freeze(a); t.frozen = true; } suma("boveda congelada/descongelada"); }
  function propina() { const L = [...orders.values()].map(o => vauA(o.k)).concat([...bonds.values()].map(b => bvA(b.k))), e = g(ata(pk("evil"))); if (!L.length) return; const t = g(pick(L)), n = pick([1n, 9n, 50000n, 300n * U]); if (t.frozen || e.amount < n) return; N.ok([spl.createTransferInstruction(ata(pk("evil")), t.a, pk("evil"), n)], [P.evil]); e.amount -= n; t.amount += n; suma("propina"); }
  function tiempo() { const L = donde().map(t => t + pick([-1, 0, 0, 1])).filter(t => t > now); now = L.length && r(4) ? (one(2) ? Math.min(...L) : pick(L)) : now + pick([1, 3600, D, 3 * D]); N.time(now); }
  for (let i = 0; i < pasos; i++) {
    const O = [...orders.values()], o = O.length ? pick(O) : null, z = r(100);
    if (z < 12) crea(false); else if (z < 21) crea(true); else if (z < 28) post(); else if (z < 31) retira(); else if (z < 33) lockSuelto(); else if (z < 45) tiempo(); else if (z < 52) rompe(); else if (z < 55) arregla(); else if (z < 57) congelaBoveda(); else if (z < 60) propina(); else if (z < 63) configura();
    else if (z < 65) { const w = pick([P[name[key(cfg.op)]], P[name[key(cfg.arb)]], P.evil, P.b1]); if (one(3)) paso("pause", [IX.pause(w.publicKey)], [w], w.publicKey.equals(cfg.op) || w.publicKey.equals(cfg.arb), () => { cfg.paused = true; }); }
    else if (z < 67 || cfg.paused && one(3)) { const w = pick([N.admin, N.admin, P[name[key(cfg.op)]], P.evil]); paso("unpause", [IX.unpause(w.publicKey)], [w], w === N.admin, () => { cfg.paused = false; }); }
    else if (z < 71) pagaPend(); else if (z < 74) cambiaT(); else if (o) { if (one(6)) pick([acepta, queja, decide, libera, vence, anula])(o); else if (o.refund < 0) pick([acepta, acepta, anula])(o); else if (o.refund === 0) (now >= o.release ? pick([libera, libera, queja]) : pick([queja, queja, libera]))(o); else (now >= o.refund ? pick([vence, vence, decide]) : pick([decide, decide, decide, vence]))(o); }
  }
  // ---- final: nada queda atrapado. Se descongelan bovedas (lo unico que depende de Circle), se recrean cuentas y se pone tesoreria sana.
  for (const L of [[...orders.values()].map(o => vauA(o.k)), [...bonds.values()].map(b => bvA(b.k))]) for (const a of L) if (g(a).frozen) { N.thaw(a); g(a).frozen = false; }
  arregla(); arregla(); arregla(); arregla(); arregla(); arregla(); arregla(); for (const w of ["b1", "b2", "s1", "s2", "t1", "t2", "t3"]) if (!g(ata(pk(w)))) { N.mint(pk(w), 0n); setT(ata(pk(w)), pk(w), 0n); }
  if (!open(cfg.treas) || !g(cfg.treas).owner) { const nt = Keypair.generate(); P.fin = nt; name[key(nt.publicKey)] = "fin"; N.mint(nt.publicKey, 0n); setT(ata(nt.publicKey), nt.publicKey, 0n); const c = Object.assign({}, cfg, { treas: ata(nt.publicKey) }); paso("configure", [IX.configure(c, N.admin.publicKey)], [N.admin], true, () => { cfg = c; }); }
  for (const o of [...orders.values()]) if (!open(o.treas)) paso("replace_treasury", [IX.replace(o.k, o.treas, cfg.treas)], [], true, () => { o.treas = cfg.treas; });
  now += 600 * D; N.time(now);
  for (const o of [...orders.values()]) (o.refund < 0 ? x => cierra("cancel_offer", x, P.evil, 0, 7, true, false) : o.refund === 0 ? libera : vence)(o);
  for (const b of [...bonds.values()]) if (b.order.equals(ZERO)) { const d = dest(b.seller, cfg.treas), v = g(bvA(b.k)), op = P[name[key(cfg.op)]]; paso("withdraw", [IX.withdraw(op.publicKey, b.k, b.seller, b.rent, cfg.treas)], [op], true, () => { d.amount += v.amount; cierraBond(b); }); } else { const p = pagaBond(b, b.toBuyer, cfg.treas); paso("pay_bond", [IX.paybond(b.order, { buyer: b.buyerW, seller: b.seller, rent: b.rent }, cfg.treas)], [], true, () => { for (const [d, n] of p) d.amount += n; cierraBond(b); }); }
  if (orders.size || bonds.size || rent.op1 || rent.op2) throw new Error("semilla " + seed + ": queda algo abierto"); suma("partidas cerradas a cero");
  for (const n in N.maxCU) cu[n] = Math.max(cu[n] || 0, N.maxCU[n]);
}
const cu = {}, n = +arg("--n", 100), d0 = +arg("--desde", 1), pasos = +arg("--pasos", 60), tope = +arg("--segundos", 1e9), t0 = Date.now(); let mal = 0, hechas = 0;
for (let i = 0; i < n && (Date.now() - t0) / 1000 < tope; i++) { hechas++; try { partida(d0 + i, pasos); } catch (e) { mal++; if (mal <= 6) console.log("FALLO " + e.message.slice(0, 900)); if (arg("--parar")) break; } }
console.log("modelo propio: " + (hechas - mal) + "/" + hechas + " partidas iguales · " + Math.round((Date.now() - t0) / 1000) + " s"); console.log(JSON.stringify(Object.fromEntries(Object.entries(cuenta).sort()))); console.log("CU " + JSON.stringify(cu)); process.exit(mal ? 1 : 0);
