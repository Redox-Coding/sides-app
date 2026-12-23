// Client-side guard before the Sides wallet signs silently (audit 2026-12-03).
// The escrow / swap signatures skip Privy's approval sheet (showWalletUIs: false), so the browser must not sign whatever
// arrives: each signature must be ONE known action (pay, offer, collateral, complaint, confirm, swap) made only of its own instructions,
// with the amounts the page showed. A bug or a compromised API can't turn "Pay $50" into anything else. Pure JS (no dependencies): parses the Solana wire format (legacy and v0 messages).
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
// -> fee payer (first account key, base58)
export function payerOf(bytes) { const o = { i: 0 }; const n = shortvec(bytes, o); o.i += 64 * n; if (bytes[o.i] & 0x80) o.i++; o.i += 3; shortvec(bytes, o); const k = bytes.subarray(o.i, o.i + 32); if (k.length !== 32) throw new Error("bad_tx"); return b58(k); }
// -> list of program ids (base58) of the top-level instructions.
export const programsOf = bytes => instructionsOf(bytes).map(x => x.program);
// 3-dic · network charge: a purchase carries ONE extra SPL TransferChecked of exactly network_fee USDC to the treasury,
// both published by /api/config (window.SIDES_NET). rule = { units: BigInt base units (6 decimals), treasury: base58 }.
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", TOKEN22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", SYS = "11111111111111111111111111111111", JUP = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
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
// 3-dic: a deployment may run its escrow under another program id: /api/config publishes it. 22-dic: on mainnet it must also be in
// MAINNET_ESCROWS.
function extraEscrow(chain) {
  const n = typeof window !== "undefined" && window.SIDES_NET; const id = n && n.escrow && n.program_id;
  if (!id || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id)) return [];
  if (n.network === "mainnet") return chain === "solana:mainnet" && MAINNET_ESCROWS.includes(id) ? [id] : [];
  return chain === "solana:devnet" ? [id] : [];
}
// 23-dic: knowing WHICH program is called was not enough (a hacked API could swap the price, the seller's side of a complaint, or drain the
// wallet with the token program of a "swap"). Now every signature is one of these actions, each with its own closed list of instructions,
// and it must match what the page told the person ("want"): { op, price?, total?, shown?, collateral?, amount? } in USDC.
const DISC = { create_order: [141, 54, 37, 207, 237, 210, 250, 215], create_offer: [237, 233, 192, 168, 248, 7, 249, 241], lock_bond: [30, 142, 81, 179, 253, 64, 109, 162],
  post_bond: [168, 151, 202, 119, 163, 58, 147, 247], open_dispute: [137, 25, 99, 119, 23, 223, 161, 42], resolve_dispute: [231, 6, 202, 6, 96, 103, 12, 230] }; // sha256("global:<name>")[0..8]
