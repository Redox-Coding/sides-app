// Local dev/test server: static web/ + Vercel-style /api/* handlers (same code as production).
// Env: reads ~/.config/chain-detective/sides/{supabase,privy}.env and the devnet keys into process.env
// (never printed). TEST_VERIFICATION_KEY_FILE (optional): PEM public key used instead of Privy's JWKS, so tests
// can mint their own tokens. Usage: PORT=8790 node tools/dev_server.js
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), WEB = path.join(ROOT, "web"), KD = process.env.SIDES_KEYS_DIR || path.join(process.env.HOME, ".config/chain-detective/sides");
const loadEnv = file => { try { for (const line of fs.readFileSync(file, "utf8").split("\n")) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim()); if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/\s+#.*$/, "").replace(/^"|"$/g, ""); } } catch (_) {} };
loadEnv(path.join(ROOT, ".env")); // public repo: put your values in .env (see .env.example)
for (const f of ["supabase.env", "privy.env"]) loadEnv(path.join(KD, f));
const kf = { SIDES_OPERATOR_KEY: "devnet-operator.json", SIDES_ARBITER_KEY: "devnet-arbiter.json", SIDES_FAUCET_KEY: "devnet-faucet.json" };
for (const [k, f] of Object.entries(kf)) if (!process.env[k]) try { process.env[k] = fs.readFileSync(path.join(KD, f), "utf8").trim(); } catch (_) {}
// v12: Helius (mainnet reads for "Pay with any token") and, only if SIDES_DEV_CG_KEY=1, the local CoinGecko key
try { for (const line of fs.readFileSync(path.join(process.env.HOME, ".config/chain-detective/helius-dev.env"), "utf8").split("\n")) { const m = /^HELIUS_DEV_API_KEY=(.*)$/.exec(line.trim()); if (m && !process.env.HELIUS_API_KEY) process.env.HELIUS_API_KEY = m[1].replace(/^"|"$/g, ""); } } catch (_) {}
if (process.env.SIDES_DEV_CG_KEY === "1") try { for (const line of fs.readFileSync(path.join(process.env.HOME, ".config/chain-detective/coingecko.env"), "utf8").split("\n")) { const m = /^COINGECKO_API_KEY=(.*)$/.exec(line.trim()); if (m && !process.env.COINGECKO_API_KEY) { process.env.COINGECKO_API_KEY = m[1].replace(/^"|"$/g, ""); process.env.COINGECKO_PLAN = process.env.COINGECKO_PLAN || "demo"; } } } catch (_) {}
if (process.env.TEST_VERIFICATION_KEY_FILE) process.env.PRIVY_VERIFICATION_KEY = fs.readFileSync(process.env.TEST_VERIFICATION_KEY_FILE, "utf8");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
http.createServer(async (req, res) => {
  let U = new URL(req.url, "http://x");
  // vercel.json rewrites into /api (e.g. /api/config -> /api/health?config=1), so local tests hit the same handler
  // (":name" segments supported, e.g. /api/custody-inbound/:provider -> /api/listings?custody_inbound=:provider)
  let prm = null;
  const rw = (vercel.rewrites || []).find(r => { if (!r.destination.startsWith("/api/")) return false; const re = new RegExp("^" + r.source.replace(/:([a-z]+)/g, "(?<$1>[^/]+)") + "$"); const m = re.exec(U.pathname); if (m) prm = m.groups || {}; return !!m; });
  if (rw) { const D = new URL(rw.destination.replace(/:([a-z]+)/g, (_, k) => encodeURIComponent((prm || {})[k] || "")), "http://x"); for (const [k, v] of U.searchParams) D.searchParams.set(k, v); U = D; req.url = D.pathname + D.search; }
  const u = { pathname: U.pathname, query: Object.fromEntries(U.searchParams) };
  for (const h of vercel.headers || []) if (h.source === "/(.*)" || h.source === u.pathname || (h.source === "/(app|real|pay|config).js" && /^\/(app|real|pay|config)\.js$/.test(u.pathname))) for (const x of h.headers) if (!/Strict-Transport/.test(x.key)) res.setHeader(x.key, x.key === "Content-Security-Policy" ? x.value.replace(/; upgrade-insecure-requests/, "") : x.value);
  if (u.pathname.startsWith("/api/")) {
    const name = u.pathname.slice(5).replace(/\/$/, "");
    if (!/^[a-z]+$/.test(name) || !fs.existsSync(path.join(ROOT, "api", name + ".js"))) { res.statusCode = 404; return res.end("not found"); }
    const chunks = []; for await (const c of req) chunks.push(c);
    const rawBuf = Buffer.concat(chunks), raw = rawBuf.toString("utf8");
    req.query = u.query; req.body = raw;
    // like Vercel: octet-stream arrives as a Buffer, multipart is left unparsed (the handler reads the bytes)
    if (/application\/octet-stream|multipart\/form-data/.test(req.headers["content-type"] || "")) req.body = rawBuf;
    else if (/application\/x-www-form-urlencoded/.test(req.headers["content-type"] || "")) req.body = Object.fromEntries(new URLSearchParams(raw));
    if ((req.headers["content-type"] || "").includes("application/json")) { try { req.body = JSON.parse(raw || "null"); } catch (_) { res.statusCode = 400; return res.end('{"error":"invalid_json"}'); } }
    try { await require(path.join(ROOT, "api", name + ".js"))(req, res); } catch (e) { console.error(e); if (!res.headersSent) { res.statusCode = 500; res.end("{}"); } }
    return;
  }
  let p = path.normalize(path.join(WEB, decodeURIComponent(u.pathname === "/" ? "/index.html" : u.pathname)));
  if (!p.startsWith(WEB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; return res.end("not found"); }
  res.setHeader("content-type", TYPES[path.extname(p)] || "application/octet-stream");
  fs.createReadStream(p).pipe(res);
}).listen(+process.env.PORT || 18795, "127.0.0.1", () => console.log("sides dev server on http://127.0.0.1:" + (+process.env.PORT || 18795)));
