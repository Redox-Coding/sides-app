#!/usr/bin/env python3
"""🎬 Dirección de Dentro: revisión cruzada de lo que se publica en la app de pruebas (Redox, 9-dic-2026).

«Aplicar la estructura de CEO y revisiones cruzadas también en la app de Dentro, para que alguien revise los cambios y
verifique si se han aplicado y si cumplen el criterio de calidad.»

Qué hace en cada pasada (cron cada 15 min con flock; sin IA si no hay PR nueva):
  1. Busca PRs FUSIONADAS en main (desde INICIO) que no tengan veredicto en la rama de estado (direccion-estado,
     fichero direccion/veredictos/PR-<n>.json). Las PR que solo tocan direccion/ no se revisan; las que no cambian la
     app (solo docs/capturas) reciben un veredicto «➖ no aplica» sin gastar IA.
  2. Revisión cruzada: R revisa las PR de V y V las de R. Las propias solo si el otro está sin cuota o la PR lleva
     más de 45 min fusionada sin veredicto. Candado direccion/veredictos/PR-<n>.lock (20 min) para no duplicar.
  3. Espera a que la PR esté PUBLICADA en sides-preview (compara index.html y sw.js servidos con los de main).
  4. Pasada base sin IA (capturar_app.py): clics reales en móvil 390 táctil y escritorio 1280, con y sin sesión,
     cada tipo de tarjeta publicado y su hoja.
  5. Jefe del área (modelo barato) revisa con sus propios clics en la app publicada; si lo aprueba, el CEO (modelo
     fuerte) lo juzga como usuario con CRITERIO.md. Salidas: ✅ aprobado · 🔁 devuelto · 🙋 a decidir.
  6. Guarda el veredicto (y hasta 8 capturas reducidas) en la rama de estado; en R marca FEEDBACK.md
     («· 🎬 revisado» o «pendiente · 🔁 CEO: motivo») y avisa al trabajador por su cola.
Aprendizaje (solo R): si llegan feedbacks nuevos de personas y hay ✅ del CEO recientes, el CEO decide si alguno
corrige algo que aprobó (🔧) y lo apunta en la rama de estado; --volcar-aprendizaje (diario) lo pasa a CRITERIO.md y
jefes/*.md con una PR a main.

Uso:
  revision_direccion.py                          # pasada normal (cron)
  revision_direccion.py --prs 265,266            # revisar esas PR ya fusionadas (ignora INICIO y el turno cruzado)
  revision_direccion.py --prs 266 --rehacer      # repetir aunque ya tenga veredicto
  revision_direccion.py --en-seco                # dice qué haría, sin gastar IA ni escribir
  revision_direccion.py --volcar-aprendizaje     # diario: aplica ✅/🔧 acumulados a CRITERIO.md y jefes (PR a main)
Variables (sin claves en el repo): REVISION_QUIEN=R|V · DENTRO_REPO (Redox-Coding/sides-app) · DENTRO_ESTADO
(~/.dentro-direccion) · DENTRO_CLON (clon local; por defecto la raíz de este repo) · DENTRO_URL · DENTRO_SESION_DIR ·
DENTRO_PRUEBAS · DENTRO_FEEDBACK_MD (solo R) · DENTRO_COLA · DENTRO_AUTORES_R (Redox-Coding) · OPENCLAW_BIN ·
OPENCLAW_AGENT (onchain) · MODELO_JEFE · MODELO_CEO · GITHUB_TOKEN/GH_TOKEN (si no, «gh auth token»).
DENTRO_TURNOS=manual: no llama al CLI; deja el mensaje del turno en <salida>.mensaje.md y ESTADO/turno_pendiente.json y
para; quien lo lance (p. ej. un agente con sessions_spawn y el modelo indicado) escribe <salida> y se vuelve a correr.
Nunca imprime tokens.
"""
import argparse, base64, datetime as dt, fcntl, hashlib, json, os, re, shutil, subprocess, sys, time, urllib.error, urllib.request

DIR = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get('DENTRO_REPO', 'Redox-Coding/sides-app')
QUIEN = os.environ.get('REVISION_QUIEN', 'R').strip().upper()
OTRO = 'V' if QUIEN == 'R' else 'R'
ESTADO = os.path.expanduser(os.environ.get('DENTRO_ESTADO', '~/.dentro-direccion'))
CLON = os.path.expanduser(os.environ.get('DENTRO_CLON') or os.path.dirname(os.path.dirname(DIR)))
URL = os.environ.get('DENTRO_URL', 'https://sides-preview.vercel.app/')
PRUEBAS = os.path.expanduser(os.environ.get('DENTRO_PRUEBAS') or os.path.join(ESTADO, 'pruebas'))
FEEDBACK_MD = os.path.expanduser(os.environ.get('DENTRO_FEEDBACK_MD', '')) if QUIEN == 'R' else ''
COLA = os.path.expanduser(os.environ.get('DENTRO_COLA') or os.path.join(ESTADO, 'direccion-cola.json'))
AUTORES_R = [x.strip().lower() for x in os.environ.get('DENTRO_AUTORES_R', 'Redox-Coding').split(',') if x.strip()]
_OC = '/home/molt/.openclaw/tmp/agent-cli/openclaw'
OPENCLAW = os.environ.get('OPENCLAW_BIN') or (_OC if os.path.exists(_OC) else shutil.which('openclaw') or 'openclaw')
AGENTE = os.environ.get('OPENCLAW_AGENT', 'onchain')
MODELO_JEFE = os.environ.get('MODELO_JEFE', 'anthropic/claude-sonnet-5')
MODELO_CEO = os.environ.get('MODELO_CEO', 'anthropic/claude-opus-5-5')
RAMA_ESTADO = 'direccion-estado'
INICIO = '2026-12-08T22:13:00Z'          # puesta en marcha: lo fusionado tras #268 (#265-#268 se revisaron a mano con --prs)
CANDADO_S = 20 * 60
ESPERA_PROPIAS_S = 45 * 60
MAX_POR_PASADA = 1                       # cada revisión lleva clics reales: una por pasada
EST = os.path.join(ESTADO, 'estado.json')
LOCK_FEEDBACK = os.environ.get('DENTRO_FEEDBACK_LOCK', '/tmp/volcar_feedback_dentro.lock')
PAUSA = os.path.join(ESTADO, 'pausa.json')
FALLOS_LOG = os.path.join(ESTADO, 'fallos.log')
RE_CUOTA = re.compile(r'usage limit|rate.?limit|quota|cuota|too many requests|\b429\b|out of credits|insufficient|overloaded', re.I)
RE_MIN = re.compile(r'(?:in|en)\s*~?\s*(\d+)\s*min', re.I)
SOLO_DOCS = re.compile(r'^(docs/|direccion/|capturas/|programa/pruebas/|README|AGENTS|.*\.md$)')
AREAS = {   # palabras en el título/cuerpo y rutas tocadas -> área del jefe
    'pagos': {'t': ['offer', 'escrow', 'pay', 'payment', 'collateral', 'refund', 'usdc', 'fee', 'price', 'checkout', 'buy',
                    'oferta', 'cobro', 'dinero', 'mainnet', 'devnet', 'swap', 'wallet', 'sweep', 'dispute', 'release'],
              'f': ['api/_offers', 'api/_escrow', 'api/_chain', 'api/orders', 'api/pay', 'api/_collateral', 'programa/',
                    'web/pay.js', 'web/collateral.js', 'supabase/']},
    'visual': {'t': ['logo', 'design', 'colour', 'color', 'background', 'card', 'bar', 'layout', 'animation', 'motion',
                     'icon', 'font', 'theme', 'look', 'brand', 'marca', 'diseño', 'fondo'],
               'f': ['web/icons', 'web/avatars', 'web/manifest', 'marca/']},
    'tecnico': {'t': ['cache', 'bust', 'sw ', 'service worker', 'timeout', 'error', 'perf', 'speed', 'crash', 'ci', 'deploy',
                      'version', 'rpc', 'api limit', 'function'],
                'f': ['web/sw.js', 'vercel.json', 'tools/', '.github/', 'package']},
    'experiencia': {'t': ['click', 'tap', 'sheet', 'flow', 'text', 'copy', 'notification', 'bell', 'map', 'sell', 'guide',
                          'confirm', 'mobile', 'onboarding', 'filter', 'search', 'chat', 'profile', 'login', 'sign'],
                    'f': ['web/app.js', 'web/real.js', 'web/inbox.js', 'web/guide.js', 'web/flows.js', 'web/visitor.js']},
}
NOMBRE_AREA = {'experiencia': '🧭 Experiencia y QA humana', 'visual': '🎨 Visual y marca',
               'pagos': '💸 Pagos, escrow y contrato', 'tecnico': '⚙️ Técnico'}
