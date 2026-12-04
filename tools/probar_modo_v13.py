#!/usr/bin/env python3
"""v13/v14 payment mode of the TEST app, without login (works against production).
Since #139 there is no Test/Real switch: the test app is always Test (Solana devnet, swap is a read-only preview) and the
old localStorage choice (sides_paymode) is ignored. The main app is a separate deploy (always real) and is not tested here.
Usage: python3 tools/probar_modo_v13.py                      -> https://sides-preview.vercel.app (through HTTPS_PROXY if set)
       SIDES_URL=http://127.0.0.1:18794/ python3 tools/probar_modo_v13.py   (local dev server, start it yourself)
Checks (iPhone 390x844): always Test, no mode chip, Test footer, header fits, a stale sides_paymode=real is ignored
(also after reload), no "Switch to Real mode" anywhere, no JS errors, no CSP violations. Also the API: /api/pay?rates
reports mainnet_swap, and build/send without mode are refused.
Nothing is signed, nothing moves. -> referencia/91_modo_*.png + referencia/91_modo_resultado.json"""
import asyncio, json, os, urllib.request
from urllib.parse import urlparse
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT = os.path.join(ROOT, "referencia")
URL = os.environ.get("SIDES_URL", "https://sides-preview.vercel.app/")
if not URL.endswith("/"): URL += "/"
ONLINE = not URL.startswith("http://127.") and not URL.startswith("http://localhost")
R = {"url": URL, "steps": [], "errors": [], "csp": []}
def step(n, ok=True, info=None):
    R["steps"].append({"step": n, "ok": bool(ok), "info": info}); print(("ok  " if ok else "FAIL"), n, "" if info is None else str(info)[:200])
def http(method, path, body=None):
    req = urllib.request.Request(URL.rstrip("/") + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=40) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b"{}")
        except Exception: return e.code, {}
async def main():
    # --- API ---
    s, j = http("GET", "/api/pay?rates=1")
    step("API rates: 200 + mainnet_swap flag reported", s == 200 and isinstance(j.get("mainnet_swap"), bool), {"s": s, "mainnet_swap": j.get("mainnet_swap"), "max": j.get("max_swap_usd")})
    s, j = http("POST", "/api/pay", {"action": "build", "mint": "So11111111111111111111111111111111111111112", "usdc": 5})
    step("API build without mode (Test mode client) -> 403 real_mode_required", s == 403 and j.get("error") == "real_mode_required", {"s": s, "j": j})
    s, j = http("POST", "/api/pay", {"action": "build", "mode": "real", "mint": "So11111111111111111111111111111111111111112", "usdc": 5})
    step("API build in Real mode without login -> 401 (never builds anonymously)", s == 401, {"s": s, "e": j.get("error")})
    s, j = http("POST", "/api/pay", {"action": "send", "tx": "AAAA", "ticket": "x"})
    step("API send without mode -> 403", s == 403 and j.get("error") == "real_mode_required", {"s": s, "e": j.get("error")})
    # --- UI ---
    async with async_playwright() as p:
        args = ["--no-sandbox"] + (["--ignore-certificate-errors"] if ONLINE else ["--no-proxy-server"]); proxy = None
        if ONLINE and os.environ.get("HTTPS_PROXY"):
            u = urlparse(os.environ["HTTPS_PROXY"]); proxy = {"server": f"http://{u.hostname}:{u.port}", "username": u.username or "", "password": u.password or ""}
        b = await p.chromium.launch(args=args, proxy=proxy)
        c = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, ignore_https_errors=ONLINE, service_workers="block")
        await c.add_init_script("if(!sessionStorage.getItem('t13')){sessionStorage.setItem('t13','1');localStorage.setItem('sides_onb','1');localStorage.setItem('sides_visits','1');localStorage.removeItem('sides_paymode');localStorage.removeItem('sides_paymode_ok')}")
        pg = await c.new_page()
        pg.on("pageerror", lambda e: R["errors"].append(str(e)[:200]))
        pg.on("console", lambda m: (R["csp"].append(m.text[:200]) if ("Content Security Policy" in m.text or "Refused to" in m.text) else R["errors"].append("console:" + m.text[:200])) if m.type == "error" else None)
        await pg.goto(URL + "#market", wait_until="domcontentloaded"); await pg.wait_for_selector("#foot", timeout=30000)
        await pg.wait_for_function("window.PayAny&&typeof PayAny.mode==='function'", timeout=30000); await pg.wait_for_timeout(1200)
        step("test app is always Test mode (devnet)", await pg.evaluate("PayAny.mode()==='test'&&document.documentElement.dataset.paymode==='test'"))
        step("no Test/Real mode chip in the header (#139)", await pg.evaluate("!document.querySelector('#modeChip,.mchip')"))
        ft = await pg.inner_text("#foot"); step("Test footer: devnet, no real money", "no real money" in ft and "devnet" in ft, ft)
        step("header fits 390 px", await pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
        await pg.screenshot(path=os.path.join(OUT, "91_modo_test.png"))
        await pg.evaluate("localStorage.setItem('sides_paymode','real');localStorage.setItem('sides_paymode_ok','1')")
        await pg.reload(wait_until="domcontentloaded"); await pg.wait_for_function("window.PayAny&&typeof PayAny.mode==='function'", timeout=30000); await pg.wait_for_timeout(800)
        step("a stale sides_paymode=real is ignored after reload: still Test, no chip", await pg.evaluate("PayAny.mode()==='test'&&document.documentElement.dataset.paymode==='test'&&!document.querySelector('#modeChip,.mchip')") and "no real money" in await pg.inner_text("#foot"))
        step("no 'Switch to Real mode' / 'REAL MODE' copy on the page", await pg.evaluate("!/switch to real mode|real mode ·/i.test(document.body.innerText)"))
        await pg.evaluate("localStorage.removeItem('sides_paymode');localStorage.removeItem('sides_paymode_ok')")
        await b.close()
    R["errors"] = [e for e in R["errors"] if "net::" not in e and "Failed to load resource" not in e]
    step("no JS errors", not R["errors"], R["errors"][:5]); step("no CSP violations", not R["csp"], R["csp"][:5])
    R["failed"] = sum(1 for s in R["steps"] if not s["ok"]); R["total"] = len(R["steps"])
    json.dump(R, open(os.path.join(OUT, "91_modo_resultado.json"), "w"), indent=1, ensure_ascii=False)
    print("TOTAL", R["total"], "FAILED", R["failed"])
asyncio.run(main())
