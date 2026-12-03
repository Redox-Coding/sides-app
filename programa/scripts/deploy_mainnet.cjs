#!/usr/bin/env node
// Sides escrow · despliegue en MAINNET (o ensayo en devnet) sin solana CLI ni anchor (Chain Detective, 2026-12-03).
//
// Qué hace, en orden (cada paso se salta si ya está hecho, así que se puede relanzar tras un corte):
//   1. Binario: baja el .so desplegado en devnet (ProgramData 8TqvXM…) o usa --so, lo recorta por la cabecera ELF
//      (e_shoff + e_shnum*e_shentsize) y comprueba su sha256 (= artefacto CI run 44923469096) y que contiene el program id.
//   2. Claves: crea (si faltan, 600, nunca se sobrescriben) operator y arbiter nuevas; imprime solo direcciones públicas.
//   3. BPF Upgradeable Loader a mano: buffer (createAccount 37+len + InitializeBuffer), Write en trozos en paralelo
//      moderado con reintentos, verificación byte a byte del buffer, cuenta del programa (36 B) + DeployWithMaxDataLen.
//      El loader vacía el buffer al desplegar: su renta vuelve al pagador.
//   4. Tesorería: ATA de USDC de ADMIN_WALLET (o --treasury-owner), creada idempotente (vale para un vault de Squads).
//   5. initialize_config (admin temporal = pagador = upgrade authority): comisiones 250/250, liberación 86400 s,
//      SLA 259200 s, red de seguridad 2592000 s.
//   6. Fondea al operator hasta --sol-operador (0,1 SOL).
//   7. update_config(new_admin = ADMIN_WALLET) y SetAuthority (ix 4) de la upgrade authority → ADMIN_WALLET. IRREVERSIBLE.
//   8. Comprobaciones finales (ProgramData: autoridad y bytes; config: admin/operator/arbiter/mint/treasury/fees/plazos)
//      e imprime las variables de entorno para Vercel (rutas de las claves, nunca su contenido).
//
// Uso (NODE_PATH = node_modules con @solana/web3.js 1.98 y @solana/spl-token):
//   node deploy_mainnet.cjs --red mainnet --admin <ADMIN_WALLET> --confirmar-admin <ADMIN_WALLET> --rpc <url> [--dry-run | --si-mainnet]
//   Sin --confirmar-admin pide teclear la dirección otra vez (solo en terminal interactiva).
//   --dry-run: no envía nada (sí crea las claves locales que falten): costes de renta, saldo y simulación.
//   Mainnet real exige --si-mainnet.
// Ensayo devnet (program id nuevo; el declare_id se parchea SOLO en una copia en memoria del binario):
//   node deploy_mainnet.cjs --red devnet --prefijo ensayo-devnet- --program-keypair <ruta> --crear-program-keypair \
//     --parchear-declare-id --admin <A> --confirmar-admin <A>
// Otras opciones: --payer <ruta> --keydir <dir> --so <ruta> --sha256 <hex> --mint <addr> --treasury-owner <addr>
//   --margen-max-len <pct> --sol-operador <SOL> --prioridad <microlamports/CU> --concurrencia <n> --trozo <bytes>
//   --log <ruta.json> --comisiones 250/250 --liberacion 86400 --sla 259200 --timeout 2592000 --ayuda
// Nunca imprime claves privadas.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto"), readline = require("readline");
const spl = require("@solana/spl-token");
const { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, ComputeBudgetProgram, LAMPORTS_PER_SOL,
  SYSVAR_RENT_PUBKEY, SYSVAR_CLOCK_PUBKEY } = require("@solana/web3.js");

// ------------------------------------------------------------------------------------------------------------ argumentos
const argv = process.argv.slice(2);
const A = {};
const FLAGS = ["dry-run", "si-mainnet", "parchear-declare-id", "crear-program-keypair", "ayuda"];
const OPTS = ["red", "admin", "confirmar-admin", "treasury-owner", "rpc", "rpc-binario", "payer", "program-keypair", "keydir", "prefijo", "so", "sha256",
  "mint", "margen-max-len", "sol-operador", "prioridad", "concurrencia", "trozo", "log", "comisiones", "liberacion", "sla", "timeout"];
function die(m) { console.error("ERROR: " + m); process.exit(1); }
for (let i = 0; i < argv.length; i++) {
  const k = argv[i].replace(/^--/, "");
  if (!argv[i].startsWith("--")) die("argumento no reconocido: " + argv[i]);
  if (FLAGS.includes(k)) A[k] = true;
  else if (OPTS.includes(k)) { if (i + 1 >= argv.length) die("falta valor para --" + k); A[k] = argv[++i]; }
  else die("opción desconocida: --" + k);
}
if (A.ayuda) { console.log(fs.readFileSync(__filename, "utf8").split("\n").filter(l => l.startsWith("//")).join("\n")); process.exit(0); }