SALIDA = {'aprobado': '✅', 'devuelto': '🔁', 'decidir': '🙋', 'no aplica': '➖'}
LLAMADA_OK = False


def log(*a):
    print(time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), *a, flush=True)


def corto(s, n):
    s = ' '.join(str(s).split())
    return s if len(s) <= n else s[:n - 1].rstrip() + '…'


def ahora_iso():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def iso_ts(s):
    try:
        return dt.datetime.strptime(s, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=dt.timezone.utc).timestamp()
    except Exception:
        return None


def git(*a, cwd=None):
    return subprocess.run(['git', '-C', cwd or CLON, *a], capture_output=True, text=True, timeout=180)


# ---------------- GitHub (token por entorno o gh; nunca se imprime) ----------------
_TOK = None


def token():
    global _TOK
    if _TOK is None:
        _TOK = (os.environ.get('GITHUB_TOKEN') or os.environ.get('GH_TOKEN') or '').strip()
        if not _TOK:
            gh = shutil.which('gh') or os.path.expanduser('~/.local/bin/gh')
            r = subprocess.run([gh, 'auth', 'token'], capture_output=True, text=True, timeout=30)
            _TOK = r.stdout.strip()
    return _TOK


def api(metodo, ruta, cuerpo=None):
    url = ruta if ruta.startswith('http') else f'https://api.github.com/repos/{REPO}{ruta}'
    req = urllib.request.Request(url, data=json.dumps(cuerpo).encode() if cuerpo is not None else None, method=metodo,
                                 headers={'Authorization': 'Bearer ' + token(), 'Accept': 'application/vnd.github+json',
                                          'User-Agent': 'dentro-direccion'})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            t = r.read()
            return r.status, (json.loads(t) if t else {})
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b'{}')
        except ValueError:
            return e.code, {}


# ---------------- Rama de estado (veredictos, candados, cuota, colas): no despliega ni avisa al grupo ----------------
def asegurar_rama_estado():
    s, _ = api('GET', f'/branches/{RAMA_ESTADO}')
    if s == 200:
        return True
    s, ref = api('GET', '/git/ref/heads/main')
    if s != 200:
        log('no leo main', s); return False
    s, _ = api('POST', '/git/refs', {'ref': f'refs/heads/{RAMA_ESTADO}', 'sha': ref['object']['sha']})
    log('rama de estado creada', RAMA_ESTADO, s)
    return s in (200, 201)


def leer(ruta):
    """(texto, sha) del fichero en la rama de estado, o (None, None)."""
    s, d = api('GET', f'/contents/{ruta}?ref={RAMA_ESTADO}')
    if s != 200 or not isinstance(d, dict) or 'content' not in d:
        return None, None
    return base64.b64decode(d['content']).decode('utf-8', 'replace'), d.get('sha')


def leer_json(ruta, defecto=None):
    t, sha = leer(ruta)
    try:
        return (json.loads(t) if t else defecto), sha
    except ValueError:
        return defecto, sha


def escribir(ruta, datos, mensaje, sha=None):
    """datos: str o bytes. sha=None -> crea (falla si ya existe: así el candado es atómico)."""
    if isinstance(datos, str):
        datos = datos.encode()
    cuerpo = {'message': mensaje, 'branch': RAMA_ESTADO, 'content': base64.b64encode(datos).decode(),
              'committer': {'name': 'Chain Detective' if QUIEN == 'R' else 'Agente V', 'email': 'direccion@dentro.invalid'}}
    if sha:
        cuerpo['sha'] = sha
    s, _ = api('PUT', f'/contents/{ruta}', cuerpo)
    return s


def borrar(ruta):
    _t, sha = leer(ruta)
    if sha:
        api('DELETE', f'/contents/{ruta}', {'message': f'Dirección: fuera {ruta.rsplit("/", 1)[-1]} ({QUIEN})', 'sha': sha, 'branch': RAMA_ESTADO})


def listar_veredictos():
    s, d = api('GET', f'/contents/direccion/veredictos?ref={RAMA_ESTADO}')
    return {x['name']: x for x in d} if s == 200 and isinstance(d, list) else {}


def sin_cuota(quien):
    c, _ = leer_json('direccion/cuota.json', {})
    t = iso_ts(((c or {}).get(quien) or {}).get('sin_cuota_hasta') or '')
    return bool(t and t > time.time())


def poner_cuota(hasta_iso):
    c, sha = leer_json('direccion/cuota.json', {})
    c = c or {}
    if (c.get(QUIEN) or {}).get('sin_cuota_hasta') == hasta_iso:
        return
    c.setdefault('R', {'sin_cuota_hasta': None}); c.setdefault('V', {'sin_cuota_hasta': None})
    c[QUIEN] = {'sin_cuota_hasta': hasta_iso}
    log('cuota.json', QUIEN, hasta_iso or 'ok', escribir('direccion/cuota.json', json.dumps(c, indent=2) + '\n', f'Dirección: cuota {QUIEN} → {hasta_iso or "ok"}', sha))


