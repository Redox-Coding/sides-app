#!/usr/bin/env python3
"""v12 (hackathon "Pay with any token"): mobile browser E2E against the local dev server (same API code as production,
real Supabase, real CoinGecko, real Jupiter, real Solana mainnet reads/simulations, real devnet escrow).
Privy is replaced by a test module (as in v10). The mainnet swap is taken up to the wallet prompt: the build + mainnet
simulation are real; the fake wallet then REFUSES to sign (we never sign with real money). Screenshots referencia/80_*.png,
results referencia/80_ui_resultado.json. Test data is deleted at the end."""
import asyncio, json, os, subprocess, time
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT = os.path.join(ROOT, "referencia"); PORT = 18793; URL = f"http://127.0.0.1:{PORT}/"
ENV = dict(os.environ, NO_PROXY="127.0.0.1,localhost", no_proxy="127.0.0.1,localhost")
WHALE = os.environ.get("SIDES_TEST_WHALE", "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY")  # public wallet, read/simulate only
def helper(*a, inp=None):
    p = subprocess.run(["node", os.path.join(ROOT, "tools/test_helper_v10.js"), *a], input=inp, capture_output=True, text=True, env=ENV, cwd=ROOT, timeout=120)
    if p.returncode: raise RuntimeError(p.stderr[-400:])
    return p.stdout
def sbpatch(path, body):
    js = "const fs=require('fs');const E={};for(const l of fs.readFileSync((process.env.SIDES_KEYS_DIR||process.env.HOME+'/.config/chain-detective/sides')+'/supabase.env','utf8').split('\\n')){const m=/^([A-Z0-9_]+)=(.*)$/.exec(l.trim());if(m)E[m[1]]=m[2].replace(/^\"|\"$/g,'')}fetch(E.SUPABASE_URL+'/rest/v1/'+process.argv[1],{method:'PATCH',headers:{apikey:E.SUPABASE_SERVICE_ROLE_KEY,authorization:'Bearer '+E.SUPABASE_SERVICE_ROLE_KEY,'content-type':'application/json'},body:process.argv[2]}).then(r=>process.exit(r.ok?0:1))"
    subprocess.run(["node", "-e", js, path, json.dumps(body)], check=True, env=ENV, timeout=30)
FAKE = """const T=%s,W=%s;window.__signCalls=[];const api={login:async()=>({token:T,user:{id:'test'}}),logout:async()=>{},getAccessToken:async()=>T,state:()=>({ready:true,authenticated:true}),
signTx:async(b64,addr,chain)=>{window.__signCalls.push(chain||'solana:devnet');if(chain==='solana:mainnet')throw new Error('User rejected the request');const r=await fetch('/__test/sign',{method:'POST',body:JSON.stringify({tx:b64,who:W})});const j=await r.json();if(!j.tx)throw new Error('sign_failed');return j.tx}};
window.SidesPrivy=Object.assign({ready:Promise.resolve(api)},api);"""
R = {"steps": [], "errors": {}, "csp": {}, "net": [], "posts": []}
def step(n, ok=True, info=None):
    R["steps"].append({"step": n, "ok": bool(ok), "info": info}); print(("ok  " if ok else "FAIL"), n, info if info is not None else "")
