// Prueba sin red de squads.cjs. Uso: NODE_PATH=<node_modules> node programa/scripts/probar_squads.cjs
const { Keypair, PublicKey } = require("@solana/web3.js"), crypto = require("crypto"), S = require("./squads.cjs");
const k = () => Keypair.generate().publicKey, multisig = k(), vault = S.vaultDe(multisig), m3 = [k(), k(), k()];
const u = (n, b) => { const x = Buffer.alloc(b); if (b === 8) x.writeBigUInt64LE(BigInt(n)); else x.writeUIntLE(n, 0, b); return x; };
const cuenta = o => { o = Object.assign({ umbral: 2, miembros: m3, permisos: 7, autoridad: PublicKey.default, cobrador: false, owner: S.SQUADS }, o);
  return { owner: o.owner, data: Buffer.concat([crypto.createHash("sha256").update("account:Multisig").digest().subarray(0, 8), k().toBuffer(), o.autoridad.toBuffer(), u(o.umbral, 2), u(0, 4), u(3, 8), u(0, 8), o.cobrador ? Buffer.concat([Buffer.from([1]), k().toBuffer()]) : Buffer.from([0]), Buffer.from([255]), u(o.miembros.length, 4), ...o.miembros.map(x => Buffer.concat([x.toBuffer(), Buffer.from([o.permisos])])), Buffer.alloc(32)]) }; };
const prueba = (v, baja, err) => ({ meta: { err: err || null, preBalances: [10, 10, 1], postBalances: [9, baja ? 5 : 12, 1] }, transaction: { message: { getAccountKeys: () => ({ keySegments: () => [[m3[0], v, S.SQUADS]] }) } } });
const base = { multisig, cuenta: cuenta(), admin: vault, prueba: prueba(vault, true) };
let mal = 0; const t = (n, x, re) => { const p = S.problemas(Object.assign({}, base, x)), ok = re ? p.some(y => re.test(y)) : p.length === 0; if (!ok) mal++; console.log((ok ? "OK    " : "FALLO ") + n + (ok ? "" : " -> " + JSON.stringify(p))); };
t("vault de una 2 de 3 con prueba de firma: se entrega", {}); t("igual, con cobrador de rentas", { cuenta: cuenta({ cobrador: true }) });
t("la cuenta de la multifirma en vez del vault", { admin: multisig }, /CUENTA/); t("el vault de otra", { admin: S.vaultDe(k()) }, /no es el vault/); t("el vault pasado como multifirma", { multisig: vault, cuenta: null }, /no existe/);
t("de otro programa", { cuenta: cuenta({ owner: k() }) }, /no es de Squads/); t("1 de 3", { cuenta: cuenta({ umbral: 1 }) }, /1 de 3/); t("2 de 2", { cuenta: cuenta({ miembros: m3.slice(0, 2) }) }, /2 de 2/);
t("miembro repetido", { cuenta: cuenta({ miembros: [m3[0], m3[0], m3[1]] }) }, /repetidos/); t("un miembro sin voto", { cuenta: cuenta({ permisos: 5 }) }, /votar/); t("alguien manda solo", { cuenta: cuenta({ autoridad: k() }) }, /sin votar/);
t("una clave del servidor es miembro", { prohibidas: [m3[2].toBase58()] }, /servidor/); t("sin prueba de firma", { prueba: null }, /prueba de firma/); t("la prueba falló", { prueba: prueba(vault, true, { x: 1 }) }, /prueba de firma/); t("en la prueba el vault solo recibió", { prueba: prueba(vault, false) }, /prueba de firma/);
console.log(mal ? mal + " FALLOS" : "todo OK"); process.exit(mal ? 1 : 0);