def poner_candado(n):
    ruta = f'direccion/veredictos/PR-{n}.lock'
    viejo, sha = leer_json(ruta, None)
    if viejo:
        t = iso_ts(viejo.get('desde') or '')
        if t and time.time() - t < CANDADO_S and viejo.get('quien') != QUIEN:
            return False
    s = escribir(ruta, json.dumps({'quien': QUIEN, 'desde': ahora_iso()}), f'Dirección: candado PR-{n} ({QUIEN})', sha)
    return s in (200, 201)


# ---------------- PRs, área, publicado ----------------
def pr_info(n):
    s, p = api('GET', f'/pulls/{n}')
    if s != 200:
        return None
    s2, fs = api('GET', f'/pulls/{n}/files?per_page=100')
    p['ficheros'] = [f['filename'] for f in fs] if s2 == 200 else []
    return p


def prs_fusionadas():
    # 10-dic (auditoría de la sección Feedback): antes leía solo las 50 últimas cerradas; con ~60 PR fusionadas en un día las
    # más viejas sin veredicto se salían de la ventana y no se revisaban nunca. Ahora pagina hasta pasar INICIO (máx. 5 páginas).
    ini = iso_ts(INICIO)
    out, vistos = [], set()
    for pag in range(1, 6):
        s, ps = api('GET', f'/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100&page={pag}')
        if s != 200:
            log('no leo PRs', s, 'página', pag)
            if pag == 1:
                return []
            break
        for p in ps:
            if p.get('merged_at') and iso_ts(p['merged_at']) >= ini and p['number'] not in vistos:
                vistos.add(p['number']); out.append(p)
        if len(ps) < 100 or all(iso_ts(p.get('updated_at')) < ini for p in ps[-10:]):
            break
    return sorted(out, key=lambda p: p['number'])


def dueno(p):
    return 'R' if (p.get('user') or {}).get('login', '').lower() in AUTORES_R else 'V'


def area_de(p):
    txt = ((p.get('title') or '') + ' ' + (p.get('head', {}).get('ref') or '')).lower()
    puntos = {}
    for a, k in AREAS.items():
        puntos[a] = 2 * sum(1 for w in k['t'] if w in txt) + sum(1 for f in p['ficheros'] for r in k['f'] if f.startswith(r))
    mejor = max(puntos, key=lambda a: (puntos[a], a == 'experiencia'))
    return mejor if puntos[mejor] > 0 else 'experiencia'


def toca_app(p):
    return any(not SOLO_DOCS.match(f) for f in p['ficheros'])


def solo_direccion(p):
    return p['ficheros'] and all(f.startswith('direccion/') for f in p['ficheros'])


