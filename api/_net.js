// Network of THIS deployment (decision 3-dic: two separate apps, never a switch inside one app).
//   Test app  (Vercel project sides-preview): SIDES_NETWORK unset or "devnet" -> Solana devnet, test USDC, faucet.
//   Main app  (Vercel project sides-app):     SIDES_NETWORK=mainnet        -> Solana mainnet, real USDC, no faucet.
// Everything comes from the Vercel project's env vars; the defaults are exactly today's test app.
//   SIDES_NETWORK          devnet | mainnet
//   SIDES_PROGRAM_ID       escrow program. devnet default 3cUV… (minimal escrow, 3-dic); mainnet has NO default: while it is empty the main app
//                          shows "Coming soon" and refuses every escrow call (no route to devnet).
//   SIDES_ESCROW_ENABLED   "0" switches payments off (Coming soon) even with a program id
//   SIDES_RPC              Solana RPC. devnet default SIDES_DEVNET_RPC or the public devnet RPC; mainnet default Helius
//   SIDES_USDC_MINT        the token the program was built for (fixed in the binary): mainnet default = Circle USDC,
//                          devnet default = Sides test USDC 4fWt… (mint authority = SIDES_FAUCET_KEY).
//   SIDES_TREASURY         expected fee account (USDC token account); the on-chain config must match it. devnet default = the
//                          treasury of the devnet config (BzuJ…); mainnet has no default (set it with SIDES_PROGRAM_ID).
//   SIDES_NETWORK_FEE_USDC fixed network charge per purchase (default 0.05): the buyer pays it to the treasury in the SAME
//                          transaction as the escrow payment (plain USDC transfer, not part of the escrow). 0 = off.
//   SIDES_MAX_ORDER_USDC / SIDES_MAX_OPEN_USDC   optional caps; default 0 = no cap on both apps (Redox 4-dic: free market)
//   SIDES_NETWORK_LABEL    small label in the UI ("Test network" on devnet, nothing on mainnet by default)
//   SIDES_CUSTODY_DOMAIN   4-dic · receiving domain for main-event tickets ("General Admission"): every listing gets its own
//                          alias t-<code>@<domain>. Test app default = custody.dentro.test (a sample domain: nothing arrives
//                          from outside; the "I've sent it" simulator sends a sample email through the real pipeline). Main
//                          app: NO default -> no address is shown, the seller is told Dentro will contact them.
//   SIDES_CUSTODY_INBOUND_SECRET  4-dic · shared secret of the inbound email webhook (/api/custody-inbound/<provider>). With a
//                          domain AND this secret the check is AUTOMATIC (api/_custody.js): the listing goes live when the
//                          ticket email arrives, or waits in "review". Without it (main app today) the manual flow remains.
const MAINNET_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const DEVNET_PROGRAM = "3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH"; // minimal escrow (3-dic); the old 5ZN2… is retired
const DEVNET_USDC = "4fWtuA3Cu2GCezvQXS8ec7BK2VQUs5ikfB638BquRtTn";
const DEVNET_TREASURY = "BzuJxxQiaJ9oN1TCPXiKnRovHMP1GnAmP2mo5e6nyEmj"; // USDC token account in the devnet config (3cUV…)
// Devnet hot keys (public addresses): the main app refuses to sign with them (audit M-6: mainnet keys must be new).
const DEVNET_KEYS = ["CLfufvH4Tj2CWL7Wbzv8x2Q9Ke2Dv7ZjmenPaZfVRDq9", "4xYQi2ntu1d9GyoVG5j6YrnBgziGmJP2ME626CuFjxbF", "84euotsMCZRhYJnWkBPSvvBAQVGJNr2SL3kpbfzNjEjZ", "EGKMP1Gro3zAaAj5PLi1MvzXTjh74QkATyxTAmTBYtwB"];
const env = k => String(process.env[k] == null ? "" : process.env[k]).trim();
const num = (k, d) => { const v = env(k); return v === "" || !isFinite(+v) ? d : +v; };

function net() {
  const main = env("SIDES_NETWORK").toLowerCase() === "mainnet";
  const programId = env("SIDES_PROGRAM_ID") || (main ? "" : DEVNET_PROGRAM);
  const helius = env("HELIUS_API_KEY");
  let rpc = env("SIDES_RPC");
  if (!rpc) rpc = main ? (helius ? "https://mainnet.helius-rpc.com/?api-key=" + encodeURIComponent(helius) : "") : (env("SIDES_DEVNET_RPC") || "https://api.devnet.solana.com");
  if (main && /devnet|testnet/i.test(rpc)) rpc = ""; // never a devnet RPC behind the main app
  return {
    network: main ? "mainnet" : "devnet", main, test: !main,
    programId, escrow: !!programId && !!rpc && env("SIDES_ESCROW_ENABLED") !== "0",
    rpc, usdcMint: env("SIDES_USDC_MINT") || (main ? MAINNET_USDC : DEVNET_USDC), treasury: env("SIDES_TREASURY") || (main ? "" : DEVNET_TREASURY),
    networkFee: Math.round(Math.min(1, Math.max(0, num("SIDES_NETWORK_FEE_USDC", 0.05))) * 100) / 100, // whole cents, 0..1 USDC
    faucet: !main, // the main app never mints anything
    label: process.env.SIDES_NETWORK_LABEL != null ? env("SIDES_NETWORK_LABEL") : (main ? "" : "Test network"),
    cluster: main ? "" : "devnet",
    maxOrder: num("SIDES_MAX_ORDER_USDC", 0), maxOpen: num("SIDES_MAX_OPEN_USDC", 0), // 4-dic Redox: free market, 0 = no cap (both apps)
    custodyDomain: custodyDomain(main),
    custodySim: !main, // test app only: "I've sent it" -> sample transfer email through the real custody pipeline
    custodyAuto: !!custodyDomain(main) && (!main || env("SIDES_CUSTODY_INBOUND_SECRET").length >= 24), // automatic custody check
    sampleQr: !main,   // test app only: "Use a sample QR" for side events (api/listings.js ?sample_qr=1)
  };
}
function custodyDomain(main) {
  const d = (env("SIDES_CUSTODY_DOMAIN") || (main ? "" : "custody.dentro.test")).toLowerCase();
  return /^(?=.{4,100}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d) ? d : "";
}
// Custody email of one main-event listing: a unique alias per listing (first 12 hex of its uuid), or null if no domain.
function custodyEmail(listingId, n) {
  const d = (n || net()).custodyDomain, h = String(listingId || "").replace(/-/g, "").toLowerCase().slice(0, 12);
  return d && /^[0-9a-f]{12}$/.test(h) ? "t-" + h + "@" + d : null;
}
// What the browser may know (no keys, no RPC URL).
function publicNet() {
  const n = net();
  return { network: n.network, escrow: n.escrow, program_id: n.escrow ? n.programId : null, usdc_mint: n.usdcMint || null,
    faucet: n.faucet, label: n.label, cluster: n.cluster, max_order: n.maxOrder,
    // the wallet guard (privy-login/src/txguard.js) only signs a token transfer if it is exactly this charge to this account
    network_fee: n.networkFee, treasury: n.escrow && n.treasury ? n.treasury : null,
    custody_domain: n.custodyDomain || null, custody_sim: n.custodySim, custody_auto: n.custodyAuto, sample_qr: n.sampleQr };
}
module.exports = { net, publicNet, custodyEmail, MAINNET_USDC, DEVNET_PROGRAM, DEVNET_USDC, DEVNET_TREASURY, DEVNET_KEYS };
