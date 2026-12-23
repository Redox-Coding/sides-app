// Offline test of issue #103 (22-dic-2026): the wallet guard has its own approved list, equal to the API's (api/_net.js); offers switch.
// Usage: node tools/probar_guarda_mainnet.js
const path = require("path"), KEYS = ["SIDES_NETWORK", "SIDES_PROGRAM_ID", "SIDES_RPC", "SIDES_ESCROW_ENABLED", "SIDES_INBOX", "SIDES_OFFERS"];
const N = require("../api/_net"), FAKE = "D6xpwqfm3hgZ6ZKNy5BqiLN4Co4LACB5bPYZcvtEKFk5", MAIN = { SIDES_NETWORK: "mainnet", SIDES_RPC: "https://x", SIDES_PROGRAM_ID: FAKE };
const net = e => { for (const k of KEYS) delete process.env[k]; Object.assign(process.env, e); return N.net(); };
let fail = 0; const t = (n, ok) => { if (!ok) fail++; console.log((ok ? "PASS " : "FAIL ") + n); };
(async () => {
  const G = await import(path.join(__dirname, "../privy-login/src/txguard.js"));
  t("API and wallet guard have the same mainnet list", JSON.stringify(N.APPROVED_MAINNET_PROGRAMS) === JSON.stringify(G.MAINNET_ESCROWS));
  t("the devnet escrow is never on it", !N.APPROVED_MAINNET_PROGRAMS.includes(N.DEVNET_PROGRAM));
  const real = N.APPROVED_MAINNET_PROGRAMS; N.APPROVED_MAINNET_PROGRAMS = [];
  t("variables alone don't switch real money on", net(MAIN).escrow === false && N.publicNet().program_id === null);
  t("test app works as always", net({}).escrow === true && net({ SIDES_INBOX: "1" }).offers === true && net({ SIDES_INBOX: "1", SIDES_OFFERS: "0" }).offers === false);
  N.APPROVED_MAINNET_PROGRAMS = [FAKE];
  t("listed program: on", net(MAIN).escrow === true); t("another program: off", net(Object.assign({}, MAIN, { SIDES_PROGRAM_ID: N.DEVNET_PROGRAM })).escrow === false);
  t("SIDES_ESCROW_ENABLED=0 still stops it", net(Object.assign({ SIDES_ESCROW_ENABLED: "0" }, MAIN)).escrow === false);
  t("main app: offers off until SIDES_OFFERS=1", net(Object.assign({ SIDES_INBOX: "1" }, MAIN)).offers === false && net(Object.assign({ SIDES_INBOX: "1", SIDES_OFFERS: "1" }, MAIN)).offers === true);
  const W = require("@solana/web3.js"), k = W.Keypair.generate().publicKey, tx = new W.Transaction({ feePayer: k, recentBlockhash: "11111111111111111111111111111111" });
  tx.add(new W.TransactionInstruction({ programId: new W.PublicKey(FAKE), keys: [], data: require("crypto").createHash("sha256").update("global:open_dispute").digest().subarray(0, 8) })); const raw = new Uint8Array(tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
  const signs = () => { try { G.assertAllowed(raw, "solana:mainnet", null); return true; } catch (_) { return false; } };
  global.window = { SIDES_NET: { network: "mainnet", escrow: true, program_id: FAKE } };
  G.MAINNET_ESCROWS.splice(0);
  t("wallet: a program only named by the API is refused", signs() === false); G.MAINNET_ESCROWS.push(FAKE); t("wallet: a listed one signs", signs() === true);
  window.SIDES_NET.program_id = null; t("wallet: listed but not the app's program is refused", signs() === false);
  N.APPROVED_MAINNET_PROGRAMS = real; G.MAINNET_ESCROWS.pop();
  console.log(fail ? fail + " FAILED" : "all OK"); process.exit(fail ? 1 : 0);
})();
