#!/usr/bin/env python3
"""Main app (mainnet) before its escrow exists: "Coming soon" and no route to devnet (3-dic).
Starts the local dev server with SIDES_NETWORK=mainnet and no SIDES_PROGRAM_ID (exactly the main app today), signs in
with the test helper (fake Privy, as tools/probar_real_v12.py) and checks, on an iPhone viewport:
  API  /api/config says mainnet + escrow off · /api/health network=mainnet · /api/rpc?net=devnet -> 403 ·
       POST /api/orders -> 503 escrow_coming_soon · faucet -> 403 · /api/wallet reads mainnet USDC
  UI   no Test/Real chip, main footer and banner (no "devnet"/"test USDC"), account without faucet or TEST tag,
       buy sheet of a real listing shows a disabled "Coming soon" (step 0 and 1) and no "Pay with any token" box,
       the browser never requests anything with "devnet" in the URL, no JS errors, no CSP violations.
Nothing is signed, nothing moves. Test profiles are deleted at the end.
Usage: python3 tools/probar_app_principal.py   (needs the Supabase/Privy env files of tools/dev_server.js)"""
import asyncio, json, os, subprocess, time, urllib.request
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PORT = int(os.environ.get("SIDES_TEST_PORT", "18797")); URL = f"http://127.0.0.1:{PORT}/"
ENV = {k: v for k, v in os.environ.items() if k.lower() not in ("http_proxy", "https_proxy", "all_proxy")}
ENV.update(NO_PROXY="127.0.0.1,localhost", no_proxy="127.0.0.1,localhost")
R = {"steps": [], "errors": [], "csp": [], "devnet_requests": []}
def step(n, ok=True, info=None):
    R["steps"].append({"step": n, "ok": bool(ok), "info": info}); print(("ok  " if ok else "FAIL"), n, "" if info is None else str(info)[:200])
def helper(*a):
    p = subprocess.run(["node", os.path.join(ROOT, "tools/test_helper_v10.js"), *a], capture_output=True, text=True, env=ENV, cwd=ROOT, timeout=120)
    if p.returncode: raise RuntimeError(p.stderr[-400:])
    return p.stdout
def http(method, path, body=None, token=None, headers=None):
    h = {"content-type": "application/json"}; h.update(headers or {})
    if token: h["authorization"] = "Bearer " + token
    rq = urllib.request.Request(URL.rstrip("/") + path, method=method, data=None if body is None else json.dumps(body).encode(), headers=h)
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with op.open(rq, timeout=40) as r: raw = r.read(); return r.status, raw
    except urllib.error.HTTPError as e: return e.code, e.read()
def js(raw):
    try: return json.loads(raw or b"{}")
    except Exception: return {}