const RED = A.red;
if (!["devnet", "mainnet"].includes(RED)) die("--red devnet|mainnet es obligatorio");
const MAIN = RED === "mainnet";
const DRY = !!A["dry-run"];
if (MAIN && !DRY && !A["si-mainnet"]) die("mainnet real exige --si-mainnet (o usa --dry-run)");
if (MAIN && A["parchear-declare-id"]) die("--parchear-declare-id solo existe para el ensayo en devnet");
if (MAIN && A["crear-program-keypair"]) die("en mainnet el program keypair debe existir ya (no se crea)");

const HOME = os.homedir();
const exp = p => p && p.startsWith("~") ? path.join(HOME, p.slice(1)) : p;
const KEYDIR = exp(A.keydir || "~/.config/chain-detective/sides");
const PREFIJO = A.prefijo || (MAIN ? "mainnet-" : "ensayo-devnet-");
const RPC = A.rpc || process.env.SIDES_RPC || (MAIN ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com");
const RPC_BINARIO = A["rpc-binario"] || "https://api.devnet.solana.com";
const PAYER_PATH = exp(A.payer || (MAIN ? "~/.config/chain-detective/sides/mainnet-pruebas.json" : "~/.config/chain-detective/sides/devnet-deployer.json"));
const PROGRAM_KP_PATH = exp(A["program-keypair"] || "~/.config/chain-detective/sides/program-keypair.json");
const USDC = MAIN ? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" : "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const MINT = new PublicKey(A.mint || USDC);
if (MAIN && MINT.toBase58() !== USDC) die("en mainnet el mint debe ser USDC " + USDC);
const DECLARED_ID = "5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2"; // declare_id! del lib.rs compilado
const DEVNET_PROGRAMDATA = "8TqvXM766vGgjH1W3SrNVrB2k1Q8m83PuX1eyTrHZQxb";
// sha256 del .so del artefacto CI run 44923469096 (sides-escrow-build/deploy/sides_escrow.so) = el desplegado en devnet
const SHA_ESPERADO = (A.sha256 || "35ffcf5dabf9ff9491c47e90b45ee4e5a313fcc47591358015cef35efc9b7888").toLowerCase();
const [FEE_B, FEE_S] = (A.comisiones || "250/250").split("/").map(Number);
const RELEASE = Number(A.liberacion || 86400), SLA = Number(A.sla || 259200), TIMEOUT = Number(A.timeout || 2592000);
const SOL_OPERADOR = Number(A["sol-operador"] ?? 0.1);
const MARGEN_MAXLEN = Number(A["margen-max-len"] || 0);
const PRIO = Number(A.prioridad ?? (MAIN ? 20000 : 0)); // microlamports por CU
const CONC = Number(A.concurrencia || 6);
const TROZO = Number(A.trozo || 900);
const LOG = exp(A.log || path.join(process.cwd(), "sides-deploy-" + RED + "-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json"));
if (![FEE_B, FEE_S].every(x => Number.isInteger(x) && x >= 0 && x <= 1000)) die("comisiones fuera de rango (0–1000 bps)");
if (!(RELEASE >= 0 && RELEASE <= 30 * 86400 && TIMEOUT >= 1 && TIMEOUT <= 90 * 86400 && SLA >= 1 && SLA <= TIMEOUT)) die("plazos fuera de rango");
if (!(SOL_OPERADOR >= 0 && SOL_OPERADOR <= 1)) die("--sol-operador entre 0 y 1 SOL");
if (!(MARGEN_MAXLEN >= 0 && MARGEN_MAXLEN <= 100)) die("--margen-max-len entre 0 y 100 %");

const BPF = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const CLUSTER_Q = MAIN ? "" : "?cluster=devnet";
const txUrl = s => "https://explorer.solana.com/tx/" + s + CLUSTER_Q;
const addrUrl = a => "https://explorer.solana.com/address/" + a + CLUSTER_Q;
const sol = l => (Number(l) / LAMPORTS_PER_SOL).toFixed(6);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const out = { red: RED, dryRun: DRY, rpc: RPC.replace(/api-key=[^&]+/i, "api-key=***"), inicio: new Date().toISOString(), pasos: [] };
function save() { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.writeFileSync(LOG, JSON.stringify(out, null, 1)); }
function paso(nombre, sig, extra = {}) {
  out.pasos.push(Object.assign({ paso: nombre, sig: sig || undefined, url: sig ? txUrl(sig) : undefined, at: new Date().toISOString() }, extra));
  console.log("✔ " + nombre + (sig ? "  " + txUrl(sig) : "") + (Object.keys(extra).length ? "  " + JSON.stringify(extra) : ""));
  save();
}

// ------------------------------------------------------------------------------------------------------------ claves
function loadKp(p) { return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8")))); }
function loadOrCreate(p) {
  if (!fs.existsSync(p)) {
    const k = Keypair.generate();
    fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 });
    fs.writeFileSync(p, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600, flag: "wx" }); // wx: nunca sobrescribe
    console.log("  clave nueva creada: " + p + " → " + k.publicKey.toBase58());
  }
  if ((fs.statSync(p).mode & 0o077) !== 0) die("permisos demasiado abiertos en " + p + " (deben ser 600)");
  return loadKp(p);
}
function parseAddr(s, nombre) {
  if (typeof s !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) die(nombre + " no es una dirección base58 válida");
  let p; try { p = new PublicKey(s); } catch (_) { die(nombre + " no es una dirección válida"); }
  if (p.toBase58() !== s) die(nombre + " no está en forma canónica");
  if (p.equals(PublicKey.default)) die(nombre + " es la dirección por defecto (111…1)");
  return p;
}
function preguntar(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(r => rl.question(q, a => { rl.close(); r(a.trim()); }));
}