const OP = { create_order: "pay", create_offer: "offer", post_bond: "collateral", open_dispute: "complaint", resolve_dispute: "confirm" };
const nameOf = ix => Object.keys(DISC).find(n => ix.data.length >= 8 && DISC[n].every((b, i) => ix.data[i] === b)) || null;
const u64 = (d, o) => { if (d.length < o + 8) throw new Error("tx_not_allowed"); let v = 0n; for (let k = o + 7; k >= o; k--) v = v * 256n + BigInt(d[k]); return v; };
const usdc = n => BigInt(Math.round(Number(n) * 1e6));
const MAX_FEE = 1000000n; // whatever /api/config says, the network charge is never above 1 USDC
const no = () => { throw new Error("tx_not_allowed"); };
function assertEscrow(ixs, escrows, rule, want, me) {
  const esc = ixs.filter(x => escrows.includes(x.program)), names = esc.map(nameOf), rest = ixs.filter(x => !escrows.includes(x.program));
  if (names.some(n => !n)) no();
  const mains = esc.filter((x, i) => names[i] !== "lock_bond"), locks = esc.filter((x, i) => names[i] === "lock_bond");
  if (mains.length !== 1) no(); // one action per signature (never "complaint" + "pay the seller", or two orders)
  const ix = mains[0], op = OP[nameOf(ix)];
  if (locks.length > (op === "pay" ? 1 : 0)) no();
  if (me && ix.accounts[0] !== me) no();
  for (const x of rest) {
    if (x.program === CB) continue;
    if (x.program === ATA && op === "confirm" && x.data.length <= 1 && (!me || x.accounts[0] !== me)) continue; // Dentro opens the account, never you
    if (x.program === TOKEN && (op === "pay" || op === "offer")) continue; // the network charge, checked below
    no();
  }
  const tok = rest.filter(x => x.program === TOKEN);
  if (tok.length && (tok.length !== 1 || !rule || rule.units > MAX_FEE || !isNetworkFee(tok[0], rule, offerVaults(ixs, escrows)))) no();
  if (op === "confirm" && !(ix.data.length === 10 && ix.data[8] === 0x10 && ix.data[9] === 0x27)) no(); // 100 % to the seller: the only thing a buyer can sign
  if (!want) return;
  if (want.op !== op) no();
  if (op === "pay" || op === "offer") {
    const price = u64(ix.data, 48); if (price !== usdc(want.price)) no();
    if (want.shown > 0 && (usdc(want.total) > usdc(want.shown) + 10000n + usdc(want.shown) / 200n || price > usdc(want.total))) no(); // more than the screen said
    if (want.collateral > 0 && !(locks.length === 1 && u64(locks[0].data, 8) >= usdc(want.collateral))) no(); // the collateral it showed
  }
  if (op === "collateral" && u64(ix.data, 16) !== usdc(want.amount)) no();
}
// "Pay with any token" (Jupiter): the same closed list the server checks (api/_swapcheck.js checkInstructions). Accounts hidden in a lookup
// table (null) are never trusted where it matters.
function assertSwap(ixs, want, me) {
  if (want && want.op !== "swap") no();
  if (!ixs.some(x => x.program === JUP)) no();
  const mine = ixs.filter(x => x.program === ATA && x.data.length <= 1 && x.accounts[2] === me).map(x => x.accounts[1]).filter(Boolean); // your own accounts: the ATA program derives them from your wallet
  for (const x of ixs) {
    const a = x.accounts, d = x.data;
    if (x.program === CB || x.program === JUP) continue;
    if (x.program === ATA && d.length <= 1 && (d.length === 0 || d[0] <= 1) && a[0] === me && a[2] === me) continue;
    if (x.program === SYS && d.length === 12 && d[0] === 2 && !d[1] && !d[2] && !d[3] && a[0] === me && mine.includes(a[1])) continue; // wrap your SOL into your account
    if ((x.program === TOKEN || x.program === TOKEN22) && d.length === 1 && d[0] === 17) continue; // SyncNative
    if ((x.program === TOKEN || x.program === TOKEN22) && d.length === 1 && d[0] === 9 && a[1] === me && a[2] === me) continue; // unwrap, back to you
    no();
  }
}
// me: the wallet that signs (base58). rule: tests only (default: feeRule()).
export function assertAllowed(bytes, chain, rule, want, me) {
  const base = ALLOW[chain]; if (!base) throw new Error("bad_chain");
  const escrows = (chain === "solana:devnet" ? [ESCROW] : []).concat(extraEscrow(chain));
  const ixs = instructionsOf(bytes), progs = ixs.map(x => x.program);
  if (!progs.length) no();
  if (progs.some(p => escrows.includes(p))) assertEscrow(ixs, escrows, rule === undefined ? feeRule() : rule, want, me);
  else if (chain === "solana:mainnet") { if (progs.some(p => !base.includes(p))) no(); assertSwap(ixs, want, me || payerOf(bytes)); }
  else no(); // devnet has nothing else to sign
  return progs;
}
