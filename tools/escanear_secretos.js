// Scans every file git would commit (tracked + untracked, not ignored) for the real secret values (never prints them)
// plus generic secret patterns (private keys, 64-byte keypair arrays, JWT-looking service keys, API key assignments).
// Usage: node tools/escanear_secretos.js [dir]   (default: current repo; exit 1 if any hit)
const fs = require("fs"), cp = require("child_process"), path = require("path"), HOME = process.env.HOME;
// Secrets dir: SIDES_KEYS_DIR (default ~/.config/chain-detective/sides). Missing dir/files are skipped; the repo .env is always checked.
const KD = (process.env.SIDES_KEYS_DIR || HOME + "/.config/chain-detective/sides").replace(/\/?$/, "/"), S = [];
const envFiles = [path.join(__dirname, "..", ".env"), KD + "supabase.env", KD + "privy.env", HOME + "/.config/chain-detective/helius-dev.env", HOME + "/.config/chain-detective/helius.env", HOME + "/.config/chain-detective/coingecko.env"];
for (const f of envFiles) { let t; try { t = fs.readFileSync(f, "utf8"); } catch (_) { continue; }
  for (const l of t.split("\n")) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()); if (m && !/URL|APP_ID|PROJECT_REF|EMAIL/.test(m[1]) && m[2].replace(/^"|"$/g, "").length > 8) S.push([path.basename(f) + ":" + m[1], m[2].replace(/^"|"$/g, "")]); } }
for (const f of (fs.existsSync(KD) ? fs.readdirSync(KD) : []).filter(f => f.endsWith(".json") && !/mint/.test(f))) { const a = JSON.parse(fs.readFileSync(KD + f)); if (Array.isArray(a)) S.push([f, a.slice(0, 10).join(","), Buffer.from(a).toString("base64").slice(0, 40), (() => { try { return require("bs58").encode(Buffer.from(a)).slice(0, 40); } catch (_) { return ""; } })()]); }
const PATTERNS = [["private_key_block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ["keypair_array_64", /\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/],
  ["supabase_service_jwt", /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{20,}/],
  ["api_key_assignment", /\b(?:COINGECKO_API_KEY|HELIUS_API_KEY|PRIVY_APP_SECRET|SUPABASE_SERVICE_ROLE_KEY|SIDES_OPERATOR_KEY|SIDES_ARBITER_KEY|SIDES_FAUCET_KEY|SIDES_SWAP_SECRET|JUPITER_API_KEY)[ \t]*=[ \t]*["']?[A-Za-z0-9_\-\[]{12,}/],
  ["github_token", /\bgh[pousr]_[A-Za-z0-9]{30,}/], ["helius_url_key", /helius-rpc\.com\/\?api-key=[0-9a-f-]{20,}/]];
const dir = path.resolve(process.argv[2] || ".");
const files = cp.execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8", cwd: dir }).split("\n").filter(Boolean);
const hits = [];
for (const f of files) { let t; try { t = fs.readFileSync(path.join(dir, f), "latin1"); } catch (_) { continue; }
  for (const [k, ...vs] of S) if (vs.some(v => v && v.length > 8 && t.includes(v))) hits.push(f + ":" + k);
  for (const [k, re] of PATTERNS) if (re.test(t)) hits.push(f + ":" + k); }
console.log(JSON.stringify({ dir, files: files.length, secrets_checked: S.length, patterns: PATTERNS.length, hits }));
process.exit(hits.length ? 1 : 0);
