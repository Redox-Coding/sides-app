#!/usr/bin/env node
// 23-dic · the MAIN app (real money) as a signed-out visitor sees it on launch day, with no real listing yet: no made-up events,
// listings or sales, no test-network wording, nothing broken or wider than the screen. Real Chromium, web/ served locally with the
// main app's own /api/config (api/_net.js), the rest of /api/* stubbed. No network, no secrets. SHOTS=<dir> keeps the screenshots.
const http = require("http"), fs = require("fs"), path = require("path");
for (const k of Object.keys(process.env)) if (/^(SIDES_|HELIUS)/.test(k)) delete process.env[k];
const pw = require(process.env.PLAYWRIGHT_PATH || "playwright"), C = require("../api/_catalog");
process.env.SIDES_NETWORK = "mainnet"; process.env.SIDES_LUMA_ONLY = "1";
const cfg = Object.assign(require("../api/_net").publicNet(), { escrow: true }), WEB = path.join(__dirname, "../web"), SHOTS = process.env.SHOTS;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const FAKE = [...C.SAMPLE_SIDES].map(k => { const [e, s] = k.split(":"); return C.EVENTS[e].sides[s]; }).concat("mia.sol", "tomeh");
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split("?")[0]);
  if (u === "/api/config") { r.setHeader("content-type", "text/javascript"); return r.end("window.SIDES_NET=Object.freeze(" + JSON.stringify(cfg) + ");"); }
  if (u.startsWith("/api/")) { r.setHeader("content-type", "application/json"); return r.end(u === "/api/listings" ? '{"ok":true,"listings":[],"activity":[]}' : '{"ok":true}'); }
  const f = path.normalize(path.join(WEB, u === "/" ? "index.html" : u)); if (!f.startsWith(WEB)) { r.statusCode = 403; return r.end(); }
  fs.readFile(f, (e, b) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader("content-type", MIME[path.extname(f)] || "application/octet-stream"); r.end(b); });
});
(async () => {
  await new Promise(ok => srv.listen(0, "127.0.0.1", ok)); const base = "http://127.0.0.1:" + srv.address().port, bad = []; let seen = 0;
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const b = await pw.chromium.launch({ headless: true, executablePath: process.env.CHROME || undefined, args: ["--no-proxy-server", "--disable-dev-shm-usage"] });
  try {
    for (const width of [390, 1280]) for (const link of ["", "?e=ethdenver27"]) {
      const cx = await b.newContext({ viewport: { width, height: 844 }, serviceWorkers: "block" }), p = await cx.newPage(), at = h => width + " " + (link || "/") + h;
      let h = ""; p.on("pageerror", e => bad.push(at(h) + " · error: " + e.message));
      await p.addInitScript(() => { localStorage.setItem("sides_onb", "1"); localStorage.setItem("sides_inst", "yes"); });
      await p.goto(base + "/" + link, { waitUntil: "domcontentloaded" }); await p.waitForTimeout(1500);
      for (h of ["#market", "#map", "#sell", "#orders", "#chats"]) {
        await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(600);
        const r = await p.evaluate(names => { const html = document.body.innerHTML, t = document.body.innerText, w = /.{0,40}(\bsample\b|demo side|devnet|test USDC|test network|test money|test app).{0,40}/i.exec(t);
          return { logo: ((document.querySelector(".logo .demo-b") || {}).textContent || "").trim(), fake: names.filter(n => html.includes(n.replace("&", "&amp;")) || t.includes(n)), word: w && w[0], arts: document.querySelectorAll("article[data-lst]").length, over: document.documentElement.scrollWidth - innerWidth, len: t.trim().length, badge: (document.querySelector(".logo .demo-b") || {}).textContent }; }, FAKE);
        seen++; console.log(at(h), JSON.stringify(r));
        if (SHOTS) await p.screenshot({ path: path.join(SHOTS, width + (link ? "-link" : "") + "-" + h.slice(1) + ".png") });
        if (r.fake.length) bad.push(at(h) + " · made-up: " + r.fake.join(", "));
        if (r.word) bad.push(at(h) + " · test wording: " + r.word);
        if (r.logo !== "Beta") bad.push(at(h) + " · the logo says " + r.logo);
        if (r.arts) bad.push(at(h) + " · " + r.arts + " demo listings");
        if (r.over > 0) bad.push(at(h) + " · " + r.over + " px wider than the screen");
        if (r.len < 60) bad.push(at(h) + " · empty screen");
      }
      await cx.close();
    }
  } finally { await b.close(); srv.close(); }
  if (bad.length) { console.error("FAIL\n" + bad.join("\n")); process.exit(1); }
  console.log("ok · main app, " + seen + " screens without made-up data");
})().catch(e => { console.error(e); process.exit(1); });