async def ctx_for(b, who, ctx, vp):
    c = await b.new_context(viewport=vp, device_scale_factor=2, is_mobile=True, has_touch=True)
    await c.add_init_script("localStorage.setItem('sides_onb','1');localStorage.setItem('sides_visits','1');localStorage.setItem('sides_cur','EUR')")
    u = ctx["users"][who]
    async def privy(route): await route.fulfill(status=200, content_type="text/javascript", body=FAKE % (json.dumps(u["token"]), json.dumps(who)))
    async def me(route): await route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "profile": u["profile"], "wallet_kind": "embedded", "admin": False}))
    async def sign(route):
        bd = json.loads(route.request.post_data or "{}")
        try: tx = helper("sign", bd["who"], inp=bd["tx"]); await route.fulfill(status=200, content_type="application/json", body=json.dumps({"tx": tx}))
        except Exception as e: await route.fulfill(status=500, content_type="application/json", body=json.dumps({"error": str(e)[:200]}))
    await c.route("**/privy/main.js*", privy); await c.route("**/api/me", me); await c.route("**/__test/sign", sign)
    pg = await c.new_page(); errs = []; csp = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    pg.on("console", lambda m: (csp.append(m.text[:200]) if "Content Security Policy" in m.text or "Refused to" in m.text else errs.append("console:" + m.text[:200])) if m.type == "error" else None)
    async def onresp(r):
        if "/api/pay" in r.url:
            try: j = await r.json()
            except Exception: j = None
            R["net"].append({"who": who, "url": r.url.split("?")[0] + ("?" + r.url.split("?")[1][:40] if "?" in r.url else ""), "status": r.status, "sim": (j or {}).get("simulation"), "err": (j or {}).get("error")})
    pg.on("response", lambda r: asyncio.ensure_future(onresp(r)))
    def onreq(rq):
        if "/api/pay" in rq.url and rq.method == "POST":
            try: bd = json.loads(rq.post_data or "{}")
            except Exception: bd = {}
            R["posts"].append({"who": who, "action": bd.get("action"), "mode": bd.get("mode")})
    pg.on("request", onreq)
    R["errors"][who] = errs; R["csp"][who] = csp
    return c, pg
async def shot(pg, name, full=False): await pg.wait_for_timeout(400); await pg.screenshot(path=os.path.join(OUT, name), full_page=full)
async def click(pg, sel, timeout=20000): await pg.locator(sel).first.click(timeout=timeout)
async def until(pg, expr, timeout=45000):
    t0 = time.time()
    while time.time() - t0 < timeout / 1000:
        try:
            if await pg.evaluate(expr): return True
        except Exception: pass
        await pg.wait_for_timeout(400)
    raise TimeoutError("timeout: " + expr[:120])
async def wait_text(pg, sel, txt, t=45000):
    await until(pg, "(()=>{const e=document.querySelector(%s);return !!(e&&e.innerText.includes(%s))})()" % (json.dumps(sel), json.dumps(txt)), t)
async def login(pg):
    await pg.goto(URL + "#market"); await pg.wait_for_timeout(800)
    await click(pg, "#acctBtn [data-acct]"); await click(pg, "#lgReal")
    await pg.wait_for_selector("#realAcct", timeout=15000); await click(pg, "#mBody [data-close]")
def qr_png():
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (330, 330), "white"); d = ImageDraw.Draw(im)
    for y in range(33):
        for x in range(33):
            if (x * 7 + y * 13 + x * y) % 3 == 0: d.rectangle([x * 10, y * 10, x * 10 + 9, y * 10 + 9], fill="black")
    p = "/tmp/sides_v12_qr.png"; im.save(p); return p
