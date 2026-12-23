// Comprobaciones de la multifirma (Squads v4) ANTES de entregarle el contrato: SetAuthority es irreversible.
// Una multifirma de Squads tiene dos direcciones: su cuenta (la que guarda miembros y umbral) y su vault (la que firma y guarda fondos).
// Las dos son PDA y se parecen; solo el vault puede firmar. Entregar el contrato a la cuenta = perderlo para siempre.
// Formato: github.com/Squads-Protocol/v4 programs/squads_multisig_program/src/state/multisig.rs y sdk/multisig/src/pda.ts
"use strict";
const crypto = require("crypto"), { PublicKey } = require("@solana/web3.js");
const SQUADS = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
const DISC = crypto.createHash("sha256").update("account:Multisig").digest().subarray(0, 8);
const VOTAR = 2, TODO = 7; // permisos: 1 proponer · 2 votar · 4 ejecutar
const vaultDe = (multisig, i = 0) => PublicKey.findProgramAddressSync([Buffer.from("multisig"), multisig.toBuffer(), Buffer.from("vault"), Buffer.from([i])], SQUADS)[0];
function leerMultisig(data) {
  if (data.length < 132 || !data.subarray(0, 8).equals(DISC)) throw new Error("esa dirección no es la cuenta de una multifirma de Squads v4 (¿has pasado el vault?)");
  let o = 8; const P = () => { const k = new PublicKey(data.subarray(o, o + 32)); o += 32; return k; };
  const createKey = P(), configAuthority = P(), umbral = data.readUInt16LE(o); o += 2; const espera = data.readUInt32LE(o); o += 4;
  const operaciones = Number(data.readBigUInt64LE(o)); o += 16; o += data[o] === 1 ? 33 : 1; o += 1; // rent_collector (Option), bump
  const n = data.readUInt32LE(o); o += 4; if (n > 100 || data.length < o + n * 33) throw new Error("lista de miembros ilegible");
  const miembros = []; for (let i = 0; i < n; i++) { const k = P(); miembros.push({ clave: k.toBase58(), permisos: data[o++] }); }
  return { createKey, configAuthority, umbral, espera, operaciones, miembros };
}
// -> lista de problemas (vacía = se puede entregar). cuenta = getAccountInfo(multisig); prueba = getTransaction de un envío hecho DESDE el vault
function problemas({ multisig, cuenta, admin, umbral = 2, miembros = 3, prohibidas = [], prueba }) {
  if (!cuenta || !cuenta.owner.equals(SQUADS)) return ["la multifirma no existe o no es de Squads v4"];
  let m; try { m = leerMultisig(cuenta.data); } catch (e) { return [e.message]; }
  const p = [], vault = vaultDe(multisig);
  if (admin.equals(multisig)) p.push("--admin es la CUENTA de la multifirma, que no puede firmar: tiene que ser su vault " + vault.toBase58());
  else if (!admin.equals(vault)) p.push("--admin no es el vault de esa multifirma (es " + vault.toBase58() + ")");
  if (m.umbral !== umbral || m.miembros.length !== miembros) p.push("es " + m.umbral + " de " + m.miembros.length + " y tiene que ser " + umbral + " de " + miembros);
  if (new Set(m.miembros.map(x => x.clave)).size !== m.miembros.length) p.push("hay miembros repetidos");
  if (m.miembros.some(x => (x.permisos & TODO) !== TODO)) p.push("algún miembro no puede proponer, votar y ejecutar: con dos llaves de las tres podría no bastar");
  if (!m.configAuthority.equals(PublicKey.default)) p.push("una sola dirección (" + m.configAuthority.toBase58() + ") puede cambiar los miembros sin votar");
  for (const x of m.miembros) if (prohibidas.includes(x.clave)) p.push("el miembro " + x.clave + " es una clave del servidor");
  const ks = prueba && prueba.meta && !prueba.meta.err ? prueba.transaction.message.getAccountKeys({ accountKeysFromLookups: prueba.meta.loadedAddresses }).keySegments().flat() : null;
  const i = ks ? ks.findIndex(k => k.equals(vault)) : -1;
  if (!ks || i < 0 || !ks.some(k => k.equals(SQUADS)) || !(prueba.meta.postBalances[i] < prueba.meta.preBalances[i])) p.push("falta la prueba de firma: enviad unos céntimos de SOL DESDE el vault con dos firmas y pasad esa transacción en --prueba-firma");
  return p;
}
module.exports = { SQUADS, VOTAR, vaultDe, leerMultisig, problemas };
