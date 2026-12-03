// /api/wallet · your Sides wallet on the network of this deployment (api/_net.js: test app = devnet, main app = mainnet).
// GET                    -> {address, usdc, sol, mint, network}
// POST {action:"faucet"} -> test app only: mints 100 "Sides test USDC" to your wallet (max 3 per day); main app -> 403
const { send } = require("./_helius");
const A = require("./_auth");
const X = require("./_chain");
module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      await A.guard(req, "wallet_get", 60, 60);
      const { profile } = await A.requireUser(req, { allowBlocked: true });
      if (!profile.solana_address || !X.isAddr(profile.solana_address)) return send(res, 409, { ok: false, error: "no_wallet" });
      const b = await X.balances(profile.solana_address);
      return send(res, 200, { ok: true, network: X.net().network, address: profile.solana_address, usdc: b.usdc, sol: b.sol, mint: b.mint });
    }
    if (req.method === "POST") {
      await A.guard(req, "wallet_post", 100, 3600);
      const { profile } = await A.requireUser(req);
      if (A.body(req).action !== "faucet") return send(res, 400, { ok: false, error: "bad_action" });
      if (!X.net().faucet) return send(res, 403, { ok: false, error: "faucet_unavailable" });
      if (!profile.solana_address || !X.isAddr(profile.solana_address)) return send(res, 409, { ok: false, error: "no_wallet" });
      const b0 = await X.balances(profile.solana_address);
      if (b0.usdc >= 1000) return send(res, 409, { ok: false, error: "enough_test_funds" });
      await A.limit("u:" + profile.id + ":faucet", 3, 86400);
      const sig = await X.faucet(profile.solana_address, 100);
      const st = await X.waitSig(sig, 15000);
      if (st === "failed") return send(res, 502, { ok: false, error: "faucet_failed" });
      const b = await X.balances(profile.solana_address).catch(() => b0);
      return send(res, 200, { ok: true, network: X.net().network, sig, url: X.explorer(sig), usdc: st === "confirmed" ? b.usdc : b0.usdc + 100, confirming: st !== "confirmed" });
    }
    send(res, 405, { ok: false, error: "method_not_allowed" });
  } catch (e) { A.fail(res, e); }
};
