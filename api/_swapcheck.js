// Server-side check of a Jupiter swap BEFORE the user is asked to sign it (real money, Solana mainnet).
// The router's transaction is not trusted: we simulate it with the post-state of every token account of the user and
// only hand it out if, in that simulation,
//   - the USDC account of the user receives at least the quoted amount (ExactOut);
//   - the input token leaves the user's accounts by at most the quote's maximum (in_max, slippage included);
//   - no other token of the user moves out, no token account changes owner, gets a delegate (approve) or a new close
//     authority, and none is closed except the temporary wrapped-SOL account;
//   - the wallet loses at most the input (if SOL) + the network fee (priority cap included) + the rent of a new USDC account;
//   - the top-level instructions are only compute budget, Jupiter, creating the user's own token accounts and
//     wrapping / unwrapping the user's own SOL (no transfer, approve or set-authority to anyone else).
let W3 = null; const w3 = () => W3 || (W3 = require("@solana/web3.js"));
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", TOKEN22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const ATA_PROG = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", SYS = "11111111111111111111111111111111", CB = "ComputeBudget111111111111111111111111111111";
const JUP = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
// Extra SOL the wallet may lose besides the input: base fee + Jupiter's priority-fee cap (100,000 lamports) + margin,
// plus the rent of the USDC account if the swap has to create it (wrapped-SOL rent comes back when it is closed).
const FEE_BUDGET_LAMPORTS = 5000n + 100000n + 50000n, ATA_RENT_LAMPORTS = 2039280n;
const MAX_ACCOUNTS = 60;

const pk = a => new (w3().PublicKey)(a);
const ataOf = (owner, mint, prog) => w3().PublicKey.findProgramAddressSync([pk(owner).toBuffer(), pk(prog || TOKEN).toBuffer(), pk(mint).toBuffer()], pk(ATA_PROG))[0].toBase58();
// SPL token account (Token and Token-2022 share the first 165 bytes)
function tokenAcc(b64, programOwner) {
  if (!b64) return null;
  const d = Buffer.from(Array.isArray(b64) ? b64[0] : b64, "base64"); if (d.length < 165) return null;
  return { program: programOwner, mint: pk(d.subarray(0, 32)).toBase58(), owner: pk(d.subarray(32, 64)).toBase58(), amount: d.readBigUInt64LE(64),
    delegate: d.readUInt32LE(72) ? pk(d.subarray(76, 108)).toBase58() : null, closeAuth: d.readUInt32LE(129) ? pk(d.subarray(133, 165)).toBase58() : null };
}
class Reject extends Error { constructor(reason, detail) { super("swap_check_failed"); this.reason = reason; this.detail = detail; } }

// Top-level instructions: only what a plain swap needs, always on the user's own accounts.
function checkInstructions(tx, keys, owner) {
  const wsol = ataOf(owner, SOL_MINT, TOKEN);
  for (const ix of tx.message.compiledInstructions) {
    const prog = keys[ix.programIdIndex], acc = i => keys[ix.accountKeyIndexes[i]], data = Buffer.from(ix.data);
    if (prog === CB || prog === JUP) continue;
    if (prog === ATA_PROG) { // create / create idempotent: [payer, ata, wallet, mint, system, token]
      if (!(data.length === 0 || (data.length === 1 && data[0] <= 1))) throw new Reject("Unexpected account instruction in the swap.", "ata_op");
      if (acc(0) !== owner || acc(2) !== owner) throw new Reject("The swap creates a token account for someone else.", "ata_other_owner");
      continue;
    }
    if (prog === SYS) { // only: wrap your own SOL into your own wrapped-SOL account
      if (data.length !== 12 || data.readUInt32LE(0) !== 2 || acc(0) !== owner || acc(1) !== wsol) throw new Reject("The swap moves SOL to another account.", "system_op");
      continue;
    }
    if (prog === TOKEN || prog === TOKEN22) {
      const op = data[0];
      if (op === 17 && acc(0) === wsol) continue; // SyncNative on your wrapped SOL
      if (op === 9 && acc(0) === wsol && acc(1) === owner && acc(2) === owner) continue; // unwrap back to you
      throw new Reject("The swap contains a token transfer or permission change outside the swap route.", "token_op_" + op);
    }
    throw new Reject("The swap uses a program Dentro doesn't allow.", "program " + prog);
  }
}

