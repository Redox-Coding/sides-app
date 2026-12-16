// 200 % zoom on phones (#717): with the browser zoom or "larger text" at 200 %, an iPhone 13 is 195 CSS px wide
// and a Pixel 7 206 px. Sign in/Account and the last bottom tab used to be off-screen and every screen scrolled
// sideways. This opens every tab (plus a ticket) signed out and with a simulated session, and fails if the page
// scrolls sideways or a visible button, link, field, tab or heading sticks out of the screen. Plain 320 px too.
// Offline: serves web/ locally, /api/* is stubbed (no network, no secrets). Needs playwright (PLAYWRIGHT_PATH or
// require("playwright")) and its Chromium (CHROME=/path/to/chrome to use another one).
const http = require("http");
const fs = require("fs");
const path = require("path");

function playwright() {
  for (const r of [process.env.PLAYWRIGHT_PATH, "playwright", "playwright-core"].filter(Boolean)) { try { return require(r); } catch (_) {} }
  return null;
}

const WEB = path.join(__dirname, "..", "web");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".json": "application/json" };
const ROUTES = ["#market", "#sell", "#orders", "#chats", "#map", "#u", "#guide", "#feedback", "CARD"];
const ME = { id: "p1", privy_did: "did:privy:zoom", solana_address: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", display_name: "Tester", created_at: "2026-12-01T00:00:00Z" };
// what /api/social?profile= sends for a profile (name, since and ups/downs/sales), merged into the stubbed rows
const PROFILE = Object.assign({ name: "Tester", since: ME.created_at, u: 0, d: 0, sales: 0 }, ME);

function serve() {
  return new Promise(ok => {
    const s = http.createServer((q, r) => {
      if (q.url.startsWith("/api/config")) {
        r.setHeader("content-type", "text/javascript");
        r.end('window.SIDES_NET=Object.freeze({network:"devnet",escrow:true,faucet:true,label:"Test network",cluster:"devnet",network_fee:0.05,collateral:true,inbox:true,guide:true,feedback:true});');
        return;
      }
      if (q.url.startsWith("/api/")) { r.statusCode = 404; r.setHeader("content-type", "application/json"); r.end("{}"); return; }
      const u = decodeURIComponent(q.url.split("?")[0]);
      const f = path.normalize(path.join(WEB, u === "/" ? "index.html" : u));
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

// Runs in the page: sideways scroll of the document and visible controls outside [0, width].
function measure() {
  const W = document.documentElement.clientWidth, sw = document.documentElement.scrollWidth, out = [];
  for (const el of document.querySelectorAll("button,a,input,select,textarea,[role=button],h1,h2,h3,label,.tab,nav *")) {
    if (!el.getClientRects().length || el.classList.contains("skiplink") || getComputedStyle(el).visibility === "hidden") continue;
    let p = el.parentElement, inScroll = false; // rows that scroll on purpose (chips, tabs) may hold items off-screen
    while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll") { inScroll = true; break; } p = p.parentElement; }
    if (inScroll) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) continue;
    if (b.right > W + 1 || b.left < -1) out.push((el.id ? "#" + el.id : el.tagName.toLowerCase() + "." + [...el.classList].slice(0, 2).join(".")) + " «" + (el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 24) + "» " + Math.round(b.left) + ".." + Math.round(b.right));
  }
  // the culprit when the page scrolls sideways: text that runs past its box (a long word, nowrap) or past the screen
  const txt = [];
  if (sw > W + 1) {
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = tw.nextNode());) {
      const e = n.parentElement;
      if (!n.textContent.trim() || !e || e.closest(".tabbar,.vh,.skiplink")) continue;
      let p = e, inScroll = false; // text inside a row that scrolls on purpose (event chips) doesn't widen the page
      while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o !== "visible") { inScroll = true; break; } p = p.parentElement; }
      if (inScroll) continue;
      const rg = document.createRange(); rg.selectNodeContents(n); const r = rg.getBoundingClientRect();
      if (r.width && r.right > W + 0.5) txt.push("text «" + n.textContent.trim().slice(0, 30) + "» in " + (e.id ? "#" + e.id : e.tagName.toLowerCase() + "." + [...e.classList].slice(0, 2).join(".")) + " " + Math.round(r.left) + ".." + Math.round(r.right));
    }
  }
  return { W, sw, out: [...new Set(out)].slice(0, 6), txt: txt.slice(0, 6) };
}

async function run(pw, exe, name, dev, signedIn, port, fails) {
  const browser = await pw.chromium.launch({ headless: true, executablePath: exe, args: ["--no-proxy-server", "--disable-dev-shm-usage"] });
  try {
    const ctx = await browser.newContext({ ...dev, serviceWorkers: "block" });
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", e => errs.push(e.message.slice(0, 120)));
    await page.route(u => u.hostname !== "127.0.0.1", r => r.abort()); // offline: no Privy, map tiles or CDNs
    if (signedIn) {
      // A signed-in session with nothing yet (no tickets, orders or chats): the screens real users see first.
      await page.route(/\/api\/(?!config)/, r => r.request().method() === "GET"
        ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ profile: PROFILE, ratings: [], listings: [], orders: [], items: [], threads: [], messages: [], offers: [], rooms: [] }) })
        : r.fulfill({ status: 401, contentType: "application/json", body: '{"error":"test"}' }));
    }
    await page.addInitScript(() => { localStorage.setItem("sides_onb", "1"); localStorage.setItem("sides_inst", "yes"); });
    await page.goto("http://127.0.0.1:" + port + "/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1200);
    if (signedIn) {
      await page.evaluate(me => {
        window.loadPrivy = async () => ({ getAccessToken: async () => "x", ready: Promise.resolve(), state: () => ({ authenticated: true }) });
        return window.RealUI.enter(me, "embedded");
      }, ME);
      await page.waitForTimeout(1500);
    }
    const who = signedIn ? "signed in" : "signed out";
    for (const route of ROUTES) {
      if (route === "CARD") {
        await page.evaluate(() => { location.hash = "#market"; });
        await page.waitForTimeout(600);
        const card = page.locator("main article[data-lst]").first();
        if (!(await card.count())) { if (!signedIn) fails.push(name + " " + who + ": no ticket in the market to open"); continue; }
        await card.click();
        await page.waitForSelector("#mBody h2", { timeout: 5000 });
      } else {
        await page.evaluate(h => { location.hash = h; }, route);
      }
      await page.waitForTimeout(700);
      const r = await page.evaluate(measure);
      const label = route === "CARD" ? "ticket" : route;
      if (r.sw > r.W + 1) fails.push(name + " " + who + " " + label + ": scrolls sideways (" + r.sw + " px of " + r.W + ")" + (r.txt.length ? " · " + r.txt.join(" · ") : ""));
      if (r.out.length) fails.push(name + " " + who + " " + label + ": off-screen " + r.out.join(" · "));
      if (route === "CARD") await page.keyboard.press("Escape");
    }
    if (errs.length) fails.push(name + " " + who + ": JS error " + errs[0]);
  } finally {
    await browser.close();
  }
}

async function main() {
  const pw = playwright();
  if (!pw) { console.error("playwright not installed"); process.exit(2); }
  const { devices } = pw;
  const zoom = (d, w) => ({ ...d, viewport: { width: w, height: Math.round(d.viewport.height / 2) }, deviceScaleFactor: d.deviceScaleFactor * 2 });
  const DEV = [["iPhone 13 at 200 %", zoom(devices["iPhone 13"], 195)], ["Pixel 7 at 200 %", zoom(devices["Pixel 7"], 206)], ["320 px", { ...devices["iPhone SE"], viewport: { width: 320, height: 568 } }]];
  const srv = await serve();
  const port = srv.address().port;
  const fails = [];
  try {
    for (const [name, dev] of DEV) for (const signedIn of [false, true]) await run(pw, process.env.CHROME || undefined, name, dev, signedIn, port, fails);
  } finally {
    srv.close();
  }
  if (fails.length) { console.error("FAIL\n" + fails.join("\n")); process.exit(1); }
  console.log("ok · " + ROUTES.length + " screens × " + DEV.length + " widths (200 % zoom on iPhone 13 / Pixel 7, 320 px) × signed out / in: no sideways scroll, nothing off-screen");
}

main().catch(e => { console.error(e); process.exit(1); });