def servido(ruta):
    req = urllib.request.Request(URL.rstrip('/') + '/' + ruta.lstrip('/'), headers={'User-Agent': 'dentro-direccion', 'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def commit_publicado():
    """Commit de main cuyo web/index.html y web/sw.js coinciden con lo que sirve la app (el más nuevo)."""
    try:
        idx, sw = servido(''), servido('sw.js')
    except Exception as e:
        log('no leo la app publicada', type(e).__name__); return None
    for c in git('log', '--format=%H', '-n', '60', 'origin/main').stdout.split():
        a = subprocess.run(['git', '-C', CLON, 'show', f'{c}:web/index.html'], capture_output=True).stdout
        b = subprocess.run(['git', '-C', CLON, 'show', f'{c}:web/sw.js'], capture_output=True).stdout
        if a == idx and b == sw:
            return c
    return None


def publicado(p, c_pub):
    sha = p.get('merge_commit_sha')
    return bool(c_pub and sha and git('merge-base', '--is-ancestor', sha, c_pub).returncode == 0)


# ---------------- Feedback (R: FEEDBACK.md; V: espejo en la rama de estado) ----------------
RE_ENTRADA = re.compile(r'<!-- fb:([0-9a-f-]{36}) -->')


def feedback_md():
    if not FEEDBACK_MD or not os.path.exists(FEEDBACK_MD):
        return []
    t = open(FEEDBACK_MD, encoding='utf-8').read()
    out = []
    partes = t.split('\n---\n')
    for b in partes:
        m = RE_ENTRADA.search(b)
        if not m:
            continue
        g = lambda k: (re.search(r'- \*\*' + k + r':\*\* (.*)', b) or [None, ''])[1].strip()
        texto = '\n'.join(x[2:] for x in b.splitlines() if x.startswith('> ')).strip()
        cab = (re.search(r'^## (.*)$', b, re.M) or [None, ''])[1]
        cap = (re.search(r'\[(capturas/[^\]]+)\]', b) or [None, ''])[1]
        out.append({'id': m.group(1), 'id8': m.group(1)[:8], 'estado': g('Estado'), 'autor': g('Autor').split(' (')[0],
                    'pantalla': g('Pantalla'), 'cuando': cab.split(' · ')[0], 'texto': texto,
                    'captura': os.path.join(os.path.dirname(FEEDBACK_MD), cap) if cap else ''})
    return out


def feedback_de_pr(p, fbs):
    n = p['number']
    cuerpo = (p.get('title') or '') + ' ' + (p.get('body') or '')
    return [f for f in fbs if re.search(r'PR #?%d\b' % n, f['estado']) or f['id8'] in cuerpo]


def espejo_feedback(fbs, est):
    """R publica un índice (sin capturas) para que V pueda verificar qué prometía cada PR."""
    datos = [{k: f[k] for k in ('id8', 'estado', 'autor', 'pantalla', 'cuando', 'texto')} for f in fbs]
    h = hashlib.sha256(json.dumps(datos, ensure_ascii=False).encode()).hexdigest()
    if est.get('espejo') == h:
        return
    _t, sha = leer('direccion/feedback.json')
    if escribir('direccion/feedback.json', json.dumps(datos, ensure_ascii=False, indent=1), 'Dirección: espejo de feedback (R)', sha) in (200, 201):
        est['espejo'] = h


def marcar_feedback(v):
    """Solo R. ✅ -> «· 🎬 revisado»; 🔁 -> «pendiente · 🔁 CEO: motivo (era: …)»; 🙋 -> «· 🙋 CEO: pregunta»."""
    if not FEEDBACK_MD or not os.path.exists(FEEDBACK_MD) or not v.get('feedback'):
        return 0
    with open(LOCK_FEEDBACK, 'a') as lk:   # el mismo candado que el volcador */5: no se pisan
        try:
            fcntl.flock(lk, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            time.sleep(20)
            try:
                fcntl.flock(lk, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                log('FEEDBACK.md ocupado por el volcador: marco en la próxima pasada'); return -1
        return _marcar(v)


def _marcar(v):
    t = original = open(FEEDBACK_MD, encoding='utf-8').read()
    cambios = 0
    por_id = {(f.get('id') or '')[:8]: f for f in v.get('feedback') or [] if f.get('id')}
    motivo = corto('; '.join(v.get('motivos') or []) or v.get('linea') or '', 220)
    for id8, f in por_id.items():
        m = re.search(r'(<!-- fb:%s[0-9a-f-]* -->\n(?:.*\n){0,3}?- \*\*Estado:\*\* )(.*)' % re.escape(id8), t)
        if not m:
            continue
        viejo = m.group(2)
        pr = f"PR #{v['pr']}"
        if f'🎬 revisado ({pr})' in viejo or f'🔁 CEO ({pr})' in viejo or f'🙋 CEO ({pr})' in viejo:
            continue
        # 10-dic: se juzga POR FEEDBACK. Si el CEO vio ESTE feedback aplicado, una PR devuelta por otro no lo devuelve
        # (caso #280: logo b76ab9a2 aplicado, la PR volvió solo por 232b9268). Igual que tools/estado_feedback.py.
        if v['veredicto'] != 'decidir' and (f.get('aplicado') is True or (v['veredicto'] == 'aprobado' and f.get('aplicado') is not False)):
            nuevo = viejo + f' · 🎬 revisado ({pr})'
        elif v['veredicto'] == 'decidir':
            nuevo = viejo + f' · 🙋 CEO ({pr}): ' + corto(v.get('linea') or motivo, 200)
        else:
            nota = corto(f.get('nota') or motivo, 220)
            nuevo = f'pendiente · 🔁 CEO ({pr}): {nota} (era: {viejo})'
        t = t[:m.start(2)] + nuevo + t[m.end(2):]
        cambios += 1
    if cambios:
        if open(FEEDBACK_MD, encoding='utf-8').read() != original:
            log('FEEDBACK.md cambió mientras marcaba: reintento en la próxima pasada'); return 0
        tmp = FEEDBACK_MD + '.tmp'
        open(tmp, 'w', encoding='utf-8').write(t)
        os.replace(tmp, FEEDBACK_MD)
        gen = os.path.join(os.path.dirname(os.path.dirname(FEEDBACK_MD)), 'tools', 'volcar_feedback_a_documento.py')
        if os.path.exists(gen):
            subprocess.run([sys.executable, gen, '--html'], capture_output=True, timeout=240, cwd=os.path.dirname(os.path.dirname(gen)))
    return cambios


# ---------------- Colas de devoluciones (el trabajador las lee) ----------------
def a_cola_local(item):
    try:
        c = json.load(open(COLA))
    except Exception:
        c = {'nota': 'Devoluciones y preguntas del CEO de Dentro (direccion/README.md). El trabajador las atiende y borra.', 'items': []}
    if any(x.get('pr') == item['pr'] and x.get('fecha') == item['fecha'] for x in c['items']):
        return
    c['items'].append(item)
    os.makedirs(os.path.dirname(COLA) or '.', exist_ok=True)
    json.dump(c, open(COLA, 'w'), ensure_ascii=False, indent=1)


def avisar_trabajador(v):
    item = {'pr': v['pr'], 'titulo': v.get('titulo'), 'salida': v['salida'], 'veredicto': v['veredicto'], 'fecha': v['fecha'],
            'criterios': v.get('criterios'), 'linea': v.get('linea'), 'motivos': v.get('motivos'),
            'feedback': [f for f in v.get('feedback') or [] if f.get('aplicado') is False or v['veredicto'] != 'aprobado'],
            'veredicto_json': f"{RAMA_ESTADO}:direccion/veredictos/PR-{v['pr']}.json", 'revisado_por': v['revisado_por']}
    if v['dueno'] == QUIEN:
        a_cola_local(item)
    else:
        ruta = f"direccion/cola/{v['dueno']}.json"
        c, sha = leer_json(ruta, {'items': []})
        c = c or {'items': []}
        c['items'] = [x for x in c['items'] if x.get('pr') != v['pr']] + [item]
        escribir(ruta, json.dumps(c, ensure_ascii=False, indent=1), f"Dirección: devolución PR #{v['pr']} para {v['dueno']}", sha)


def recoger_cola_remota():
    ruta = f'direccion/cola/{QUIEN}.json'
    c, sha = leer_json(ruta, None)
    if not c or not c.get('items'):
        return
    for it in c['items']:
        a_cola_local(it)
    escribir(ruta, json.dumps({'items': []}, indent=1), f'Dirección: cola {QUIEN} recogida', sha)


# ---------------- Turnos de modelo ----------------
TURNOS = os.environ.get('DENTRO_TURNOS', 'cli')   # cli: openclaw agent (cron) · manual: deja el mensaje y para


class Pendiente(Exception):
    """Modo manual (DENTRO_TURNOS=manual): el turno lo lanza otro (p. ej. un agente con sessions_spawn) y se vuelve a correr."""


class SinIA(Exception):
    def __init__(self, minutos, es_cuota, resumen):
        super().__init__(resumen)
        self.minutos, self.es_cuota, self.resumen = minutos, es_cuota, resumen


def lanzar(sesion, modelo, mensaje, salida, respaldo=True):
    global LLAMADA_OK
    if TURNOS == 'manual':
        try:
            res = json.load(open(salida))
            LLAMADA_OK = True
            return res
        except Exception:
            pass
        open(salida + '.mensaje.md', 'w', encoding='utf-8').write(mensaje)
        json.dump({'sesion': sesion, 'modelo': modelo, 'mensaje': salida + '.mensaje.md', 'salida': salida},
                  open(os.path.join(ESTADO, 'turno_pendiente.json'), 'w'), indent=1)
        log('turno pendiente (manual)', sesion, modelo, salida + '.mensaje.md')
        raise Pendiente(sesion)
    if os.path.exists(salida):
        os.remove(salida)
    tmp = salida + '.mensaje.md'
    open(tmp, 'w', encoding='utf-8').write(mensaje)
    cmd = [OPENCLAW, 'agent', '--agent', AGENTE, '--session-key', f'agent:{AGENTE}:{sesion}', '--message-file', tmp,
           '--timeout', '1500', '--json', '--model', modelo]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=1600)
        txt, rc = (r.stdout or '') + '\n' + (r.stderr or ''), r.returncode
    except subprocess.TimeoutExpired:
        txt, rc = 'timeout del turno (1600 s)', -1
    try:
        res = json.load(open(salida))
        LLAMADA_OK = True
        return res
    except Exception:
        pass
    with open(FALLOS_LOG, 'a', encoding='utf-8') as f:
        f.write(f'{ahora_iso()} {sesion} rc={rc}\n{txt[-3000:]}\n---\n')
    es_cuota = bool(RE_CUOTA.search(txt))
    m = RE_MIN.search(txt)
    if rc != 0 or es_cuota:
        log('turno falló', sesion, corto(txt[-300:], 200))
        # 13-dic (Redox): sin cupo de Anthropic no se para el desarrollo. El mismo turno sigue con Grok.
        if respaldo and es_cuota and not str(modelo).startswith('xai/'):
            log('cupo', modelo, '→ xai/grok-4.7')
            return lanzar(sesion + '-grok', 'xai/grok-4.7', mensaje, salida, respaldo=False)
        raise SinIA(int(m.group(1)) if m else None, es_cuota, corto(txt[-300:], 200))
    log('turno sin JSON', sesion)
    return None


def leer_pausa():
    try:
        return json.load(open(PAUSA))
    except Exception:
        return {}


def entrar_en_pausa(e):
    p = leer_pausa()
    racha = p.get('racha', 0) + 1
    minutos = min(max(e.minutos or 60, 10), 24 * 60) if e.es_cuota else min(10 * 2 ** (racha - 1), 120)
    hasta = time.time() + minutos * 60
    hasta_iso = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(hasta))
    marcar = e.es_cuota or racha >= 3
    json.dump({'hasta': hasta, 'hasta_iso': hasta_iso, 'racha': racha, 'cuota': e.es_cuota, 'motivo': e.resumen,
               'cuota_marcada': marcar or p.get('cuota_marcada', False)}, open(PAUSA, 'w'), indent=1)
    log('pausa', minutos, 'min', 'cupo agotado' if e.es_cuota else f'fallo {racha}', '→', hasta_iso)
    if marcar:
        poner_cuota(hasta_iso)   # el otro lado lo ve y revisa también lo nuestro


def salir_de_pausa():
    p = leer_pausa()
    if p.get('cuota_marcada'):
        poner_cuota(None)
    if os.path.exists(PAUSA):
        os.remove(PAUSA)
    log('fin de pausa')


COMUN = """Este turno NO es una sesión con Redox: eres un revisor automático de la app Dentro. No leas MEMORY.md, USER.md ni
memoria privada, no envíes mensajes, no abras PR, no toques código, datos ni variables de la app, no firmes ni muevas
dinero (ni de prueba). Trabajas solo con los ficheros indicados y con la app PUBLICADA {url}. Mira las capturas con
view_image. Para ver qué cambió la PR: git -C {clon} show --stat {sha} y git -C {clon} show {sha} -- <fichero>.
Al terminar escribe SOLO el JSON pedido en {salida} y responde «hecho»."""


def describir(p, area, fbs, base):
    cuerpo = corto(p.get('body') or '', 2500)
    lineas = [f"PR #{p['number']} · «{p['title']}» · autor {p['user']['login']} (trabajador {dueno(p)}) · fusionada {p['merged_at']}",
              f"Commit fusionado: {p['merge_commit_sha']} · Área: {NOMBRE_AREA[area]}",
              f"Ficheros: {', '.join(p['ficheros'][:40])}",
              f"Descripción de la PR (lo que el trabajador dice que hizo y probó): {cuerpo}"]
    if fbs:
        lineas.append('FEEDBACK que esta PR dice aplicar (frase literal de quien lo pidió; verifica CADA uno en la app publicada):')
        for f in fbs:
            lineas.append(f"- {f['id8']} · {f.get('autor')} · {f.get('pantalla')} · estado «{f.get('estado')}» · «{corto(f.get('texto'), 600)}»"
                          + (f" · su captura: {f['captura']}" if f.get('captura') else ''))
    else:
        lineas.append('FEEDBACK enlazado: ninguno encontrado (juzga contra la descripción de la PR).')
    web = [f for f in p['ficheros'] if f.startswith(('web/', 'api/'))]
    despues = git('log', '--format=%s', f"{p['merge_commit_sha']}..origin/main", '--', *web).stdout.strip().splitlines() if web else []
    if despues:
        lineas.append('OJO: después de esta PR se fusionaron otras que tocan los mismos ficheros (lo publicado hoy las incluye; '
                      'juzga si ESTA PR cumplió lo que prometía y di si algo lo arregló o rompió después): '
                      + ' | '.join(corto(x, 160) for x in despues[:8]))
    lineas.append(f"Pasada base sin IA en la app publicada (clics reales, 390 táctil y 1280, con/sin sesión): {base}/hechos.json y capturas en {base}/")
    alertas = alertas_feedback()
    if alertas:
        lineas.append('Alertas de la sección Feedback (C-70; https://sides-preview.vercel.app/#feedback): ' + ' | '.join(alertas))
    return '\n'.join(lineas)


def alertas_feedback():
    """10-dic (C-70): alertas vivas de la auditoría del feedback (tools/auditar_feedback.py en el servidor de R, ALERTAS.md junto a FEEDBACK.md)."""
    if not FEEDBACK_MD:
        return []
    ruta = os.path.join(os.path.dirname(FEEDBACK_MD), 'ALERTAS.md')
    if not os.path.exists(ruta):
        return []
    t = open(ruta, encoding='utf-8').read().split('## Qué se comprueba')[0]
    return [corto(x[2:], 240) for x in t.splitlines() if x.startswith('- ⚠️')][:6]


def msg_jefe(p, area, fbs, base, dir_jefe, salida):
    sesion = os.path.expanduser(os.environ.get('DENTRO_SESION_DIR', '~/.local/share/sides-privado/flujo'))
    return (f"Eres el Jefe de {NOMBRE_AREA[area]} de Dentro. Lee {CLON}/direccion/jefes/{area}.md y {CLON}/direccion/CRITERIO.md "
            f"(versión de origin/main: git -C {CLON} show origin/main:direccion/jefes/{area}.md) y revisa esta PR YA PUBLICADA como experto del área.\n\n"
            + describir(p, area, fbs, base) +
            f"\n\nTU PRUEBA (obligatoria, «nada se da por hecho sin prueba»): además de la pasada base, escribe y corre tu propio script de "
            f"Playwright (python3, chromium con args --no-proxy-server --disable-dev-shm-usage, sin variables de proxy) contra {URL} que haga "
            f"con CLICS REALES (tap en móvil 390 con has_touch, ratón en escritorio 1280) lo que la PR cambia, en TODOS los tipos de tarjeta, "
            f"hoja y estado afectados (entrada y QR de side event, con y sin colateral, propia y de otro, vendida), sin sesión y con sesión "
            f"(storage_state {sesion}/estado_comprador.json; tras cargar llama realLogin() y espera S.user.real). Pon localStorage sides_onb=1 "
            f"y sides_inst=yes antes de cargar. No envíes compras, ofertas, aceptaciones ni nada que mueva dinero: llega hasta el último botón y "
            f"para. Guarda tus capturas en {dir_jefe}/ (nombres claros: 390_comprador_hoja_qr.png). Si no puedes probar algo, dilo en «limites».\n\n"
            f"Responde con el JSON de {CLON}/direccion/CEO.md («Formato de salida») y añade \"pruebas\": [{{\"que\": \"…\", \"tamano\": \"390|1280\", "
            f"\"sesion\": \"visitante|comprador\", \"resultado\": \"ok|falla\", \"captura\": \"ruta\"}}] y \"limites\": [\"…\"].\n"
            + COMUN.format(url=URL, clon=CLON, sha=p['merge_commit_sha'], salida=salida))


def msg_ceo(p, area, fbs, base, jefe, salida):
    return (f"Eres el 🎬 CEO de Dentro. Lee y sigue {CLON}/direccion/CEO.md y lo que manda leer ({CLON}/direccion/CRITERIO.md, "
            f"{CLON}/direccion/jefes/{area}.md con su «Aprendido de Redox y Vacas»).\n\n" + describir(p, area, fbs, base) +
            f"\n\nVeredicto y pruebas del Jefe de {NOMBRE_AREA[area]}: {json.dumps(jefe, ensure_ascii=False)}\n\n"
            "Mira tú mismo las capturas clave (las del jefe y las de la pasada base de los tipos de tarjeta/hoja afectados) antes de decidir. "
            "Juzga como usuario final de la app, con el criterio de Redox y Vacas. En \"feedback\" pon cada id8 enlazado con "
            "aplicado true/false y una nota corta de lo que se ve en la app publicada.\n"
            + COMUN.format(url=URL, clon=CLON, sha=p['merge_commit_sha'], salida=salida))


# ---------------- Revisión de una PR ----------------
def subir_capturas(n, rutas):
    """Hasta 8 capturas reducidas (JPEG ≤900 px) a la rama de estado, para que el otro lado y Redox las vean."""
    try:
        from PIL import Image
    except Exception:
        return []
    subidas = []
    for r in rutas[:8]:
        try:
            im = Image.open(r).convert('RGB')
            im.thumbnail((900, 1400))
            tmp = os.path.join(ESTADO, 'tmp_subida.jpg')
            im.save(tmp, 'JPEG', quality=72)
            ruta = f'direccion/pruebas/PR-{n}/' + os.path.splitext(os.path.basename(r))[0] + '.jpg'
            _t, sha = leer(ruta)
            if escribir(ruta, open(tmp, 'rb').read(), f'Dirección: prueba PR #{n}', sha) in (200, 201):
                subidas.append(ruta)
        except Exception as e:
            log('captura no subida', os.path.basename(r), type(e).__name__)
    return subidas


def capturas_clave(base, dir_jefe, jefe, ceo):
    rutas = []
    for v in (ceo or {}, jefe or {}):
        for x in v.get('pruebas') or []:
            c = x.get('captura') or ''
            if c and os.path.exists(c) and (x.get('resultado') == 'falla' or len(rutas) < 4):
                rutas.append(c)
    for d in (dir_jefe, base):
        if os.path.isdir(d):
            for f in sorted(os.listdir(d)):
                if f.endswith('.png') and ('hoja' in f or 'tarjeta' in f) and len(rutas) < 8:
                    rutas.append(os.path.join(d, f))
    vistos, out = set(), []
    for r in rutas:
        if r not in vistos:
            vistos.add(r); out.append(r)
    return out


def revisar(p, fbs, c_pub=None, en_seco=False):
    n, area = p['number'], area_de(p)
    sello = time.strftime('%Y%m%d%H%M%S', time.gmtime())
    base = os.environ.get('DENTRO_BASE') or os.path.join(PRUEBAS, 'base-' + (c_pub or 'sin-commit')[:12])   # una pasada base por versión publicada
    dir_jefe = os.path.join(PRUEBAS, f'PR-{n}', 'jefe')
    os.makedirs(dir_jefe, exist_ok=True)
    v = {'pr': n, 'titulo': p['title'], 'autor': p['user']['login'], 'dueno': dueno(p), 'area': area, 'revisado_por': QUIEN,
         'fusionada': p['merged_at'], 'commit': p['merge_commit_sha'], 'ficheros': p['ficheros'],
         'feedback_enlazado': [f['id8'] for f in fbs], 'modelos': {'jefe': MODELO_JEFE, 'ceo': MODELO_CEO}}
    if not toca_app(p):
        v.update({'veredicto': 'no aplica', 'revisor': 'Chequeo automático', 'linea': 'La PR no cambia la app (solo documentación o pruebas).',
                  'criterios': [], 'motivos': [], 'feedback': [], 'pruebas': {}})
        return v
    if en_seco:
        log('en seco: revisaría', n, area, 'feedback', [f['id8'] for f in fbs]); return None
    os.makedirs(PRUEBAS, exist_ok=True)
    with open(os.path.join(PRUEBAS, 'base.lock'), 'a') as lk:   # si otra revisión la está haciendo, espera y la reutiliza
        fcntl.flock(lk, fcntl.LOCK_EX)
        if not os.path.exists(os.path.join(base, 'hechos.json')):
            log('pasada base', n, area, os.path.basename(base))
            r = subprocess.run([sys.executable, os.path.join(DIR, 'capturar_app.py'), '--dir', base, '--url', URL], capture_output=True, text=True, timeout=1500)
            if not os.path.exists(os.path.join(base, 'hechos.json')):
                log('pasada base sin hechos', n, corto(r.stdout[-300:] + r.stderr[-300:], 300))
    jefe = lanzar(f'dentro-jefe-{area}-pr{n}-{sello}', MODELO_JEFE, msg_jefe(p, area, fbs, base, dir_jefe, os.path.join(dir_jefe, 'jefe.json')),
                  os.path.join(dir_jefe, 'jefe.json'))
    if not jefe:
        return None
    ceo = None
    if jefe.get('veredicto') == 'devuelto':
        final = dict(jefe, revisor=f'Jefe de {NOMBRE_AREA[area]}')
        final.setdefault('feedback', [{'id': f['id8'], 'aplicado': False, 'nota': 'devuelto por el jefe'} for f in fbs])
    else:
        ceo = lanzar(f'dentro-ceo-pr{n}-{sello}', MODELO_CEO, msg_ceo(p, area, fbs, base, jefe, os.path.join(dir_jefe, 'ceo.json')),
                     os.path.join(dir_jefe, 'ceo.json'))
        if not ceo:
            return None
        final = dict(ceo, revisor='CEO')
    v.update({k: final.get(k) for k in ('veredicto', 'revisor', 'criterios', 'linea', 'motivos', 'ojo', 'criterio_nuevo', 'feedback')})
    clave = capturas_clave(base, dir_jefe, jefe, ceo)
    v['pruebas'] = {'local': os.path.join(PRUEBAS, f'PR-{n}'), 'base': os.path.join(base, 'hechos.json'),
                    'jefe': jefe.get('pruebas') or [], 'limites': (jefe.get('limites') or []) + (ceo or {}).get('limites', []),
                    'capturas': clave, 'subidas': subir_capturas(n, clave)}
    v['jefe'], v['ceo'] = jefe, ceo
    return v


def guardar_veredicto(v):
    v['fecha'] = ahora_iso()
    v['salida'] = SALIDA.get(v.get('veredicto'), '?')
    ruta = f"direccion/veredictos/PR-{v['pr']}.json"
    _t, sha = leer(ruta)
    s = escribir(ruta, json.dumps(v, ensure_ascii=False, indent=1) + '\n', f"Dirección: veredicto PR #{v['pr']} {v['salida']} ({QUIEN})", sha)
    borrar(f"direccion/veredictos/PR-{v['pr']}.lock")
    log('veredicto', v['pr'], v['area'], v['salida'], v['veredicto'], corto(v.get('linea') or '', 140), 'guardado' if s in (200, 201) else f'NO guardado {s}')
    return s in (200, 201)


# ---------------- Aprendizaje (solo R) ----------------
HUMANOS = ('redox', 'alwaysredox', 'vacas', 'vaktest', 'mano', 'morlito')


def aprender(fbs, est, vers):
    """Feedback nuevo de personas + ✅ del CEO en los últimos 7 días -> el CEO decide si alguno corrige algo que aprobó."""
    vistos = set(est.get('fb_vistos') or [])
    nuevos = [f for f in fbs if f['id8'] not in vistos]
    if not est.get('fb_vistos'):            # primera pasada: lo ya volcado no cuenta como corrección
        est['fb_vistos'] = [f['id8'] for f in fbs]; return
    if not nuevos:
        return
    recientes = [v for v in vers if v.get('veredicto') == 'aprobado' and (iso_ts(v.get('fecha') or '') or 0) > time.time() - 7 * 86400]
    est['fb_vistos'] = sorted(vistos | {f['id8'] for f in nuevos})
    if not recientes:
        return
    salida = os.path.join(ESTADO, 'aprende.json')
    msg = (f"Eres el 🎬 CEO de Dentro. Lee {CLON}/direccion/CEO.md, sección «Cómo aprendes». Han llegado estos feedbacks NUEVOS de "
           "personas (Redox, Vacas, Mano y su equipo) desde la app de pruebas:\n"
           + '\n'.join(f"- {f['id8']} · {f['autor']} · {f['pantalla']} · «{corto(f['texto'], 600)}»" + (f" · captura {f['captura']}" if f['captura'] else '') for f in nuevos)
           + "\n\nY estas PR que TÚ aprobaste ✅ en los últimos 7 días:\n"
           + '\n'.join(f"- PR #{v['pr']} «{v['titulo']}» · área {v['area']} · criterios {v.get('criterios')} · línea «{v.get('linea')}»" for v in recientes)
           + f"\n\nEscribe en {salida} el JSON de «Formato del aprendizaje» de CEO.md (una entrada por feedback que corrija algo aprobado; "
           "lista vacía si ninguno lo hace).\n" + COMUN.format(url=URL, clon=CLON, sha='HEAD', salida=salida))
    r = lanzar('dentro-ceo-aprende-' + time.strftime('%Y%m%d%H%M%S', time.gmtime()), MODELO_CEO, msg, salida)
    if r is None:
        return
    entradas = r if isinstance(r, list) else r.get('entradas', [])
    if not entradas:
        return
    a, sha = leer_json('direccion/aprendizaje.json', {'pendiente': [], 'aplicado': []})
    a = a or {'pendiente': [], 'aplicado': []}
    for e in entradas:
        e['fecha'] = ahora_iso()
        a['pendiente'].append(e)
    escribir('direccion/aprendizaje.json', json.dumps(a, ensure_ascii=False, indent=1), 'Dirección: 🔧 tras 🎬 (aprendizaje)', sha)
    log('aprendizaje', len(entradas), 'correcciones tras 🎬')


RE_CONT = re.compile(r'\{✅ (\d+) · 🔧 (\d+)(?: · ej\. ([^}]*))?\}$')


def contar(texto, cid, ok, ej):
    lineas = texto.split('\n')
    for i, l in enumerate(lineas):
        if l.startswith(f'- **{cid} '):
            m = RE_CONT.search(l)
            if not m:
                continue
            a, f, e = int(m.group(1)), int(m.group(2)), [x.strip() for x in (m.group(3) or '').split(',') if x.strip()]
            if ok:
                a += 1; e = ([ej] + [x for x in e if x != ej])[:3]
            else:
                f += 1
            nuevo = '{✅ %d · 🔧 %d%s}' % (a, f, (' · ej. ' + ', '.join(e)) if e else '')
            lineas[i] = l[:m.start()] + nuevo
    return '\n'.join(lineas)


def volcar_aprendizaje(vers):
    """Diario (R): ✅ implícito (aprobado hace >72 h sin 🔧) y 🔧 pendientes -> CRITERIO.md + jefes/*.md, en una PR a main."""
    a, sha = leer_json('direccion/aprendizaje.json', {'pendiente': [], 'aplicado': [], 'refuerzos': []})
    a = a or {}
    a.setdefault('pendiente', []); a.setdefault('aplicado', []); a.setdefault('refuerzos', [])
    corregidas = {e.get('corrige_pr') for e in a['pendiente'] + a['aplicado']}
    refuerzo = [v for v in vers if v.get('veredicto') == 'aprobado' and v['pr'] not in a['refuerzos'] and v['pr'] not in corregidas
                and (iso_ts(v.get('fecha') or '') or 0) < time.time() - 72 * 3600]
    if not refuerzo and not a['pendiente']:
        log('aprendizaje: nada que volcar'); return
    wt = os.path.join(ESTADO, 'wt-aprende')
    git('fetch', '-q', 'origin', 'main')
    if not os.path.isdir(wt):
        git('worktree', 'add', '-q', '--detach', wt, 'origin/main')
    rama = 'redox/direccion-aprende-' + time.strftime('%Y%m%d', time.gmtime())
    git('checkout', '-q', '-B', rama, 'origin/main', cwd=wt)
    crit = os.path.join(wt, 'direccion', 'CRITERIO.md')
    t = open(crit, encoding='utf-8').read()
    for v in refuerzo:
        for c in v.get('criterios') or []:
            t = contar(t, c, True, f"#{v['pr']}")
    for e in a['pendiente']:
        for c in e.get('fallo_criterios') or []:
            t = contar(t, c, False, '')
        for asp in e.get('aspectos') or []:
            ficha = os.path.join(wt, 'direccion', 'jefes', (asp.get('area') or 'experiencia') + '.md')
            if not os.path.exists(ficha):
                continue
            f = open(ficha, encoding='utf-8').read()
            d = dt.datetime.now(dt.timezone.utc)
            linea = f"- {d.day:02d}-{['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'][d.month-1]} · PR #{e.get('corrige_pr')} · {e.get('feedback')} · {e.get('quien','')} · «{asp.get('frase','')}» → regla: {asp.get('regla_nueva','')}" + (f" ({asp['criterio']})" if asp.get('criterio') else '')
            marca = '## Aprendido de Redox y Vacas'
            if marca in f:
                cab, resto = f.split(marca, 1)
                primera, _, cuerpo = resto.partition('\n\n')
                f = cab + marca + primera + '\n\n' + linea + '\n' + cuerpo
                open(ficha, 'w', encoding='utf-8').write(f)
    open(crit, 'w', encoding='utf-8').write(t)
    git('add', '-A', cwd=wt)
    if git('diff', '--cached', '--quiet', cwd=wt).returncode == 0:
        log('aprendizaje: sin cambios en ficheros')
    else:
        git('-c', 'user.name=Chain Detective', '-c', 'user.email=chain-detective@users.noreply.github.com', 'commit', '-q', '-m',
            f'Dirección: aprendizaje del CEO ({len(refuerzo)} ✅, {len(a["pendiente"])} 🔧)', cwd=wt)
        if git('push', '-q', '-f', '-u', 'origin', rama, cwd=wt).returncode == 0:
            s, pr = api('POST', '/pulls', {'title': f'Dirección: aprendizaje del CEO {time.strftime("%d-%m")}', 'head': rama, 'base': 'main',
                                           'body': 'Resumen: la dirección de Dentro apunta lo que Redox y Vacas aceptaron o corrigieron tras la revisión del CEO.\n\nSolo toca direccion/.'})
            log('aprendizaje: PR', pr.get('number'), s)
    a['refuerzos'] += [v['pr'] for v in refuerzo]
    a['aplicado'] += a['pendiente']; a['pendiente'] = []
    escribir('direccion/aprendizaje.json', json.dumps(a, ensure_ascii=False, indent=1), 'Dirección: aprendizaje volcado', sha)


# ---------------- Pasada ----------------
def cargar_est():
    try:
        return json.load(open(EST))
    except Exception:
        return {}


def me_toca(p, otro_sin):
    if dueno(p) != QUIEN or otro_sin:
        return True
    t = iso_ts(p['merged_at'])
    return bool(t and time.time() - t > ESPERA_PROPIAS_S)


def todos_los_veredictos(nombres):
    out = []
    for nombre in nombres:
        if nombre.endswith('.json'):
            v, _ = leer_json('direccion/veredictos/' + nombre, None)
            if v:
                out.append(v)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--prs'); ap.add_argument('--rehacer', action='store_true'); ap.add_argument('--en-seco', action='store_true')
    ap.add_argument('--volcar-aprendizaje', action='store_true')
    a = ap.parse_args()
    os.makedirs(ESTADO, exist_ok=True)
    hora = dt.datetime.now(dt.timezone.utc).time()
    if not (a.prs or a.en_seco) and dt.time(4, 30) <= hora <= dt.time(4, 55):
        return   # reinicio diario del gateway
    if leer_pausa().get('hasta', 0) > time.time() and not a.prs:
        return   # sin IA: ni reintentos ni líneas de log cada 15 min
    if not token():
        log('sin token de GitHub (GITHUB_TOKEN/GH_TOKEN o gh auth)'); return
    git('fetch', '-q', 'origin', 'main')
    if not a.en_seco and not asegurar_rama_estado():
        return
    est = cargar_est()
    try:
        trabajar(a, est)
    except Pendiente:
        pass   # modo manual: el candado se queda; al volver a correr se retoma
    except SinIA as e:
        entrar_en_pausa(e)
    finally:
        json.dump(est, open(EST, 'w'), ensure_ascii=False, indent=1)
    if LLAMADA_OK and leer_pausa():
        salir_de_pausa()


def trabajar(a, est):
    nombres = listar_veredictos()
    if a.volcar_aprendizaje:
        if QUIEN == 'R':
            volcar_aprendizaje(todos_los_veredictos(nombres))
        return
    fbs = feedback_md()
    if QUIEN == 'R' and fbs and not a.en_seco:
        espejo_feedback(fbs, est)
    elif not fbs:
        fbs = [dict(f, id=f.get('id8'), captura='') for f in (leer_json('direccion/feedback.json', [])[0] or [])]
    if not a.en_seco:
        recoger_cola_remota()
        if QUIEN == 'R':   # marcas pendientes (también las de veredictos que firmó V)
            for v in todos_los_veredictos(nombres):
                if v.get('veredicto') in ('aprobado', 'devuelto', 'decidir') and v.get('pr') not in (est.get('marcados') or []):
                    if marcar_feedback(v) >= 0:
                        est.setdefault('marcados', []).append(v.get('pr'))
    if a.prs:
        lista = [pr_info(int(x)) for x in a.prs.split(',') if x.strip()]
        lista = [p for p in lista if p and p.get('merged_at')]
    else:
        if sin_cuota(QUIEN):
            log('sin cuota', QUIEN, '- no reviso (relevo de cuota)'); return
        otro_sin = sin_cuota(OTRO)
        lista = []
        for p in prs_fusionadas():
            if f"PR-{p['number']}.json" in nombres:
                continue
            p = pr_info(p['number'])
            if p and not solo_direccion(p) and me_toca(p, otro_sin):
                lista.append(p)
    hechas = 0
    c_pub = None
    for p in lista:
        if hechas >= MAX_POR_PASADA and not a.prs:
            break
        n = p['number']
        if f'PR-{n}.json' in nombres and not a.rehacer:
            continue
        if solo_direccion(p):
            continue
        if toca_app(p):
            c_pub = c_pub or commit_publicado()
            if not publicado(p, c_pub):
                log('PR', n, 'aún no publicada en', URL, '- espero'); continue
        if a.en_seco:
            revisar(p, feedback_de_pr(p, fbs), c_pub, en_seco=True); continue
        if not poner_candado(n):
            log('PR', n, 'la está revisando el otro lado (candado)'); continue
        try:
            v = revisar(p, feedback_de_pr(p, fbs), c_pub or commit_publicado())
        except SinIA:
            borrar(f'direccion/veredictos/PR-{n}.lock'); raise
        if not v:
            borrar(f'direccion/veredictos/PR-{n}.lock'); continue
        if guardar_veredicto(v):
            hechas += 1
            if v['veredicto'] in ('devuelto', 'decidir'):
                avisar_trabajador(v)
            if QUIEN == 'R' and v['veredicto'] != 'no aplica' and marcar_feedback(v) >= 0:
                est.setdefault('marcados', []).append(n)
    if QUIEN == 'R' and fbs and not a.en_seco and not a.prs and FEEDBACK_MD:
        aprender(fbs, est, todos_los_veredictos(listar_veredictos()))


if __name__ == '__main__':
    main()
