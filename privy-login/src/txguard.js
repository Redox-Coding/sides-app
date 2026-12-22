// Client-side guard before the Sides wallet signs silently (audit 2026-12-03).
// The escrow / swap signatures skip Privy's approval sheet (showWalletUIs: false), so the browser must not sign whatever
// arrives: every top-level instruction has to call a program on the allowlist of its chain. A bug or a compromised API
// can then at most build an escrow / swap transaction, never e.g. a plain token transfer out of the user's wallet on
// devnet. Pure JS (no dependencies): parses the Solana wire format (legacy and v0 messages).
const ESCROW = "3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH"; // minimal devnet escrow (3-dic)
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", CB = "ComputeBudget111111111111111111111111111111";
// 22-dic (#103): escrow programs this wallet may sign for on mainnet. Same list as APPROVED_MAINNET_PROGRAMS in api/_net.js, but compiled into
// the page: a hacked API or a changed variable can't make the wallet pay into another program. Empty = none.
export const MAINNET_ESCROWS = [];
export const ALLOW = {
  // escrow payment, report, "it works now": create_order, open_dispute, ATA (idempotent) + resolve_dispute
  "solana:devnet": [ESCROW, ATA, CB],
  // "Pay with any token" (Jupiter swap, same list as api/pay.js ALLOWED_PROGRAMS) + the escrow once it runs on mainnet
  "solana:mainnet": [ATA, CB, "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", "11111111111111111111111111111111"],
};
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(bytes) {
  let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
  let s = ""; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
function shortvec(buf, o) { let len = 0, size = 0; for (;;) { const b = buf[o.i++]; if (b === undefined) throw new Error("bad_tx"); len |= (b & 0x7f) << (size * 7); size++; if (!(b & 0x80)) break; if (size > 3) throw new Error("bad_tx"); } return len; }
// -> top-level instructions { program, accounts (base58, null if from a lookup table), data }. Throws "bad_tx" if malformed.
export function instructionsOf(bytes) {
  const o = { i: 0 };
  const nsig = shortvec(bytes, o); o.i += 64 * nsig;
  if (bytes[o.i] === undefined) throw new Error("bad_tx");
  if (bytes[o.i] & 0x80) { if ((bytes[o.i] & 0x7f) !== 0) throw new Error("bad_tx"); o.i++; } // v0 prefix
  o.i += 3; // header
  const nkeys = shortvec(bytes, o); const keys = [];
  for (let k = 0; k < nkeys; k++) { const kb = bytes.subarray(o.i, o.i + 32); if (kb.length !== 32) throw new Error("bad_tx"); keys.push(b58(kb)); o.i += 32; }
  o.i += 32; // blockhash
  const nix = shortvec(bytes, o); const ixs = [];
  for (let k = 0; k < nix; k++) {
    const p = bytes[o.i++]; if (p === undefined || p >= keys.length) throw new Error("bad_tx"); // programs can't come from lookup tables
    const na = shortvec(bytes, o); const acc = Array.from(bytes.subarray(o.i, o.i + na), a => a < keys.length ? keys[a] : null); o.i += na;
    const nd = shortvec(bytes, o); const data = bytes.subarray(o.i, o.i + nd); o.i += nd;
    if (o.i > bytes.length || acc.length !== na || data.length !== nd) throw new Error("bad_tx");
    ixs.push({ program: keys[p], accounts: acc, data });
  }
  return ixs;
}
// -> list of program ids (base58) of the top-level instructions.
export const programsOf = bytes => instructionsOf(bytes).map(x => x.program);
// 3-dic · network charge: a purchase carries ONE extra SPL TransferChecked of exactly network_fee USDC to the treasury,
// both published by /api/config (window.SIDES_NET). rule = { units: BigInt base units (6 decimals), treasury: base58 }.
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const isAddr = a => typeof a === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
export function feeRule() {
  const n = typeof window !== "undefined" && window.SIDES_NET; const fee = n && +n.network_fee;
  if (!n || !(fee > 0) || !isAddr(n.treasury)) return null;
  return { units: BigInt(Math.round(fee * 100)) * 10000n, treasury: n.treasury };
}
// 9-dic (Redox): an OFFER locks the same network charge in its own order vault (charged only if the seller accepts). The vault
// is accepted as destination only if it is the vault account (index 6) of a create_offer instruction of the escrow in the same
// transaction: the escrow checks that account is the order's PDA vault, so the money can only land in that order's escrow.
const CREATE_OFFER = [237, 233, 192, 168, 248, 7, 249, 241]; // sha256("global:create_offer")[0..8]
const offerVaults = (ixs, escrows) => ixs.filter(x => escrows.includes(x.program) && x.data.length >= 8 && CREATE_OFFER.every((b, i) => x.data[i] === b) && x.accounts[6]).map(x => x.accounts[6]);
function isNetworkFee(ix, rule, vaults) {
  const d = ix.data;
  if (!rule || ix.program !== TOKEN || d.length !== 10 || d[0] !== 12 || d[9] !== 6 || ix.accounts.length !== 4) return false;
  let amt = 0n; for (let k = 8; k >= 1; k--) amt = amt * 256n + BigInt(d[k]);
  return amt === rule.units && (ix.accounts[2] === rule.treasury || (vaults || []).includes(ix.accounts[2]));
}
// Throws "tx_not_allowed" unless every instruction calls an allowed program for that chain. In a transaction that calls the
// escrow, SPL token instructions are refused except exactly one network charge to the treasury (devnet: no other use).
// 3-dic: a deployment may run its escrow under another program id: /api/config publishes it. 22-dic: on mainnet it must also be in
// MAINNET_ESCROWS.
function extraEscrow(chain) {
  const n = typeof window !== "undefined" && window.SIDES_NET; const id = n && n.escrow && n.program_id;
  if (!id || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id)) return [];
  if (n.network === "mainnet") return chain === "solana:mainnet" && MAINNET_ESCROWS.includes(id) ? [id] : [];
  return chain === "solana:devnet" ? [id] : [];
}
export function assertAllowed(bytes, chain, rule) {
  const base = ALLOW[chain]; if (!base) throw new Error("bad_chain");
  const escrows = (chain === "solana:devnet" ? [ESCROW] : []).concat(extraEscrow(chain)), allow = base.concat(escrows);
  const ixs = instructionsOf(bytes), progs = ixs.map(x => x.program);
  if (!progs.length || progs.some(p => !allow.includes(p) && p !== TOKEN)) throw new Error("tx_not_allowed");
  const tok = ixs.filter(x => x.program === TOKEN);
  if (tok.length) {
    if (progs.some(p => escrows.includes(p))) { if (tok.length !== 1 || !isNetworkFee(tok[0], rule === undefined ? feeRule() : rule, offerVaults(ixs, escrows))) throw new Error("tx_not_allowed"); }
    else if (!base.includes(TOKEN)) throw new Error("tx_not_allowed"); // devnet: token instructions only as the network charge
  }
  return progs;
}