// ------------------------------------------------------------------------------------------------------------ binario
function trimElf(buf) {
  if (buf.readUInt32BE(0) !== 0x7f454c46) die("el binario no empieza por cabecera ELF");
  const shoff = Number(buf.readBigUInt64LE(0x28)), shentsize = buf.readUInt16LE(0x3a), shnum = buf.readUInt16LE(0x3c);
  const n = shoff + shnum * shentsize;
  if (n > buf.length) die("ELF truncado: e_shoff+e_shnum*e_shentsize = " + n + " > " + buf.length);
  if (buf.subarray(n).some(b => b !== 0)) die("hay bytes no nulos tras el final del ELF: no es seguro recortar");
  return Buffer.from(buf.subarray(0, n));
}
const sha = b => crypto.createHash("sha256").update(b).digest("hex");
function occurrences(buf, needle) { const r = []; let i = -1; while ((i = buf.indexOf(needle, i + 1)) >= 0) r.push(i); return r; }
// El compilador SBF mete el program id también como inmediatos de 64 bits: cada palabra de 8 bytes de la clave va en un
// lddw (opcode 0x18: imm bajo en +4, imm alto en +12 de la instrucción siguiente). Devuelve [offset, palabra] de cada uno.
function lddwHits(buf, key) {
  const words = [0, 1, 2, 3].map(i => key.readBigUInt64LE(i * 8)), r = [];
  for (let o = 0; o + 16 <= buf.length; o += 8) {
    if (buf[o] !== 0x18) continue;
    const w = words.indexOf(BigInt(buf.readUInt32LE(o + 4)) | (BigInt(buf.readUInt32LE(o + 12)) << 32n));
    if (w >= 0) r.push([o, w]);
  }
  return r;
}

// ------------------------------------------------------------------------------------------------------------ loader v3
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const i64 = n => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const acc = (pubkey, isSigner, isWritable) => ({ pubkey, isSigner, isWritable });
const ixInitBuffer = (buffer, authority) => new TransactionInstruction({ programId: BPF, data: u32(0), keys: [acc(buffer, false, true), acc(authority, false, false)] });
const ixWrite = (buffer, authority, offset, bytes) => new TransactionInstruction({ programId: BPF,
  data: Buffer.concat([u32(1), u32(offset), u64(bytes.length), bytes]), keys: [acc(buffer, false, true), acc(authority, true, false)] });
const ixDeploy = (payer, programData, program, buffer, authority, maxLen) => new TransactionInstruction({ programId: BPF,
  data: Buffer.concat([u32(2), u64(maxLen)]),
  keys: [acc(payer, true, true), acc(programData, false, true), acc(program, false, true), acc(buffer, false, true), acc(SYSVAR_RENT_PUBKEY, false, false),
    acc(SYSVAR_CLOCK_PUBKEY, false, false), acc(SystemProgram.programId, false, false), acc(authority, true, false)] });
// SetAuthority (4) y no SetAuthorityChecked: la nueva autoridad puede ser un PDA (vault de Squads) que no firma.
const ixSetAuthority = (programData, current, next) => new TransactionInstruction({ programId: BPF, data: u32(4),
  keys: [acc(programData, false, true), acc(current, true, false), acc(next, false, false)] });

// ------------------------------------------------------------------------------------------------------------ anchor
const disc = n => crypto.createHash("sha256").update("global:" + n).digest().subarray(0, 8);
const encArgs = a => Buffer.concat([a.operator.toBuffer(), a.arbiter.toBuffer(), u16(a.buyerFeeBps), u16(a.sellerFeeBps),
  i64(a.releaseDelaySecs), i64(a.disputeSlaSecs), i64(a.disputeTimeoutSecs)]);
function decodeConfig(d) {
  if (!d.subarray(0, 8).equals(crypto.createHash("sha256").update("account:Config").digest().subarray(0, 8))) throw new Error("la cuenta config no tiene el discriminador de Config");
  const c = d.subarray(8), P = o => new PublicKey(c.subarray(o, o + 32)).toBase58();
  return { admin: P(0), operator: P(32), arbiter: P(64), mint: P(96), treasury: P(128), buyerFeeBps: c.readUInt16LE(160), sellerFeeBps: c.readUInt16LE(162),
    releaseDelaySecs: Number(c.readBigInt64LE(164)), paused: c[172] === 1, bump: c[173], disputeSlaSecs: Number(c.readBigInt64LE(174)), disputeTimeoutSecs: Number(c.readBigInt64LE(182)) };
}
function decodeProgramData(d) {
  if (d.readUInt32LE(0) !== 3) throw new Error("no es una cuenta ProgramData");
  return { slot: Number(d.readBigUInt64LE(4)), authority: d[12] === 1 ? new PublicKey(d.subarray(13, 45)).toBase58() : null, bytes: d.subarray(45) };
}