FAKE = """const T=%s;window.__signCalls=[];const api={login:async()=>({token:T,user:{id:'test'}}),logout:async()=>{},getAccessToken:async()=>T,state:()=>({ready:true,authenticated:true}),
signTx:async(b64,addr,chain)=>{window.__signCalls.push(chain||'');throw new Error('User rejected the request')}};
window.SidesPrivy=Object.assign({ready:Promise.resolve(api)},api);"""
async def main():
    helper("seed"); ctx = json.load(open("/tmp/sides_v10_ctx.json")); u = ctx["users"]["buyer"]
    env = dict(ENV, PORT=str(PORT), TEST_VERIFICATION_KEY_FILE=ctx["pem"], SIDES_NETWORK="mainnet", SIDES_PROGRAM_ID="", SIDES_RL_IP_PER_MIN="5000", SIDES_RL_IP_FACTOR="20")
    env.pop("SIDES_DEVNET_RPC", None)
    srv = subprocess.Popen(["node", os.path.join(ROOT, "tools/dev_server.js")], env=env, stdout=subprocess.DEVNULL, stderr=open("/tmp/sides_principal_srv.log", "w"))
    time.sleep(1.5)
    try:
        s, raw = http("GET", "/api/config"); t = raw.decode()
        cfg = json.loads(t[t.index("(") + 1:t.rindex(")")]) if "SIDES_NET" in t else {}
        step("/api/config: mainnet, escrow off, no program id, real USDC mint, no faucet", s == 200 and cfg.get("network") == "mainnet" and cfg.get("escrow") is False and not cfg.get("program_id") and cfg.get("usdc_mint") == "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" and cfg.get("faucet") is False, cfg)
        s, raw = http("GET", "/api/health"); j = js(raw); step("/api/health reports network=mainnet, escrow=false", j.get("network") == "mainnet" and j.get("escrow") is False, {k: j.get(k) for k in ("network", "escrow", "escrow_lib")})
        s, raw = http("POST", "/api/rpc?net=devnet", {"jsonrpc": "2.0", "id": 1, "method": "getSlot"}, headers={"origin": URL.rstrip("/")})
        step("/api/rpc?net=devnet -> 403 (no route to devnet)", s == 403 and "devnet_not_served" in raw.decode(), s)
        s, raw = http("POST", "/api/orders", {"listing_id": "00000000-0000-4000-8000-000000000000"}, token=u["token"])
        step("POST /api/orders -> 503 escrow_coming_soon (before touching any listing)", s == 503 and js(raw).get("error") == "escrow_coming_soon", (s, js(raw)))
        s, raw = http("POST", "/api/wallet", {"action": "faucet"}, token=u["token"])
        step("POST /api/wallet faucet -> 403 faucet_unavailable", s == 403 and js(raw).get("error") == "faucet_unavailable", (s, js(raw)))
        s, raw = http("GET", "/api/wallet", token=u["token"]); j = js(raw)
        step("GET /api/wallet reads mainnet USDC balance (mint EPjF…)", s == 200 and j.get("network") == "mainnet" and j.get("mint") == "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", {k: j.get(k) for k in ("network", "mint", "usdc")})
        async with async_playwright() as p:
            b = await p.chromium.launch(args=["--no-sandbox", "--no-proxy-server"])
            c = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, service_workers="block")
            await c.add_init_script("localStorage.setItem('sides_onb','1');localStorage.setItem('sides_visits','1');localStorage.setItem('sides_paymode','test')")
            async def privy(route): await route.fulfill(status=200, content_type="text/javascript", body=FAKE % json.dumps(u["token"]))
            async def me(route): await route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "profile": u["profile"], "wallet_kind": "embedded", "admin": False}))
            await c.route("**/privy/main.js*", privy); await c.route("**/api/me", me)
            pg = await c.new_page()
            pg.on("pageerror", lambda e: R["errors"].append(str(e)[:200]))
            pg.on("console", lambda m: (R["csp"].append(m.text[:200]) if ("Content Security Policy" in m.text or "Refused to" in m.text) else R["errors"].append("console:" + m.text[:200])) if m.type == "error" else None)
            pg.on("request", lambda rq: R["devnet_requests"].append(rq.url[:160]) if "devnet" in rq.url.lower() else None)
            R["ext_fail"] = []
            pg.on("response", lambda r: R["ext_fail"].append((r.status, r.url[:120])) if r.status >= 400 else None)
            await pg.goto(URL + "#market"); await pg.wait_for_timeout(1200)
            step("signed out: no Test/Real chip, main footer", await pg.evaluate("!document.querySelector('#modeChip')") and "devnet" not in (await pg.inner_text("#foot")).lower(), await pg.inner_text("#foot"))
            demo = await pg.evaluate("JSON.stringify(S.listings.find(l=>l.ev&&!l.real)||null)")
            await pg.locator("#acctBtn [data-acct]").first.click(); await pg.locator("#lgReal").first.click()
            await pg.wait_for_selector("#realAcct", timeout=15000); await pg.wait_for_timeout(2500)
            acct = await pg.inner_text("#mBody")
            step("account: Solana wallet in USDC, no faucet, no 'test USDC'", "Get 100 test USDC" not in acct and "test USDC" not in acct and "devnet" not in acct.lower(), acct[:220])
            await pg.locator("#mBody [data-close]").first.click(); await pg.wait_for_timeout(500)
            step("header: no TEST tag, no mode chip", await pg.evaluate("!document.querySelector('#acctBtn .tst')&&!document.querySelector('#modeChip')"))
            bar = await pg.evaluate("(document.getElementById('betaBar')||{}).innerText||''")
            step("banner says payments coming soon", "coming soon" in bar.lower(), bar)
            ft = await pg.inner_text("#foot"); step("footer: real USDC, no devnet", "devnet" not in ft.lower() and "real USDC" in ft, ft)
            await pg.screenshot(path="/tmp/sides_principal_market.png")
            # a real listing (client-side copy of a demo card marked real: the checkout never reaches the server in Coming soon)
            lid = await pg.evaluate("(d=>{const l=Object.assign(JSON.parse(d),{id:'11111111-2222-4333-8444-555555555555',real:1});S.listings.push(l);return l.id})(%s)" % json.dumps(demo))
            await pg.evaluate("openBuy(%s)" % json.dumps(lid)); await pg.wait_for_timeout(600)
            mb = await pg.inner_text("#mBody")
            step("buy sheet: disabled 'Coming soon', no Continue, no devnet words", await pg.evaluate("!!document.querySelector('#soonBtn[disabled]')&&!document.querySelector('[data-rbuy]')") and "devnet" not in mb.lower() and "test USDC" not in mb, mb[:240])
            await pg.screenshot(path="/tmp/sides_principal_comprar.png")
            await pg.evaluate("openBuy(%s,1)" % json.dumps(lid)); await pg.wait_for_timeout(1500)
            step("pay step: only a disabled 'Coming soon', no 'Pay with any token' box, nothing signed",
                 await pg.evaluate("!document.querySelector('#anyBox')&&!document.querySelector('[data-rpay],[data-faucet]')&&/Coming soon/.test(document.querySelector('#payBox').innerText)&&window.__signCalls.length===0"))
            step("no request with 'devnet' in the URL", not R["devnet_requests"], R["devnet_requests"][:5])
            # local server: no CoinGecko key (/api/pay?rates 503) and fonts from cdn.jsdelivr.net may be blocked by this host's proxy
            allowed = lambda st, u: "cdn.jsdelivr.net" in u or "/api/pay?rates" in u
            bad = [f for f in R["ext_fail"] if not allowed(*f)]
            errs = [e for e in R["errors"] if "Failed to load resource" not in e]
            step("no JS errors / CSP violations / unexpected failed requests", not errs and not R["csp"] and not bad, (errs[:3], R["csp"][:3], bad[:3]))
            await b.close()
    finally:
        srv.terminate()
        try: helper("cleanup")
        except Exception as e: print("cleanup:", e)
    ok = all(x["ok"] for x in R["steps"]); print("RESULT", "OK" if ok else "FAIL", sum(x["ok"] for x in R["steps"]), "/", len(R["steps"]))
    json.dump(R, open("/tmp/sides_principal_resultado.json", "w"), indent=1)
    raise SystemExit(0 if ok else 1)
asyncio.run(main())
