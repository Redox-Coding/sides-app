// Network of THIS deployment (decision 3-dic: two separate apps, never a switch inside one app).
//   Test app  (Vercel project sides-preview): SIDES_NETWORK unset or "devnet" -> Solana devnet, test USDC, faucet.
//   Main app  (Vercel project sides-app):     SIDES_NETWORK=mainnet        -> Solana mainnet, real USDC, no faucet.
// Everything comes from the Vercel project's env vars; the defaults are exactly today's test app.
//   SIDES_NETWORK          devnet | mainnet
//   SIDES_PROGRAM_ID       escrow program. devnet default 3cUV… (minimal escrow, 3-dic); mainnet has NO default: while it is empty the main app
//                          shows "Coming soon" and refuses every escrow call (no route to devnet).
//                          22-dic: a mainnet id only works if it is also in MAINNET_PROGRAMS below (#103).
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
//   SIDES_CUSTODY_ADDRESS_MODE  4-dic · "domain" (default: t-<code>@SIDES_CUSTODY_DOMAIN, needs our own receiving domain) or
//                          "plus": ONE free mailbox with plus-addressing, <local>+t-<code>@<mailbox domain> (e.g. a dedicated
//                          Gmail; tools/leer_buzon_custodia.py reads it and posts each email raw to the webhook). 0 € option.
//   SIDES_CUSTODY_MAILBOX  4-dic · the mailbox of the "plus" mode (local@domain, no "+"). A reserved domain (example.com, .test,
//                          .example, .invalid) is a SAMPLE mailbox: the app shows the address but marks it as a sample.
const MAINNET_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const DEVNET_PROGRAM = "3cUVpJ7ArvAA6EuaLeT3mbeZcbrxecopTNFwykHZXrZH"; // minimal escrow (3-dic); the old 5ZN2… is retired
// 22-dic (#103): the ONLY escrow programs the main app may use with real money. Empty = no real money, whatever the Vercel variables
// say. Adding one is a pull request both sides approve, after the frozen binary is reviewed and its hash checked on-chain. The
// wallet guard has the same list (privy-login/src/txguard.js, MAINNET_ESCROWS); tools/probar_guarda_mainnet.js keeps them equal.
const MAINNET_PROGRAMS = [];
// Hosts of the test app's Vercel project: SIDES_NETWORK=mainnet set there by mistake can't turn it into a real-money app.
const TEST_HOSTS = ["sides-preview.vercel.app", "dentro.cloud", "www.dentro.cloud"];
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
  const mainOk = !main || (MAINNET_PROGRAMS.includes(programId) && !TEST_HOSTS.includes(env("VERCEL_PROJECT_PRODUCTION_URL").toLowerCase()));
  const escrow = !!programId && !!rpc && mainOk && env("SIDES_ESCROW_ENABLED") !== "0", inbox = env("SIDES_INBOX") === "1";
  return {
    network: main ? "mainnet" : "devnet", main, test: !main,
    programId, escrow,
    rpc, usdcMint: env("SIDES_USDC_MINT") || (main ? MAINNET_USDC : DEVNET_USDC), treasury: env("SIDES_TREASURY") || (main ? "" : DEVNET_TREASURY),
    networkFee: Math.round(Math.min(1, Math.max(0, num("SIDES_NETWORK_FEE_USDC", 0.05))) * 100) / 100, // whole cents, 0..1 USDC
    faucet: !main, // the main app never mints anything
    label: process.env.SIDES_NETWORK_LABEL != null ? env("SIDES_NETWORK_LABEL") : (main ? "" : "Test network"),
    cluster: main ? "" : "devnet",
    maxOrder: num("SIDES_MAX_ORDER_USDC", 0), maxOpen: num("SIDES_MAX_OPEN_USDC", 0), // 4-dic Redox: free market, 0 = no cap (both apps)
    custodyDomain: custodyDomain(main), custodyMode: custodyMode(), custodyMailbox: custodyMailbox(),
    custodySample: custodySample(main), // the receiving address is a sample (reserved domain): nothing really arrives
    // 5-dic (Redox): only events that work with Luma (catalog LUMA_MAIN / LUMA, or a Luma link the seller pastes). Opt-in per
    // app: SIDES_LUMA_ONLY=1 (test app). Off = the behaviour before (main app untouched).
    lumaOnly: env("SIDES_LUMA_ONLY") === "1",
    custodySim: !main, // test app only: "I've sent it" -> sample transfer email through the real custody pipeline
    custodyAuto: !!custodyDomain(main) && (!main || env("SIDES_CUSTODY_INBOUND_SECRET").length >= 24), // automatic custody check
    sampleQr: !main,   // test app only: "Use a sample QR" for side events (api/listings.js ?sample_qr=1)
    // 5-dic (Redox): optional seller collateral (api/_collateral.js). Opt-in per app: SIDES_COLLATERAL=1 (test app; needs the
    // escrow build with post_bond/lock_bond, devnet 3cUV… since 5-dic). 5-dic 22:00 (Redox): the buyer gets 50 % of it when Dentro
    // refunds them in full (partial refunds pro rata) and it is 5 USDC .. the listing price. The program enforces both (post_bond
    // only accepts 5000 bps and >= 5 USDC; the buyer's part is computed on at most the order price), so they are constants here.
    collateral: env("SIDES_COLLATERAL") === "1",
    collateralToBuyerBps: 5000,
    collateralMin: 5,
    // 6-dic (Redox): floating "Feedback" button + screenshot (web/feedback.js, api/_feedback.js). Opt-in per app: SIDES_FEEDBACK=1
    // (test app). The main app never shows it.
    feedback: env("SIDES_FEEDBACK") === "1",
    // 6-dic (Redox): in-app notifications (bell) + offers (api/_inbox.js, schema_v20_inbox.sql, test DB only). Opt-in per app:
    // SIDES_INBOX=1 (test app). Off = no bell, no offers, no notification writes (main app untouched).
    inbox,
    // 22-dic (Redox): offers are in the mainnet contract but the main app starts with them off: SIDES_OFFERS=1 switches them on there.
    // Test app: on with the inbox, SIDES_OFFERS=0 switches them off. Off = no new offers; the pending ones still settle and refund.
    offers: escrow && inbox && (main ? env("SIDES_OFFERS") === "1" : env("SIDES_OFFERS") !== "0"),
    guide: !main, // 6-dic: Profile › Test guide (web/guide.js), test app only
  };
}
const DOMAIN_RE = /^(?=.{4,100}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const custodyMode = () => env("SIDES_CUSTODY_ADDRESS_MODE").toLowerCase() === "plus" ? "plus" : "domain";
// "plus" mode mailbox: local part of letters/digits/dots/-/_ (no "+"), valid domain; anything else = no mailbox (no address)
function custodyMailbox() {
  if (custodyMode() !== "plus") return "";
  const m = /^([a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?)@(.+)$/.exec(env("SIDES_CUSTODY_MAILBOX").toLowerCase());
  return m && DOMAIN_RE.test(m[2]) && !/\.\./.test(m[1]) ? m[1] + "@" + m[2] : "";
}
// Receiving domain (the mailbox's domain in "plus" mode). Test app default (domain mode) = custody.dentro.test (sample).
function custodyDomain(main) {
  if (custodyMode() === "plus") return custodyMailbox().split("@")[1] || "";
  const d = (env("SIDES_CUSTODY_DOMAIN") || (main ? "" : "custody.dentro.test")).toLowerCase();
  return DOMAIN_RE.test(d) ? d : "";
}
const RESERVED = /(^|\.)(example\.(com|net|org)|test|example|invalid|localhost)$/;
const custodySample = main => { const d = custodyDomain(main); return !!d && RESERVED.test(d); };
// Custody email of one main-event listing: a unique alias per listing (first 12 hex of its uuid), or null if no address.
//   domain mode: t-<code>@<domain> · plus mode: <local>+t-<code>@<mailbox domain>
function custodyEmail(listingId, n) {
  n = n || net();
  const d = n.custodyDomain, h = String(listingId || "").replace(/-/g, "").toLowerCase().slice(0, 12);
  if (!d || !/^[0-9a-f]{12}$/.test(h)) return null;
  if (n.custodyMode === "plus") return n.custodyMailbox ? n.custodyMailbox.split("@")[0] + "+t-" + h + "@" + d : null;
  return "t-" + h + "@" + d;
}
// What the browser may know (no keys, no RPC URL).
function publicNet() {
  const n = net();
  return { network: n.network, escrow: n.escrow, program_id: n.escrow ? n.programId : null, usdc_mint: n.usdcMint || null,
    faucet: n.faucet, label: n.label, cluster: n.cluster, max_order: n.maxOrder,
    // the wallet guard (privy-login/src/txguard.js) only signs a token transfer if it is exactly this charge to this account
    network_fee: n.networkFee, treasury: n.escrow && n.treasury ? n.treasury : null,
    custody_domain: n.custodyDomain || null, custody_mode: n.custodyMode, custody_mailbox: n.custodyMailbox || null, custody_sample: n.custodySample, custody_sim: n.custodySim, custody_auto: n.custodyAuto, sample_qr: n.sampleQr, luma_only: n.lumaOnly,
    collateral: n.collateral && n.escrow, collateral_to_buyer_pct: n.collateralToBuyerBps / 100, collateral_min: n.collateralMin,
    feedback: n.feedback,
    inbox: n.inbox, offers: n.offers, guide: n.guide };
}
module.exports = { net, publicNet, custodyEmail, MAINNET_PROGRAMS, TEST_HOSTS, MAINNET_USDC, DEVNET_PROGRAM, DEVNET_USDC, DEVNET_TREASURY, DEVNET_KEYS };
