#!/usr/bin/env python3
# Sides · plan de pruebas E2E en MAINNET con dinero real pequeño (Chain Detective, 2026-12-03). NO se ha ejecutado.
# Guía y ejecuta contra la app principal (Playwright, sesiones guardadas de Privy) los 4 casos de plan_pruebas_mainnet.md:
#   1) compra -> queja -> el comprador la retira ("it works now": resolve_dispute 100 % firmado por él)   2) compra -> queja -> árbitro 50 %
#   3) compra -> "Report a problem" -> árbitro 0 % (reembolso íntegro)   4) pago con otro token (swap Jupiter SOL->USDC -> escrow) -> queja -> retirada
# Antes de empezar: se niega sin --si-mainnet, comprueba que el total (precios + 2,5 % + swap) <= --max-total (tope duro 20 $),
# lee la config onchain (mint USDC, comisiones, tesorería), la red que declara la app y los saldos de partida.
# Antes de firmar cada compra decodifica la transacción preparada por el servidor y aborta si el vendedor, el precio,
# el programa o el comprador no son los esperados. Tras cada paso comprueba los saldos USDC al micro-USDC
# (comprador, vendedor, tesorería) y que comprador y vendedor no gastan SOL (Sides paga).
# Uso:
#   python3 plan_pruebas_mainnet.py --si-mainnet --url https://<app> --program-id <ID> --anuncios <uuid1,uuid2,uuid3,uuid4> \
#     [--estado-comprador ruta.json] [--estado-admin ruta.json] [--rpc URL] [--casos 1,2,3,4] [--precio 1] [--max-total 20]
#   --anuncios: un anuncio QR del vendedor Test por caso (1-2 $). --clonar-de <uuid>: crea copias de ese anuncio (Supabase).
#   --estado-admin: sesión de una cuenta admin para resolver la disputa por /api/admin; sin ella el script espera a que
#   Redox la resuelva en el panel con el porcentaje indicado.
#   --fondear: antes de empezar envía desde el pagador de pruebas (mainnet-pruebas.json) el USDC y el SOL que faltan al comprador
#   (dentro del mismo presupuesto). Sin --fondear solo comprueba que el comprador ya los tiene.
# Resultado: JSON con firmas y deltas en --out. Nunca imprime claves.
import argparse, asyncio, base64, hashlib, json, os, re, struct, sys, time, urllib.request, uuid

BUYER = "GDSstz484aT2tnav7iawqorpoaPXkSpb7w5vuLzWKHKP"
SELLER = "7FKiQp6trCdmCfsSWNequMjpTBaGVg5TWUWPKaRL6LJh"
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
WSOL = "So11111111111111111111111111111111111111112"
TOPE_DURO = 20.0
CASOS = {1: "compra -> queja -> el comprador la retira (resolve_dispute 100 %)", 2: "compra -> queja -> árbitro 50 %", 3: "compra -> queja -> árbitro 0 % (reembolso)", 4: "swap SOL->USDC (Jupiter) -> compra -> queja -> retirada"}
PCT = {2: 50, 3: 0}

ap = argparse.ArgumentParser(description="Plan de pruebas mainnet de Sides (dinero real, máx. 20 $)")
ap.add_argument("--si-mainnet", action="store_true")
ap.add_argument("--url", default=os.environ.get("SIDES_URL"))
ap.add_argument("--program-id", default=os.environ.get("SIDES_PROGRAM_ID", "5ZN2zftUkKZeTTBY65s73MLfnsXzkXUststzkGFAfQN2"))
ap.add_argument("--rpc", default=os.environ.get("SIDES_RPC", "https://api.mainnet-beta.solana.com"))
ap.add_argument("--anuncios", default="")
ap.add_argument("--clonar-de", default="")
ap.add_argument("--casos", default="1,2,3,4")
ap.add_argument("--precio", type=float, default=1.0)
ap.add_argument("--max-total", type=float, default=TOPE_DURO)
ap.add_argument("--sol-swap", type=float, default=0.012, help="SOL a tener en el comprador para el caso 4 (swap + fees)")
ap.add_argument("--estado-comprador", default=os.path.expanduser("~/.local/share/sides-privado/flujo/estado_comprador.json"))
ap.add_argument("--estado-admin", default="")
ap.add_argument("--fondear", action="store_true")
ap.add_argument("--out", default="plan_pruebas_mainnet_resultado.json")
a = ap.parse_args()

