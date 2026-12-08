// A click on a field or button inside an open sheet must not open a listing.
// The sheet used to keep data-lst (the last listing you opened). The page treats
// any click that bubbles up to [data-lst] as "open this listing", so typing a name,
// picking a coin, "Pay with another token", a report reason or an offer price
// replaced the sheet with someone else's listing. This fails if that comes back.
const http = require("http");
const fs = require("fs");
const path = require("path");

function playwright() {
  const roots = [process.env.PLAYWRIGHT_PATH, "/home/molt/.openclaw/workspace/node_modules/playwright", "/home/molt/.openclaw/workspace-onchain/node_modules/playwright"].filter(Boolean);
  for (const r of roots) { try { return require(r); } catch (_) {} }
  try { return require("playwright"); } catch (_) {}
  return null;
}

const WEB = path.join(__dirname, "..", "web");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };

function serve() {
  return new Promise(ok => {
    const s = http.createServer((q, r) => {
      if (q.url.startsWith("/api/config")) {
        r.setHeader("content-type", "text/javascript");
        r.end('window.SIDES_NET=Object.freeze({network:"devnet",escrow:true,faucet:true,label:"Test network",cluster:"devnet",network_fee:0.05,collateral:true,inbox:true,guide:true,feedback:true});');
        return;
      }
      if (q.url.startsWith("/api/")) { r.statusCode = 404; r.end("{}"); return; }
      const u = decodeURIComponent(q.url.split("?")[0]);
      let f = path.normalize(path.join(WEB, u === "/" ? "index.html" : u));
      if (!f.startsWith(WEB)) { r.statusCode = 403; r.end(); return; }
      fs.readFile(f, (e, b) => {
        if (e) { r.statusCode = 404; r.end("missing"); return; }
        r.setHeader("content-type", MIME[path.extname(f)] || "application/octet-stream");
        r.end(b);
      });
    });
    s.listen(0, "127.0.0.1", () => ok(s));
  });
}

async function main() {
  const pw = playwright();
  if (!pw) { console.error("playwright not installed"); process.exit(2); }
  const srv = await serve();
  const port = srv.address().port;
  const exe = process.env.CHROME || ["/home/molt/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome", "/home/molt/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell"].find(f => { try { fs.accessSync(f); return true; } catch (_) { return false; } });
  const browser = await pw.chromium.launch({ headless: true, executablePath: exe, args: ["--no-proxy-server", "--disable-dev-shm-usage"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const fails = [];
  try {
    await page.addInitScript(() => { localStorage.setItem("sides_onb", "1"); localStorage.setItem("sides_inst", "yes"); });
    await page.goto("http://127.0.0.1:" + port + "/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("article[data-lst]", { timeout: 8000 });
    const ids = await page.$$eval("article[data-lst]", els => els.slice(0, 2).map(e => e.getAttribute("data-lst")));
    if (ids.length < 2) throw new Error("need two listings, got " + ids.length);
    await page.locator('article[data-lst="' + ids[0] + '"]').click();
    await page.waitForSelector("#mBody h2");
    const own = (await page.locator("#mBody h2").innerText()).trim();
    // The open listing sheet still carries data-lst. Fields added on top of it must not reopen it.
    await page.evaluate(() => {
      const h = document.querySelector("#mBody h2");
      h.textContent = "MARKER";
      h.insertAdjacentHTML("afterend", '<input id="tIn" aria-label="name"><select id="tSel" aria-label="coin"><option>USD</option><option>EUR</option></select><textarea id="tTa"></textarea><button type="button" id="tBtn">Pay with another token</button><label id="tRs" data-tkr="0">QR rejected at the door</label>');
    });
    for (const sel of ["#tIn", "#tSel", "#tTa", "#tBtn", "#tRs"]) {
      await page.locator(sel).click();
      const h = (await page.locator("#mBody h2").innerText()).trim();
      if (h !== "MARKER") fails.push(sel + " inside the open sheet replaced it with «" + h + "»");
    }
    // A later sheet (offer, report, account) must not inherit the previous listing.
    await page.evaluate(id => {
      showM('<h2>Make an offer</h2><label for="offIn">Your offer</label><input id="offIn" value="10"><select id="sCur"><option>USD</option></select><button type="button" id="sendOffer">Send offer</button>');
      document.getElementById("mBody").dataset.lst = id;
    }, ids[1]);
    for (const sel of ["#offIn", "#sCur", "#sendOffer"]) {
      await page.locator(sel).click();
      const h = (await page.locator("#mBody h2").innerText()).trim();
      if (h !== "Make an offer") fails.push(sel + " opened «" + h + "» instead of staying on the offer");
    }
  } finally {
    await browser.close();
    srv.close();
  }
  if (fails.length) { console.error("FAIL\n" + fails.join("\n")); process.exit(1); }
  console.log("ok · a click on an input, select, textarea or button inside a sheet does not open a listing");
}

main().catch(e => { console.error(e); process.exit(1); });
