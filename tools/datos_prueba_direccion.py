#!/usr/bin/env python3
# 9-dic-2026 · Fixed test data for the Dirección (direccion/DATOS-DE-PRUEBA.md). TEST app only (sides-preview, devnet, test DB).
# Idempotent: 1) node tools/datos_prueba_direccion.js preparar (server side: seller's fixed listing, buyer's balance, admin dispute)
#             2) if the buyer has no open offer on that listing: real clicks with the buyer's saved session (Privy signs in the browser)
#             3) prints the final state (JSON). Nothing is created if it already exists.
#   python3 tools/datos_prueba_direccion.py            (≈ 10 s when everything exists, ≈ 1-2 min when it has to sign the offer)
#   python3 tools/datos_prueba_direccion.py --estado   (only reads)
import json, os, subprocess, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://sides-preview.vercel.app"   # never the main app
STATE = os.environ.get("DIR_BUYER_STATE", os.path.expanduser("~/.local/share/sides-privado/flujo/estado_comprador.json"))
def node(cmd):
    o = subprocess.run(["node", os.path.join(ROOT, "tools/datos_prueba_direccion.js"), cmd], capture_output=True, text=True, timeout=300)
    sys.stderr.write(o.stderr)
    if o.returncode: sys.exit(o.returncode)
    return json.loads(o.stdout)
def offer(listing, amount):
    for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"): os.environ.pop(k, None)
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--no-proxy-server", "--disable-dev-shm-usage"])
        c = b.new_context(service_workers="block", storage_state=STATE, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        c.add_init_script("try{localStorage.setItem('sides_onb','1');localStorage.setItem('sides_inst','yes')}catch(e){}")
        p = c.new_page(); p.goto(BASE + "/?l=" + listing, timeout=60000)
        for i in range(40):
            if p.locator("#mBody [data-ofr]").count() or p.locator("#mBody [data-ofrx]").count(): break
            p.wait_for_timeout(1000)
        if p.locator("#mBody [data-ofrx]").count(): print("offer already there", file=sys.stderr); b.close(); return
        p.locator("#mBody [data-ofr]").first.tap(); p.wait_for_timeout(800)
        p.locator("#ofrAmt").tap(); p.keyboard.press("Control+A"); p.keyboard.type(str(amount))
        p.locator("[data-ofrgo]").tap()
        for i in range(90):
            if p.locator("#toast").inner_text().startswith("Offer sent") or p.locator("#m.on").count() == 0: break
            p.wait_for_timeout(1000)
        print("offer:", p.locator("#toast").inner_text()[:120], file=sys.stderr); b.close()
if __name__ == "__main__":
    if "--estado" in sys.argv: print(json.dumps(node("estado"), indent=1)); sys.exit(0)
    st = node("preparar")
    L = st.get("a_offer_listing")
    if L and not st.get("a_offer"):
        offer(L["id"], int(float(L["price_usdc"]) * 0.55 + 0.999)); time.sleep(3); st = node("estado")
    print(json.dumps(st, indent=1))
    sys.exit(1 if st.get("missing") else 0)