def die(m): print("ERROR:", m, flush=True); sys.exit(1)
if not a.si_mainnet: die("esto mueve dinero real en mainnet: relánzalo con --si-mainnet")
if not a.url or not a.url.startswith("https://"): die("--url https://<app principal> es obligatoria")
if not (1.0 <= a.precio <= 2.0): die("--precio debe estar entre 1 y 2 $")
if a.max_total > TOPE_DURO: die("--max-total no puede pasar de 20 $")
casos = [int(x) for x in a.casos.split(",") if x.strip()]
if not casos or any(c not in CASOS for c in casos): die("--casos válidos: 1,2,3,4")
anuncios = [x.strip() for x in a.anuncios.split(",") if x.strip()]
if not a.clonar_de and len(anuncios) < len(casos): die("hace falta un anuncio por caso (--anuncios) o --clonar-de <uuid>")
if not os.path.exists(a.estado_comprador): die("no existe la sesión del comprador " + a.estado_comprador)

OUT = {"inicio": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "url": a.url, "program": a.program_id, "casos": {}}
def save(): json.dump(OUT, open(a.out, "w"), indent=1)
def log(*x): print(time.strftime("%H:%M:%S"), *x, flush=True)

# ---------------------------------------------------------------- base58 y RPC
ALF = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
def b58e(b):
    n = int.from_bytes(b, "big"); s = ""
    while n: n, r = divmod(n, 58); s = ALF[r] + s
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + s
def b58d(s):
    n = 0
    for ch in s: n = n * 58 + ALF.index(ch)
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return b"\0" * (len(s) - len(s.lstrip("1"))) + b
def rpc(method, params):
    r = urllib.request.Request(a.rpc, data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(), headers={"content-type": "application/json"})
    for i in range(5):
        try:
            j = json.load(urllib.request.urlopen(r, timeout=30))
            if "error" in j: raise RuntimeError(j["error"])
            return j["result"]
        except Exception as e:
            if i == 4: raise
            time.sleep(1.5 * (i + 1))
def account(addr):
    v = rpc("getAccountInfo", [addr, {"encoding": "base64", "commitment": "confirmed"}])["value"]
    return base64.b64decode(v["data"][0]) if v else None
def usdc_of(owner):
    v = rpc("getTokenAccountsByOwner", [owner, {"mint": USDC}, {"encoding": "jsonParsed", "commitment": "confirmed"}])["value"]
    return sum(int(x["account"]["data"]["parsed"]["info"]["tokenAmount"]["amount"]) for x in v)
def token_acc_amount(addr):
    d = account(addr)
    return struct.unpack_from("<Q", d, 64)[0] if d else 0
def sol_of(addr): return rpc("getBalance", [addr, {"commitment": "confirmed"}])["value"]
disc = lambda n: hashlib.sha256(("global:" + n).encode()).digest()[:8]
def find_pda(seeds, program):
    pid = b58d(program)
    for bump in range(255, -1, -1):
        h = hashlib.sha256(b"".join(seeds) + bytes([bump]) + pid + b"ProgramDerivedAddress").digest()
        if not on_curve(h): return b58e(h)
    raise RuntimeError("sin PDA")
