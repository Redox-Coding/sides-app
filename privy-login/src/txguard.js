// Client-side guard before the Sides wallet signs silently (audit 2026-12-03).
// The escrow / swap signatures skip Privy's approval sheet (showWalletUIs: false), so the browser must not sign whatever
// arrives: every top-level instruction has to call a program on the allowlist of its chain. A bug or a compromised API
// can then at most build an escrow / swap transaction, never e.g. a plain token transfer out of the user's wallet on
// devnet. Pure JS (no dependencies): parses the Solana wire format (legacy and v0 messages).
const ESCROW = "3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH"; // minimal devnet escrow (3-dic); mainnet id comes from /api/config
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", CB = "ComputeBudget111111111111111111111111111111";
export const ALLOW = {
  // escrow payment, report, "it works now": create_order, open_dispute, ATA (idempotent) + resolve_dispute
  "solana:devnet": [ESCROW, ATA, CB],
  // "Pay with any token" (Jupiter swap, same list as api/pay.js ALLOWED_PROGRAMS) + the escrow once it runs on mainnet
  "solana:mainnet": [ESCROW, ATA, CB, "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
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
// -> list of program ids (base58) of the top-level instructions. Throws "bad_tx" on anything malformed.
export function programsOf(bytes) {
  const o = { i: 0 };
  const nsig = shortvec(bytes, o); o.i += 64 * nsig;
  if (bytes[o.i] === undefined) throw new Error("bad_tx");
  if (bytes[o.i] & 0x80) { if ((bytes[o.i] & 0x7f) !== 0) throw new Error("bad_tx"); o.i++; } // v0 prefix
  o.i += 3; // header
  const nkeys = shortvec(bytes, o); const keys = [];
  for (let k = 0; k < nkeys; k++) { const kb = bytes.subarray(o.i, o.i + 32); if (kb.length !== 32) throw new Error("bad_tx"); keys.push(b58(kb)); o.i += 32; }
  o.i += 32; // blockhash
  const nix = shortvec(bytes, o); const progs = [];
  for (let k = 0; k < nix; k++) {
    const p = bytes[o.i++]; if (p === undefined || p >= keys.length) throw new Error("bad_tx"); // programs can't come from lookup tables
    progs.push(keys[p]);
    const na = shortvec(bytes, o); o.i += na; const nd = shortvec(bytes, o); o.i += nd;
    if (o.i > bytes.length) throw new Error("bad_tx");
  }
  return progs;
}
// Throws "tx_not_allowed" unless every instruction calls an allowed program for that chain.
// 3-dic: a deployment may run its escrow under another program id (main app on mainnet): /api/config publishes it.
function extraEscrow(chain) {
  const n = typeof window !== "undefined" && window.SIDES_NET; const id = n && n.escrow && n.program_id;
  if (!id || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id)) return [];
  return (n.network === "mainnet" ? chain === "solana:mainnet" : chain === "solana:devnet") ? [id] : [];
}
export function assertAllowed(bytes, chain) {
  const base = ALLOW[chain]; if (!base) throw new Error("bad_chain");
  const allow = base.concat(extraEscrow(chain));
  const progs = programsOf(bytes);
  if (!progs.length || progs.some(p => !allow.includes(p))) throw new Error("tx_not_allowed");
  return progs;
}
