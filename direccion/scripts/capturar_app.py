#!/usr/bin/env python3
"""Pasada base de QA humana sobre la app PUBLICADA (sides-preview), sin IA. Dirección de Dentro (Redox, 9-dic-2026).

Hace lo que haría una persona con el dedo o el ratón, en móvil 390 táctil y escritorio 1280, sin sesión y (si hay
sesión de pruebas guardada) con sesión:
  - abre el mercado y hace una captura;
  - busca UN ejemplo de CADA tipo de tarjeta publicado (entrada / QR de side event × con o sin colateral ×
    propia / de otro × vendida × real / ejemplo) y de cada uno: captura de la tarjeta, CLIC REAL (tap en móvil) en
    la tarjeta, captura de la hoja que se abre, comprueba que la hoja es la del anuncio pulsado y la cierra con su X;
  - con sesión: abre «Make offer», pulsa y escribe dentro de la hoja y comprueba que no se abre otra cosa;
    abre la campana; NUNCA envía nada (no mueve dinero, ni de prueba);
  - visita Mapa, Vender, Entradas y Guía (clic en la barra de pestañas);
  - apunta textos vigilados por tipo de tarjeta/hoja («You pay», «Tickets by», «Sides», «Real mode», «mainnet»…),
    desbordes horizontales y errores JS.
Salida: <dir>/hechos.json + PNG. Es la base que reciben el jefe del área y el CEO; el jefe añade sus propios clics.

Uso: capturar_app.py --dir /ruta/salida [--url https://sides-preview.vercel.app/] [--solo-visitante]
Variables: DENTRO_SESION_DIR (carpeta con estado_comprador.json de Playwright; NUNCA va al repo), DENTRO_URL.
No imprime cookies ni tokens.
"""
import argparse, asyncio, json, os, time

ARGS = ['--no-proxy-server', '--disable-dev-shm-usage', '--renderer-process-limit=2', '--js-flags=--max-old-space-size=384']
VIGILADAS = ['You pay', 'Tickets by', 'held by Dentro', 'Sides', 'Real mode', 'mainnet', 'Mainnet', 'undefined', 'NaN', '[object Object]']
SESIONES = [('comprador', 'estado_comprador.json')]

JS_TIPOS = r"""()=>{const out={};const L=(S.listings||[]).filter(l=>{try{return vis(l)}catch(e){return true}});
 for(const l of L){const k=[l.kind==='qr'?'qr':'entrada',(l.coll&&+l.coll.usdc>0)?'colateral':'sin-colateral',l.seller===ME?'propia':'de-otro',l.sold?'vendida':'a-la-venta',l.real?'real':'ejemplo'].join('·');
  if(!out[k])out[k]={id:l.id,ev:l.ev,kind:l.kind}}
 return out}"""

JS_TEXTO_VISIBLE = r"""(sel)=>{const e=document.querySelector(sel);if(!e)return null;const k=e.cloneNode(true);
 k.querySelectorAll('.vh,[hidden],script,style').forEach(x=>x.remove());return (k.innerText||k.textContent||'').replace(/\s+/g,' ').trim()}"""

JS_DESBORDE = r"""(sel)=>{const r=[];document.querySelectorAll(sel+' *').forEach(x=>{if(x.scrollWidth>x.clientWidth+1&&getComputedStyle(x).overflowX==='visible'&&x.clientWidth>0&&getComputedStyle(x).whiteSpace!=='normal')r.push(String(x.className||x.tagName))});
 return {pagina:document.documentElement.scrollWidth>innerWidth+1,elementos:r.slice(0,8)}}"""

JS_MODAL_ABIERTO = "()=>{const m=document.getElementById('m');return !!m&&getComputedStyle(m).display!=='none'&&m.getBoundingClientRect().height>0&&!!document.querySelector('#mBody *')}"


def vigiladas(txt):
    return {w: txt.count(w) for w in VIGILADAS if txt and w in txt}