def on_curve(b):  # ed25519: ¿decodifica como punto?
    p = 2**255 - 19; d = -121665 * pow(121666, p - 2, p) % p
    y = int.from_bytes(b, "little") & ((1 << 255) - 1)
    if y >= p: return False
    y2 = y * y % p; x2 = (y2 - 1) * pow(d * y2 + 1, p - 2, p) % p
    if x2 == 0: return True
    x = pow(x2, (p + 3) // 8, p)
    if (x * x - x2) % p != 0: x = x * pow(2, (p - 1) // 4, p) % p
    return (x * x - x2) % p == 0

# ---------------------------------------------------------------- decodificar la tx que prepara el servidor
def shortvec(b, i):
    n = s = 0
    while True:
        c = b[i]; i += 1; n |= (c & 0x7f) << s; s += 7
        if not c & 0x80: return n, i
def parse_tx(b64):
    b = base64.b64decode(b64); nsig, i = shortvec(b, 0); i += 64 * nsig
    v0 = b[i] & 0x80
    if v0: i += 1
    i += 3; nk, i = shortvec(b, i); keys = [b58e(b[i + 32 * k:i + 32 * k + 32]) for k in range(nk)]; i += 32 * nk + 32
    ni, i = shortvec(b, i); ixs = []
    for _ in range(ni):
        pidx = b[i]; i += 1; na, i = shortvec(b, i); accs = list(b[i:i + na]); i += na; nd, i = shortvec(b, i); data = b[i:i + nd]; i += nd
        ixs.append((keys[pidx] if pidx < len(keys) else None, [keys[x] if x < len(keys) else None for x in accs], data))
    return keys, ixs
def check_create_tx(b64, price_units):
    keys, ixs = parse_tx(b64)
    co = [x for x in ixs if x[0] == a.program_id and x[2][:8] == disc("create_order")]
    if len(co) != 1: raise RuntimeError("la tx no tiene exactamente un create_order del programa esperado")
    d = co[0][2]; seller = b58e(d[16:48]); price = struct.unpack_from("<Q", d, 48)[0]
    if seller != SELLER: raise RuntimeError("vendedor inesperado en la tx: " + seller)
    if price != price_units: raise RuntimeError("precio inesperado en la tx: %d" % price)
    if co[0][1][0] != BUYER: raise RuntimeError("comprador inesperado en la tx: " + str(co[0][1][0]))
    if keys[0] == BUYER: raise RuntimeError("el comprador paga la fee de red: Sides debería pagarla")
    otros = [x[0] for x in ixs if x[0] not in (a.program_id, "ComputeBudget111111111111111111111111111111")]
    if otros: raise RuntimeError("la tx de compra incluye programas inesperados: " + ",".join(otros))
    return seller, price

# ---------------------------------------------------------------- comprobaciones previas
mul_bps = lambda amount, bps: amount * bps // 10000
cfg_pda = find_pda([b"config"], a.program_id)
cd = account(cfg_pda)
if not cd: die("no hay config del escrow en mainnet para " + a.program_id + " (¿desplegado?)")
c = cd[8:]
# Escrow mínimo (3-dic): operator, arbiter, treasury, buyer_fee_bps, seller_fee_bps, release_delay, dispute_timeout, paused.
# El mint no está en la config: va fijado en el binario (build --features mainnet = USDC); deploy_mainnet.cjs lo comprueba.
CFG = {"operator": b58e(c[0:32]), "arbiter": b58e(c[32:64]), "treasury": b58e(c[64:96]),
       "buyer_fee_bps": struct.unpack_from("<H", c, 96)[0], "seller_fee_bps": struct.unpack_from("<H", c, 98)[0], "paused": c[116] == 1}
OUT["config"] = CFG; save()
tre = account(CFG["treasury"])
if not tre or b58e(tre[0:32]) != USDC: die("la tesorería de la config no es una cuenta de USDC mainnet")
if CFG["paused"]: die("el escrow está en pausa")
U = round(a.precio * 1e6); BF = mul_bps(U, CFG["buyer_fee_bps"]); SF = mul_bps(U, CFG["seller_fee_bps"])
total_compra = (U + BF) / 1e6
sol_px = None
if 4 in casos:
    try: sol_px = float(json.load(urllib.request.urlopen("https://lite-api.jup.ag/price/v3?ids=" + WSOL, timeout=20))[WSOL]["usdPrice"])
    except Exception as e: die("no pude leer el precio de SOL para presupuestar el caso 4: %s" % e)
presupuesto = sum(total_compra for x in casos) + ((a.sol_swap * sol_px) if 4 in casos else 0)
OUT["presupuesto_usd"] = round(presupuesto, 4); save()
log("PRESUPUESTO: %d casos x %.4f $ (precio + %.2f %%)%s = %.4f $ (máx. %.2f $)" % (len(casos), total_compra, CFG["buyer_fee_bps"] / 100,
    (" + swap %.4f SOL ≈ %.2f $" % (a.sol_swap, a.sol_swap * sol_px)) if 4 in casos else "", presupuesto, a.max_total))
if presupuesto > a.max_total: die("el total supera el máximo: no empiezo")
try: health = json.load(urllib.request.urlopen(a.url.rstrip("/") + "/api/health", timeout=20))
except Exception as e: health = {"error": str(e)}
OUT["health"] = health; save()
red = json.dumps(health).lower()
if "mainnet" not in red: die("/api/health no declara mainnet (%s): no pruebo con dinero real contra una app en devnet" % json.dumps(health)[:200])

need_usdc = sum(U + BF for x in casos if x != 4)
b0 = {"buyer_usdc": usdc_of(BUYER), "buyer_sol": sol_of(BUYER), "seller_usdc": usdc_of(SELLER), "seller_sol": sol_of(SELLER)}
log("saldos iniciales", b0)
if a.fondear:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    falta_u = max(0, need_usdc - b0["buyer_usdc"]); falta_s = max(0, round(a.sol_swap * 1e9) - b0["buyer_sol"]) if 4 in casos else 0
    if falta_u or falta_s:
        log("FONDEO: enviar %.6f USDC y %.6f SOL al comprador desde el pagador de pruebas (node fondear)" % (falta_u / 1e6, falta_s / 1e9))
        import subprocess
        js = ("const W=require('@solana/web3.js'),S=require('@solana/spl-token'),fs=require('fs');(async()=>{const c=new W.Connection(process.env.RPC,'confirmed');"
              "const k=W.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.KP,'utf8'))));const b=new W.PublicKey(process.env.BUYER),m=new W.PublicKey(process.env.MINT);"
              "const tx=new W.Transaction();const u=BigInt(process.env.FU),s=Number(process.env.FS);"
              "if(u>0n){const fa=S.getAssociatedTokenAddressSync(m,k.publicKey),ta=S.getAssociatedTokenAddressSync(m,b);tx.add(S.createAssociatedTokenAccountIdempotentInstruction(k.publicKey,ta,b,m),S.createTransferCheckedInstruction(fa,m,ta,k.publicKey,u,6));}"
              "if(s>0)tx.add(W.SystemProgram.transfer({fromPubkey:k.publicKey,toPubkey:b,lamports:s}));console.log(await W.sendAndConfirmTransaction(c,tx,[k]));})().catch(e=>{console.error(String(e));process.exit(1)})")
        env = dict(os.environ, RPC=a.rpc, KP=os.path.expanduser("~/.config/chain-detective/sides/mainnet-pruebas.json"), BUYER=BUYER, MINT=USDC, FU=str(falta_u), FS=str(falta_s))
        r = subprocess.run(["node", "-e", js], env=env, capture_output=True, text=True, timeout=120)
        if r.returncode: die("fondeo falló: " + r.stderr[-300:])
        OUT["fondeo"] = {"sig": r.stdout.strip(), "usdc": falta_u / 1e6, "sol": falta_s / 1e9}; save(); log("fondeo", r.stdout.strip())
        b0 = {"buyer_usdc": usdc_of(BUYER), "buyer_sol": sol_of(BUYER), "seller_usdc": usdc_of(SELLER), "seller_sol": sol_of(SELLER)}
if b0["buyer_usdc"] < need_usdc: die("el comprador tiene %.6f USDC y los casos 1-3 necesitan %.6f (usa --fondear)" % (b0["buyer_usdc"] / 1e6, need_usdc / 1e6))
if 4 in casos and b0["buyer_sol"] < round(a.sol_swap * 1e9) * 0.9: die("el comprador no tiene SOL para el swap del caso 4 (usa --fondear)")
OUT["saldos_iniciales"] = b0; save()

def snap():
    return {"buyer": usdc_of(BUYER), "seller": usdc_of(SELLER), "treasury": token_acc_amount(CFG["treasury"]),
            "buyer_sol": sol_of(BUYER), "seller_sol": sol_of(SELLER), "operator_sol": sol_of(CFG["operator"])}
def expect(nombre, s0, s1, exp, allow_buyer_sol=False):
    d = {k: s1[k] - s0[k] for k in s0}
    ok = all(d[k] == v for k, v in exp.items())
    if not allow_buyer_sol: ok = ok and d["buyer_sol"] == 0
    ok = ok and d["seller_sol"] == 0 and d["operator_sol"] > -3_000_000
    log(("OK   " if ok else "FALLO"), nombre, "deltas", d, "esperado", exp)
    if not ok: raise RuntimeError("saldos inesperados tras: " + nombre)
    return d

# ---------------------------------------------------------------- anuncios
def clonar(src):
    env = {}
    for l in open(os.path.expanduser("~/.config/chain-detective/sides/supabase.env")):
        if "=" in l: k, v = l.strip().split("=", 1); env[k] = v
    Ub = env["SUPABASE_URL"].rstrip("/") + "/rest/v1/"; K = env["SUPABASE_SERVICE_ROLE_KEY"]
    H = {"apikey": K, "authorization": "Bearer " + K, "content-type": "application/json", "prefer": "return=representation"}
    def req(m, p, body=None):
        return json.load(urllib.request.urlopen(urllib.request.Request(Ub + p, method=m, headers=H, data=json.dumps(body).encode() if body is not None else None), timeout=20))
    s = req("GET", "listings?id=eq.%s&select=*" % src)[0]
    if abs(float(s["price_usdc"]) - a.precio) > 1e-9: die("el anuncio fuente cuesta %s $, no %.2f" % (s["price_usdc"], a.precio))
    row = {k: v for k, v in s.items() if k not in ("id", "created_at", "updated_at", "status")}
    row["client_id"] = "prueba-mainnet-" + uuid.uuid4().hex[:8]
    n = req("POST", "listings", row)[0]; log("anuncio clonado", n["id"], n.get("status")); return n["id"]

# ---------------------------------------------------------------- navegador
from playwright.async_api import async_playwright
async def privy_click(pg):
    for fr in [pg.main_frame] + [f for f in pg.frames if "privy" in f.url]:
        try:
            loc = fr.locator("button").filter(has_text=re.compile(r"^(Approve|Confirm|Sign( and send)?|Sign transaction|Continue)$", re.I))
            if await loc.count() and await loc.first.is_enabled(): t = await loc.first.inner_text(); await loc.first.click(timeout=2000); log("PRIVY", t); return True
        except Exception: pass
    return False
async def abrir(p, estado):
    b = await p.chromium.launch(headless=True, args=["--no-proxy-server", "--disable-dev-shm-usage"])
    ctx = await b.new_context(storage_state=estado, viewport={"width": 390, "height": 844}, locale="en-US")
    pg = await ctx.new_page()
    await pg.goto(a.url, wait_until="domcontentloaded", timeout=60000); await pg.wait_for_timeout(3000)
    await pg.evaluate("localStorage.setItem('sides_paymode','real');localStorage.setItem('sides_paymode_ok','1');localStorage.setItem('sides_onb','1')")
    await pg.evaluate("realLogin()")
    for _ in range(40):
        await pg.wait_for_timeout(1000)
        u = await pg.evaluate("()=>S.user?{real:S.user.real,wallet:S.user.wallet}:null")
        if u and u.get("real"): break
    await pg.evaluate("closeM()")
    return b, ctx, pg, u
API = """async ([path, body]) => { const t = await SidesPrivy.getAccessToken();
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: Object.assign({ authorization: 'Bearer ' + t }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, j: await r.json().catch(() => null) }; }"""
async def api(pg, path, body=None):
    r = await pg.evaluate(API, [path, body]); return r["status"], r["j"]
async def firmar_y_enviar(pg, oid, tx, sign_with):
    task = asyncio.ensure_future(pg.evaluate("async ([oid,tx,w]) => RealUI.submit(oid, await RealUI.signTx(tx, w))", [oid, tx, sign_with]))
    for _ in range(120):
        if task.done(): break
        await privy_click(pg); await asyncio.sleep(1.5)
    st = await task; log("submit ->", st); return st
async def esperar_estado(pg, oid, estados, seg=180):
    for _ in range(seg // 3):
        s, j = await api(pg, "/api/orders?id=" + oid)
        o = (j or {}).get("order") or {}
        if o.get("state") in estados and not o.get("confirming"): return o
        await asyncio.sleep(3)
    raise RuntimeError("el pedido %s no llegó a %s" % (oid, estados))
async def comprar(pg, lid):
    s, j = await api(pg, "/api/orders", {"listing_id": lid})
    if s >= 300: raise RuntimeError("crear pedido: %s %s" % (s, j))
    oid = j["order"]["id"]
    try:
        if j.get("sign_with") != BUYER: raise RuntimeError("sign_with no es el comprador esperado: %s" % j.get("sign_with"))
        if j["order"].get("network") not in (None, "mainnet"): raise RuntimeError("el pedido dice red " + str(j["order"].get("network")))
        check_create_tx(j["tx"], U)
    except Exception:
        await api(pg, "/api/orders?action=cancel", {"id": oid}); raise
    st = await firmar_y_enviar(pg, oid, j["tx"], j["sign_with"])
    o = await esperar_estado(pg, oid, ["paid"])
    return oid, o
async def confirmar(pg, oid):
    s, j = await api(pg, "/api/orders?action=prepare", {"id": oid, "op": "confirm"})
    if s >= 300 or not j.get("tx"): raise RuntimeError("prepare confirm: %s %s" % (s, j))
    await firmar_y_enviar(pg, oid, j["tx"], j["sign_with"]); return await esperar_estado(pg, oid, ["released"])
async def quejarse(pg, oid):
    s, j = await api(pg, "/api/orders?action=report", {"id": oid, "reason": "Other", "detail": "Prueba controlada de Sides en mainnet (plan de pruebas)"})
    if s >= 300: raise RuntimeError("report: %s %s" % (s, j))
    if j.get("tx"): await firmar_y_enviar(pg, oid, j["tx"], j["sign_with"])
    return await esperar_estado(pg, oid, ["dispute"])
async def resolver(p, oid, pct):
    if a.estado_admin:
        b, ctx, pg, u = await abrir(p, a.estado_admin)
        try:
            s, j = await api(pg, "/api/admin", {"action": "resolve", "order_id": oid, "seller_pct": pct})
            if s >= 300: raise RuntimeError("resolve: %s %s" % (s, j))
        finally: await b.close()
    else:
        log(">>> Redox: resuelve el pedido %s en el panel de arbitraje con %d %% al vendedor. Espero hasta 30 min…" % (oid, pct))
    deadline = time.time() + 1800
    while time.time() < deadline:
        b, ctx, pg, u = await abrir(p, a.estado_comprador)
        try:
            s, j = await api(pg, "/api/orders?id=" + oid); o = (j or {}).get("order") or {}
            if o.get("state") in ("released", "refunded"): return o
        finally: await b.close()
        await asyncio.sleep(20)
    raise RuntimeError("la disputa no se resolvió a tiempo")
async def swap_sol(pg, lid):
    await pg.evaluate("location.hash='#market'")
    for _ in range(20):
        ok = await pg.evaluate("id=>S.listings.some(l=>l.id===id||l.remote===id)", lid)
        if ok: break
        await pg.evaluate("RealUI.sync&&RealUI.sync()"); await pg.wait_for_timeout(1500)
    lid2 = await pg.evaluate("id=>{const l=S.listings.find(x=>x.remote===id||x.id===id);return l?l.id:null}", lid)
    await pg.evaluate("id=>openBuy(id)", lid2); await pg.wait_for_timeout(1500)
    await pg.click("[data-rbuy]"); await pg.wait_for_selector('[data-anytk="%s"]' % WSOL, timeout=60000)
    await pg.click('[data-anytk="%s"]' % WSOL); await pg.wait_for_selector("[data-anyswap]", timeout=60000)
    q = await pg.inner_text("#anyQ"); log("QUOTE", q[:200].replace("\n", " | "))
    await pg.click("[data-anyswap]"); fin = ""
    for i in range(120):
        await pg.wait_for_timeout(1500); await privy_click(pg)
        fin = (await pg.inner_text("#anyQ")) if await pg.locator("#anyQ").count() else ""
        if "Swapped" in fin or "failed" in fin.lower() or "Not sent" in fin or "Try again" in fin: break
    links = await pg.evaluate("()=>[...document.querySelectorAll('#anyQ a')].map(x=>x.href)")
    if "Swapped" not in fin: raise RuntimeError("swap no completado: " + fin[:200])
    return links

async def main():
    lids = anuncios[:]
    async with async_playwright() as p:
        for n, caso in enumerate(casos):
            lid = lids[n] if n < len(lids) else clonar(a.clonar_de)
            R = OUT["casos"][str(caso)] = {"que": CASOS[caso], "anuncio": lid}; save()
            log("=== CASO %d: %s · anuncio %s" % (caso, CASOS[caso], lid))
            b, ctx, pg, u = await abrir(p, a.estado_comprador)
            try:
                if not u or u.get("wallet") != BUYER: raise RuntimeError("la sesión no es del comprador esperado: %s" % u)
                s0 = snap()
                if caso == 4:
                    R["swap_links"] = await swap_sol(pg, lid)
                    s_sw = snap(); R["swap_usdc_recibido"] = (s_sw["buyer"] - s0["buyer"]) / 1e6
                    if s_sw["buyer"] - s0["buyer"] <= 0: raise RuntimeError("el swap no dio USDC al comprador")
                    s0 = s_sw
                oid, o = await comprar(pg, lid); R["pedido"] = oid
                s1 = snap(); R["compra"] = expect("caso %d · compra" % caso, s0, s1, {"buyer": -(U + BF), "seller": 0, "treasury": 0})
                if caso in (1, 4):
                    await quejarse(pg, oid); s1b = snap()
                    expect("caso %d · queja (congelado)" % caso, s1, s1b, {"buyer": 0, "seller": 0, "treasury": 0})
                    o = await confirmar(pg, oid); s2 = snap()
                    R["liquidacion"] = expect("caso %d · queja retirada (it works now)" % caso, s1b, s2, {"buyer": 0, "seller": U - SF, "treasury": BF + SF})
                else:
                    await quejarse(pg, oid); s1b = snap()
                    expect("caso %d · queja (congelado)" % caso, s1, s1b, {"buyer": 0, "seller": 0, "treasury": 0})
                    await b.close(); b = None
                    o = await resolver(p, oid, PCT[caso]); s2 = snap()
                    bps = PCT[caso] * 100
                    to_s = mul_bps(U, bps) - mul_bps(SF, bps); to_t = mul_bps(SF, bps) + mul_bps(BF, bps); to_b = U + BF - to_s - to_t
                    R["liquidacion"] = expect("caso %d · árbitro %d %%" % (caso, PCT[caso]), s1b, s2, {"buyer": to_b, "seller": to_s, "treasury": to_t})
                R["estado_final"] = o.get("state"); R["firmas"] = o.get("sigs"); R["ok"] = True
            except Exception as e:
                R["ok"] = False; R["error"] = str(e)[:500]; save(); log("CASO %d FALLÓ: %s" % (caso, e)); raise
            finally:
                if b: await b.close()
                save()
    sf = snap(); OUT["saldos_finales"] = sf
    OUT["gasto_neto_usdc_comprador"] = (b0["buyer_usdc"] - sf["buyer"]) / 1e6; save()
    log("TODO OK · resultado en", a.out)

asyncio.run(main())
