// GET /api/tx?sig=<signature>[&to=<address>&amount=<usdc>] -> is this transaction on Solana, did it succeed,
// and which USDC balances moved. With to/amount it also says whether it paid that amount of USDC to that owner.
const { USDC, isAddr, isSig, rpc, send, fail, q } = require("./_helius");
module.exports = async (req, res) => {
  try { await require("./_auth").guard(req, "tx", 60, 60); } catch (e) { return require("./_auth").fail(res, e); }
  if (req.method !== "GET") return send(res, 405, { ok: false, error: "method_not_allowed" });
  const sig = q(req, "sig"), to = q(req, "to"), amtS = q(req, "amount");
  if (!isSig(sig)) return send(res, 400, { ok: false, error: "invalid_signature" });
  if (to && !isAddr(to)) return send(res, 400, { ok: false, error: "invalid_to" });
  const amt = amtS === "" ? null : Number(amtS);
  if (amt !== null && !(amt >= 0)) return send(res, 400, { ok: false, error: "invalid_amount" });
  try {
    const tx = await rpc("getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
    if (!tx) return send(res, 200, { ok: true, found: false, signature: sig }, "public, s-maxage=10");
    const st = await rpc("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]);
    const conf = (st && st.value && st.value[0] && st.value[0].confirmationStatus) || "confirmed";
    const m = {};
    for (const b of (tx.meta && tx.meta.preTokenBalances) || []) if (b.mint === USDC && b.owner) m[b.owner] = (m[b.owner] || 0) - Number(b.uiTokenAmount.uiAmountString || 0);
    for (const b of (tx.meta && tx.meta.postTokenBalances) || []) if (b.mint === USDC && b.owner) m[b.owner] = (m[b.owner] || 0) + Number(b.uiTokenAmount.uiAmountString || 0);
    const usdcTransfers = Object.entries(m).filter(([, v]) => Math.abs(v) > 1e-9).map(([owner, d]) => ({ owner, delta: Math.round(d * 1e6) / 1e6 }));
    const success = !(tx.meta && tx.meta.err);
    let matches = null;
    if (to) { const r = usdcTransfers.find(x => x.owner === to); matches = !!(success && r && r.delta > 0 && (amt === null || Math.abs(r.delta - amt) < 1e-6)); }
    send(res, 200, { ok: true, found: true, signature: sig, success, confirmation: conf, slot: tx.slot, blockTime: tx.blockTime,
      feeSol: ((tx.meta && tx.meta.fee) || 0) / 1e9, usdcTransfers, matches, explorer: "https://solscan.io/tx/" + sig },
      conf === "finalized" ? "public, s-maxage=86400" : "public, s-maxage=10");
  } catch (e) { fail(res, e); }
};