async def main():
    helper("seed"); ctx = json.load(open("/tmp/sides_v10_ctx.json"))
    # third user ("admin" slot, not admin here) becomes a buyer whose wallet is a funded public mainnet wallet (read/simulate only)
    sbpatch("profiles?id=eq." + ctx["users"]["admin"]["profile"]["id"], {"solana_address": WHALE, "display_name": "whale_preview"})
    ctx["users"]["admin"]["profile"]["solana_address"] = WHALE
    srv = subprocess.Popen(["node", os.path.join(ROOT, "tools/dev_server.js")], env=dict(ENV, PORT=str(PORT), TEST_VERIFICATION_KEY_FILE=ctx["pem"], SIDES_RL_IP_PER_MIN="5000", SIDES_RL_IP_FACTOR="20"), stdout=subprocess.DEVNULL, stderr=open("/tmp/sides_v12_srv.log", "w"))
    time.sleep(1.5); qr = qr_png()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(args=["--no-sandbox", "--no-proxy-server"])
            cs, S = await ctx_for(b, "seller", ctx, {"width": 390, "height": 844})
            cb, B = await ctx_for(b, "buyer", ctx, {"width": 412, "height": 915})
            cw, W = await ctx_for(b, "admin", ctx, {"width": 390, "height": 844})
            # --- #3 seller prices in EUR ---
            await login(S); step("seller signed in", await S.evaluate("S.real===1"))
            for side, price in [("s2", "25"), ("s7", "15")]:
                await S.goto(URL + "#sell"); await S.wait_for_timeout(600)
                await click(S, '#sKind [data-k="qr"]'); await S.select_option("#sSide", side)
                step("currency picker visible, EUR preselected", await S.evaluate("!!document.querySelector('#sCur')&&document.querySelector('#sCur').value==='EUR'"))
                await S.fill("#sPrice", price); await wait_text(S, "#sCurHint", "USDC")
                hint = await S.inner_text("#sCurHint"); step("live USDC hint with CoinGecko attribution", "≈" in hint and "CoinGecko" in hint, hint[:160])
                if side == "s2": await shot(S, "80_vender_eur_iphone.png")
                await S.set_input_files("#qrFile", qr); await S.wait_for_timeout(400)
                await click(S, "#sGo"); await until(S, "location.hash.startsWith('#market')")
            await S.wait_for_timeout(800)
            # --- market as buyer ---
            await login(B); await B.goto(URL + "#market"); await B.wait_for_timeout(500)
            await B.evaluate("S.ev='ethdenver27';save();renderMarket()"); await until(B, "S.listings.some(l=>l.cur==='EUR')")
            await B.evaluate("renderMarket()"); await B.wait_for_timeout(600)
            card = await B.evaluate("(()=>{const c=[...document.querySelectorAll('#listings article')].find(a=>a.innerText.includes('€'));return c?c.innerText:''})()")
            step("market card shows € price + live USDC equivalent", "€25" in card and "USDC" in card, card[:200])
            step("market shows CoinGecko attribution", await B.evaluate("!!document.querySelector('#listings .cgat a[href*=coingecko]')"))
            await shot(B, "80_market_eur_android.png")
            lid = await B.evaluate("S.listings.find(l=>l.cur==='EUR'&&l.fiat===25).id"); lid2 = await B.evaluate("S.listings.find(l=>l.cur==='EUR'&&l.fiat===15).id")
            await B.evaluate("openListing(%s)" % json.dumps(lid)); await B.wait_for_timeout(500)
            step("listing sheet shows € and ≈ USDC", "€25" in await B.inner_text("#mBody") and "USDC" in await B.inner_text("#mBody"))
            await shot(B, "80_ficha_eur_android.png")
            # --- #1 checkout for a wallet with no mainnet tokens ---
            await B.evaluate("openBuy(%s,1)" % json.dumps(lid)); await wait_text(B, "#anyList", "Solana", 45000)
            await until(B, "!document.querySelector('#anyList .i-spin')", 45000)
            txt = await B.inner_text("#mBody")
            step("v13 default is Test mode: header chip TEST, devnet bar", await B.evaluate("PayAny.mode()==='test'&&document.querySelector('#modeChip').innerText.trim().toUpperCase()==='TEST'&&document.querySelector('#betaBar').innerText.includes('no real money')"), await B.evaluate("document.querySelector('#betaBar')&&document.querySelector('#betaBar').innerText"))
            step("v13 checkout in Test mode: 'quote only' tag, switch button, step 2 devnet", "QUOTE ONLY" in txt.upper() and "Switch to Real mode to pay with any token" in txt and "STEP 2" in txt.upper() and "devnet" in txt, None)
            step("checkout: empty wallet explained in plain words", "No tokens found" in txt, txt[txt.find("Pay with any token"):][:260])
            step("checkout: CoinGecko + GeckoTerminal attribution", await B.evaluate("!!document.querySelector('#anyBox .cgat a[href*=coingecko]')&&!!document.querySelector('#anyBox .cgat a[href*=geckoterminal]')"))
            await shot(B, "80_checkout_vacio_android.png", True)
            # read-only preview of a public wallet
            B.once("dialog", lambda d: asyncio.ensure_future(d.accept(WHALE)))
            await click(B, "[data-anyro]"); await wait_text(B, "#anyList", "read-only", 45000); await until(B, "!document.querySelector('#anyList .i-spin')", 45000)
            prev = await B.inner_text("#anyList")
            step("preview of another wallet: valued tokens, payable + blocked with reasons", "Can pay" in prev and ("Can't use" in prev or "Not enough" in prev), prev[:400])
            step("preview is read-only (no token buttons)", await B.evaluate("!document.querySelector('#anyList [data-anytk]')"))
            await shot(B, "80_checkout_preview_android.png", True)
            # step 2: pay the escrow on devnet with test USDC
            await click(B, "[data-anyme]"); await until(B, "!document.querySelector('#anyList .i-spin')", 45000)
            await until(B, "!!document.querySelector('#payBox [data-rpay],#payBox [data-faucet]')", 45000)
            if await B.locator("#payBox [data-faucet]").count():
                await click(B, "#payBox [data-faucet]"); await until(B, "!!document.querySelector('#payBox [data-rpay]')", 60000)
            paytxt = await B.inner_text("#payBox"); step("escrow step pays the live USDC amount", "test USDC" in paytxt, paytxt[:120])
            await click(B, "#payBox [data-rpay]"); await until(B, "location.hash.startsWith('#orders/')", 90000)
            await B.wait_for_timeout(1500); ordtxt = await B.inner_text("body")
            step("devnet escrow payment done (order unlocked)", await B.evaluate("S.orders.some(o=>o.real&&o.state!=='pending')"), None)
            step("signing used devnet for the escrow", await B.evaluate("window.__signCalls.join(',')") == "solana:devnet")
            await shot(B, "80_pedido_pagado_android.png")
            # --- #1 + #2 with a funded public wallet: token list, quote, real build + mainnet simulation, wallet prompt refused ---
            await login(W); await W.evaluate("S.ev='ethdenver27';save()"); await until(W, "S.listings.some(l=>l.id===%s)" % json.dumps(lid2), 30000)
            await W.evaluate("openBuy(%s,1)" % json.dumps(lid2)); await until(W, "!!document.querySelector('#anyList [data-anytk]')", 60000)
            lst = await W.inner_text("#anyList")
            step("funded wallet: 'You can pay with …' in plain words", "You can pay with" in lst, lst[:200])
            await shot(W, "80_checkout_tokens_iphone.png", True)
            # --- v13 Test mode: quote is read-only, no swap button, no build request ---
            await click(W, '#anyList [data-anytk="So11111111111111111111111111111111111111112"]'); await wait_text(W, "#anyQ", "You get", 45000)
            qt = await W.inner_text("#anyQ")
            step("v13 Test mode: quote shown read-only with 'Switch to Real mode to pay with any token', no swap button", "Switch to Real mode to pay with any token" in qt and not await W.evaluate("!!document.querySelector('[data-anyswap]')"), qt[:200])
            step("v13 Test mode: no swap build/send request was made", not any(p["who"] == "admin" for p in R["posts"]), R["posts"])
            await W.locator("#anyQ").scroll_into_view_if_needed(); await shot(W, "90_test_cotizacion_iphone.png")
            # switch to Real from the checkout -> first-time confirmation
            await click(W, '#anyQ [data-pmodeset="real"]'); await W.wait_for_selector("#mAgree", timeout=10000)
            ct = await W.inner_text("#mBody")
            step("v13 first switch to Real asks for a clear confirmation (real money, max $50, escrow still devnet)", all(k in ct for k in ["Real money", "$50", "test network", "devnet"]) and await W.evaluate("document.querySelector('#mRealGo').disabled"), ct[:300])
            await shot(W, "90_confirmar_real_iphone.png")
            await W.check("#mAgree"); await click(W, "#mRealGo"); await until(W, "!!document.querySelector('#anyBox[data-mode=real]')", 20000)
            step("v13 Real mode on: red REAL chip, real-mode bar, choice saved", await W.evaluate("PayAny.mode()==='real'&&localStorage.getItem('sides_paymode')==='real'&&document.querySelector('#modeChip.real')&&document.querySelector('#modeChip').innerText.trim().toUpperCase()==='REAL'&&document.querySelector('#betaBar.realbar').innerText.includes('real money')&&document.querySelector('#betaBar').innerText.includes('devnet')"), await W.evaluate("document.querySelector('#betaBar').innerText"))
            ft = await W.inner_text("#foot"); step("v13 Real mode footer says what is real and what is not (no 'no real money')", "real money" in ft and "devnet" in ft and "no real money" not in ft, ft[:200])
            ck = await W.inner_text("#mBody"); step("v13 Real mode checkout: step 1 REAL mainnet, step 2 still devnet test USDC", "REAL · SOLANA MAINNET" in ck.upper() and "STEP 2" in ck.upper() and "devnet" in ck and "no real money" not in ck.lower(), ck[:500])
            await until(W, "!!document.querySelector('#anyList [data-anytk]')", 60000)
            await shot(W, "90_real_checkout_iphone.png")
            await click(W, '#anyList [data-anytk="So11111111111111111111111111111111111111112"]'); await wait_text(W, "#anyQ", "You get", 45000)
            q = await W.inner_text("#anyQ"); step("quote: tokens needed, USDC out, CoinGecko value, price impact, margin", all(k in q for k in ["You swap about", "You get", "Worth (CoinGecko)", "Price impact", "1% margin"]), q[:300])
            await W.locator("#anyQ").scroll_into_view_if_needed(); await shot(W, "80_cotizacion_iphone.png")
            await click(W, "[data-anyswap]"); await wait_text(W, "#anyQ", "Cancelled", 60000)
            step("swap: real Jupiter tx built + mainnet simulation OK, then wallet prompt (refused by the test wallet)", any(n["who"] == "admin" and n["sim"] and n["sim"].get("ok") for n in R["net"]) and await W.evaluate("window.__signCalls.includes('solana:mainnet')"), [n for n in R["net"] if n["sim"]][:2])
            await shot(W, "80_swap_cancelado_iphone.png")
            step("v13 swap requests declared mode=real", any(p["who"] == "admin" and p["action"] == "build" and p["mode"] == "real" for p in R["posts"]) and all(p["mode"] == "real" for p in R["posts"] if p["who"] == "admin"), R["posts"])
            # persists after reload; account menu shows and changes it
            await W.reload(); await W.wait_for_timeout(1500)
            step("v13 Real mode persists after reload", await W.evaluate("PayAny.mode()==='real'&&!!document.querySelector('#modeChip.real')"))
            await click(W, "#acctBtn [data-acct]"); await W.wait_for_selector("#acctMode", timeout=15000)
            step("v13 account menu shows the payment mode", "REAL" in (await W.inner_text("#acctMode")).upper())
            await shot(W, "90_cuenta_modo_iphone.png")
            await click(W, '#acctMode [data-pmode]'); await click(W, '[data-pmodeset="test"]'); await W.wait_for_selector("#acctMode", timeout=10000)
            step("v13 back to Test mode from the account menu", await W.evaluate("PayAny.mode()==='test'&&!!document.querySelector('#modeChip.test')&&document.querySelector('#betaBar').innerText.includes('no real money')"))
            await click(W, '#acctMode [data-pmode]'); await click(W, '.mopt[data-pmodeset="real"]'); await W.wait_for_timeout(500)
            step("v13 second switch to Real does not ask again (confirmed once)", await W.evaluate("PayAny.mode()==='real'&&!document.querySelector('#mAgree')"))
            await W.evaluate("localStorage.setItem('sides_paymode','test')")
            # layout: chip visible inside the 390 px header, no horizontal overflow
            step("v13 mobile 390: header fits, no horizontal scroll", await W.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1&&(()=>{const r=document.querySelector('#modeChip').getBoundingClientRect();return r.right<=window.innerWidth&&r.width>=44&&r.height>=44})()"))
            await b.close()
    except Exception as e:
        step("no exception", False, str(e)[:400])
    finally:
        srv.terminate()
        try: R["cleanup"] = json.loads(helper("cleanup"))
        except Exception as e: R["cleanup"] = {"error": str(e)[:200]}
    R["js_errors"] = {k: [e for e in v if "ERR_" not in e and "net::" not in e and "Failed to load resource" not in e] for k, v in R["errors"].items()}
    R["csp_violations"] = sum(len(v) for v in R["csp"].values())
    R["failed"] = sum(1 for s in R["steps"] if not s["ok"]); R["total"] = len(R["steps"])
    json.dump(R, open(os.path.join(OUT, "80_ui_resultado.json"), "w"), indent=1, ensure_ascii=False)
    print("TOTAL", R["total"], "FAILED", R["failed"], "CSP", R["csp_violations"], "JS", json.dumps(R["js_errors"])[:400], "cleanup", R["cleanup"])
asyncio.run(main())