// ------------------------------------------------------------------------------------------------------------ main
(async () => {
  const conn = new Connection(RPC, "confirmed");
  console.log("== Sides escrow · " + RED.toUpperCase() + (DRY ? " · DRY-RUN (no se envía nada)" : "") + " · log: " + LOG);

  // --- claves
  if (!fs.existsSync(PAYER_PATH)) die("no existe el pagador " + PAYER_PATH);
  const payer = loadKp(PAYER_PATH);
  if (A["crear-program-keypair"] && !fs.existsSync(PROGRAM_KP_PATH)) loadOrCreate(PROGRAM_KP_PATH);
  if (!fs.existsSync(PROGRAM_KP_PATH)) die("no existe el program keypair " + PROGRAM_KP_PATH);
  const programKp = loadKp(PROGRAM_KP_PATH);
  const operator = loadOrCreate(path.join(KEYDIR, PREFIJO + "operator.json"));
  const arbiter = loadOrCreate(path.join(KEYDIR, PREFIJO + "arbiter.json"));
  const PID = programKp.publicKey;
  const [programData] = PublicKey.findProgramAddressSync([PID.toBuffer()], BPF);
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], PID);

  // --- ADMIN_WALLET (irreversible: se pide dos veces)
  const adminStr = A.admin || process.env.ADMIN_WALLET;
  if (!adminStr) die("falta --admin <ADMIN_WALLET>");
  const ADMIN = parseAddr(adminStr, "ADMIN_WALLET");
  let confirm = A["confirmar-admin"];
  if (!confirm) {
    if (!process.stdin.isTTY) die("ADMIN_WALLET es irreversible: pásala dos veces (--confirmar-admin <misma dirección>) o lanza en terminal interactiva");
    confirm = await preguntar("Vuelve a escribir ADMIN_WALLET: ");
  }
  if (confirm !== ADMIN.toBase58()) die("--confirmar-admin no coincide con --admin");
  for (const [n, k] of [["el pagador", payer.publicKey], ["el operator", operator.publicKey], ["el arbiter", arbiter.publicKey], ["el program id", PID], ["la config", config], ["el mint", MINT]])
    if (ADMIN.equals(k)) die("ADMIN_WALLET no puede ser " + n);
  if (operator.publicKey.equals(arbiter.publicKey) || operator.publicKey.equals(payer.publicKey) || arbiter.publicKey.equals(payer.publicKey)) die("operator, arbiter y pagador deben ser claves distintas");
  const TREASURY_OWNER = A["treasury-owner"] ? parseAddr(A["treasury-owner"], "TREASURY_OWNER") : ADMIN;
  const treasury = spl.getAssociatedTokenAddressSync(MINT, TREASURY_OWNER, true);
  const adminOffCurve = !PublicKey.isOnCurve(ADMIN.toBytes());
  out.roles = { programId: PID.toBase58(), programData: programData.toBase58(), config: config.toBase58(), payer: payer.publicKey.toBase58(),
    adminWallet: ADMIN.toBase58(), adminEsPDA: adminOffCurve, operator: operator.publicKey.toBase58(), arbiter: arbiter.publicKey.toBase58(),
    mint: MINT.toBase58(), treasuryOwner: TREASURY_OWNER.toBase58(), treasury: treasury.toBase58() };
  console.log("ADMIN_WALLET (compruébalo por bloques): " + ADMIN.toBase58().match(/.{1,4}/g).join(" ") + (adminOffCurve ? "   [fuera de curva: PDA, p. ej. vault de Squads — correcto si es un multisig]" : ""));
  console.log(JSON.stringify(out.roles, null, 1));
  save();

  // --- binario
  let so;
  if (A.so) { so = trimElf(fs.readFileSync(exp(A.so))); out.binario = { origen: A.so }; }
  else {
    const a = await new Connection(RPC_BINARIO, "confirmed").getAccountInfo(new PublicKey(DEVNET_PROGRAMDATA));
    if (!a || !a.owner.equals(BPF)) die("no pude leer el ProgramData de devnet " + DEVNET_PROGRAMDATA);
    so = trimElf(Buffer.from(a.data.subarray(45)));
    out.binario = { origen: "devnet ProgramData " + DEVNET_PROGRAMDATA, tamanoCuenta: a.data.length };
  }
  const hash = sha(so);
  Object.assign(out.binario, { bytes: so.length, sha256: hash, sha256Esperado: SHA_ESPERADO });
  if (hash !== SHA_ESPERADO) die("sha256 del binario " + hash + " ≠ esperado " + SHA_ESPERADO);
  console.log("binario: " + so.length + " B · sha256 " + hash + " (= artefacto CI)");
  const occ = occurrences(so, new PublicKey(DECLARED_ID).toBuffer());
  if (A["parchear-declare-id"]) {
    if (PID.toBase58() === DECLARED_ID) die("--parchear-declare-id no tiene sentido con el program id original");
    if (occ.length !== 1) die("esperaba 1 aparición del declare_id en el binario y hay " + occ.length);
    const oldKey = new PublicKey(DECLARED_ID).toBuffer(), newKey = PID.toBuffer();
    const hits = lddwHits(so, oldKey);
    // Cada palabra de 8 bytes de la clave debe aparecer al menos una vez (el compilador reutiliza registros, así que no
    // salen en múltiplos de 4: en el binario actual hay 60). Una palabra aleatoria de 64 bits no aparece por casualidad.
    // La prueba de verdad es que initialize_config funcione con el id nuevo (DeclaredProgramIdMismatch si falta algo).
    if (!hits.length || [0, 1, 2, 3].some(w => !hits.some(h => h[1] === w))) die("inmediatos lddw del declare_id inesperados: " + hits.length);
    newKey.copy(so, occ[0]);
    for (const [o, w] of hits) { so.writeUInt32LE(newKey.readUInt32LE(w * 8), o + 4); so.writeUInt32LE(newKey.readUInt32LE(w * 8 + 4), o + 12); }
    if (occurrences(so, oldKey).length || lddwHits(so, oldKey).length) die("quedan restos del declare_id tras el parche");
    out.binario.parcheado = { offsetBytes: occ[0], lddw: hits.length, de: DECLARED_ID, a: PID.toBase58(), sha256: sha(so), nota: "SOLO ensayo devnet: copia en memoria con el declare_id sustituido (32 bytes + inmediatos lddw)" };
    console.log("ENSAYO: declare_id parcheado (offset " + occ[0] + " + " + hits.length + " inmediatos lddw) → " + PID.toBase58() + " (sha256 " + sha(so) + ")");
  } else if (occurrences(so, PID.toBuffer()).length < 1 || lddwHits(so, PID.toBuffer()).length < 4) die("el binario no contiene el program id " + PID.toBase58() + " (declare_id " + DECLARED_ID + "): usa su keypair o recompila");
  const maxLen = Math.ceil(so.length * (1 + MARGEN_MAXLEN / 100));
  save();

  // --- mint y estado actual
  const mintAcc = await conn.getAccountInfo(MINT);
  if (!mintAcc || !mintAcc.owner.equals(spl.TOKEN_PROGRAM_ID)) die("el mint no existe en " + RED + " o no es del Token Program clásico");
  if ((await spl.getMint(conn, MINT)).decimals !== 6) die("el mint no tiene 6 decimales");
  const [progAcc, pdAcc, cfgAcc, treAcc, opBal, payerBal] = await Promise.all([conn.getAccountInfo(PID), conn.getAccountInfo(programData),
    conn.getAccountInfo(config), conn.getAccountInfo(treasury), conn.getBalance(operator.publicKey), conn.getBalance(payer.publicKey)]);
  let estado = "nuevo";
  if (progAcc) {
    if (!progAcc.owner.equals(BPF) || !progAcc.executable) die("la dirección del programa ya existe y no es un programa upgradeable");
    if (!pdAcc) die("el programa existe pero no su ProgramData");
    const pd = decodeProgramData(pdAcc.data);
    if (!pd.bytes.subarray(0, so.length).equals(so)) die("el programa ya existe con OTRO binario: este script no hace upgrades");
    estado = "desplegado (autoridad " + pd.authority + ")";
    if (pd.authority !== payer.publicKey.toBase58() && pd.authority !== ADMIN.toBase58()) die("la upgrade authority actual es " + pd.authority + ": ni el pagador ni ADMIN_WALLET");
  }
  out.estadoInicial = { programa: estado, config: cfgAcc ? decodeConfig(cfgAcc.data) : null, tesoreriaExiste: !!treAcc, saldoPagador: sol(payerBal), saldoOperator: sol(opBal) };
  console.log("estado inicial: " + JSON.stringify(out.estadoInicial));

  // --- costes
  const bufSize = 37 + so.length, pdSize = 45 + maxLen;
  const [rBuf, rPd, rProg, rCfg, rAta] = await Promise.all([bufSize, pdSize, 36, 198, 165].map(s => conn.getMinimumBalanceForRentExemption(s)));
  const nWrites = Math.ceil(so.length / TROZO);
  const feeWrite = 5000 + Math.ceil(PRIO * 20000 / 1e6);
  const feeOther = 2 * 5000 + Math.ceil(PRIO * 400000 / 1e6);
  const bufPath = path.join(KEYDIR, PREFIJO + "buffer-" + PID.toBase58().slice(0, 8) + ".json");
  const bufYaPagado = !progAcc && fs.existsSync(bufPath) && !!(await conn.getAccountInfo(loadKp(bufPath).publicKey)); // relanzamiento: su renta ya salió
  const c = {};
  if (!progAcc) { c.bufferTemporal = bufYaPagado ? 0 : rBuf; c.programData = rPd; c.cuentaPrograma = rProg; c.feesEscritura = Math.ceil(nWrites * feeWrite * 1.3); c.feesDeploy = 2 * feeOther; }
  if (!cfgAcc) c.config = rCfg;
  if (!treAcc) c.ataTesoreria = rAta;
  const opTarget = Math.round(SOL_OPERADOR * LAMPORTS_PER_SOL);
  c.fondeoOperator = Math.max(0, opTarget - opBal);
  c.feesConfigYAutoridad = 5 * feeOther;
  const pico = Object.values(c).reduce((s, x) => s + x, 0);
  const finalCost = pico - (c.bufferTemporal || 0);
  out.costes = { lamports: c, picoSOL: sol(pico), costeFinalSOL: sol(finalCost), bufferVuelveSOL: sol(c.bufferTemporal || 0), saldoPagadorSOL: sol(payerBal),
    faltaSOL: sol(Math.max(0, pico - payerBal)), maxLen, escrituras: nWrites, trozo: TROZO, prioridadMicroLamports: PRIO };
  console.log("\nCOSTES (renta medida en " + RED + " con getMinimumBalanceForRentExemption):");
  for (const [k, v] of Object.entries(c)) console.log("  " + k.padEnd(22) + " " + sol(v) + " SOL");
  console.log("  " + "PICO necesario".padEnd(22) + " " + sol(pico) + " SOL  (el buffer, " + sol(c.bufferTemporal || 0) + ", vuelve al desplegar → coste final ≈ " + sol(finalCost) + " SOL)");
  console.log("  " + "saldo pagador".padEnd(22) + " " + sol(payerBal) + " SOL  " + payer.publicKey.toBase58());
  if (pico > payerBal) console.log("  FALTA " + sol(pico - payerBal) + " SOL en el pagador");
  save();

  // --- transacciones
  const prioIx = cu => PRIO > 0 ? [ComputeBudgetProgram.setComputeUnitLimit({ units: cu }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIO })] : [];
  async function build(ixs, signers, cu, bh) {
    const tx = new Transaction();
    tx.add(...prioIx(cu || 400000), ...ixs);
    tx.feePayer = payer.publicKey;
    bh = bh || await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = bh.blockhash; tx.lastValidBlockHeight = bh.lastValidBlockHeight;
    tx.sign(payer, ...signers.filter(s => !s.publicKey.equals(payer.publicKey)));
    return tx;
  }
  async function waitSigs(sigs, lastValid) {
    const res = {};
    for (;;) {
      const left = sigs.filter(s => !(s in res));
      for (let i = 0; i < left.length; i += 200) {
        const st = await conn.getSignatureStatuses(left.slice(i, i + 200));
        st.value.forEach((v, j) => { if (v && (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized")) res[left[i + j]] = v.err ? "error:" + JSON.stringify(v.err) : "ok"; });
      }
      if (sigs.every(s => s in res)) return res;
      if ((await conn.getBlockHeight("confirmed")) > lastValid) { sigs.forEach(s => { if (!(s in res)) res[s] = "caducada"; }); return res; }
      await sleep(1500);
    }
  }
  async function sendOne(nombre, ixs, signers, cu) {
    for (let intento = 1; intento <= 4; intento++) {
      const tx = await build(ixs, signers, cu);
      const sim = await conn.simulateTransaction(tx);
      if (sim.value.err) throw new Error(nombre + ": la simulación falla: " + JSON.stringify(sim.value.err) + "\n" + (sim.value.logs || []).slice(-12).join("\n"));
      const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
      const r = (await waitSigs([sig], tx.lastValidBlockHeight))[sig];
      if (r === "ok") { paso(nombre, sig); return sig; }
      if (r !== "caducada") throw new Error(nombre + " falló: " + r + " " + txUrl(sig));
      console.log("  " + nombre + ": caducó, reintento " + (intento + 1));
    }
    throw new Error(nombre + ": no se confirmó tras 4 intentos");
  }

  function imprimirVercel() {
    const v = { SIDES_PROGRAM_ID: PID.toBase58(), SIDES_USDC_MINT: MINT.toBase58(), SIDES_TREASURY: treasury.toBase58(),
      SIDES_OPERATOR_KEY: "<contenido del fichero " + path.join(KEYDIR, PREFIJO + "operator.json") + "> (dirección " + operator.publicKey.toBase58() + ")",
      SIDES_ARBITER_KEY: "<contenido del fichero " + path.join(KEYDIR, PREFIJO + "arbiter.json") + "> (dirección " + arbiter.publicKey.toBase58() + ")" };
    out.vercel = v; save();
    console.log("\nVARIABLES PARA VERCEL (" + RED + "):");
    for (const [k, x] of Object.entries(v)) console.log("  " + k + "=" + x);
    console.log("  Para subir una clave sin mostrarla: vercel env add SIDES_OPERATOR_KEY production < " + path.join(KEYDIR, PREFIJO + "operator.json"));
    console.log("\nExplorer: programa " + addrUrl(PID.toBase58()) + " · config " + addrUrl(config.toBase58()));
  }

  // --- dry-run: simular lo simulable y salir
  if (DRY) {
    const sims = [];
    const trySim = async (n, ixs, signers, cu) => {
      try {
        const tx = await build(ixs, signers, cu);
        const r = await conn.simulateTransaction(tx);
        sims.push({ tx: n, bytes: tx.serialize().length, ok: !r.value.err, err: r.value.err || undefined, logs: r.value.err ? (r.value.logs || []).slice(-3) : undefined });
      } catch (e) { sims.push({ tx: n, ok: false, err: String(e.message || e).slice(0, 200) }); }
    };
    if (!progAcc) {
      const fakeBuf = Keypair.generate();
      await trySim("crear buffer + InitializeBuffer", [SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: fakeBuf.publicKey, lamports: rBuf, space: bufSize, programId: BPF }),
        ixInitBuffer(fakeBuf.publicKey, payer.publicKey)], [fakeBuf], 50000);
      const wtx = await build([ixWrite(fakeBuf.publicKey, payer.publicKey, 0, so.subarray(0, TROZO))], [], 20000);
      sims.push({ tx: "Write de " + TROZO + " B (solo tamaño, máx. 1232)", bytes: wtx.serialize().length, ok: wtx.serialize().length <= 1232 });
    }
    await trySim("ATA tesorería (idempotente) + fondeo operator", [spl.createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, treasury, TREASURY_OWNER, MINT),
      SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: operator.publicKey, lamports: Math.max(1, c.fondeoOperator) })], [], 60000);
    out.simulaciones = sims;
    console.log("\nSIMULACIONES:"); sims.forEach(s => console.log("  " + (s.ok ? "OK    " : "FALLA ") + s.tx + (s.bytes ? " (" + s.bytes + " B)" : "") + (s.err ? "  → " + JSON.stringify(s.err) : "")));
    out.fin = "dry-run"; save();
    console.log(pico > payerBal ? "\nDRY-RUN: el pagador necesita " + sol(pico) + " SOL y tiene " + sol(payerBal) + " → falta " + sol(pico - payerBal) + " SOL." : "\nDRY-RUN: el saldo alcanza.");
    imprimirVercel();
    return;
  }
  if (pico > payerBal) die("saldo insuficiente: el pagador necesita " + sol(pico) + " SOL y tiene " + sol(payerBal));

  // --- 3. despliegue
  if (!progAcc) {
    const bufKp = loadOrCreate(bufPath);
    const BUF = bufKp.publicKey;
    const bufAcc = await conn.getAccountInfo(BUF);
    if (bufAcc) {
      if (!bufAcc.owner.equals(BPF) || bufAcc.data.readUInt32LE(0) !== 1 || bufAcc.data.length !== bufSize || !new PublicKey(bufAcc.data.subarray(5, 37)).equals(payer.publicKey))
        die("el buffer guardado " + BUF.toBase58() + " existe pero no encaja (tamaño/autoridad): revísalo a mano");
      paso("buffer existente reutilizado", null, { buffer: BUF.toBase58() });
    } else {
      await sendOne("crear buffer (" + bufSize + " B) + InitializeBuffer", [SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: BUF, lamports: rBuf, space: bufSize, programId: BPF }),
        ixInitBuffer(BUF, payer.publicKey)], [bufKp], 50000);
    }
    out.buffer = BUF.toBase58();
    const chunks = []; for (let o = 0; o < so.length; o += TROZO) chunks.push(o);
    const faltan = d => chunks.filter(o => !d.subarray(o, o + TROZO).equals(so.subarray(o, o + TROZO)));
    let pendientes = bufAcc ? faltan(bufAcc.data.subarray(37)) : chunks;
    let enviadas = 0, rondas = 0;
    const t0 = Date.now();
    while (pendientes.length) {
      if (++rondas > 8) die("el buffer no queda completo tras 8 rondas de escritura");
      console.log("  ronda " + rondas + ": escribiendo " + pendientes.length + " trozos de " + TROZO + " B (concurrencia " + CONC + ")");
      for (let w = 0; w < pendientes.length; w += 120) {
        const ola = pendientes.slice(w, w + 120);
        const bh = await conn.getLatestBlockhash("confirmed");
        const sigs = []; let idx = 0;
        await Promise.all(Array.from({ length: CONC }, async () => {
          while (idx < ola.length) {
            const o = ola[idx++];
            const tx = await build([ixWrite(BUF, payer.publicKey, o, so.subarray(o, o + TROZO))], [], 20000, bh);
            for (let k = 0; k < 4; k++) {
              try { sigs.push(await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 3 })); enviadas++; break; }
              catch (e) { await sleep(800 * (k + 1)); }
            }
          }
        }));
        const r = await waitSigs(sigs, bh.lastValidBlockHeight);
        console.log("    ola " + (w / 120 + 1) + ": " + sigs.length + " enviadas, " + Object.values(r).filter(x => x === "ok").length + " confirmadas");
      }
      pendientes = faltan((await conn.getAccountInfo(BUF, "confirmed")).data.subarray(37));
    }
    const dfin = (await conn.getAccountInfo(BUF, "confirmed")).data.subarray(37);
    if (!dfin.equals(so)) die("el buffer no coincide con el binario");
    paso("buffer escrito y verificado byte a byte", null, { buffer: BUF.toBase58(), escrituras: chunks.length, txEnviadas: enviadas, rondas, segundos: Math.round((Date.now() - t0) / 1000), sha256: sha(dfin) });
    await sendOne("crear cuenta del programa (36 B) + DeployWithMaxDataLen(" + maxLen + ")", [
      SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: PID, lamports: rProg, space: 36, programId: BPF }),
      ixDeploy(payer.publicKey, programData, PID, BUF, payer.publicKey, maxLen)], [programKp], 400000);
    paso("buffer tras el deploy", null, { bufferSigueExistiendo: !!(await conn.getAccountInfo(BUF)) });
  }

  // --- 4. tesorería
  if (!(await conn.getAccountInfo(treasury)))
    await sendOne("crear ATA de tesorería (USDC de " + TREASURY_OWNER.toBase58() + ")", [spl.createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, treasury, TREASURY_OWNER, MINT)], [], 60000);

  // --- 5. initialize_config
  const args = { operator: operator.publicKey, arbiter: arbiter.publicKey, buyerFeeBps: FEE_B, sellerFeeBps: FEE_S, releaseDelaySecs: RELEASE, disputeSlaSecs: SLA, disputeTimeoutSecs: TIMEOUT };
  const readCfg = async () => { const a = await conn.getAccountInfo(config, "confirmed"); return a ? decodeConfig(a.data) : null; };
  let cfg = await readCfg();
  if (!cfg) {
    await sendOne("initialize_config (admin temporal = pagador)", [new TransactionInstruction({ programId: PID, data: Buffer.concat([disc("initialize_config"), encArgs(args)]),
      keys: [acc(payer.publicKey, true, true), acc(config, false, true), acc(MINT, false, false), acc(treasury, false, false), acc(PID, false, false),
        acc(programData, false, false), acc(SystemProgram.programId, false, false)] })], [], 200000);
    cfg = await readCfg();
  } else paso("config ya existía", null, cfg);

  // --- 6. operator
  const opNow = await conn.getBalance(operator.publicKey);
  if (opNow < opTarget) await sendOne("fondear operator con " + sol(opTarget - opNow) + " SOL", [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: operator.publicKey, lamports: opTarget - opNow })], [], 10000);

  // --- 7. admin y upgrade authority → ADMIN_WALLET
  if (cfg.admin === payer.publicKey.toBase58()) {
    await sendOne("update_config(new_admin = ADMIN_WALLET, paused = false)", [new TransactionInstruction({ programId: PID,
      data: Buffer.concat([disc("update_config"), encArgs(args), ADMIN.toBuffer(), Buffer.from([0])]),
      keys: [acc(payer.publicKey, true, false), acc(config, false, true), acc(MINT, false, false), acc(treasury, false, false)] })], [], 100000);
  } else if (cfg.admin !== ADMIN.toBase58()) die("el admin de la config es " + cfg.admin + ": ni el pagador ni ADMIN_WALLET");
  let pd = decodeProgramData((await conn.getAccountInfo(programData, "confirmed")).data);
  if (pd.authority === payer.publicKey.toBase58()) {
    await sendOne("SetAuthority: upgrade authority → ADMIN_WALLET", [ixSetAuthority(programData, payer.publicKey, ADMIN)], [], 20000);
    pd = decodeProgramData((await conn.getAccountInfo(programData, "confirmed")).data);
  }

  // --- 8. comprobaciones
  cfg = await readCfg();
  const checks = {
    "ProgramData.autoridad = ADMIN_WALLET": pd.authority === ADMIN.toBase58(),
    "ProgramData.bytes = binario": pd.bytes.subarray(0, so.length).equals(so) && pd.bytes.subarray(so.length).every(b => b === 0),
    "config.admin = ADMIN_WALLET": cfg.admin === ADMIN.toBase58(),
    "config.operator": cfg.operator === operator.publicKey.toBase58(),
    "config.arbiter": cfg.arbiter === arbiter.publicKey.toBase58(),
    "config.mint": cfg.mint === MINT.toBase58(),
    "config.treasury": cfg.treasury === treasury.toBase58(),
    "config.comisiones": cfg.buyerFeeBps === FEE_B && cfg.sellerFeeBps === FEE_S,
    "config.plazos": cfg.releaseDelaySecs === RELEASE && cfg.disputeSlaSecs === SLA && cfg.disputeTimeoutSecs === TIMEOUT,
    "config.paused = false": cfg.paused === false,
  };
  const payerEnd = await conn.getBalance(payer.publicKey, "confirmed");
  out.final = { config: cfg, upgradeAuthority: pd.authority, checks, saldoPagadorFinal: sol(payerEnd), costeMedidoSOL: sol(payerBal - payerEnd),
    nota: "coste medido = saldo inicial − final del pagador (renta ProgramData + programa + config + ATA + fondeo operator + fees)" };
  console.log("\nCOMPROBACIONES:"); for (const [k, v] of Object.entries(checks)) console.log("  " + (v ? "OK    " : "FALLO ") + k);
  console.log("coste medido para el pagador: " + sol(payerBal - payerEnd) + " SOL (de " + sol(payerBal) + " a " + sol(payerEnd) + ")");
  out.fin = Object.values(checks).every(Boolean) ? "ok" : "comprobaciones con fallos"; save();
  imprimirVercel();
  if (out.fin !== "ok") process.exit(2);
})().catch(e => { out.error = String(e && e.stack || e).slice(0, 3000); save(); console.error("FALLÓ: " + String(e && e.message || e).slice(0, 3000)); process.exit(1); });
