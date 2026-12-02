// GET /api/health -> is the Solana data provider configured and reachable (never returns the key)
const { rpc, send } = require("./_helius");
module.exports = async (req, res) => {
  try { await require("./_auth").guard(req, "health", 60, 60); } catch (e) { return require("./_auth").fail(res, e); }
  const configured = !!process.env.HELIUS_API_KEY;
  let slot = null, reachable = false;
  if (configured) { try { slot = await rpc("getSlot", [{ commitment: "confirmed" }]); reachable = true; } catch (_) {} }
  send(res, 200, { ok: configured && reachable, provider: "helius", configured, reachable, slot });
};
