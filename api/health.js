// GET /api/health -> is the Solana data provider configured and reachable (never returns the key)
const { rpc, send } = require("./_helius");
// GET /api/config (rewrite in vercel.json -> /api/health?config=1) -> tiny script that tells the web app which network
// THIS deployment runs on (window.SIDES_NET). Lives here, not in its own file: the Hobby plan allows 12 functions per
// deployment and a 13th file made every deploy fail. Public data only (see api/_net.js publicNet).
function config(res) {
  let body;
  try { body = "window.SIDES_NET=Object.freeze(" + JSON.stringify(require("./_net").publicNet()) + ");"; }
  catch (_) { body = "window.SIDES_NET=null;"; }
  res.statusCode = 200;
  res.setHeader("content-type", "text/javascript; charset=utf-8");
  res.setHeader("cache-control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
  res.end(body);
}
module.exports = async (req, res) => {
  if ((req.query && req.query.config === "1") || /[?&]config=1(&|$)/.test(req.url || "")) return config(res);
  try { await require("./_auth").guard(req, "health", 60, 60); } catch (e) { return require("./_auth").fail(res, e); }
  const configured = !!process.env.HELIUS_API_KEY;
  let slot = null, reachable = false;
  if (configured) { try { slot = await rpc("getSlot", [{ commitment: "confirmed" }]); reachable = true; } catch (_) {} }
  // Escrow library check (escrow payments; faucet on the test app): loads and validates a public address.
  let escrow_lib = "ok";
  try { if (!require("./_chain").isAddr("5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2")) escrow_lib = "invalid"; } catch (e) { escrow_lib = "error"; }
  try { require("@solana/web3.js"); } catch (e) { escrow_lib = "missing:" + String(e && e.code || "load"); }
  const n = require("./_net").publicNet(); // 3-dic: which network this deployment runs on (test app devnet, main app mainnet)
  send(res, 200, { ok: configured && reachable && escrow_lib === "ok", provider: "helius", configured, reachable, slot, escrow_lib, network: n.network, escrow: n.escrow });
};