class Pasada:
    def __init__(self, out, url):
        self.out, self.url = out, url
        self.hechos = {'url': url, 'inicio': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'pasos': [], 'errores_js': [], 'fallos': []}

    def paso(self, **kw):
        self.hechos['pasos'].append(kw)
        marca = 'FALLA ' if kw.get('ok') is False else ('OK    ' if kw.get('ok') else 'DATO  ')
        print(marca + kw.get('que', ''), str(kw.get('nota') or kw.get('vigiladas') or '')[:160], flush=True)
        if kw.get('ok') is False:
            self.hechos['fallos'].append(kw.get('que'))

    async def contexto(self, b, w, estado=None):
        mob = w < 500
        kw = dict(viewport={'width': w, 'height': 844 if mob else 800}, locale='en-US', is_mobile=mob, has_touch=mob,
                  device_scale_factor=2 if mob else 1, timezone_id='Europe/Madrid', service_workers='block')
        if estado:
            kw['storage_state'] = estado
        c = await b.new_context(**kw)
        await c.add_init_script("try{localStorage.setItem('sides_onb','1');localStorage.setItem('sides_inst','yes')}catch(e){}")
        return c

    async def tocar(self, pg, sel, movil):
        """Clic real: tap en móvil (pantalla táctil), clic de ratón en escritorio."""
        el = None
        for x in await pg.query_selector_all(sel):
            if await x.is_visible():
                el = x
                break
        if not el:
            return False
        await el.scroll_into_view_if_needed()
        await pg.wait_for_timeout(250)
        if movil:
            await el.tap()
        else:
            await el.click()
        return True

    async def cap(self, pg, nombre, el=None):
        ruta = os.path.join(self.out, nombre + '.png')
        try:
            if el:
                await el.screenshot(path=ruta)
            else:
                await pg.screenshot(path=ruta)
            return ruta
        except Exception as e:
            return f'(sin captura: {type(e).__name__})'

    async def cerrar(self, pg):
        try:
            await pg.evaluate('closeM()')
        except Exception:
            pass
        await pg.wait_for_timeout(400)

    async def entrar(self, pg, con_sesion):
        await pg.goto(self.url + '#market', wait_until='domcontentloaded', timeout=90000)
        await pg.wait_for_selector('#evTabs .evt', timeout=60000)
        await pg.wait_for_timeout(2500)
        if not con_sesion:
            return True
        try:
            await pg.evaluate('()=>{realLogin();return 1}')
        except Exception:
            pass
        for _ in range(40):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate('()=>!!(typeof S!=="undefined"&&S.user&&S.user.real)'):
                break
        await self.cerrar(pg)
        await pg.wait_for_timeout(2500)
        return await pg.evaluate('()=>!!(typeof S!=="undefined"&&S.user&&S.user.real)')

    async def tarjetas(self, pg, tag, movil):
        tipos = await pg.evaluate(JS_TIPOS)
        self.paso(que=f'{tag} tipos de tarjeta publicados', ok=bool(tipos), nota=', '.join(sorted(tipos)))
        for tipo, l in sorted(tipos.items()):
            try:
                await self.un_tipo(pg, tag, movil, tipo, l)
            except Exception as e:   # la campana repinta el mercado cada 30 s: un elemento puede desaparecer
                self.paso(que=f'{tag} tarjeta {tipo}: prueba interrumpida', ok=False, nota=f'{type(e).__name__}: {str(e)[:160]}')
                await self.cerrar(pg)
        return tipos

    async def un_tipo(self, pg, tag, movil, tipo, l):
        if True:
            t = tipo.replace('·', '_')
            await self.cerrar(pg)
            await pg.evaluate("(a)=>{S.ev=a.ev;S.kind=a.kind==='qr'?'qr':'all';S.focus=null;Object.assign(S.f,{q:'',tier:'all',day:'all',max:'any',trusted:false,saved:false,coll:false,view:'list'});"
                              "try{save()}catch(e){};renderMarket()}", l)
            await pg.wait_for_timeout(900)
            sel = f'#listings [data-lst="{l["id"]}"]'
            card = await pg.query_selector(sel)
            if not card:
                self.paso(que=f'{tag} tarjeta {tipo}: visible en el mercado', ok=False, nota='no aparece en #listings')
                return
            await card.scroll_into_view_if_needed(); await pg.wait_for_timeout(300)
            txt = await pg.evaluate(JS_TEXTO_VISIBLE, sel)
            des = await pg.evaluate(JS_DESBORDE, sel)
            cap = await self.cap(pg, f'{tag}_tarjeta_{t}', card)
            self.paso(que=f'{tag} tarjeta {tipo}', ok=None, texto=txt, vigiladas=vigiladas(txt), desborde=des, captura=cap)
            # clic real en el título de la tarjeta -> la hoja tiene que ser la de ESTE anuncio
            okc = await self.tocar(pg, sel + ' h3', movil)
            await pg.wait_for_timeout(1300)
            abierta = await pg.evaluate(JS_MODAL_ABIERTO)
            h2 = await pg.evaluate("()=>{const h=document.querySelector('#mBody h2');return h?h.textContent.trim():''}")
            titulo = await pg.evaluate("(id)=>{const l=S.listings.find(x=>x.id===id);return l?title(l):''}", l['id'])
            stxt = await pg.evaluate(JS_TEXTO_VISIBLE, '#mBody') or ''
            sdes = await pg.evaluate(JS_DESBORDE, '#mBody')
            scap = await self.cap(pg, f'{tag}_hoja_{t}')
            self.paso(que=f'{tag} hoja de {tipo} (clic en la tarjeta abre ESE anuncio)', ok=bool(okc and abierta and titulo and titulo in h2),
                      nota=f'h2={h2!r} esperado={titulo!r}', texto=stxt, vigiladas=vigiladas(stxt), desborde=sdes, captura=scap)
            if await pg.query_selector('#mBody [data-close]'):
                await self.tocar(pg, '#mBody [data-close]', movil); await pg.wait_for_timeout(700)
                self.paso(que=f'{tag} hoja de {tipo}: la X la cierra', ok=not await pg.evaluate(JS_MODAL_ABIERTO))

    async def oferta(self, pg, tag, movil, tipos):
        cand = [v for k, v in tipos.items() if 'de-otro' in k and 'a-la-venta' in k and 'real' in k]
        if not cand:
            self.paso(que=f'{tag} oferta: hay anuncio real de otro vendedor', ok=False); return
        l = cand[0]
        await self.cerrar(pg)
        await pg.evaluate("(a)=>{S.ev=a.ev;S.kind='all';renderMarket()}", l); await pg.wait_for_timeout(900)
        await self.tocar(pg, f'#listings [data-lst="{l["id"]}"] h3', movil); await pg.wait_for_timeout(1300)
        if not await self.tocar(pg, '#mBody [data-ofr]', movil):
            self.paso(que=f'{tag} oferta: botón Make offer en la hoja', ok=False, captura=await self.cap(pg, f'{tag}_oferta_sin_boton')); return
        await pg.wait_for_timeout(1000)
        h2 = await pg.evaluate("()=>{const h=document.querySelector('#mBody h2');return h?h.textContent.trim():''}")
        cap1 = await self.cap(pg, f'{tag}_oferta_hoja')
        escrito = False
        if await pg.query_selector('#mBody input'):
            await self.tocar(pg, '#mBody input', movil); await pg.wait_for_timeout(300)
            await pg.fill('#mBody input', ''); await pg.keyboard.type('5'); await pg.wait_for_timeout(600); escrito = True
        h2b = await pg.evaluate("()=>{const h=document.querySelector('#mBody h2');return h?h.textContent.trim():''}")
        txt = await pg.evaluate(JS_TEXTO_VISIBLE, '#mBody') or ''
        self.paso(que=f'{tag} oferta: pulsar y escribir dentro de la hoja no abre otra cosa', ok=bool(h2 and h2 == h2b and escrito),
                  nota=f'antes={h2!r} después={h2b!r}', texto=txt, vigiladas=vigiladas(txt),
                  captura=await self.cap(pg, f'{tag}_oferta_escrita'), captura_antes=cap1)
        await self.cerrar(pg)

    async def campana(self, pg, tag, movil):
        for sel in ('#bell', '[data-bell]', '.bell', 'button[aria-label*="otification"]'):
            if await pg.query_selector(sel):
                await self.tocar(pg, sel, movil); await pg.wait_for_timeout(1200)
                txt = await pg.evaluate("()=>document.body.innerText.replace(/\\s+/g,' ').slice(0,3000)") or ''
                self.paso(que=f'{tag} campana', ok=True, vigiladas=vigiladas(txt), captura=await self.cap(pg, f'{tag}_campana'))
                await self.cerrar(pg)
                await pg.keyboard.press('Escape')
                return
        self.paso(que=f'{tag} campana: botón encontrado', ok=False)

    async def pantallas(self, pg, tag, movil):
        await self.cerrar(pg)
        for s in ('map', 'sell', 'orders', 'guide', 'market'):
            ok = await self.tocar(pg, f'nav.tabbar a[data-s="{s}"], nav.top a[href="#{s}"], a[data-s="{s}"]', movil)
            if not ok:
                await pg.goto(self.url + '#' + s, wait_until='domcontentloaded')
            await pg.wait_for_timeout(1800)
            txt = await pg.evaluate("()=>document.body.innerText.replace(/\\s+/g,' ').slice(0,4000)")
            ancho = await pg.evaluate("()=>document.documentElement.scrollWidth>innerWidth+1")
            self.paso(que=f'{tag} pantalla {s}', ok=not ancho, nota='desborda en horizontal' if ancho else '',
                      vigiladas=vigiladas(txt), captura=await self.cap(pg, f'{tag}_pantalla_{s}'))

    async def una(self, b, w, sesion):
        movil = w < 500
        nombre, fichero = sesion if sesion else ('visitante', None)
        tag = f'{w}_{nombre}'
        ctx = await self.contexto(b, w, fichero)
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        try:
            dentro = await self.entrar(pg, bool(fichero))
            self.paso(que=f'{tag} entra' + (' con sesión' if fichero else ' sin sesión'), ok=bool(dentro), captura=await self.cap(pg, f'{tag}_mercado'))
            if not dentro:
                return
            tipos = await self.tarjetas(pg, tag, movil)
            if fichero:
                await self.oferta(pg, tag, movil, tipos)
                await self.campana(pg, tag, movil)
            await self.pantallas(pg, tag, movil)
        except Exception as e:
            self.paso(que=f'{tag} pasada interrumpida', ok=False, nota=f'{type(e).__name__}: {str(e)[:200]}', captura=await self.cap(pg, f'{tag}_error'))
        finally:
            self.hechos['errores_js'] += [f'{tag}: {x}' for x in errs]
            await ctx.close()


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', required=True)
    ap.add_argument('--url', default=os.environ.get('DENTRO_URL', 'https://sides-preview.vercel.app/'))
    ap.add_argument('--solo-visitante', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.dir, exist_ok=True)
    for k in ('HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'all_proxy'):
        os.environ.pop(k, None)
    sdir = os.path.expanduser(os.environ.get('DENTRO_SESION_DIR', '~/.local/share/sides-privado/flujo'))
    sesiones = [None]
    if not a.solo_visitante:
        sesiones += [(n, os.path.join(sdir, f)) for n, f in SESIONES if os.path.exists(os.path.join(sdir, f))]
    P = Pasada(a.dir, a.url)
    P.hechos['sesiones'] = ['visitante'] + [s[0] for s in sesiones if s]
    P.hechos['limites'] = [] if len(sesiones) > 1 else ['Sin sesión de pruebas guardada (DENTRO_SESION_DIR): solo se probó sin sesión.']
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(args=ARGS)
        for w in (390, 1280):
            for s in sesiones:
                await P.una(b, w, s)
        await b.close()
    P.hechos['fin'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    json.dump(P.hechos, open(os.path.join(a.dir, 'hechos.json'), 'w'), ensure_ascii=False, indent=1)
    print('hechos:', os.path.join(a.dir, 'hechos.json'), '· fallos:', len(P.hechos['fallos']), '· errores JS:', len(P.hechos['errores_js']))


if __name__ == '__main__':
    asyncio.run(main())
