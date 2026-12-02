// GET /api/balance?address=<solana address> -> live SOL + USDC balance (mainnet, via Helius)
const { USDC, isAddr, rpc, send, fail, q } = require("./_helius");
module.exports = async (req, res) => {
  try { await require("./_auth").guard(req, "balance", 60, 60); } catch (e) { return require("./_auth").fail(res, e); }
  if (req.method !== "GET") return send(res, 405, { ok: false, error: "method_not_allowed" });
  const a = q(req, "address");
  if (!isAddr(a)) return send(res, 400, { ok: false, error: "invalid_address" });
  try {
    const [lam, tok] = await Promise.all([
      rpc("getBalance", [a, { commitment: "confirmed" }]),
      rpc("getTokenAccountsByOwner", [a, { mint: USDC }, { encoding: "jsonParsed", commitment: "confirmed" }])
    ]);
    let usdc = 0, n = 0;
    for (const x of (tok && tok.value) || []) {
      const t = x.account && x.account.data && x.account.data.parsed && x.account.data.parsed.info && x.account.data.parsed.info.tokenAmount;
      if (t) { usdc += Number(t.uiAmountString || t.uiAmount || 0); n++; }
    }
    send(res, 200, { ok: true, network: "solana-mainnet", address: a, sol: lam.value / 1e9, usdc: Math.round(usdc * 1e6) / 1e6, usdcAccounts: n, slot: lam.context && lam.context.slot, at: new Date().toISOString() },
      "public, s-maxage=15, stale-while-revalidate=30");
  } catch (e) { fail(res, e); }
};
