// Helper of pruebas_devnet_escrow.cjs: devnet connection (Helius key from ~/.config/chain-detective/helius-dev.env if present)
// and key loading from ~/.config/chain-detective/sides (files 600, never printed). NODE_PATH must contain @solana/web3.js + spl-token.
const W = require("@solana/web3.js"), spl = require("@solana/spl-token"), fs = require("fs"), crypto = require("crypto");
const K = process.env.HOME + "/.config/chain-detective/sides/";
const ld = n => W.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(K + n))));
let HK = ""; try { HK = (fs.readFileSync(process.env.HOME + "/.config/chain-detective/helius-dev.env", "utf8").match(/HELIUS_DEV_API_KEY=['"]?([^'"\s]+)/) || [])[1] || ""; } catch (_) {}
const RPC = process.env.SIDES_DEVNET_RPC || (HK ? "https://devnet.helius-rpc.com/?api-key=" + HK : "https://api.devnet.solana.com");
const c = new W.Connection(RPC, "confirmed");
const disc = n => crypto.createHash("sha256").update("global:" + n).digest().subarray(0, 8);
module.exports = { W, spl, fs, crypto, K, ld, c, RPC, disc };