// rpc(method, params) -> result (Helius mainnet in production)
async function verifySwap(rpc, b64, o) {
  const W = w3(), owner = o.owner, inMint = o.inMint;
  let tx; try { tx = W.VersionedTransaction.deserialize(Buffer.from(b64, "base64")); } catch (_) { throw new Reject("The router returned an unreadable transaction.", "bad_tx"); }
  // resolve address lookup tables so that every account of every instruction is known
  const luts = [];
  if (tx.message.addressTableLookups && tx.message.addressTableLookups.length) {
    const ks = tx.message.addressTableLookups.map(l => l.accountKey.toBase58());
    const r = await rpc("getMultipleAccounts", [ks, { encoding: "base64", commitment: "confirmed" }]);
    (r && r.value || []).forEach((a, i) => { if (!a) throw new Reject("The swap references a missing lookup table.", "lut_missing"); luts.push(new W.AddressLookupTableAccount({ key: pk(ks[i]), state: W.AddressLookupTableAccount.deserialize(Buffer.from(a.data[0], "base64")) })); });
  }
  const ak = tx.message.getAccountKeys({ addressLookupTableAccounts: luts });
  const keys = [].concat(ak.staticAccountKeys, ak.accountKeysFromLookups ? ak.accountKeysFromLookups.writable : [], ak.accountKeysFromLookups ? ak.accountKeysFromLookups.readonly : []).map(k => k.toBase58());
  if (keys[0] !== owner || tx.message.header.numRequiredSignatures !== 1) throw new Reject("The swap isn't paid and signed only by your wallet.", "payer");
  checkInstructions(tx, keys, owner);

  // every token account of the user (both token programs) + the USDC and wrapped-SOL accounts that may be created
  const [t1, t2, bal] = await Promise.all([
    rpc("getTokenAccountsByOwner", [owner, { programId: TOKEN }, { encoding: "base64", commitment: "confirmed" }]),
    rpc("getTokenAccountsByOwner", [owner, { programId: TOKEN22 }, { encoding: "base64", commitment: "confirmed" }]).catch(() => ({ value: [] })),
    rpc("getBalance", [owner, { commitment: "confirmed" }])]);
  const pre = new Map();
  for (const [list, prog] of [[t1, TOKEN], [t2, TOKEN22]]) for (const a of (list && list.value) || []) { const t = tokenAcc(a.account.data, prog); if (t) pre.set(a.pubkey, t); }
  const usdcAta = ataOf(owner, USDC, TOKEN), wsol = ataOf(owner, SOL_MINT, TOKEN);
  const rank = ([, t]) => (t.mint === inMint ? 0 : t.mint === USDC ? 1 : t.amount > 0n ? 2 : 3);
  const watched = [...pre.entries()].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_ACCOUNTS).map(([k]) => k);
  for (const k of [usdcAta, wsol]) if (!watched.includes(k)) watched.push(k);
  const addrs = [owner].concat(watched);

  const sim = await rpc("simulateTransaction", [b64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", accounts: { encoding: "base64", addresses: addrs } }]);
  const sv = (sim && sim.value) || {};
  if (sv.err) { const e = new Reject(null, "simulation_failed"); e.sim = sv; throw e; }
  const post = sv.accounts || [];
  if (post.length !== addrs.length) throw new Reject("Couldn't check the swap result.", "no_accounts");

  // the wallet itself
  const w = post[0];
  if (!w || w.owner !== SYS) throw new Reject("The swap would change who controls your wallet.", "wallet_owner");
  const preL = BigInt(bal && bal.value !== undefined ? bal.value : bal), postL = BigInt(w.lamports);
  const solIn = inMint === SOL_MINT ? o.inMaxRaw : 0n;
  const budget = FEE_BUDGET_LAMPORTS + (pre.has(usdcAta) ? 0n : ATA_RENT_LAMPORTS);
  if (preL - postL > solIn + budget) throw new Reject("The swap would take more SOL from your wallet than quoted.", "sol_out " + (preL - postL));

  let usdcIn = 0n, spent = 0n;
  for (let i = 1; i < addrs.length; i++) {
    const k = addrs[i], before = pre.get(k) || null, a = post[i];
    const after = a ? tokenAcc(a.data, a.owner) : null;
    if (!after) { if (before && k !== wsol) throw new Reject("The swap would close one of your token accounts.", "closed " + k); continue; }
    if (after.owner !== owner) throw new Reject("The swap would hand one of your token accounts to someone else.", "owner " + k);
    if (after.delegate && (!before || before.delegate !== after.delegate)) throw new Reject("The swap would give someone permission to spend your tokens.", "delegate " + k);
    if (after.closeAuth && (!before || before.closeAuth !== after.closeAuth)) throw new Reject("The swap would give someone control of your token account.", "close_auth " + k);
    const d = after.amount - (before ? before.amount : 0n);
    if (k === usdcAta && after.mint === USDC) usdcIn += d;
    if (d < 0n) {
      if (after.mint === inMint) spent += -d;
      else if (!(after.mint === SOL_MINT && inMint === SOL_MINT)) throw new Reject("The swap would take a token you didn't choose.", "other_token " + after.mint);
    }
  }
  if (usdcIn < o.usdcRaw) throw new Reject("The swap wouldn't deliver the quoted USDC to your wallet.", "usdc_in " + usdcIn + " < " + o.usdcRaw);
  if (inMint !== SOL_MINT && spent > o.inMaxRaw) throw new Reject("The swap would spend more of your token than quoted.", "spent " + spent + " > " + o.inMaxRaw);
  return { ok: true, units: sv.unitsConsumed || null, usdc_in: Number(usdcIn) / 1e6, spent_raw: String(inMint === SOL_MINT ? preL - postL : spent), checked_accounts: addrs.length };
}
module.exports = { verifySwap, Reject, checkInstructions, tokenAcc, ataOf };
